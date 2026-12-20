import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createFlatGreenSurfaceV1, createGreenProgram, createHealthyGreenLocalState } from "../greens/greenSurface";
import { createGolferCapabilities } from "./capabilities";
import type { LiveShotOutcome, ShotIntent } from "./m47Types";
import type { Personality } from "./personality";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

function fixture(personality: Personality, seed: number) {
  const capabilities = createGolferCapabilities({ personality, seed });
  const course: Course = { name: "Ordinary rough green approach", width: 220, height: 140, yardsPerTile: 10,
    tiles: new Array(220 * 140).fill("rough"), elevations: new Array(220 * 140).fill(1),
    holes: [{ id: "hole-9", tee: { x: 108, y: 46 }, green: { x: 86, y: 46 }, parMode: "MANUAL", parManual: 3 }],
    obstacles: [
      { x: 94, y: 50, type: "bush" }, { x: 82, y: 48, type: "bush" }, { x: 92, y: 36, type: "bush" },
      { x: 89, y: 43, type: "tree", origin: "natural" }, { x: 88, y: 42, type: "tree", origin: "natural" },
      { x: 91, y: 43, type: "tree", origin: "natural" }, { x: 88, y: 44, type: "tree", origin: "natural" },
    ],
    buildings: [], baseGreenFee: 60, condition: .75 };
  for (const [x, y] of [[88, 41], [87, 42], [88, 42], [89, 42], [88, 43], [89, 43], [90, 43],
    [91, 43], [92, 43], [88, 44], [89, 44], [90, 44], [88, 45]]) course.tiles[y * course.width + x] = "deep_rough";
  for (let x = 88; x <= 106; x++) course.tiles[46 * course.width + x] = "fairway";
  course.tiles[46 * course.width + 108] = "tee";
  course.tiles[46 * course.width + 86] = "green";
  const elevations = [
    "221111122222222222211",
    "211111111112222222111",
    "211111111111111222111",
    "111111111111111122111",
    "111000001111111111111",
    "111000000111111111111",
    "111000000111111111111",
    "111100001111111111111",
    "111111111111111111111",
    "111111111111111111112",
    "111111111111111111112",
    "111111111111111111112",
    "111111111111111111112"
  ];
  elevations.forEach((row, j) => [...row].forEach((height, i) => {
    course.elevations[(37 + j) * course.width + 80 + i] = Number(height);
  }));
  course.greenSurface = createFlatGreenSurfaceV1();
  course.greenProgram = createGreenProgram("balanced");
  course.greenLocalState = createHealthyGreenLocalState(course);
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
  return { course, hole: course.holes[0], snapshot, personality, capabilities };
}

it("reduces typical and longest fairway chip leaves after a clean heavy-lie escape", () => {
  const personality = { skill: .523171788873151, consistency: .6007018040399998, patience: .8025223194155842,
    spendPropensity: .49712171142455197, prefs: { difficulty: -.20910575708840043,
      scenery: .6427943101152778, price: -.0658703468972817 }, pacePreference: .47615903858095415 };
  const setup = fixture(personality, 754906331);
  const from = { x: 88.60725, y: 46.934504 };
  const recentOutcomes = [
    { club: "Pitching Wedge", from: { x: 93.228435, y: 42.721254 }, rest: { x: 91.827784, y: 43.235397 }, lieBefore: "rough", lieAfter: "deep_rough", penaltyStrokes: 0, sharedOutcome: { collision: { kind: "obstacle", obstacleType: "tree" } } },
    { club: "Chip", from: { x: 91.827784, y: 43.235397 }, rest: from, lieBefore: "deep_rough",
      lieAfter: "fairway", penaltyStrokes: 0, sharedOutcome: { collision: { kind: "none" } } },
  ] as LiveShotOutcome[];
  const args = { ...setup, from, lie: "fairway", shotNumber: 3, recentOutcomes, holeId: "hole-9" };
  const selected = followUpIntent(args);
  expect(selected).toEqual(followUpIntent(args));
  expect(selected.facts.some(fact => fact.detail.includes("post-escape-touch"))).toBe(true);
  expect(selected.flightProfile).toBe("standard");
  const ordinary: ShotIntent = { ...selected, flightProfile: "high", power: .723614,
    target: { x: 86.84633141559712, y: 46.57141239495391 } };
  expect(selected.target).toEqual(ordinary.target);
  let greens = 0, ordinaryGreens = 0;
  const leaves: number[] = [], ordinaryLeaves: number[] = [];
  for (let index = 0; index < 128; index++) {
    // Independent of both profile-selection spreads and the original replay.
    const seed = (0xc9147ab3 + Math.imul(index, 0x9e3779b9)) >>> 0;
    const shot = resolveLiveShot({ ...args, intent: selected, seed });
    const before = resolveLiveShot({ ...args, intent: ordinary, seed });
    greens += Number(shot.holed || shot.lieAfter === "green");
    ordinaryGreens += Number(before.holed || before.lieAfter === "green");
    leaves.push(Math.hypot(shot.rest.x - 86, shot.rest.y - 46) * 10);
    ordinaryLeaves.push(Math.hypot(before.rest.x - 86, before.rest.y - 46) * 10);
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
  }
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const tail = (values: number[]) => mean([...values].sort((a, b) => a - b).slice(115));
  expect(greens).toBeGreaterThanOrEqual(ordinaryGreens);
  expect(mean(leaves)).toBeLessThan(mean(ordinaryLeaves) - 1);
  expect(tail(leaves)).toBeLessThan(tail(ordinaryLeaves) - .5);
  const withoutEscape = followUpIntent({ ...args, recentOutcomes: undefined });
  expect(withoutEscape.facts.some(fact => fact.detail.includes("post-escape-touch"))).toBe(false);
  expect(resolveLiveShot({ ...args, intent: selected, seed: selected.previewSeed! }).rest).toEqual(selected.previewRest);
});
