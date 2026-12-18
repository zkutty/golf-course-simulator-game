import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent, generateStrategicHolePlan } from "./strategicOptions";

it("takes a legal side exit before driving into a wooded tee bank", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = { ...course.holes[10], tee: { x: 6, y: 35 } };
  const personality = { skill: .6227877616882325, consistency: .7786152444966138,
    patience: .5940644226782024, spendPropensity: .4812401728145778,
    prefs: { difficulty: .4313107451982796, scenery: .263832012526691, price: .07007286299020052 },
    pacePreference: .8370348679833114 };
  const capabilities = createGolferCapabilities({ personality, seed: 1234652807 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "cloudy", temperatureF: 57, windMph: 14, rainInches: 0,
      carryMultiplier: .9825, dispersionMultiplier: 1.084, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 14, bearingDegrees: 223 } } });
  const args = { course, hole, snapshot, capabilities, personality, par: 3 };
  const play = (intent: ReturnType<typeof generateStrategicHolePlan>["chosen"], seed: number) =>
    resolveLiveShot({ snapshot, capabilities, holeId: hole.id!, shotNumber: 1, from: hole.tee, lie: "tee", intent, seed });
  const original = generateStrategicHolePlan({ ...args, includeSelectedPreview: false }).chosen;
  const plan = generateStrategicHolePlan(args);
  expect(plan.rejected.some(option => option.intentId === original.id)).toBe(true);
  expect(plan.chosen.club).not.toBe("Chip");
  for (const seed of [2515003498, 104, 1471, 8552]) {
    expect(play(original, seed).sharedOutcome?.collision.kind).toBe("terrain");
    const exit = play(plan.chosen, seed);
    expect(exit.penaltyStrokes).toBe(0);
    expect(exit.sharedOutcome?.collision.kind).toBe("none");
    expect(Math.hypot(exit.rest.x - hole.tee.x, exit.rest.y - hole.tee.y)).toBeGreaterThan(.4);
  }
});

it("opens a fairway lane without removing the tree on a championship tee", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = { ...course.holes[15], tee: { x: 103, y: 50 } };
  const personality = { skill: .6557468361360952, consistency: .7062524992413819,
    patience: .6009328502975404, spendPropensity: .42493885684758426,
    prefs: { difficulty: .29539082763716584, scenery: .33806578485295175, price: .1092040614411235 },
    pacePreference: .6522565648332238 };
  const capabilities = createGolferCapabilities({ personality, seed: 1251430426 });
  const weather = { kind: "rain" as const, temperatureF: 54, windMph: 11, rainInches: .14,
    carryMultiplier: .9602999999999999, dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
    environment: { version: 1 as const, mode: "directional" as const, speedMph: 11, bearingDegrees: 122 } };
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A",
    capabilities, modernShotModel: true, weather });
  const args = { course, hole, personality, capabilities, snapshot, par: 3 };
  const play = (intent: ReturnType<typeof generateStrategicHolePlan>["chosen"], seed: number) =>
    resolveLiveShot({ snapshot, capabilities, holeId: hole.id!, shotNumber: 1, from: hole.tee, lie: "tee", intent, seed });
  const original = generateStrategicHolePlan({ ...args, includeSelectedPreview: false }).chosen;
  const drive = play(original, 2755796042);
  expect(drive.sharedOutcome?.collision.kind).toBe("terrain");
  expect(Math.abs(drive.rest.x - hole.tee.x)).toBeLessThan(.1);
  const plan = generateStrategicHolePlan(args);
  expect(plan.rejected.some(option => option.intentId === original.id)).toBe(true);
  for (const seed of [2755796042, 1471, 8552, 349218]) {
    const escape = play(plan.chosen, seed);
    expect(escape.penaltyStrokes).toBe(0);
    expect(escape.sharedOutcome?.collision.kind).toBe("none");
    expect(escape.lieAfter).toBe("fairway");
    expect(escape.rest.x).toBeLessThan(hole.tee.x - 6);
    expect(escape.rest).toEqual(escape.sharedOutcome?.physicalRest);
  }
  expect(snapshot.obstacles).toContainEqual({ ...hole.tee, type: "tree" });
});

