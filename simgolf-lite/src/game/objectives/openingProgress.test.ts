import { describe, expect, it } from "vitest";
import { createNewGame } from "../gen/newGame";
import { createObjectiveState } from "../models/objectives";
import { courseForLayout, normalizeCourseLayouts } from "../models/courseLayouts";
import { DEFAULT_WORLD } from "../models/defaults";
import type { Course, Terrain } from "../models/types";
import { computeCourseRatingAndSlope, computeRatingsByTee, isPublishableRating, qualifyingCourseRating } from "../sim/courseRating";
import { courseCanReceiveLiveArrivals } from "../live/simulation";
import { CURRENT_SAVE_SCHEMA_VERSION, normalizeLoadedSave } from "../../utils/save";
import { evaluateObjectives } from "./evaluate";
import { CHALLENGE_GOALS } from "./goals";
import { challengeCopy, currentObjectiveFigures, projectCondition } from "./liveProgress";

function courseWith(built: number, slots = 9): Course {
  const width = 46;
  const height = 7 * slots;
  const tiles: Terrain[] = Array(width * height).fill("fairway");
  const holes = Array.from({ length: slots }, (_, i) => {
    const y = 3 + i * 7;
    const tee = { x: 4, y };
    const green = { x: 39, y };
    const base = { id: `hole-${i + 1}`, parMode: "AUTO" as const };
    if (i >= built) return { ...base, tee: null, green: null };
    tiles[y * width + tee.x] = "tee";
    for (let x = 38; x <= 40; x++) for (let dy = -1; dy <= 1; dy++) tiles[(y + dy) * width + x] = "green";
    return { ...base, tee, green };
  });
  return normalizeCourseLayouts({
    name: "Opening test", width, height, tiles, elevations: Array(tiles.length).fill(0), holes,
    buildings: [], obstacles: [], yardsPerTile: 10, baseGreenFee: 65, condition: .9,
  });
}

const commit = { rounds: 1, profit: 65 };
const ratingOnly = () => createObjectiveState([{ id: "rate", label: "Rating", conditions: [
  { metric: "courseRating", comparator: ">=", target: 1 },
] }]);

describe("published route progress", () => {
  it.each([0, 1, 2, 3, 8, 9])("projects %i current holes and never awards goals in the UI", (built) => {
    const course = courseWith(built);
    const objectives = createObjectiveState(CHALLENGE_GOALS);
    const world = { ...DEFAULT_WORLD, cash: 200_750, reputation: 41, objectives };
    const before = JSON.stringify(world);
    for (const preview of [true, false]) {
      const reading = currentObjectiveFigures(course, world, preview);
      expect(reading.routeHoles).toBe(built);
      expect(reading.publicOpen).toBe(courseCanReceiveLiveArrivals(course, { tutorialThreeHolePreview: preview }));
      expect(reading.publicOpen).toBe(built >= (preview ? 3 : 9));
      expect(projectCondition(objectives.progress[0].conditions[0], reading).condition.value).toBe(built);
      expect(projectCondition(objectives.progress[1].conditions[0], reading).condition).toMatchObject({ value: 200_750, met: true });
      expect(projectCondition(objectives.progress[2].conditions[0], reading).condition.value).toBe(41);
      expect(projectCondition(objectives.progress[3].conditions[0], reading).live).toBe(false);
      expect(projectCondition(objectives.progress[2].conditions[1], reading).unavailable).toBe(built < 9);
    }
    expect(JSON.stringify(world)).toBe(before);
    const evaluated = evaluateObjectives(ratingOnly(), course, world, commit);
    expect(evaluated.outcome).toBe(built < 9 ? "OPEN" : "WON");
    expect(evaluated.progress[0].conditions[0].value).toBe(qualifyingCourseRating(course) ?? 0);
  });

  it("preserves completed legacy goals and separates design estimates from rating credit", () => {
    const start = courseWith(9);
    const earned = evaluateObjectives(ratingOnly(), start, DEFAULT_WORLD, commit);
    const reduced = courseWith(3);
    expect(computeCourseRatingAndSlope(reduced).courseRating).toBeGreaterThan(84);
    const retained = evaluateObjectives(earned, reduced, DEFAULT_WORLD, commit);
    expect(retained.outcome).toBe("WON");
    expect(retained.progress[0]).toMatchObject({ met: true, conditions: [{ value: 0, met: false }] });
    const lowGoal = ratingOnly();
    lowGoal.goals[0].conditions[0].comparator = "<=";
    expect(evaluateObjectives(lowGoal, reduced, DEFAULT_WORLD, commit).outcome).toBe("OPEN");
    expect(qualifyingCourseRating(courseWith(3, 3))).toBeNull();
    const closed = { ...reduced, layouts: reduced.layouts!.map((layout) => ({ ...layout, state: "closed" as const })) };
    expect(currentObjectiveFigures(closed, DEFAULT_WORLD, true).publicOpen).toBe(false);
  });

  it.each([9, 18])("keeps complete %i-hole Member/A scores and optional pins stable", (length) => {
    const course = courseWith(length, length);
    const route = courseForLayout(course);
    const row = computeRatingsByTee(route).member;
    expect(isPublishableRating(row, length)).toBe(true);
    expect(qualifyingCourseRating(course)).toBe(computeCourseRatingAndSlope(route).courseRating);
    const partial = { ...course, holes: course.holes.map((hole, i) => i === 0
      ? { ...hole, pinPositions: { A: hole.green, B: { x: 40, y: 3 } } } : hole) };
    expect(qualifyingCourseRating(partial)).toBeNull();
    expect(qualifyingCourseRating({ ...course, layouts: course.layouts!.map((layout) => ({
      ...layout, publishedHoleIds: layout.publishedHoleIds.slice(1),
    })) })).toBeNull();
  });

  it.each(["classic", "relaxed"] as const)("keeps %s preview figures separate from settlement and reload", (experienceProfile) => {
    const { course, world } = createNewGame({ mode: "challenge", theme: "parkland", seed: 995458, courseName: "Cuttings", experienceProfile });
    const objectives = world.objectives!;
    const low = { ...world, cash: 74_999 };
    const preview = currentObjectiveFigures(course, low, true);
    expect(projectCondition(objectives.progress[1].conditions[0], preview).condition.met).toBe(false);
    const loaded = normalizeLoadedSave({ schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: 10, course, world: low });
    expect(loaded).not.toBeNull();
    expect(currentObjectiveFigures(loaded!.course, loaded!.world, true)).toEqual(preview);
    expect(loaded!.world.objectives!.totalRounds).toBe(0);
    expect(challengeCopy({ ...objectives.goals[0], label: "Open for business", labelKey: undefined }).labelKey).toBe("objectives.expand");
    expect(challengeCopy({ ...objectives.goals[0], labelKey: undefined, conditions: [{ metric: "profitStreak", comparator: ">=", target: 1 }] }).labelKey).toBeUndefined();
    const settled = evaluateObjectives(objectives, course, { ...low, cash: 75_064 }, commit);
    expect(settled.progress[1].met).toBe(true);
    expect(settled.totalRounds).toBe(1);
  });
});
