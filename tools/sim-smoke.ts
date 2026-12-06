import { BotScript, DEFAULT_STARTER_SCRIPT, HardwareId } from "../src/contracts";
import {
  buildCapabilityManifest,
  generateWorld,
  placeBeacon,
  simulateNight,
  validateBotScript,
} from "../src/core";

function runScenario(label: string, seed: number, installed: HardwareId[], script: BotScript) {
  let world = generateWorld(seed);
  const b1 = placeBeacon(world, { x: 10, z: 3 }, { id: "B1", label: "Zone-1 Schrott" });
  world = b1.world;
  const b2 = placeBeacon(world, { x: 17, z: 4 }, { id: "B2", label: "Zone-2 Ruinen" });
  world = b2.world;

  const manifest = buildCapabilityManifest(installed);
  const validation = validateBotScript(script, manifest);
  if (!validation.ok) {
    throw new Error(`${label} invalid script: ${validation.errors.join("; ")}`);
  }

  const result = simulateNight({
    world,
    day: 1,
    seed,
    installedHardware: installed,
    script: validation.script,
  });

  const t = result.telemetry;
  console.log(`\n=== ${label} (Seed ${seed}) ===`);
  console.log(
    `Outcome: ${t.outcome} | Ticks: ${t.ticksSurvived}/300 | End HP: ${t.endHpPct.toFixed(
      1
    )}% | End Battery: ${t.endBatteryPct.toFixed(1)}%`
  );
  console.log(
    `Loot: scrap=${t.lootCollected.scrap}, core_shard=${t.lootCollected.core_shard}, rare_core=${t.lootCollected.rare_core} | Lost=${t.lootLost}`
  );
  console.log(
    `Frames: ${result.frames.length} | Key Moments: ${t.keyMoments.length} | Discovered HW: ${
      result.discoveredHardwareIds.join(", ") || "none"
    }`
  );
  for (const moment of t.keyMoments) {
    const hint = moment.missingCapabilityHint ? ` [hint: ${moment.missingCapabilityHint}]` : "";
    console.log(`  - [t=${moment.tick} Z${moment.zone}] (${moment.type}) ${moment.detail}${hint}`);
  }
}

const upgradedScript: BotScript = {
  scriptName: "Taktik-Sektor-2",
  rules: [
    {
      id: "u1",
      priority: 100,
      when: { all: [{ sensor: "self.hpPct", op: "<=", value: 30 }] },
      do: { action: "retreatToCamp", params: {} },
      reason: "Rückzug bei kritischen HP",
    },
    {
      id: "u2",
      priority: 95,
      when: {
        all: [
          { sensor: "nearestEnemyDist", op: "<=", value: 4.5 },
          { sensor: "shieldReady", op: "==", value: 1 },
        ],
      },
      do: { action: "activateShield", params: {} },
      reason: "Schild aktivieren bei Feindkontakt",
    },
    {
      id: "u3",
      priority: 90,
      when: { all: [{ sensor: "nearestEnemyDist", op: "<=", value: 5.0 }] },
      do: { action: "evadeEnemy", params: { minSafeDist: 7.5 } },
      reason: "Wärmesensor-Ausweichmanöver",
    },
    {
      id: "u4",
      priority: 80,
      when: { all: [{ sensor: "self.cargoFree", op: "==", value: 0 }] },
      do: { action: "retreatToCamp", params: {} },
      reason: "Cargo voll",
    },
    {
      id: "u5",
      priority: 65,
      when: { all: [{ sensor: "nearestLootDist", op: "<=", value: 8.0 }] },
      do: { action: "collectHighTier", params: { minTier: 2 } },
      reason: "Hochwertige Kerne priorisieren",
    },
    {
      id: "u6",
      priority: 40,
      when: { all: [{ sensor: "self.batteryPct", op: ">", value: 30 }] },
      do: { action: "moveToBeacon", params: { beaconId: "B2" } },
      reason: "Beacon B2 patrouillieren",
    },
  ],
};

runScenario("Stufe-0 Basis-Bot", 42, [], DEFAULT_STARTER_SCRIPT);
runScenario(
  "Upgraded Taktik-Bot (Thermal+Material+CPU+Shield+HeavyArm)",
  42,
  ["sensor_thermal", "sensor_material", "cpu_tactical", "module_shield", "module_heavy_arm"],
  upgradedScript
);
