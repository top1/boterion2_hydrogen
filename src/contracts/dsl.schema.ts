import { z } from "zod";

export const BASE_SENSORS = [
  "self.hpPct",
  "self.batteryPct",
  "self.cargoFree",
  "self.distToCamp",
  "nearestObjectDist",
] as const;

export const ALL_SENSORS = [
  ...BASE_SENSORS,
  "nearestEnemyDist",
  "enemiesInRadius",
  "enemyThreatLevel",
  "nearestLootTier",
  "nearestLootDist",
  "hazardAhead",
  "ticksRemaining",
  "shieldReady",
] as const;

export const SensorIdSchema = z.enum(ALL_SENSORS);
export type SensorId = z.infer<typeof SensorIdSchema>;

export const BASE_ACTIONS = [
  "retreatToCamp",
  "moveToBeacon",
  "collectNearest",
  "wander",
] as const;

export const ALL_ACTIONS = [
  ...BASE_ACTIONS,
  "evadeEnemy",
  "kiteAndPulse",
  "collectHighTier",
  "avoidHazard",
  "activateShield",
  "stunStrike",
] as const;

export const ActionIdSchema = z.enum(ALL_ACTIONS);
export type ActionId = z.infer<typeof ActionIdSchema>;

export const OperatorSchema = z.enum(["<", "<=", "==", ">=", ">"]);
export type Operator = z.infer<typeof OperatorSchema>;

export const ConditionSchema = z.object({
  sensor: SensorIdSchema,
  op: OperatorSchema,
  value: z.number().finite(),
});
export type Condition = z.infer<typeof ConditionSchema>;

export const BeaconTargetSchema = z.enum(["B1", "B2", "B3", "nearest"]);
export type BeaconTarget = z.infer<typeof BeaconTargetSchema>;

export const ActionParamsSchema = z
  .object({
    beaconId: BeaconTargetSchema.optional(),
    minSafeDist: z.number().positive().max(32).optional(),
    minTier: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  })
  .strict();
export type ActionParams = z.infer<typeof ActionParamsSchema>;

export const RuleSchema = z.object({
  id: z.string().min(1).max(32),
  priority: z.number().int().min(0).max(1000),
  when: z.object({
    all: z.array(ConditionSchema).min(1),
  }),
  do: z.object({
    action: ActionIdSchema,
    params: ActionParamsSchema.default({}),
  }),
  reason: z.string().min(1).max(160),
});
export type Rule = z.infer<typeof RuleSchema>;

export const BotScriptSchema = z.object({
  scriptName: z.string().min(1).max(40),
  rules: z.array(RuleSchema),
});
export type BotScript = z.infer<typeof BotScriptSchema>;

export const DEFAULT_STARTER_SCRIPT: BotScript = {
  scriptName: "Schrott-Basis-Tour",
  rules: [
    {
      id: "r1",
      priority: 100,
      when: { all: [{ sensor: "self.hpPct", op: "<=", value: 25 }] },
      do: { action: "retreatToCamp", params: {} },
      reason: "Not-Rückzug bei niedriger HP",
    },
    {
      id: "r2",
      priority: 90,
      when: { all: [{ sensor: "self.cargoFree", op: "==", value: 0 }] },
      do: { action: "retreatToCamp", params: {} },
      reason: "Cargo voll – Beute sichern",
    },
    {
      id: "r3",
      priority: 60,
      when: { all: [{ sensor: "nearestObjectDist", op: "<=", value: 6 }] },
      do: { action: "collectNearest", params: {} },
      reason: "Nahes Objekt einsammeln",
    },
    {
      id: "r4",
      priority: 30,
      when: { all: [{ sensor: "self.batteryPct", op: ">", value: 25 }] },
      do: { action: "moveToBeacon", params: { beaconId: "nearest" } },
      reason: "Nächsten Beacon ansteuern",
    },
  ],
};
