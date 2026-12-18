import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { createGolferCapabilities } from "./capabilities";
import { followUpIntent } from "./strategicOptions";

// Recorded clean departures beside a crown. Validation strikes below are
// independent of the tournament strike and the planner's screening seeds.
const ruling = {
  status: "in_play", penaltyKind: "none", penaltyStrokes: 0, penaltyComponentId: null,
  penaltyAreaClassification: null, referencePoint: null, crossingPoint: null,
} as const;

const breezy = {
  kind: "clear", temperatureF: 60, windMph: 17, rainInches: 0, carryMultiplier: 0.975,
  dispersionMultiplier: 1.12, paceMultiplier: 1,
  environment: { version: 1, mode: "directional", speedMph: 17, bearingDegrees: 296 },
} as const;
const cloudy = {
  kind: "cloudy", temperatureF: 59, windMph: 16, rainInches: 0, carryMultiplier: 0.9775,
  dispersionMultiplier: 1.108, paceMultiplier: 1,
  environment: { version: 1, mode: "directional", speedMph: 16, bearingDegrees: 162 },
} as const;
const quinn = { seed: 2536715185, personality: {
  skill: 0.7070000059530139, consistency: 0.7624832514673472, patience: 0.5553428218699992,
  spendPropensity: 0.545303089749068,
  prefs: { difficulty: 0.4698658995702863, scenery: 0.39878725143149496, price: 0.09231451323255897 },
  pacePreference: 0.7909770407341421,
} };
const morganT = { seed: 1251430426, personality: {
  skill: 0.6557468361360952, consistency: 0.6618800449930131, patience: 0.6438730067946017,
  spendPropensity: 0.45490368647500873,
  prefs: { difficulty: 0.43725099151954055, scenery: 0.28217090990394356, price: 0.13209134437143805 },
  pacePreference: 0.745237749516964,
} };
const morganA = { seed: 1201097569, personality: {
  skill: 0.8027117641549557, consistency: 0.7277083894610406, patience: 0.6121793664246797,
  spendPropensity: 0.5084799201227724,
  prefs: { difficulty: 0.3693322584591806, scenery: 0.2358295802399516, price: 0.16408863110467792 },
  pacePreference: 0.7525487030111253,
} };

