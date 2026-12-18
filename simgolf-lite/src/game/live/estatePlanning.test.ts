import { describe, expect, it } from "vitest";
import { createEstate, isOwnedTile, parcelAt } from "../estate/estate";
import { evaluateHole } from "../eval/evaluateHole";
import { courseForRoundSetup } from "../models/courseSetup";
import type { Course } from "../models/types";
import { emptyPropertyCourse } from "../property/property";
import { scoreCourseHoles } from "../sim/holes";
import { acceptsPublicStarts } from "../sim/isCoursePlayable";
import { mulberry32 } from "../../utils/rng";
import { createGolferCapabilities } from "./capabilities";
import { buildStrategicGolferRound, manualStrategicRoundHoleSummary } from "./m47Round";

function boundaryHole(x: number): Course {
  const width = 220, height = 140;
  const tee = { x: 104, y: 74 }, green = { x, y: 74 };
  const tiles: Course["tiles"] = Array(width * height).fill("fairway");
  for (let y = 73; y <= 75; y++) tiles.fill("green", y * width + x - 1, y * width + x + 2);
  tiles[tee.y * width + tee.x] = "tee";
  const course: Course = {
    name: "Boundary", width, height, theme: "parkland", yardsPerTile: 10, condition: 1,
    baseGreenFee: 61, tiles, elevations: Array(tiles.length).fill(0), obstacles: [], buildings: [],
    holes: [{ id: "hole-1", tee, green, parMode: "MANUAL", parManual: 4 }],
    layouts: [{ id: "route", name: "Route", state: "open", draftHoleIds: ["hole-1"],
      publishedHoleIds: ["hole-1"], roundLength: 9, greenFee: 61, legacyPartial: true }],
  };
  course.estate = createEstate(course, 995458);
  return course;
}

function play(course: Course, seed = 70607) {
  const personality = { skill: .58, consistency: .58, patience: .55, spendPropensity: .5,
    prefs: { difficulty: -.8, scenery: 0, price: 0 } };
  return buildStrategicGolferRound({ course, entry: { x: 108, y: 72 }, rng: mulberry32(seed),
    personality, capabilities: createGolferCapabilities({ personality, seed }) });
}

describe("ZK-1687 playable property", () => {
  it("blocks the unowned cup on legacy and manual routes until that parcel is acquired", () => {
    const course = boundaryHole(52);
    const hole = course.holes[0];
    const parcel = parcelAt(course, hole.green!)!;
    const before = scoreCourseHoles(course).holes[0];
    expect(before.isValid).toBe(false);
    expect(before.layoutIssues[0]).toContain("Flag outside playable property");
    expect(before.shotPlan).toEqual([]);
    expect(evaluateHole(course, hole, 0).issues).toContainEqual(expect.objectContaining({ code: "BLOCKED_ROUTE", detail: before.layoutIssues[0] }));
    expect(acceptsPublicStarts(course, course.layouts![0])).toBe(false);
    expect(manualStrategicRoundHoleSummary(course, courseForRoundSetup(course, "member", "A"), "member", "A")).toBeNull();
    expect(play(course).shotOutcomes).toEqual([]);
    const estate = course.estate!;
    const owned = { ...course, estate: { ...estate, ownedParcelIds: [...estate.ownedParcelIds, parcel.id] } };
    expect(scoreCourseHoles(owned).holes[0]).toMatchObject({ isValid: true, par: 4 });
    expect(acceptsPublicStarts(owned, owned.layouts![0])).toBe(true);
    expect(estate.ownedParcelIds).toEqual([estate.starterParcelId]);
    expect(scoreCourseHoles({ ...course }).holes[0].isValid).toBe(false);
  });

  it("permits a carry across a protected strip but never uses it as a landing", () => {
    const course = boundaryHole(64);
    const step = scoreCourseHoles(course).holes[0].shotPlan[0];
    const protect = (x: number) => ({ ...course, property: { ...emptyPropertyCourse(), easements: [
      { id: "buffer", x, y: 0, height: course.height, width: 1, kind: "access" as const, protected: true },
    ] } });
    const across = protect(step.to.x);
    const rerouted = scoreCourseHoles(across).holes[0];
    expect(rerouted.isValid).toBe(true);
    expect(rerouted.shotPlan.length).toBeGreaterThan(1);
    expect(rerouted.shotPlan.every(({ to }) => isOwnedTile(across, to.x, to.y))).toBe(true);
    expect(scoreCourseHoles(protect(104)).holes[0].layoutIssues[0]).toContain("Tee outside playable property");
    expect(scoreCourseHoles(course).holes[0].shotPlan[0]).toEqual(step);
  });

  it("changes line after a real stroke-and-distance miss and retains the penalty", () => {
    // The old edge chip now stays in bounds. A longer iron miss still
    // crosses the actual property line and requires stroke and distance.
    const course = boundaryHole(55);
    const shots = play(course, 70611).shotOutcomes!;
    const miss = shots.findIndex(s => s.ruling?.penaltyKind === "out_of_bounds");
    expect(miss).toBeGreaterThanOrEqual(0);
    expect(shots[miss].penaltyStrokes).toBe(1);
    expect(shots[miss + 1].aim).not.toEqual(shots[miss].aim);
    expect(shots[miss + 1].from).toEqual(shots[miss].from);
    expect(shots[miss + 1].penaltyStrokes).toBe(0);
    expect(shots.at(-1)?.greenPutting?.strokes?.at(-1)?.events.at(-1)?.kind).toBe("hole_out");
  });
});
