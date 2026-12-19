import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { availableShotClubs, calculateShotEffects } from "../rules/shotEffects";
import { createGolferCapabilities } from "./capabilities";
import type { LiveShotOutcome, ShotIntent } from "./m47Types";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// Frozen ZK-1722 casual golfer and hole-nine corridor before the clipped wedge.
const personality = { skill: .4778974333778024, consistency: .4158204924222082,
  patience: .33828347345814114, spendPropensity: .6016067770682275,
  prefs: { difficulty: -.16803419111296533, scenery: .5185949207562953, price: -.21264722403138878 },
  pacePreference: .4355018728785217 };
const capabilities = createGolferCapabilities({ personality, seed: 2885313454 });
function fixture() {
  const course: Course = { name: "Wooded hole-nine return", width: 220, height: 140, yardsPerTile: 10,
    tiles: new Array(220 * 140).fill("rough"), elevations: new Array(220 * 140).fill(1),
    holes: [{ id: "hole-9", tee: { x: 108, y: 46 }, green: { x: 86, y: 46 }, parMode: "MANUAL", parManual: 3 }],
    obstacles: [
      { x: 94, y: 50, type: "bush" }, { x: 82, y: 48, type: "bush" }, { x: 92, y: 36, type: "bush" },
      { x: 89, y: 43, type: "tree", origin: "natural" }, { x: 88, y: 42, type: "tree", origin: "natural" },
      { x: 91, y: 43, type: "tree", origin: "natural" }, { x: 88, y: 44, type: "tree", origin: "natural" },
    ],
    buildings: [], baseGreenFee: 60, condition: .8 };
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
it("takes a productive line around the canopy instead of clipping a wedge into deep rough", () => {
  const args = fixture();
  const from = { x: 93.383303, y: 41.105532 };
  const previous = { from: { x: 108, y: 46 }, rest: from, club: "5 Iron", lieAfter: "rough", penaltyStrokes: 0,
    sharedOutcome: { collision: { kind: "none" } } } as LiveShotOutcome;
  const input = { ...args, from, lie: "rough", shotNumber: 1,
    recentOutcomes: [previous], obstacleRecoveryContext: false };
  const selected = followUpIntent(input);
  expect(followUpIntent(input)).toEqual(selected);

  // The former choice at the traced lie: maximum-power high sand wedge at the cup.
  const former: ShotIntent = { ...selected, target: { x: 86, y: 46 }, club: "Sand Wedge", power: 1.15,
    flightProfile: "high", style: "straight_run" };
  // A legal sideways clearance toward the fairway is safe, but leaves a much longer return.
  const target = { x: 93, y: 46 };
  const effects = calculateShotEffects({ clubId: "pitching_wedge", lie: "rough", recoverySkill: capabilities.recovery,
    technique: "normal", flightProfile: "standard" });
  if (!effects.ok) throw new Error("Missing lateral approach effects");
  const club = availableShotClubs("rough").find(candidate => candidate.id === "pitching_wedge")!;
  const fullCarry = effects.value.carryYards * args.snapshot.distanceProfile!.clubCarryYards.pitching_wedge / club.carryYards;
  const lateral: ShotIntent = { ...selected, target, club: "Pitching Wedge",
    power: Math.hypot(target.x - from.x, target.y - from.y) * args.course.yardsPerTile / fullCarry,
    flightProfile: "standard", style: "straight_run" };
  const trials = (intent: ShotIntent) => Array.from({ length: 40 }, (_, index) => resolveLiveShot({
    ...input, intent, holeId: args.hole.id!, shotNumber: 2,
    seed: (3263985138 + Math.imul(index, 0x9e3779b9)) >>> 0,
  }));
  const chosenShots = trials(selected), formerShots = trials(former), lateralShots = trials(lateral);
  const contacts = (shots: LiveShotOutcome[]) => shots.filter(shot => shot.sharedOutcome?.collision.kind !== "none").length;
  const deepRough = (shots: LiveShotOutcome[]) => shots.filter(shot => shot.lieAfter === "deep_rough").length;
  const meanLeave = (shots: LiveShotOutcome[]) => shots.reduce((sum, shot) =>
    sum + Math.hypot(shot.rest.x - 86, shot.rest.y - 46) * args.course.yardsPerTile, 0) / shots.length;
  for (const shot of chosenShots) {
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
  }
  expect(contacts(chosenShots)).toBeLessThanOrEqual(4);
  expect(deepRough(chosenShots)).toBeLessThanOrEqual(2);
  expect(contacts(formerShots) - contacts(chosenShots)).toBeGreaterThanOrEqual(20);
  expect(deepRough(formerShots) - deepRough(chosenShots)).toBeGreaterThanOrEqual(30);
  expect(meanLeave(chosenShots)).toBeLessThan(25);
  expect(meanLeave(chosenShots)).toBeLessThan(meanLeave(formerShots) - 10);
  expect(contacts(lateralShots)).toBe(0);
  expect(meanLeave(chosenShots)).toBeLessThan(meanLeave(lateralShots) - 40);

  const committed = resolveLiveShot({ ...input, intent: selected, holeId: args.hole.id!,
    shotNumber: 2, seed: selected.previewSeed! });
  expect(committed.rest).toEqual(selected.previewRest);
});

it("clears the trunk from the actual deep-rough leave when the approach does clip it", () => {
  const args = fixture();
  const from = { x: 93.383303, y: 41.105532 };
  const input = { ...args, from, lie: "rough", shotNumber: 1 };
  const intent: ShotIntent = { ...followUpIntent(input), club: "Sand Wedge", technique: "normal",
    target: args.hole.green!, power: 1.15, flightProfile: "high", style: "straight_run" };
  const clipped = resolveLiveShot({ ...input, intent, holeId: args.hole.id!, shotNumber: 2, seed: 3263985138 });
  expect(clipped.sharedOutcome?.collision.kind).toBe("obstacle");
  expect(clipped.lieAfter).toBe("deep_rough");

  const recovery = { ...args, from: clipped.rest, lie: clipped.lieAfter, shotNumber: 2,
    recentOutcomes: [clipped], obstacleRecoveryContext: true };
  const exit = followUpIntent(recovery);
  const samples = Array.from({ length: 40 }, (_, index) => resolveLiveShot({
    ...recovery, intent: exit, holeId: args.hole.id!, shotNumber: 3,
    seed: (3884518647 + Math.imul(index, 0x9e3779b9)) >>> 0,
  }));
  expect(samples.filter(shot => shot.sharedOutcome?.collision.kind === "obstacle")).toHaveLength(0);
  expect(samples.filter(shot => shot.lieAfter === "deep_rough").length).toBeLessThanOrEqual(4);
  expect(samples.every(shot => !shot.penaltyStrokes)).toBe(true);
  // A safe sideways stroke should still make meaningful progress.
  const pin = args.hole.green!;
  const meanLeave = samples.reduce((sum, shot) =>
    sum + Math.hypot(shot.rest.x - pin.x, shot.rest.y - pin.y) * args.course.yardsPerTile, 0) / samples.length;
  expect(meanLeave).toBeLessThan(25);
});
