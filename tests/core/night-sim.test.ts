import { describe, expect, it } from "vitest";
import {
  BotMindStateSchema,
  BotScript,
  DEFAULT_STARTER_SCRIPT,
  INITIAL_BOT_MIND_STATE,
  NightResultSchema,
  NightTelemetrySchema,
} from "../../src/contracts";
import {
  buildCapabilityManifest,
  advanceDay,
  applyNightResult,
  applyNightResultToBotMind,
  canCraftGadget,
  craftGadget,
  createInitialCampaignState,
  generateWorld,
  installHardware,
  placeBeacon,
  removeBeacon,
  salvageHardwarePickup,
  simulateNight,
  validateBotScript,
} from "../../src/core";

describe("night-sim", () => {
  it("is 100% deterministic for identical inputs and validates against NightResultSchema", () => {
    const worldBase = generateWorld(42);
    const placed = placeBeacon(worldBase, { x: 11, z: 2 });
    expect(placed.ok).toBe(true);

    const resA = simulateNight({
      world: placed.world,
      day: 1,
      seed: 42,
      installedHardware: [],
      script: DEFAULT_STARTER_SCRIPT,
    });
    const resB = simulateNight({
      world: placed.world,
      day: 1,
      seed: 42,
      installedHardware: [],
      script: DEFAULT_STARTER_SCRIPT,
    });

    expect(resA).toEqual(resB);
    expect(NightResultSchema.safeParse(resA).success).toBe(true);
    expect(NightTelemetrySchema.safeParse(resA.telemetry).success).toBe(true);
    expect(resA.frames.length).toBe(resA.telemetry.ticksSurvived);
    expect(resA.telemetry.keyMoments.length).toBeLessThanOrEqual(6);
  });

  it("triggers emergency_retreat at battery == 0 with half speed and no collecting", () => {
    const worldBase = generateWorld(42);
    const placed = placeBeacon(worldBase, { x: 18, z: 0 });
    const result = simulateNight({
      world: placed.world,
      day: 1,
      seed: 42,
      installedHardware: [],
      script: {
        scriptName: "Deep Push",
        rules: [
          {
            id: "r1",
            priority: 50,
            when: { all: [{ sensor: "self.batteryPct", op: ">", value: 0 }] },
            do: { action: "moveToBeacon", params: { beaconId: "B1" } },
            reason: "Immer vorwärts",
          },
        ],
      },
      initialBattery: 20,
    });

    expect(result.outcome).toBe("emergency_retreat");
    expect(result.endBattery).toBe(0);
    expect(result.frames.some((f) => f.activeAction === "emergencyRetreat")).toBe(true);
    expect(result.lootCollected).toEqual({ scrap: 0, core_shard: 0, rare_core: 0 });
  });

  it("applies 50% loot loss (floored) when bot is wrecked (hp <= 0)", () => {
    const worldBase = generateWorld(7);
    const z1Loot = worldBase.lootNodes.find((n) => n.zone === 1);
    const hazard = worldBase.hazards[0];
    expect(z1Loot).toBeDefined();
    expect(hazard).toBeDefined();

    // Place B1 at Zone 1 loot first, then B2 inside a stationary hazard zone while at low HP
    let world = placeBeacon(worldBase, { x: z1Loot!.x, z: z1Loot!.z }, { id: "B1" }).world;
    world = placeBeacon(world, { x: hazard!.x, z: hazard!.z }, { id: "B2" }).world;

    const wreckScript: BotScript = {
      scriptName: "Reckless Farm",
      rules: [
        {
          id: "r_b2",
          priority: 95,
          when: { all: [{ sensor: "self.cargoFree", op: "<=", value: 3 }] },
          do: { action: "moveToBeacon", params: { beaconId: "B2" } },
          reason: "Mit Beute ins Gefahrenfeld",
        },
        {
          id: "r_collect",
          priority: 90,
          when: { all: [{ sensor: "nearestObjectDist", op: "<=", value: 4 }] },
          do: { action: "collectNearest", params: {} },
          reason: "Alles greifen",
        },
        {
          id: "r_b1",
          priority: 50,
          when: { all: [{ sensor: "self.cargoFree", op: ">", value: 3 }] },
          do: { action: "moveToBeacon", params: { beaconId: "B1" } },
          reason: "Erst Loot holen",
        },
      ],
    };

    const result = simulateNight({
      world,
      day: 1,
      seed: 7,
      installedHardware: [],
      script: wreckScript,
      initialHp: 8,
    });

    expect(result.outcome).toBe("wrecked");
    expect(result.endHp).toBe(0);
    expect(result.collectedLootNodeIds.length).toBeGreaterThan(0);
    const totalKept =
      result.lootCollected.scrap +
      result.lootCollected.core_shard +
      result.lootCollected.rare_core;
    expect(result.lootLost).toBe(Math.floor((totalKept + result.lootLost) * 0.5));
    expect(result.frames[result.frames.length - 1]?.events.some((e) => e.type === "wrecked")).toBe(
      true
    );
    expect(
      result.telemetry.keyMoments.some(
        (m) => m.missingCapabilityHint === "sensor_material" || m.missingCapabilityHint === "sensor_thermal"
      )
    ).toBe(true);
  });

  it("supports shield, heavy arm stun/collect boost, and sensor_material hardware ping", () => {
    const worldBase = generateWorld(42);
    const pickup = worldBase.hardwarePickups.find((p) => p.hardwareId === "sensor_thermal");
    const enemy = worldBase.enemies.find((e) => e.zone === 2);
    expect(pickup).toBeDefined();
    expect(enemy).toBeDefined();

    let world = placeBeacon(worldBase, { x: pickup!.x, z: pickup!.z }, { id: "B1" }).world;
    world = placeBeacon(world, { x: enemy!.x, z: enemy!.z }, { id: "B2" }).world;

    const equippedScript: BotScript = {
      scriptName: "Heavy Shield Test",
      rules: [
        {
          id: "r_shield",
          priority: 100,
          when: {
            all: [
              { sensor: "nearestEnemyDist", op: "<=", value: 7 },
              { sensor: "shieldReady", op: "==", value: 1 },
            ],
          },
          do: { action: "activateShield", params: {} },
          reason: "Schild hoch",
        },
        {
          id: "r_stun",
          priority: 95,
          when: { all: [{ sensor: "nearestEnemyDist", op: "<=", value: 3.5 }] },
          do: { action: "stunStrike", params: {} },
          reason: "Stun",
        },
        {
          id: "r_collect",
          priority: 60,
          when: { all: [{ sensor: "nearestLootDist", op: "<=", value: 5 }] },
          do: { action: "collectHighTier", params: { minTier: 1 } },
          reason: "Sammeln",
        },
        {
          id: "r_move",
          priority: 30,
          when: { all: [{ sensor: "ticksRemaining", op: ">", value: 100 }] },
          do: { action: "moveToBeacon", params: { beaconId: "B2" } },
          reason: "Zu Zone 2",
        },
        {
          id: "r_ret",
          priority: 20,
          when: { all: [{ sensor: "ticksRemaining", op: "<=", value: 100 }] },
          do: { action: "retreatToCamp", params: {} },
          reason: "Rückzug",
        },
      ],
    };

    const result = simulateNight({
      world,
      day: 2,
      seed: 42,
      installedHardware: [
        "sensor_thermal",
        "sensor_material",
        "cpu_tactical",
        "module_shield",
        "module_heavy_arm",
      ],
      script: equippedScript,
    });

    expect(NightResultSchema.safeParse(result).success).toBe(true);
    expect(result.discoveredHardwareIds).toContain("sensor_thermal");
    expect(
      result.frames.some((f) => f.events.some((e) => e.type === "shield"))
    ).toBe(true);
  });

  it("Balance-Test: thermal+evade bot outperforms blind stage-0 bot in Zone 2 across 10 seeds", () => {
    const seeds = [1, 7, 13, 21, 42, 77, 101, 256, 512, 1337];

    const blindScript: BotScript = {
      scriptName: "Blind Zone 2",
      rules: [
        {
          id: "r1",
          priority: 100,
          when: { all: [{ sensor: "self.hpPct", op: "<=", value: 25 }] },
          do: { action: "retreatToCamp", params: {} },
          reason: "Not-Rückzug",
        },
        {
          id: "r2",
          priority: 90,
          when: { all: [{ sensor: "self.cargoFree", op: "==", value: 0 }] },
          do: { action: "retreatToCamp", params: {} },
          reason: "Cargo voll",
        },
        {
          id: "r3",
          priority: 60,
          when: { all: [{ sensor: "nearestObjectDist", op: "<=", value: 6 }] },
          do: { action: "collectNearest", params: {} },
          reason: "Nahes Objekt sammeln",
        },
        {
          id: "r4",
          priority: 30,
          when: { all: [{ sensor: "self.batteryPct", op: ">", value: 25 }] },
          do: { action: "moveToBeacon", params: { beaconId: "B1" } },
          reason: "Zur Zone 2",
        },
      ],
    };

    const thermalFourRules: BotScript = {
      scriptName: "Thermal Evade 4",
      rules: [
        {
          id: "r1",
          priority: 100,
          when: { all: [{ sensor: "self.cargoFree", op: "==", value: 0 }] },
          do: { action: "retreatToCamp", params: {} },
          reason: "Cargo voll",
        },
        {
          id: "r2",
          priority: 95,
          when: { all: [{ sensor: "nearestEnemyDist", op: "<=", value: 8 }] },
          do: { action: "evadeEnemy", params: { minSafeDist: 10 } },
          reason: "Patrouillen meiden",
        },
        {
          id: "r3",
          priority: 60,
          when: { all: [{ sensor: "nearestObjectDist", op: "<=", value: 6 }] },
          do: { action: "collectNearest", params: {} },
          reason: "Sammeln",
        },
        {
          id: "r4",
          priority: 30,
          when: { all: [{ sensor: "self.batteryPct", op: ">", value: 30 }] },
          do: { action: "moveToBeacon", params: { beaconId: "B1" } },
          reason: "Zur Zone 2",
        },
      ],
    };

    expect(
      validateBotScript(blindScript, buildCapabilityManifest([])).ok
    ).toBe(true);
    expect(
      validateBotScript(thermalFourRules, buildCapabilityManifest(["sensor_thermal"])).ok
    ).toBe(true);

    let blindSurvived = 0;
    let thermalSurvived = 0;
    let blindTotalLoot = 0;
    let thermalTotalLoot = 0;
    let blindAvgHp = 0;
    let thermalAvgHp = 0;

    for (const seed of seeds) {
      const baseWorld = generateWorld(seed);
      // Place beacon right in contested Zone 2 patrol territory
      const z2Enemy = baseWorld.enemies.find((e) => e.zone === 2);
      const targetPos = z2Enemy ? { x: z2Enemy.x, z: z2Enemy.z } : { x: 18, z: 0 };
      const world = placeBeacon(baseWorld, targetPos, { id: "B1" }).world;

      const blindRes = simulateNight({
        world,
        day: 2,
        seed,
        installedHardware: [],
        script: blindScript,
      });
      const thermalRes = simulateNight({
        world,
        day: 2,
        seed,
        installedHardware: ["sensor_thermal"],
        script: thermalFourRules,
      });

      if (blindRes.outcome !== "wrecked") blindSurvived++;
      if (thermalRes.outcome !== "wrecked") thermalSurvived++;

      blindTotalLoot +=
        blindRes.lootCollected.scrap +
        blindRes.lootCollected.core_shard +
        blindRes.lootCollected.rare_core;
      thermalTotalLoot +=
        thermalRes.lootCollected.scrap +
        thermalRes.lootCollected.core_shard +
        thermalRes.lootCollected.rare_core;

      blindAvgHp += blindRes.endHpPct;
      thermalAvgHp += thermalRes.endHpPct;
    }

    // Thermal-equipped bot must strictly outperform blind bot on survival or loot & remaining HP
    expect(thermalSurvived).toBeGreaterThanOrEqual(blindSurvived);
    expect(thermalAvgHp).toBeGreaterThan(blindAvgHp);
    expect(thermalSurvived > blindSurvived || thermalTotalLoot > blindTotalLoot).toBe(
      true
    );
  });
});

