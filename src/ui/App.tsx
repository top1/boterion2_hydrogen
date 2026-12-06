import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  compileBotScript,
  createLlmClientFromEnv,
  generateMorningReport,
  resolveLlmEnvConfig,
} from "../ai";
import {
  BeaconId,
  BotScript,
  GadgetId,
  GamePhase,
  HARDWARE_CATALOG,
  HardwareId,
  MorningReport,
  NightResult,
  Vec2,
} from "../contracts";
import {
  CampaignState,
  advanceDay,
  applyNightResult,
  buildCapabilityManifest,
  craftGadget,
  createInitialCampaignState,
  installHardware,
  placeBeacon,
  removeBeacon,
  salvageHardwarePickup,
  simulateNight,
  validateBotScript,
} from "../core";
import {
  DayHudSnapshot,
  GameViewerController,
  ReplayHudSnapshot,
  ReplaySpeed,
  ViewerMode,
  ViewerStatus,
  createGameViewer,
  createMockDemoScenario,
} from "../render";
import { DayHud } from "./DayHud";
import { MorningReportModal } from "./MorningReportModal";
import { ReplayHud } from "./ReplayHud";
import { WorkbenchModal } from "./WorkbenchModal";

const ALL_HARDWARE: HardwareId[] = [
  "sensor_thermal",
  "sensor_material",
  "cpu_tactical",
  "module_shield",
  "module_heavy_arm",
];

interface BootParams {
  showcaseMode: ViewerMode | null;
  seed: number;
}

function parseBootParams(): BootParams {
  const params = new URLSearchParams(window.location.search);
  const autorun = params.get("autorun");
  const modeParam = params.get("mode");
  const seedRaw = Number(params.get("seed"));
  const seed = Number.isFinite(seedRaw) && seedRaw > 0 ? Math.floor(seedRaw) : 42;

  if (autorun === "night_demo" || modeParam === "night") {
    return { showcaseMode: "night_replay", seed };
  }
  if (autorun === "bot_closeup" || modeParam === "closeup") {
    return { showcaseMode: "bot_closeup", seed };
  }
  return { showcaseMode: null, seed };
}

