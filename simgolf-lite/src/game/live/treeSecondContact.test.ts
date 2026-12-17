import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import type { ShotIntent } from "./m47Types";
import { followUpIntent } from "./strategicOptions";

it("leaves a clear return after the first moving tee trunk impact", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = { ...course.holes[2], tee: { x: 6, y: 11 } };
  const personality = { skill: .6227877616882325, consistency: .753556676376611,
    patience: .6022410110011697, spendPropensity: .5384862340241671,
    prefs: { difficulty: .3701377283781767, scenery: .3253069089539349, price: .0407568184286356 },
    pacePreference: .741039490737021 };
  const capabilities = createGolferCapabilities({ personality, seed: 1234652807 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "rain", temperatureF: 54, windMph: 11, rainInches: .14,
      carryMultiplier: .9602999999999999, dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 122 } } });
  const drive: ShotIntent = { id: "drive", from: hole.tee!, target: { x: 60, y: 14 }, kind: "positional",
    club: "5 Iron", power: .98, technique: "normal", flightProfile: "standard", style: "straight_run",
    expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [] };
  const base = { course, hole, holeId: hole.id!, capabilities, snapshot, personality };
  const first = resolveLiveShot({ ...base, from: hole.tee!, lie: "tee", shotNumber: 1, intent: drive, seed: 1971985726 });
  expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  expect(first.lieAfter).toBe("tee");
  expect(Math.hypot(first.rest.x - first.from.x, first.rest.y - first.from.y)).toBeGreaterThan(.4);
  const next = { ...base, from: first.rest, lie: first.lieAfter, shotNumber: 1,
    recentOutcomes: [first], obstacleRecoveryContext: true };
  const second = resolveLiveShot({ ...next, shotNumber: 2, seed: 3988003052, intent: followUpIntent(next) });
  const returned = { ...base, from: second.rest, lie: second.lieAfter, shotNumber: 2,
    recentOutcomes: [first, second], obstacleRecoveryContext: false };
  const third = resolveLiveShot({ ...returned, shotNumber: 3, seed: 919143740, intent: followUpIntent(returned) });
  for (const shot of [second, third]) {
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
  }
  expect(third.lieAfter).toBe("fairway");
});
