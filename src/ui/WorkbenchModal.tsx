import { useEffect, useState } from "react";
import {
  BASE_BOT_STATS,
  BotScript,
  CapabilityManifest,
  HARDWARE_CATALOG,
  HardwareId,
} from "../contracts";

interface WorkbenchModalProps {
  open: boolean;
  installedHardware: HardwareId[];
  discoveredHardware: HardwareId[];
  capabilityManifest: CapabilityManifest;
  script: BotScript;
  initialInstruction?: string;
  onToggleHardware: (hardwareId: HardwareId) => void;
  onApplyInstruction: (instruction: string) => void;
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
  installedHardware,
  discoveredHardware,
  capabilityManifest,
  script,
  initialInstruction = "",
  onToggleHardware,
  onApplyInstruction,
  onClose,
  onStartNightReplay,
}: WorkbenchModalProps) {
  const [instruction, setInstruction] = useState(
    initialInstruction || "Sammle Energiekerne bei Beacon B1, aktiviere Schild bei Gefahr."
  );

  useEffect(() => {
    if (initialInstruction.trim().length > 0) {
      setInstruction(initialInstruction);
    }
  }, [initialInstruction]);

  if (!open) {
    return null;
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Abend-Werkbank">
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Werkbank &amp; Bot-Konfiguration</h2>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "3px" }}>
              Montierte Module ändern sofort das 3D-Chassis und schalten Sensoren/Aktionen frei.
            </div>
          </div>
          <div className="toolbar-actions">
            <button type="button" className="btn warm" onClick={onStartNightReplay}>
              Nacht-Replay starten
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
                    disabled={!isDiscovered}
                    onClick={() => onToggleHardware(id)}
                  >
                    {isInstalled ? "Montiert" : isDiscovered ? "Einbauen" : "Gesperrt"}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="card-panel">
            <h3>Fähigkeiten &amp; DSL-Skript ({script.scriptName})</h3>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <span className="badge cyan">HP: {capabilityManifest.maxHp}</span>
              <span className="badge cyan">Cargo: {capabilityManifest.cargoCapacity}</span>
              <span className="badge warm">
                Max Regeln: {capabilityManifest.maxRules} (max {capabilityManifest.maxConditionsPerRule} Bed.)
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
                <div key={rule.id} className="rule-card">
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
                    <strong>
                      [{rule.id}] Prio {rule.priority} → {rule.do.action}
                    </strong>
                    <span style={{ color: "var(--accent-cyan)" }}>
                      {rule.when.all.map((c) => `${c.sensor} ${c.op} ${c.value}`).join(" AND ")}
                    </span>
                  </div>
                  <span style={{ color: "var(--text-muted)" }}>{rule.reason}</span>
                </div>
              ))}
            </div>

            <label style={{ fontSize: "12px", fontWeight: 600, marginTop: "6px" }}>
              Strategie-Anweisung für lokale KI:
              <textarea
                className="prompt-input"
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                style={{ marginTop: "5px" }}
              />
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn primary"
                onClick={() => onApplyInstruction(instruction)}
              >
                Regel-Vorschau übernehmen
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
