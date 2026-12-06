import {
  Beacon,
  BeaconId,
  CAMP_CENTER,
  GadgetId,
  HardwareId,
  HardwarePickup,
  Vec2,
  WORLD_HALF,
  WorldState,
} from "../contracts";
import { getNavCell, worldToGrid } from "../core/nav-grid";

export type DayVisualEvent =
  | { type: "step"; x: number; z: number }
  | { type: "dash"; x: number; z: number }
  | { type: "attack"; x: number; z: number; rotY: number }
  | { type: "enemy_hit"; x: number; z: number; defeated: boolean }
  | { type: "boy_hit"; x: number; z: number }
  | { type: "beacon_place"; x: number; z: number }
  | { type: "beacon_remove"; x: number; z: number }
  | { type: "salvage"; x: number; z: number }
  | { type: "decoy"; x: number; z: number }
  | { type: "scan_pulse"; x: number; z: number };

export interface DayHudSnapshot {
  boyPos: Vec2;
  boyHp: number;
  boyMaxHp: number;
  isMoving: boolean;
  isDashing: boolean;
  attackCooldownRemaining: number;
  bootsCooldownRemaining: number;
  decoyCooldownRemaining: number;
  decoyActiveRemaining: number;
  nearbyPickup: { id: string; hardwareId: HardwareId; dist: number } | null;
  nearestBeacon: { id: BeaconId; dist: number } | null;
  nearestUndiscovered: { hardwareId: HardwareId; dist: number; dirLabel: string } | null;
  nearbyEnemyCount: number;
  activeZone: 1 | 2 | 3 | 0;
  hasMovedSinceSpawn: boolean;
  lastNotice: string | null;
}

export interface DayControllerCallbacks {
  onPlaceBeacon: (pos: Vec2) => void;
  onRemoveBeacon: (beaconId: BeaconId) => void;
  onSalvageHardware: (hardwareId: HardwareId) => void;
  onBonusScrap: (amount: number) => void;
  onUserInteraction?: () => void;
}

interface DayEnemyRuntime {
  id: string;
  x: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  speed: number;
  sightRadius: number;
  damage: number;
  waypoints: readonly Vec2[];
  waypointIndex: number;
  alert: boolean;
  stunTimer: number;
  respawnTimer: number;
}

const BOY_FORWARD_SPEED = 5.8;
const BOY_BACKWARD_SPEED = 3.9;
const BOY_TURN_SPEED = 3.15;
const BOY_DASH_SPEED = 13.5;
const BOY_DASH_DURATION = 0.36;
const BOOTS_COOLDOWN = 3.0;
const ATTACK_COOLDOWN = 0.55;
const ATTACK_RANGE = 2.95;
const ATTACK_DAMAGE = 22;
const ATTACK_STUN_DURATION = 3.5;
const ENEMY_RESPAWN_DURATION = 18.0;
const DECOY_DURATION = 6.0;
const DECOY_COOLDOWN = 12.0;
const DECOY_LURE_RADIUS = 10.0;
const BOY_MAX_HP = 100;
const AUTO_SALVAGE_RADIUS = 1.45;
const INTERACT_SALVAGE_RADIUS = 2.8;
const INTERACT_BEACON_REMOVE_RADIUS = 3.2;
const ENEMY_CONTACT_RADIUS = 1.3;
const BOY_HIT_INVULN = 1.1;

function distance2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

function zoneFromPos(x: number, z: number): 0 | 1 | 2 | 3 {
  const d = Math.hypot(x, z);
  if (d <= 5.0) return 0;
  if (d <= 14.0) return 1;
  if (d <= 24.0) return 2;
  return 3;
}

function cardinalLabel(dx: number, dz: number): string {
  const angle = Math.atan2(dx, -dz); // 0 = N (-Z), +PI/2 = E (+X)
  const deg = ((angle * 180) / Math.PI + 360) % 360;
  if (deg < 22.5 || deg >= 337.5) return "N";
  if (deg < 67.5) return "NO";
  if (deg < 112.5) return "O";
  if (deg < 157.5) return "SO";
  if (deg < 202.5) return "S";
  if (deg < 247.5) return "SW";
  if (deg < 292.5) return "W";
  return "NW";
}

