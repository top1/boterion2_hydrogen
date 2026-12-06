import {
  Beacon,
  BeaconTarget,
  BotScript,
  Enemy,
  HardwareId,
  KeyMoment,
  LootNode,
  NavCell,
  NightOutcome,
  NightResult,
  NightResultSchema,
  NightTelemetry,
  ReplayEnemy,
  ReplayEvent,
  ReplayFrame,
  ResourceInventory,
  RuleStat,
  Vec2,
  WORLD_HALF,
  WorldState,
  ZoneId,
} from "../contracts";
import { buildCapabilityManifest, computeBotPerception } from "./capability-api";
import { selectActiveRule } from "./dsl-interpreter";
import { findNearestWalkableWorld, findPath, getNavCell, worldToGrid } from "./nav-grid";
import { createRng, SeededRng } from "./rng";

export const SIM_TICK_RATE_HZ = 5;
export const SIM_DT_SECONDS = 0.2;
export const MAX_NIGHT_TICKS = 300;

const CAMP_ARRIVAL_RADIUS = 2.0;
const COLLECT_SCAN_RADIUS = 6.0;
const COLLECT_TOUCH_RADIUS = 1.25;
const ENEMY_ATTACK_RADIUS = 1.65;
const ENEMY_ATTACK_COOLDOWN_TICKS = 4;
const SHIELD_DURATION_TICKS = 20;
const SHIELD_ABSORB_AMOUNT = 50;
const SHIELD_COOLDOWN_TICKS = 60;
const STUN_RANGE = 3.5;
const STUN_DURATION_TICKS = 15;
const STUN_COOLDOWN_TICKS = 50;
const STUN_DAMAGE = 15;
const PULSE_RANGE = 7.0;
const PULSE_COOLDOWN_TICKS = 8;
const PULSE_DAMAGE = 6;
const HARDWARE_PING_RADIUS = 8.0;

export interface SimulateNightParams {
  world: WorldState;
  day: number;
  seed: number;
  installedHardware: readonly HardwareId[];
  script: BotScript;
  initialHp?: number;
  initialBattery?: number;
}

interface SimEnemy extends Enemy {
  waypointIndex: number;
  stunTicks: number;
  attackCooldown: number;
  alert: boolean;
}

interface PrioritizedMoment {
  priority: number;
  moment: KeyMoment;
}

interface SimContext {
  world: WorldState;
  rng: SeededRng;
  avoidHazards: boolean;
  collectTimeFactor: number;
  cargoCapacity: number;
  maxHp: number;
  maxBattery: number;
  installedSet: Set<HardwareId>;
  lootNodes: LootNode[];
  enemies: SimEnemy[];
  collectProgress: Map<string, number>;
  collectedLootNodeIds: string[];
  lootCollected: ResourceInventory;
  discoveredHardware: Set<HardwareId>;
  candidateMoments: PrioritizedMoment[];
  botPos: Vec2;
  botRotY: number;
  hp: number;
  battery: number;
  cargoUsed: number;
  shieldActiveTicks: number;
  shieldRemainingAbsorb: number;
  shieldCooldownTicks: number;
  stunCooldownTicks: number;
  pulseCooldownTicks: number;
  wanderTarget: Vec2 | null;
  ambushCount: number;
  hazardHitCount: number;
}

function roundNum(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function getZoneAt(pos: Vec2): ZoneId {
  const d = Math.hypot(pos.x, pos.z);
  if (d <= 14) return 1;
  if (d <= 24) return 2;
  return 3;
}

function addMoment(ctx: SimContext, priority: number, moment: KeyMoment): void {
  ctx.candidateMoments.push({ priority, moment });
}

function canOccupyWorld(grid: readonly (readonly NavCell[])[], pos: Vec2): boolean {
  if (
    pos.x < -WORLD_HALF + 0.1 ||
    pos.x > WORLD_HALF - 0.1 ||
    pos.z < -WORLD_HALF + 0.1 ||
    pos.z > WORLD_HALF - 0.1
  ) {
    return false;
  }
  const c = worldToGrid(pos);
  return getNavCell(grid, c.gx, c.gz) !== "blocked";
}

function stepPositionToward(
  pos: Vec2,
  target: Vec2,
  maxStep: number,
  grid: readonly (readonly NavCell[])[]
): { pos: Vec2; rotY: number; moved: boolean } {
  const dx = target.x - pos.x;
  const dz = target.z - pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-4 || maxStep <= 0) {
    return { pos, rotY: d >= 1e-4 ? Math.atan2(dx, dz) : 0, moved: false };
  }

  const step = Math.min(d, maxStep);
  const nx = (dx / d) * step;
  const nz = (dz / d) * step;
  const rotY = Math.atan2(dx, dz);

  const direct: Vec2 = {
    x: clamp(pos.x + nx, -WORLD_HALF + 0.2, WORLD_HALF - 0.2),
    z: clamp(pos.z + nz, -WORLD_HALF + 0.2, WORLD_HALF - 0.2),
  };
  if (canOccupyWorld(grid, direct)) {
    return { pos: direct, rotY, moved: true };
  }

  const slideX: Vec2 = {
    x: clamp(pos.x + nx, -WORLD_HALF + 0.2, WORLD_HALF - 0.2),
    z: pos.z,
  };
  if (Math.abs(nx) > 1e-4 && canOccupyWorld(grid, slideX)) {
    return { pos: slideX, rotY: Math.atan2(nx, 0), moved: true };
  }

  const slideZ: Vec2 = {
    x: pos.x,
    z: clamp(pos.z + nz, -WORLD_HALF + 0.2, WORLD_HALF - 0.2),
  };
  if (Math.abs(nz) > 1e-4 && canOccupyWorld(grid, slideZ)) {
    return { pos: slideZ, rotY: Math.atan2(0, nz), moved: true };
  }

  return { pos, rotY, moved: false };
}

