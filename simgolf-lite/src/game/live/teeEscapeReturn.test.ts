import { describe, expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent, generateStrategicHolePlan } from "./strategicOptions";

function fixture() {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .8450572847900912, consistency: .62, patience: .38474910940974955,
    spendPropensity: .7697892431542277, pacePreference: .536605741409585,
    prefs: { difficulty: -.22745598656125365, scenery: .3839821654930711, price: -.2699931051488966 } };
  const capabilities = createGolferCapabilities({ personality, seed: 2486382328 });
  const weather = { kind: "cloudy" as const, temperatureF: 59, windMph: 16, rainInches: 0,
    carryMultiplier: .9775, dispersionMultiplier: 1.108, paceMultiplier: 1,
    environment: { version: 1 as const, mode: "directional" as const, speedMph: 16, bearingDegrees: 162 } };
  const snapshot = liveCourseSnapshot({ course, capabilities, weather, modernShotModel: true,
    teeSet: "championship", pinRotation: "A" });
  const hole = { ...course.holes[6], tee: { x: 6, y: 23 } };
  // Keep the recorded trapped lie even when the opening planner finds an exit.
  const plan = generateStrategicHolePlan({ course, hole, par: 4, personality, capabilities, snapshot,
    includeSelectedPreview: false });
  const first = resolveLiveShot({ snapshot, capabilities, holeId: hole.id!, shotNumber: 1, from: hole.tee,
    lie: "tee", seed: 2012442290, intent: plan.chosen });
  expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  expect(first.rest).toEqual({ x: 6.794104, y: 23.096868 });
  return { course, hole, from: first.rest, lie: first.lieAfter, personality, capabilities, snapshot,
    shotNumber: 1, obstacleRecoveryContext: true, recentOutcomes: [first] };
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("return after a tee trunk escape", () => {
  it("avoids the two stationary penalty replays after a short outward wedge", () => {
    const args = fixture();
    const intent = followUpIntent(args);
    const exit = resolveLiveShot({ ...args, holeId: args.hole.id!, shotNumber: 2, intent, seed: 711194269 });
    expect(intent.id).toContain("escape");
    expect(exit.penaltyStrokes).toBe(0);
    expect(exit.sharedOutcome?.collision.kind).toBe("none");
    expect(distance(exit.rest, args.from)).toBeGreaterThan(.4);
    expect(exit.rest).toEqual(exit.sharedOutcome?.physicalRest);
    let from = exit.rest, lie = exit.lieAfter;
    const recentOutcomes = [...args.recentOutcomes, exit];
    for (const [index, seed] of [3813443722, 229633117].entries()) {
      const next = { ...args, from, lie, shotNumber: index + 2, recentOutcomes,
        obstacleRecoveryContext: recentOutcomes.at(-1)?.sharedOutcome?.collision.kind === "obstacle" };
      const returned = resolveLiveShot({ ...next, holeId: args.hole.id!, shotNumber: index + 3,
        intent: followUpIntent(next), seed });
      expect(returned.penaltyStrokes).toBe(0);
      expect(distance(returned.rest, from)).toBeGreaterThan(.01);
      expect(returned.rest).toEqual(returned.sharedOutcome?.physicalRest);
      recentOutcomes.shift();
      recentOutcomes.push(returned);
      from = returned.rest;
      lie = returned.lieAfter;
    }
  });
});