export class DayController {
  private world: WorldState | null = null;
  private unlockedGadgets = new Set<GadgetId>();
  private readonly callbacks: DayControllerCallbacks;

  private boyX = -1.15;
  private boyZ = 1.35;
  private boyRotY = 0.48;
  private boyHp = BOY_MAX_HP;
  private hitInvulnTimer = 0;
  private hazardTickAccum = 0;
  private stepDistAccum = 0;
  private scanPulseAccum = 1.2;

  private botX = 1.25;
  private botZ = 1.15;
  private botRotY = -0.35;

  private attackCooldown = 0;
  private dashTimer = 0;
  private bootsCooldown = 0;
  private decoyTimer = 0;
  private decoyCooldown = 0;
  private decoyPos: Vec2 | null = null;

  private enemies: DayEnemyRuntime[] = [];
  private readonly keysDown = new Set<string>();
  private readonly pendingEvents: DayVisualEvent[] = [];
  private enabled = false;
  private hasMovedSinceSpawn = false;
  private lastNotice: string | null = null;
  private noticeTimer = 0;

  private readonly listeners = new Set<(snapshot: DayHudSnapshot) => void>();
  private lastSnapshotTime = 0;

  private readonly onKeyDownBound = (event: KeyboardEvent): void => {
    if (!this.enabled) return;
    const activeTag = document.activeElement?.tagName;
    if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") {
      return;
    }

    this.callbacks.onUserInteraction?.();

    const code = event.code;
    if (
      code === "KeyW" ||
      code === "KeyA" ||
      code === "KeyS" ||
      code === "KeyD" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight"
    ) {
      this.keysDown.add(code);
      return;
    }

    if (event.repeat) return;

