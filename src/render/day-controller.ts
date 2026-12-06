import {
  Beacon,
  CAMP_CENTER,
  GadgetId,
  HardwareId,
  HardwarePickup,
  Vec2,
  WORLD_HALF,
  WorldState,
} from "../contracts";
import { getNavCell, worldToGrid } from "../core/nav-grid";

export interface DayHudSnapshot {
  boyPos: Vec2;
  boyHp: number;
  boyMaxHp: number;
  isMoving: boolean;
  isDashing: boolean;
  bootsCooldownRemaining: number;
  decoyCooldownRemaining: number;
  decoyActiveRemaining: number;
  nearbyPickup: { id: string; hardwareId: HardwareId; dist: number } | null;
  activeZone: 1 | 2 | 3 | 0;
  hasMovedSinceSpawn: boolean;
  lastNotice: string | null;
}

export interface DayControllerCallbacks {
  onPlaceBeacon: (pos: Vec2) => void;
  onSalvageHardware: (hardwareId: HardwareId) => void;
}

interface DayEnemyRuntime {
  id: string;
  x: number;
  z: number;
  rotY: number;
  speed: number;
  sightRadius: number;
  damage: number;
  waypoints: readonly Vec2[];
  waypointIndex: number;
  alert: boolean;
}

const BOY_BASE_SPEED = 5.2;
const BOY_DASH_SPEED = 13.0;
const BOY_DASH_DURATION = 0.35;
const BOOTS_COOLDOWN = 3.0;
const DECOY_DURATION = 6.0;
const DECOY_COOLDOWN = 12.0;
const DECOY_LURE_RADIUS = 10.0;
const BOY_MAX_HP = 100;
const AUTO_SALVAGE_RADIUS = 1.35;
const INTERACT_SALVAGE_RADIUS = 2.6;
const ENEMY_CONTACT_RADIUS = 1.35;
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

  private botX = 1.25;
  private botZ = 1.15;
  private botRotY = -0.35;

  private dashTimer = 0;
  private bootsCooldown = 0;
  private decoyTimer = 0;
  private decoyCooldown = 0;
  private decoyPos: Vec2 | null = null;

  private enemies: DayEnemyRuntime[] = [];
  private readonly keysDown = new Set<string>();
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
    } else if (code === "KeyF") {
      this.triggerSalvageNearby();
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
    const worldChanged = this.world?.seed !== world.seed || this.enemies.length !== world.enemies.length;
    this.world = world;
    this.unlockedGadgets = new Set(gadgets);

    if (worldChanged || options?.resetActorsToCamp) {
      this.resetActorsToCamp();
      this.enemies = world.enemies.map((e) => ({
        id: e.id,
        x: e.x,
        z: e.z,
        rotY: 0,
        speed: e.speed * 0.72,
        sightRadius: e.sightRadius,
        damage: e.damage,
        waypoints: e.waypoints,
        waypointIndex: 0,
        alert: false,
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
    this.noticeTimer = 3.0;
    this.emitSnapshot(true);
  }

  public triggerPlaceBeacon(): void {
    if (!this.world) return;
    this.callbacks.onPlaceBeacon({
      x: Math.round(this.boyX * 100) / 100,
      z: Math.round(this.boyZ * 100) / 100,
    });
  }

  public triggerSalvageNearby(): boolean {
    const nearby = this.findNearestPickup(INTERACT_SALVAGE_RADIUS);
    if (!nearby) return false;
    this.callbacks.onSalvageHardware(nearby.hardwareId);
    return true;
  }

  public triggerDash(): boolean {
    if (!this.unlockedGadgets.has("gadget_boots")) return false;
    if (this.bootsCooldown > 0 || this.dashTimer > 0) return false;
    this.dashTimer = BOY_DASH_DURATION;
    this.bootsCooldown = BOOTS_COOLDOWN;
    this.hasMovedSinceSpawn = true;
    this.setNotice("Schub-Stiefel Dash aktiv!");
    return true;
  }

  public triggerDecoy(): boolean {
    if (!this.unlockedGadgets.has("gadget_decoy")) return false;
    if (this.decoyCooldown > 0) return false;
    const throwDist = 2.6;
    const targetX = Math.max(-WORLD_HALF + 1, Math.min(WORLD_HALF - 1, this.boyX + Math.sin(this.boyRotY) * throwDist));
    const targetZ = Math.max(-WORLD_HALF + 1, Math.min(WORLD_HALF - 1, this.boyZ + Math.cos(this.boyRotY) * throwDist));
    this.decoyPos = { x: targetX, z: targetZ };
    this.decoyTimer = DECOY_DURATION;
    this.decoyCooldown = DECOY_COOLDOWN;
    this.setNotice("EMP-Lockvogel geworfen!");
    return true;
  }

  private findNearestPickup(maxRadius: number): { id: string; hardwareId: HardwareId; dist: number } | null {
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
    botX: number;
    botZ: number;
    botRotY: number;
    botMoving: boolean;
    hasMoved: boolean;
    isDashing: boolean;
    visorActive: boolean;
    decoyPos: Vec2 | null;
    enemies: Array<{ id: string; x: number; z: number; rotY: number; sightRadius: number; alert: boolean }>;
  } {
    if (this.hitInvulnTimer > 0) this.hitInvulnTimer = Math.max(0, this.hitInvulnTimer - dt);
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

    // 1. Input vector
    let inputX = 0;
    let inputZ = 0;
    if (this.enabled) {
      if (this.keysDown.has("KeyW") || this.keysDown.has("ArrowUp")) inputZ -= 1;
      if (this.keysDown.has("KeyS") || this.keysDown.has("ArrowDown")) inputZ += 1;
      if (this.keysDown.has("KeyA") || this.keysDown.has("ArrowLeft")) inputX -= 1;
      if (this.keysDown.has("KeyD") || this.keysDown.has("ArrowRight")) inputX += 1;
    }

    const inputLen = Math.hypot(inputX, inputZ);
    const isMovingInput = inputLen > 0.01;
    if (isMovingInput) {
      inputX /= inputLen;
      inputZ /= inputLen;
      this.boyRotY = Math.atan2(inputX, inputZ);
      this.hasMovedSinceSpawn = true;
    }

    // Check current cell for hazard
    let onHazard = false;
    if (this.world) {
      const g = worldToGrid(this.boyX, this.boyZ);
      onHazard = getNavCell(this.world.navGrid, g.gx, g.gz) === "hazard";
    }

    let speed = this.dashTimer > 0 ? BOY_DASH_SPEED : BOY_BASE_SPEED;
    if (onHazard && this.dashTimer <= 0) {
      speed *= 0.6;
      this.hazardTickAccum += dt;
      if (this.hazardTickAccum >= 0.6) {
        this.hazardTickAccum = 0;
        this.applyBoyDamage(5, "Störfeld-Schaden! Schub-Stiefel oder Umweg nutzen.");
      }
    } else {
      this.hazardTickAccum = 0;
    }

    const moveDirX = isMovingInput ? inputX : this.dashTimer > 0 ? Math.sin(this.boyRotY) : 0;
    const moveDirZ = isMovingInput ? inputZ : this.dashTimer > 0 ? Math.cos(this.boyRotY) : 0;

    if (Math.hypot(moveDirX, moveDirZ) > 0.01) {
      const nextX = this.boyX + moveDirX * speed * dt;
      const nextZ = this.boyZ + moveDirZ * speed * dt;
      if (this.isWalkable(nextX, this.boyZ)) {
        this.boyX = nextX;
      }
      if (this.isWalkable(this.boyX, nextZ)) {
        this.boyZ = nextZ;
      }
    }

    // Auto-pickup when stepping right onto a hardware pickup
    const autoPickup = this.findNearestPickup(AUTO_SALVAGE_RADIUS);
    if (autoPickup) {
      this.callbacks.onSalvageHardware(autoPickup.hardwareId);
    }

    // 2. Bot support follow (gentle follow behind Boy, no autonomous combat)
    const desiredBotX = this.boyX - Math.sin(this.boyRotY) * 1.85 + Math.cos(this.boyRotY) * 0.55;
    const desiredBotZ = this.boyZ - Math.cos(this.boyRotY) * 1.85 - Math.sin(this.boyRotY) * 0.55;
    const toBotX = desiredBotX - this.botX;
    const toBotZ = desiredBotZ - this.botZ;
    const botGap = Math.hypot(toBotX, toBotZ);
    const botMoving = botGap > 0.25;
    if (botGap > 0.15) {
      const followStep = Math.min(botGap, 4.4 * dt);
      this.botX += (toBotX / botGap) * followStep;
      this.botZ += (toBotZ / botGap) * followStep;
      this.botRotY = Math.atan2(toBotX, toBotZ);
    }

    // 3. Daytime enemy patrols + EMP decoy attraction + contact damage
    for (const enemy of this.enemies) {
      let targetX = enemy.x;
      let targetZ = enemy.z;
      let lured = false;

      if (this.decoyPos && distance2D(enemy.x, enemy.z, this.decoyPos.x, this.decoyPos.z) <= DECOY_LURE_RADIUS) {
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
        this.applyBoyDamage(Math.max(10, Math.round(enemy.damage * 0.8)), "Patrouillen-Treffer! Ausweichen.");
      }
    }

    if (elapsed - this.lastSnapshotTime >= 0.08) {
      this.lastSnapshotTime = elapsed;
      this.emitSnapshot(false);
    }

    return {
      boyX: this.boyX,
      boyZ: this.boyZ,
      boyRotY: this.boyRotY,
      botX: this.botX,
      botZ: this.botZ,
      botRotY: this.botRotY,
      botMoving,
      hasMoved: this.hasMovedSinceSpawn,
      isDashing: this.dashTimer > 0,
      visorActive: this.unlockedGadgets.has("gadget_visor"),
      decoyPos: this.decoyPos,
      enemies: this.enemies.map((e) => ({
        id: e.id,
        x: e.x,
        z: e.z,
        rotY: e.rotY,
        sightRadius: e.sightRadius,
        alert: e.alert,
      })),
    };
  }

  private applyBoyDamage(amount: number, msg: string): void {
    this.hitInvulnTimer = BOY_HIT_INVULN;
    this.boyHp = Math.max(0, this.boyHp - amount);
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
    return {
      boyPos: { x: this.boyX, z: this.boyZ },
      boyHp: this.boyHp,
      boyMaxHp: BOY_MAX_HP,
      isMoving: this.keysDown.size > 0 || this.dashTimer > 0,
      isDashing: this.dashTimer > 0,
      bootsCooldownRemaining: Math.round(this.bootsCooldown * 10) / 10,
      decoyCooldownRemaining: Math.round(this.decoyCooldown * 10) / 10,
      decoyActiveRemaining: Math.round(this.decoyTimer * 10) / 10,
      nearbyPickup: this.findNearestPickup(INTERACT_SALVAGE_RADIUS),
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
