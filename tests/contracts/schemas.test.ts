import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BotMindStateSchema,
  BotScriptSchema,
  CapabilityManifestSchema,
  DEFAULT_STARTER_SCRIPT,
  GADGET_CATALOG,
  HARDWARE_CATALOG,
  INITIAL_BOT_MIND_STATE,
  MorningReportSchema,
  NightResultSchema,
  NightTelemetrySchema,
  ReplayFrameSchema,
  WorldStateSchema,
} from "../../src/contracts";
// @ts-ignore? No! import dynamically or declare module? Let's test lintArchitecture cleanly via node or import.
import { execFileSync } from "node:child_process";

describe("Contracts Zod Schemas", () => {
  it("validates world.schema.ts with valid and invalid WorldState", () => {
    const navGrid = Array.from({ length: 64 }, () =>
      Array.from({ length: 64 }, () => "walkable" as const)
    );
    const validWorld = {
      seed: 42,
      size: 64 as const,
      campCenter: { x: 0, z: 0 },
      campSafeRadius: 5,
      navGrid,
      obstacles: [{ id: "obs1", x: 7, z: 2, radius: 1, kind: "rock" as const, zone: 1 as const }],
      lootNodes: [
        {
          id: "loot1",
          x: 8,
          z: -3,
          zone: 1 as const,
          tier: 1 as const,
          resourceType: "scrap" as const,
          amount: 2,
          collectTicks: 3,
          collected: false,
        },
      ],
      hardwarePickups: [
        {
          id: "hw1",
          hardwareId: "sensor_thermal" as const,
          x: 10,
          z: 4,
          zone: 1 as const,
          collected: false,
        },
      ],
      hazards: [
        {
          id: "haz1",
          x: -16,
          z: 4,
          radius: 2.5,
          damagePerTick: 4,
          slowFactor: 0.4,
          zone: 2 as const,
        },
      ],
      beacons: [{ id: "B1" as const, x: 9, z: 2 }],
      enemies: [
        {
          id: "en1",
          kind: "patrol" as const,
          zone: 2 as const,
          x: 16,
          z: 0,
          hp: 40,
          maxHp: 40,
          speed: 2,
          sightRadius: 6,
          damage: 10,
          threatLevel: 1 as const,
          waypoints: [
            { x: 16, z: 0 },
            { x: 18, z: 5 },
          ],
        },
      ],
    };

    expect(WorldStateSchema.safeParse(validWorld).success).toBe(true);

    const invalidWorld = {
      ...validWorld,
      beacons: [
        { id: "B1", x: 1, z: 1 },
        { id: "B2", x: 2, z: 2 },
        { id: "B3", x: 3, z: 3 },
        { id: "B1", x: 4, z: 4 },
      ],
    };
    expect(WorldStateSchema.safeParse(invalidWorld).success).toBe(false);
  });

  it("validates hardware.schema.ts catalogs and CapabilityManifest", () => {
    expect(Object.keys(HARDWARE_CATALOG)).toEqual([
      "sensor_thermal",
      "sensor_material",
      "cpu_tactical",
      "module_shield",
      "module_heavy_arm",
    ]);
    expect(Object.keys(GADGET_CATALOG)).toEqual([
      "gadget_visor",
      "gadget_boots",
      "gadget_decoy",
    ]);

    const validManifest = {
      installedHardware: ["sensor_thermal"],
      unlockedSensors: [
        "self.hpPct",
        "self.batteryPct",
        "self.cargoFree",
        "self.distToCamp",
        "nearestObjectDist",
        "nearestEnemyDist",
        "enemiesInRadius",
        "enemyThreatLevel",
      ],
      unlockedActions: [
        "retreatToCamp",
        "moveToBeacon",
        "collectNearest",
        "wander",
        "evadeEnemy",
        "kiteAndPulse",
      ],
      maxRules: 4,
      maxConditionsPerRule: 1,
      maxHp: 100,
      maxBattery: 300,
      speed: 2.5,
      cargoCapacity: 4,
      collectTimeFactor: 1,
      speechTier: 1,
    };
    expect(CapabilityManifestSchema.safeParse(validManifest).success).toBe(true);
    expect(
      CapabilityManifestSchema.safeParse({
        ...validManifest,
        installedHardware: ["unknown_chip"],
      }).success
    ).toBe(false);
  });

  it("validates dsl.schema.ts with valid and invalid BotScript", () => {
    expect(BotScriptSchema.safeParse(DEFAULT_STARTER_SCRIPT).success).toBe(true);

    const invalidOp = {
      scriptName: "Invalid Operator",
      rules: [
        {
          id: "r1",
          priority: 10,
          when: { all: [{ sensor: "self.hpPct", op: "!=", value: 20 }] },
          do: { action: "retreatToCamp", params: {} },
          reason: "bad op",
        },
      ],
    };
    expect(BotScriptSchema.safeParse(invalidOp).success).toBe(false);

    const tooLongName = {
      ...DEFAULT_STARTER_SCRIPT,
      scriptName: "X".repeat(41),
    };
    expect(BotScriptSchema.safeParse(tooLongName).success).toBe(false);
  });

  it("validates telemetry.schema.ts ReplayFrame, NightTelemetry and NightResult", () => {
    const validFrame = {
      tick: 1,
      botPos: { x: 1.5, z: -2 },
      botRotY: 0.4,
      botHpPct: 95,
      botBatteryPct: 99,
      activeRuleId: "r4",
      activeAction: "moveToBeacon",
      enemies: [{ id: "e1", x: 12, z: 4, alert: false }],
      events: [{ type: "loot" as const, x: 1.5, z: -2, value: 1 }],
    };
    expect(ReplayFrameSchema.safeParse(validFrame).success).toBe(true);

    const validTelemetry = {
      day: 1,
      outcome: "returned" as const,
      ticksSurvived: 120,
      endHpPct: 80,
      endBatteryPct: 60,
      lootCollected: { scrap: 3, core_shard: 1, rare_core: 0 },
      lootLost: 0,
      ruleStats: [{ ruleId: "r4", triggerCount: 40 }],
      keyMoments: [
        {
          tick: 55,
          type: "ambush",
          zone: 2 as const,
          detail: "Treffer ohne Wärmesensor",
          missingCapabilityHint: "sensor_thermal" as const,
        },
      ],
    };
    expect(NightTelemetrySchema.safeParse(validTelemetry).success).toBe(true);

    const validResult = {
      day: 1,
      seed: 42,
      outcome: "returned" as const,
      endHp: 80,
      endHpPct: 80,
      endBattery: 180,
      endBatteryPct: 60,
      lootCollected: { scrap: 3, core_shard: 1, rare_core: 0 },
      lootLost: 0,
      collectedLootNodeIds: ["loot1"],
      discoveredHardwareIds: [],
      frames: [validFrame],
      telemetry: validTelemetry,
    };
    expect(NightResultSchema.safeParse(validResult).success).toBe(true);

    const tooManyMoments = {
      ...validTelemetry,
      keyMoments: Array.from({ length: 7 }, (_, i) => ({
        tick: i,
        type: "hit",
        zone: 1,
        detail: "Treffer",
      })),
    };
    expect(NightTelemetrySchema.safeParse(tooManyMoments).success).toBe(false);
  });

  it("validates bot-mind.schema.ts BotMindState and MorningReport", () => {
    expect(BotMindStateSchema.safeParse(INITIAL_BOT_MIND_STATE).success).toBe(true);

    const validReport = {
      reportText: "KONTAKT SEKTOR 2. SCHADEN 20 %. RÜCKZUG ERFOLGREICH.",
      patchSuggestions: [
        {
          title: "Früher zurückziehen",
          reason: "HP fiel auf 35 %.",
          suggestedInstruction: "Ziehe unter 45 % HP sofort ins Camp zurück.",
        },
      ],
      memoryEntry: "Tag 1 überstanden, drei Schrottteile geborgen.",
    };
    expect(MorningReportSchema.safeParse(validReport).success).toBe(true);

    const over120Words = {
      ...validReport,
      reportText: Array.from({ length: 121 }, () => "Wort").join(" "),
    };
    expect(MorningReportSchema.safeParse(over120Words).success).toBe(false);
  });

  it("detects forbidden imports via tools/lint-arch.mjs", () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "boy-bot-lint-"));
    try {
      fs.mkdirSync(path.join(tmpRoot, "src", "core"), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, "src", "core", "bad.ts"),
        'import * as THREE from "three";\nexport const x = THREE;\n',
        "utf8"
      );

      let failed = false;
      try {
        execFileSync(process.execPath, [path.resolve("tools/lint-arch.mjs"), tmpRoot], {
          stdio: "pipe",
        });
      } catch (err) {
        failed = true;
        const e = err as { status?: number; stderr?: Buffer };
        expect(e.status).toBe(1);
        expect(e.stderr?.toString("utf8")).toContain("Forbidden external import");
      }
      expect(failed).toBe(true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