const fixtures = [
  {
    player: quinn, weather: breezy, hole: 18, shotNumber: 2, maxLeave: 45,
    history: [
      {
        from: { x: 103, y: 56 }, rest: { x: 100.155878, y: 55.855262 }, aim: { x: 49, y: 53 }, club: "Driver",
        lieBefore: "tee", lieAfter: "rough", penaltyStrokes: 0,
        sharedOutcome: { ruling, collision: { kind: "obstacle", point: { x: 100.155878, y: 55.855262 }, obstacleType: "tree" } },
      },
      {
        from: { x: 100.155878, y: 55.855262 }, rest: { x: 101.876199, y: 56.824142 },
        aim: { x: 100.883, y: 56.189 }, club: "Chip", lieBefore: "rough", lieAfter: "rough",
        penaltyStrokes: 0,
        sharedOutcome: { ruling, collision: { kind: "none" } },
      },
    ],
  },
  {
    player: quinn, weather: breezy, hole: 18, shotNumber: 5, maxLeave: 45,
    history: [
      {
        from: { x: 95.186634, y: 57.131333 }, rest: { x: 86.190386, y: 57.123183 }, aim: { x: 10, y: 56 },
        club: "Driver", lieBefore: "fairway", lieAfter: "fairway", penaltyStrokes: 0,
        sharedOutcome: { ruling, collision: { kind: "obstacle", point: { x: 86.190386, y: 57.123183 }, obstacleType: "tree" } },
      },
      {
        from: { x: 86.190386, y: 57.123183 }, rest: { x: 65.27986, y: 56.262005 }, aim: { x: 67, y: 56 },
        club: "Pitching Wedge", lieBefore: "fairway", lieAfter: "fairway", penaltyStrokes: 0,
        sharedOutcome: { ruling, collision: { kind: "none" } },
      },
    ],
  },
  {
    player: morganT, weather: cloudy, hole: 8, shotNumber: 2, maxLeave: 88,
    history: [
      {
        from: { x: 103, y: 26 }, rest: { x: 100.155715, y: 25.849802 }, aim: { x: 49, y: 23 }, club: "3 Wood",
        lieBefore: "tee", lieAfter: "rough", penaltyStrokes: 0,
        sharedOutcome: { ruling, collision: { kind: "obstacle", point: { x: 100.155715, y: 25.849802 }, obstacleType: "tree", distanceFromStartYards: 8.544744, clearance: { point: { x: 100.155715, y: 25.849802 }, pathHeightYards: 6.660426, requiredHeightYards: 8, clearanceYards: -1.339574, obstacleType: "tree", relationship: "through" } } },
      },
      {
        from: { x: 100.155715, y: 25.849802 }, rest: { x: 103.266613, y: 24.71269 },
        aim: { x: 102.017, y: 25.118 }, club: "Chip", lieBefore: "rough", lieAfter: "rough",
        penaltyStrokes: 0,
        sharedOutcome: { ruling, collision: { kind: "none" } },
      },
    ],
  },
  {
    player: morganA, weather: cloudy, hole: 12, shotNumber: 2, maxLeave: 95,
    history: [
      {
        from: { x: 103, y: 38 }, rest: { x: 100.223144, y: 37.965555 }, aim: { x: 49, y: 36 }, club: "5 Iron",
        lieBefore: "tee", lieAfter: "rough", penaltyStrokes: 0,
        sharedOutcome: { ruling, collision: { kind: "obstacle", point: { x: 100.223144, y: 37.965555 }, obstacleType: "tree", distanceFromStartYards: 8.331212, clearance: { point: { x: 100.223144, y: 37.965555 }, pathHeightYards: 11.157235, requiredHeightYards: 13, clearanceYards: -1.842765, obstacleType: "tree", relationship: "through" } } },
      },
      {
        from: { x: 100.223144, y: 37.965555 }, rest: { x: 102.412411, y: 38.030211 },
        aim: { x: 101.014, y: 37.844 }, club: "Chip", lieBefore: "rough", lieAfter: "rough",
        penaltyStrokes: 0,
        sharedOutcome: { ruling, collision: { kind: "none" } },
      },
    ],
  },
] as const;

it.each(fixtures)("avoids another tree after a clean escape on $hole, following stroke $shotNumber", (fixture) => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const { personality, seed } = fixture.player;
  const capabilities = createGolferCapabilities({ personality, seed });
  const last = fixture.history[1];
  const snapshot = liveCourseSnapshot({ course, capabilities, weather: fixture.weather,
    modernShotModel: true, teeSet: "championship", pinRotation: "A" });
  const hole = course.holes[fixture.hole - 1];
  const args = { course, hole, snapshot, personality, capabilities, from: last.rest,
    lie: last.lieAfter, shotNumber: fixture.shotNumber,
    recentOutcomes: fixture.history as unknown as Parameters<typeof followUpIntent>[0]["recentOutcomes"] };
  const intent = followUpIntent(args);
  let contacts = 0, totalLeave = 0;
  for (let index = 0; index < 32; index++) {
    const seed = (0x27f18a5d + Math.imul(index, 0x9e3779b9)) >>> 0;
    const shot = resolveLiveShot({ ...args, holeId: hole.id!, intent, shotNumber: fixture.shotNumber + 1, seed });
    contacts += Number(shot.sharedOutcome?.collision.kind === "obstacle");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.lieAfter).not.toBe("sand");
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    totalLeave += Math.hypot(shot.rest.x - hole.green!.x, shot.rest.y - hole.green!.y);
  }
  expect(contacts).toBe(0);
  expect(totalLeave / 32).toBeLessThan(fixture.maxLeave);
});
