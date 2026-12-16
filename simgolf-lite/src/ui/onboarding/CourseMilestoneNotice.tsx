import { useEffect, useRef, useState } from "react";
import { registerFirstFairwayReportCatalog } from "../../i18n/firstFairwayReportCatalog";
import { useI18n } from "../../i18n/useI18n";
import "./CourseMilestoneNotice.css";

registerFirstFairwayReportCatalog();

export function CourseMilestoneNotice({ holes, onDismiss, onWatch }: {
  holes: 3 | 6 | 9;
  onDismiss: () => void;
  onWatch?: () => void;
}) {
  const { t } = useI18n();
  const [focused, setFocused] = useState(false);
  const focusBeforeNotice = useRef<HTMLElement | null>(null);
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);
  useEffect(() => {
    if (focused) return;
    const timer = window.setTimeout(() => dismissRef.current(), 5_000);
    return () => window.clearTimeout(timer);
  }, [focused, holes]);

  return (
    <aside className="cc-course-milestone" data-testid="tutorial-milestone-toast"
      onFocus={(event) => {
        const previous = event.relatedTarget;
        if (event.currentTarget.contains(previous)) return;
        focusBeforeNotice.current = previous instanceof HTMLElement ? previous : null;
        setFocused(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <strong role="status">{holes === 9 ? t("firstFairway.frontNine") : t("tutorial.preview.milestone", { holes })}</strong>
      {onWatch && <button type="button" onClick={onWatch}>{t("firstFairway.watchGroup")}</button>}
      <button type="button" aria-label={t("firstFairway.dismissMilestone")} onClick={() => {
        const previous = focusBeforeNotice.current;
        const fallback = document.querySelector<HTMLElement>('[data-testid="workspace-design"]');
        (previous?.isConnected ? previous : fallback)?.focus({ preventScroll: true });
        onDismiss();
      }}>×</button>
    </aside>
  );
}
