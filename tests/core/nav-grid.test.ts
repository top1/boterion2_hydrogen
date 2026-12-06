import { describe, expect, it } from "vitest";
import { NavCell, WORLD_SIZE } from "../../src/contracts";
import {
  findPath,
  getNavCell,
  gridToWorld,
  worldToGrid,
} from "../../src/core/nav-grid";

function createOpenGrid(): NavCell[][] {
  return Array.from({ length: WORLD_SIZE }, () =>
    Array.from({ length: WORLD_SIZE }, () => "walkable" as NavCell)
  );
}

describe("nav-grid", () => {
  it("converts world coordinates [-32, 32] to grid indices [0, 63] and back", () => {
    expect(worldToGrid({ x: -32, z: -32 })).toEqual({ gx: 0, gz: 0 });
    expect(worldToGrid({ x: 0, z: 0 })).toEqual({ gx: 32, gz: 32 });
    expect(worldToGrid({ x: 31.99, z: 31.99 })).toEqual({ gx: 63, gz: 63 });
    expect(worldToGrid({ x: 32, z: 32 })).toEqual({ gx: 63, gz: 63 });
    expect(worldToGrid(-40, 40)).toEqual({ gx: 0, gz: 63 });

    for (const gx of [0, 15, 32, 63]) {
      for (const gz of [0, 20, 32, 63]) {
        const worldPos = gridToWorld(gx, gz);
        expect(worldToGrid(worldPos)).toEqual({ gx, gz });
      }
    }
  });

  it("finds deterministic shortest path around blocked obstacles without corner-cutting", () => {
    const grid = createOpenGrid();
    // Vertical wall at gx = 35 from gz = 28 to gz = 36
    for (let gz = 28; gz <= 36; gz++) {
      const col = grid[35];
      if (col) col[gz] = "blocked";
    }

    const start = { x: 0, z: 0 }; // (32, 32)
    const goal = { x: 6, z: 0 }; // (38, 32)

    const pathA = findPath(grid, start, goal);
    const pathB = findPath(grid, start, goal);

    expect(pathA.length).toBeGreaterThan(0);
    expect(pathA).toEqual(pathB);
    expect(pathA[pathA.length - 1]).toEqual(goal);

    for (const pt of pathA) {
      const { gx, gz } = worldToGrid(pt);
      expect(getNavCell(grid, gx, gz)).not.toBe("blocked");
    }

    // Also test corner-cutting block: diagonal corridor blocked by two adjacent cells
    const cornerGrid = createOpenGrid();
    cornerGrid[33]![32] = "blocked";
    cornerGrid[32]![33] = "blocked";
    const cornerPath = findPath(
      cornerGrid,
      gridToWorld(32, 32),
      gridToWorld(33, 33)
    );
    expect(cornerPath.length).toBeGreaterThan(1);
    for (const pt of cornerPath) {
      const { gx, gz } = worldToGrid(pt);
      expect(getNavCell(cornerGrid, gx, gz)).not.toBe("blocked");
    }
  });

  it("returns an empty path when goal is blocked or completely enclosed", () => {
    const grid = createOpenGrid();
    const goal = { x: 8, z: 8 };
    const gCoord = worldToGrid(goal);
    grid[gCoord.gx]![gCoord.gz] = "blocked";
    expect(findPath(grid, { x: 0, z: 0 }, goal)).toEqual([]);

    // Enclose (40, 40) with a 3x3 ring of blocked cells
    const walledGrid = createOpenGrid();
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dz === 0) continue;
        walledGrid[40 + dx]![40 + dz] = "blocked";
      }
    }
    expect(findPath(walledGrid, { x: 0, z: 0 }, gridToWorld(40, 40))).toEqual([]);
  });

  it("avoids hazard cells when avoidHazards is true if a free detour exists", () => {
    const grid = createOpenGrid();
    // Place a 3-cell-thick hazard strip blocking direct east path from (32, 32) to (42, 32)
    for (let gx = 35; gx <= 38; gx++) {
      for (let gz = 30; gz <= 34; gz++) {
        grid[gx]![gz] = "hazard";
      }
    }

    const start = gridToWorld(32, 32);
    const goal = gridToWorld(42, 32);

    const directPath = findPath(grid, start, goal, { avoidHazards: false });
    const safePath = findPath(grid, start, goal, { avoidHazards: true });

    expect(directPath.length).toBeGreaterThan(0);
    expect(safePath.length).toBeGreaterThan(directPath.length);

    const directTouchesHazard = directPath.some((pt) => {
      const c = worldToGrid(pt);
      return getNavCell(grid, c.gx, c.gz) === "hazard";
    });
    const safeTouchesHazard = safePath.some((pt) => {
      const c = worldToGrid(pt);
      return getNavCell(grid, c.gx, c.gz) === "hazard";
    });

    expect(directTouchesHazard).toBe(true);
    expect(safeTouchesHazard).toBe(false);
  });
});