function moveViaNavPath(
  pos: Vec2,
  goal: Vec2,
  maxStep: number,
  grid: readonly (readonly NavCell[])[],
  avoidHazards: boolean
): { pos: Vec2; rotY: number; moved: boolean } {
  const safeStart = findNearestWalkableWorld(grid, pos, false) ?? pos;
  const safeGoal = findNearestWalkableWorld(grid, goal, avoidHazards) ?? goal;
  const path = findPath(grid, safeStart, safeGoal, { avoidHazards });
  const waypoint = path[0] ?? safeGoal;
  const moved = stepPositionToward(pos, waypoint, maxStep, grid);
  if (!moved.moved && path[1]) {
    return stepPositionToward(pos, path[1], maxStep, grid);
  }
  return moved;
}

function applyStepResult(
  ctx: SimContext,
  res: { pos: Vec2; rotY: number; moved: boolean }
): void {
  ctx.botPos = res.pos;
  if (res.moved) {
    ctx.botRotY = res.rotY;
  }
}

function resolveBeacon(
  beacons: readonly Beacon[],
  botPos: Vec2,
  targetId?: BeaconTarget
): Beacon | null {
  if (beacons.length === 0) return null;
  if (targetId && targetId !== "nearest") {
    const exact = beacons.find((b) => b.id === targetId);
    if (exact) return exact;
  }
  let nearest: Beacon | null = null;
  let bestDist = Infinity;
  for (const beacon of beacons) {
    const d = dist(botPos, beacon);
    if (d < bestDist) {
      bestDist = d;
      nearest = beacon;
    }
  }
  return nearest;
}

function chooseSafeEscapeTarget(ctx: SimContext): Vec2 {
  const { botPos, enemies, world, avoidHazards } = ctx;
  let repX = 0;
  let repZ = 0;
  let nearbyCount = 0;

  for (const enemy of enemies) {
    if (enemy.hp <= 0) continue;
    const dx = botPos.x - enemy.x;
    const dz = botPos.z - enemy.z;
    const d = Math.hypot(dx, dz);
    if (d <= 14.0) {
      const safeD = Math.max(0.4, d);
      const weight = 1 / (safeD * safeD);
      repX += (dx / safeD) * weight;
      repZ += (dz / safeD) * weight;
      nearbyCount++;
    }
  }

  const toCampX = world.campCenter.x - botPos.x;
  const toCampZ = world.campCenter.z - botPos.z;
  const campD = Math.max(1, Math.hypot(toCampX, toCampZ));

  let baseAngle: number;
  if (nearbyCount > 0 && (Math.abs(repX) > 1e-6 || Math.abs(repZ) > 1e-6)) {
    const repLen = Math.hypot(repX, repZ);
    const dirX = repX / repLen + (toCampX / campD) * 0.25;
    const dirZ = repZ / repLen + (toCampZ / campD) * 0.25;
    baseAngle = Math.atan2(dirZ, dirX);
  } else {
    baseAngle = Math.atan2(toCampZ, toCampX);
  }

  const candidateOffsets = [
    0,
    Math.PI / 6,
    -Math.PI / 6,
    Math.PI / 3,
    -Math.PI / 3,
    Math.PI / 2,
    -Math.PI / 2,
    (2 * Math.PI) / 3,
    (-2 * Math.PI) / 3,
  ];

  let bestTarget: Vec2 | null = null;
  let bestScore = -Infinity;

  for (const offset of candidateOffsets) {
    const angle = baseAngle + offset;
    const probe: Vec2 = {
      x: clamp(botPos.x + Math.cos(angle) * 2.5, -WORLD_HALF + 0.5, WORLD_HALF - 0.5),
      z: clamp(botPos.z + Math.sin(angle) * 2.5, -WORLD_HALF + 0.5, WORLD_HALF - 0.5),
    };
    if (!canOccupyWorld(world.navGrid, probe)) continue;

    const coord = worldToGrid(probe);
    const cell = getNavCell(world.navGrid, coord.gx, coord.gz);
    if (avoidHazards && cell === "hazard") continue;

    let minEnemyDist = Infinity;
    for (const enemy of enemies) {
      if (enemy.hp <= 0) continue;
      const ed = dist(probe, enemy);
      if (ed < minEnemyDist) minEnemyDist = ed;
    }
    const campBias = -dist(probe, world.campCenter) * 0.05;
    const hazardPenalty = cell === "hazard" ? -4.0 : 0;
    const score = minEnemyDist + campBias + hazardPenalty;
    if (score > bestScore) {
      bestScore = score;
      bestTarget = probe;
    }
  }

  return bestTarget ?? world.campCenter;
}

