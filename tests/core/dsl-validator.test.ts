import { describe, expect, it } from "vitest";
import {
  BotScript,
  DEFAULT_STARTER_SCRIPT,
  HardwareId,
} from "../../src/contracts";
import {
  buildCapabilityManifest,
  computeBotPerception,
  selectActiveRule,
  validateBotScript,
} from "../../src/core";
import { generateWorld } from "../../src/core/world-gen";

describe("capability-api", () => {
  it("builds base and upgraded CapabilityManifest deterministically", () => {
    const base = buildCapabilityManifest([]);
    expect(base.maxRules).toBe(4);
    expect(base.maxConditionsPerRule).toBe(1);
    expect(base.maxHp).toBe(100);
    expect(base.cargoCapacity).toBe(4);
    expect(base.collectTimeFactor).toBe(1);
    expect(base.speechTier).toBe(1);
    expect(base.unlockedSensors).toEqual([
      "self.hpPct",
      "self.batteryPct",
      "self.cargoFree",
      "self.distToCamp",
      "nearestObjectDist",
    ]);

    const allHw: HardwareId[] = [
      "sensor_thermal",
      "sensor_material",
      "cpu_tactical",
      "module_shield",
      "module_heavy_arm",
    ];
    const full = buildCapabilityManifest(allHw);
    expect(full.maxRules).toBe(8);
    expect(full.maxConditionsPerRule).toBe(3);
    expect(full.maxHp).toBe(130);
    expect(full.cargoCapacity).toBe(8);
    expect(full.collectTimeFactor).toBe(0.5);
    expect(full.speechTier).toBe(2);
    expect(full.unlockedSensors).toContain("nearestEnemyDist");
    expect(full.unlockedSensors).toContain("hazardAhead");
    expect(full.unlockedSensors).toContain("ticksRemaining");
    expect(full.unlockedSensors).toContain("shieldReady");
    expect(full.unlockedActions).toContain("stunStrike");
  });

  it("filters BotPerception strictly to unlocked sensors", () => {
    const world = generateWorld(42);
    const state = {
      botPos: { x: 0, z: 0 },
      hp: 80,
      maxHp: 100,
      battery: 250,
      maxBattery: 300,
      cargoUsed: 1,
      cargoCapacity: 4,
      world,
      ticksRemaining: 250,
      shieldReady: true,
    };

    const p0 = computeBotPerception(state, []);
    expect(p0["self.hpPct"]).toBe(80);
    expect(p0["self.cargoFree"]).toBe(3);
    expect("nearestEnemyDist" in p0).toBe(false);
    expect("nearestLootTier" in p0).toBe(false);
    expect("hazardAhead" in p0).toBe(false);
    expect("ticksRemaining" in p0).toBe(false);
    expect("shieldReady" in p0).toBe(false);

    const pThermal = computeBotPerception(state, ["sensor_thermal"]);
    expect("nearestEnemyDist" in pThermal).toBe(true);
    expect("enemiesInRadius" in pThermal).toBe(true);
    expect("enemyThreatLevel" in pThermal).toBe(true);
    expect("nearestLootTier" in pThermal).toBe(false);

    const haz = world.hazards[0];
    if (haz) {
      const pMaterial = computeBotPerception(
        { ...state, botPos: { x: haz.x, z: haz.z } },
        ["sensor_material"]
      );
      expect(pMaterial.hazardAhead).toBe(1);
      expect("nearestLootDist" in pMaterial).toBe(true);
      expect("nearestEnemyDist" in pMaterial).toBe(false);
    }
  });
});

