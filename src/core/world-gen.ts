import {
  CAMP_CENTER,
  CAMP_SAFE_RADIUS,
  Enemy,
  HardwareId,
  HardwarePickup,
  HazardZone,
  LootNode,
  NavCell,
  Obstacle,
  ObstacleKind,
  Vec2,
  WORLD_HALF,
  WORLD_SIZE,
  WorldState,
  WorldStateSchema,
  ZoneId,
} from "../contracts";
import { canStep, findPath, getNavCell, gridToWorld, worldToGrid } from "./nav-grid";
import { createRng, SeededRng } from "./rng";

const ZONE_BOUNDS: Record<ZoneId, { minDist: number; maxDist: number }> = {
  1: { minDist: 5.5, maxDist: 14.0 },
  2: { minDist: 14.2, maxDist: 23.8 },
  3: { minDist: 24.2, maxDist: 30.8 },
};

const HARDWARE_SPAWN_PLAN: ReadonlyArray<{ hardwareId: HardwareId; zone: ZoneId }> = [
  { hardwareId: "sensor_thermal", zone: 1 },
  { hardwareId: "sensor_material", zone: 2 },
  { hardwareId: "cpu_tactical", zone: 2 },
  { hardwareId: "module_shield", zone: 3 },
  { hardwareId: "module_heavy_arm", zone: 3 },
];

function distSq(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

function createEmptyGrid(): NavCell[][] {
  return Array.from({ length: WORLD_SIZE }, () =>
    Array.from({ length: WORLD_SIZE }, () => "walkable" as NavCell)
  );
}

function sampleRingPoint(
  rng: SeededRng,
  minDist: number,
  maxDist: number,
  angleMin = 0,
  angleMax = Math.PI * 2
): Vec2 {
  // Sample uniformly by area in polar ring and clamp safely inside [-31, 31]
  const minSq = minDist * minDist;
  const maxSq = maxDist * maxDist;
  const radius = Math.sqrt(rng.range(minSq, maxSq));
  const angle = rng.range(angleMin, angleMax);
  const limit = WORLD_HALF - 1.2;
  return {
    x: roundCoord(Math.max(-limit, Math.min(limit, Math.cos(angle) * radius))),
    z: roundCoord(Math.max(-limit, Math.min(limit, Math.sin(angle) * radius))),
  };
}

function getZoneForDist(dist: number): ZoneId {
  if (dist <= 14) return 1;
  if (dist <= 24) return 2;
  return 3;
}

function rebuildNavGrid(obstacles: readonly Obstacle[], hazards: readonly HazardZone[]): NavCell[][] {
  const grid = createEmptyGrid();

  for (const obs of obstacles) {
    const minGx = Math.max(0, Math.floor(obs.x - obs.radius - 0.5 + WORLD_HALF));
    const maxGx = Math.min(WORLD_SIZE - 1, Math.ceil(obs.x + obs.radius + 0.5 + WORLD_HALF));
    const minGz = Math.max(0, Math.floor(obs.z - obs.radius - 0.5 + WORLD_HALF));
    const maxGz = Math.min(WORLD_SIZE - 1, Math.ceil(obs.z + obs.radius + 0.5 + WORLD_HALF));
    const blockRadius = obs.radius + 0.35;
    const blockRadiusSq = blockRadius * blockRadius;

    for (let gx = minGx; gx <= maxGx; gx++) {
      const col = grid[gx];
      if (!col) continue;
      for (let gz = minGz; gz <= maxGz; gz++) {
        const center = gridToWorld(gx, gz);
        // Never block inside the camp safe radius
        if (Math.hypot(center.x, center.z) <= CAMP_SAFE_RADIUS) {
          continue;
        }
        if (distSq(center.x, center.z, obs.x, obs.z) <= blockRadiusSq) {
          col[gz] = "blocked";
        }
      }
    }
  }

  for (const haz of hazards) {
    const minGx = Math.max(0, Math.floor(haz.x - haz.radius + WORLD_HALF));
    const maxGx = Math.min(WORLD_SIZE - 1, Math.ceil(haz.x + haz.radius + WORLD_HALF));
    const minGz = Math.max(0, Math.floor(haz.z - haz.radius + WORLD_HALF));
    const maxGz = Math.min(WORLD_SIZE - 1, Math.ceil(haz.z + haz.radius + WORLD_HALF));
    const hazRadiusSq = haz.radius * haz.radius;

    for (let gx = minGx; gx <= maxGx; gx++) {
      const col = grid[gx];
      if (!col) continue;
      for (let gz = minGz; gz <= maxGz; gz++) {
        if (col[gz] !== "walkable") continue;
        const center = gridToWorld(gx, gz);
        if (Math.hypot(center.x, center.z) <= CAMP_SAFE_RADIUS) {
          continue;
        }
        if (distSq(center.x, center.z, haz.x, haz.z) <= hazRadiusSq) {
          col[gz] = "hazard";
        }
      }
    }
  }

  return grid;
}

function computeReachableCells(grid: readonly (readonly NavCell[])[]): Uint8Array {
  const visited = new Uint8Array(WORLD_SIZE * WORLD_SIZE);
  const start = worldToGrid(CAMP_CENTER);
  if (getNavCell(grid, start.gx, start.gz) === "blocked") {
    return visited;
  }

  const queue: number[] = [start.gx * WORLD_SIZE + start.gz];
  visited[start.gx * WORLD_SIZE + start.gz] = 1;

  const dirs: ReadonlyArray<{ dx: number; dz: number }> = [
    { dx: 0, dz: -1 },
    { dx: 1, dz: -1 },
    { dx: 1, dz: 0 },
    { dx: 1, dz: 1 },
    { dx: 0, dz: 1 },
    { dx: -1, dz: 1 },
    { dx: -1, dz: 0 },
    { dx: -1, dz: -1 },
  ];

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    if (idx === undefined) break;
    const gx = Math.floor(idx / WORLD_SIZE);
    const gz = idx % WORLD_SIZE;

    for (const dir of dirs) {
      if (!canStep(grid, gx, gz, dir.dx, dir.dz, false)) continue;
      const nx = gx + dir.dx;
      const nz = gz + dir.dz;
      const nIdx = nx * WORLD_SIZE + nz;
      if (visited[nIdx] === 1) continue;
      visited[nIdx] = 1;
      queue.push(nIdx);
    }
  }

  return visited;
}

