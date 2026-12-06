import { ReplayEnemy, ReplayEvent, ReplayFrame, WorldState } from "../contracts";
import { BotRig } from "./bot-rig";
import { WorldMesh } from "./world-mesh";

export type ReplaySpeed = 1 | 2 | 4;

export interface ReplayLogEntry {
  tick: number;
  event: ReplayEvent;
}

export interface ReplayHudSnapshot {
  isPlaying: boolean;
  isFinished: boolean;
  speed: ReplaySpeed;
  frameIndex: number;
  totalFrames: number;
  currentTick: number;
  maxTick: number;
  botHpPct: number;
  botBatteryPct: number;
  activeRuleId: string | null;
  activeAction: string;
  recentEvents: ReplayLogEntry[];
}

export interface InterpolatedState {
  botX: number;
  botZ: number;
  botRotY: number;
  isMoving: boolean;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * t;
}

/**
 * Tick rate defined in docs/SPEC.md §6: 5 Hz (0.2 s per simulation tick).
 */
const TICKS_PER_SECOND = 5;

export class ReplayPlayer {
  private frames: ReplayFrame[] = [];
  private world: WorldState | null = null;
  private readonly botRig: BotRig;
  private readonly worldMesh: WorldMesh;

  private isPlaying = false;
  private isFinished = false;
  private speed: ReplaySpeed = 2;
  private cursorTick = 0;
  private currentFrameIndex = 0;
  private lastEventFrameIndex = -1;
  private recentEvents: ReplayLogEntry[] = [];
  private listeners = new Set<(snapshot: ReplayHudSnapshot) => void>();
  private lastNotifyTime = 0;

  constructor(botRig: BotRig, worldMesh: WorldMesh) {
    this.botRig = botRig;
    this.worldMesh = worldMesh;
  }

  public load(frames: ReplayFrame[], world?: WorldState): void {
    this.frames = frames;
    this.world = world ?? null;
    this.restart();
  }