export function App() {
  const boot = useMemo(() => parseBootParams(), []);
  const showcaseScenario = useMemo(
    () => (boot.showcaseMode ? createMockDemoScenario(boot.seed) : null),
    [boot]
  );

  const llmConfig = useMemo(() => resolveLlmEnvConfig(), []);
  const llmClient = useMemo(() => createLlmClientFromEnv(), []);

  const [campaign, setCampaign] = useState<CampaignState>(() =>
    createInitialCampaignState(boot.seed)
  );
  const campaignRef = useRef<CampaignState>(campaign);
  campaignRef.current = campaign;

  const [showcaseHardware, setShowcaseHardware] = useState<HardwareId[]>(() =>
    boot.showcaseMode === "bot_closeup"
      ? ALL_HARDWARE
      : showcaseScenario?.installedHardware ?? []
  );

  const activeWorld = showcaseScenario ? showcaseScenario.worldState : campaign.world;
  const activeHardware = showcaseScenario ? showcaseHardware : campaign.installedHardware;
  const activeScript = showcaseScenario ? showcaseScenario.botScript : campaign.activeScript;
  const activeGadgets = showcaseScenario
    ? showcaseScenario.unlockedGadgets
    : campaign.craftedGadgets;
  const activeResources = showcaseScenario ? showcaseScenario.inventory : campaign.resources;

  const capabilityManifest = useMemo(
    () => buildCapabilityManifest(activeHardware),
    [activeHardware]
  );

  const [viewerMode, setViewerMode] = useState<ViewerMode>(boot.showcaseMode ?? "day");
  const [viewerStatus, setViewerStatus] = useState<ViewerStatus>({
    webglReady: false,
    mode: boot.showcaseMode ?? "day",
    assetMode: "greybox",
    mountedHardware: activeHardware,
    ready: false,
  });

  const [dayHud, setDayHud] = useState<DayHudSnapshot>({
    boyPos: { x: -1.15, z: 1.35 },
    boyHp: 100,
    boyMaxHp: 100,
    isMoving: false,
    isDashing: false,
    attackCooldownRemaining: 0,
    bootsCooldownRemaining: 0,
    decoyCooldownRemaining: 0,
    decoyActiveRemaining: 0,
    nearbyPickup: null,
    nearestBeacon: null,
    nearestUndiscovered: null,
    nearbyEnemyCount: 0,
    activeZone: 0,
    hasMovedSinceSpawn: false,
    lastNotice: null,
  });
  const [soundMuted, setSoundMuted] = useState(false);

  const [replayHud, setReplayHud] = useState<ReplayHudSnapshot>({
    isPlaying: false,
    isFinished: false,
    speed: 2,
    frameIndex: 0,
    totalFrames: showcaseScenario?.nightResult.frames.length ?? 1,
    currentTick: 0,
    maxTick:
      showcaseScenario?.nightResult.frames[
        showcaseScenario.nightResult.frames.length - 1
      ]?.tick ?? 0,
    botHpPct: 100,
    botBatteryPct: 100,
    activeRuleId: null,
    activeAction: "idle",
    recentEvents: [],
  });

  const [activeNightResult, setActiveNightResult] = useState<NightResult | null>(
    showcaseScenario?.nightResult ?? null
  );
  const [morningReport, setMorningReport] = useState<MorningReport | null>(
    showcaseScenario?.morningReport ?? null
  );
  const [reportLoading, setReportLoading] = useState(false);
  const appliedNightDayRef = useRef<number | null>(null);

  const [workbenchInstruction, setWorkbenchInstruction] = useState("");
  const [compileBusy, setCompileBusy] = useState(false);
  const [compileFeedback, setCompileFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<GameViewerController | null>(null);

  const showToast = useCallback((msg: string): void => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 2600);
  }, []);

  const handlePlaceBeaconAt = useCallback(
    (pos: Vec2): void => {
      if (showcaseScenario) return;
      const current = campaignRef.current;
      const res = placeBeacon(current.world, pos);
      if (!res.ok) {
        viewerRef.current?.setDayNotice(res.error);
        return;
      }
      const next: CampaignState = { ...current, world: res.world };
      campaignRef.current = next;
      setCampaign(next);
      viewerRef.current?.syncWorld(next.world, next.craftedGadgets);
      viewerRef.current?.emitDayActionFx("beacon_place", pos);
      viewerRef.current?.setDayNotice(`Beacon ${res.beacon.id} platziert!`);
    },
    [showcaseScenario]
  );

  const handleRemoveBeacon = useCallback(
    (beaconId: BeaconId): void => {
      if (showcaseScenario) return;
      const current = campaignRef.current;
      const targetBeacon = current.world.beacons.find((b) => b.id === beaconId);
      const nextWorld = removeBeacon(current.world, beaconId);
      if (nextWorld === current.world) return;
      const next: CampaignState = { ...current, world: nextWorld };
      campaignRef.current = next;
      setCampaign(next);
      viewerRef.current?.syncWorld(next.world, next.craftedGadgets);
      viewerRef.current?.emitDayActionFx(
        "beacon_remove",
        targetBeacon ? { x: targetBeacon.x, z: targetBeacon.z } : undefined
      );
      viewerRef.current?.setDayNotice(`Beacon ${beaconId} entfernt.`);
    },
    [showcaseScenario]
  );

  const handleBonusScrap = useCallback(
    (amount: number): void => {
      if (showcaseScenario || amount <= 0) return;
      setCampaign((prev) => {
        const next: CampaignState = {
          ...prev,
          resources: {
            ...prev.resources,
            scrap: prev.resources.scrap + amount,
          },
        };
        campaignRef.current = next;
        return next;
      });
    },
    [showcaseScenario]
  );

  const handleSalvageHardware = useCallback(
    (hardwareId: HardwareId): void => {
      if (showcaseScenario) return;
      const current = campaignRef.current;
      const pickupPos = current.world.hardwarePickups.find(
        (p) => p.hardwareId === hardwareId
      );
      const res = salvageHardwarePickup(current.world, hardwareId);
      if (!res.salvaged) return;
      const nextRecovered = current.recoveredHardware.includes(hardwareId)
        ? current.recoveredHardware
        : [...current.recoveredHardware, hardwareId];
      const next: CampaignState = {
        ...current,
        world: res.world,
        recoveredHardware: nextRecovered,
      };
      campaignRef.current = next;
      setCampaign(next);
      viewerRef.current?.syncWorld(next.world, next.craftedGadgets);
      viewerRef.current?.emitDayActionFx(
        "salvage",
        pickupPos ? { x: pickupPos.x, z: pickupPos.z } : undefined
      );
      viewerRef.current?.setDayNotice(
        `Hardware geborgen: ${HARDWARE_CATALOG[hardwareId].name}!`
      );
      showToast(`Hardware geborgen: ${HARDWARE_CATALOG[hardwareId].name}`);
    },
    [showcaseScenario, showToast]
  );

  // Mount Three.js scene once per seed / showcaseMode
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    let disposed = false;
    let unsubHud: (() => void) | null = null;
    let unsubStatus: (() => void) | null = null;
    let unsubDay: (() => void) | null = null;

    const initialWorld = showcaseScenario
      ? showcaseScenario.worldState
      : campaignRef.current.world;
    const initialHardware =
      boot.showcaseMode === "bot_closeup"
        ? ALL_HARDWARE
        : showcaseScenario
          ? showcaseScenario.installedHardware
          : campaignRef.current.installedHardware;

    void createGameViewer(host, {
      mode: boot.showcaseMode ?? "day",
      installedHardware: initialHardware,
      unlockedGadgets: showcaseScenario
        ? showcaseScenario.unlockedGadgets
        : campaignRef.current.craftedGadgets,
      world: initialWorld,
      nightResult: showcaseScenario?.nightResult,
      autoStartReplay: boot.showcaseMode === "night_replay",
      onPlaceBeacon: handlePlaceBeaconAt,
      onRemoveBeacon: handleRemoveBeacon,
      onSalvageHardware: handleSalvageHardware,
      onBonusScrap: handleBonusScrap,
    }).then((viewer) => {
      if (disposed) {
        viewer.dispose();
        return;
      }
      viewerRef.current = viewer;
      setSoundMuted(viewer.isMuted());
      unsubHud = viewer.subscribeHud(setReplayHud);
      unsubStatus = viewer.subscribeStatus(setViewerStatus);
      unsubDay = viewer.subscribeDayHud(setDayHud);
    });

    return () => {
      disposed = true;
      unsubHud?.();
      unsubStatus?.();
      unsubDay?.();
      viewerRef.current?.dispose();
      viewerRef.current = null;
    };
  }, [boot, showcaseScenario, handlePlaceBeaconAt, handleRemoveBeacon, handleSalvageHardware, handleBonusScrap]);

  const setCampaignPhase = useCallback((phase: GamePhase): void => {
    setCampaign((prev) => ({ ...prev, phase }));
  }, []);

  const handleOpenEvening = (): void => {
    setCompileFeedback(null);
    if (showcaseScenario) {
      setViewerMode("bot_closeup");
      viewerRef.current?.setMode("bot_closeup");
      return;
    }
    viewerRef.current?.setDayInputEnabled(false);
    setCampaignPhase("EVENING");
    setViewerMode("bot_closeup");
    viewerRef.current?.setMode("bot_closeup");
  };

  const handleCloseEvening = (): void => {
    if (showcaseScenario) {
      setViewerMode("day");
      viewerRef.current?.setMode("day");
      return;
    }
    setCampaignPhase("DAY");
    setViewerMode("day");
    viewerRef.current?.setMode("day");
    viewerRef.current?.setDayInputEnabled(true);
  };

  const handleToggleHardware = (id: HardwareId): void => {
    if (showcaseScenario) {
      const next = showcaseHardware.includes(id)
        ? showcaseHardware.filter((item) => item !== id)
        : [...showcaseHardware, id];
      setShowcaseHardware(next);
      void viewerRef.current?.setHardware(next);
      return;
    }

    setCampaign((prev) => {
      const isInstalled = prev.installedHardware.includes(id);
      if (!isInstalled && !prev.recoveredHardware.includes(id)) {
        return prev;
      }
      const nextInstalled = isInstalled
        ? prev.installedHardware.filter((item) => item !== id)
        : installHardware(prev.installedHardware, id);
      void viewerRef.current?.setHardware(nextInstalled);
      return { ...prev, installedHardware: nextInstalled };
    });
  };

  const handleCompileInstruction = async (instruction: string): Promise<void> => {
    const trimmed = instruction.trim();
    if (!trimmed) return;
    setCompileBusy(true);
    setCompileFeedback(null);

    try {
      const result = await compileBotScript({
        client: llmClient,
        instruction: trimmed,
        manifest: capabilityManifest,
        currentScript: activeScript,
        lastTelemetry: campaign.lastNightResult?.telemetry,
        validate: validateBotScript,
      });

      if (result.ok) {
        if (!showcaseScenario) {
          setCampaign((prev) => ({ ...prev, activeScript: result.script }));
        }
        setCompileFeedback({
          ok: true,
          message: `Skript „${result.script.scriptName}“ in ${result.attempts} Versuch(en) kompiliert (${result.script.rules.length} Regeln).`,
        });
      } else {
        setCompileFeedback({
          ok: false,
          message: `Kompilierung fehlgeschlagen (${result.errors.join("; ")}) – letztes gültiges Skript bleibt aktiv.`,
        });
      }
    } finally {
      setCompileBusy(false);
    }
  };

  const handleUpdateScript = (nextScript: BotScript): void => {
    if (showcaseScenario) return;
    const validation = validateBotScript(nextScript, capabilityManifest);
    if (!validation.ok) {
      setCompileFeedback({ ok: false, message: validation.errors.join("; ") });
      return;
    }
    setCampaign((prev) => ({ ...prev, activeScript: validation.script }));
  };

  const handleStartNightReplay = (): void => {
    if (showcaseScenario) {
      setViewerMode("night_replay");
      viewerRef.current?.setMode("night_replay");
      return;
    }

    const current = campaignRef.current;
    const nightSeed = boot.seed + current.day * 31;
    const nightResult = simulateNight({
      world: current.world,
      day: current.day,
      seed: nightSeed,
      installedHardware: current.installedHardware,
      script: current.activeScript,
      initialHp: current.botHp,
    });

    appliedNightDayRef.current = null;
    setMorningReport(null);
    setActiveNightResult(nightResult);
    setCampaign((prev) => ({ ...prev, phase: "NIGHT_REPLAY" }));
    setViewerMode("night_replay");
    viewerRef.current?.setDayInputEnabled(false);
    viewerRef.current?.loadScenario(current.world, nightResult);
    viewerRef.current?.setMode("night_replay");
  };

  const handleOpenMorningReport = async (): Promise<void> => {
    if (showcaseScenario) {
      setMorningReport(showcaseScenario.morningReport);
      setCampaign((prev) => ({ ...prev, phase: "MORNING" }));
      return;
    }

    const nightResult = activeNightResult;
    if (!nightResult) return;

    setCampaign((prev) => ({ ...prev, phase: "MORNING" }));
    setViewerMode("day");
    viewerRef.current?.setMode("day");
    viewerRef.current?.setDayInputEnabled(false);
    viewerRef.current?.playMorningChord();

    if (appliedNightDayRef.current === nightResult.day && morningReport) {
      return;
    }

    setReportLoading(true);
    try {
      const current = campaignRef.current;
      const report = await generateMorningReport({
        client: llmClient,
        telemetry: nightResult.telemetry,
        mind: current.botMind,
      });
      setMorningReport(report);

      if (appliedNightDayRef.current !== nightResult.day) {
        appliedNightDayRef.current = nightResult.day;
        setCampaign((prev) => {
          const updated = applyNightResult(prev, nightResult, report.memoryEntry);
          viewerRef.current?.syncWorld(updated.world, updated.craftedGadgets);
          return updated;
        });
      }
    } finally {
      setReportLoading(false);
    }
  };

  const handleCraftGadget = (gadgetId: GadgetId): void => {
    if (showcaseScenario) return;
    setCampaign((prev) => {
      const crafted = craftGadget(prev.resources, prev.craftedGadgets, gadgetId);
      if (!crafted.ok) {
        showToast(crafted.error);
        return prev;
      }
      const next: CampaignState = {
        ...prev,
        resources: crafted.inventory,
        craftedGadgets: crafted.crafted,
      };
      viewerRef.current?.syncWorld(next.world, next.craftedGadgets);
      showToast(`Gadget gebaut!`);
      return next;
    });
  };

  const handleStartNextDay = (): void => {
    setMorningReport(null);
    setActiveNightResult(null);
    setCompileFeedback(null);
    setCampaign((prev) => {
      const nextDay = advanceDay(prev.day);
      const next: CampaignState = {
        ...prev,
        day: nextDay,
        phase: "DAY",
      };
      viewerRef.current?.syncWorld(next.world, next.craftedGadgets, {
        resetActorsToCamp: true,
      });
      viewerRef.current?.setMode("day");
      viewerRef.current?.setDayInputEnabled(true);
      return next;
    });
    setViewerMode("day");
  };

  const phaseLabel =
    showcaseScenario
      ? viewerMode === "day"
        ? "Tag (Camp)"
        : viewerMode === "night_replay"
          ? "Nacht-Replay"
          : "Bot-Inspektor"
      : campaign.phase === "DAY"
        ? `Tag ${campaign.day} · Erkundung`
        : campaign.phase === "EVENING"
          ? `Abend ${campaign.day} · Werkbank`
          : campaign.phase === "NIGHT_REPLAY"
            ? `Nacht ${campaign.day} · Replay`
            : `Morgen ${campaign.day} · Debriefing`;

  const llmModeLabel = llmConfig.mode === "live" ? `Live-LLM (${llmConfig.model})` : "Mock-KI";

  return (
    <div
      className="app-shell"
      data-scene-ready={viewerStatus.ready ? "true" : "false"}
      data-scene-mode={viewerStatus.mode}
      data-asset-mode={viewerStatus.assetMode}
      data-mounted-hardware-count={String(viewerStatus.mountedHardware.length)}
      data-replay-tick={String(replayHud.currentTick)}
      data-game-phase={showcaseScenario ? viewerMode.toUpperCase() : campaign.phase}
      data-game-day={String(campaign.day)}
    >
      <div className="canvas-stage" ref={canvasHostRef} />

      <div className="hud-overlay">
        <header className="hud-topbar">
          <div className="brand-group">
            <span className="brand-title">Boy &amp; Bot</span>
            <span
              className={`badge ${viewerMode === "night_replay" ? "cyan" : "warm"}`}
              data-testid="phase-badge"
            >
              {phaseLabel}
            </span>
            <span className="badge">Seed {boot.seed}</span>
            <span className="badge">
              Assets: {viewerStatus.assetMode === "glb" ? "GLB" : "Greybox"}
            </span>
            <span className="badge">{llmModeLabel}</span>
          </div>

          <div className="resource-strip" data-testid="resource-strip">
            <span className="resource-pill">Schrott: {activeResources.scrap}</span>
            <span className="resource-pill">Kerne: {activeResources.core_shard}</span>
            <span className="resource-pill">Selten: {activeResources.rare_core}</span>
          </div>

          <div className="toolbar-actions">
            {showcaseScenario ? (
              <>
                <button
                  type="button"
                  className={`btn ${viewerMode === "day" ? "active" : ""}`}
                  onClick={() => {
                    setViewerMode("day");
                    viewerRef.current?.setMode("day");
                  }}
                >
                  Tag
                </button>
                <button
                  type="button"
                  className={`btn ${viewerMode === "night_replay" ? "active" : ""}`}
                  onClick={() => {
                    setViewerMode("night_replay");
                    viewerRef.current?.setMode("night_replay");
                  }}
                >
                  Nacht-Replay
                </button>
                <button
                  type="button"
                  className={`btn ${viewerMode === "bot_closeup" ? "active" : ""}`}
                  onClick={() => {
                    setShowcaseHardware(ALL_HARDWARE);
                    void viewerRef.current?.setHardware(ALL_HARDWARE);
                    setViewerMode("bot_closeup");
                    viewerRef.current?.setMode("bot_closeup");
                  }}
                >
                  Bot-Inspektor
                </button>
              </>
            ) : (
              <>
                {campaign.phase === "DAY" && (
                  <button
                    type="button"
                    className="btn warm"
                    onClick={handleOpenEvening}
                    data-testid="topbar-workbench-btn"
                  >
                    Werkbank / Abend
                  </button>
                )}
                {campaign.phase === "NIGHT_REPLAY" && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => void handleOpenMorningReport()}
                    data-testid="topbar-morning-btn"
                  >
                    Morgenbericht
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const muted = viewerRef.current?.toggleMute() ?? false;
                    setSoundMuted(muted);
                  }}
                  title="Ton umschalten"
                >
                  {soundMuted ? "Ton: Aus" : "Ton: An"}
                </button>
              </>
            )}
          </div>
        </header>

        {toastMsg && (
          <div style={{ alignSelf: "center" }}>
            <span className="badge shield">{toastMsg}</span>
          </div>
        )}

        <footer className="hud-bottom">
          {viewerMode === "night_replay" && (
            <ReplayHud
              snapshot={replayHud}
              script={activeScript}
              onTogglePlayPause={() => viewerRef.current?.toggleReplay()}
              onSetSpeed={(spd: ReplaySpeed) => viewerRef.current?.setReplaySpeed(spd)}
              onSkip={() => viewerRef.current?.skipReplay()}
              onRestart={() => viewerRef.current?.restartReplay()}
              onSeekFrame={(frameIdx: number) => viewerRef.current?.seekReplay(frameIdx)}
              onOpenMorningReport={
                showcaseScenario ? undefined : () => void handleOpenMorningReport()
              }
            />
          )}

          {viewerMode === "day" && !showcaseScenario && campaign.phase === "DAY" && (
            <DayHud
              day={campaign.day}
              snapshot={dayHud}
              beacons={activeWorld.beacons}
              recoveredHardware={campaign.recoveredHardware}
              unlockedGadgets={activeGadgets}
              onPlaceBeacon={() => viewerRef.current?.triggerPlaceBeacon()}
              onRemoveBeacon={handleRemoveBeacon}
              onRemoveNearestBeacon={() => viewerRef.current?.triggerRemoveNearestBeacon()}
              onAttack={() => viewerRef.current?.triggerAttack()}
              onSalvageNearby={() => viewerRef.current?.triggerSalvageNearby()}
              onTriggerDash={() => viewerRef.current?.triggerDash()}
              onTriggerDecoy={() => viewerRef.current?.triggerDecoy()}
              onZoomIn={() => viewerRef.current?.zoomBy(-2.5)}
              onZoomOut={() => viewerRef.current?.zoomBy(2.5)}
              onResetCamera={() => viewerRef.current?.resetCamera()}
              onStartEvening={handleOpenEvening}
            />
          )}

          {viewerMode === "day" && showcaseScenario && (
            <div className="footer-pill">
              <span>
                Camp-Ansicht: Junge &amp; Bot am sicheren Lagerfeuer · Zone 1–3 im Überblick
              </span>
              <div className="toolbar-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => viewerRef.current?.zoomBy(-2.5)}
                >
                  Zoom +
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => viewerRef.current?.zoomBy(2.5)}
                >
                  Zoom -
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => viewerRef.current?.resetCamera()}
                >
                  Kamera Reset
                </button>
              </div>
            </div>
          )}

          {viewerMode === "bot_closeup" && (
            <div className="footer-pill">
              <div className="socket-chips">
                <span className="badge cyan">SOCKET_HEAD: Sensoren</span>
                <span className="badge warm">SOCKET_BACK: Co-Prozessor</span>
                <span className="badge shield">SOCKET_LEFT_ARM: Schild</span>
                <span className="badge">SOCKET_RIGHT_ARM: Schwerlast-Arm</span>
              </div>
              <span className="badge cyan">
                Module: {viewerStatus.mountedHardware.length} / 5
              </span>
            </div>
          )}
        </footer>
      </div>

      <WorkbenchModal
        open={!showcaseScenario && campaign.phase === "EVENING"}
        day={campaign.day}
        installedHardware={activeHardware}
        discoveredHardware={campaign.recoveredHardware}
        capabilityManifest={capabilityManifest}
        script={activeScript}
        lastTelemetry={campaign.lastNightResult?.telemetry}
        llmModeLabel={llmModeLabel}
        initialInstruction={workbenchInstruction}
        compileBusy={compileBusy}
        compileFeedback={compileFeedback}
        onToggleHardware={handleToggleHardware}
        onCompileInstruction={handleCompileInstruction}
        onUpdateScript={handleUpdateScript}
        onClose={handleCloseEvening}
        onStartNightReplay={handleStartNightReplay}
      />

      {activeNightResult && (
        <MorningReportModal
          open={campaign.phase === "MORNING"}
          telemetry={activeNightResult.telemetry}
          report={morningReport}
          reportLoading={reportLoading}
          mindState={campaign.botMind}
          inventory={activeResources}
          unlockedGadgets={activeGadgets}
          onAdoptPatch={(suggestedInstruction) => {
            setWorkbenchInstruction(suggestedInstruction);
            showToast("Patch-Anweisung für nächste Werkbank übernommen.");
          }}
          onCraftGadget={handleCraftGadget}
          onStartNextDay={showcaseScenario ? undefined : handleStartNextDay}
          onClose={() => {
            if (showcaseScenario) {
              setCampaign((prev) => ({ ...prev, phase: "DAY" }));
            } else {
              handleStartNextDay();
            }
          }}
        />
      )}
    </div>
  );
}
