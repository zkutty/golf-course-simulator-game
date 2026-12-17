import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent, generateStrategicHolePlan } from "./strategicOptions";

// Two championship routes beside the woods in a crosswind. Use the
// actual previous shots so a change to either escape is observable.
const routes = [
  {
    number: 17, tee: { x: 6, y: 53 }, seed: 1217875188,
    strikes: [3703240017, 1927786459, 3391907397, 380842506],
    personality: {
      skill: 0.6591760421404615,
      consistency: 0.7601219148002565,
      patience: 0.6417699436098337,
      spendPropensity: 0.47151096982881424,
      prefs: { difficulty: 0.3846567717008293, scenery: 0.3553073446825147, price: 0.11023775193840267 },
      pacePreference: 0.8072486384958029,
    },
  },
  {
    number: 12, tee: { x: 103, y: 38 }, seed: 1167542331,
    strikes: [1772856097, 3121189390, 2804151043, 1546289845],
    personality: {
      skill: 0.6253076086193323,
      consistency: 0.7854703554138541,
      patience: 0.6203006824851036,
      spendPropensity: 0.47632909640669824,
      prefs: { difficulty: 0.4216239907965064, scenery: 0.2988470788300037, price: 0.13729699693620204 },
      pacePreference: 0.7005162520520389,
    },
  },
];

it.each(routes)("returns to fairway by the fourth stroke on $number", ({ number, tee, seed, strikes, personality }) => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = { ...course.holes[number - 1], tee };
  const capabilities = createGolferCapabilities({ personality, seed });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: { kind: "cloudy", temperatureF: 57, windMph: 13, rainInches: 0,
      carryMultiplier: .985, dispersionMultiplier: 1.072, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 13, bearingDegrees: 209 } } });
  const args = { course, snapshot, hole, capabilities, personality, holeId: hole.id! };
  const drive = generateStrategicHolePlan({ ...args, par: 4 }).chosen;
  const shots = [resolveLiveShot({ ...args, from: tee, lie: "tee", intent: drive, shotNumber: 1, seed: strikes[0] })];
  for (let i = 1; i < strikes.length; i++) {
    const prior = shots[i - 1];
    const next = { ...args, from: prior.rest, lie: prior.lieAfter };
    const intent = followUpIntent({ ...next, shotNumber: i, recentOutcomes: shots.slice(-2),
      obstacleRecoveryContext: prior.sharedOutcome?.collision.kind === "obstacle" });
    const shot = resolveLiveShot({ ...next, intent, shotNumber: i + 1, seed: strikes[i] });
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    shots.push(shot);
  }
  expect(shots[1].lieAfter).toBe("rough");
  expect(shots.slice(2).some(shot => shot.lieAfter === "fairway")).toBe(true);
  expect(Math.hypot(shots[3].rest.x - hole.green!.x, shots[3].rest.y - hole.green!.y)).toBeLessThan(40);
});
