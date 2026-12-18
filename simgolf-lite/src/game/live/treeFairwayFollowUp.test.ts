import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("keeps a long fairway follow-up clear of the next grove after returning from a tee escape", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .6557468361360952, consistency: .7027155176550149,
    patience: .6612680834531783, spendPropensity: .5077413328550756,
    prefs: { difficulty: .45760108094662433, scenery: .34771799385547636, price: .06839357092976571 },
    pacePreference: .7729897854849697 };
  const capabilities = createGolferCapabilities({ personality, seed: 1251430426 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "clear", temperatureF: 58, windMph: 18, rainInches: 0,
      carryMultiplier: .9725, dispersionMultiplier: 1.1320000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 18, bearingDegrees: 165 } } });
  const from = { x: 28.525664, y: 55.616437 };
  const hole = { ...course.holes[16], tee: from };
  const args = { course, hole, snapshot, personality, capabilities, from, lie: "fairway", shotNumber: 3,
    recentOutcomes: [{ from: { x: 6.863479, y: 57.017786 }, rest: from }] };
  const intent = followUpIntent(args);
  for (const seed of [751863661, 2825534218, 3138710563]) {
    const shot = resolveLiveShot({ ...args, holeId: hole.id!, shotNumber: 4, intent, seed });
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    expect(shot.rest.x).toBeGreaterThan(65);
    expect(shot.lieAfter).toBe("fairway");
  }
});

it("opens a rough escape lane after a tee shot strikes a crown outside the trunk", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .6591760421404615, consistency: .6981526067666709,
    patience: .6250344670563935, spendPropensity: .5575340914912522,
    prefs: { difficulty: .39719979699701075, scenery: .3277785240486264, price: .028474293649196625 },
    pacePreference: .7616077304445207 };
  const capabilities = createGolferCapabilities({ personality, seed: 1217875188 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "clear", temperatureF: 58, windMph: 18, rainInches: 0,
      carryMultiplier: .9725, dispersionMultiplier: 1.1320000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 18, bearingDegrees: 165 } } });
  const hole = { ...course.holes[3], tee: { x: 103, y: 14 } };
  const first = resolveLiveShot({ snapshot, capabilities, holeId: hole.id!, from: hole.tee,
    lie: "tee", shotNumber: 1, seed: 3772339757, intent: {
      id: "drive", from: hole.tee, target: { x: 49, y: 11 }, kind: "positional", club: "3 Wood",
      power: .98, technique: "normal", flightProfile: "standard", style: "straight_run",
      expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [],
    } });
  expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  expect(first.lieAfter).toBe("rough");
  // Recorded rest of this golfer's tournament tee contact. Preserve the
  // realized launch context independently of future tee power selection.
  const from = { x: 100.201567, y: 13.928485 };
  const recorded = { ...first, rest: from, sharedOutcome: { ...first.sharedOutcome!,
    collision: { kind: "obstacle" as const, obstacleType: "tree" as const, point: from,
      distanceFromStartYards: 8.39804, clearance: { point: from, pathHeightYards: 8.6704,
        requiredHeightYards: 13, clearanceYards: -4.3296, obstacleType: "tree" as const, relationship: "through" as const } } } };
  const args = { course, hole: { ...hole, tee: from }, snapshot, personality, capabilities, from, lie: "rough",
    shotNumber: 1, recentOutcomes: [recorded], obstacleRecoveryContext: true };
  const shot = resolveLiveShot({ ...args, holeId: hole.id!, intent: followUpIntent(args), shotNumber: 2, seed: 1392177243 });
  expect(shot.sharedOutcome?.collision.kind).toBe("none");
  expect(shot.penaltyStrokes).toBe(0);
  expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
  expect(Math.hypot(shot.rest.x - from.x, shot.rest.y - from.y)).toBeGreaterThan(1);
});

it("allows for the spread of a long iron near the far edge of a grove", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .713990274197422, consistency: .8774954097718001,
    patience: .7270833769689004, spendPropensity: .5122677929575244,
    prefs: { difficulty: .5625593710069855, scenery: .21889437895268204, price: .29209471963346 },
    pacePreference: .7992094289138912 };
  const capabilities = createGolferCapabilities({ personality, seed: 1184319950 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "clear", temperatureF: 59, windMph: 19, rainInches: 0,
      carryMultiplier: .97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 19, bearingDegrees: 186 } } });
  const from = { x: 22.591393, y: 54.483183 };
  const hole = { ...course.holes[16], tee: from };
  const args = { course, hole, snapshot, personality, capabilities, from, lie: "fairway", shotNumber: 3,
    recentOutcomes: [{ from: { x: 5.12484, y: 54.69285 }, rest: from }] };
  const intent = followUpIntent(args);
  for (let i = 0; i < 17; i++) {
    const seed = (676082893 + Math.imul(i, 0x9e3779b9)) >>> 0;
    const shot = resolveLiveShot({ ...args, holeId: hole.id!, intent, seed, shotNumber: 4 });
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.lieAfter).not.toBe("sand");
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    expect(shot.rest.x).toBeGreaterThan(65);
  }
});

it("checks for water beyond the trunk before taking a sideways chip", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .8738214517617598, consistency: .899453969039023,
    patience: .6981143338481585, spendPropensity: .49292362332344053,
    prefs: { difficulty: .6151010055219134, scenery: .219673407971859, price: .29129528255512316 },
    pacePreference: .8116807174061734 };
  const capabilities = createGolferCapabilities({ personality, seed: 1150764712 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "cloudy", temperatureF: 57, windMph: 16, rainInches: 0,
      carryMultiplier: .9775, dispersionMultiplier: 1.108, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 16, bearingDegrees: 210 } } });
  const from = { x: 100.205528, y: 7.972408 };
  const hole = { ...course.holes[1], tee: { x: 103, y: 8 } };
  const args = { course, hole, snapshot, personality, capabilities, from, lie: "rough", shotNumber: 1,
    obstacleRecoveryContext: true, recentOutcomes: [{ from: hole.tee, rest: from, lieBefore: "tee" as const,
      sharedOutcome: { collision: { kind: "obstacle", obstacleType: "tree", point: from } } as
        NonNullable<ReturnType<typeof resolveLiveShot>["sharedOutcome"]> }] };
  const intent = followUpIntent(args);
  for (let seed = 1; seed <= 24; seed++) {
    const shot = resolveLiveShot({ ...args, holeId: hole.id!, intent, seed, shotNumber: 2 });
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(Math.hypot(shot.rest.x - from.x, shot.rest.y - from.y)).toBeGreaterThan(1);
  }
});
