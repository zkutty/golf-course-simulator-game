import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent, generateStrategicHolePlan } from "./strategicOptions";

it("keeps a short moving escape clear of the next trunk before a full return", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  const personality = { skill: .7070000059530139, consistency: .6980527048557997,
    patience: .6323842644132673, spendPropensity: .5479554103314876,
    prefs: { difficulty: .4290488483756781, scenery: .26973482936620713, price: .11330539781600237 },
    pacePreference: .6723415170609951 };
  const capabilities = createGolferCapabilities({ personality, seed: 2536715185 });
  const hole = { ...course.holes[13], tee: { x: 103, y: 44 } };
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: { kind: "cloudy", temperatureF: 58, windMph: 16, rainInches: 0,
      carryMultiplier: .9775, dispersionMultiplier: 1.108, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 16, bearingDegrees: 147 } } });
  const setup = { course, hole, capabilities, personality, snapshot, holeId: hole.id! };
  const drive = generateStrategicHolePlan({ ...setup, par: 4 }).chosen;
  const first = resolveLiveShot({ ...setup, from: hole.tee, lie: "tee", shotNumber: 1,
    intent: drive, seed: 1307160616 });
  expect(first.rest).toEqual({ x: 100.202664, y: 43.963831 });
  expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  const args = { ...setup, from: first.rest, lie: first.lieAfter, shotNumber: 1,
    recentOutcomes: [first], obstacleRecoveryContext: true };
  const intent = followUpIntent(args);
  const chip = resolveLiveShot({ ...args, shotNumber: 2, intent, seed: 2446203639 });
  const next = { ...setup, from: chip.rest, lie: chip.lieAfter, recentOutcomes: [first, chip] };
  const back = resolveLiveShot({ ...next, shotNumber: 3, seed: 3663742794,
    intent: followUpIntent({ ...next, shotNumber: 2 }) });
  expect(back.sharedOutcome?.collision.kind).toBe("none");
  expect(back.lieAfter).toBe("fairway");
  expect(back.carryYards).toBeGreaterThan(80);
  for (let sample = 0; sample < 96; sample++) {
    const seed = (2446203639 + Math.imul(sample, 0x9e3779b9)) >>> 0;
    const second = resolveLiveShot({ ...args, shotNumber: 2, intent, seed });
    expect(second.sharedOutcome?.collision.kind).toBe("none");
    expect(second.penaltyStrokes).toBe(0);
    expect(second.lieAfter).not.toBe("sand");
    expect(Math.hypot(second.rest.x - first.rest.x, second.rest.y - first.rest.y)).toBeGreaterThan(.6);
  }
});