    if (code === "KeyB") {
      this.triggerPlaceBeacon();
    } else if (code === "KeyX" || code === "Backspace") {
      event.preventDefault();
      this.triggerRemoveNearestBeacon();
    } else if (code === "KeyF") {
      this.triggerSalvageNearby();
    } else if (code === "KeyJ" || code === "Enter") {
      event.preventDefault();
      this.triggerAttack();
    } else if (code === "Space") {
      event.preventDefault();
      this.triggerDash();
    } else if (code === "KeyE") {
      this.triggerDecoy();
    }
  };

  private readonly onKeyUpBound = (event: KeyboardEvent): void => {
    this.keysDown.delete(event.code);
  };

  private readonly onWindowBlurBound = (): void => {
    this.keysDown.clear();
  };

  constructor(callbacks: DayControllerCallbacks) {
    this.callbacks = callbacks;
    window.addEventListener("keydown", this.onKeyDownBound);
    window.addEventListener("keyup", this.onKeyUpBound);
    window.addEventListener("blur", this.onWindowBlurBound);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.keysDown.clear();
    }
  }

  public syncState(
    world: WorldState,
    gadgets: readonly GadgetId[],
    options?: { resetActorsToCamp?: boolean }
  ): void {
    const worldChanged =
      this.world?.seed !== world.seed || this.enemies.length !== world.enemies.length;
    this.world = world;
    this.unlockedGadgets = new Set(gadgets);

    if (worldChanged || options?.resetActorsToCamp) {
      this.resetActorsToCamp();
      this.enemies = world.enemies.map((e) => ({
        id: e.id,
        x: e.x,
        z: e.z,
        rotY: 0,
        hp: e.hp,
        maxHp: e.maxHp,
        speed: e.speed * 0.72,
        sightRadius: e.sightRadius,
        damage: e.damage,
        waypoints: e.waypoints,
        waypointIndex: 0,
        alert: false,
        stunTimer: 0,
        respawnTimer: 0,
      }));
    }
    this.emitSnapshot(true);
  }

  public resetActorsToCamp(): void {
    this.boyX = -1.15;
    this.boyZ = 1.35;
    this.boyRotY = 0.48;
    this.botX = 1.25;
    this.botZ = 1.15;
    this.botRotY = -0.35;
    this.boyHp = BOY_MAX_HP;
    this.hitInvulnTimer = 0;
    this.attackCooldown = 0;
    this.dashTimer = 0;
    this.bootsCooldown = 0;
    this.decoyTimer = 0;
    this.decoyCooldown = 0;
    this.decoyPos = null;
    this.hasMovedSinceSpawn = false;
    this.emitSnapshot(true);
  }

  public setNotice(message: string): void {
    this.lastNotice = message;
    this.noticeTimer = 3.2;
    this.emitSnapshot(true);
  }

  public emitJuiceEvent(event: DayVisualEvent): void {
    this.pendingEvents.push(event);
  }

  public triggerPlaceBeacon(): void {
    if (!this.world) return;
    this.callbacks.onUserInteraction?.();
    this.callbacks.onPlaceBeacon({
      x: Math.round(this.boyX * 100) / 100,
      z: Math.round(this.boyZ * 100) / 100,
    });
  }

  public triggerRemoveNearestBeacon(): boolean {
    const nearest = this.findNearestBeacon(INTERACT_BEACON_REMOVE_RADIUS);
    if (!nearest) {
      this.setNotice("Kein Beacon in Reichweite (oder ✕ in der Leiste klicken).");
      return false;
    }
    this.callbacks.onUserInteraction?.();
    this.callbacks.onRemoveBeacon(nearest.id);
    return true;
  }

  public triggerSalvageNearby(): boolean {
    const nearby = this.findNearestPickup(INTERACT_SALVAGE_RADIUS);
    if (!nearby) return false;
    this.callbacks.onUserInteraction?.();
    this.callbacks.onSalvageHardware(nearby.hardwareId);
    return true;
  }

  public triggerAttack(): boolean {
    if (!this.enabled || this.attackCooldown > 0) return false;
    this.callbacks.onUserInteraction?.();
    this.attackCooldown = ATTACK_COOLDOWN;
    this.hasMovedSinceSpawn = true;
    this.pendingEvents.push({
      type: "attack",
      x: this.boyX,
      z: this.boyZ,
      rotY: this.boyRotY,
    });

    const fwdX = Math.sin(this.boyRotY);
    const fwdZ = Math.cos(this.boyRotY);
    let hits = 0;

    for (const enemy of this.enemies) {
      if (enemy.respawnTimer > 0) continue;
      const dx = enemy.x - this.boyX;
      const dz = enemy.z - this.boyZ;
      const dist = Math.hypot(dx, dz);
      if (dist > ATTACK_RANGE) continue;

      // Forward 140-degree cone OR point-blank
      const dot = dist > 0.05 ? (dx / dist) * fwdX + (dz / dist) * fwdZ : 1;
      if (dot < 0.25 && dist > 1.2) continue;

      hits++;
      enemy.hp -= ATTACK_DAMAGE;
      enemy.stunTimer = ATTACK_STUN_DURATION;
      enemy.alert = false;

      // Knockback away from Boy (never pushed into blocked obstacle or camp center)
      if (dist > 0.05) {
        const kx = enemy.x + (dx / dist) * 1.65;
        const kz = enemy.z + (dz / dist) * 1.65;
        if (this.isWalkable(kx, kz) && distance2D(kx, kz, CAMP_CENTER.x, CAMP_CENTER.z) > 5.2) {
          enemy.x = kx;
          enemy.z = kz;
        }
      }

      const defeated = enemy.hp <= 0;
      if (defeated) {
        enemy.respawnTimer = ENEMY_RESPAWN_DURATION;
        enemy.hp = enemy.maxHp;
        this.callbacks.onBonusScrap(1);
        this.setNotice("Patrouille ausgeschaltet! +1 Schrott geborgen!");
      } else {
        this.setNotice("Impuls-Treffer! Gegner betäubt!");
      }

      this.pendingEvents.push({
        type: "enemy_hit",
        x: enemy.x,
        z: enemy.z,
        defeated,
      });
    }

    if (hits === 0) {
      this.setNotice("Impuls-Schlag!");
    }
    this.emitSnapshot(true);
    return true;
  }

  public triggerDash(): boolean {
    if (!this.unlockedGadgets.has("gadget_boots")) return false;
    if (this.bootsCooldown > 0 || this.dashTimer > 0) return false;
    this.callbacks.onUserInteraction?.();
    this.dashTimer = BOY_DASH_DURATION;
    this.bootsCooldown = BOOTS_COOLDOWN;
    this.hasMovedSinceSpawn = true;
    this.pendingEvents.push({ type: "dash", x: this.boyX, z: this.boyZ });
    this.setNotice("Schub-Stiefel Dash!");
    return true;
  }

  public triggerDecoy(): boolean {
    if (!this.unlockedGadgets.has("gadget_decoy")) return false;
    if (this.decoyCooldown > 0) return false;
    this.callbacks.onUserInteraction?.();
    const throwDist = 2.6;
    const targetX = Math.max(
      -WORLD_HALF + 1,
      Math.min(WORLD_HALF - 1, this.boyX + Math.sin(this.boyRotY) * throwDist)
    );
    const targetZ = Math.max(
      -WORLD_HALF + 1,
      Math.min(WORLD_HALF - 1, this.boyZ + Math.cos(this.boyRotY) * throwDist)
    );
    this.decoyPos = { x: targetX, z: targetZ };
    this.decoyTimer = DECOY_DURATION;
    this.decoyCooldown = DECOY_COOLDOWN;
    this.pendingEvents.push({ type: "decoy", x: targetX, z: targetZ });
    this.setNotice("EMP-Lockvogel aktiv! Wächter werden abgelenkt.");
    return true;
  }

  private findNearestPickup(
    maxRadius: number
  ): { id: string; hardwareId: HardwareId; dist: number } | null {
    if (!this.world) return null;
    let best: { id: string; hardwareId: HardwareId; dist: number } | null = null;
    for (const p of this.world.hardwarePickups) {
      if (p.collected) continue;
      const d = distance2D(this.boyX, this.boyZ, p.x, p.z);
      if (d <= maxRadius && (!best || d < best.dist)) {
        best = { id: p.id, hardwareId: p.hardwareId, dist: d };
      }
    }
    return best;
  }

  private findNearestUndiscoveredTarget(): {
    hardwareId: HardwareId;
    x: number;
    z: number;
    dist: number;
  } | null {
    if (!this.world) return null;
    let best: { hardwareId: HardwareId; x: number; z: number; dist: number } | null = null;
    for (const p of this.world.hardwarePickups) {
      if (p.collected) continue;
      const d = distance2D(this.boyX, this.boyZ, p.x, p.z);
      if (!best || d < best.dist) {
        best = { hardwareId: p.hardwareId, x: p.x, z: p.z, dist: d };
      }
    }
    return best;
  }

  private findNearestBeacon(maxRadius: number): { id: BeaconId; dist: number } | null {
    if (!this.world) return null;
    let best: { id: BeaconId; dist: number } | null = null;
    for (const b of this.world.beacons) {
      const d = distance2D(this.boyX, this.boyZ, b.x, b.z);
      if (d <= maxRadius && (!best || d < best.dist)) {
        best = { id: b.id, dist: d };
      }
    }
    return best;
  }

  private isWalkable(x: number, z: number): boolean {
    if (!this.world) return true;
    if (Math.abs(x) >= WORLD_HALF - 0.8 || Math.abs(z) >= WORLD_HALF - 0.8) {
      return false;
    }
    const g = worldToGrid(x, z);
    const cell = getNavCell(this.world.navGrid, g.gx, g.gz);
    return cell !== "blocked";
  }

  public update(dt: number, elapsed: number): {
    boyX: number;
    boyZ: number;
    boyRotY: number;
    boyMoving: boolean;
    botX: number;
    botZ: number;
    botRotY: number;
    botMoving: boolean;
    hasMoved: boolean;
    isDashing: boolean;
    visorActive: boolean;
    nearestPickupTarget: { x: number; z: number } | null;
    decoyPos: Vec2 | null;
    events: DayVisualEvent[];
    enemies: Array<{
      id: string;
      x: number;
      z: number;
      rotY: number;
      sightRadius: number;
      alert: boolean;
      stunned: boolean;
      disabled: boolean;
    }>;
  } {
    if (this.hitInvulnTimer > 0) this.hitInvulnTimer = Math.max(0, this.hitInvulnTimer - dt);
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.dashTimer > 0) this.dashTimer = Math.max(0, this.dashTimer - dt);
    if (this.bootsCooldown > 0) this.bootsCooldown = Math.max(0, this.bootsCooldown - dt);
    if (this.decoyCooldown > 0) this.decoyCooldown = Math.max(0, this.decoyCooldown - dt);
    if (this.decoyTimer > 0) {
      this.decoyTimer = Math.max(0, this.decoyTimer - dt);
      if (this.decoyTimer === 0) {
        this.decoyPos = null;
      }
    }
    if (this.noticeTimer > 0) {
      this.noticeTimer = Math.max(0, this.noticeTimer - dt);
      if (this.noticeTimer === 0) {
        this.lastNotice = null;
      }
    }

    // 1. Tank-style controls: A/D turn left/right, W/S move forward/backward in facing direction
    let turnInput = 0;
    let throttleInput = 0;
    if (this.enabled) {
      if (this.keysDown.has("KeyA") || this.keysDown.has("ArrowLeft")) turnInput += 1;
      if (this.keysDown.has("KeyD") || this.keysDown.has("ArrowRight")) turnInput -= 1;
      if (this.keysDown.has("KeyW") || this.keysDown.has("ArrowUp")) throttleInput += 1;
      if (this.keysDown.has("KeyS") || this.keysDown.has("ArrowDown")) throttleInput -= 1;
    }

    if (turnInput !== 0) {
      this.boyRotY += turnInput * BOY_TURN_SPEED * dt;
      this.hasMovedSinceSpawn = true;
    }

    // Check current cell for hazard
    let onHazard = false;
    if (this.world) {
      const g = worldToGrid(this.boyX, this.boyZ);
      onHazard = getNavCell(this.world.navGrid, g.gx, g.gz) === "hazard";
    }

    let speed =
      this.dashTimer > 0
        ? BOY_DASH_SPEED
        : throttleInput >= 0
          ? BOY_FORWARD_SPEED
          : BOY_BACKWARD_SPEED;
    if (onHazard && this.dashTimer <= 0) {
      speed *= 0.6;
      this.hazardTickAccum += dt;
      if (this.hazardTickAccum >= 0.65) {
        this.hazardTickAccum = 0;
        this.applyBoyDamage(5, "Störfeld! Schub-Stiefel oder Umweg nutzen.");
      }
    } else {
      this.hazardTickAccum = 0;
    }

    const fwdX = Math.sin(this.boyRotY);
    const fwdZ = Math.cos(this.boyRotY);
    const effectiveThrottle = this.dashTimer > 0 && throttleInput === 0 ? 1 : throttleInput;
    const boyMoving = effectiveThrottle !== 0;

    if (boyMoving) {
      this.hasMovedSinceSpawn = true;
      const prevX = this.boyX;
      const prevZ = this.boyZ;
      const nextX = this.boyX + fwdX * effectiveThrottle * speed * dt;
      const nextZ = this.boyZ + fwdZ * effectiveThrottle * speed * dt;
      if (this.isWalkable(nextX, this.boyZ)) {
        this.boyX = nextX;
      }
      if (this.isWalkable(this.boyX, nextZ)) {
        this.boyZ = nextZ;
      }
      const moved = Math.hypot(this.boyX - prevX, this.boyZ - prevZ);
      this.stepDistAccum += moved;
      if (this.stepDistAccum >= 1.5) {
        this.stepDistAccum = 0;
        this.pendingEvents.push({ type: "step", x: this.boyX, z: this.boyZ });
      }
    }

    // Auto-pickup when walking right onto a hardware pickup
    const autoPickup = this.findNearestPickup(AUTO_SALVAGE_RADIUS);
    if (autoPickup) {
      this.callbacks.onSalvageHardware(autoPickup.hardwareId);
    }

    // 2. Bot support follow + subtle scan pulse
    const desiredBotX = this.boyX - fwdX * 1.85 + fwdZ * 0.55;
    const desiredBotZ = this.boyZ - fwdZ * 1.85 - fwdX * 0.55;
    const toBotX = desiredBotX - this.botX;
    const toBotZ = desiredBotZ - this.botZ;
    const botGap = Math.hypot(toBotX, toBotZ);
    const botMoving = botGap > 0.25;
    if (botGap > 0.15) {
      const followStep = Math.min(botGap, 4.8 * dt);
      this.botX += (toBotX / botGap) * followStep;
      this.botZ += (toBotZ / botGap) * followStep;
      this.botRotY = Math.atan2(toBotX, toBotZ);
    }

    if (this.hasMovedSinceSpawn) {
      this.scanPulseAccum += dt;
      if (this.scanPulseAccum >= 3.8) {
        this.scanPulseAccum = 0;
        this.pendingEvents.push({ type: "scan_pulse", x: this.botX, z: this.botZ });
      }
    }

    // 3. Daytime enemy patrols + stun/respawn + decoy attraction + contact damage
    for (const enemy of this.enemies) {
      if (enemy.respawnTimer > 0) {
        enemy.respawnTimer = Math.max(0, enemy.respawnTimer - dt);
        if (enemy.respawnTimer === 0 && enemy.waypoints[0]) {
          enemy.x = enemy.waypoints[0].x;
          enemy.z = enemy.waypoints[0].z;
        }
        continue;
      }

      if (enemy.stunTimer > 0) {
        enemy.stunTimer = Math.max(0, enemy.stunTimer - dt);
        enemy.alert = false;
        continue;
      }

      let targetX = enemy.x;
      let targetZ = enemy.z;
      let lured = false;

      if (
        this.decoyPos &&
        distance2D(enemy.x, enemy.z, this.decoyPos.x, this.decoyPos.z) <= DECOY_LURE_RADIUS
      ) {
        targetX = this.decoyPos.x;
        targetZ = this.decoyPos.z;
        lured = true;
      } else if (enemy.waypoints.length > 0) {
        const wp = enemy.waypoints[enemy.waypointIndex % enemy.waypoints.length];
        if (wp) {
          targetX = wp.x;
          targetZ = wp.z;
          if (distance2D(enemy.x, enemy.z, wp.x, wp.z) < 0.4) {
            enemy.waypointIndex = (enemy.waypointIndex + 1) % enemy.waypoints.length;
          }
        }
      }

      const dx = targetX - enemy.x;
      const dz = targetZ - enemy.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.08) {
        const step = Math.min(d, enemy.speed * dt);
        const nx = enemy.x + (dx / d) * step;
        const nz = enemy.z + (dz / d) * step;
        if (distance2D(nx, nz, CAMP_CENTER.x, CAMP_CENTER.z) > 5.4) {
          enemy.x = nx;
          enemy.z = nz;
        }
        enemy.rotY = Math.atan2(dx, dz);
      }

      const distToBoy = distance2D(enemy.x, enemy.z, this.boyX, this.boyZ);
      enemy.alert = !lured && distToBoy <= enemy.sightRadius;

      if (distToBoy <= ENEMY_CONTACT_RADIUS && this.hitInvulnTimer <= 0 && this.dashTimer <= 0) {
        this.applyBoyDamage(
          Math.max(10, Math.round(enemy.damage * 0.8)),
          "Patrouillen-Treffer! Mit [J] betäuben oder ausweichen."
        );
      }
    }

    if (elapsed - this.lastSnapshotTime >= 0.08) {
      this.lastSnapshotTime = elapsed;
      this.emitSnapshot(false);
    }

    const nearestTarget = this.findNearestUndiscoveredTarget();
    const events = this.pendingEvents.splice(0, this.pendingEvents.length);

    return {
      boyX: this.boyX,
      boyZ: this.boyZ,
      boyRotY: this.boyRotY,
      boyMoving,
      botX: this.botX,
      botZ: this.botZ,
      botRotY: this.botRotY,
      botMoving,
      hasMoved: this.hasMovedSinceSpawn,
      isDashing: this.dashTimer > 0,
      visorActive: this.unlockedGadgets.has("gadget_visor"),
      nearestPickupTarget: nearestTarget ? { x: nearestTarget.x, z: nearestTarget.z } : null,
      decoyPos: this.decoyPos,
      events,
      enemies: this.enemies.map((e) => ({
        id: e.id,
        x: e.x,
        z: e.z,
        rotY: e.rotY,
        sightRadius: e.sightRadius,
        alert: e.alert,
        stunned: e.stunTimer > 0,
        disabled: e.respawnTimer > 0,
      })),
    };
  }

  private applyBoyDamage(amount: number, msg: string): void {
    this.hitInvulnTimer = BOY_HIT_INVULN;
    this.boyHp = Math.max(0, this.boyHp - amount);
    this.pendingEvents.push({ type: "boy_hit", x: this.boyX, z: this.boyZ });
    if (this.boyHp <= 0) {
      this.boyX = -1.15;
      this.boyZ = 1.35;
      this.botX = 1.25;
      this.botZ = 1.15;
      this.boyHp = 50;
      this.setNotice("Not-Rückzug ins Lagerfeuer-Camp!");
    } else {
      this.setNotice(msg);
    }
  }

  public getSnapshot(): DayHudSnapshot {
    const nearestUndiscovered = this.findNearestUndiscoveredTarget();
    const nearbyEnemyCount = this.enemies.filter(
      (e) =>
        e.respawnTimer <= 0 &&
        e.stunTimer <= 0 &&
        distance2D(e.x, e.z, this.boyX, this.boyZ) <= ATTACK_RANGE + 1.5
    ).length;

    return {
      boyPos: { x: this.boyX, z: this.boyZ },
      boyHp: this.boyHp,
      boyMaxHp: BOY_MAX_HP,
      isMoving: this.keysDown.has("KeyW") || this.keysDown.has("KeyS") || this.keysDown.has("ArrowUp") || this.keysDown.has("ArrowDown") || this.dashTimer > 0,
      isDashing: this.dashTimer > 0,
      attackCooldownRemaining: Math.round(this.attackCooldown * 10) / 10,
      bootsCooldownRemaining: Math.round(this.bootsCooldown * 10) / 10,
      decoyCooldownRemaining: Math.round(this.decoyCooldown * 10) / 10,
      decoyActiveRemaining: Math.round(this.decoyTimer * 10) / 10,
      nearbyPickup: this.findNearestPickup(INTERACT_SALVAGE_RADIUS),
      nearestBeacon: this.findNearestBeacon(INTERACT_BEACON_REMOVE_RADIUS),
      nearestUndiscovered: nearestUndiscovered
        ? {
            hardwareId: nearestUndiscovered.hardwareId,
            dist: Math.round(nearestUndiscovered.dist),
            dirLabel: cardinalLabel(
              nearestUndiscovered.x - this.boyX,
              nearestUndiscovered.z - this.boyZ
            ),
          }
        : null,
      nearbyEnemyCount,
      activeZone: zoneFromPos(this.boyX, this.boyZ),
      hasMovedSinceSpawn: this.hasMovedSinceSpawn,
      lastNotice: this.lastNotice,
    };
  }

  public subscribe(listener: (snapshot: DayHudSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitSnapshot(force: boolean): void {
    if (!force && this.listeners.size === 0) return;
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public dispose(): void {
    window.removeEventListener("keydown", this.onKeyDownBound);
    window.removeEventListener("keyup", this.onKeyUpBound);
    window.removeEventListener("blur", this.onWindowBlurBound);
    this.listeners.clear();
  }
}

export function getBeaconCount(beacons: readonly Beacon[]): number {
  return beacons.length;
}

export function getUncollectedHardware(pickups: readonly HardwarePickup[]): HardwarePickup[] {
  return pickups.filter((p) => !p.collected);
}
