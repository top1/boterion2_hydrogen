import {
  BeaconId,
  GadgetId,
  HardwareId,
  NightResult,
  Vec2,
  WorldState,
} from "../contracts";
import { hasExternalAssetManifest } from "./asset-loader";
import { BotRig } from "./bot-rig";
import { DayController, DayHudSnapshot, DayVisualEvent } from "./day-controller";
import { PALETTE } from "./palette";
import { ReplayHudSnapshot, ReplayPlayer, ReplaySpeed } from "./replay-player";
import { SceneRig, createSceneRig } from "./scene-setup";
import { SoundFx } from "./sound-fx";
import { WorldMesh } from "./world-mesh";

export type ViewerMode = "day" | "night_replay" | "bot_closeup";

export interface ViewerStatus {
  webglReady: boolean;
  mode: ViewerMode;
  assetMode: "glb" | "greybox";
  mountedHardware: HardwareId[];
  ready: boolean;
}

export interface GameViewerController {
  setMode(mode: ViewerMode): void;
  getMode(): ViewerMode;
  setHardware(installed: HardwareId[]): Promise<void>;
  loadScenario(world: WorldState, nightResult: NightResult): void;
  syncWorld(
    world: WorldState,
    unlockedGadgets: readonly GadgetId[],
    options?: { resetActorsToCamp?: boolean }
  ): void;
  setDayInputEnabled(enabled: boolean): void;
  setDayNotice(message: string): void;
  triggerPlaceBeacon(): void;
  triggerRemoveNearestBeacon(): boolean;
  triggerAttack(): boolean;
  triggerSalvageNearby(): boolean;
  triggerDash(): boolean;
  triggerDecoy(): boolean;
  emitDayActionFx(type: "beacon_place" | "beacon_remove" | "salvage", pos?: Vec2): void;
  toggleMute(): boolean;
  isMuted(): boolean;
  playMorningChord(): void;
  subscribeDayHud(listener: (snapshot: DayHudSnapshot) => void): () => void;
  playReplay(): void;
  pauseReplay(): void;
  toggleReplay(): void;
  setReplaySpeed(speed: ReplaySpeed): void;
  skipReplay(): void;
  restartReplay(): void;
  seekReplay(frameIndex: number): void;
  subscribeHud(listener: (snapshot: ReplayHudSnapshot) => void): () => void;
  subscribeStatus(listener: (status: ViewerStatus) => void): () => void;
  zoomBy(delta: number): void;
  resetCamera(): void;
  getStatus(): ViewerStatus;
  dispose(): void;
}

