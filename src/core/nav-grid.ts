import { NavCell, Vec2, WORLD_HALF, WORLD_SIZE } from "../contracts";

export interface GridCoord {
  gx: number;
  gz: number;
}

export interface FindPathOptions {
  avoidHazards?: boolean;
}

const HAZARD_STEP_PENALTY = 50;
const SQRT2 = Math.SQRT2;

// Deterministic 8-directional neighbor offsets (N, NE, E, SE, S, SW, W, NW)
const NEIGHBORS: ReadonlyArray<{ dx: number; dz: number; dist: number }> = [
  { dx: 0, dz: -1, dist: 1 },
  { dx: 1, dz: -1, dist: SQRT2 },
  { dx: 1, dz: 0, dist: 1 },
  { dx: 1, dz: 1, dist: SQRT2 },
  { dx: 0, dz: 1, dist: 1 },
  { dx: -1, dz: 1, dist: SQRT2 },
  { dx: -1, dz: 0, dist: 1 },
  { dx: -1, dz: -1, dist: SQRT2 },
];

function clampIndex(value: number): number {
  if (value < 0) return 0;
  if (value >= WORLD_SIZE) return WORLD_SIZE - 1;
  return value;
}

/**
 * Converts world coordinates in [-32, +32] to navGrid indices in [0, 63].
 */
export function worldToGrid(pos: Vec2): GridCoord;
export function worldToGrid(x: number, z: number): GridCoord;
export function worldToGrid(posOrX: Vec2 | number, maybeZ?: number): GridCoord {
  const x = typeof posOrX === "number" ? posOrX : posOrX.x;
  const z = typeof posOrX === "number" ? (maybeZ ?? 0) : posOrX.z;
  return {
    gx: clampIndex(Math.floor(x + WORLD_HALF)),
    gz: clampIndex(Math.floor(z + WORLD_HALF)),
  };
}

/**
 * Converts navGrid indices in [0, 63] to world coordinates at cell center.
 */
export function gridToWorld(coord: GridCoord): Vec2;
export function gridToWorld(gx: number, gz: number): Vec2;
export function gridToWorld(coordOrGx: GridCoord | number, maybeGz?: number): Vec2 {
  const gx = clampIndex(typeof coordOrGx === "number" ? coordOrGx : coordOrGx.gx);
  const gz = clampIndex(typeof coordOrGx === "number" ? (maybeGz ?? 0) : coordOrGx.gz);
  return {
    x: gx - WORLD_HALF + 0.5,
    z: gz - WORLD_HALF + 0.5,
  };
}

export function getNavCell(
  grid: readonly (readonly NavCell[])[],
  gx: number,
  gz: number
): NavCell {
  if (gx < 0 || gx >= WORLD_SIZE || gz < 0 || gz >= WORLD_SIZE) {
    return "blocked";
  }
  const col = grid[gx];
  const cell = col?.[gz];
  return cell ?? "blocked";
}

function octileDistance(ax: number, az: number, bx: number, bz: number): number {
  const dx = Math.abs(ax - bx);
  const dz = Math.abs(az - bz);
  return dx + dz + (SQRT2 - 2) * Math.min(dx, dz);
}

function toIndex(gx: number, gz: number): number {
  return gx * WORLD_SIZE + gz;
}

function fromIndex(index: number): GridCoord {
  return {
    gx: Math.floor(index / WORLD_SIZE),
    gz: index % WORLD_SIZE,
  };
}

/**
 * Checks whether moving from (gx, gz) by (dx, dz) is allowed without corner-cutting
 * across blocked cells (or hazard corners when avoidHazards is enabled).
 */
