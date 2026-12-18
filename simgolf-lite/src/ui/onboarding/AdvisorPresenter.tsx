import { lazy, Suspense, type ReactNode } from "react";
import type { AdvisorExpression } from "../../game/advisor/advisor";

const AdvisorPortrait = lazy(() => import("./AdvisorPortrait").then(({ AdvisorPortrait }) => ({ default: AdvisorPortrait })));

export function AdvisorPresenter(props: {
  eyebrow?: string;
  title: string;
  body: string;
  expression: AdvisorExpression;
  details?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
}) {
  const size = props.compact ? 96 : 124;
  return (
    <section
      aria-live="polite"
      className={props.compact ? "cc-advisor cc-advisor--compact" : "cc-advisor"}
    >
      <Suspense fallback={<div aria-hidden="true" style={{ width: size, height: size, flex: `0 0 ${size}px` }} />}>
        <AdvisorPortrait expression={props.expression} size={size} />
      </Suspense>
      <div className="cc-advisor-message">
        {props.eyebrow && (
          <div className="cc-advisor-kicker">
            {props.eyebrow}
          </div>
        )}
        <div className="cc-advisor-title">{props.title}</div>
        <div className="cc-advisor-copy">{props.body}</div>
        {props.details && <div style={{ marginTop: 10 }}>{props.details}</div>}
        {props.actions && <div className="cc-advisor-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end", marginTop: 12 }}>{props.actions}</div>}
      </div>
    </section>
  );
}