export async function createGameViewer(
  container: HTMLElement,
  initialOptions?: {
    mode?: ViewerMode;
    installedHardware?: HardwareId[];
    unlockedGadgets?: GadgetId[];
    world?: WorldState;
    nightResult?: NightResult;
    autoStartReplay?: boolean;
    onPlaceBeacon?: (pos: Vec2) => void;
    onRemoveBeacon?: (beaconId: BeaconId) => void;
    onSalvageHardware?: (hardwareId: HardwareId) => void;
    onBonusScrap?: (amount: number) => void;
  }
): Promise<GameViewerController> {
  const sceneRig: SceneRig = createSceneRig(container);
  const worldMesh = new WorldMesh();
  const botRig = await BotRig.create();
  const replayPlayer = new ReplayPlayer(botRig, worldMesh);
  const soundFx = new SoundFx();
  const dayController = new DayController({
    onPlaceBeacon: (pos) => initialOptions?.onPlaceBeacon?.(pos),
    onRemoveBeacon: (id) => initialOptions?.onRemoveBeacon?.(id),
    onSalvageHardware: (hwId) => initialOptions?.onSalvageHardware?.(hwId),
    onBonusScrap: (amount) => initialOptions?.onBonusScrap?.(amount),
    onUserInteraction: () => soundFx.unlock(),
  });

  sceneRig.scene.add(worldMesh.root);
  sceneRig.scene.add(botRig.root);

  let currentMode: ViewerMode = initialOptions?.mode ?? "day";
  let currentWorld: WorldState | null = initialOptions?.world ?? null;
  let currentNightResult: NightResult | null = initialOptions?.nightResult ?? null;
  let unlockedGadgets: GadgetId[] = [...(initialOptions?.unlockedGadgets ?? [])];
  let dayInputEnabled = true;
  let assetMode: "glb" | "greybox" = (await hasExternalAssetManifest()) && botRig.isUsingExternalAssets() ? "glb" : "greybox";
  let isDisposed = false;
  let ready = false;

  const statusListeners = new Set<(status: ViewerStatus) => void>();

  function getStatus(): ViewerStatus {
    return {
      webglReady: true,
      mode: currentMode,
      assetMode,
      mountedHardware: botRig.getMountedHardware(),
      ready,
    };
  }

  function emitStatus(): void {
    const snap = getStatus();
    for (const listener of statusListeners) {
      listener(snap);
    }
  }

  function applyMode(mode: ViewerMode, autoPlay = false): void {
    currentMode = mode;

    if (mode === "day") {
      replayPlayer.pause();
      dayController.setEnabled(dayInputEnabled);
      sceneRig.setMood("day");
      sceneRig.setCameraMode("camp_overview");
      botRig.setNightMode(false);
      worldMesh.setDayActorVisible(true);
      const daySnap = dayController.getSnapshot();
      worldMesh.setBoyPose(daySnap.boyPos.x, daySnap.boyPos.z, 0.48);
      if (!daySnap.hasMovedSinceSpawn) {
        botRig.root.position.set(1.25, 0, 1.15);
        botRig.root.rotation.y = -0.35;
      }
      if (currentWorld) {
        worldMesh.resetWorldStates(currentWorld);
      }
      sceneRig.snapCamera();
    } else if (mode === "bot_closeup") {
      replayPlayer.pause();
      dayController.setEnabled(false);
      sceneRig.setMood("day");
      sceneRig.setCameraMode("bot_closeup");
      botRig.setNightMode(false);
      worldMesh.setDayActorVisible(false);
      botRig.root.position.set(1.25, 0, 1.15);
      botRig.root.rotation.y = -0.22;
      sceneRig.setCloseupTarget(1.25, 1.15);
      sceneRig.snapCamera();
    } else {
      dayController.setEnabled(false);
      sceneRig.setMood("night");
      sceneRig.setCameraMode("follow");
      botRig.setNightMode(true);
      worldMesh.setDayActorVisible(false);
      if (autoPlay) {
        replayPlayer.restart();
        replayPlayer.play();
      }
      const snap = replayPlayer.update(0);
      sceneRig.setFollowTarget(snap.botX, snap.botZ);
      sceneRig.snapCamera();
    }

    emitStatus();
  }

  if (currentWorld) {
    worldMesh.buildWorld(currentWorld);
    dayController.syncState(currentWorld, unlockedGadgets, { resetActorsToCamp: true });
  }
  await worldMesh.waitForAssetUpgrades();
  if (currentNightResult) {
    replayPlayer.load(currentNightResult.frames, currentWorld ?? undefined);
  }
  if (initialOptions?.installedHardware) {
    await botRig.syncHardware(initialOptions.installedHardware);
  }

  applyMode(currentMode, initialOptions?.autoStartReplay ?? currentMode === "night_replay");

  // ResizeObserver keeps canvas matched to viewport
  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === container) {
        sceneRig.resize(entry.contentRect.width, entry.contentRect.height);
      }
    }
  });
  resizeObserver.observe(container);

  // Click (without drag) on canvas triggers Pulse Attack during DAY exploration & unlocks audio
  let clickStartX = 0;
  let clickStartY = 0;
  const onCanvasPointerDown = (e: PointerEvent): void => {
    soundFx.unlock();
    clickStartX = e.clientX;
    clickStartY = e.clientY;
  };
  const onCanvasPointerUp = (e: PointerEvent): void => {
    if (currentMode !== "day" || !dayInputEnabled || e.button !== 0) return;
    if (Math.hypot(e.clientX - clickStartX, e.clientY - clickStartY) < 6) {
      dayController.triggerAttack();
    }
  };
  sceneRig.renderer.domElement.addEventListener("pointerdown", onCanvasPointerDown);
  sceneRig.renderer.domElement.addEventListener("pointerup", onCanvasPointerUp);

  function processDayEvent(ev: DayVisualEvent): void {
    switch (ev.type) {
      case "step":
        worldMesh.spawnParticleBurst(ev.x, ev.z, PALETTE.terrainStone, 4, 1.3, 1.1, 0.05);
        soundFx.playStep();
        break;
      case "dash":
        worldMesh.triggerBoyHop();
        worldMesh.spawnParticleBurst(ev.x, ev.z, PALETTE.techShield, 14, 4.2, 2.5, 0.08);
        sceneRig.addCameraShake(0.18);
        soundFx.playDash();
        break;
      case "attack":
        worldMesh.triggerBoyHop();
        worldMesh.spawnBoyAttackArc(ev.x, ev.z, ev.rotY);
        sceneRig.addCameraShake(0.16);
        soundFx.playPulseAttack();
        break;
      case "enemy_hit":
        worldMesh.spawnParticleBurst(
          ev.x,
          ev.z,
          ev.defeated ? PALETTE.campWarm : PALETTE.dangerRed,
          ev.defeated ? 18 : 12,
          4.5,
          4.2,
          0.09
        );
        sceneRig.addCameraShake(ev.defeated ? 0.34 : 0.24);
        soundFx.playEnemyHit();
        break;
      case "boy_hit":
        worldMesh.spawnParticleBurst(ev.x, ev.z, PALETTE.dangerRed, 14, 3.8, 3.2, 0.085);
        sceneRig.addCameraShake(0.32);
        soundFx.playBoyHit();
        break;
      case "beacon_place":
        worldMesh.triggerBoyHop();
        worldMesh.spawnParticleBurst(ev.x, ev.z, PALETTE.techCyan, 16, 3.6, 4.4, 0.085);
        sceneRig.addCameraShake(0.12);
        soundFx.playBeaconPlace();
        break;
      case "beacon_remove":
        worldMesh.spawnParticleBurst(ev.x, ev.z, PALETTE.campWarm, 12, 2.8, 2.8, 0.075);
        soundFx.playBeaconRemove();
        break;
      case "salvage":
        worldMesh.triggerBoyHop();
        worldMesh.spawnParticleBurst(ev.x, ev.z, PALETTE.techShield, 22, 4.4, 5.2, 0.095);
        sceneRig.addCameraShake(0.22);
        soundFx.playSalvage();
        break;
      case "decoy":
        worldMesh.spawnParticleBurst(ev.x, ev.z, PALETTE.techCyan, 16, 4.0, 3.4, 0.08);
        soundFx.playDecoy();
        break;
      case "scan_pulse":
        worldMesh.spawnBotScanPulse(ev.x, ev.z);
        soundFx.playScanPulse();
        break;
    }
  }

  // Render loop
  let rafId = 0;
  let lastTime = performance.now();
  const startTime = lastTime;

  const tickLoop = (now: number): void => {
    if (isDisposed) return;
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    const elapsed = (now - startTime) / 1000;
    lastTime = now;

    let botMoving = false;
    if (currentMode === "night_replay") {
      sceneRig.setTargetFov(42);
      const state = replayPlayer.update(dt);
      botMoving = state.isMoving;
      sceneRig.setFollowTarget(state.botX, state.botZ);
    } else if (currentMode === "day") {
      const dayFrame = dayController.update(dt, elapsed);
      botMoving = dayFrame.botMoving;
      worldMesh.setBoyPose(dayFrame.boyX, dayFrame.boyZ, dayFrame.boyRotY);
      botRig.root.position.set(dayFrame.botX, 0, dayFrame.botZ);
      botRig.root.rotation.y = dayFrame.botRotY;
      sceneRig.setTargetFov(dayFrame.isDashing ? 47.5 : 42);
      worldMesh.updateDayVisuals({
        visorActive: dayFrame.visorActive,
        boyPos: { x: dayFrame.boyX, z: dayFrame.boyZ },
        boyRotY: dayFrame.boyRotY,
        boyMoving: dayFrame.boyMoving,
        boyDashing: dayFrame.isDashing,
        nearestPickupTarget: dayFrame.nearestPickupTarget,
        decoyPos: dayFrame.decoyPos,
        enemies: dayFrame.enemies,
        dt,
        elapsed,
      });
      for (const ev of dayFrame.events) {
        processDayEvent(ev);
      }
      if (dayFrame.hasMoved) {
        if (sceneRig.getCameraMode() !== "follow") {
          sceneRig.setCameraMode("follow");
        }
        sceneRig.setFollowTarget(dayFrame.boyX, dayFrame.boyZ);
      }
    } else {
      sceneRig.setTargetFov(40);
    }

    botRig.update(dt, elapsed, botMoving);
    worldMesh.update(dt, elapsed);
    sceneRig.update(dt, elapsed);
    sceneRig.render();

    if (!ready) {
      ready = true;
      emitStatus();
    }

    rafId = window.requestAnimationFrame(tickLoop);
  };

  // Render an immediate synchronous first frame so state & canvas are populated right away
  sceneRig.render();
  ready = true;
  emitStatus();
  rafId = window.requestAnimationFrame(tickLoop);

  return {
    setMode(mode: ViewerMode): void {
      applyMode(mode, mode === "night_replay");
    },
    getMode(): ViewerMode {
      return currentMode;
    },
    async setHardware(installed: HardwareId[]): Promise<void> {
      await botRig.syncHardware(installed);
      assetMode = botRig.isUsingExternalAssets() ? "glb" : "greybox";
      emitStatus();
    },
    loadScenario(world: WorldState, nightResult: NightResult): void {
      currentWorld = world;
      currentNightResult = nightResult;
      worldMesh.buildWorld(world);
      dayController.syncState(world, unlockedGadgets, { resetActorsToCamp: false });
      replayPlayer.load(nightResult.frames, world);
      if (currentMode === "night_replay") {
        replayPlayer.play();
      }
      emitStatus();
    },
    syncWorld(
      world: WorldState,
      nextGadgets: readonly GadgetId[],
      options?: { resetActorsToCamp?: boolean }
    ): void {
      const prevSeed = currentWorld?.seed;
      currentWorld = world;
      unlockedGadgets = [...nextGadgets];
      if (prevSeed !== world.seed) {
        worldMesh.buildWorld(world);
      } else {
        worldMesh.syncWorldEntities(world);
      }
      dayController.syncState(world, unlockedGadgets, options);
      if (options?.resetActorsToCamp && currentMode === "day") {
        sceneRig.setCameraMode("camp_overview");
        sceneRig.snapCamera();
      }
    },
    setDayInputEnabled(enabled: boolean): void {
      dayInputEnabled = enabled;
      dayController.setEnabled(enabled && currentMode === "day");
    },
    setDayNotice(message: string): void {
      dayController.setNotice(message);
    },
    triggerPlaceBeacon(): void {
      dayController.triggerPlaceBeacon();
    },
    triggerRemoveNearestBeacon(): boolean {
      return dayController.triggerRemoveNearestBeacon();
    },
    triggerAttack(): boolean {
      return dayController.triggerAttack();
    },
    triggerSalvageNearby(): boolean {
      return dayController.triggerSalvageNearby();
    },
    triggerDash(): boolean {
      return dayController.triggerDash();
    },
    triggerDecoy(): boolean {
      return dayController.triggerDecoy();
    },
    emitDayActionFx(type: "beacon_place" | "beacon_remove" | "salvage", pos?: Vec2): void {
      const p = pos ?? dayController.getSnapshot().boyPos;
      processDayEvent({ type, x: p.x, z: p.z });
    },
    toggleMute(): boolean {
      return soundFx.toggleMute();
    },
    isMuted(): boolean {
      return soundFx.isMuted();
    },
    playMorningChord(): void {
      soundFx.playMorningChord();
    },
    subscribeDayHud(listener: (snapshot: DayHudSnapshot) => void): () => void {
      return dayController.subscribe(listener);
    },
    playReplay(): void {
      replayPlayer.play();
    },
    pauseReplay(): void {
      replayPlayer.pause();
    },
    toggleReplay(): void {
      replayPlayer.togglePlayPause();
    },
    setReplaySpeed(speed: ReplaySpeed): void {
      replayPlayer.setSpeed(speed);
    },
    skipReplay(): void {
      replayPlayer.skipToEnd();
    },
    restartReplay(): void {
      replayPlayer.restart();
      replayPlayer.play();
    },
    seekReplay(frameIndex: number): void {
      replayPlayer.seekToFrame(frameIndex);
    },
    subscribeHud(listener: (snapshot: ReplayHudSnapshot) => void): () => void {
      return replayPlayer.subscribe(listener);
    },
    subscribeStatus(listener: (status: ViewerStatus) => void): () => void {
      statusListeners.add(listener);
      listener(getStatus());
      return () => {
        statusListeners.delete(listener);
      };
    },
    zoomBy(delta: number): void {
      sceneRig.zoomBy(delta);
    },
    resetCamera(): void {
      sceneRig.resetCamera();
    },
    getStatus,
    dispose(): void {
      isDisposed = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      sceneRig.renderer.domElement.removeEventListener("pointerdown", onCanvasPointerDown);
      sceneRig.renderer.domElement.removeEventListener("pointerup", onCanvasPointerUp);
      statusListeners.clear();
      dayController.dispose();
      soundFx.dispose();
      botRig.dispose();
      worldMesh.dispose();
      sceneRig.dispose();
    },
  };
}
