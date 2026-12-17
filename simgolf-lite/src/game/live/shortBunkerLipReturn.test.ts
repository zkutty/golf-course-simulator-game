import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import type { Course, Terrain } from "../models/types";
import type { GolferCapabilities } from "./m47Types";
import type { Personality } from "./personality";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// CourseCraft H11's bank cropped to its local geometry. Pat's incoming
// bunker lie is frozen; only next-strike seeds vary.
it("returns from a sidehill bunker lip instead of repeating its sand leave", () => {
  const rows = ["ffffsgsrsrrr", "ffffffrrrrrr", "ftffftrrrtrr", "ffffffrrrrrr", "ffffsssrrrrr", "ffffggsrrrrr", "ffffsgsrrrrr", "ffffffrrrrrr", "ftffftrrrtrr", "ffffffrrrrrr"];
  const levels = ["222233000000", "333333000000", "333333100000", "333333110000", "444444111100", "444444111111", "444444111111", "445555221111", "445555222211", "445555222222"];
  const terrain: Record<string, Terrain> = { f: "fairway", r: "rough", s: "sand", g: "green", t: "tee" };
  const course: Course = {
    name: "Cut bank", width: 12, height: 10,
    tiles: rows.flatMap(row => [...row].map(tile => terrain[tile])),
    elevations: levels.flatMap(row => [...row].map(Number)),
    holes: [{ id: "bank", tee: { x: 0, y: 5 }, green: { x: 5, y: 5 }, parMode: "MANUAL", parManual: 5 }],
    obstacles: [
      { x: 11, y: 0, type: "tree" },
      { x: 7, y: 1, type: "tree" },
      { x: 10, y: 1, type: "tree" },
      { x: 6, y: 2, type: "tree" },
      { x: 9, y: 2, type: "tree" },
      { x: 8, y: 3, type: "tree" },
      { x: 11, y: 3, type: "tree" },
      { x: 7, y: 4, type: "tree" },
      { x: 10, y: 4, type: "bush" },
      { x: 9, y: 5, type: "tree" },
      { x: 8, y: 6, type: "tree" },
      { x: 11, y: 6, type: "tree" },
      { x: 7, y: 7, type: "tree" },
      { x: 10, y: 7, type: "tree" },
      { x: 6, y: 8, type: "tree" },
      { x: 9, y: 8, type: "tree" },
      { x: 8, y: 9, type: "tree" },
      { x: 11, y: 9, type: "tree" },
    ], buildings: [], yardsPerTile: 3, baseGreenFee: 60, condition: .85,
  };
  const capabilities: GolferCapabilities = {
    version: 1, seed: 1167542331, power: 56.313557673015794, accuracy: 65.34577908096657,
    irons: 64.57984167596179, shortGame: 66.79470889689145, recovery: 73.5674512985072,
    consistency: 76.50499712525989, riskTolerance: .6519617315574776, challengeSeeking: .7247543146725494,
    sceneryAffinity: .6867725942283869, valueSensitivity: .43467085010372103,
    riskStyle: "balanced", strengths: ["consistency", "recovery"], weaknesses: ["power", "irons"],
  };
  const personality: Personality = {
    skill: .6253076086193323, consistency: .7793974910862744,
    patience: .5897052288241684, spendPropensity: .5040761664696037,
    prefs: { difficulty: .4625242048688233, scenery: .37354518845677376, price: .13065829979255794 },
    pacePreference: .7200921147502959,
  };
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { kind: "rain", temperatureF: 54, windMph: 11, rainInches: .14,
      carryMultiplier: .9602999999999999, dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 122 } } });
  const from = { x: 4.869006, y: 3.965923 }, lie = "sand";
  const input = { course, capabilities, personality, snapshot, hole: course.holes[0], from, lie, shotNumber: 7 };
  const intent = followUpIntent(input);
  expect(intent.club).toBe("Chip");
  expect(intent.power).toBeGreaterThanOrEqual(.25);
  const outcomes = Array.from({ length: 32 }, (_, seed) => resolveLiveShot({ snapshot, capabilities,
    holeId: "bank", from, lie, intent, shotNumber: 8, seed: (709535719 + Math.imul(seed, 0x9e3779b9)) >>> 0 }));
  expect(outcomes.filter(outcome => outcome.lieAfter === "green").length).toBeGreaterThanOrEqual(30);
  expect(outcomes.every(outcome => outcome.penaltyStrokes === 0 && outcome.relief?.status === "not_required")).toBe(true);
  const preview = resolveLiveShot({ snapshot, capabilities, holeId: "bank", from, lie, intent, shotNumber: 8, seed: intent.previewSeed! });
  expect(preview.rest).toEqual(intent.previewRest);
});

it("holds the green from the uphill sand when the initial preview runs through", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = course.holes[10];
  const personality = { skill: .6557468361360952, consistency: .7027155176550149,
    patience: .6612680834531783, spendPropensity: .5077413328550756,
    prefs: { difficulty: .45760108094662433, scenery: .34771799385547636, price: .06839357092976571 },
    pacePreference: .7729897854849697 };
  const capabilities = createGolferCapabilities({ personality, seed: 1251430426 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "clear", temperatureF: 58, windMph: 18, rainInches: 0,
      carryMultiplier: .9725, dispersionMultiplier: 1.1320000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 18, bearingDegrees: 165 } } });
  const from = { x: 100.16268, y: 34.595107 }, lie = "sand";
  const intent = followUpIntent({ course, hole, from, lie, snapshot, personality, capabilities, shotNumber: 6 });
  for (let i = 0; i < 9; i++) {
    const result = resolveLiveShot({ snapshot, capabilities, from, lie, intent, holeId: hole.id!,
      shotNumber: 7, seed: (3381136750 + Math.imul(i, 0x9e3779b9)) >>> 0 });
    expect(result.lieAfter).toBe("green");
    expect(result.penaltyStrokes).toBe(0);
    expect(result.sharedOutcome?.collision.kind).toBe("none");
  }
});

it("leaves room for dispersion when chipping back across a narrow uphill green", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = course.holes[10];
  const personality = { skill: .7070000059530139, consistency: .7355421734973788,
    patience: .5792348969914018, spendPropensity: .4934062283299863,
    prefs: { difficulty: .3487405022978783, scenery: .26262099657207727, price: .09881402580067516 },
    pacePreference: .7404125078767538 };
  const capabilities = createGolferCapabilities({ personality, seed: 2536715185 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "clear", temperatureF: 62, windMph: 19, rainInches: 0,
      carryMultiplier: .97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 19, bearingDegrees: 318 } } });
  const from = { x: 100.142271, y: 34.309616 }, lie = "sand";
  const intent = followUpIntent({ course, hole, from, lie, snapshot, personality, capabilities, shotNumber: 5 });
  const attempts = Array.from({ length: 32 }, (_, i) => resolveLiveShot({
    snapshot, capabilities, from, lie, intent, holeId: hole.id!, shotNumber: 6,
    seed: (4152781174 + Math.imul(i, 0x9e3779b9)) >>> 0,
  }));
  expect(attempts.filter(shot => shot.lieAfter === "green" || shot.holed).length).toBeGreaterThanOrEqual(28);
  expect(attempts.every(shot => !shot.penaltyStrokes)).toBe(true);
});
