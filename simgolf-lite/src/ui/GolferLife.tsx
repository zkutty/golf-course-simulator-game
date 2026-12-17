import type { GolferNeeds, serviceHint } from "../game/live/golferNeeds";
import { useI18n } from "../i18n/useI18n";
import "./GolferLife.css";

export function GolferNeedsDisplay({ needs, activity, hint }: { needs?: GolferNeeds; activity?: string; hint?: ReturnType<typeof serviceHint> }) {
  const { t } = useI18n();
  if (!needs && !activity) return null;
  return <div className="cc-golfer-life">
    {needs && <div className="cc-golfer-needs" data-testid="golfer-needs">
      {(["hunger", "thirst"] as const).map(kind => {
        const label = t(`golfer.needs.${kind}`);
        const value = Math.round(needs[kind]);
        return <div key={kind} data-need={kind}>
          <div className="cc-golfer-need-label">
            <svg viewBox="0 0 16 16" aria-hidden="true" width="16" height="16" fill="currentColor">
              {kind === "hunger" ? <path d="M8 5C4 2 0 6 2 11Q4 16 8 14Q12 16 14 11C16 6 12 2 8 5ZM8 4Q8 0 13 1Q12 4 8 4Z" />
                : <path fillRule="evenodd" d="M8 1Q2.5 7.5 2.5 10A5.5 5.5 0 0 0 13.5 10Q13.5 7.5 8 1ZM5 10Q5 13 8 13V12Q6 12 6 10Z" />}
            </svg>
            <span>{label}</span><b>{value}%</b>
          </div>
          <div className="cc-golfer-need-track" role="meter" aria-label={label}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
            <div style={{ width: value + "%" }} />
          </div>
        </div>;
      })}
    </div>}
    {activity && <div className="cc-golfer-activity" role="status" aria-label={t("golfer.needs.activity")}
      data-testid="golfer-activity">{activity}</div>}
    {hint && <div className="cc-golfer-hint">{t(`golfer.hint.${hint}`)}</div>}
  </div>;
}

export function GolferMemories({ lines }: { lines?: readonly string[] }) {
  const { t } = useI18n();
  if (!lines?.length) return null;
  return <details className="cc-golfer-memories" data-testid="golfer-memories">
    <summary>{t("golfer.needs.memories")}</summary>
    <ol>{lines.map((line, index) => <li key={index}>{line}</li>)}</ol>
  </details>;
}
