import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";
import type { ShotIntent } from "./m47Types";

it("finds an exit after penalty relief on a neighbouring wooded tee", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .7070000059530139, consistency: .7291323874890804, patience: .5532520443946123,
    spendPropensity: .5481378784961999, pacePreference: .7522827360033989,
    prefs: { difficulty: .4260255248099566, scenery: .3358536793477833, price: .07239992976188661 } };
  const capabilities = createGolferCapabilities({ personality, seed: 2536715185 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "clear", temperatureF: 59, windMph: 19, rainInches: 0,
      carryMultiplier: .97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 19, bearingDegrees: 186 } } });
  const approach = { x: 69.330145, y: 23.264208 };
  const hole = { ...course.holes[7], tee: approach };
  const args = { course, hole, snapshot, capabilities, personality, from: approach, lie: "fairway", shotNumber: 2 };
  // Retain the pre-merge physical approach that produced this relief lie.
  // Current strategy can choose a safer approach; this fixture exercises the
  // recovery after genuine penalty relief, independent of that upstream choice.
  const approachIntent: ShotIntent = {
    id: "hole-8-follow-2-up-12-26", kind: "approach", from: approach, target: { x: 12, y: 26 },
    club: "3 Wood", power: .913081586050009, technique: "punch", style: "punch", flightProfile: "low",
    expectedStrokes: 2.273, variance: .649, hazardRisk: .02, nextShotQuality: .514, facts: [],
  };
  const long = resolveLiveShot({ ...args, intent: approachIntent, holeId: hole.id!, shotNumber: 3, seed: 822619511 });
  expect(long.sharedOutcome?.ruling.penaltyKind).toBe("penalty_area");
  expect(long.lieAfter).toBe("tee");
  const next = { ...args, hole: { ...hole, tee: long.rest }, from: long.rest, lie: long.lieAfter,
    recentOutcomes: [long], shotNumber: 3 };
  const intent = followUpIntent(next);
  const exits = Array.from({ length: 32 }, (_, i) => resolveLiveShot({ ...next, intent, holeId: hole.id!,
    shotNumber: 4, seed: (2760703207 + Math.imul(i, 0x9e3779b9)) >>> 0 }));
  expect(exits[0].sharedOutcome?.collision.kind).toBe("none");
  expect(exits.filter(shot => shot.sharedOutcome?.collision.kind === "none" && shot.lieAfter !== "tee").length)
    .toBeGreaterThanOrEqual(30);
  expect(exits.filter(shot => shot.penaltyStrokes)).toHaveLength(0);
});

it("plays away from the shrub that stopped the pitch beside a tree", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  const personality = { skill: .6923893303005024, consistency: .7696414869092405, patience: .591590510327369,
    spendPropensity: .4879686801508069, pacePreference: .748212565947324,
    prefs: { difficulty: .37327923508360983, scenery: .2790174384042621, price: .1509507360123098 } };
  const capabilities = createGolferCapabilities({ personality, seed: 1133987093 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: { kind: "clear", temperatureF: 62, windMph: 23, rainInches: 0,
      carryMultiplier: .96, dispersionMultiplier: 1.192, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 23, bearingDegrees: 359 } } });
  const from = { x: 6, y: 5.257991 };
  const hole = { ...course.holes[1], tee: from };
  const args = { course, hole, holeId: hole.id!, snapshot, capabilities, personality, from, lie: "tee", shotNumber: 3 };
  const hit = resolveLiveShot({ ...args, intent: followUpIntent(args), shotNumber: 4, seed: 2193385995 });
  expect(hit.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "bush" });
  const next = { ...args, hole: { ...hole, tee: hit.rest }, from: hit.rest, lie: hit.lieAfter,
    obstacleRecoveryContext: true, recentOutcomes: [hit], shotNumber: 4 };
  const intent = followUpIntent(next);
  const result = resolveLiveShot({ ...next, intent, shotNumber: 5, seed: 2482345290 });
  expect(result.sharedOutcome?.collision.kind).toBe("none");
  expect(result.penaltyStrokes).toBe(0);
  expect(result.lieAfter).not.toBe("tee");
});
