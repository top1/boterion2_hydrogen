import {
  BASE_BOT_STATS,
  Beacon,
  BeaconId,
  BotMindState,
  BotMindStateSchema,
  BotScript,
  DEFAULT_STARTER_SCRIPT,
  GADGET_CATALOG,
  GadgetId,
  GamePhase,
  HardwareId,
  INITIAL_BOT_MIND_STATE,
  MAX_BEACONS,
  NightResult,
  ResourceInventory,
  SpeechTier,
  Vec2,
  WORLD_HALF,
  WorldState,
} from "../contracts";
import { buildCapabilityManifest } from "./capability-api";
import { generateWorld } from "./world-gen";

export interface CampaignState {
  day: number;
  phase: GamePhase;
  world: WorldState;
  installedHardware: HardwareId[];
  recoveredHardware: HardwareId[];
  craftedGadgets: GadgetId[];
  resources: ResourceInventory;
  activeScript: BotScript;
  botMind: BotMindState;
  botHp: number;
  lastNightResult: NightResult | null;
}

export type PlaceBeaconResult =
  | { ok: true; world: WorldState; beacon: Beacon }
  | { ok: false; world: WorldState; error: string };

export type CraftGadgetResult =
  | { ok: true; inventory: ResourceInventory; crafted: GadgetId[] }
  | { ok: false; inventory: ResourceInventory; crafted: GadgetId[]; error: string };

const BEACON_ORDER: readonly BeaconId[] = ["B1", "B2", "B3"];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Creates a fresh immutable CampaignState for Day 1 from a world seed.
 */
export function createInitialCampaignState(seed: number): CampaignState {
  return {
    day: 1,
    phase: "DAY",
    world: generateWorld(seed),
    installedHardware: [],
    recoveredHardware: [],
    craftedGadgets: [],
    resources: { scrap: 0, core_shard: 0, rare_core: 0 },
    activeScript: {
      scriptName: DEFAULT_STARTER_SCRIPT.scriptName,
      rules: DEFAULT_STARTER_SCRIPT.rules.map((r) => ({
        ...r,
        when: { all: r.when.all.map((c) => ({ ...c })) },
        do: { action: r.do.action, params: { ...r.do.params } },
      })),
    },
    botMind: {
      speechTier: INITIAL_BOT_MIND_STATE.speechTier,
      traits: { ...INITIAL_BOT_MIND_STATE.traits },
      memoryLog: [...INITIAL_BOT_MIND_STATE.memoryLog],
    },
    botHp: BASE_BOT_STATS.maxHp,
    lastNightResult: null,
  };
}

/**
 * Installs a hardware module onto the bot without mutating the input list.
 */
export function installHardware(
  installed: readonly HardwareId[],
  hardwareId: HardwareId
): HardwareId[] {
  if (installed.includes(hardwareId)) {
    return [...installed];
  }
  return [...installed, hardwareId];
}

/**
 * Marks a hardware pickup in the world as salvaged by the boy during the day.
 */
export function salvageHardwarePickup(
  world: WorldState,
  hardwareId: HardwareId
): { world: WorldState; salvaged: boolean } {
  let salvaged = false;
  const hardwarePickups = world.hardwarePickups.map((pickup) => {
    if (pickup.hardwareId === hardwareId && !pickup.collected) {
      salvaged = true;
      return { ...pickup, collected: true };
    }
    return pickup;
  });

  if (!salvaged) {
    return { world, salvaged: false };
  }

  return {
    world: {
      ...world,
      hardwarePickups,
    },
    salvaged: true,
  };
}

/**
 * Places a new beacon (up to MAX_BEACONS = 3) or updates an existing beacon ID immutably.
 */
export function placeBeacon(
  world: WorldState,
  pos: Vec2,
  options: { id?: BeaconId; label?: string } = {}
): PlaceBeaconResult {
  const clampedPos: Vec2 = {
    x: Math.round(clamp(pos.x, -WORLD_HALF + 0.5, WORLD_HALF - 0.5) * 100) / 100,
    z: Math.round(clamp(pos.z, -WORLD_HALF + 0.5, WORLD_HALF - 0.5) * 100) / 100,
  };

  if (options.id) {
    const existingIndex = world.beacons.findIndex((b) => b.id === options.id);
    if (existingIndex >= 0) {
      const updatedBeacon: Beacon = {
        id: options.id,
        x: clampedPos.x,
        z: clampedPos.z,
        ...(options.label !== undefined ? { label: options.label } : {}),
      };
      const beacons = world.beacons.map((b, idx) =>
        idx === existingIndex ? updatedBeacon : b
      );
      return {
        ok: true,
        world: { ...world, beacons },
        beacon: updatedBeacon,
      };
    }
  }

  if (world.beacons.length >= MAX_BEACONS) {
    return {
      ok: false,
      world,
      error: `Maximal ${MAX_BEACONS} Beacons erlaubt`,
    };
  }

  const usedIds = new Set(world.beacons.map((b) => b.id));
  const assignedId =
    options.id ?? BEACON_ORDER.find((candidate) => !usedIds.has(candidate));

  if (!assignedId) {
    return {
      ok: false,
      world,
      error: `Kein freier Beacon-Slot verfügbar (max ${MAX_BEACONS})`,
    };
  }

  const beacon: Beacon = {
    id: assignedId,
    x: clampedPos.x,
    z: clampedPos.z,
    ...(options.label !== undefined ? { label: options.label } : {}),
  };

  return {
    ok: true,
    world: {
      ...world,
      beacons: [...world.beacons, beacon],
    },
    beacon,
  };
}

