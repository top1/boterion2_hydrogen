import type { BotScript, ReplayEvent } from "../contracts";
import type { ReplayHudSnapshot, ReplaySpeed } from "../render";

interface ReplayHudProps {
  snapshot: ReplayHudSnapshot;
  script: BotScript;
  onTogglePlayPause: () => void;
  onSetSpeed: (speed: ReplaySpeed) => void;
  onSkip: () => void;
  onRestart: () => void;
  onSeekFrame: (frameIndex: number) => void;
  onOpenMorningReport?: () => void;
}

const EVENT_LABELS: Record<ReplayEvent["type"], { label: string; tone: string }> = {
  loot: { label: "Beute", tone: "cyan" },
  shield: { label: "Schild", tone: "shield" },
  stun: { label: "Stun", tone: "warm" },
  hit: { label: "Treffer", tone: "danger" },
  hazard: { label: "Störfeld", tone: "danger" },
  retreat: { label: "Rückzug", tone: "warm" },
  wrecked: { label: "Wrack", tone: "danger" },
};

export function ReplayHud({
  snapshot,
  script,
  onTogglePlayPause,
  onSetSpeed,
  onSkip,
  onRestart,
  onSeekFrame,
  onOpenMorningReport,
}: ReplayHudProps) {
  const activeRule = script.rules.find((r) => r.id === snapshot.activeRuleId);
  const hpColor =
    snapshot.botHpPct > 55 ? "#1dd1a1" : snapshot.botHpPct > 28 ? "#ff9f43" : "#ff6b6b";

  return (
    <div className="replay-hud" data-testid="replay-hud">
      <div className="replay-grid">
        <div className="stat-bars">
          <div className="stat-row">
            <div className="stat-label">
              <span>Bot HP</span>
              <span>{snapshot.botHpPct}%</span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${snapshot.botHpPct}%`, backgroundColor: hpColor }}
              />
            </div>
          </div>

          <div className="stat-row">
            <div className="stat-label">
              <span>Batterie</span>
              <span>{snapshot.botBatteryPct}%</span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${snapshot.botBatteryPct}%`, backgroundColor: "#00d2d3" }}
              />
            </div>
          </div>
        </div>

        <div className="rule-box">
          <div className="rule-active-line">
            <span className="badge cyan">
              Tick {snapshot.currentTick} / {snapshot.maxTick}
            </span>
            <span className="badge warm" data-testid="active-rule-badge">
              Regel: {snapshot.activeRuleId ?? "fallback"}
            </span>
            <span className="badge shield" data-testid="active-action-badge">
              Aktion: {snapshot.activeAction}
            </span>
          </div>
          <div className="rule-reason">
            {activeRule ? activeRule.reason : "Fallback-Erkundung ohne aktive Regel"}
          </div>
          <div className="scrubber-row">
            <input
              className="scrubber-input"
              type="range"
              aria-label="Replay-Zeitachse"
              min={0}
              max={Math.max(0, snapshot.totalFrames - 1)}
              value={snapshot.frameIndex}
              onChange={(e) => onSeekFrame(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="toolbar-actions">
          <button type="button" className="btn primary" onClick={onTogglePlayPause}>
            {snapshot.isPlaying ? "Pause" : snapshot.isFinished ? "Neu abspielen" : "Play"}
          </button>
          {([1, 2, 4] as const).map((spd) => (
            <button
              key={spd}
              type="button"
              className={`btn ${snapshot.speed === spd ? "active" : ""}`}
              onClick={() => onSetSpeed(spd)}
            >
              {spd}x
            </button>
          ))}
          <button type="button" className="btn" onClick={onRestart}>
            Reset
          </button>
          <button type="button" className="btn warm" onClick={onSkip} data-testid="replay-skip-btn">
            Skip
          </button>
          {onOpenMorningReport && (
            <button
              type="button"
              className="btn primary"
              onClick={onOpenMorningReport}
              data-testid="open-morning-report-btn"
            >
              Morgenbericht
            </button>
          )}
        </div>
      </div>

      {snapshot.recentEvents.length > 0 && (
        <div className="event-feed">
          <span style={{ fontSize: "11px", color: "var(--text-muted)" }}>Ereignisse:</span>
          {snapshot.recentEvents.map((entry, idx) => {
            const meta = EVENT_LABELS[entry.event.type];
            return (
              <span key={`${entry.tick}-${entry.event.type}-${idx}`} className={`badge ${meta.tone}`}>
                T{entry.tick}: {meta.label}
                {entry.event.value !== undefined ? ` (${entry.event.value})` : ""}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
