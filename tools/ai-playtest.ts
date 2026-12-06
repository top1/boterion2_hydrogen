import {
  DEFAULT_STARTER_SCRIPT,
  HardwareId,
  INITIAL_BOT_MIND_STATE,
} from "../src/contracts";
import {
  compileBotScript,
  createLlmClientFromEnv,
  generateMorningReport,
  resolveLlmEnvConfig,
} from "../src/ai";
import {
  buildCapabilityManifest,
  generateWorld,
  placeBeacon,
  simulateNight,
  validateBotScript,
} from "../src/core";

async function main() {
  const env = resolveLlmEnvConfig();
  const client = createLlmClientFromEnv();
  const instruction =
    process.argv.slice(2).join(" ") ||
    "Sammle Kerne bei Beacon B1, weiche Gegnern auf Distanz 7 aus und kehre bei unter 30% HP zurück.";

  const installed: HardwareId[] = ["sensor_thermal", "sensor_material", "cpu_tactical"];
  const manifest = buildCapabilityManifest(installed);

  console.log(`AI Playtest (mode=${env.mode}, model=${env.model}, baseUrl=${env.baseUrl})`);
  console.log(`Instruction: "${instruction}"`);

  const compiled = await compileBotScript({
    client,
    instruction,
    manifest,
    currentScript: DEFAULT_STARTER_SCRIPT,
    validate: validateBotScript,
  });

  if (!compiled.ok) {
    console.error("Compile failed after max attempts:", compiled.errors);
    process.exit(1);
  }

  console.log(
    `Compiled "${compiled.script.scriptName}" in ${compiled.attempts} attempt(s) with ${compiled.script.rules.length} rule(s).`
  );

  let world = generateWorld(42);
  world = placeBeacon(world, { x: 10, z: 2 }, { id: "B1" }).world;

  const night = simulateNight({
    world,
    day: 2,
    seed: 42,
    installedHardware: installed,
    script: compiled.script,
  });

  const report = await generateMorningReport({
    client,
    telemetry: night.telemetry,
    mind: { ...INITIAL_BOT_MIND_STATE, speechTier: manifest.speechTier },
  });

  console.log("\n=== Morning Report ===");
  console.log(report.reportText);
  console.log("Patch suggestions:", report.patchSuggestions.map((p) => p.title).join(" | "));
  console.log("Memory:", report.memoryEntry);
}

main().catch((err) => {
  console.error("ai:playtest failed:", err);
  process.exit(1);
});
