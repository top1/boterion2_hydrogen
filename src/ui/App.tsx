import { useEffect, useMemo, useRef, useState } from "react";
import {
  BotScript,
  CapabilityManifest,
  GADGET_CATALOG,
  GadgetId,
  HARDWARE_CATALOG,
  HardwareId,
} from "../contracts";
import {
  createGameViewer,
  createMockDemoScenario,
  GameViewerController,
  ReplayHudSnapshot,
  ReplaySpeed,
  ViewerMode,
  ViewerStatus,
} from "../render";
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
  mode: ViewerMode;
  seed: number;
  initialHardware?: HardwareId[];
}

function parseBootParams(): BootParams {
  const params = new URLSearchParams(window.location.search);
  const autorun = params.get("autorun");
  const modeParam = params.get("mode");
  const seedRaw = Number(params.get("seed"));
  const seed = Number.isFinite(seedRaw) && seedRaw > 0 ? Math.floor(seedRaw) : 42;

  if (autorun === "night_demo") {
    return { mode: "night_replay", seed };
  }
  if (autorun === "bot_closeup") {
    return {
      mode: "bot_closeup",
      seed,
      initialHardware: ALL_HARDWARE,
    };
  }
  if (modeParam === "night") {
    return { mode: "night_replay", seed };
  }
  if (modeParam === "closeup") {
    return {
      mode: "bot_closeup",
      seed,
      initialHardware: ALL_HARDWARE,
    };
  }
  return { mode: "day", seed };
}

function buildCapabilityFromHardware(installed: HardwareId[]): CapabilityManifest {
  const sensors = new Set<CapabilityManifest["unlockedSensors"][number]>([
    "self.hpPct",
    "self.batteryPct",
    "self.cargoFree",
    "self.distToCamp",
    "nearestObjectDist",
  ]);
  const actions = new Set<CapabilityManifest["unlockedActions"][number]>([
    "retreatToCamp",
    "moveToBeacon",
    "collectNearest",
    "wander",
  ]);
  let maxRules = 4;
  let maxConditionsPerRule = 1;
  let maxHp = 100;
  let cargoCapacity = 4;
  let collectTimeFactor = 1;
  let speechTier: 1 | 2 | 3 = 1;

  for (const id of installed) {
    const spec = HARDWARE_CATALOG[id];
    for (const s of spec.unlockedSensors) sensors.add(s);
    for (const a of spec.unlockedActions) actions.add(a);
    maxRules += spec.statBonuses.maxRulesBonus ?? 0;
    maxConditionsPerRule += spec.statBonuses.maxConditionsPerRuleBonus ?? 0;
    maxHp += spec.statBonuses.maxHpBonus ?? 0;
    cargoCapacity += spec.statBonuses.cargoSlotsBonus ?? 0;
    if (spec.statBonuses.collectTimeMultiplier !== undefined) {
      collectTimeFactor *= spec.statBonuses.collectTimeMultiplier;
    }
    if (spec.statBonuses.minSpeechTier !== undefined && spec.statBonuses.minSpeechTier > speechTier) {
      speechTier = spec.statBonuses.minSpeechTier;
    }
  }

  return {
    installedHardware: [...installed],
    unlockedSensors: [...sensors],
    unlockedActions: [...actions],
    maxRules,
    maxConditionsPerRule,
    maxHp,
    maxBattery: 300,
    speed: 2.5,
    cargoCapacity,
    collectTimeFactor,
    speechTier,
  };
}