it("clears a wooded bank when short terrain and trunk strikes alternate", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = { ...course.holes[8], tee: { x: 6, y: 29 } };
  const personality = { skill: .6923893303005024, consistency: .7032618901319801,
    patience: .5493772523850202, spendPropensity: .5272511296533048,
    prefs: { difficulty: .3442464587464929, scenery: .3566348945721984, price: .0745708928257227 },
    pacePreference: .7738478896394372 };
  const capabilities = createGolferCapabilities({ personality, seed: 1133987093 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "rain", temperatureF: 54, windMph: 11, rainInches: .14,
      carryMultiplier: .9602999999999999, dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 122 } } });
  const args = { course, hole, snapshot, capabilities, personality, par: 3 };
  const original = generateStrategicHolePlan({ ...args, includeSelectedPreview: false }).chosen;
  const plan = generateStrategicHolePlan(args);
  const play = (intent: typeof plan.chosen, seed: number) => resolveLiveShot({ ...args,
    holeId: hole.id!, shotNumber: 1, from: hole.tee, lie: "tee", intent, seed });
  expect(play(original, 1).sharedOutcome?.collision.kind).toBe("obstacle");
  expect(play(original, 2).sharedOutcome?.collision.kind).toBe("terrain");
  expect(plan.chosen.id).not.toBe(original.id);
  for (const seed of [1, 2, 3, 4, 5, 1471, 8552]) {
    const exit = play(plan.chosen, seed);
    expect(exit.sharedOutcome?.collision.kind).toBe("none");
    expect(exit.penaltyStrokes).toBe(0);
    expect(exit.lieAfter).toBe("fairway");
    const next = followUpIntent({ ...args, from: exit.rest, lie: exit.lieAfter,
      shotNumber: 1, recentOutcomes: [exit] });
    const onward = resolveLiveShot({ ...args, holeId: hole.id!, shotNumber: 2,
      from: exit.rest, lie: exit.lieAfter, intent: next, seed });
    expect(onward.sharedOutcome?.collision.kind).toBe("none");
    expect(onward.penaltyStrokes).toBe(0);
    expect(Math.hypot(onward.rest.x - hole.green!.x, onward.rest.y - hole.green!.y))
      .toBeLessThan(Math.hypot(exit.rest.x - hole.green!.x, exit.rest.y - hole.green!.y));
  }
});

it("keeps a wider launch margin when a low wedge can brush the uphill tee", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = { ...course.holes[10], tee: { x: 6, y: 35 } };
  const personality = { skill: .713990274197422, consistency: .877689511453112,
    patience: .7381747772420446, spendPropensity: .5042265419165294,
    prefs: { difficulty: .6587424519409736, scenery: .1901534094537298, price: .32774617582559584 },
    pacePreference: .7609779281169174 };
  const capabilities = createGolferCapabilities({ personality, seed: 1184319950 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "cloudy", temperatureF: 58, windMph: 15, rainInches: 0,
      carryMultiplier: .98, dispersionMultiplier: 1.096, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 15, bearingDegrees: 246 } } });
  const intent = generateStrategicHolePlan({ course, hole, par: 3, capabilities, personality, snapshot }).chosen;
  const strikes = Array.from({ length: 64 }, (_, i) => resolveLiveShot({
    snapshot, capabilities, holeId: hole.id!, from: hole.tee, lie: "tee", shotNumber: 1, intent,
    seed: (1284348127 + Math.imul(i, 0x9e3779b9)) >>> 0,
  }));
  expect(strikes[0].lieAfter).toBe("fairway");
  expect(strikes[0].carryYards).toBeGreaterThan(30);
  expect(strikes.filter(shot => shot.sharedOutcome?.collision.kind === "none")).toHaveLength(64);
});
