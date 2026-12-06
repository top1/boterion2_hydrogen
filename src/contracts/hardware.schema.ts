import { z } from "zod";
import { ActionIdSchema, SensorIdSchema } from "./dsl.schema";

export const SocketNameSchema = z.enum([
  "SOCKET_HEAD",
  "SOCKET_LEFT_ARM",
  "SOCKET_RIGHT_ARM",
  "SOCKET_BACK",
]);
export type SocketName = z.infer<typeof SocketNameSchema>;

export const HardwareIdSchema = z.enum([
  "sensor_thermal",
  "sensor_material",
  "cpu_tactical",
  "module_shield",
  "module_heavy_arm",
]);
export type HardwareId = z.infer<typeof HardwareIdSchema>;

export const BASE_BOT_STATS = {
  id: "chassis_scrap" as const,
  maxHp: 100,
  maxBattery: 300,
  speed: 2.5,
  cargoCapacity: 4,
  maxRules: 4,
  maxConditionsPerRule: 1,
  collectTimeFactor: 1,
  speechTier: 1 as const,
};

export const HardwareStatBonusesSchema = z.object({
  maxHpBonus: z.number().int().nonnegative().optional(),
  cargoSlotsBonus: z.number().int().nonnegative().optional(),
  maxRulesBonus: z.number().int().nonnegative().optional(),
  maxConditionsPerRuleBonus: z.number().int().nonnegative().optional(),
  collectTimeMultiplier: z.number().positive().optional(),
  minSpeechTier: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
});
export type HardwareStatBonuses = z.infer<typeof HardwareStatBonusesSchema>;

export const HardwareSpecSchema = z.object({
  id: HardwareIdSchema,
  name: z.string().min(1),
  socket: SocketNameSchema,
  description: z.string().min(1),
  unlockedSensors: z.array(SensorIdSchema),
  unlockedActions: z.array(ActionIdSchema),
  statBonuses: HardwareStatBonusesSchema,
});
export type HardwareSpec = z.infer<typeof HardwareSpecSchema>;

export const HARDWARE_CATALOG: Record<HardwareId, HardwareSpec> = {
  sensor_thermal: {
    id: "sensor_thermal",
    name: "Wärmesensor",
    socket: "SOCKET_HEAD",
    description: "Erkennt Gegnerdistanz, Bedrohungsstufe und ermöglicht Ausweichen.",
    unlockedSensors: ["nearestEnemyDist", "enemiesInRadius", "enemyThreatLevel"],
    unlockedActions: ["evadeEnemy", "kiteAndPulse"],
    statBonuses: {},
  },
  sensor_material: {
    id: "sensor_material",
    name: "Material-Scanner",
    socket: "SOCKET_HEAD",
    description: "Unterscheidet Loot-Tiers, entdeckt Gefahrenfelder und pingt Hardware.",
    unlockedSensors: ["nearestLootTier", "nearestLootDist", "hazardAhead"],
    unlockedActions: ["collectHighTier", "avoidHazard"],
    statBonuses: {},
  },
  cpu_tactical: {
    id: "cpu_tactical",
    name: "Taktik-Co-Prozessor",
    socket: "SOCKET_BACK",
    description: "Erhöht Regellimit auf 8, erlaubt AND-Bedingungen (max. 3) und Sprachstufe 2.",
    unlockedSensors: ["ticksRemaining"],
    unlockedActions: [],
    statBonuses: {
      maxRulesBonus: 4,
      maxConditionsPerRuleBonus: 2,
      minSpeechTier: 2,
    },
  },
  module_shield: {
    id: "module_shield",
    name: "Schild-Emitter",
    socket: "SOCKET_LEFT_ARM",
    description: "Gewährt +30 Max-HP und einen aktivierbaren 50-Schaden-Energieschild.",
    unlockedSensors: ["shieldReady"],
    unlockedActions: ["activateShield"],
    statBonuses: {
      maxHpBonus: 30,
    },
  },
  module_heavy_arm: {
    id: "module_heavy_arm",
    name: "Schwerlast-Arm",
    socket: "SOCKET_RIGHT_ARM",
    description: "Gewährt +4 Cargo-Slots, halbiert Sammelzeit und ermöglicht Betäubungsschlag.",
    unlockedSensors: [],
    unlockedActions: ["stunStrike"],
    statBonuses: {
      cargoSlotsBonus: 4,
      collectTimeMultiplier: 0.5,
    },
  },
};

export const CapabilityManifestSchema = z.object({
  installedHardware: z.array(HardwareIdSchema),
  unlockedSensors: z.array(SensorIdSchema),
  unlockedActions: z.array(ActionIdSchema),
  maxRules: z.number().int().positive(),
  maxConditionsPerRule: z.number().int().positive(),
  maxHp: z.number().int().positive(),
  maxBattery: z.number().int().positive(),
  speed: z.number().positive(),
  cargoCapacity: z.number().int().positive(),
  collectTimeFactor: z.number().positive(),
  speechTier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
});
export type CapabilityManifest = z.infer<typeof CapabilityManifestSchema>;

export const ResourceInventorySchema = z.object({
  scrap: z.number().int().nonnegative(),
  core_shard: z.number().int().nonnegative(),
  rare_core: z.number().int().nonnegative(),
});
export type ResourceInventory = z.infer<typeof ResourceInventorySchema>;

export const GadgetIdSchema = z.enum([
  "gadget_visor",
  "gadget_boots",
  "gadget_decoy",
]);
export type GadgetId = z.infer<typeof GadgetIdSchema>;

export const GadgetSpecSchema = z.object({
  id: GadgetIdSchema,
  name: z.string().min(1),
  cost: ResourceInventorySchema,
  effectSummary: z.string().min(1),
  cooldownSeconds: z.number().nonnegative(),
});
export type GadgetSpec = z.infer<typeof GadgetSpecSchema>;

export const GADGET_CATALOG: Record<GadgetId, GadgetSpec> = {
  gadget_visor: {
    id: "gadget_visor",
    name: "Scanner-Brille",
    cost: { scrap: 10, core_shard: 2, rare_core: 0 },
    effectSummary:
      "Zeigt Sichtkegel von Patrouillen/Wächtern und markiert Hardware-Signale durch Nebel.",
    cooldownSeconds: 0,
  },
  gadget_boots: {
    id: "gadget_boots",
    name: "Schub-Stiefel",
    cost: { scrap: 15, core_shard: 4, rare_core: 0 },
    effectSummary:
      "Aktiviert einen Dash (Spacebar, 3 s Cooldown), der kurzzeitig über Gefahrenfelder springt.",
    cooldownSeconds: 3,
  },
  gadget_decoy: {
    id: "gadget_decoy",
    name: "EMP-Lockvogel",
    cost: { scrap: 20, core_shard: 0, rare_core: 3 },
    effectSummary:
      "Wirft einen Lockvogel (E-Taste, 12 s Cooldown), der Wächter in Zone 3 weglockt.",
    cooldownSeconds: 12,
  },
};
