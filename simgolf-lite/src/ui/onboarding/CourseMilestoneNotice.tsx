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

export function CourseMilestoneNotice({ holes, onDismiss, onWatch, course, preview, holeIndex, onInspect, existingRoute = false }: {
  holes: CourseMilestone;
  existingRoute?: boolean;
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
  const status = t(open ? "opening.public" : "opening.closed", { route: layout.name, count: valid.length });
  const building = holes >= 6 && holes < 9 && !open && valid.length < 9;
  return (
    <aside className="cc-course-milestone" data-testid="tutorial-milestone-toast" data-nine={holes === 9 || undefined}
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
      <svg className="cc-course-milestone__accent" aria-hidden="true" viewBox="0 0 52 52" fill="none">
        <circle cx="26" cy="26" r="25" fill="#e5edce" />
        <path d="M8 35c3-7 13-12 24-9 8 2 13 8 10 12-4 6-31 6-34-3Z" fill="#91ae72" />
        <ellipse cx="28" cy="35" rx="5" ry="2" fill="#34533b" />
        <path d="M28 34V10" stroke="#34533b" strokeWidth="2" strokeLinecap="round" />
        <path d="m29 10 13 5-13 5" fill="#d89a4e" />
        <circle cx="17" cy="36" r="2" fill="#fffdf5" />
      </svg>
      <div className="cc-course-milestone__copy" role="status" aria-atomic="true">
        <strong>{holes === 9 ? t(existingRoute && open ? "opening.existingNine" : "firstFairway.frontNine") : holes >= 6 && hole?.green ? t("opening.built", { hole: index + 1 }) : t("tutorial.preview.milestone", { holes })}</strong>
        {building ? <>
          <div className="cc-course-milestone__status" title={status}>{t("opening.progress", { count: valid.length })}</div>
          {link !== null && <div className="cc-course-milestone__detail"
            title={t("opening.transfer", { distance: link, hole: index + 1 })}>{t("opening.link", { distance: link })}</div>}
        </> : holes >= 6 && <div className="cc-course-milestone__status">{status}</div>}
      </div>
      {!onWatch && holes >= 6 && holes < 9 && hole?.tee && hole.green && <button type="button" onClick={() => onInspect(index)}
        aria-label={t("edit.inspect", { hole: index + 1 })}>
        {t("workspace.action.inspect")}
      </button>}
      {onWatch && <button type="button" onClick={onWatch}>{t("firstFairway.watchGroup")}</button>}
      <button className="cc-course-milestone__dismiss" type="button" aria-label={t("firstFairway.dismissMilestone")} onClick={() => {
        const previous = focusBeforeNotice.current;
        const fallback = document.querySelector<HTMLElement>('[data-testid="workspace-design"]');
        (previous?.isConnected ? previous : fallback)?.focus({ preventScroll: true });
        onDismiss();
      }}>×</button>
    </aside>
  );
}
