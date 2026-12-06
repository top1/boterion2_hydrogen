import {
  Beacon,
  GADGET_CATALOG,
  GadgetId,
  HARDWARE_CATALOG,
  HardwareId,
  MAX_BEACONS,
} from "../contracts";
import type { DayHudSnapshot } from "../render";

interface DayHudProps {
  day: number;
  snapshot: DayHudSnapshot;
  beacons: readonly Beacon[];
  recoveredHardware: readonly HardwareId[];
  unlockedGadgets: readonly GadgetId[];
  onPlaceBeacon: () => void;
  onSalvageNearby: () => void;
  onTriggerDash: () => void;
  onTriggerDecoy: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetCamera: () => void;
  onStartEvening: () => void;
}

export function DayHud({
  day,
  snapshot,
  beacons,
  recoveredHardware,
  unlockedGadgets,
  onPlaceBeacon,
  onSalvageNearby,
  onTriggerDash,
  onTriggerDecoy,
  onZoomIn,
  onZoomOut,
  onResetCamera,
  onStartEvening,
}: DayHudProps) {
  const hpColor =
    snapshot.boyHp > 55 ? "#1dd1a1" : snapshot.boyHp > 28 ? "#ff9f43" : "#ff6b6b";
  const zoneLabel =
    snapshot.activeZone === 0 ? "Lagerfeuer-Camp" : `Zone ${snapshot.activeZone}`;
  const hasVisor = unlockedGadgets.includes("gadget_visor");
  const hasBoots = unlockedGadgets.includes("gadget_boots");
  const hasDecoy = unlockedGadgets.includes("gadget_decoy");

  return (
    <div className="replay-hud" data-testid="day-hud">
      <div className="day-hud-grid">
        <div className="stat-bars">
          <div className="stat-row">
            <div className="stat-label">
              <span>Junge HP (Tag {day})</span>
              <span>
                {snapshot.boyHp} / {snapshot.boyMaxHp}
              </span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{
                  width: `${Math.round((snapshot.boyHp / snapshot.boyMaxHp) * 100)}%`,
                  backgroundColor: hpColor,
                }}
              />
            </div>
          </div>
          <div className="rule-active-line">
            <span className="badge warm">{zoneLabel}</span>
            <span className="badge cyan" data-testid="beacon-count-badge">
              Beacons: {beacons.length} / {MAX_BEACONS}
            </span>
            <span className="badge shield" data-testid="hardware-count-badge">
              Geborgen: {recoveredHardware.length} / 5
            </span>
          </div>
        </div>

        <div className="rule-box">
          <div className="rule-active-line">
            {beacons.map((b) => (
              <span key={b.id} className="badge">
                {b.id} ({Math.round(b.x)}, {Math.round(b.z)})
              </span>
            ))}
            {hasVisor && (
              <span className="badge cyan" title={GADGET_CATALOG.gadget_visor.effectSummary}>
                Visor aktiv
              </span>
            )}
            {hasBoots && (
              <button
                type="button"
                className="btn"
                disabled={snapshot.bootsCooldownRemaining > 0}
                onClick={onTriggerDash}
                data-testid="gadget-boots-btn"
              >
                Dash [Space]
                {snapshot.bootsCooldownRemaining > 0
                  ? ` (${snapshot.bootsCooldownRemaining}s)`
                  : ""}
              </button>
            )}
            {hasDecoy && (
              <button
                type="button"
                className="btn"
                disabled={snapshot.decoyCooldownRemaining > 0}
                onClick={onTriggerDecoy}
                data-testid="gadget-decoy-btn"
              >
                EMP [E]
                {snapshot.decoyCooldownRemaining > 0
                  ? ` (${snapshot.decoyCooldownRemaining}s)`
                  : ""}
              </button>
            )}
          </div>
          <div className="rule-reason">
            {snapshot.lastNotice
              ? snapshot.lastNotice
              : snapshot.nearbyPickup
                ? `Hardware in Reichweite: ${HARDWARE_CATALOG[snapshot.nearbyPickup.hardwareId].name} [F]`
                : "WASD / Pfeile: Erkunden · B: Beacon setzen · F: Hardware bergen · Mausrad: Zoom"}
          </div>
        </div>

        <div className="toolbar-actions">
          <button
            type="button"
            className="btn"
            disabled={beacons.length >= MAX_BEACONS}
            onClick={onPlaceBeacon}
            data-testid="place-beacon-btn"
          >
            Beacon [B]
          </button>
          {snapshot.nearbyPickup && (
            <button
              type="button"
              className="btn primary"
              onClick={onSalvageNearby}
              data-testid="salvage-hardware-btn"
            >
              Bergen [F]
            </button>
          )}
          <button type="button" className="btn" onClick={onZoomIn} aria-label="Zoom rein">
            +
          </button>
          <button type="button" className="btn" onClick={onZoomOut} aria-label="Zoom raus">
            -
          </button>
          <button type="button" className="btn" onClick={onResetCamera}>
            Reset
          </button>
          <button
            type="button"
            className="btn warm"
            onClick={onStartEvening}
            data-testid="start-evening-btn"
          >
            Abend starten
          </button>
        </div>
      </div>
    </div>
  );
}
