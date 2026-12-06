import { z } from "zod";
import { HardwareIdSchema, ResourceInventorySchema } from "./hardware.schema";
import { Vec2Schema, ZoneIdSchema } from "./world.schema";

export const ReplayEventTypeSchema = z.enum([
  "hit",
  "loot",
  "shield",
  "stun",
  "hazard",
  "retreat",
  "wrecked",
]);
export type ReplayEventType = z.infer<typeof ReplayEventTypeSchema>;

export const ReplayEventSchema = z.object({
  type: ReplayEventTypeSchema,
  x: z.number().finite(),
  z: z.number().finite(),
  value: z.number().finite().optional(),
});
export type ReplayEvent = z.infer<typeof ReplayEventSchema>;

export const ReplayEnemySchema = z.object({
  id: z.string().min(1),
  x: z.number().finite(),
  z: z.number().finite(),
  alert: z.boolean(),
});
export type ReplayEnemy = z.infer<typeof ReplayEnemySchema>;

export const ReplayFrameSchema = z.object({
  tick: z.number().int().nonnegative(),
  botPos: Vec2Schema,
  botRotY: z.number().finite(),
  botHpPct: z.number().min(0).max(100),
  botBatteryPct: z.number().min(0).max(100),
  activeRuleId: z.string().nullable(),
  activeAction: z.string().min(1),
  enemies: z.array(ReplayEnemySchema),
  events: z.array(ReplayEventSchema),
});
export type ReplayFrame = z.infer<typeof ReplayFrameSchema>;

export const NightOutcomeSchema = z.enum([
  "returned",
  "emergency_retreat",
  "wrecked",
]);
export type NightOutcome = z.infer<typeof NightOutcomeSchema>;

export const KeyMomentSchema = z.object({
  tick: z.number().int().nonnegative(),
  type: z.string().min(1),
  zone: ZoneIdSchema,
  detail: z.string().min(1),
  missingCapabilityHint: HardwareIdSchema.optional(),
});
export type KeyMoment = z.infer<typeof KeyMomentSchema>;

export const RuleStatSchema = z.object({
  ruleId: z.string().min(1),
  triggerCount: z.number().int().nonnegative(),
});
export type RuleStat = z.infer<typeof RuleStatSchema>;

export const NightTelemetrySchema = z.object({
  day: z.number().int().positive(),
  outcome: NightOutcomeSchema,
  ticksSurvived: z.number().int().nonnegative(),
  endHpPct: z.number().min(0).max(100),
  endBatteryPct: z.number().min(0).max(100),
  lootCollected: ResourceInventorySchema,
  lootLost: z.number().int().nonnegative(),
  ruleStats: z.array(RuleStatSchema),
  keyMoments: z.array(KeyMomentSchema).max(6),
});
export type NightTelemetry = z.infer<typeof NightTelemetrySchema>;

export const NightResultSchema = z.object({
  day: z.number().int().positive(),
  seed: z.number().int(),
  outcome: NightOutcomeSchema,
  endHp: z.number().nonnegative(),
  endHpPct: z.number().min(0).max(100),
  endBattery: z.number().nonnegative(),
  endBatteryPct: z.number().min(0).max(100),
  lootCollected: ResourceInventorySchema,
  lootLost: z.number().int().nonnegative(),
  collectedLootNodeIds: z.array(z.string()),
  discoveredHardwareIds: z.array(HardwareIdSchema),
  frames: z.array(ReplayFrameSchema).min(1),
  telemetry: NightTelemetrySchema,
});
export type NightResult = z.infer<typeof NightResultSchema>;

export const GamePhaseSchema = z.enum([
  "DAY",
  "EVENING",
  "NIGHT_REPLAY",
  "MORNING",
]);
export type GamePhase = z.infer<typeof GamePhaseSchema>;
