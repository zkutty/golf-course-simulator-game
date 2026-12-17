import { expect, it } from "vitest";
import { createGolferCapabilities } from "./capabilities";
import type { ShotIntent } from "./m47Types";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// Original field, golfer 1, hole 17: a clean backward escape followed by
// a crown strike that the first three planning samples did not expose.
const personality = { skill: 0.6557468361360952, consistency: 0.7027155176550149,
  patience: 0.6612680834531783, spendPropensity: 0.5077413328550756,
  prefs: { difficulty: 0.45760108094662433, scenery: 0.34771799385547636, price: 0.06839357092976571 },
  pacePreference: 0.7729897854849697 };
const capabilities = createGolferCapabilities({ personality, seed: 1251430426 });

it("checks dispersed return strikes after a backward tee escape", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = { ...course.holes[16], tee: { x: 6, y: 53 } };
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true,
    weather: {kind: "clear", temperatureF: 58, windMph: 18, rainInches: 0,
      carryMultiplier: 0.9725, dispersionMultiplier: 1.1320000000000001, paceMultiplier: 1,
      environment: {version: 1, mode: "directional", speedMph: 18, bearingDegrees: 165}} });
  const initial = { course, hole, holeId: hole.id!, snapshot, capabilities, personality, from: hole.tee!, lie: "tee" };
  const drive: ShotIntent = { id: "drive", from: hole.tee!, target: { x: 60, y: 57 }, kind: "positional",
    club: "5 Iron", power: .98, technique: "normal", flightProfile: "standard", style: "straight_run",
    expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [] };
  const first = resolveLiveShot({ ...initial, shotNumber: 1, seed: 1342965795, intent: drive });
  expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  const recovery = { ...initial, from: first.rest, lie: first.lieAfter, shotNumber: 1,
    recentOutcomes: [first], obstacleRecoveryContext: true };
  const second = resolveLiveShot({ ...recovery, shotNumber: 2, seed: 343895990, intent: followUpIntent(recovery) });
  expect(second.rest).toEqual({x: 6.411065, y: 56.877094});
  expect(second.sharedOutcome?.collision.kind).toBe("none");
  const returned = { ...initial, from: second.rest, lie: second.lieAfter, shotNumber: 2,
    recentOutcomes: [first, second], obstacleRecoveryContext: false };
  const intent = followUpIntent(returned);
  expect(intent.facts).toContainEqual({ code: "context", detail: "escape:tree-return-clearance" });
  const third = resolveLiveShot({ ...returned, shotNumber: 3, seed: 2057968386, intent });
  expect(third.sharedOutcome?.collision.kind).toBe("none");
  expect(third.penaltyStrokes).toBe(0);
  expect(third.rest).toEqual(third.sharedOutcome?.physicalRest);
  expect(Math.hypot(third.rest.x - second.rest.x, third.rest.y - second.rest.y)).toBeGreaterThan(2);
  expect(snapshot.obstacles).toEqual(course.obstacles);
});
