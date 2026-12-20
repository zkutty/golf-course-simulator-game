import { useMemo, useRef, useState } from "react";
import { activeCourseLayout } from "../game/models/courseLayouts";
import type { Course, World } from "../game/models/types";
import { previewNextSheet } from "../game/live/teeSheetPreview";
import type { CourseOperationsPatch, LiveStatus } from "../hooks/useLiveSimulation";
import { registerPacePreviewCatalog } from "../i18n/pacePreviewCatalog";
import { formatCurrency } from "../i18n/format";
import { useI18n } from "../i18n/useI18n";
import { formatStaffShiftMinute } from "./liveOverviewPresentation";

registerPacePreviewCatalog();

export function TeeSheetPreview({ course, world, dayIndex, bookings, publicThreeHoleOperation, full, onApply, onReturnPace }: {
  course: Course; world: World; dayIndex: number; publicThreeHoleOperation: boolean; full: boolean;
  bookings?: Pick<LiveStatus["pace"], "courseId" | "bookedTeeTimes">;
  onApply?: (patch: CourseOperationsPatch) => void; onReturnPace?: () => void;
}) {
  const { t, locale } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const heading = useRef<HTMLElement>(null);
  // Preview buttons disappear when selected. Keep Escape and Tab in the sheet.
  const showPreview = (value: string | null) => {
    setDraft(value);
    heading.current?.focus();
  };
  const current = useMemo(() => previewNextSheet(course, world, dayIndex, publicThreeHoleOperation),
    [course, world, dayIndex, publicThreeHoleOperation]);
  const valid = draft === "adaptive" || (Number.isInteger(Number(draft)) && Number(draft) >= 7 && Number(draft) <= 15);
  const proposal = draft === "adaptive" ? draft : valid ? Number(draft) : undefined;
  const sheet = useMemo(() => proposal == null ? current
    : previewNextSheet(course, world, dayIndex, publicThreeHoleOperation, proposal),
  [course, world, dayIndex, publicThreeHoleOperation, current, proposal]);
  const uncertainFinish = sheet.eligible && sheet.backlog && !sheet.adaptive;
  const returnControl = draft === "adaptive" && !current.automated;
  const apply = () => {
    if (proposal == null) return;
    if (returnControl) onReturnPace?.();
    onApply?.(proposal === "adaptive" ? { starterSpacing: "adaptive" }
      : { starterSpacing: "manual", teeIntervalMinutes: proposal });
    showPreview(null);
  };
  const courseId = activeCourseLayout(course).id;
  const booked = bookings?.courseId === courseId ? bookings.bookedTeeTimes : undefined;
  const opening = { week: sheet.opening.week, day: sheet.opening.day + 1 };
  const settled = world.paceOperations?.courses[courseId]?.samples.at(-1);
  const played = settled ? settled.roundsCompleted + settled.roundsIncomplete : 0;
  return <>
    {settled && played > 0 && <section className="cc-tee-sheet" data-testid="last-pace-result">
      <strong>{t("sheet.settled", {
        week: settled.week, day: settled.day + 1, finished: settled.roundsCompleted, played,
      })}</strong>
      <span>{t("sheet.outcome", {
        wait: settled.averageWaitMinutes.toFixed(1),
        cost: formatCurrency(settled.compensationCost, locale, { maximumFractionDigits: 2 }),
      })}</span>
    </section>}
    {booked && booked.length > 0 && <section className="cc-tee-sheet" data-testid="booked-tee-times">
      <strong>{t("sheet.booked", { week: world.week, day: dayIndex + 1 })}</strong>
      <span>{booked.slice(0, 3).map(formatStaffShiftMinute).join(" · ")}
        {booked.length > 3 && <> · {t("sheet.lastBooking", { last: formatStaffShiftMinute(booked[booked.length - 1]) })}</>}
      </span>
    </section>}
    <section className="cc-tee-sheet" data-testid="tee-sheet-preview"
      onKeyDown={event => { if (event.key === "Escape" && draft != null) {
        event.preventDefault(); event.stopPropagation(); showPreview(null);
      } }}>
      <strong tabIndex={-1} ref={heading}>{t("sheet.title", opening)}</strong>
      <span>{t(current.automated ? "sheet.automatic" : "sheet.manual")} · {t(current.adaptive ? "sheet.floor" : "sheet.fixed", { minutes: current.interval })}</span>
      {(full || draft != null) && draft !== "adaptive" && <label>{t("live.pace.teeInterval")}
        <input data-tooltip-skip aria-label={t("live.pace.teeIntervalAria")} type="number" min={7} max={15}
          value={draft ?? current.interval} onChange={event => setDraft(event.target.value)} />
      </label>}
      <div aria-live="polite">
        {draft != null && !valid ? <span>{t("sheet.invalid")}</span>
          : sheet.tournament ? <span>{t("sheet.tournament")}</span>
          : sheet.last == null || sheet.finish == null ? <span>{t("sheet.empty")}</span>
          : <>
            {proposal != null && <b>{t(sheet.adaptive ? "sheet.proposedAdaptive" : "sheet.proposedFixed", { minutes: sheet.interval })}</b>}
            <span>{t("sheet.counts", { golfers: sheet.golfers, starts: sheet.starts.length })}</span>
            {sheet.soloStarts != null && <span>{t("sheet.solo", { count: sheet.soloStarts })} · {t(sheet.sharedStarts
              ? "sheet.sharing" : "sheet.fixedParties")}</span>}
            <b>{sheet.starts.slice(0, 3).map(formatStaffShiftMinute).join(" · ")}</b>
            <span>{uncertainFinish || sheet.queuedHistory
              ? t("sheet.uncertainFinish", { last: formatStaffShiftMinute(sheet.last) })
              : t("sheet.end", { last: formatStaffShiftMinute(sheet.last), finish: formatStaffShiftMinute(sheet.finish) })}</span>
            {sheet.clearance != null && sheet.starts.length > 1 && <span>{t(sheet.adaptive ? "sheet.clearance" : sheet.clearance >= sheet.interval ? "sheet.difference" : "sheet.buffer",
              { minutes: sheet.clearance, gap: Math.abs(sheet.clearance - sheet.interval) })}</span>}
            {sheet.backlog && <strong className="cc-tee-warning">{uncertainFinish
              ? t(`sheet.withdrawal.${sheet.compensationPolicy}`, {
                amount: formatCurrency(sheet.departureCost, locale, { maximumFractionDigits: 2 }),
              })
              : t("sheet.backlog")}</strong>}
            {sheet.queuedHistory && <span>{t("sheet.queuedHistory")}</span>}
            {sheet.late && <strong className="cc-tee-warning">{t(sheet.strict ? "sheet.sunset" : "sheet.overtime")}</strong>}
          </>}
      </div>
      <small>{t("sheet.estimate")}</small>
      {!full && draft == null && <button type="button" data-testid="preview-manual-spacing"
        onClick={() => showPreview(String(current.interval))}>{t("sheet.preview")}</button>}
      {current.eligible && !current.adaptive && draft !== "adaptive" && <button type="button" data-testid="adaptive-tee-spacing"
        onClick={() => showPreview("adaptive")}>{t("sheet.restore")}</button>}
      {returnControl && <span>{t("sheet.returnControl")}</span>}
      {draft != null && <footer>
        <button type="button" onClick={() => showPreview(null)}>{t("pacePreview.cancel")}</button>
        <button type="button" data-testid="apply-tee-spacing" disabled={!valid || (returnControl && !onReturnPace)} onClick={apply}>
          {sheet.starts.length ? t("sheet.apply", opening) : t("sheet.save")}
        </button>
      </footer>}
    </section>
  </>;
}
