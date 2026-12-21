import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("checks a clean return beyond ten yards instead of accepting a long first putt", () => {
  const personality = { skill: .4081658138521016, consistency: .35462431037798525,
    patience: .3365772819705308, spendPropensity: .6689310998376459,
    prefs: { difficulty: -.28595519095659255, scenery: .437000676644966, price: -.16535983436740936 } };
  const width = 30, height = 20, pin = { x: 16, y: 10 };
  const course: Course = { name: "Clean return from raised apron", width, height,
    tiles: new Array(width * height).fill("rough"), elevations: new Array(width * height).fill(1),
    holes: [{ id: "short", tee: { x: 1, y: 10 }, green: pin, parMode: "MANUAL", parManual: 3 }],
    obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 60, condition: .8 };
  const patch = [[1, 1, 1, 1, 1, 1], [1, 2, 2, 2, 1, 1], [1, 2, 2, 2, 2, 1],
    [1, 2, 2, 2, 2, 1], [1, 1, 2, 2, 2, 1]];
  patch.forEach((row, y) => row.forEach((elevation, x) => { course.elevations[(y + 8) * width + x + 13] = elevation; }));
  course.tiles[pin.y * width + pin.x] = "green";
  const capabilities = createGolferCapabilities({ personality, seed: 2809369869 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", modernShotModel: true, capabilities,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
  const from = { x: 16.732305, y: 11.119766 };
  const args = { course, hole: course.holes[0], holeId: "short", capabilities, personality, snapshot,
    from, lie: "rough", shotNumber: 4 };
  const ordinary = followUpIntent(args);
  const previous = resolveLiveShot({ ...args, intent: ordinary, seed: 6010 });
  const recentOutcomes = [{ from: { x: 14.46825, y: 8.526943 }, rest: from, club: "Chip", lieAfter: "rough",
    penaltyStrokes: 0, sharedOutcome: previous.sharedOutcome }];
  const selected = followUpIntent({ ...args, recentOutcomes });
  const strikes = (intent: typeof selected) => Array.from({ length: 96 }, (_, index) =>
    resolveLiveShot({ ...args, intent, seed: 119117 + index * 7919 }));
  const before = strikes(ordinary), after = strikes(selected);
  const greens = (shots: typeof after) => shots.filter(shot => shot.holed || shot.lieAfter === "green").length;
  const mean = (shots: typeof after) => shots.reduce((sum, shot) => sum
    + Math.hypot(shot.rest.x - pin.x, shot.rest.y - pin.y) * 10, 0) / shots.length;
  expect(selected.facts.some(fact => fact.detail.includes("short-game:physical-chip-return"))).toBe(true);
  expect(greens(after)).toBeGreaterThanOrEqual(94);
  expect(greens(after)).toBeGreaterThanOrEqual(greens(before));
  expect(mean(after)).toBeLessThan(mean(before) - 1);
  expect(after.every(shot => !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"
    && shot.rest.x === shot.sharedOutcome.physicalRest.x && shot.rest.y === shot.sharedOutcome.physicalRest.y)).toBe(true);
  expect(resolveLiveShot({ ...args, intent: selected, seed: selected.previewSeed! }).rest).toEqual(selected.previewRest);
});