function chooseHazardFreeStep(
  botPos: Vec2,
  preferredTarget: Vec2,
  grid: readonly (readonly NavCell[])[]
): Vec2 {
  const baseAngle = Math.atan2(preferredTarget.z - botPos.z, preferredTarget.x - botPos.x);
  const angles = [
    0,
    Math.PI / 4,
    -Math.PI / 4,
    Math.PI / 2,
    -Math.PI / 2,
    (3 * Math.PI) / 4,
    (-3 * Math.PI) / 4,
    Math.PI,
  ];

  for (const r of [2.0, 3.5]) {
    for (const offset of angles) {
      const angle = baseAngle + offset;
      const probe: Vec2 = {
        x: clamp(botPos.x + Math.cos(angle) * r, -WORLD_HALF + 0.5, WORLD_HALF - 0.5),
        z: clamp(botPos.z + Math.sin(angle) * r, -WORLD_HALF + 0.5, WORLD_HALF - 0.5),
      };
      const c = worldToGrid(probe);
      if (getNavCell(grid, c.gx, c.gz) === "walkable") {
        return probe;
      }
    }
  }

  return findNearestWalkableWorld(grid, botPos, true) ?? preferredTarget;
}

function pickDeterministicWanderTarget(
  rng: SeededRng,
  anchor: Vec2,
  grid: readonly (readonly NavCell[])[],
  avoidHazards: boolean
): Vec2 {
  for (let i = 0; i < 12; i++) {
    const angle = rng.range(0, Math.PI * 2);
    const distance = rng.range(3.0, 7.0);
    const candidate: Vec2 = {
      x: clamp(anchor.x + Math.cos(angle) * distance, -WORLD_HALF + 1, WORLD_HALF - 1),
      z: clamp(anchor.z + Math.sin(angle) * distance, -WORLD_HALF + 1, WORLD_HALF - 1),
    };
    if (!canOccupyWorld(grid, candidate)) continue;
    const coord = worldToGrid(candidate);
    if (avoidHazards && getNavCell(grid, coord.gx, coord.gz) === "hazard") {
      continue;
    }
    return candidate;
  }
  return { x: 0, z: 0 };
}

function stepWander(
  ctx: SimContext,
  anchor: Vec2,
  stepDist: number
): void {
  if (!ctx.wanderTarget || dist(ctx.botPos, ctx.wanderTarget) < 1.0) {
    ctx.wanderTarget = pickDeterministicWanderTarget(
      ctx.rng,
      anchor,
      ctx.world.navGrid,
      ctx.avoidHazards
    );
  }
  applyStepResult(
    ctx,
    moveViaNavPath(
      ctx.botPos,
      ctx.wanderTarget,
      stepDist,
      ctx.world.navGrid,
      ctx.avoidHazards
    )
  );
}