  public subscribe(listener: (snapshot: ReplayHudSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitSnapshot(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastNotifyTime < 45) {
      return;
    }
    this.lastNotifyTime = now;
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public play(): void {
    if (this.frames.length === 0) return;
    if (this.isFinished) {
      this.restart();
    }
    this.isPlaying = true;
    this.emitSnapshot(true);
  }

  public pause(): void {
    this.isPlaying = false;
    this.emitSnapshot(true);
  }

  public togglePlayPause(): void {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  public setSpeed(speed: ReplaySpeed): void {
    this.speed = speed;
    this.emitSnapshot(true);
  }

  public restart(): void {
    this.isPlaying = false;
    this.isFinished = false;
    const first = this.frames[0];
    this.cursorTick = first ? first.tick : 0;
    this.currentFrameIndex = 0;
    this.lastEventFrameIndex = -1;
    this.recentEvents = [];
    if (this.world) {
      this.worldMesh.resetWorldStates(this.world);
    }
    this.applyInterpolatedPose(0);
    this.emitSnapshot(true);
  }

  public seekToFrame(index: number): void {
    if (this.frames.length === 0) return;
    const clamped = Math.max(0, Math.min(this.frames.length - 1, Math.round(index)));
    const target = this.frames[clamped];
    if (!target) return;

    if (this.world) {
      this.worldMesh.resetWorldStates(this.world);
    }

    // Reconstruct recent events up to clamped frame without re-spawning loud particle rings for every past frame
    this.recentEvents = [];
    for (let i = 0; i <= clamped; i++) {
      const f = this.frames[i];
      if (!f) continue;
      for (const ev of f.events) {
        this.recentEvents.push({ tick: f.tick, event: ev });
        if (ev.type === "loot") {
          this.hideLootNear(ev.x, ev.z);
        }
      }
    }
    if (this.recentEvents.length > 6) {
      this.recentEvents = this.recentEvents.slice(-6);
    }

    this.cursorTick = target.tick;
    this.currentFrameIndex = clamped;
    this.lastEventFrameIndex = clamped;
    this.isFinished = clamped >= this.frames.length - 1;
    if (this.isFinished) {
      this.isPlaying = false;
    }
    this.applyInterpolatedPose(0);
    this.emitSnapshot(true);
  }

  public skipToEnd(): void {
    if (this.frames.length === 0) return;
    this.seekToFrame(this.frames.length - 1);
    this.isPlaying = false;
    this.isFinished = true;
    this.emitSnapshot(true);
  }

  public update(dt: number): InterpolatedState {
    if (this.frames.length === 0) {
      return { botX: 0, botZ: 0, botRotY: 0, isMoving: false };
    }

    const firstTick = this.frames[0]?.tick ?? 0;
    const lastTick = this.frames[this.frames.length - 1]?.tick ?? 0;

    if (this.isPlaying && !this.isFinished) {
      const clampedDt = Math.min(dt, 0.1);
      this.cursorTick += clampedDt * TICKS_PER_SECOND * this.speed;
      if (this.cursorTick >= lastTick) {
        this.cursorTick = lastTick;
        this.isPlaying = false;
        this.isFinished = true;
      }
    }

    // Clamp cursor
    this.cursorTick = Math.max(firstTick, Math.min(lastTick, this.cursorTick));
    const state = this.applyInterpolatedPose(dt);
    this.emitSnapshot(this.isFinished);
    return state;
  }

  private hideLootNear(x: number, z: number): void {
    if (!this.world) return;
    for (const node of this.world.lootNodes) {
      if (Math.hypot(node.x - x, node.z - z) <= 1.35) {
        this.worldMesh.setLootCollected(node.id, true);
      }
    }
  }

  private applyInterpolatedPose(_dt: number): InterpolatedState {
    if (this.frames.length === 0) {
      return { botX: 0, botZ: 0, botRotY: 0, isMoving: false };
    }

    let idx = 0;
    for (let i = 0; i < this.frames.length - 1; i++) {
      const next = this.frames[i + 1];
      if (next && this.cursorTick <= next.tick) {
        idx = i;
        break;
      }
      idx = i;
    }

    this.currentFrameIndex = idx;
    const prev = this.frames[idx] ?? this.frames[0];
    const next = this.frames[Math.min(idx + 1, this.frames.length - 1)] ?? prev;
    if (!prev || !next) {
      return { botX: 0, botZ: 0, botRotY: 0, isMoving: false };
    }

    const span = Math.max(1e-4, next.tick - prev.tick);
    const alpha = next.tick === prev.tick ? 0 : Math.max(0, Math.min(1, (this.cursorTick - prev.tick) / span));

    const botX = lerp(prev.botPos.x, next.botPos.x, alpha);
    const botZ = lerp(prev.botPos.z, next.botPos.z, alpha);
    const botRotY = lerpAngle(prev.botRotY, next.botRotY, alpha);

    this.botRig.root.position.set(botX, 0, botZ);
    this.botRig.root.rotation.y = botRotY;

    // Interpolate enemies matched by id
    const nextEnemyMap = new Map<string, ReplayEnemy>();
    for (const e of next.enemies) {
      nextEnemyMap.set(e.id, e);
    }
    const interpolatedEnemies: ReplayEnemy[] = prev.enemies.map((e) => {
      const target = nextEnemyMap.get(e.id);
      if (!target) return e;
      return {
        id: e.id,
        x: lerp(e.x, target.x, alpha),
        z: lerp(e.z, target.z, alpha),
        alert: alpha > 0.5 ? target.alert : e.alert,
      };
    });
    this.worldMesh.updateEnemies(interpolatedEnemies);

    // Trigger frame events once when advancing forward
    const triggerUpTo = this.isFinished ? this.frames.length - 1 : idx;
    if (triggerUpTo > this.lastEventFrameIndex) {
      for (let i = this.lastEventFrameIndex + 1; i <= triggerUpTo; i++) {
        const frame = this.frames[i];
        if (!frame) continue;
        for (const ev of frame.events) {
          this.worldMesh.spawnEventEffect(ev);
          this.botRig.triggerEffect(ev.type);
          if (ev.type === "loot") {
            this.hideLootNear(ev.x, ev.z);
          }
          this.recentEvents = [...this.recentEvents, { tick: frame.tick, event: ev }].slice(-6);
        }
      }
      this.lastEventFrameIndex = triggerUpTo;
    }

    const movedDist = Math.hypot(next.botPos.x - prev.botPos.x, next.botPos.z - prev.botPos.z);
    const isMoving = this.isPlaying && !this.isFinished && movedDist > 0.002;

    return { botX, botZ, botRotY, isMoving };
  }

  public getSnapshot(): ReplayHudSnapshot {
    const first = this.frames[0];
    const last = this.frames[this.frames.length - 1];
    const active = this.frames[this.currentFrameIndex] ?? first;
    const next = this.frames[Math.min(this.currentFrameIndex + 1, Math.max(0, this.frames.length - 1))] ?? active;

    let botHpPct = active?.botHpPct ?? 100;
    let botBatteryPct = active?.botBatteryPct ?? 100;
    if (active && next && next.tick > active.tick) {
      const alpha = Math.max(0, Math.min(1, (this.cursorTick - active.tick) / (next.tick - active.tick)));
      botHpPct = Math.round(lerp(active.botHpPct, next.botHpPct, alpha));
      botBatteryPct = Math.round(lerp(active.botBatteryPct, next.botBatteryPct, alpha));
    }

    return {
      isPlaying: this.isPlaying,
      isFinished: this.isFinished,
      speed: this.speed,
      frameIndex: this.currentFrameIndex,
      totalFrames: this.frames.length,
      currentTick: Math.round(this.cursorTick),
      maxTick: last?.tick ?? 0,
      botHpPct,
      botBatteryPct,
      activeRuleId: active?.activeRuleId ?? null,
      activeAction: active?.activeAction ?? "idle",
      recentEvents: [...this.recentEvents],
    };
  }
}
