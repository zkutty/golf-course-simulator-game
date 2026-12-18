import type { ReactNode } from "react";
import portraits from "../../assets/advisor/caddie-portraits.png";
import type { AdvisorExpression } from "../../game/advisor/advisor";
import { translateCurrent } from "../../i18n/core";

const positions: Record<AdvisorExpression, string> = {
  neutral: "0% 50%",
  pleased: "33.333% 50%",
  worried: "66.666% 50%",
  excited: "100% 50%",
};

export function AdvisorPortrait({ expression, size = 112 }: { expression: AdvisorExpression; size?: number }) {
  return (
    <div
      role="img"
      aria-label={translateCurrent("advisor.portraitLabel", { expression })}
      style={{
        width: size,
        height: size,
        flex: `0 0 ${size}px`,
        backgroundImage: `url(${portraits})`,
        backgroundSize: "400% auto",
        backgroundPosition: positions[expression],
        backgroundRepeat: "no-repeat",
        filter: "drop-shadow(0 3px 3px rgba(32, 42, 31, 0.24))",
      }}
    />
  );
}

export function AdvisorPresenter(props: {
  eyebrow?: string;
  title: string;
  body: string;
  expression: AdvisorExpression;
  details?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
}) {
  return (
    <section
      aria-live="polite"
      className={props.compact ? "cc-advisor cc-advisor--compact" : "cc-advisor"}
    >
      <AdvisorPortrait expression={props.expression} size={props.compact ? 96 : 124} />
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
