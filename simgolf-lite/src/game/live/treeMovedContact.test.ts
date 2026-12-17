import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";
import type { ShotIntent } from "./m47Types";

it("opens a clear grass lane after a moving canopy strike in rough", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  const hole = course.holes[3];
  const personality = { skill: .6557468361360952, consistency: .708074453305453,
    patience: .6612489362247288, spendPropensity: .5111261336319148,
    prefs: { difficulty: .4134937565587461, scenery: .26431019021198154, price: .11912296941503882 },
    pacePreference: .7046749518625438 };
  const capabilities = createGolferCapabilities({ personality, seed: 1251430426 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "clear", temperatureF: 59, windMph: 19, rainInches: 0,
      carryMultiplier: .97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 19, bearingDegrees: 186 } } });
  const from = { x: 103, y: 14 };
  const drive: ShotIntent = { id: "drive", from, target: { x: 49, y: 11 }, kind: "positional",
    club: "3 Wood", power: .98, technique: "normal", flightProfile: "standard", style: "straight_run",
    expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [] };
  const base = { course, hole, holeId: hole.id!, capabilities, snapshot, personality };
  const first = resolveLiveShot({ ...base, from, lie: "tee", shotNumber: 1, intent: drive, seed: 1975214067 });
  expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  expect(first.lieAfter).toBe("rough");
  expect(Math.hypot(first.rest.x - from.x, first.rest.y - from.y)).toBeGreaterThan(.4);
  const next = { ...base, from: first.rest, lie: first.lieAfter, shotNumber: 1,
    recentOutcomes: [first], obstacleRecoveryContext: true };
  const intent = followUpIntent(next);
  for (let index = 0; index < 24; index++) {
    const shot = resolveLiveShot({ ...next, shotNumber: 2, intent,
      seed: (3774707903 + Math.imul(index, 0x9e3779b9)) >>> 0 });
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.lieAfter).not.toBe("sand");
    expect(Math.hypot(shot.rest.x - first.rest.x, shot.rest.y - first.rest.y)).toBeGreaterThan(.4);
  }
});
