import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createGolferCapabilities } from "./capabilities";
import type { LiveShotOutcome, ShotIntent } from "./m47Types";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// Frozen fairway follow-up after a real sideways departure from wooded rough.
const personality = {"skill": 0.839422054309398, "consistency": 0.6897362324222922, "patience": 0.7014087286405265, "spendPropensity": 0.5317181750014425, "prefs": {"difficulty": 0.39801030997186904, "scenery": 0.2961230285838246, "price": 0.07656952498480678}, "pacePreference": 0.7760249679908157};
const capabilities = createGolferCapabilities({ personality, seed: 3476412859 });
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
  for (let x = 88; x <= 106; x++) for (let y = 45; y <= 47; y++) course.tiles[y * course.width + x] = "fairway";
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
it("keeps an open partial wedge inside a small green after clearing a tree", () => {
  const args = fixture();
  const history = [
    { from: { x: 108, y: 46 }, rest: { x: 88.192925, y: 43.893836 }, lieBefore: "tee", lieAfter: "deep_rough",
      club: "Driver", penaltyStrokes: 0, sharedOutcome: { ruling: {}, collision: { kind: "obstacle", obstacleType: "tree" } } },
    { from: { x: 88.192925, y: 43.893836 }, rest: { x: 90.079288, y: 45.933753 }, lieBefore: "deep_rough", lieAfter: "fairway",
      club: "Chip", penaltyStrokes: 0, sharedOutcome: { ruling: {}, collision: { kind: "none" } } },
  ] as unknown as LiveShotOutcome[];
  const from = history[1].rest;
  const input = { ...args, hole: { ...args.hole, tee: from }, from, lie: "fairway", shotNumber: 2,
    recentOutcomes: history, obstacleRecoveryContext: false };
  const selected = followUpIntent(input);
  const ordinary = followUpIntent({ ...input, recentOutcomes: history.slice(-1) });
  expect(selected.facts).toContainEqual({ code: "context", detail: "escape:tree-return-rollout; independent-strikes:84" });
  expect(ordinary.club).toBe("Sand Wedge");
  const trials = (intent: ShotIntent) => Array.from({ length: 48 }, (_, index) => resolveLiveShot({
    ...input, intent, holeId: args.hole.id!, shotNumber: 3,
    seed: (0x531ea982 + Math.imul(index, 0x9e3779b9)) >>> 0,
  }));
  const after = trials(selected), before = trials(ordinary);
  const greens = (shots: LiveShotOutcome[]) => shots.filter(shot => shot.holed || shot.lieAfter === "green").length;
  expect(greens(after)).toBeGreaterThanOrEqual(30);
  expect(greens(after)).toBeGreaterThan(greens(before) + 12);
  for (const shot of after) {
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
  }
});

it("keeps the short touch after a tree escape inside the cut without changing the strike", () => {
  const { course, hole, snapshot: original } = fixture();
  const golfer = { skill: .41395114753395323, consistency: .38409447359852494,
    patience: .4233781895413995, spendPropensity: .7057505278009921, pacePreference: .4645059171225876,
    prefs: { difficulty: -.2580735816992819, scenery: .3798457358684391, price: -.3028749060817063 } };
  const player = createGolferCapabilities({ personality: golfer, seed: 3870528992 });
  const snapshot = liveCourseSnapshot({ course, capabilities: player, teeSet: "member", pinRotation: "A",
    modernShotModel: true, weather: original.weather });
  const impact = { x: 88.570104, y: 44.66497 };
  const from = { x: 85.942813, y: 46.511972 };
  const recentOutcomes = [
    { from: { x: 93.224111, y: 46.468 }, rest: impact, club: "Pitching Wedge", lieAfter: "deep_rough",
      penaltyStrokes: 0, sharedOutcome: { collision: { kind: "obstacle", obstacleType: "tree" } } },
    { from: impact, rest: from, club: "Chip", lieAfter: "rough",
      penaltyStrokes: 0, sharedOutcome: { collision: { kind: "none" } } },
  ] as unknown as LiveShotOutcome[];
  const input = { course, hole, snapshot, capabilities: player, personality: golfer, from,
    lie: "rough", shotNumber: 3, recentOutcomes };
  const hit = (intent: ShotIntent) => resolveLiveShot({ ...input, holeId: hole.id!, intent, shotNumber: 4, seed: 1092111481 });
  const actual = hit(followUpIntent(input));
  const ordinary = hit(followUpIntent({ ...input, recentOutcomes: recentOutcomes.slice(-1) }));
  expect(ordinary.lieAfter).toBe("rough");
  expect(actual.lieAfter).toBe("green");
  expect(actual.rest).toEqual(actual.sharedOutcome?.physicalRest);
  expect(actual.penaltyStrokes).toBe(0);
});
