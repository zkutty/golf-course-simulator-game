import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";
import type { ShotIntent } from "./m47Types";

it("finds a tee escape that misses the second trunk in a windy stand of trees", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = { ...course.holes[16], tee: { x: 6, y: 53 } };
  const personality = {
    skill: .6557468361360952, consistency: .7346904654055834, patience: .5801950953528285,
    spendPropensity: .4852531909197569, pacePreference: .7280573288723826,
    prefs: { difficulty: .40811546191573145, scenery: .29181318985298277, price: .021067174039781103 },
  };
  const capabilities = createGolferCapabilities({ personality, seed: 1251430426 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: { kind: "cloudy", temperatureF: 57, windMph: 14, rainInches: 0,
      carryMultiplier: .9825, dispersionMultiplier: 1.084, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 14, bearingDegrees: 223 } } });
  const base = { course, hole, holeId: hole.id!, capabilities, snapshot, personality };
  const drive: ShotIntent = {
    id: "drive", from: hole.tee, target: { x: 60, y: 57 }, kind: "positional",
    club: "5 Iron", power: .98, technique: "normal", flightProfile: "standard", style: "straight_run",
    expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [],
  };
  const first = resolveLiveShot({ ...base, from: hole.tee, lie: "tee", shotNumber: 1, seed: 3665654400, intent: drive });
  expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  expect(first.lieAfter).toBe("tee");
  const recovery = { ...base, from: first.rest, lie: first.lieAfter, shotNumber: 1,
    recentOutcomes: [first], obstacleRecoveryContext: true };
  const intent = followUpIntent(recovery);
  for (let i = 0; i < 32; i++) {
    const shot = resolveLiveShot({ ...recovery, shotNumber: 2, intent,
      seed: (3105548833 + Math.imul(i, 0x9e3779b9)) >>> 0 });
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.penaltyStrokes).toBe(0);
    expect(Math.hypot(shot.rest.x - first.rest.x, shot.rest.y - first.rest.y)).toBeGreaterThan(.4);
  }
});
