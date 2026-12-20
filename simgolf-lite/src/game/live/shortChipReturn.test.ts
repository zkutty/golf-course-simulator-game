import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("verifies a wider landing margin after a clean chip misses a small green", () => {
  const personality = { skill: .48341679616831246, consistency: .3741199081018567, patience: .5, spendPropensity: .5,
    prefs: { difficulty: 0, scenery: 0, price: 0 } };
  const width = 30, height = 20, pin = { x: 16, y: 10 };
  const course: Course = { name: "Short return seam", width, height,
    tiles: new Array(width * height).fill("rough"), elevations: Array.from({ length: width * height }, (_, i) => Math.max(1, Math.min(3, i % width - 15))),
    holes: [{ id: "short", tee: { x: 1, y: 10 }, green: pin, parMode: "MANUAL", parManual: 3 }],
    obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 60, condition: .8 };
  course.tiles[pin.y * width + pin.x] = "green";
  const capabilities = createGolferCapabilities({ personality, seed: 3499340914 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", modernShotModel: true, capabilities,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
  const from = { x: 16.283294, y: 9.79733 };
  const args = { course, hole: course.holes[0], holeId: "short", capabilities, personality, snapshot,
    from, lie: "rough", shotNumber: 3 };
  const ordinary = followUpIntent(args);
  const previous = resolveLiveShot({ ...args, intent: ordinary, seed: 6010 });
  const recentOutcomes = [{ from: { x: 14, y: 10 }, rest: from, club: "Chip", lieAfter: "rough",
    penaltyStrokes: 0, sharedOutcome: previous.sharedOutcome }];
  const intent = followUpIntent({ ...args, recentOutcomes });
  expect(intent.facts.some(fact => fact.detail.includes("short-game:physical-chip-return"))).toBe(true);
  expect(intent.target).not.toEqual(ordinary.target);
  const excludedHistories = [
    { ...recentOutcomes[0], penaltyStrokes: 1 },
    { ...recentOutcomes[0], lieAfter: "green" },
    { ...recentOutcomes[0], rest: { x: from.x - .1, y: from.y } },
    { ...recentOutcomes[0], sharedOutcome: undefined },
    { ...recentOutcomes[0], sharedOutcome: { ...previous.sharedOutcome!, collision: {
      kind: "terrain" as const, point: from, terrain: "rough" as const, distanceFromStartYards: 1,
    } } },
  ];
  for (const prior of excludedHistories) {
    const selected = followUpIntent({ ...args, recentOutcomes: [prior] });
    expect(selected.facts.some(fact => fact.detail.includes("short-game:physical-chip-return"))).toBe(false);
  }
  const strikes = (selected: typeof intent) => Array.from({ length: 64 }, (_, i) =>
    resolveLiveShot({ ...args, intent: selected, seed: 119117 + i * 7919 }));
  const before = strikes(ordinary), after = strikes(intent);
  const greens = (shots: typeof after) => shots.filter(shot => shot.holed || shot.lieAfter === "green").length;
  // The first attempt now anticipates the cross-slope too. It used to
  // reach the green at most 45 times on these same 64 strikes.
  expect(greens(before)).toBeGreaterThanOrEqual(60);
  expect(greens(after)).toBeGreaterThanOrEqual(60);
  expect(after.every(shot => !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"
    && shot.rest.x === shot.sharedOutcome.physicalRest.x && shot.rest.y === shot.sharedOutcome.physicalRest.y)).toBe(true);
  expect(after.reduce((sum, shot) => sum + Math.hypot(shot.rest.x - pin.x, shot.rest.y - pin.y) * 10, 0) / after.length)
    .toBeLessThan(4);
  expect(resolveLiveShot({ ...args, intent, seed: intent.previewSeed! }).rest).toEqual(intent.previewRest);
});
