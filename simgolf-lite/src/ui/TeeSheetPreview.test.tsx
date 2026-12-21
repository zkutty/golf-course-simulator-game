import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createSystemControlState } from "../game/experience/systemControl";
import { emptyPaceDayMetrics } from "../game/live/pace";
import { recordPaceDay } from "../game/live/paceHistory";
import { previewNextSheet } from "../game/live/teeSheetPreview";
import { greenFeePolicy } from "../game/seasons/seasons";
import { activeCourseLayout, updateLayout } from "../game/models/courseLayouts";
import { DEFAULT_WORLD } from "../game/models/defaults";
import { releaseBalanceProperty } from "../game/testing/releaseBalanceFixtures";
import { I18nContext } from "../i18n/context";
import { translate } from "../i18n/core";
import { TeeSheetPreview } from "./TeeSheetPreview";

describe("the public tee sheet in Pace", () => {
  it("dates today's existing bookings separately from the following week and ignores stale course data", () => {
    const course = releaseBalanceProperty("parkland", 9);
    const id = activeCourseLayout(course).id;
    const world = { ...DEFAULT_WORLD, week: 3, runSeed: 995463, experienceProfile: "relaxed" as const,
      economicPressure: "friendly" as const, systemControl: createSystemControlState("relaxed") };
    const render = (courseId: string, bookedTeeTimes: number[]) => renderToStaticMarkup(
      <I18nContext.Provider value={{ locale: "en", setLocale() {}, t: (key, params) => translate("en", key, params) }}>
        <TeeSheetPreview course={course} world={world} dayIndex={6} bookings={{ courseId, bookedTeeTimes }}
          publicThreeHoleOperation={false} full />
      </I18nContext.Provider>,
    );
    const view = render(id, [20, 30, 40, 180]);
    expect(view).toContain("Today · Week 3, day 7 · Bookings locked");
    expect(view).toContain("6:20 AM · 6:30 AM · 6:40 AM · Last 9:00 AM");
    expect(view).toContain("Next opening · Week 4, day 1");
    // The default focus tooltip sits over the next date on narrow panels.
    expect(view).toMatch(/<input[^>]*data-tooltip-skip[^>]*aria-label="Tee interval minutes"/);
    expect(render("other", [20])).not.toContain("Bookings locked");
    expect(render(id, [])).not.toContain("Bookings locked");
    expect(render(id, [20])).not.toContain("Last 6:20 AM");
  });

  it("separates the last settled course result from any next-opening estimate", () => {
    const course = releaseBalanceProperty("parkland", 9);
    const id = activeCourseLayout(course).id;
    const world = { ...DEFAULT_WORLD, experienceProfile: "relaxed" as const, systemControl: createSystemControlState("relaxed") };
    const pace = emptyPaceDayMetrics([id, "other"]);
    const render = () => renderToStaticMarkup(
      <I18nContext.Provider value={{ locale: "en", setLocale() {}, t: (key, params) => translate("en", key, params) }}>
        <TeeSheetPreview course={course} world={recordPaceDay(world, course, 1, pace)} dayIndex={2}
          publicThreeHoleOperation={false} full={false} />
      </I18nContext.Provider>,
    );
    pace.perCourse.other.roundsCompleted = 51;
    expect(render()).not.toContain("Last close");
    Object.assign(pace.perCourse[id], { roundsCompleted: 31, roundsIncomplete: 5,
      compensationCost: 122, totalWaitMinutes: 4904 });
    const metrics = pace.perCourse[id];
    metrics.roundDurations = [464];
    for (const holeId of activeCourseLayout(course).publishedHoleIds) {
      metrics.holes[holeId] = { holeId, visits: 10, occupancyMinutes: 330,
        queueMinutes: 0, recoveryDelayMinutes: 0 };
    }
    const result = render();
    expect(result).toContain("day 2 · 31/36 finished");
    expect(result).toContain("136.2 min average wait · $122.00 compensation");
    expect(result).not.toContain("51/51");
    expect(result.indexOf("Last close")).toBeLessThan(result.indexOf("Next opening"));
    expect(result).toContain("Long queues at the last close");
    expect(result).toContain("Finish uncertain");
    expect(result).not.toContain("Estimated finish");
    expect(result).not.toContain("overtime");
    metrics.roundDurations = [226];
    metrics.totalWaitMinutes = 260;
    expect(render()).toContain("Estimated finish");
    expect(render()).not.toContain("Long queues at the last close");
  });

  it.each([9, 18] as const)("withholds an unreliable finish on a crowded fixed %i and restores the adaptive estimate", holes => {
    const course = releaseBalanceProperty("parkland", holes);
    const layout = activeCourseLayout(course);
    const world = { ...DEFAULT_WORLD, runSeed: 995463, experienceProfile: "relaxed" as const,
      economicPressure: "friendly" as const, systemControl: createSystemControlState("relaxed") };
    const manual = updateLayout(course, layout.id, { operations: {
      ...layout.operations!, starterSpacing: "manual", teeIntervalMinutes: 10, compensationPolicy: "credit",
    } });
    const render = (target: typeof course) => renderToStaticMarkup(
      <I18nContext.Provider value={{ locale: "en", setLocale() {}, t: (key, params) => translate("en", key, params) }}>
        <TeeSheetPreview course={target} world={world} dayIndex={0} publicThreeHoleOperation={false} full={false} />
      </I18nContext.Provider>,
    );
    const before = previewNextSheet(manual, world, 0, false);
    expect(before.backlog).toBe(true);
    const quote = greenFeePolicy(manual, world, activeCourseLayout(manual)).next;
    expect(before.departureCost).toBeCloseTo(quote * .4);
    const warning = render(manual);
    expect(warning).toContain("Finish uncertain");
    expect(warning).toContain("credit for each one who leaves");
    expect(warning).not.toContain("refund");
    expect(warning).toContain(`$${before.departureCost.toFixed(2)}`);
    for (const policy of ["refund", "goodwill"] as const) {
      const changed = updateLayout(manual, layout.id, { operations: {
        ...activeCourseLayout(manual).operations!, compensationPolicy: policy,
      } });
      expect(render(changed)).toContain(policy === "refund" ? "refund for each" : "goodwill voucher for each");
    }
    expect(warning).not.toContain("Estimated finish");
    expect(previewNextSheet(manual, world, 0, false)).toEqual(before);
    const adaptive = render(course);
    expect(adaptive).toContain("Estimated finish");
    expect(adaptive).not.toContain("Finish uncertain");
    expect(adaptive).not.toContain("who leaves");
  });
});