function isReachableCell(reachable: Uint8Array, gx: number, gz: number): boolean {
  return reachable[gx * WORLD_SIZE + gz] === 1;
}

function generateObstacles(rng: SeededRng): Obstacle[] {
  const obstacles: Obstacle[] = [];

  const zoneConfigs: ReadonlyArray<{
    zone: ZoneId;
    count: number;
    minR: number;
    maxR: number;
    kinds: readonly ObstacleKind[];
  }> = [
    { zone: 1, count: 9, minR: 0.7, maxR: 1.15, kinds: ["rock", "tree"] },
    { zone: 2, count: 18, minR: 0.85, maxR: 1.5, kinds: ["ruin", "rock", "tree"] },
    { zone: 3, count: 24, minR: 0.9, maxR: 1.65, kinds: ["ruin", "rock"] },
  ];

  let counter = 1;
  for (const cfg of zoneConfigs) {
    const bounds = ZONE_BOUNDS[cfg.zone];
    for (let i = 0; i < cfg.count; i++) {
      for (let attempt = 0; attempt < 30; attempt++) {
        const radius = roundCoord(rng.range(cfg.minR, cfg.maxR));
        const pos = sampleRingPoint(rng, bounds.minDist + radius, bounds.maxDist - 0.5);
        const d = Math.hypot(pos.x, pos.z);
        if (d - radius <= CAMP_SAFE_RADIUS + 0.3) continue;
        if (getZoneForDist(d) !== cfg.zone) continue;

        const overlaps = obstacles.some(
          (o) => Math.hypot(o.x - pos.x, o.z - pos.z) < o.radius + radius + 1.1
        );
        if (overlaps) continue;

        obstacles.push({
          id: `obs_${counter++}`,
          x: pos.x,
          z: pos.z,
          radius,
          kind: rng.pick(cfg.kinds),
          zone: cfg.zone,
        });
        break;
      }
    }
  }

  return obstacles;
}