/**
 * Removes a beacon by ID immutably.
 */
export function removeBeacon(world: WorldState, id: BeaconId): WorldState {
  const filtered = world.beacons.filter((b) => b.id !== id);
  if (filtered.length === world.beacons.length) {
    return world;
  }
  return {
    ...world,
    beacons: filtered,
  };
}

/**
 * Checks whether the player can craft a given Boy gadget.
 */
export function canCraftGadget(
  inventory: ResourceInventory,
  crafted: readonly GadgetId[],
  gadgetId: GadgetId
): boolean {
  if (crafted.includes(gadgetId)) return false;
  const spec = GADGET_CATALOG[gadgetId];
  return (
    inventory.scrap >= spec.cost.scrap &&
    inventory.core_shard >= spec.cost.core_shard &&
    inventory.rare_core >= spec.cost.rare_core
  );
}

/**
 * Purely crafts a Boy tech gadget, deducting resource costs without mutation.
 */
export function craftGadget(
  inventory: ResourceInventory,
  crafted: readonly GadgetId[],
  gadgetId: GadgetId
): CraftGadgetResult {
  if (crafted.includes(gadgetId)) {
    return {
      ok: false,
      inventory,
      crafted: [...crafted],
      error: `Gadget '${gadgetId}' wurde bereits gebaut`,
    };
  }

  const spec = GADGET_CATALOG[gadgetId];
  if (
    inventory.scrap < spec.cost.scrap ||
    inventory.core_shard < spec.cost.core_shard ||
    inventory.rare_core < spec.cost.rare_core
  ) {
    return {
      ok: false,
      inventory,
      crafted: [...crafted],
      error: `Nicht genügend Ressourcen für ${spec.name}`,
    };
  }

  return {
    ok: true,
    inventory: {
      scrap: inventory.scrap - spec.cost.scrap,
      core_shard: inventory.core_shard - spec.cost.core_shard,
      rare_core: inventory.rare_core - spec.cost.rare_core,
    },
    crafted: [...crafted, gadgetId],
  };
}

/**
 * Advances the day counter by 1.
 */
export function advanceDay(day: number): number {
  return day + 1;
}

/**
 * Computes the next BotMindState after a night run, updating speechTier, traits, and memoryLog.
 */
export function applyNightResultToBotMind(
  mind: BotMindState,
  result: NightResult,
  installedHardware: readonly HardwareId[],
  memoryEntry?: string
): BotMindState {
  const manifest = buildCapabilityManifest(installedHardware);
  let speechTier: SpeechTier =
    manifest.speechTier > mind.speechTier ? manifest.speechTier : mind.speechTier;
  if (
    result.day >= 4 &&
    installedHardware.includes("cpu_tactical") &&
    installedHardware.length >= 2
  ) {
    speechTier = 3;
  }

  let { caution, trustInBoy, curiosity } = mind.traits;
  const totalLoot =
    result.lootCollected.scrap +
    result.lootCollected.core_shard +
    result.lootCollected.rare_core;

  if (result.outcome === "wrecked") {
    caution += 12;
    trustInBoy -= 8;
  } else if (result.outcome === "emergency_retreat") {
    caution += 6;
    curiosity -= 2;
  } else {
    // returned safely
    if (totalLoot >= 4) {
      trustInBoy += 6;
      curiosity += 5;
    } else {
      trustInBoy += 3;
      curiosity += 2;
    }
  }

  const trimmedMemory = memoryEntry?.trim();
  const nextEntry =
    trimmedMemory && trimmedMemory.length > 0
      ? trimmedMemory
      : `Tag ${result.day}: ${result.outcome} (${totalLoot} Beute).`;

  const memoryLog = [...mind.memoryLog, nextEntry].slice(-5);

  return BotMindStateSchema.parse({
    speechTier,
    traits: {
      caution: clamp(caution, 0, 100),
      trustInBoy: clamp(trustInBoy, 0, 100),
      curiosity: clamp(curiosity, 0, 100),
    },
    memoryLog,
  });
}

/**
 * Applies a NightResult to CampaignState immutably (loot, collected nodes, HP, BotMindState).
 */
export function applyNightResult(
  campaign: CampaignState,
  result: NightResult,
  memoryEntry?: string
): CampaignState {
  const collectedSet = new Set(result.collectedLootNodeIds);
  const manifest = buildCapabilityManifest(campaign.installedHardware);

  const nextWorld: WorldState = {
    ...campaign.world,
    lootNodes: campaign.world.lootNodes.map((node) =>
      collectedSet.has(node.id) ? { ...node, collected: true } : node
    ),
  };

  const nextResources: ResourceInventory = {
    scrap: campaign.resources.scrap + result.lootCollected.scrap,
    core_shard: campaign.resources.core_shard + result.lootCollected.core_shard,
    rare_core: campaign.resources.rare_core + result.lootCollected.rare_core,
  };

  // Wrecked bot starts next day with 30% HP per SPEC §6; intact return repairs/keeps at least 30%
  const nextBotHp =
    result.outcome === "wrecked"
      ? Math.round(manifest.maxHp * 0.3)
      : manifest.maxHp;

  const nextMind = applyNightResultToBotMind(
    campaign.botMind,
    result,
    campaign.installedHardware,
    memoryEntry
  );

  return {
    ...campaign,
    world: nextWorld,
    resources: nextResources,
    botHp: nextBotHp,
    botMind: nextMind,
    lastNightResult: result,
  };
}
