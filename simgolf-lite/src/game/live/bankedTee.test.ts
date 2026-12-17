import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { generateStrategicHolePlan } from "./strategicOptions";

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