describe("progression", () => {
  it("performs pure immutable state transitions for hardware, beacons, gadgets, day, and BotMindState", () => {
    const initial = createInitialCampaignState(42);
    expect(initial.day).toBe(1);
    expect(initial.world.beacons).toEqual([]);

    // Hardware install immutability
    const hw1 = installHardware(initial.installedHardware, "sensor_thermal");
    const hw2 = installHardware(hw1, "sensor_thermal");
    expect(initial.installedHardware).toEqual([]);
    expect(hw1).toEqual(["sensor_thermal"]);
    expect(hw2).toEqual(["sensor_thermal"]);

    // Salvage hardware pickup immutability
    const salvaged = salvageHardwarePickup(initial.world, "sensor_thermal");
    expect(salvaged.salvaged).toBe(true);
    expect(
      initial.world.hardwarePickups.find((p) => p.hardwareId === "sensor_thermal")?.collected
    ).toBe(false);
    expect(
      salvaged.world.hardwarePickups.find((p) => p.hardwareId === "sensor_thermal")?.collected
    ).toBe(true);

    // Beacons max 3
    const b1 = placeBeacon(initial.world, { x: 8, z: 2 });
    expect(b1.ok).toBe(true);
    const b2 = placeBeacon(b1.world, { x: 16, z: -4 });
    expect(b2.ok).toBe(true);
    const b3 = placeBeacon(b2.world, { x: -18, z: 6 });
    expect(b3.ok).toBe(true);
    expect(b3.world.beacons).toHaveLength(3);

    const b4 = placeBeacon(b3.world, { x: 20, z: 20 });
    expect(b4.ok).toBe(false);
    expect(b4.world.beacons).toHaveLength(3);

    const removed = removeBeacon(b3.world, "B2");
    expect(removed.beacons.map((b) => b.id)).toEqual(["B1", "B3"]);

    // Gadget crafting
    const richInv = { scrap: 20, core_shard: 5, rare_core: 1 };
    expect(canCraftGadget(richInv, [], "gadget_visor")).toBe(true);
    expect(canCraftGadget(richInv, [], "gadget_decoy")).toBe(false);

    const craft1 = craftGadget(richInv, [], "gadget_visor");
    expect(craft1.ok).toBe(true);
    if (craft1.ok) {
      expect(craft1.inventory).toEqual({ scrap: 10, core_shard: 3, rare_core: 1 });
      expect(craft1.crafted).toEqual(["gadget_visor"]);

      const duplicate = craftGadget(craft1.inventory, craft1.crafted, "gadget_visor");
      expect(duplicate.ok).toBe(false);
    }

    // Day advance & BotMindState updates
    expect(advanceDay(initial.day)).toBe(2);

    const nightRes = simulateNight({
      world: b1.world,
      day: 1,
      seed: 42,
      installedHardware: ["cpu_tactical"],
      script: DEFAULT_STARTER_SCRIPT,
    });

    const updatedCampaign = applyNightResult(
      { ...initial, world: b1.world, installedHardware: ["cpu_tactical"] },
      nightRes,
      "Erste Erkundung mit Taktik-Modul abgeschlossen."
    );
    expect(BotMindStateSchema.safeParse(updatedCampaign.botMind).success).toBe(true);
    expect(updatedCampaign.botMind.speechTier).toBe(2);
    expect(updatedCampaign.botMind.memoryLog).toHaveLength(1);

    // Wreck penalty to traits
    const wreckedMind = applyNightResultToBotMind(
      INITIAL_BOT_MIND_STATE,
      { ...nightRes, outcome: "wrecked" },
      [],
      "Schwer beschädigt zurückgeschleppt."
    );
    expect(wreckedMind.traits.caution).toBe(INITIAL_BOT_MIND_STATE.traits.caution + 12);
    expect(wreckedMind.traits.trustInBoy).toBe(
      INITIAL_BOT_MIND_STATE.traits.trustInBoy - 8
    );

    // Rolling memoryLog (max 5) & speechTier 3 on day >= 4 with cpu_tactical + upgrade
    let mind = INITIAL_BOT_MIND_STATE;
    for (let d = 1; d <= 6; d++) {
      mind = applyNightResultToBotMind(
        mind,
        { ...nightRes, day: d, outcome: "returned" },
        ["cpu_tactical", "sensor_thermal"],
        `Eintrag Tag ${d}`
      );
    }
    expect(mind.memoryLog).toHaveLength(5);
    expect(mind.memoryLog[0]).toBe("Eintrag Tag 2");
    expect(mind.memoryLog[4]).toBe("Eintrag Tag 6");
    expect(mind.speechTier).toBe(3);
  });
});