function generateHazards(rng: SeededRng, obstacles: readonly Obstacle[]): HazardZone[] {
  const hazards: HazardZone[] = [];
  const specs: ReadonlyArray<{
    zone: 2 | 3;
    count: number;
    minR: number;
    maxR: number;
    damagePerTick: number;
  }> = [
    { zone: 2, count: 5, minR: 2.0, maxR: 2.8, damagePerTick: 4 },
    { zone: 3, count: 6, minR: 2.2, maxR: 3.4, damagePerTick: 6 },
  ];

  let counter = 1;
  for (const spec of specs) {
    const bounds = ZONE_BOUNDS[spec.zone];
    for (let i = 0; i < spec.count; i++) {
      for (let attempt = 0; attempt < 40; attempt++) {
        const radius = roundCoord(rng.range(spec.minR, spec.maxR));
        const pos = sampleRingPoint(
          rng,
          bounds.minDist + radius * 0.4,
          bounds.maxDist - radius * 0.4
        );
        const d = Math.hypot(pos.x, pos.z);
        if (d - radius <= CAMP_SAFE_RADIUS + 0.5) continue;
        if (getZoneForDist(d) !== spec.zone) continue;

        const overlapsHazard = hazards.some(
          (h) => Math.hypot(h.x - pos.x, h.z - pos.z) < h.radius + radius + 2.0
        );
        if (overlapsHazard) continue;

        const overlapsObstacleCenter = obstacles.some(
          (o) => Math.hypot(o.x - pos.x, o.z - pos.z) < o.radius + 0.5
        );
        if (overlapsObstacleCenter) continue;

        hazards.push({
          id: `haz_${counter++}`,
          x: pos.x,
          z: pos.z,
          radius,
          damagePerTick: spec.damagePerTick,
          slowFactor: 0.4,
          zone: spec.zone,
        });
        break;
      }
    }
  }

  return hazards;
}

