import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { createGolferCapabilities } from "./capabilities";
import { followUpIntent, generateStrategicHolePlan } from "./strategicOptions";

// Reproduce the original tree strike and, where applicable, the chip
// out of trouble. Use separate seeds to test the next decision.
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
    number: 18, returnSeed: 3765046899, golferSeed: 2519937566, driveSeed: 341019313, chipSeed: null,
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
  {
    number: 4, longReturn: true, golferSeed: 1251430426, driveSeed: 4287252519, chipSeed: 564342278,
    strikeSeed: 1748038330, from: {x: 101.212435, y: 12.44489},
    personality: {skill: 0.6557468361360952, consistency: 0.7027155176550149, patience: 0.6612680834531783,
      spendPropensity: 0.5077413328550756,
      prefs: {difficulty: 0.45760108094662433, scenery: 0.34771799385547636, price: 0.06839357092976571},
      pacePreference: 0.7729897854849697},
    weather: {kind: "clear", temperatureF: 58, windMph: 18, rainInches: 0,
      carryMultiplier: 0.9725, dispersionMultiplier: 1.1320000000000001, paceMultiplier: 1,
      environment: {version: 1, mode: "directional", speedMph: 18, bearingDegrees: 165}},
  },
  {
    number: 8, longReturn: true, golferSeed: 1201097569, driveSeed: 2546913159, chipSeed: 1445206672,
    strikeSeed: 2016348029, from: {x: 102.080941, y: 25.250877},
    personality: {skill: 0.8027117641549557, consistency: 0.7792320633679628, patience: 0.6463589650765061,
      spendPropensity: 0.5273416125401854,
      prefs: {difficulty: 0.3680874349921942, scenery: 0.3593161426857114, price: 0.15505413368344306},
      pacePreference: 0.6780677042528986},
    weather: {kind: "clear", temperatureF: 63, windMph: 21, rainInches: 0,
      carryMultiplier: 0.965, dispersionMultiplier: 1.168, paceMultiplier: 1,
      environment: {version: 1, mode: "directional", speedMph: 21, bearingDegrees: 277}},
  },
  {
    number: 12, longReturn: true, golferSeed: 2486382328, driveSeed: 2002855656, chipSeed: 1695359552,
    strikeSeed: 3706912481, from: {x: 102.267494, y: 36.220409},
    personality: {skill: 0.8450572847900912, consistency: 0.62, patience: 0.29893333275802436,
      spendPropensity: 0.6997221951466053,
      prefs: {difficulty: -0.3844212150480598, scenery: 0.45111902213655414, price: -0.0856832212302834},
      pacePreference: 0.5726687445770949},
    weather: {kind: "rain", temperatureF: 54, windMph: 11, rainInches: 0.14,
      carryMultiplier: 0.9602999999999999, dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: {version: 1, mode: "directional", speedMph: 11, bearingDegrees: 122}},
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
  if ("returnSeed" in fixture) {
    // A clean escape is only useful if the next swing gets out of the grove.
    const chip = resolveLiveShot({ ...args, intent, seed: fixture.strikeSeed, shotNumber: 2 });
    const next = { ...setup, from: chip.rest, lie: chip.lieAfter, recentOutcomes: [first, chip] };
    const swing = followUpIntent({ ...next, shotNumber: 2 });
    const back = resolveLiveShot({ ...next, intent: swing, seed: fixture.returnSeed, shotNumber: 3 });
    expect(back.sharedOutcome?.collision.kind).toBe("none");
    expect(back.lieAfter).toBe("fairway");
    expect(back.carryYards).toBeGreaterThan(30);
  }
  for (let i = 0; i < 96; i++) {
    const seed = (fixture.strikeSeed + Math.imul(i, 0x9e3779b9)) >>> 0;
    const shot = resolveLiveShot({ ...args, intent, seed, shotNumber: recentOutcomes.length + 1 });
    if ("longReturn" in fixture) {
      // A distant ground bounce is fine. A second tree hit or a short
      // rebound near the launch is not a playable way back to the fairway.
      expect(shot.sharedOutcome?.collision.kind).not.toBe("obstacle");
      const distanceToPin = (p: typeof shot.rest) => Math.hypot(p.x - hole.green!.x, p.y - hole.green!.y);
      expect((distanceToPin(last.rest) - distanceToPin(shot.rest)) * snapshot.yardsPerTile).toBeGreaterThan(20);
    } else {
      expect(shot.sharedOutcome?.collision.kind).toBe("none");
    }
    expect(shot.penaltyStrokes).toBe(0);
    expect(Math.hypot(shot.rest.x - last.rest.x, shot.rest.y - last.rest.y)).toBeGreaterThan(.4);
  }
});