function findNearestUncollectedLoot(
  lootNodes: readonly LootNode[],
  pos: Vec2,
  maxDist: number,
  minTier: 1 | 2 | 3 = 1
): LootNode | null {
  let best: LootNode | null = null;
  let bestDist = maxDist;
  for (const node of lootNodes) {
    if (node.collected || node.tier < minTier) continue;
    const d = dist(pos, node);
    if (d <= bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best;
}

function approachOrHarvestLoot(
  ctx: SimContext,
  node: LootNode,
  stepDist: number,
  tick: number,
  events: ReplayEvent[],
  highTier: boolean
): void {
  if (dist(ctx.botPos, node) > COLLECT_TOUCH_RADIUS) {
    applyStepResult(
      ctx,
      moveViaNavPath(ctx.botPos, node, stepDist, ctx.world.navGrid, ctx.avoidHazards)
    );
    return;
  }

  const requiredTicks = Math.max(1, Math.round(node.collectTicks * ctx.collectTimeFactor));
  const nextProgress = (ctx.collectProgress.get(node.id) ?? 0) + 1;
  ctx.collectProgress.set(node.id, nextProgress);
  ctx.botRotY = Math.atan2(node.x - ctx.botPos.x, node.z - ctx.botPos.z);

  if (nextProgress >= requiredTicks) {
    node.collected = true;
    ctx.collectedLootNodeIds.push(node.id);
    ctx.cargoUsed += 1;
    ctx.lootCollected[node.resourceType] += node.amount;
    events.push({
      type: "loot",
      x: roundNum(node.x),
      z: roundNum(node.z),
      value: node.amount,
    });
    const detail = highTier
      ? `High-Tier Loot (${node.amount}x ${node.resourceType}) geborgen`
      : `${node.amount}x ${node.resourceType} geborgen`;
    addMoment(ctx, highTier ? 50 : node.tier >= 2 ? 45 : 20, {
      tick,
      type: "loot",
      zone: node.zone,
      detail,
    });
  }
}

function absorbWithShield(ctx: SimContext, rawDamage: number): number {
  if (ctx.shieldActiveTicks <= 0 || ctx.shieldRemainingAbsorb <= 0) {
    return rawDamage;
  }
  const absorbed = Math.min(ctx.shieldRemainingAbsorb, rawDamage);
  ctx.shieldRemainingAbsorb -= absorbed;
  return rawDamage - absorbed;
}

function applyWreckLootPenalty(loot: ResourceInventory): {
  remaining: ResourceInventory;
  lost: number;
} {
  const total = loot.scrap + loot.core_shard + loot.rare_core;
  const lost = Math.floor(total * 0.5);
  let toDeduct = lost;

  const next: ResourceInventory = { ...loot };
  const takeScrap = Math.min(next.scrap, toDeduct);
  next.scrap -= takeScrap;
  toDeduct -= takeScrap;

  const takeCore = Math.min(next.core_shard, toDeduct);
  next.core_shard -= takeCore;
  toDeduct -= takeCore;

  const takeRare = Math.min(next.rare_core, toDeduct);
  next.rare_core -= takeRare;

  return { remaining: next, lost };
}

function executeBotAction(
  ctx: SimContext,
  action: string,
  paramsObj: { beaconId?: BeaconTarget; minSafeDist?: number; minTier?: 1 | 2 | 3 },
  stepDist: number,
  tick: number,
  hasLeftCamp: boolean,
  retreatEventEmitted: boolean,
  events: ReplayEvent[]
): boolean {
  switch (action) {
    case "retreatToCamp": {
      if (!retreatEventEmitted && hasLeftCamp) {
        events.push({ type: "retreat", x: roundNum(ctx.botPos.x), z: roundNum(ctx.botPos.z) });
        retreatEventEmitted = true;
      }
      applyStepResult(
        ctx,
        moveViaNavPath(
          ctx.botPos,
          ctx.world.campCenter,
          stepDist,
          ctx.world.navGrid,
          ctx.avoidHazards
        )
      );
      return retreatEventEmitted;
    }

    case "moveToBeacon": {
      const beacon = resolveBeacon(ctx.world.beacons, ctx.botPos, paramsObj.beaconId);
      if (!beacon) {
        stepWander(ctx, ctx.botPos, stepDist);
        return retreatEventEmitted;
      }
      if (dist(ctx.botPos, beacon) > 1.5) {
        applyStepResult(
          ctx,
          moveViaNavPath(ctx.botPos, beacon, stepDist, ctx.world.navGrid, ctx.avoidHazards)
        );
      } else {
        const nearbyLoot = findNearestUncollectedLoot(ctx.lootNodes, ctx.botPos, 8.0);
        if (nearbyLoot && ctx.cargoUsed < ctx.cargoCapacity) {
          applyStepResult(
            ctx,
            moveViaNavPath(
              ctx.botPos,
              nearbyLoot,
              stepDist,
              ctx.world.navGrid,
              ctx.avoidHazards
            )
          );
        } else {
          stepWander(ctx, beacon, stepDist);
        }
      }
      return retreatEventEmitted;
    }

    case "collectNearest": {
      const node = findNearestUncollectedLoot(
        ctx.lootNodes,
        ctx.botPos,
        COLLECT_SCAN_RADIUS,
        1
      );
      if (node && ctx.cargoUsed < ctx.cargoCapacity) {
        approachOrHarvestLoot(ctx, node, stepDist, tick, events, false);
        return retreatEventEmitted;
      }
      const nearEnemy = ctx.enemies.some(
        (e) => e.hp > 0 && dist(ctx.botPos, e) <= COLLECT_SCAN_RADIUS
      );
      const targetBeacon = resolveBeacon(ctx.world.beacons, ctx.botPos, "nearest");
      if (!nearEnemy && targetBeacon && dist(ctx.botPos, targetBeacon) > 2.0) {
        applyStepResult(
          ctx,
          moveViaNavPath(
            ctx.botPos,
            targetBeacon,
            stepDist * 0.75,
            ctx.world.navGrid,
            ctx.avoidHazards
          )
        );
      } else {
        stepWander(ctx, ctx.botPos, stepDist * 0.5);
      }
      return retreatEventEmitted;
    }

    case "collectHighTier": {
      const minTier = paramsObj.minTier ?? 2;
      const node =
        findNearestUncollectedLoot(ctx.lootNodes, ctx.botPos, 48.0, minTier) ??
        findNearestUncollectedLoot(ctx.lootNodes, ctx.botPos, COLLECT_SCAN_RADIUS, 1);

      if (node && ctx.cargoUsed < ctx.cargoCapacity) {
        approachOrHarvestLoot(ctx, node, stepDist, tick, events, true);
      } else {
        applyStepResult(
          ctx,
          moveViaNavPath(
            ctx.botPos,
            ctx.world.campCenter,
            stepDist,
            ctx.world.navGrid,
            ctx.avoidHazards
          )
        );
      }
      return retreatEventEmitted;
    }

    case "evadeEnemy": {
      const escapeTarget = chooseSafeEscapeTarget(ctx);
      applyStepResult(
        ctx,
        stepPositionToward(ctx.botPos, escapeTarget, stepDist, ctx.world.navGrid)
      );
      return retreatEventEmitted;
    }

    case "kiteAndPulse": {
      const escapeTarget = chooseSafeEscapeTarget(ctx);
      applyStepResult(
        ctx,
        stepPositionToward(ctx.botPos, escapeTarget, stepDist, ctx.world.navGrid)
      );
      if (ctx.pulseCooldownTicks <= 0) {
        let hitAny = false;
        for (const enemy of ctx.enemies) {
          if (enemy.hp <= 0) continue;
          if (dist(ctx.botPos, enemy) <= PULSE_RANGE) {
            enemy.hp = Math.max(0, enemy.hp - PULSE_DAMAGE);
            enemy.attackCooldown = Math.max(enemy.attackCooldown, 4);
            hitAny = true;
          }
        }
        if (hitAny) {
          ctx.pulseCooldownTicks = PULSE_COOLDOWN_TICKS;
        }
      }
      return retreatEventEmitted;
    }

    case "avoidHazard": {
      const preferred =
        resolveBeacon(ctx.world.beacons, ctx.botPos, "nearest") ?? ctx.world.campCenter;
      const safeTarget = chooseHazardFreeStep(ctx.botPos, preferred, ctx.world.navGrid);
      applyStepResult(
        ctx,
        stepPositionToward(ctx.botPos, safeTarget, stepDist, ctx.world.navGrid)
      );
      return retreatEventEmitted;
    }

    case "activateShield": {
      if (ctx.shieldCooldownTicks <= 0 && ctx.shieldActiveTicks <= 0) {
        ctx.shieldActiveTicks = SHIELD_DURATION_TICKS;
        ctx.shieldRemainingAbsorb = SHIELD_ABSORB_AMOUNT;
        ctx.shieldCooldownTicks = SHIELD_COOLDOWN_TICKS;
        events.push({
          type: "shield",
          x: roundNum(ctx.botPos.x),
          z: roundNum(ctx.botPos.z),
          value: SHIELD_ABSORB_AMOUNT,
        });
        addMoment(ctx, 40, {
          tick,
          type: "shield",
          zone: getZoneAt(ctx.botPos),
          detail: "Energieschild aktiviert (50 Absorption)",
        });
      }
      const escapeTarget = chooseSafeEscapeTarget(ctx);
      applyStepResult(
        ctx,
        stepPositionToward(ctx.botPos, escapeTarget, stepDist, ctx.world.navGrid)
      );
      return retreatEventEmitted;
    }

    case "stunStrike": {
      let targetEnemy: SimEnemy | null = null;
      let minD = Infinity;
      for (const enemy of ctx.enemies) {
        if (enemy.hp <= 0) continue;
        const d = dist(ctx.botPos, enemy);
        if (d < minD) {
          minD = d;
          targetEnemy = enemy;
        }
      }
      if (targetEnemy && ctx.stunCooldownTicks <= 0 && minD <= STUN_RANGE) {
        ctx.stunCooldownTicks = STUN_COOLDOWN_TICKS;
        let stunnedCount = 0;
        for (const enemy of ctx.enemies) {
          if (enemy.hp <= 0) continue;
          if (dist(ctx.botPos, enemy) <= STUN_RANGE) {
            enemy.stunTicks = STUN_DURATION_TICKS;
            enemy.alert = false;
            enemy.hp = Math.max(0, enemy.hp - STUN_DAMAGE);
            stunnedCount++;
          }
        }
        events.push({
          type: "stun",
          x: roundNum(ctx.botPos.x),
          z: roundNum(ctx.botPos.z),
          value: stunnedCount,
        });
        addMoment(ctx, 55, {
          tick,
          type: "stun",
          zone: getZoneAt(ctx.botPos),
          detail: `${stunnedCount} Gegner mit Schwerlast-Arm betäubt`,
        });
      } else if (targetEnemy && minD <= 6.0) {
        applyStepResult(
          ctx,
          stepPositionToward(ctx.botPos, targetEnemy, stepDist, ctx.world.navGrid)
        );
      } else {
        applyStepResult(
          ctx,
          stepPositionToward(ctx.botPos, ctx.world.campCenter, stepDist, ctx.world.navGrid)
        );
      }
      return retreatEventEmitted;
    }

    case "wander":
    default: {
      stepWander(ctx, ctx.botPos, stepDist);
      return retreatEventEmitted;
    }
  }
}

function updateEnemiesAndCombat(
  ctx: SimContext,
  tick: number,
  events: ReplayEvent[]
): void {
  const botInSafeCamp =
    dist(ctx.botPos, ctx.world.campCenter) <= ctx.world.campSafeRadius;

  for (const enemy of ctx.enemies) {
    if (enemy.hp <= 0) continue;
    if (enemy.attackCooldown > 0) enemy.attackCooldown--;
    if (enemy.stunTicks > 0) {
      enemy.stunTicks--;
      enemy.alert = false;
      continue;
    }

    const dToBot = dist(enemy, ctx.botPos);
    const leashRadius = enemy.sightRadius + 3.0;
    if (botInSafeCamp) {
      enemy.alert = false;
    } else if (dToBot <= enemy.sightRadius) {
      enemy.alert = true;
    } else if (dToBot > leashRadius) {
      enemy.alert = false;
    }

    const enemyStep = enemy.speed * SIM_DT_SECONDS;
    if (enemy.alert) {
      if (dToBot > 1.2) {
        const moved = stepPositionToward(enemy, ctx.botPos, enemyStep, ctx.world.navGrid);
        if (dist(moved.pos, ctx.world.campCenter) > ctx.world.campSafeRadius) {
          enemy.x = moved.pos.x;
          enemy.z = moved.pos.z;
        }
      }
      if (dist(enemy, ctx.botPos) <= ENEMY_ATTACK_RADIUS && enemy.attackCooldown <= 0) {
        enemy.attackCooldown = ENEMY_ATTACK_COOLDOWN_TICKS;
        const actualDamage = absorbWithShield(ctx, enemy.damage);
        ctx.hp = Math.max(0, ctx.hp - actualDamage);
        events.push({
          type: "hit",
          x: roundNum(ctx.botPos.x),
          z: roundNum(ctx.botPos.z),
          value: roundNum(actualDamage),
        });

        if (!ctx.installedSet.has("sensor_thermal")) {
          ctx.ambushCount++;
          addMoment(ctx, 85 + Math.min(10, ctx.ambushCount), {
            tick,
            type: "ambush",
            zone: getZoneAt(ctx.botPos),
            detail: `Hinterhalt durch ${enemy.kind} ohne Wärmesensor (-${Math.round(actualDamage)} HP)`,
            missingCapabilityHint: "sensor_thermal",
          });
        } else {
          addMoment(ctx, 65, {
            tick,
            type: "hit",
            zone: getZoneAt(ctx.botPos),
            detail: `Treffer von ${enemy.kind} (-${Math.round(actualDamage)} HP)`,
            ...(ctx.installedSet.has("module_shield")
              ? {}
              : { missingCapabilityHint: "module_shield" }),
          });
        }
      }
    } else if (enemy.waypoints.length > 0) {
      const wp = enemy.waypoints[enemy.waypointIndex] ?? enemy.waypoints[0];
      if (wp) {
        if (dist(enemy, wp) <= 0.45 && enemy.waypoints.length > 1) {
          enemy.waypointIndex = (enemy.waypointIndex + 1) % enemy.waypoints.length;
        }
        const nextWp = enemy.waypoints[enemy.waypointIndex] ?? wp;
        const moved = stepPositionToward(enemy, nextWp, enemyStep * 0.75, ctx.world.navGrid);
        if (dist(moved.pos, ctx.world.campCenter) > ctx.world.campSafeRadius) {
          enemy.x = moved.pos.x;
          enemy.z = moved.pos.z;
        }
      }
    }
  }
}

function applyHazardDamage(
  ctx: SimContext,
  tick: number,
  events: ReplayEvent[]
): void {
  for (const haz of ctx.world.hazards) {
    if (dist(ctx.botPos, haz) > haz.radius) continue;
    const hazDamage = absorbWithShield(ctx, haz.damagePerTick);
    if (hazDamage <= 0) continue;

    ctx.hp = Math.max(0, ctx.hp - hazDamage);
    events.push({
      type: "hazard",
      x: roundNum(ctx.botPos.x),
      z: roundNum(ctx.botPos.z),
      value: roundNum(hazDamage),
    });
    ctx.hazardHitCount++;
    if (ctx.hazardHitCount === 1 || ctx.hazardHitCount % 5 === 0) {
      addMoment(ctx, 70, {
        tick,
        type: "hazard",
        zone: haz.zone,
        detail: `Gefahrenfeld-Schaden (-${Math.round(hazDamage)} HP)`,
        ...(ctx.installedSet.has("sensor_material")
          ? {}
          : { missingCapabilityHint: "sensor_material" }),
      });
    }
  }
}

function createReplayFrame(
  ctx: SimContext,
  tick: number,
  activeRuleId: string | null,
  activeAction: string,
  events: ReplayEvent[]
): ReplayFrame {
  const enemies: ReplayEnemy[] = ctx.enemies
    .filter((e) => e.hp > 0)
    .map((e) => ({
      id: e.id,
      x: roundNum(e.x),
      z: roundNum(e.z),
      alert: e.alert,
    }));

  return {
    tick,
    botPos: { x: roundNum(ctx.botPos.x), z: roundNum(ctx.botPos.z) },
    botRotY: roundNum(ctx.botRotY),
    botHpPct: roundNum(clamp((ctx.hp / ctx.maxHp) * 100, 0, 100)),
    botBatteryPct: roundNum(clamp((ctx.battery / ctx.maxBattery) * 100, 0, 100)),
    activeRuleId,
    activeAction,
    enemies,
    events,
  };
}

/**
 * Runs a 100% deterministic headless night simulation (max 300 ticks at 5 Hz).
 * Does not mutate input WorldState.
 */
export function simulateNight(params: SimulateNightParams): NightResult {
  const { world, day, installedHardware, script } = params;
  const normalizedSeed = Math.trunc(params.seed);
  const rng = createRng(normalizedSeed ^ (day * 2654435761));
  const manifest = buildCapabilityManifest(installedHardware);
  const unlockedActionSet = new Set(manifest.unlockedActions);
  const installedSet = new Set<HardwareId>(manifest.installedHardware);

  const ctx: SimContext = {
    world,
    rng,
    avoidHazards: unlockedActionSet.has("avoidHazard"),
    collectTimeFactor: manifest.collectTimeFactor,
    cargoCapacity: manifest.cargoCapacity,
    maxHp: manifest.maxHp,
    maxBattery: manifest.maxBattery,
    installedSet,
    lootNodes: world.lootNodes.map((n) => ({ ...n })),
    enemies: world.enemies.map((e) => ({
      ...e,
      waypoints: e.waypoints.map((w) => ({ ...w })),
      waypointIndex: e.waypoints.length > 1 ? 1 : 0,
      stunTicks: 0,
      attackCooldown: 0,
      alert: false,
    })),
    collectProgress: new Map<string, number>(),
    collectedLootNodeIds: [],
    lootCollected: { scrap: 0, core_shard: 0, rare_core: 0 },
    discoveredHardware: new Set<HardwareId>(),
    candidateMoments: [],
    botPos: { x: world.campCenter.x, z: world.campCenter.z },
    botRotY: 0,
    hp: Math.min(manifest.maxHp, params.initialHp ?? manifest.maxHp),
    battery: Math.min(manifest.maxBattery, params.initialBattery ?? manifest.maxBattery),
    cargoUsed: 0,
    shieldActiveTicks: 0,
    shieldRemainingAbsorb: 0,
    shieldCooldownTicks: 0,
    stunCooldownTicks: 0,
    pulseCooldownTicks: 0,
    wanderTarget: null,
    ambushCount: 0,
    hazardHitCount: 0,
  };

  let lootLost = 0;
  let hasLeftCamp = false;
  let inEmergencyRetreat = false;
  let retreatEventEmitted = false;
  let emergencyMomentRecorded = false;

  const ruleTriggerCounts = new Map<string, number>();
  for (const rule of script.rules) {
    ruleTriggerCounts.set(rule.id, 0);
  }

  const frames: ReplayFrame[] = [];
  let outcome: NightOutcome = "returned";
  let ticksSurvived = 0;

  for (let tick = 1; tick <= MAX_NIGHT_TICKS; tick++) {
    ticksSurvived = tick;
    const events: ReplayEvent[] = [];

    if (dist(ctx.botPos, world.campCenter) > 2.5) {
      hasLeftCamp = true;
    }

    if (ctx.shieldActiveTicks > 0) {
      ctx.shieldActiveTicks--;
      if (ctx.shieldActiveTicks === 0) {
        ctx.shieldRemainingAbsorb = 0;
      }
    }
    if (ctx.shieldCooldownTicks > 0) ctx.shieldCooldownTicks--;
    if (ctx.stunCooldownTicks > 0) ctx.stunCooldownTicks--;
    if (ctx.pulseCooldownTicks > 0) ctx.pulseCooldownTicks--;

    if (ctx.installedSet.has("sensor_material")) {
      for (const pickup of world.hardwarePickups) {
        if (!pickup.collected && !ctx.discoveredHardware.has(pickup.hardwareId)) {
          if (dist(ctx.botPos, pickup) <= HARDWARE_PING_RADIUS) {
            ctx.discoveredHardware.add(pickup.hardwareId);
            addMoment(ctx, 35, {
              tick,
              type: "hardware_ping",
              zone: pickup.zone,
              detail: `Hardware-Signal '${pickup.hardwareId}' geortet`,
            });
          }
        }
      }
    }

    let activeHazardSlow = 0;
    for (const haz of world.hazards) {
      if (dist(ctx.botPos, haz) <= haz.radius) {
        activeHazardSlow = Math.max(activeHazardSlow, haz.slowFactor);
      }
    }
    const baseStepDist = manifest.speed * SIM_DT_SECONDS * (1 - activeHazardSlow);

    if (ctx.battery <= 0) {
      inEmergencyRetreat = true;
    }

    let activeRuleId: string | null = null;
    let activeAction = "wander";

    if (inEmergencyRetreat) {
      activeAction = "emergencyRetreat";
      if (!retreatEventEmitted) {
        retreatEventEmitted = true;
        events.push({ type: "retreat", x: roundNum(ctx.botPos.x), z: roundNum(ctx.botPos.z) });
      }
      if (!emergencyMomentRecorded) {
        emergencyMomentRecorded = true;
        addMoment(ctx, 80, {
          tick,
          type: "emergency_retreat",
          zone: getZoneAt(ctx.botPos),
          detail: "Batterie erschöpft – automatischer Not-Rückzug mit halbem Tempo",
          ...(ctx.installedSet.has("cpu_tactical")
            ? {}
            : { missingCapabilityHint: "cpu_tactical" }),
        });
      }
      applyStepResult(
        ctx,
        moveViaNavPath(
          ctx.botPos,
          world.campCenter,
          baseStepDist * 0.5,
          world.navGrid,
          ctx.avoidHazards
        )
      );
    } else {
      const perception = computeBotPerception(
        {
          botPos: ctx.botPos,
          botRotY: ctx.botRotY,
          hp: ctx.hp,
          maxHp: ctx.maxHp,
          battery: ctx.battery,
          maxBattery: ctx.maxBattery,
          cargoUsed: ctx.cargoUsed,
          cargoCapacity: ctx.cargoCapacity,
          world,
          enemies: ctx.enemies,
          ticksRemaining: Math.min(ctx.battery, MAX_NIGHT_TICKS - tick + 1),
          shieldReady:
            ctx.installedSet.has("module_shield") &&
            ctx.shieldCooldownTicks <= 0 &&
            ctx.shieldActiveTicks <= 0,
        },
        manifest.installedHardware
      );

      const rule = selectActiveRule(script, perception);
      if (rule !== null) {
        activeRuleId = rule.id;
        activeAction = rule.do.action;
        ruleTriggerCounts.set(rule.id, (ruleTriggerCounts.get(rule.id) ?? 0) + 1);
      }
      retreatEventEmitted = executeBotAction(
        ctx,
        activeAction,
        rule?.do.params ?? {},
        baseStepDist,
        tick,
        hasLeftCamp,
        retreatEventEmitted,
        events
      );
    }

    updateEnemiesAndCombat(ctx, tick, events);
    applyHazardDamage(ctx, tick, events);
    ctx.battery = Math.max(0, ctx.battery - 1);

    if (ctx.hp <= 0) {
      ctx.hp = 0;
      outcome = "wrecked";
      const penalty = applyWreckLootPenalty(ctx.lootCollected);
      ctx.lootCollected = penalty.remaining;
      lootLost = penalty.lost;
      events.push({
        type: "wrecked",
        x: roundNum(ctx.botPos.x),
        z: roundNum(ctx.botPos.z),
        value: lootLost,
      });
      addMoment(ctx, 100, {
        tick,
        type: "wrecked",
        zone: getZoneAt(ctx.botPos),
        detail: `Bot zerstört – ${lootLost} Beute verloren`,
        ...(ctx.installedSet.has("sensor_thermal")
          ? ctx.installedSet.has("module_shield")
            ? {}
            : { missingCapabilityHint: "module_shield" }
          : { missingCapabilityHint: "sensor_thermal" }),
      });
      frames.push(createReplayFrame(ctx, tick, activeRuleId, activeAction, events));
      break;
    }

    const reachedCampNow = dist(ctx.botPos, world.campCenter) <= CAMP_ARRIVAL_RADIUS;
    const isIntentionalCampReturn =
      inEmergencyRetreat ||
      (activeAction === "retreatToCamp" && (hasLeftCamp || tick >= 3));

    if (reachedCampNow && isIntentionalCampReturn) {
      outcome = inEmergencyRetreat ? "emergency_retreat" : "returned";
      if (!retreatEventEmitted) {
        events.push({ type: "retreat", x: roundNum(ctx.botPos.x), z: roundNum(ctx.botPos.z) });
      }
      addMoment(ctx, 30, {
        tick,
        type: "retreat",
        zone: 1,
        detail:
          outcome === "returned"
            ? "Sicher ins Lagerfeuer-Camp zurückgekehrt"
            : "Im Not-Rückzug ans Camp geschleppt",
      });
      frames.push(createReplayFrame(ctx, tick, activeRuleId, activeAction, events));
      break;
    }

    frames.push(createReplayFrame(ctx, tick, activeRuleId, activeAction, events));

    if (tick === MAX_NIGHT_TICKS) {
      if (dist(ctx.botPos, world.campCenter) <= CAMP_ARRIVAL_RADIUS && !inEmergencyRetreat) {
        outcome = "returned";
      } else {
        outcome = "emergency_retreat";
        const lastFrame = frames[frames.length - 1];
        if (lastFrame && !lastFrame.events.some((e) => e.type === "retreat")) {
          lastFrame.events.push({
            type: "retreat",
            x: roundNum(ctx.botPos.x),
            z: roundNum(ctx.botPos.z),
          });
        }
        if (!emergencyMomentRecorded) {
          addMoment(ctx, 80, {
            tick,
            type: "emergency_retreat",
            zone: getZoneAt(ctx.botPos),
            detail: "Schichtende mit leerer Batterie – Not-Rückzug zum Camp",
          });
        }
      }
    }
  }

  const topMoments = [...ctx.candidateMoments]
    .sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.moment.tick - b.moment.tick;
    })
    .slice(0, 6)
    .sort((a, b) => a.moment.tick - b.moment.tick)
    .map((entry) => entry.moment);

  const ruleStats: RuleStat[] = [...ruleTriggerCounts.entries()].map(
    ([ruleId, triggerCount]) => ({
      ruleId,
      triggerCount,
    })
  );

  const endHpPct = roundNum(clamp((ctx.hp / ctx.maxHp) * 100, 0, 100));
  const endBatteryPct = roundNum(clamp((ctx.battery / ctx.maxBattery) * 100, 0, 100));

  const telemetry: NightTelemetry = {
    day,
    outcome,
    ticksSurvived,
    endHpPct,
    endBatteryPct,
    lootCollected: ctx.lootCollected,
    lootLost,
    ruleStats,
    keyMoments: topMoments,
  };

  const result: NightResult = {
    day,
    seed: normalizedSeed,
    outcome,
    endHp: roundNum(ctx.hp),
    endHpPct,
    endBattery: ctx.battery,
    endBatteryPct,
    lootCollected: ctx.lootCollected,
    lootLost,
    collectedLootNodeIds: ctx.collectedLootNodeIds,
    discoveredHardwareIds: [...ctx.discoveredHardware],
    frames,
    telemetry,
  };

  return NightResultSchema.parse(result);
}