describe("dsl-validator", () => {
  it("accepts DEFAULT_STARTER_SCRIPT on stage-0 bot", () => {
    const manifest = buildCapabilityManifest([]);
    const res = validateBotScript(DEFAULT_STARTER_SCRIPT, manifest);
    expect(res.ok).toBe(true);
  });

  it("rejects nearestEnemyDist without sensor_thermal and accepts it with sensor_thermal", () => {
    const thermalScript: BotScript = {
      scriptName: "Thermal Evade",
      rules: [
        {
          id: "r1",
          priority: 100,
          when: { all: [{ sensor: "self.hpPct", op: "<=", value: 25 }] },
          do: { action: "retreatToCamp", params: {} },
          reason: "Rückzug bei niedriger HP",
        },
        {
          id: "r2",
          priority: 95,
          when: { all: [{ sensor: "nearestEnemyDist", op: "<=", value: 8 }] },
          do: { action: "evadeEnemy", params: { minSafeDist: 10 } },
          reason: "Gegnern ausweichen",
        },
      ],
    };

    const stage0 = buildCapabilityManifest([]);
    const rejected = validateBotScript(thermalScript, stage0);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(
        rejected.errors.some(
          (e) =>
            e.includes("r2") &&
            e.includes("nearestEnemyDist") &&
            e.includes("sensor_thermal")
        )
      ).toBe(true);
      expect(
        rejected.errors.some(
          (e) =>
            e.includes("r2") &&
            e.includes("evadeEnemy") &&
            e.includes("sensor_thermal")
        )
      ).toBe(true);
    }

    const withThermal = buildCapabilityManifest(["sensor_thermal"]);
    const accepted = validateBotScript(thermalScript, withThermal);
    expect(accepted.ok).toBe(true);
  });

  it("enforces maxRules, maxConditionsPerRule, and schema validity", () => {
    const multiRuleScript: BotScript = {
      scriptName: "Complex Tactical",
      rules: [
        {
          id: "r1",
          priority: 100,
          when: {
            all: [
              { sensor: "self.hpPct", op: "<=", value: 40 },
              { sensor: "self.distToCamp", op: ">", value: 5 },
            ],
          },
          do: { action: "retreatToCamp", params: {} },
          reason: "AND-Bedingung",
        },
        {
          id: "r2",
          priority: 80,
          when: { all: [{ sensor: "self.cargoFree", op: "==", value: 0 }] },
          do: { action: "retreatToCamp", params: {} },
          reason: "Cargo voll",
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
          priority: 40,
          when: { all: [{ sensor: "self.batteryPct", op: ">", value: 20 }] },
          do: { action: "moveToBeacon", params: { beaconId: "nearest" } },
          reason: "Beacon",
        },
        {
          id: "r5",
          priority: 10,
          when: { all: [{ sensor: "self.batteryPct", op: "<=", value: 20 }] },
          do: { action: "retreatToCamp", params: {} },
          reason: "Batterie niedrig",
        },
      ],
    };

    const stage0 = buildCapabilityManifest([]);
    const fail = validateBotScript(multiRuleScript, stage0);
    expect(fail.ok).toBe(false);
    if (!fail.ok) {
      expect(fail.errors.some((e) => e.includes("exceeding limit of 4"))).toBe(true);
      expect(fail.errors.some((e) => e.includes("Rule r1") && e.includes("conditions"))).toBe(true);
    }

    const withCpu = buildCapabilityManifest(["cpu_tactical"]);
    const pass = validateBotScript(multiRuleScript, withCpu);
    expect(pass.ok).toBe(true);

    const invalidRaw = { scriptName: "", rules: "not-an-array" };
    const badSchema = validateBotScript(invalidRaw, withCpu);
    expect(badSchema.ok).toBe(false);
  });
});

describe("dsl-interpreter", () => {
  it("selects highest priority rule and breaks ties deterministically by id ascending", () => {
    const script: BotScript = {
      scriptName: "Tiebreak Test",
      rules: [
        {
          id: "r_b",
          priority: 50,
          when: { all: [{ sensor: "self.hpPct", op: "<=", value: 100 }] },
          do: { action: "wander", params: {} },
          reason: "B",
        },
        {
          id: "r_a",
          priority: 50,
          when: { all: [{ sensor: "self.hpPct", op: "<=", value: 100 }] },
          do: { action: "collectNearest", params: {} },
          reason: "A",
        },
        {
          id: "r_high",
          priority: 90,
          when: {
            all: [
              { sensor: "self.hpPct", op: "<", value: 30 },
              { sensor: "self.batteryPct", op: ">=", value: 10 },
            ],
          },
          do: { action: "retreatToCamp", params: {} },
          reason: "High",
        },
      ],
    };

    const pickedTie = selectActiveRule(script, {
      "self.hpPct": 80,
      "self.batteryPct": 80,
    });
    expect(pickedTie?.id).toBe("r_a");

    const pickedHigh = selectActiveRule(script, {
      "self.hpPct": 25,
      "self.batteryPct": 50,
    });
    expect(pickedHigh?.id).toBe("r_high");

    // Locked/missing sensor never evaluates to true
    const pickedNone = selectActiveRule(
      {
        scriptName: "Locked Only",
        rules: [
          {
            id: "r1",
            priority: 10,
            when: { all: [{ sensor: "nearestEnemyDist", op: "<", value: 10 }] },
            do: { action: "evadeEnemy", params: {} },
            reason: "Needs thermal",
          },
        ],
      },
      { "self.hpPct": 100 }
    );
    expect(pickedNone).toBeNull();
  });
});
