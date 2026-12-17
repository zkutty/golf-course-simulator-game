import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent, generateStrategicHolePlan } from "./strategicOptions";

it("opens a forward wedge lane when a nearby crown stops the drive without an uphill trunk", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  const hole = { ...course.holes[0], tee: { x: 6, y: 5 } };
  const personality = { skill: .6591760421404615, consistency: .7790382889844477,
    patience: .6350464952550828, spendPropensity: .49045987805351615,
    prefs: { difficulty: .378638002704829, scenery: .24960095653310418, price: .13380663100630047 },
    pacePreference: .7683737573958933 };
  const capabilities = createGolferCapabilities({ personality, seed: 1217875188 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "clear", temperatureF: 62, windMph: 19, rainInches: 0,
      carryMultiplier: .97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 19, bearingDegrees: 318 } } });
  const args = { course, hole, snapshot, capabilities, personality, par: 3 };
  const original = generateStrategicHolePlan({ ...args, includeSelectedPreview: false }).chosen;
  const plan = generateStrategicHolePlan(args);
  const play = (intent: typeof plan.chosen, seed: number) => resolveLiveShot({ ...args,
    holeId: hole.id!, shotNumber: 1, from: hole.tee, lie: "tee", intent, seed });
  expect(play(original, 104).sharedOutcome?.collision.kind).toBe("obstacle");
  expect(plan.chosen.id).not.toBe(original.id);
  expect(Math.abs(plan.chosen.target.y - hole.tee.y)).toBeLessThan(5);
  for (const seed of [104, 1471, 8552, 349218]) {
    const exit = play(plan.chosen, seed);
    expect(exit.penaltyStrokes).toBe(0);
    expect(exit.sharedOutcome?.collision.kind).toBe("none");
    expect(exit.rest.x).toBeGreaterThan(hole.tee.x + 5);
    const next = followUpIntent({ ...args, from: exit.rest, lie: exit.lieAfter,
      shotNumber: 1, recentOutcomes: [exit] });
    const onward = resolveLiveShot({ ...args, holeId: hole.id!, shotNumber: 2,
      from: exit.rest, lie: exit.lieAfter, intent: next, seed });
    expect(onward.penaltyStrokes).toBe(0);
    expect(Math.hypot(onward.rest.x - hole.green!.x, onward.rest.y - hole.green!.y))
      .toBeLessThan(Math.hypot(exit.rest.x - hole.green!.x, exit.rest.y - hole.green!.y));
  }
});