export function App() {
  const boot = useMemo(() => parseBootParams(), []);
  const scenario = useMemo(() => createMockDemoScenario(boot.seed), [boot.seed]);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<GameViewerController | null>(null);

  const [mode, setMode] = useState<ViewerMode>(boot.mode);
  const [installedHardware, setInstalledHardware] = useState<HardwareId[]>(
    boot.initialHardware ?? scenario.installedHardware
  );
  const [script, setScript] = useState<BotScript>(scenario.botScript);
  const [inventory, setInventory] = useState(scenario.inventory);
  const [unlockedGadgets, setUnlockedGadgets] = useState<GadgetId[]>(scenario.unlockedGadgets);

  const [viewerStatus, setViewerStatus] = useState<ViewerStatus>({
    webglReady: false,
    mode: boot.mode,
    assetMode: "greybox",
    mountedHardware: boot.initialHardware ?? scenario.installedHardware,
    ready: false,
  });

  const [replayHud, setReplayHud] = useState<ReplayHudSnapshot>({
    isPlaying: false,
    isFinished: false,
    speed: 2,
    frameIndex: 0,
    totalFrames: scenario.nightResult.frames.length,
    currentTick: 0,
    maxTick: scenario.nightResult.frames[scenario.nightResult.frames.length - 1]?.tick ?? 0,
    botHpPct: 100,
    botBatteryPct: 100,
    activeRuleId: null,
    activeAction: "idle",
    recentEvents: [],
  });

  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [workbenchInstruction, setWorkbenchInstruction] = useState("");
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const capabilityManifest = useMemo(
    () => buildCapabilityFromHardware(installedHardware),
    [installedHardware]
  );

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    let disposed = false;
    let unsubHud: (() => void) | null = null;
    let unsubStatus: (() => void) | null = null;

    void createGameViewer(host, {
      mode: boot.mode,
      installedHardware: boot.initialHardware ?? scenario.installedHardware,
      world: scenario.worldState,
      nightResult: scenario.nightResult,
      autoStartReplay: boot.mode === "night_replay",
    }).then((viewer) => {
      if (disposed) {
        viewer.dispose();
        return;
      }
      viewerRef.current = viewer;
      unsubHud = viewer.subscribeHud(setReplayHud);
      unsubStatus = viewer.subscribeStatus(setViewerStatus);
    });

    return () => {
      disposed = true;
      unsubHud?.();
      unsubStatus?.();
      viewerRef.current?.dispose();
      viewerRef.current = null;
    };
  }, [boot, scenario]);

  const handleModeSwitch = (nextMode: ViewerMode): void => {
    setMode(nextMode);
    if (nextMode === "bot_closeup") {
      setInstalledHardware(ALL_HARDWARE);
      void viewerRef.current?.setHardware(ALL_HARDWARE);
    }
    viewerRef.current?.setMode(nextMode);
  };

  const handleToggleHardware = (id: HardwareId): void => {
    const next = installedHardware.includes(id)
      ? installedHardware.filter((item) => item !== id)
      : [...installedHardware, id];
    setInstalledHardware(next);
    void viewerRef.current?.setHardware(next);
  };

  const handleApplyInstruction = (instruction: string): void => {
    const trimmed = instruction.trim();
    if (!trimmed) return;
    setScript((prev) => ({
      ...prev,
      scriptName: trimmed.slice(0, 32),
    }));
    setToastMsg("Strategie-Vorschau übernommen.");
    window.setTimeout(() => setToastMsg(null), 2200);
  };

  const handleCraftGadget = (gadgetId: GadgetId): void => {
    const spec = GADGET_CATALOG[gadgetId];
    if (unlockedGadgets.includes(gadgetId)) return;
    if (
      inventory.scrap < spec.cost.scrap ||
      inventory.core_shard < spec.cost.core_shard ||
      inventory.rare_core < spec.cost.rare_core
    ) {
      return;
    }
    setInventory((prev) => ({
      scrap: prev.scrap - spec.cost.scrap,
      core_shard: prev.core_shard - spec.cost.core_shard,
      rare_core: prev.rare_core - spec.cost.rare_core,
    }));
    setUnlockedGadgets((prev) => [...prev, gadgetId]);
  };

  const modeLabel =
    mode === "day" ? "Tag (Camp)" : mode === "night_replay" ? "Nacht-Replay" : "Bot-Inspektor";

  return (
    <div
      className="app-shell"
      data-scene-ready={viewerStatus.ready ? "true" : "false"}
      data-scene-mode={viewerStatus.mode}
      data-asset-mode={viewerStatus.assetMode}
      data-mounted-hardware-count={String(viewerStatus.mountedHardware.length)}
      data-replay-tick={String(replayHud.currentTick)}
    >
      <div className="canvas-stage" ref={canvasHostRef} />

      <div className="hud-overlay">
        <header className="hud-topbar">
          <div className="brand-group">
            <span className="brand-title">Boy &amp; Bot</span>
            <span className={`badge ${mode === "night_replay" ? "cyan" : "warm"}`}>
              {modeLabel}
            </span>
            <span className="badge">Seed {boot.seed}</span>
            <span className="badge">
              Assets: {viewerStatus.assetMode === "glb" ? "GLB" : "Greybox"}
            </span>
          </div>

          <div className="resource-strip">
            <span className="resource-pill">Schrott: {inventory.scrap}</span>
            <span className="resource-pill">Kerne: {inventory.core_shard}</span>
            <span className="resource-pill">Selten: {inventory.rare_core}</span>
          </div>

          <div className="toolbar-actions">
            <button
              type="button"
              className={`btn ${mode === "day" ? "active" : ""}`}
              onClick={() => handleModeSwitch("day")}
            >
              Tag
            </button>
            <button
              type="button"
              className={`btn ${mode === "night_replay" ? "active" : ""}`}
              onClick={() => handleModeSwitch("night_replay")}
            >
              Nacht-Replay
            </button>
            <button
              type="button"
              className={`btn ${mode === "bot_closeup" ? "active" : ""}`}
              onClick={() => handleModeSwitch("bot_closeup")}
            >
              Bot-Inspektor
            </button>
            <button type="button" className="btn warm" onClick={() => setWorkbenchOpen(true)}>
              Werkbank
            </button>
            <button type="button" className="btn" onClick={() => setReportOpen(true)}>
              Morgenbericht
            </button>
          </div>
        </header>

        {toastMsg && (
          <div style={{ alignSelf: "center" }}>
            <span className="badge shield">{toastMsg}</span>
          </div>
        )}

        <footer className="hud-bottom">
          {mode === "night_replay" && (
            <ReplayHud
              snapshot={replayHud}
              script={script}
              onTogglePlayPause={() => viewerRef.current?.toggleReplay()}
              onSetSpeed={(spd: ReplaySpeed) => viewerRef.current?.setReplaySpeed(spd)}
              onSkip={() => viewerRef.current?.skipReplay()}
              onRestart={() => viewerRef.current?.restartReplay()}
              onSeekFrame={(frameIdx: number) => viewerRef.current?.seekReplay(frameIdx)}
            />
          )}

          {mode === "day" && (
            <div className="footer-pill">
              <span>
                Camp-Ansicht: Junge &amp; Bot am sicheren Lagerfeuer · Zone 1–3 im Überblick (Mausrad:
                Zoom, Ziehen: Drehen)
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

          {mode === "bot_closeup" && (
            <div className="footer-pill">
              <div className="socket-chips">
                <span className="badge cyan">
                  SOCKET_HEAD: Wärmesensor + Material-Scanner
                </span>
                <span className="badge warm">SOCKET_BACK: Taktik-Co-Prozessor</span>
                <span className="badge shield">SOCKET_LEFT_ARM: Schild-Emitter</span>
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
        open={workbenchOpen}
        installedHardware={installedHardware}
        discoveredHardware={scenario.discoveredHardware}
        capabilityManifest={capabilityManifest}
        script={script}
        initialInstruction={workbenchInstruction}
        onToggleHardware={handleToggleHardware}
        onApplyInstruction={handleApplyInstruction}
        onClose={() => setWorkbenchOpen(false)}
        onStartNightReplay={() => {
          setWorkbenchOpen(false);
          handleModeSwitch("night_replay");
        }}
      />

      <MorningReportModal
        open={reportOpen}
        telemetry={scenario.nightResult.telemetry}
        report={scenario.morningReport}
        mindState={scenario.botMindState}
        inventory={inventory}
        unlockedGadgets={unlockedGadgets}
        onAdoptPatch={(suggestedInstruction) => {
          setWorkbenchInstruction(suggestedInstruction);
          setReportOpen(false);
          setWorkbenchOpen(true);
        }}
        onCraftGadget={handleCraftGadget}
        onClose={() => setReportOpen(false)}
      />
    </div>
  );
}
