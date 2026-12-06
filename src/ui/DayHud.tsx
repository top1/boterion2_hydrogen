import { useState } from "react";
import {
  Beacon,
  BeaconId,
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
  onRemoveBeacon: (beaconId: BeaconId) => void;
  onRemoveNearestBeacon: () => void;
  onAttack: () => void;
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
  onRemoveBeacon,
  onRemoveNearestBeacon,
  onAttack,
  onSalvageNearby,
  onTriggerDash,
  onTriggerDecoy,
  onZoomIn,
  onZoomOut,
  onResetCamera,
  onStartEvening,
}: DayHudProps) {
  const [guideOpen, setGuideOpen] = useState(true);

  const hpColor =
    snapshot.boyHp > 55 ? "#1dd1a1" : snapshot.boyHp > 28 ? "#ff9f43" : "#ff6b6b";
  const zoneLabel =
    snapshot.activeZone === 0 ? "Lagerfeuer-Camp" : `Zone ${snapshot.activeZone}`;
  const hasVisor = unlockedGadgets.includes("gadget_visor");
  const hasBoots = unlockedGadgets.includes("gadget_boots");
  const hasDecoy = unlockedGadgets.includes("gadget_decoy");

  const contextPrompt = snapshot.nearbyPickup
    ? `[F] ${HARDWARE_CATALOG[snapshot.nearbyPickup.hardwareId].name} bergen!`
    : snapshot.nearestBeacon
      ? `[X] Beacon ${snapshot.nearestBeacon.id} entfernen`
      : snapshot.nearbyEnemyCount > 0
        ? `[J] oder Klick: Impuls-Schlag zum Betäuben!`
        : null;

  return (
    <>
      <div className="objective-dock" data-testid="objective-guide">
        <div className="objective-header">
          <strong>Aufgaben · Tag {day}</strong>
          <button
            type="button"
            className="btn btn-xs"
            onClick={() => setGuideOpen((v) => !v)}
            aria-label="Hilfe umschalten"
          >
            {guideOpen ? "−" : "?"}
          </button>
        </div>
        {guideOpen && (
          <div className="objective-body">
            <div className={`obj-step ${recoveredHardware.length >= 1 ? "done" : ""}`}>
              <span>
                1. Hardware bergen ({recoveredHardware.length}/5)
                {snapshot.nearestUndiscovered
                  ? ` → ${HARDWARE_CATALOG[snapshot.nearestUndiscovered.hardwareId].name} (${snapshot.nearestUndiscovered.dist} m ${snapshot.nearestUndiscovered.dirLabel})`
                  : " ✓ Alle gefunden"}
              </span>
            </div>
            <div className={`obj-step ${beacons.length >= 1 ? "done" : ""}`}>
              <span>
                2. Beacons als Nachtziel ({beacons.length}/{MAX_BEACONS}) · [B] setzen / [X] oder ✕ weg
              </span>
            </div>
            <div className="obj-step">
              <span>3. Abwehr: [J] / Linksklick = Impuls-Schlag (betäubt Gegner)</span>
            </div>
            <div className="obj-step">
              <span>4. Danach „Abend starten“ → Teile einbauen &amp; Nachtschicht!</span>
            </div>
          </div>
        )}
      </div>

      {contextPrompt && (
        <div className="context-prompt-wrap">
          <span className="badge warm context-prompt">{contextPrompt}</span>
        </div>
      )}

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
                <span key={b.id} className="badge beacon-chip">
                  {b.id} ({Math.round(b.x)}, {Math.round(b.z)})
                  <button
                    type="button"
                    className="chip-remove-btn"
                    onClick={() => onRemoveBeacon(b.id)}
                    aria-label={`Beacon ${b.id} entfernen`}
                    title={`Beacon ${b.id} entfernen`}
                    data-testid={`remove-beacon-${b.id}`}
                  >
                    ✕
                  </button>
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
                : "W/S: Vor/Zurück · A/D: Drehen · J/Klick: Impuls-Schlag · B: Beacon · X: Weg · F: Bergen"}
            </div>
          </div>

          <div className="toolbar-actions">
            <button
              type="button"
              className="btn"
              disabled={snapshot.attackCooldownRemaining > 0}
              onClick={onAttack}
              data-testid="boy-attack-btn"
            >
              Schlag [J]
            </button>
            <button
              type="button"
              className="btn"
              disabled={beacons.length >= MAX_BEACONS}
              onClick={onPlaceBeacon}
              data-testid="place-beacon-btn"
            >
              Beacon [B]
            </button>
            {snapshot.nearestBeacon && (
              <button
                type="button"
                className="btn"
                onClick={onRemoveNearestBeacon}
                data-testid="remove-nearest-beacon-btn"
              >
                Weg [X]
              </button>
            )}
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
    </>
  );
}