export function canStep(
  grid: readonly (readonly NavCell[])[],
  gx: number,
  gz: number,
  dx: number,
  dz: number,
  avoidHazards: boolean
): boolean {
  const nx = gx + dx;
  const nz = gz + dz;
  const targetCell = getNavCell(grid, nx, nz);
  if (targetCell === "blocked") {
    return false;
  }

  if (dx !== 0 && dz !== 0) {
    const c1 = getNavCell(grid, gx + dx, gz);
    const c2 = getNavCell(grid, gx, gz + dz);
    if (c1 === "blocked" || c2 === "blocked") {
      return false;
    }
    if (avoidHazards && (c1 === "hazard" || c2 === "hazard") && targetCell !== "hazard") {
      // Prevent diagonal grazing across hazard corners when avoiding hazards
      return false;
    }
  }
  return true;
}

/**
 * Finds the nearest non-blocked world coordinate on the grid to a given point.
 * Useful when an actor drifts near an obstacle boundary.
 */
export function findNearestWalkableWorld(
  grid: readonly (readonly NavCell[])[],
  pos: Vec2,
  preferHazardFree = false
): Vec2 | null {
  const origin = worldToGrid(pos);
  const originCell = getNavCell(grid, origin.gx, origin.gz);
  if (originCell === "walkable" || (!preferHazardFree && originCell !== "blocked")) {
    return pos;
  }

  let bestCoord: GridCoord | null = null;
  let bestDistSq = Infinity;

  for (let radius = 1; radius < WORLD_SIZE; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        if (Math.abs(dx) !== radius && Math.abs(dz) !== radius) continue;
        const gx = origin.gx + dx;
        const gz = origin.gz + dz;
        const cell = getNavCell(grid, gx, gz);
        if (cell === "blocked") continue;
        if (preferHazardFree && cell === "hazard") continue;
        const distSq = dx * dx + dz * dz;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestCoord = { gx, gz };
        }
      }
    }
    if (bestCoord !== null) {
      return gridToWorld(bestCoord);
    }
  }

  if (preferHazardFree) {
    return findNearestWalkableWorld(grid, pos, false);
  }
  return null;
}

/**
 * Computes a deterministic 8-directional A* path from start to goal in world space.
 * Returns an empty array if start or goal is blocked or unreachable.
 */
