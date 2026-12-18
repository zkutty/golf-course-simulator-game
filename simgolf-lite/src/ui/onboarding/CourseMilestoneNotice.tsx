import type { Course } from "../../game/models/types";
import type { CourseMilestone } from "../../game/onboarding/courseNotice";
import { activeCourseLayout, courseForLayout } from "../../game/models/courseLayouts";
import { acceptsPublicStarts } from "../../game/sim/isCoursePlayable";
import { scoreCourseHoles } from "../../game/sim/holes";
import { useEffect, useRef, useState } from "react";
import { registerFirstFairwayReportCatalog } from "../../i18n/firstFairwayReportCatalog";
import { useI18n } from "../../i18n/useI18n";
import "./CourseMilestoneNotice.css";

registerFirstFairwayReportCatalog();

export function CourseMilestoneNotice({ holes, onDismiss, onWatch, course, preview, holeIndex, onInspect }: {
  holes: CourseMilestone;
  course: Course;
  preview: boolean;
  holeIndex?: number;
  onInspect: (index: number) => void;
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

  const layout = activeCourseLayout(course);
  const view = courseForLayout(course, layout.id);
  const valid = scoreCourseHoles(view, "overview").holes.filter(h => h.isComplete && h.isValid);
  const open = acceptsPublicStarts(view, layout, preview);
  const index = holeIndex ?? -1;
  const hole = course.holes[index];
  const order = view.holes.findIndex(h => h.id === hole?.id);
  const from = view.holes[order - 1]?.green;
  const to = hole?.tee;
  const link = from && to ? Math.round(Math.hypot(from.x - to.x, from.y - to.y) * (course.yardsPerTile ?? 10)) : null;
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
      <div role="status"><strong>{holes === 9 ? t("firstFairway.frontNine") : holes >= 6 && hole?.green ? t("opening.built", { hole: index + 1 }) : t("tutorial.preview.milestone", { holes })}</strong>
        {holes >= 6 && <>
          <div>{t(open ? "opening.public" : "opening.closed", { route: layout.name, count: valid.length })}</div>
          {link !== null && <div>{t("opening.transfer", { distance: link, hole: index + 1 })}</div>}
          {valid.length < 9 && <div>{t("opening.more", { count: 9 - valid.length })}</div>}
        </>}
      </div>
      {!onWatch && holes >= 6 && hole?.tee && hole.green && <button type="button" onClick={() => onInspect(index)}>
        {t("edit.inspect", { hole: index + 1 })}
      </button>}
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
