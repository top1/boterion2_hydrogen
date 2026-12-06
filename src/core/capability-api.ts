import {
  ActionId,
  BASE_ACTIONS,
  BASE_BOT_STATS,
  BASE_SENSORS,
  CapabilityManifest,
  CapabilityManifestSchema,
  Enemy,
  HARDWARE_CATALOG,
  HardwareId,
  SensorId,
  SpeechTier,
  Vec2,
  WorldState,
} from "../contracts";
import { getNavCell, worldToGrid } from "./nav-grid";

export const THERMAL_SCAN_RADIUS = 10.0;
export const HAZARD_LOOKAHEAD_DIST = 1.6;

export type BotPerception = Partial<Record<SensorId, number>>;

export interface BotPerceptionState {
  botPos: Vec2;
  botRotY?: number;
  hp: number;
  maxHp: number;
  battery: number;
  maxBattery: number;
  cargoUsed: number;
  cargoCapacity: number;
  world: WorldState;
  enemies?: readonly Enemy[];
  ticksRemaining?: number;
  shieldReady?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function deduplicateHardware(installed: readonly HardwareId[]): HardwareId[] {
  const seen = new Set<HardwareId>();
  const result: HardwareId[] = [];
  for (const id of installed) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

/**
 * Computes the complete CapabilityManifest (unlocked sensors, actions, and stats)
 * from the base chassis and installed hardware modules.
 */
export function buildCapabilityManifest(
  installed: readonly HardwareId[]
): CapabilityManifest {
  const uniqueInstalled = deduplicateHardware(installed);
  const sensors = new Set<SensorId>(BASE_SENSORS);
  const actions = new Set<ActionId>(BASE_ACTIONS);

  let maxRules = BASE_BOT_STATS.maxRules;
  let maxConditionsPerRule = BASE_BOT_STATS.maxConditionsPerRule;
  let maxHp = BASE_BOT_STATS.maxHp;
  const maxBattery = BASE_BOT_STATS.maxBattery;
  const speed = BASE_BOT_STATS.speed;
  let cargoCapacity = BASE_BOT_STATS.cargoCapacity;
  let collectTimeFactor = BASE_BOT_STATS.collectTimeFactor;
  let speechTier: SpeechTier = BASE_BOT_STATS.speechTier;

  for (const hwId of uniqueInstalled) {
    const spec = HARDWARE_CATALOG[hwId];
    for (const sensor of spec.unlockedSensors) {
      sensors.add(sensor);
    }
    for (const action of spec.unlockedActions) {
      actions.add(action);
    }

    const bonuses = spec.statBonuses;
    if (bonuses.maxHpBonus !== undefined) {
      maxHp += bonuses.maxHpBonus;
    }
    if (bonuses.cargoSlotsBonus !== undefined) {
      cargoCapacity += bonuses.cargoSlotsBonus;
    }
    if (bonuses.maxRulesBonus !== undefined) {
      maxRules += bonuses.maxRulesBonus;
    }
    if (bonuses.maxConditionsPerRuleBonus !== undefined) {
      maxConditionsPerRule += bonuses.maxConditionsPerRuleBonus;
    }
    if (bonuses.collectTimeMultiplier !== undefined) {
      collectTimeFactor *= bonuses.collectTimeMultiplier;
    }
    if (bonuses.minSpeechTier !== undefined && bonuses.minSpeechTier > speechTier) {
      speechTier = bonuses.minSpeechTier;
    }
  }

  return CapabilityManifestSchema.parse({
    installedHardware: uniqueInstalled,
    unlockedSensors: [...sensors],
    unlockedActions: [...actions],
    maxRules,
    maxConditionsPerRule,
    maxHp,
    maxBattery,
    speed,
    cargoCapacity,
    collectTimeFactor,
    speechTier,
  });
}

function isHazardNearOrAhead(
  world: WorldState,
  botPos: Vec2,
  botRotY: number
): boolean {
  const curCoord = worldToGrid(botPos);
  if (getNavCell(world.navGrid, curCoord.gx, curCoord.gz) === "hazard") {
    return true;
  }

  const forwardX = Math.sin(botRotY);
  const forwardZ = Math.cos(botRotY);
  const probe = {
    x: botPos.x + forwardX * HAZARD_LOOKAHEAD_DIST,
    z: botPos.z + forwardZ * HAZARD_LOOKAHEAD_DIST,
  };
  const probeCoord = worldToGrid(probe);
  if (getNavCell(world.navGrid, probeCoord.gx, probeCoord.gz) === "hazard") {
    return true;
  }

  for (const haz of world.hazards) {
    const distNow = Math.hypot(botPos.x - haz.x, botPos.z - haz.z);
    const distAhead = Math.hypot(probe.x - haz.x, probe.z - haz.z);
    if (distNow <= haz.radius + 1.2 || distAhead <= haz.radius + 0.8) {
      return true;
    }
  }

  return false;
}

/**
 * Computes filtered sensor perception for the current tick.
 * Only unlocked sensors for the installed hardware are included in the output.
 */
export function computeBotPerception(
  state: BotPerceptionState,
  installed: readonly HardwareId[]
): BotPerception {
  const manifest = buildCapabilityManifest(installed);
  const unlocked = new Set<SensorId>(manifest.unlockedSensors);
  const perception: BotPerception = {};

  const safeMaxHp = Math.max(1, state.maxHp);
  const safeMaxBattery = Math.max(1, state.maxBattery);
  const liveEnemies = (state.enemies ?? state.world.enemies).filter((e) => e.hp > 0);
  const uncollectedLoot = state.world.lootNodes.filter((n) => !n.collected);
  const uncollectedPickups = state.world.hardwarePickups.filter((p) => !p.collected);

  // Base sensors
  if (unlocked.has("self.hpPct")) {
    perception["self.hpPct"] = clamp((state.hp / safeMaxHp) * 100, 0, 100);
  }
  if (unlocked.has("self.batteryPct")) {
    perception["self.batteryPct"] = clamp(
      (state.battery / safeMaxBattery) * 100,
      0,
      100
    );
  }
  if (unlocked.has("self.cargoFree")) {
    perception["self.cargoFree"] = Math.max(0, state.cargoCapacity - state.cargoUsed);
  }
  if (unlocked.has("self.distToCamp")) {
    perception["self.distToCamp"] = Math.hypot(
      state.botPos.x - state.world.campCenter.x,
      state.botPos.z - state.world.campCenter.z
    );
  }
  if (unlocked.has("nearestObjectDist")) {
    let minObjDist = 999;
    for (const node of uncollectedLoot) {
      const d = Math.hypot(node.x - state.botPos.x, node.z - state.botPos.z);
      if (d < minObjDist) minObjDist = d;
    }
    for (const pickup of uncollectedPickups) {
      const d = Math.hypot(pickup.x - state.botPos.x, pickup.z - state.botPos.z);
      if (d < minObjDist) minObjDist = d;
    }
    for (const enemy of liveEnemies) {
      const d = Math.hypot(enemy.x - state.botPos.x, enemy.z - state.botPos.z);
      if (d < minObjDist) minObjDist = d;
    }
    perception.nearestObjectDist = minObjDist;
  }

  // Thermal sensor
  if (
    unlocked.has("nearestEnemyDist") ||
    unlocked.has("enemiesInRadius") ||
    unlocked.has("enemyThreatLevel")
  ) {
    let nearestEnemyDist = 999;
    let enemiesInRadius = 0;
    let maxThreat = 0;

    for (const enemy of liveEnemies) {
      const d = Math.hypot(enemy.x - state.botPos.x, enemy.z - state.botPos.z);
      if (d < nearestEnemyDist) {
        nearestEnemyDist = d;
      }
      if (d <= THERMAL_SCAN_RADIUS) {
        enemiesInRadius++;
        if (enemy.threatLevel > maxThreat) {
          maxThreat = enemy.threatLevel;
        }
      }
    }

    if (unlocked.has("nearestEnemyDist")) {
      perception.nearestEnemyDist = nearestEnemyDist;
    }
    if (unlocked.has("enemiesInRadius")) {
      perception.enemiesInRadius = enemiesInRadius;
    }
    if (unlocked.has("enemyThreatLevel")) {
      perception.enemyThreatLevel = maxThreat;
    }
  }

  // Material sensor
  if (unlocked.has("nearestLootTier") || unlocked.has("nearestLootDist")) {
    let nearestLootDist = 999;
    let nearestLootTier = 0;

    for (const node of uncollectedLoot) {
      const d = Math.hypot(node.x - state.botPos.x, node.z - state.botPos.z);
      if (d < nearestLootDist) {
        nearestLootDist = d;
        nearestLootTier = node.tier;
      }
    }

    if (unlocked.has("nearestLootDist")) {
      perception.nearestLootDist = nearestLootDist;
    }
    if (unlocked.has("nearestLootTier")) {
      perception.nearestLootTier = nearestLootTier;
    }
  }

  if (unlocked.has("hazardAhead")) {
    perception.hazardAhead = isHazardNearOrAhead(
      state.world,
      state.botPos,
      state.botRotY ?? 0
    )
      ? 1
      : 0;
  }

  // Tactical CPU
  if (unlocked.has("ticksRemaining")) {
    perception.ticksRemaining = Math.max(0, state.ticksRemaining ?? safeMaxBattery);
  }

  // Shield emitter
  if (unlocked.has("shieldReady")) {
    perception.shieldReady = state.shieldReady ? 1 : 0;
  }

  return perception;
}
