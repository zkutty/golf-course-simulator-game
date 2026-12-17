import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { createGolferCapabilities } from "./capabilities";
import { followUpIntent, generateStrategicHolePlan } from "./strategicOptions";

// Reproduce the original tree strike and, on 6, the clean chip beside
// the bunker. Use separate seeds to test the next decision.
const cases = [
  {
    number: 14, golferSeed: 1184319950, driveSeed: 265113706, chipSeed: null,
    strikeSeed: 1971640590, from: {x: 100.157442, y: 43.824976},
    personality: {skill: 0.713990274197422, consistency: 0.877689511453112, patience: 0.7381747772420446,
      spendPropensity: 0.5042265419165294,
      prefs: {difficulty: 0.6587424519409736, scenery: 0.1901534094537298, price: 0.32774617582559584},
      pacePreference: 0.7609779281169174},
    weather: {kind: "cloudy", temperatureF: 58, windMph: 15, rainInches: 0,
      carryMultiplier: 0.98, dispersionMultiplier: 1.096, paceMultiplier: 1,
      environment: {version: 1, mode: "directional", speedMph: 15, bearingDegrees: 246}},
  },
  {
    number: 18, golferSeed: 2519937566, driveSeed: 341019313, chipSeed: null,
    strikeSeed: 1367478396, from: {x: 100.155375, y: 55.863168},
    personality: {skill: 0.8014406018843874, consistency: 0.908746578929325, patience: 0.660579098748664,
      spendPropensity: 0.5506601910417279,
      prefs: {difficulty: 0.560334514391919, scenery: 0.16545310601592064, price: 0.2652916258201003},
      pacePreference: 0.8200547976046799},
    weather: {kind: "cloudy", temperatureF: 57, windMph: 13, rainInches: 0,
      carryMultiplier: 0.985, dispersionMultiplier: 1.072, paceMultiplier: 1,
      environment: {version: 1, mode: "directional", speedMph: 13, bearingDegrees: 211}},
  },
  {
    number: 6, golferSeed: 1167542331, driveSeed: 2119933405, chipSeed: 4205988493,
    strikeSeed: 2917282945, from: {x: 103.229986, y: 18.688615},
    personality: {skill: 0.6253076086193323, consistency: 0.793308158479631, patience: 0.5658184474520385,
      spendPropensity: 0.4909519453532994,
      prefs: {difficulty: 0.4693490721844137, scenery: 0.28866982478648423, price: 0.17955075576901436},
      pacePreference: 0.7363287610001862},
    weather: {kind: "cloudy", temperatureF: 58, windMph: 15, rainInches: 0,
      carryMultiplier: 0.98, dispersionMultiplier: 1.096, paceMultiplier: 1,
      environment: {version: 1, mode: "directional", speedMph: 15, bearingDegrees: 246}},
  },
] as const;

it.each(cases)("keeps the recovery on $number clear across independent strikes", fixture => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const layout = course.holes[fixture.number - 1];
  const hole = { ...layout, tee: layout.teeBoxes!.championship! };
  const personality = fixture.personality;
  const capabilities = createGolferCapabilities({ personality, seed: fixture.golferSeed });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: fixture.weather });
  const setup = { course, hole, capabilities, personality, snapshot, holeId: hole.id! };
  const drive = generateStrategicHolePlan({ ...setup, par: 4 }).chosen;
  const first = resolveLiveShot({ ...setup, from: hole.tee, lie: "tee", shotNumber: 1,
    intent: drive, seed: fixture.driveSeed });
  expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  const recentOutcomes = [first];
  if (fixture.chipSeed !== null) {
    const next = { ...setup, from: first.rest, lie: first.lieAfter, recentOutcomes, obstacleRecoveryContext: true };
    const escape = resolveLiveShot({ ...next, intent: followUpIntent({ ...next, shotNumber: 1 }),
      shotNumber: 2, seed: fixture.chipSeed });
    expect(escape.sharedOutcome?.collision.kind).toBe("none");
    recentOutcomes.push(escape);
  }
  const last = recentOutcomes.at(-1)!;
  expect(last.rest).toEqual(fixture.from);
  expect(last.lieAfter).toBe("rough");
  const args = { ...setup, from: last.rest, lie: last.lieAfter, recentOutcomes,
    obstacleRecoveryContext: recentOutcomes.length === 1 };
  const intent = followUpIntent({ ...args, shotNumber: recentOutcomes.length });
  for (let i = 0; i < 96; i++) {
    const seed = (fixture.strikeSeed + Math.imul(i, 0x9e3779b9)) >>> 0;
    const shot = resolveLiveShot({ ...args, intent, seed, shotNumber: recentOutcomes.length + 1 });
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.penaltyStrokes).toBe(0);
    expect(Math.hypot(shot.rest.x - last.rest.x, shot.rest.y - last.rest.y)).toBeGreaterThan(.4);
  }
});
