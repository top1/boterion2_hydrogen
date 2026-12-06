import {
  BotMindState,
  GADGET_CATALOG,
  GadgetId,
  MorningReport,
  NightTelemetry,
  ResourceInventory,
} from "../contracts";

interface MorningReportModalProps {
  open: boolean;
  telemetry: NightTelemetry;
  report: MorningReport | null;
  reportLoading?: boolean;
  mindState: BotMindState;
  inventory: ResourceInventory;
  unlockedGadgets: GadgetId[];
  onAdoptPatch: (suggestedInstruction: string) => void;
  onCraftGadget: (gadgetId: GadgetId) => void;
  onStartNextDay?: () => void;
  onClose: () => void;
}

const GADGET_IDS: GadgetId[] = ["gadget_visor", "gadget_boots", "gadget_decoy"];

function canAfford(inventory: ResourceInventory, cost: ResourceInventory): boolean {
  return (
    inventory.scrap >= cost.scrap &&
    inventory.core_shard >= cost.core_shard &&
    inventory.rare_core >= cost.rare_core
  );
}

export function MorningReportModal({
  open,
  telemetry,
  report,
  reportLoading = false,
  mindState,
  inventory,
  unlockedGadgets,
  onAdoptPatch,
  onCraftGadget,
  onStartNextDay,
  onClose,
}: MorningReportModalProps) {
  if (!open) {
    return null;
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Morgenbericht">
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Morgenbericht · Tag {telemetry.day}</h2>
            <div style={{ display: "flex", gap: "8px", marginTop: "6px", flexWrap: "wrap" }}>
              <span className="badge shield">Ergebnis: {telemetry.outcome}</span>
              <span className="badge cyan">Ticks: {telemetry.ticksSurvived}</span>
              <span className="badge warm">
                HP {telemetry.endHpPct}% · Batterie {telemetry.endBatteryPct}%
              </span>
              <span className="badge" data-testid="speech-tier-badge">
                Sprachstufe {mindState.speechTier}
              </span>
            </div>
          </div>
          <div className="toolbar-actions">
            {onStartNextDay && (
              <button
                type="button"
                className="btn primary"
                onClick={onStartNextDay}
                data-testid="next-day-btn"
              >
                Nächsten Tag starten (Tag {telemetry.day + 1})
              </button>
            )}
            <button type="button" className="btn" onClick={onClose}>
              Schließen
            </button>
          </div>
        </div>

        <div className="report-quote" data-testid="morning-report-text">
          {reportLoading || !report
            ? "Bot wertet Nacht-Telemetrie aus..."
            : report.reportText}
        </div>

        {telemetry.keyMoments.length > 0 && (
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {telemetry.keyMoments.map((m, idx) => (
              <span key={`${m.tick}-${idx}`} className="badge">
                [T{m.tick} Z{m.zone}] {m.detail}
              </span>
            ))}
          </div>
        )}

        <div className="modal-grid-2">
          <div className="card-panel">
            <h3>KI-Patch-Vorschläge</h3>
            {report?.patchSuggestions.map((patch, idx) => (
              <div key={`${patch.title}-${idx}`} className="rule-card">
                <strong>{patch.title}</strong>
                <span style={{ color: "var(--text-muted)" }}>{patch.reason}</span>
                <span style={{ color: "var(--accent-cyan)", fontSize: "11px" }}>
                  „{patch.suggestedInstruction}“
                </span>
                <div style={{ marginTop: "4px" }}>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => onAdoptPatch(patch.suggestedInstruction)}
                    data-testid={`adopt-patch-${idx}`}
                  >
                    In Werkbank übernehmen
                  </button>
                </div>
              </div>
            ))}

            <h3 style={{ marginTop: "6px" }}>Bot-Persönlichkeit &amp; Erinnerung</h3>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <span className="badge">Vorsicht: {mindState.traits.caution}</span>
              <span className="badge shield">Vertrauen: {mindState.traits.trustInBoy}</span>
              <span className="badge cyan">Neugier: {mindState.traits.curiosity}</span>
            </div>
            {mindState.memoryLog.map((entry, idx) => (
              <div key={idx} style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                • {entry}
              </div>
            ))}
          </div>

          <div className="card-panel">
            <h3>Tech-Gadgets für den Jungen</h3>
            <div className="resource-strip">
              <span className="resource-pill">Schrott: {inventory.scrap}</span>
              <span className="resource-pill">Kerne: {inventory.core_shard}</span>
              <span className="resource-pill">Selten: {inventory.rare_core}</span>
            </div>
            {GADGET_IDS.map((id) => {
              const spec = GADGET_CATALOG[id];
              const unlocked = unlockedGadgets.includes(id);
              const affordable = canAfford(inventory, spec.cost);
              return (
                <div key={id} className={`hardware-item ${unlocked ? "installed" : ""}`}>
                  <div>
                    <div className="hardware-name">{spec.name}</div>
                    <div className="hardware-desc">{spec.effectSummary}</div>
                    <div className="hardware-desc">
                      Kosten: {spec.cost.scrap} Schrott, {spec.cost.core_shard} Kerne,{" "}
                      {spec.cost.rare_core} Selten
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn ${unlocked ? "primary" : "warm"}`}
                    disabled={unlocked || !affordable}
                    onClick={() => onCraftGadget(id)}
                    data-testid={`craft-${id}`}
                  >
                    {unlocked ? "Ausgerüstet" : "Bauen"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
