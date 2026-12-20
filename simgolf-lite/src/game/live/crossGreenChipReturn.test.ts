import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createFlatGreenSurfaceV1, createGreenProgram, createHealthyGreenLocalState } from "../greens/greenSurface";
import { createGolferCapabilities } from "./capabilities";
import type { LiveShotOutcome } from "./m47Types";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it.each([
  { label: "narrow", from: { x: 115.572468, y: 79.018026 }, priorFrom: { x: 114.30267, y: 76.981739 } },
  { label: "wide", from: { x: 115.660026, y: 79.01046 }, priorFrom: { x: 114.200434, y: 77.198207 } },
])("corrects a clean chip across a single-cell green before a second stall ($label)", ({ from, priorFrom }) => {
  const course: Course = { name: "Cross-green return", width: 220, height: 140, yardsPerTile: 10,
    tiles: new Array(220 * 140).fill("rough"), elevations: new Array(220 * 140).fill(1),
    holes: [{ id: "hole-4", tee: { x: 137, y: 78 }, green: { x: 115, y: 78 }, parMode: "MANUAL", parManual: 3 }],
    obstacles: [], buildings: [], baseGreenFee: 60, condition: .75 };
  course.tiles[78 * 220 + 115] = "green";
  course.tiles[78 * 220 + 117] = course.tiles[78 * 220 + 118] = "fairway";
  const heights = ["1111111", "1111111", "1222111", "1222211", "1222211", "1122211", "1112211"];
  heights.forEach((row, y) => [...row].forEach((height, x) => {
    course.elevations[(75 + y) * 220 + 112 + x] = Number(height);
  }));
  course.greenSurface = createFlatGreenSurfaceV1();
  course.greenProgram = createGreenProgram("balanced");
  course.greenLocalState = createHealthyGreenLocalState(course);
  const personality = {"skill": 0.4081658138521016, "consistency": 0.35462431037798525, "patience": 0.3365772819705308, "spendPropensity": 0.6689310998376459, "prefs": {"difficulty": -0.28595519095659255, "scenery": 0.437000676644966, "price": -0.16535983436740936}, "pacePreference": 0.5345700812805445};
  const capabilities = createGolferCapabilities({ personality, seed: 2809369869 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
  const prior = { club: "Chip", from: priorFrom, rest: from,
    lieBefore: "rough", lieAfter: "rough", penaltyStrokes: 0,
    sharedOutcome: { collision: { kind: "none" } } } as LiveShotOutcome;
  const args = { course, hole: course.holes[0], snapshot, capabilities, personality, from, lie: "rough",
    holeId: "hole-4", shotNumber: 3, recentOutcomes: [prior] };
  const selected = followUpIntent(args);
  const ordinary = followUpIntent({ ...args, recentOutcomes: undefined });
  expect(selected.facts.some(fact => fact.detail.includes("physical-chip-return"))).toBe(true);
  expect(selected).toEqual(followUpIntent(args));
  let greens = 0, formerGreens = 0, leave = 0, formerLeave = 0;
  for (let i = 0; i < 128; i++) {
    const seed = (0xc9147ab3 + Math.imul(i, 0x9e3779b9)) >>> 0;
    const shot = resolveLiveShot({ ...args, intent: selected, seed });
    const before = resolveLiveShot({ ...args, intent: ordinary, seed });
    greens += Number(shot.holed || shot.lieAfter === "green");
    formerGreens += Number(before.holed || before.lieAfter === "green");
    leave += Math.hypot(shot.rest.x - 115, shot.rest.y - 78);
    formerLeave += Math.hypot(before.rest.x - 115, before.rest.y - 78);
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
  }
  expect(greens).toBeGreaterThanOrEqual(formerGreens);
  expect(leave).toBeLessThan(formerLeave * .8);
});
