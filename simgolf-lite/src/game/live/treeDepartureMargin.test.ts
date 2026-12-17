import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent, generateStrategicHolePlan } from "./strategicOptions";

// Recreate the original drives before varying each recovery strike.
const fixtures = [{
  tee: { x: 103, y: 8 }, hole: 2, seed: 1234652807, driveSeed: 3487483859, nextSeed: 3491233845,
  from: { x: 75.665939, y: 3.561739 },
  personality: { skill: .6227877616882325, consistency: .7630406951718033,
    patience: .5694108056463301, spendPropensity: .5165908736363053,
    prefs: { difficulty: .36346849482506516, scenery: .24330466302111745, price: .11794250804930925 },
    pacePreference: .708265908230096 },
  weather: { kind: "clear", temperatureF: 62, windMph: 19, rainInches: 0,
    carryMultiplier: .97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
    environment: { version: 1, mode: "directional", speedMph: 19, bearingDegrees: 318 } },
}, {
  tee: { x: 103, y: 56 }, hole: 18, seed: 1201097569, driveSeed: 1041161425, nextSeed: 575752008,
  from: { x: 100.15509, y: 55.848247 },
  personality: { skill: 0.8027117641549557, consistency: 0.72978002846241,
    patience: 0.6342585879936814, spendPropensity: 0.4809079972095788,
    prefs: { difficulty: 0.3902069989219308, scenery: 0.36644688006490467, price: 0.08212083283811808 },
    pacePreference: 0.8135473932512104 },
  weather: { kind: "clear", temperatureF: 60, windMph: 19, rainInches: 0,
    carryMultiplier: 0.97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
    environment: { version: 1, mode: "directional", speedMph: 19, bearingDegrees: 273 } },
}, {
  tee: { x: 103, y: 56 }, hole: 18, seed: 1184319950, driveSeed: 3296162590, nextSeed: 3121148599,
  from: { x: 100.201155, y: 55.972446 },
  personality: { skill: 0.713990274197422, consistency: 0.8594691762576501,
    patience: 0.7364280206461747, spendPropensity: 0.495175412495931,
    prefs: { difficulty: 0.5932231512914101, scenery: 0.17901973919322095, price: 0.2981757358709971 },
    pacePreference: 0.7490766362597544 },
  weather: { kind: "cloudy", temperatureF: 57, windMph: 16, rainInches: 0,
    carryMultiplier: 0.9775, dispersionMultiplier: 1.108, paceMultiplier: 1,
    environment: { version: 1, mode: "directional", speedMph: 16, bearingDegrees: 210 } },
}] as const;

it.each(fixtures)("clears a second crown on hole $hole for golfer $seed", fixture => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const capabilities = createGolferCapabilities({ personality: fixture.personality, seed: fixture.seed });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: fixture.weather });
  const hole = { ...course.holes[fixture.hole - 1], tee: fixture.tee };
  const from = fixture.from;
  const setup = { course, hole, snapshot, capabilities, personality: fixture.personality };
  const drive = generateStrategicHolePlan({ ...setup, par: 4 }).chosen;
  const first = resolveLiveShot({ ...setup, from: hole.tee, holeId: hole.id!,
    intent: drive, lie: "tee", shotNumber: 1, seed: fixture.driveSeed });
  expect(first.rest).toEqual(from);
  expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  const args = { ...setup, from,
    lie: "rough", shotNumber: 1, recentOutcomes: [first], obstacleRecoveryContext: true };
  const intent = followUpIntent(args);
  for (let sample = 0; sample < 96; sample++) {
    const seed = (fixture.nextSeed + Math.imul(sample, 0x9e3779b9)) >>> 0;
    const shot = resolveLiveShot({ ...args, holeId: hole.id!, shotNumber: 2, intent, seed });
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    if (fixture.hole === 2) {
      expect(shot.lieAfter).toBe("fairway");
      expect(Math.hypot(shot.rest.x - hole.green!.x, shot.rest.y - hole.green!.y))
        .toBeLessThan(Math.hypot(from.x - hole.green!.x, from.y - hole.green!.y) - 10);
    } else {
      expect(shot.lieAfter).not.toBe("sand");
    }
    expect(Math.hypot(shot.rest.x - from.x, shot.rest.y - from.y)).toBeGreaterThan(.6);
  }
});
