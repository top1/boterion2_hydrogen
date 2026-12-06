import { useEffect, useState } from "react";
import {
  BASE_BOT_STATS,
  BotScript,
  CapabilityManifest,
  DEFAULT_STARTER_SCRIPT,
  HARDWARE_CATALOG,
  HardwareId,
  NightTelemetry,
} from "../contracts";

interface WorkbenchModalProps {
  open: boolean;
  day: number;
  installedHardware: HardwareId[];
  discoveredHardware: HardwareId[];
  capabilityManifest: CapabilityManifest;
  script: BotScript;
  lastTelemetry?: NightTelemetry | null;
  llmModeLabel?: string;
  initialInstruction?: string;
  compileBusy?: boolean;
  compileFeedback?: { ok: boolean; message: string } | null;
  onToggleHardware: (hardwareId: HardwareId) => void;
  onCompileInstruction: (instruction: string) => Promise<void> | void;
  onUpdateScript: (nextScript: BotScript) => void;
  onClose: () => void;
  onStartNightReplay: () => void;
}

const ALL_HARDWARE_IDS: HardwareId[] = [
  "sensor_thermal",
  "sensor_material",
  "cpu_tactical",
  "module_shield",
  "module_heavy_arm",
];

export function WorkbenchModal({
  open,
  day,
  installedHardware,
  discoveredHardware,
  capabilityManifest,
  script,
  lastTelemetry,
  llmModeLabel = "Mock-KI",
  initialInstruction = "",
  compileBusy = false,
  compileFeedback = null,
  onToggleHardware,
  onCompileInstruction,
  onUpdateScript,
  onClose,
  onStartNightReplay,
}: WorkbenchModalProps) {
  const [instruction, setInstruction] = useState(
    initialInstruction ||
      "Steuere Beacon B1 an, sammle nahe Objekte und ziehe unter 30% HP ins Camp zurück."
  );

  useEffect(() => {
    if (initialInstruction.trim().length > 0) {
      setInstruction(initialInstruction);
    }
  }, [initialInstruction]);

  if (!open) {
    return null;
  }

  const handleAdjustPriority = (ruleId: string, delta: number): void => {
    const nextRules = script.rules
      .map((rule) =>
        rule.id === ruleId
          ? { ...rule, priority: Math.max(0, Math.min(1000, rule.priority + delta)) }
          : rule
      )
      .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
    onUpdateScript({ ...script, rules: nextRules });
  };

  const handleRemoveRule = (ruleId: string): void => {
    const nextRules = script.rules.filter((rule) => rule.id !== ruleId);
    onUpdateScript({ ...script, rules: nextRules });
  };

  const handleResetStarter = (): void => {
    onUpdateScript({
      scriptName: DEFAULT_STARTER_SCRIPT.scriptName,
      rules: DEFAULT_STARTER_SCRIPT.rules.map((r) => ({
        ...r,
        when: { all: r.when.all.map((c) => ({ ...c })) },
        do: { action: r.do.action, params: { ...r.do.params } },
      })),
    });
  };

  return (
    <div
      className="modal-backdrop workbench-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Abend-Werkbank"
    >
      <div className="modal-card workbench-card">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Abend-Werkbank · Tag {day}</h2>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "3px" }}>
              Montiere geborgene Teile direkt am 3D-Bot und schmiede das Nacht-Skript ({llmModeLabel}).
            </div>
          </div>
          <div className="toolbar-actions">
            <button
              type="button"
              className="btn warm"
              onClick={onStartNightReplay}
              data-testid="start-night-btn"
            >
              Nacht-Tour starten
            </button>
            <button type="button" className="btn" onClick={onClose}>
              Schließen
            </button>
          </div>
        </div>

        <div className="modal-grid-2">
          <div className="card-panel">
            <h3>Hardware-Sockets ({installedHardware.length} / 5 aktiv)</h3>
            {ALL_HARDWARE_IDS.map((id) => {
              const spec = HARDWARE_CATALOG[id];
              const isInstalled = installedHardware.includes(id);
              const isDiscovered = discoveredHardware.includes(id);
              return (
                <div key={id} className={`hardware-item ${isInstalled ? "installed" : ""}`}>
                  <div>
                    <div className="hardware-name">
                      {spec.name}{" "}
                      <span className="badge" style={{ marginLeft: "4px" }}>
                        {spec.socket}
                      </span>
                    </div>
                    <div className="hardware-desc">{spec.description}</div>
                  </div>
                  <button
                    type="button"
                    className={`btn ${isInstalled ? "primary" : ""}`}
                    disabled={!isDiscovered && !isInstalled}
                    onClick={() => onToggleHardware(id)}
                    data-testid={`hw-toggle-${id}`}
                  >
                    {isInstalled ? "Montiert" : isDiscovered ? "Einbauen" : "Gesperrt"}
                  </button>
                </div>
              );
            })}
            {lastTelemetry && (
              <div className="rule-card" style={{ marginTop: "4px" }}>
                <strong>Letzte Nacht (Tag {lastTelemetry.day}): {lastTelemetry.outcome}</strong>
                <span style={{ color: "var(--text-muted)" }}>
                  End-HP: {lastTelemetry.endHpPct}% · Beute: {lastTelemetry.lootCollected.scrap}{" "}
                  Schrott, {lastTelemetry.lootCollected.core_shard} Kerne,{" "}
                  {lastTelemetry.lootCollected.rare_core} Selten
                </span>
              </div>
            )}
          </div>

          <div className="card-panel">
            <h3>Fähigkeiten &amp; DSL-Skript ({script.scriptName})</h3>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <span className="badge cyan">HP: {capabilityManifest.maxHp}</span>
              <span className="badge cyan">Cargo: {capabilityManifest.cargoCapacity}</span>
              <span className="badge warm">
                Max Regeln: {capabilityManifest.maxRules} (max{" "}
                {capabilityManifest.maxConditionsPerRule} Bed.)
              </span>
              <span className="badge shield">
                Sprachstufe: {Math.max(BASE_BOT_STATS.speechTier, capabilityManifest.speechTier)}
              </span>
            </div>

            <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>
              Sensoren: {capabilityManifest.unlockedSensors.join(", ")}
            </div>
            <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>
              Aktionen: {capabilityManifest.unlockedActions.join(", ")}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "4px" }}>
              {script.rules.map((rule) => (
                <div key={rule.id} className="rule-card" data-testid={`rule-card-${rule.id}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
                    <strong>
                      [{rule.id}] Prio {rule.priority} → {rule.do.action}
                    </strong>
                    <div className="toolbar-actions">
                      <button
                        type="button"
                        className="btn btn-xs"
                        aria-label={`Priorität erhöhen für ${rule.id}`}
                        onClick={() => handleAdjustPriority(rule.id, 10)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs"
                        aria-label={`Priorität senken für ${rule.id}`}
                        onClick={() => handleAdjustPriority(rule.id, -10)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs"
                        aria-label={`Regel ${rule.id} löschen`}
                        onClick={() => handleRemoveRule(rule.id)}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  <span style={{ color: "var(--accent-cyan)" }}>
                    {rule.when.all.map((c) => `${c.sensor} ${c.op} ${c.value}`).join(" AND ")}
                  </span>
                  <span style={{ color: "var(--text-muted)" }}>{rule.reason}</span>
                </div>
              ))}
              {script.rules.length === 0 && (
                <div className="rule-card">
                  <span>Keine Regeln aktiv – Bot nutzt Fallback `wander`.</span>
                </div>
              )}
            </div>

            <label style={{ fontSize: "12px", fontWeight: 600, marginTop: "6px" }}>
              Strategie-Anweisung für lokale KI:
              <textarea
                className="prompt-input"
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                data-testid="workbench-instruction-input"
                style={{ marginTop: "5px" }}
              />
            </label>

            {compileFeedback && (
              <div
                className={`badge ${compileFeedback.ok ? "shield" : "danger"}`}
                data-testid="compile-feedback"
              >
                {compileFeedback.message}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
              <button type="button" className="btn" onClick={handleResetStarter}>
                Starter-Skript
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={compileBusy || instruction.trim().length === 0}
                onClick={() => void onCompileInstruction(instruction)}
                data-testid="compile-script-btn"
              >
                {compileBusy ? "Kompiliere..." : "Mit KI kompilieren"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
