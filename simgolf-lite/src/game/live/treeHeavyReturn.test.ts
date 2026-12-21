import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createGolferCapabilities } from "./capabilities";
import type { LiveShotOutcome, ShotIntent } from "./m47Types";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// Frozen open follow-up after a real sideways departure in wooded rough.
const personality = {"skill": 0.523171788873151, "consistency": 0.6007018040399998, "patience": 0.8025223194155842, "spendPropensity": 0.49712171142455197, "prefs": {"difficulty": -0.20910575708840043, "scenery": 0.6427943101152778, "price": -0.0658703468972817}, "pacePreference": 0.47615903858095415};
const capabilities = createGolferCapabilities({ personality, seed: 754906331 });
function fixture() {
  const course: Course = { name: "Wooded hole-nine return", width: 220, height: 140, yardsPerTile: 10,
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
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
  return { course, hole: course.holes[0], snapshot, personality, capabilities };
}
it("compares softer interior landings after a clean tree departure into heavy rough", () => {
  const args = fixture();
  const impact = { x: 91.827784, y: 43.235397 };
  const from = { x: 88.711885, y: 45.386407 };
  const history = [
    { from: { x: 93.228435, y: 42.721254 }, rest: impact, lieBefore: "rough", lieAfter: "deep_rough",
      club: "Pitching Wedge", penaltyStrokes: 0, sharedOutcome: { collision: { kind: "obstacle", obstacleType: "tree" } } },
    { from: impact, rest: from, lieBefore: "deep_rough", lieAfter: "deep_rough", club: "Chip",
      penaltyStrokes: 0, sharedOutcome: { collision: { kind: "none" } } },
  ] as unknown as LiveShotOutcome[];
  const input = { ...args, from, lie: "deep_rough", shotNumber: 3, recentOutcomes: history,
    obstacleRecoveryContext: false };
  const selected = followUpIntent(input);
  const ordinary = followUpIntent({ ...input, recentOutcomes: history.slice(-1) });
  expect(selected.facts).toContainEqual({ code: "context", detail: "escape:heavy-tree-return; independent-strikes:72" });
  expect(selected.flightProfile).toBe("high");
  expect(followUpIntent(input)).toEqual(selected);
  const trials = (intent: ShotIntent) => Array.from({ length: 256 }, (_, index) => resolveLiveShot({
    ...input, holeId: args.hole.id!, intent, shotNumber: 4,
    seed: (0x273dba81 + Math.imul(index, 0x9e3779b9)) >>> 0,
  }));
  const after = trials(selected), before = trials(ordinary);
  const greens = (shots: LiveShotOutcome[]) => shots.filter(shot => shot.holed || shot.lieAfter === "green").length;
  const meanLeave = (shots: LiveShotOutcome[]) => shots.reduce((sum, shot) =>
    sum + Math.hypot(shot.rest.x - args.hole.green!.x, shot.rest.y - args.hole.green!.y), 0) / shots.length;
  expect(greens(after)).toBeGreaterThanOrEqual(greens(before));
  expect(meanLeave(after)).toBeLessThan(meanLeave(before) - .05);
  for (const shot of after) {
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
  }
});

it("preserves the low return when a softer flight cannot clear the escaped crown", () => {
  const args = fixture();
  const personality = {"skill": 0.45577884693630044, "consistency": 0.414180131200701, "patience": 0.4547076437063515, "spendPropensity": 0.6101429141033441, "prefs": {"difficulty": -0.3011961836367846, "scenery": 0.3714965326804668, "price": -0.20089114787988366}, "pacePreference": 0.4858147544972599};
  const capabilities = createGolferCapabilities({ personality, seed: 3561289931 });
  const snapshot = liveCourseSnapshot({ course: args.course, capabilities, teeSet: "member", pinRotation: "A",
    modernShotModel: true, weather: args.snapshot.weather });
  const impact = { x: 91.892101, y: 42.913193 };
  const from = { x: 88.647394, y: 44.546612 };
  const history = [
    { from: { x: 95.104389, y: 41.450705 }, rest: impact, club: "7 Iron", lieAfter: "rough",
      penaltyStrokes: 0, sharedOutcome: { collision: { kind: "obstacle", obstacleType: "tree" } } },
    { from: impact, rest: from, club: "Chip", lieAfter: "deep_rough",
      penaltyStrokes: 0, sharedOutcome: { collision: { kind: "none" } } },
  ] as unknown as LiveShotOutcome[];
  const input = { ...args, personality, capabilities, snapshot, from, lie: "deep_rough", shotNumber: 3,
    recentOutcomes: history, obstacleRecoveryContext: false };
  expect(followUpIntent(input)).toEqual(followUpIntent({ ...input, recentOutcomes: history.slice(-1) }));
});
