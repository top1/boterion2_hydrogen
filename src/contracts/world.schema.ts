import { z } from "zod";
import { HardwareIdSchema } from "./hardware.schema";

export const WORLD_SIZE = 64 as const;
export const WORLD_HALF = 32 as const;
export const CAMP_CENTER = { x: 0, z: 0 } as const;
export const CAMP_SAFE_RADIUS = 5.0;
export const MAX_BEACONS = 3 as const;

export const Vec2Schema = z.object({
  x: z.number().finite(),
  z: z.number().finite(),
});
export type Vec2 = z.infer<typeof Vec2Schema>;

export const ZoneIdSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type ZoneId = z.infer<typeof ZoneIdSchema>;

export const NavCellSchema = z.enum(["walkable", "blocked", "hazard"]);
export type NavCell = z.infer<typeof NavCellSchema>;

export const ObstacleKindSchema = z.enum(["rock", "ruin", "tree"]);
export type ObstacleKind = z.infer<typeof ObstacleKindSchema>;

export const ObstacleSchema = z.object({
  id: z.string().min(1),
  x: z.number().finite(),
  z: z.number().finite(),
  radius: z.number().positive(),
  kind: ObstacleKindSchema,
  zone: ZoneIdSchema,
});
export type Obstacle = z.infer<typeof ObstacleSchema>;

export const ResourceTypeSchema = z.enum(["scrap", "core_shard", "rare_core"]);
export type ResourceType = z.infer<typeof ResourceTypeSchema>;

export const LootTierSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type LootTier = z.infer<typeof LootTierSchema>;

export const LootNodeSchema = z.object({
  id: z.string().min(1),
  x: z.number().finite(),
  z: z.number().finite(),
  zone: ZoneIdSchema,
  tier: LootTierSchema,
  resourceType: ResourceTypeSchema,
  amount: z.number().int().positive(),
  collectTicks: z.number().int().positive(),
  collected: z.boolean(),
});
export type LootNode = z.infer<typeof LootNodeSchema>;

export const HardwarePickupSchema = z.object({
  id: z.string().min(1),
  hardwareId: HardwareIdSchema,
  x: z.number().finite(),
  z: z.number().finite(),
  zone: ZoneIdSchema,
  collected: z.boolean(),
});
export type HardwarePickup = z.infer<typeof HardwarePickupSchema>;

export const HazardZoneSchema = z.object({
  id: z.string().min(1),
  x: z.number().finite(),
  z: z.number().finite(),
  radius: z.number().min(1).max(6),
  damagePerTick: z.number().nonnegative(),
  slowFactor: z.number().min(0).max(1),
  zone: ZoneIdSchema,
});
export type HazardZone = z.infer<typeof HazardZoneSchema>;

export const BeaconIdSchema = z.enum(["B1", "B2", "B3"]);
export type BeaconId = z.infer<typeof BeaconIdSchema>;

export const BeaconSchema = z.object({
  id: BeaconIdSchema,
  x: z.number().finite(),
  z: z.number().finite(),
  label: z.string().optional(),
});
export type Beacon = z.infer<typeof BeaconSchema>;

export const EnemyKindSchema = z.enum(["patrol", "guardian"]);
export type EnemyKind = z.infer<typeof EnemyKindSchema>;

export const EnemySchema = z.object({
  id: z.string().min(1),
  kind: EnemyKindSchema,
  zone: ZoneIdSchema,
  x: z.number().finite(),
  z: z.number().finite(),
  hp: z.number().positive(),
  maxHp: z.number().positive(),
  speed: z.number().positive(),
  sightRadius: z.number().positive(),
  damage: z.number().nonnegative(),
  threatLevel: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  waypoints: z.array(Vec2Schema).min(1),
});
export type Enemy = z.infer<typeof EnemySchema>;

/**
 * Complete deterministic 2D world representation on [-32, +32] x [-32, +32].
 * navGrid is indexed as navGrid[gx][gz] where gx = floor(x + 32), gz = floor(z + 32) in [0..63].
 */
export const WorldStateSchema = z.object({
  seed: z.number().int(),
  size: z.literal(64),
  campCenter: Vec2Schema,
  campSafeRadius: z.number().positive(),
  navGrid: z.array(z.array(NavCellSchema).length(64)).length(64),
  obstacles: z.array(ObstacleSchema),
  lootNodes: z.array(LootNodeSchema),
  hardwarePickups: z.array(HardwarePickupSchema),
  hazards: z.array(HazardZoneSchema),
  beacons: z.array(BeaconSchema).max(3),
  enemies: z.array(EnemySchema),
});
export type WorldState = z.infer<typeof WorldStateSchema>;

export const AssetManifestEntrySchema = z.object({
  id: z.string().min(1),
  path: z.string().min(1),
  triangles: z.number().int().nonnegative(),
  sockets: z.array(z.string()),
});
export type AssetManifestEntry = z.infer<typeof AssetManifestEntrySchema>;

export const AssetsManifestSchema = z.object({
  assets: z.array(AssetManifestEntrySchema),
});
export type AssetsManifest = z.infer<typeof AssetsManifestSchema>;
