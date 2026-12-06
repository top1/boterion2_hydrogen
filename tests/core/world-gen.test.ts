import { describe, expect, it } from "vitest";
import { HardwareId, WorldStateSchema } from "../../src/contracts";
import { findPath, getNavCell, worldToGrid } from "../../src/core/nav-grid";
import { createRng } from "../../src/core/rng";
import { generateWorld } from "../../src/core/world-gen";

describe("rng", () => {
  it("produces deterministic Mulberry32 sequences across calls", () => {
    const a = createRng(42);
    const b = createRng(42);
    const c = createRng(43);

    const seqA = Array.from({ length: 10 }, () => a.next());
    const seqB = Array.from({ length: 10 }, () => b.next());
    const seqC = Array.from({ length: 10 }, () => c.next());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const val of seqA) {
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThan(1);
    }

    for (let i = 0; i < 50; i++) {
      const r = a.range(-5, 5);
      expect(r).toBeGreaterThanOrEqual(-5);
      expect(r).toBeLessThan(5);

      const n = a.int(1, 3);
      expect([1, 2, 3]).toContain(n);
    }

    expect(a.pick(["alpha", "beta", "gamma"])).toMatch(/^(alpha|beta|gamma)$/);
    expect(() => a.pick([])).toThrow();
  });
});

describe("world-gen", () => {
  it("generates bit-identical WorldState JSON for identical seed", () => {
    const w1 = generateWorld(42);
    const w2 = generateWorld(42);
    const w3 = generateWorld(101);

    expect(JSON.stringify(w1)).toBe(JSON.stringify(w2));
    expect(JSON.stringify(w1)).not.toBe(JSON.stringify(w3));
    expect(WorldStateSchema.safeParse(w1).success).toBe(true);
    expect(WorldStateSchema.safeParse(w3).success).toBe(true);
  });

  it("keeps camp safe radius free and places entities in their proper zone rings", () => {
    const world = generateWorld(42);

    for (let gx = 0; gx < 64; gx++) {
      for (let gz = 0; gz < 64; gz++) {
        const cx = gx - 32 + 0.5;
        const cz = gz - 32 + 0.5;
        if (Math.hypot(cx, cz) <= world.campSafeRadius) {
          expect(world.navGrid[gx]?.[gz]).toBe("walkable");
        }
      }
    }

    for (const obs of world.obstacles) {
      const d = Math.hypot(obs.x, obs.z);
      expect(d - obs.radius).toBeGreaterThan(world.campSafeRadius);
    }

    for (const haz of world.hazards) {
      const d = Math.hypot(haz.x, haz.z);
      expect(d - haz.radius).toBeGreaterThan(world.campSafeRadius);
      expect([2, 3]).toContain(haz.zone);
    }

    for (const enemy of world.enemies) {
      const d = Math.hypot(enemy.x, enemy.z);
      expect(d).toBeGreaterThan(world.campSafeRadius);
      if (enemy.zone === 3) {
        expect(enemy.kind).toBe("guardian");
        expect(enemy.sightRadius).toBe(8.0);
      } else {
        expect(enemy.kind).toBe("patrol");
        expect(enemy.sightRadius).toBe(6.0);
      }
    }

    const expectedHardwareZones: Record<HardwareId, number> = {
      sensor_thermal: 1,
      sensor_material: 2,
      cpu_tactical: 2,
      module_shield: 3,
      module_heavy_arm: 3,
    };

    expect(world.hardwarePickups).toHaveLength(5);
    for (const pickup of world.hardwarePickups) {
      expect(pickup.zone).toBe(expectedHardwareZones[pickup.hardwareId]);
      const d = Math.hypot(pickup.x, pickup.z);
      if (pickup.zone === 1) expect(d).toBeGreaterThan(5);
      if (pickup.zone === 1) expect(d).toBeLessThanOrEqual(14);
      if (pickup.zone === 2) expect(d).toBeGreaterThan(14);
      if (pickup.zone === 2) expect(d).toBeLessThanOrEqual(24);
      if (pickup.zone === 3) expect(d).toBeGreaterThan(24);
      if (pickup.zone === 3) expect(d).toBeLessThanOrEqual(32);
    }
  });

  it("ensures all 5 hardware pickups and all loot nodes are reachable from camp across >= 5 seeds", () => {
    const seeds = [1, 7, 42, 1337, 9999, 2026];

    for (const seed of seeds) {
      const world = generateWorld(seed);
      expect(WorldStateSchema.safeParse(world).success).toBe(true);

      for (const pickup of world.hardwarePickups) {
        const cell = worldToGrid(pickup);
        expect(getNavCell(world.navGrid, cell.gx, cell.gz)).not.toBe("blocked");
        const path = findPath(world.navGrid, world.campCenter, {
          x: pickup.x,
          z: pickup.z,
        });
        expect(path.length).toBeGreaterThan(0);
      }

      for (const loot of world.lootNodes) {
        const cell = worldToGrid(loot);
        expect(getNavCell(world.navGrid, cell.gx, cell.gz)).not.toBe("blocked");
        const path = findPath(world.navGrid, world.campCenter, {
          x: loot.x,
          z: loot.z,
        });
        expect(path.length).toBeGreaterThan(0);
      }
    }
  });
});