function findReachablePosition(
  rng: SeededRng,
  grid: readonly (readonly NavCell[])[],
  reachable: Uint8Array,
  obstacles: readonly Obstacle[],
  zone: ZoneId,
  occupied: readonly Vec2[],
  minSpacing: number,
  angleSector?: { min: number; max: number },
  allowHazardFallback = false
): Vec2 {
  const bounds = ZONE_BOUNDS[zone];
  const angleMin = angleSector?.min ?? 0;
  const angleMax = angleSector?.max ?? Math.PI * 2;

  for (let pass = 0; pass < 2; pass++) {
    const requireWalkableOnly = pass === 0;
    for (let attempt = 0; attempt < 120; attempt++) {
      const candidate = sampleRingPoint(
        rng,
        bounds.minDist + 0.5,
        bounds.maxDist - 0.5,
        angleMin,
        angleMax
      );
      const d = Math.hypot(candidate.x, candidate.z);
      if (getZoneForDist(d) !== zone) continue;

      const cellCoord = worldToGrid(candidate);
      const cell = getNavCell(grid, cellCoord.gx, cellCoord.gz);
      if (cell === "blocked") continue;
      if (requireWalkableOnly && cell !== "walkable") continue;
      if (!isReachableCell(reachable, cellCoord.gx, cellCoord.gz)) continue;

      const nearObstacle = obstacles.some(
        (o) => Math.hypot(o.x - candidate.x, o.z - candidate.z) < o.radius + 0.85
      );
      if (nearObstacle) continue;

      const tooClose = occupied.some(
        (p) => Math.hypot(p.x - candidate.x, p.z - candidate.z) < minSpacing
      );
      if (tooClose) continue;

      return candidate;
    }
    if (!allowHazardFallback) break;
  }

  // Deterministic scan fallback over all reachable cells in the target zone
  for (let gx = 1; gx < WORLD_SIZE - 1; gx++) {
    for (let gz = 1; gz < WORLD_SIZE - 1; gz++) {
      if (!isReachableCell(reachable, gx, gz)) continue;
      const cell = getNavCell(grid, gx, gz);
      if (cell === "blocked") continue;
      if (!allowHazardFallback && cell !== "walkable") continue;
      const worldPos = gridToWorld(gx, gz);
      const d = Math.hypot(worldPos.x, worldPos.z);
      if (d <= CAMP_SAFE_RADIUS || getZoneForDist(d) !== zone) continue;
      const tooClose = occupied.some(
        (p) => Math.hypot(p.x - worldPos.x, p.z - worldPos.z) < minSpacing * 0.5
      );
      if (!tooClose) {
        return { x: roundCoord(worldPos.x), z: roundCoord(worldPos.z) };
      }
    }
  }

  // Ultimate fallback: scan without spacing filter (still reachable & inside zone)
  for (let gx = 1; gx < WORLD_SIZE - 1; gx++) {
    for (let gz = 1; gz < WORLD_SIZE - 1; gz++) {
      if (!isReachableCell(reachable, gx, gz)) continue;
      if (getNavCell(grid, gx, gz) === "blocked") continue;
      const worldPos = gridToWorld(gx, gz);
      const d = Math.hypot(worldPos.x, worldPos.z);
      if (d > CAMP_SAFE_RADIUS && getZoneForDist(d) === zone) {
        return { x: roundCoord(worldPos.x), z: roundCoord(worldPos.z) };
      }
    }
  }

  throw new Error(`No reachable position found in zone ${zone}`);
}

function ensureCampPathClear(obstacles: Obstacle[], hazards: HazardZone[]): {
  grid: NavCell[][];
  reachable: Uint8Array;
} {
  let grid = rebuildNavGrid(obstacles, hazards);
  let reachable = computeReachableCells(grid);

  // Verify each zone has plentiful reachable walkable cells; otherwise prune offending obstacles.
  for (const zone of [1, 2, 3] as const) {
    let reachableCount = 0;
    for (let gx = 0; gx < WORLD_SIZE; gx++) {
      for (let gz = 0; gz < WORLD_SIZE; gz++) {
        if (!isReachableCell(reachable, gx, gz)) continue;
        if (getNavCell(grid, gx, gz) !== "walkable") continue;
        const pos = gridToWorld(gx, gz);
        const d = Math.hypot(pos.x, pos.z);
        if (d > CAMP_SAFE_RADIUS && getZoneForDist(d) === zone) {
          reachableCount++;
        }
      }
    }
    if (reachableCount < 30) {
      // Remove obstacles in this zone that isolate cells and rebuild
      for (let i = obstacles.length - 1; i >= 0; i--) {
        const obs = obstacles[i];
        if (obs && obs.zone === zone) {
          obstacles.splice(i, 1);
          if (i % 2 === 0) break;
        }
      }
      grid = rebuildNavGrid(obstacles, hazards);
      reachable = computeReachableCells(grid);
    }
  }

  return { grid, reachable };
}

