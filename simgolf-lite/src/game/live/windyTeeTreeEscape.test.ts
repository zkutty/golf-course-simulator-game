import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import type { ShotIntent } from "./m47Types";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// A minimum-power wedge beside a crown needs room for crosswind dispersion.
const personality = { skill: .8450572847900912, consistency: .62,
  patience: .36350093703716996, spendPropensity: .6727086817193776,
  prefs: { difficulty: -.28218902215361596, scenery: .4565485299471766, price: -.1954120989982039 },
  pacePreference: .5858495569881053 };
const capabilities = createGolferCapabilities({ personality, seed: 2486382328 });

it("clears a tee crown without repeating stationary impacts in crosswind", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = { ...course.holes[14], tee: { x: 6, y: 47 } };
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: { kind: "clear", temperatureF: 62, windMph: 23, rainInches: 0,
      carryMultiplier: .96, dispersionMultiplier: 1.192, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 23, bearingDegrees: 359 } } });
  const base = { course, hole, holeId: hole.id!, snapshot, capabilities, personality };
  const drive: ShotIntent = { id: "drive", from: hole.tee!, target: { x: 60, y: 51 }, kind: "positional",
    club: "5 Iron", power: .98, technique: "normal", flightProfile: "standard", style: "straight_run",
    expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [] };
  const first = resolveLiveShot({ ...base, from: hole.tee!, lie: "tee", shotNumber: 1,
    intent: drive, seed: 231100798 });
  expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  const recovery = { ...base, from: first.rest, lie: first.lieAfter, shotNumber: 1,
    recentOutcomes: [first], obstacleRecoveryContext: true };
  const intent = followUpIntent(recovery);
  const second = resolveLiveShot({ ...recovery, shotNumber: 2, seed: 1960972320, intent });
  // These are independent realized strikes, beyond the planner's own samples.
  for (let index = 0; index < 8; index++) {
    const shot = resolveLiveShot({ ...recovery, shotNumber: 2,
      seed: (1960972320 + Math.imul(index, 0x9e3779b9)) >>> 0, intent });
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    expect(Math.hypot(shot.rest.x - first.rest.x, shot.rest.y - first.rest.y)).toBeGreaterThan(.6);
  }
  const returned = { ...base, from: second.rest, lie: second.lieAfter, shotNumber: 2,
    recentOutcomes: [first, second], obstacleRecoveryContext: false };
  const third = resolveLiveShot({ ...returned, shotNumber: 3, seed: 3447685878, intent: followUpIntent(returned) });
  expect(third.sharedOutcome?.collision.kind).toBe("none");
  expect(third.penaltyStrokes).toBe(0);
  expect(third.rest).toEqual(third.sharedOutcome?.physicalRest);
  expect(third.rest.x).toBeGreaterThan(second.rest.x + 10);
  expect(snapshot.obstacles).toEqual(course.obstacles);
});