export function findPath(
  grid: readonly (readonly NavCell[])[],
  start: Vec2,
  goal: Vec2,
  options: FindPathOptions = {}
): Vec2[] {
  const avoidHazards = options.avoidHazards ?? false;
  const startGrid = worldToGrid(start);
  const goalGrid = worldToGrid(goal);

  const startCell = getNavCell(grid, startGrid.gx, startGrid.gz);
  const goalCell = getNavCell(grid, goalGrid.gx, goalGrid.gz);
  if (startCell === "blocked" || goalCell === "blocked") {
    return [];
  }

  const clampedGoal: Vec2 = {
    x: Math.max(-WORLD_HALF + 0.01, Math.min(WORLD_HALF - 0.01, goal.x)),
    z: Math.max(-WORLD_HALF + 0.01, Math.min(WORLD_HALF - 0.01, goal.z)),
  };

  if (startGrid.gx === goalGrid.gx && startGrid.gz === goalGrid.gz) {
    return [clampedGoal];
  }

  const totalCells = WORLD_SIZE * WORLD_SIZE;
  const startIdx = toIndex(startGrid.gx, startGrid.gz);
  const goalIdx = toIndex(goalGrid.gx, goalGrid.gz);

  const gScore = new Float64Array(totalCells);
  gScore.fill(Infinity);
  const fScore = new Float64Array(totalCells);
  fScore.fill(Infinity);
  const parent = new Int32Array(totalCells);
  parent.fill(-1);
  const closed = new Uint8Array(totalCells);
  const inOpen = new Uint8Array(totalCells);

  gScore[startIdx] = 0;
  fScore[startIdx] = octileDistance(startGrid.gx, startGrid.gz, goalGrid.gx, goalGrid.gz);
  inOpen[startIdx] = 1;

  // Binary min-heap storing cell indices with deterministic tie-breaking
  const heap: number[] = [startIdx];

  const compareNodes = (aIdx: number, bIdx: number): number => {
    const fa = fScore[aIdx] ?? Infinity;
    const fb = fScore[bIdx] ?? Infinity;
    if (fa !== fb) return fa - fb;
    const ga = gScore[aIdx] ?? Infinity;
    const gb = gScore[bIdx] ?? Infinity;
    const ha = fa - ga;
    const hb = fb - gb;
    if (ha !== hb) return ha - hb;
    return aIdx - bIdx;
  };

  const heapPush = (idx: number): void => {
    heap.push(idx);
    let pos = heap.length - 1;
    while (pos > 0) {
      const parentPos = (pos - 1) >> 1;
      const curNode = heap[pos];
      const parNode = heap[parentPos];
      if (curNode === undefined || parNode === undefined) break;
      if (compareNodes(curNode, parNode) >= 0) break;
      heap[pos] = parNode;
      heap[parentPos] = curNode;
      pos = parentPos;
    }
  };

  const heapPop = (): number | undefined => {
    if (heap.length === 0) return undefined;
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0 && last !== undefined) {
      heap[0] = last;
      let pos = 0;
      const len = heap.length;
      while (true) {
        const left = pos * 2 + 1;
        const right = left + 1;
        let smallest = pos;
        const smallestNode = heap[smallest];
        const leftNode = heap[left];
        const rightNode = heap[right];
        if (left < len && leftNode !== undefined && smallestNode !== undefined) {
          if (compareNodes(leftNode, smallestNode) < 0) {
            smallest = left;
          }
        }
        const newSmallestNode = heap[smallest];
        if (right < len && rightNode !== undefined && newSmallestNode !== undefined) {
          if (compareNodes(rightNode, newSmallestNode) < 0) {
            smallest = right;
          }
        }
        if (smallest === pos) break;
        const swapA = heap[pos];
        const swapB = heap[smallest];
        if (swapA === undefined || swapB === undefined) break;
        heap[pos] = swapB;
        heap[smallest] = swapA;
        pos = smallest;
      }
    }
    return top;
  };

  while (heap.length > 0) {
    const currentIdx = heapPop();
    if (currentIdx === undefined) break;
    if (closed[currentIdx] === 1) continue;

    if (currentIdx === goalIdx) {
      const gridPath: GridCoord[] = [];
      let trace = goalIdx;
      while (trace !== -1 && trace !== startIdx) {
        gridPath.push(fromIndex(trace));
        trace = parent[trace] ?? -1;
      }
      gridPath.reverse();
      if (gridPath.length === 0) {
        return [clampedGoal];
      }
      const waypoints = gridPath.map((coord) => gridToWorld(coord));
      waypoints[waypoints.length - 1] = clampedGoal;
      return waypoints;
    }

    closed[currentIdx] = 1;
    const cur = fromIndex(currentIdx);
    const curG = gScore[currentIdx] ?? Infinity;

    for (const dir of NEIGHBORS) {
      if (!canStep(grid, cur.gx, cur.gz, dir.dx, dir.dz, avoidHazards)) {
        continue;
      }
      const nx = cur.gx + dir.dx;
      const nz = cur.gz + dir.dz;
      const neighborIdx = toIndex(nx, nz);
      if (closed[neighborIdx] === 1) continue;

      const targetCell = getNavCell(grid, nx, nz);
      const hazardCost = avoidHazards && targetCell === "hazard" ? HAZARD_STEP_PENALTY : 0;
      const tentativeG = curG + dir.dist + hazardCost;

      if (tentativeG < (gScore[neighborIdx] ?? Infinity)) {
        parent[neighborIdx] = currentIdx;
        gScore[neighborIdx] = tentativeG;
        fScore[neighborIdx] =
          tentativeG + octileDistance(nx, nz, goalGrid.gx, goalGrid.gz);
        heapPush(neighborIdx);
        inOpen[neighborIdx] = 1;
      }
    }
  }

  return [];
}