function generateHardwarePickups(
  rng: SeededRng,
  grid: readonly (readonly NavCell[])[],
  reachable: Uint8Array,
  obstacles: readonly Obstacle[]
): HardwarePickup[] {
  const pickups: HardwarePickup[] = [];
  const occupied: Vec2[] = [];

  for (let i = 0; i < HARDWARE_SPAWN_PLAN.length; i++) {
    const plan = HARDWARE_SPAWN_PLAN[i];
    if (!plan) continue;
    const sectorSpan = (Math.PI * 2) / HARDWARE_SPAWN_PLAN.length;
    const sectorStart = i * sectorSpan;
    const pos = findReachablePosition(
      rng,
      grid,
      reachable,
      obstacles,
      plan.zone,
      occupied,
      4.0,
      { min: sectorStart, max: sectorStart + sectorSpan },
      true
    );
    occupied.push(pos);

    pickups.push({
      id: `hw_${plan.hardwareId}`,
      hardwareId: plan.hardwareId,
      x: pos.x,
      z: pos.z,
      zone: plan.zone,
      collected: false,
    });
  }

  return pickups;
}

function generateLootNodes(
  rng: SeededRng,
  grid: readonly (readonly NavCell[])[],
  reachable: Uint8Array,
  obstacles: readonly Obstacle[],
  existingOccupied: readonly Vec2[]
): LootNode[] {
  const lootNodes: LootNode[] = [];
  const occupied: Vec2[] = [...existingOccupied];

  const zoneLootSpecs: ReadonlyArray<{
    zone: ZoneId;
    count: number;
    tier: 1 | 2 | 3;
    resourceType: "scrap" | "core_shard" | "rare_core";
    amount: number;
    collectTicks: number;
  }> = [
    { zone: 1, count: 12, tier: 1, resourceType: "scrap", amount: 2, collectTicks: 4 },
    { zone: 2, count: 10, tier: 2, resourceType: "core_shard", amount: 1, collectTicks: 6 },
    { zone: 3, count: 8, tier: 3, resourceType: "rare_core", amount: 1, collectTicks: 8 },
  ];

  let counter = 1;
  for (const spec of zoneLootSpecs) {
    const sectorSpan = (Math.PI * 2) / spec.count;
    for (let i = 0; i < spec.count; i++) {
      const pos = findReachablePosition(
        rng,
        grid,
        reachable,
        obstacles,
        spec.zone,
        occupied,
        2.5,
        { min: i * sectorSpan, max: (i + 1) * sectorSpan },
        true
      );
      occupied.push(pos);
      lootNodes.push({
        id: `loot_${counter++}`,
        x: pos.x,
        z: pos.z,
        zone: spec.zone,
        tier: spec.tier,
        resourceType: spec.resourceType,
        amount: spec.amount,
        collectTicks: spec.collectTicks,
        collected: false,
      });
    }
  }

  return lootNodes;
}

