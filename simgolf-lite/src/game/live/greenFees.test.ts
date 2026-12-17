import { describe, expect, it } from "vitest";
import { normalizeLoadedSaveResult } from "../../utils/save";
import { createNewGame } from "../gen/newGame";
import { activeCourseLayout, createLayout, normalizeCourseLayouts, updateLayout } from "../models/courseLayouts";
import { applyManualOperationsCommand } from "../operations/commands";
import { advanceSeasonalDay, greenFeePolicy, seasonalState } from "../seasons/seasons";
import { createReferenceCourse } from "../testing/referenceCourse";
import { createLiveState, stepLive } from "./simulation";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";

function fixture() {
  const { world } = createNewGame({ mode: "challenge", theme: "parkland", seed: 995463,
    courseName: "Stone Meadows", experienceProfile: "relaxed", economicPressure: "friendly" });
  const base = normalizeCourseLayouts(createReferenceCourse());
  const course = updateLayout(base, activeCourseLayout(base).id, { greenFee: 65 });
  return { course, world: { ...world, seasonal: { ...seasonalState(world, course), charter: "public-gem" as const } } };
}

describe("green fee ownership and public contracts", () => {
  it("quotes the charter reset per layout and keeps a manual edit across save and settlement", () => {
    const { course, world } = fixture();
    const first = activeCourseLayout(course).id;
    const expanded = createLayout(course);
    const second = activeCourseLayout(expanded).id;
    const settled = advanceSeasonalDay(updateLayout(expanded, second, { greenFee: 90 }), world, 0);
    const edited = updateLayout(settled.course, first, { greenFee: 45 });
    const quotes = edited.layouts!.map(layout => greenFeePolicy(edited, settled.world, layout));
    expect(quotes.map(p => p.next)).toEqual([61, 85]);
    expect(advanceSeasonalDay(edited, settled.world, 1).course.layouts!.map(l => l.greenFee)).toEqual([61, 85]);
    const manual = applyManualOperationsCommand(edited, settled.world, { type: "SET_COURSE_GREEN_FEE", courseId: first, greenFee: 45 });
    expect(manual.ok).toBe(true);
    const restored = normalizeLoadedSaveResult({ schemaVersion: 9, savedAt: 1, course: manual.course, world: manual.world });
    if (!restored.ok) throw new Error("Could not reload manual pricing");
    const saved = restored.payload;
    expect(greenFeePolicy(saved.course, saved.world, saved.course.layouts![0])).toMatchObject({ next: 45, automatic: false });
    expect(advanceSeasonalDay(saved.course, saved.world, 1).course.layouts![0].greenFee).toBe(45);
  });

  it("charges a saved sheet at its original quote even when the posted fee changes", () => {
    const { course, world } = fixture();
    const id = activeCourseLayout(course).id;
    const day = createLiveState(course, world, 0);
    const snapshot = snapshotLiveSimulation({ state: day, speed: "1x", pendingCash: 0, selectedGolferId: null });
    const saved = restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot)))!.state;
    const edited = updateLayout(course, id, { greenFee: 150 });
    stepLive(saved, edited, 20, world);
    expect(saved.roundsStarted).toBeGreaterThan(0);
    expect(saved.greenFeeCollected).toBe(65 * saved.roundsStarted);
    expect(saved.perCourse![id].greenFees).toBe(saved.greenFeeCollected);
    expect(saved.pace!.perCourse[id].greenFeeRevenue).toBe(saved.greenFeeCollected);
    expect(saved.receipts?.[0].amount).toBe(65);
    expect(createLiveState(edited, world, 1).perCourse![id].bookedGreenFee).toBe(150);
  });

  it("bounds saved, edited and automated prices without bypassing fixed scenarios", () => {
    const { course, world } = fixture();
    const id = activeCourseLayout(course).id;
    expect(updateLayout(course, id, { greenFee: -10 }).baseGreenFee).toBe(0);
    expect(updateLayout(course, id, { greenFee: 999 }).baseGreenFee).toBe(500);
    expect(normalizeCourseLayouts({ ...course, layouts: course.layouts!.map(l => ({ ...l, greenFee: 900 })) }).baseGreenFee).toBe(500);
    const fixed = { ...world, constraints: { fixedGreenFee: 65 } };
    expect(greenFeePolicy(course, fixed, activeCourseLayout(course))).toMatchObject({ automatic: false, next: 65 });
    expect(applyManualOperationsCommand(course, fixed, { type: "SET_COURSE_GREEN_FEE", courseId: id, greenFee: 95 }).ok).toBe(false);
  });
});
