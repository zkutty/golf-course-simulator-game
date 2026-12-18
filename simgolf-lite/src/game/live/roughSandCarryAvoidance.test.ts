import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent, generateStrategicHolePlan } from "./strategicOptions";

it("keeps useful full-carry progress from rough while avoiding a bunker landing", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  const personality = { skill: .8450572847900912, consistency: .62,
    patience: .3657500845752657, spendPropensity: .7609353732597083, pacePreference: .44470332238823185,
    prefs: { difficulty: -.21598201716318724, scenery: .45828153209760786, price: -.2591198967583478 } };
  const capabilities = createGolferCapabilities({ personality, seed: 2486382328 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: { kind: "clear", temperatureF: 60, windMph: 19, rainInches: 0,
      carryMultiplier: .97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 19, bearingDegrees: 327 } } });
  const from = { x: 44.445574, y: 3.516946 };
  const hole = { ...course.holes[1], tee: { x: 103, y: 8 } };
  const drive = generateStrategicHolePlan({ course, hole, snapshot, capabilities, personality, par: 4 }).chosen;
  const prior = resolveLiveShot({ snapshot, capabilities, holeId: hole.id!, shotNumber: 1,
    from: hole.tee!, lie: "tee", intent: drive, seed: 2032992791 });
  expect(prior.rest).toEqual(from);
  expect(prior.sharedOutcome?.collision.kind).toBe("none");
  const intent = followUpIntent({ course, hole, snapshot, capabilities, personality, from, lie: "rough", shotNumber: 1, recentOutcomes: [prior] });
  const samples = Array.from({ length: 32 }, (_, index) => resolveLiveShot({ snapshot, capabilities,
    holeId: hole.id!, shotNumber: 2, from, lie: "rough", intent,
    seed: (3858076424 + Math.imul(index, 0x9e3779b9)) >>> 0 }));
  // The safe carry must retain a useful next shot. The coarse search left
  // over five tiles on average and forced a substantially longer chip.
  const meanLeave = samples.reduce((sum, shot) => sum
    + Math.hypot(shot.rest.x - hole.green!.x, shot.rest.y - hole.green!.y), 0) / samples.length;
  expect(meanLeave).toBeLessThan(3.6);
  expect(samples.filter(shot => shot.lieAfter === "sand")).toHaveLength(0);
  expect(samples.every(shot => !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none")).toBe(true);
  expect(samples.every(shot => Math.hypot(shot.rest.x - hole.green!.x, shot.rest.y - hole.green!.y) < 10)).toBe(true);
});