function generateEnemies(
  rng: SeededRng,
  grid: readonly (readonly NavCell[])[],
  reachable: Uint8Array,
  obstacles: readonly Obstacle[],
  lootNodes: readonly LootNode[]
): Enemy[] {
  const enemies: Enemy[] = [];
  const occupied: Vec2[] = [];

  const createPatrolWaypoints = (anchor: Vec2, zone: ZoneId, count: number): Vec2[] => {
    const waypoints: Vec2[] = [anchor];
    const baseAngle = Math.atan2(anchor.z, anchor.x);
    for (let i = 1; i < count; i++) {
      const wp = findReachablePosition(
        rng,
        grid,
        reachable,
        obstacles,
        zone,
        waypoints,
        3.0,
        { min: baseAngle - 0.8, max: baseAngle + 0.8 },
        true
      );
      // Ensure patrol legs are navigable
      if (findPath(grid, anchor, wp).length > 0) {
        waypoints.push(wp);
      }
    }
    return waypoints;
  };

  // Zone 1: 1 light Tier-1 patrol
  const z1Start = findReachablePosition(
    rng,
    grid,
    reachable,
    obstacles,
    1,
    occupied,
    4.0,
    { min: 0, max: Math.PI * 2 },
    false
  );
  // Keep Zone 1 patrol in outer Zone 1 so camp edge stays gentle
  const z1Outer =
    Math.hypot(z1Start.x, z1Start.z) < 9.5
      ? findReachablePosition(
          rng,
          grid,
          reachable,
          obstacles,
          1,
          [...occupied, z1Start],
          3.0,
          undefined,
          false
        )
      : z1Start;
  occupied.push(z1Outer);
  enemies.push({
    id: "enemy_z1_1",
    kind: "patrol",
    zone: 1,
    x: z1Outer.x,
    z: z1Outer.z,
    hp: 30,
    maxHp: 30,
    speed: 1.6,
    sightRadius: 6.0,
    damage: 6,
    threatLevel: 1,
    waypoints: createPatrolWaypoints(z1Outer, 1, 2),
  });

  // Zone 2: 4 patrol enemies spread across sectors
  const z2Count = 4;
  const z2Sector = (Math.PI * 2) / z2Count;
  for (let i = 0; i < z2Count; i++) {
    const pos = findReachablePosition(
      rng,
      grid,
      reachable,
      obstacles,
      2,
      occupied,
      6.0,
      { min: i * z2Sector, max: (i + 1) * z2Sector },
      false
    );
    occupied.push(pos);
    enemies.push({
      id: `enemy_z2_${i + 1}`,
      kind: "patrol",
      zone: 2,
      x: pos.x,
      z: pos.z,
      hp: 45,
      maxHp: 45,
      speed: 2.0,
      sightRadius: 6.0,
      damage: 10,
      threatLevel: i % 2 === 0 ? 2 : 1,
      waypoints: createPatrolWaypoints(pos, 2, 3),
    });
  }

  // Zone 3: 3 guardians anchored near Zone-3 loot nodes
  const z3Loot = lootNodes.filter((n) => n.zone === 3);
  const z3Count = 3;
  const z3Sector = (Math.PI * 2) / z3Count;
  for (let i = 0; i < z3Count; i++) {
    const guardLoot = z3Loot[Math.floor((i * z3Loot.length) / z3Count)];
    const anchor =
      guardLoot !== undefined
        ? { x: guardLoot.x, z: guardLoot.z }
        : findReachablePosition(
            rng,
            grid,
            reachable,
            obstacles,
            3,
            occupied,
            7.0,
            { min: i * z3Sector, max: (i + 1) * z3Sector },
            false
          );
    occupied.push(anchor);
    enemies.push({
      id: `enemy_z3_${i + 1}`,
      kind: "guardian",
      zone: 3,
      x: anchor.x,
      z: anchor.z,
      hp: 90,
      maxHp: 90,
      speed: 1.3,
      sightRadius: 8.0,
      damage: 18,
      threatLevel: 3,
      waypoints: createPatrolWaypoints(anchor, 3, 2),
    });
  }

  return enemies;
}

/**
 * Deterministically generates the complete 64x64 world for a given integer seed.
 */
export function generateWorld(seed: number): WorldState {
  const normalizedSeed = Math.trunc(seed);
  const rng = createRng(normalizedSeed);

  const obstacles = generateObstacles(rng);
  const hazards = generateHazards(rng, obstacles);
  const { grid, reachable } = ensureCampPathClear(obstacles, hazards);

  const hardwarePickups = generateHardwarePickups(rng, grid, reachable, obstacles);
  const pickupPositions = hardwarePickups.map((p) => ({ x: p.x, z: p.z }));
  const lootNodes = generateLootNodes(rng, grid, reachable, obstacles, pickupPositions);
  const enemies = generateEnemies(rng, grid, reachable, obstacles, lootNodes);

  const world: WorldState = {
    seed: normalizedSeed,
    size: WORLD_SIZE,
    campCenter: { ...CAMP_CENTER },
    campSafeRadius: CAMP_SAFE_RADIUS,
    navGrid: grid,
    obstacles,
    lootNodes,
    hardwarePickups,
    hazards,
    beacons: [],
    enemies,
  };

  return WorldStateSchema.parse(world);
}
