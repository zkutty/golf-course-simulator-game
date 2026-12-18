import { describe, expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// Retained long woodland contact: an outward exit has room beside its source
// trunk, but the northern exit returns into the steep edge of the fairway.
function fixture() {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .8027117641549557, consistency: .7208791861869395,
    patience: .6008595312386751, spendPropensity: .5379380191862583,
    prefs: { difficulty: .36936898391693834, scenery: .3424633264914155, price: .12970960017293692 },
    pacePreference: .6927641679160297 };
  const capabilities = createGolferCapabilities({ personality, seed: 1201097569 });
  const weather = { kind: "clear" as const, temperatureF: 58, windMph: 18, rainInches: 0,
    carryMultiplier: .9725, dispersionMultiplier: 1.1320000000000001, paceMultiplier: 1,
    environment: { version: 1 as const, mode: "directional" as const, speedMph: 18, bearingDegrees: 165 } };
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", modernShotModel: true, capabilities, weather });
  const from = { x: 100.176812, y: 37.913662 };
  return { course, hole: course.holes[11], personality, capabilities, snapshot, from,
    lie: "rough", shotNumber: 1, obstacleRecoveryContext: true,
    recentOutcomes: [{ from: { x: 103, y: 38 }, rest: from }] };
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("long woodland recovery", () => {
  it("chooses an exit with a playable forward return beyond the bank", () => {
    const args = fixture();
    const intent = followUpIntent(args);
    const exit = resolveLiveShot({ ...args, holeId: args.hole.id!, intent, seed: 2715874749 });
    expect(intent.id).toContain("escape");
    expect(exit.sharedOutcome?.collision.kind).toBe("none");
    expect(exit.penaltyStrokes).toBe(0);
    expect(distance(exit.rest, args.from)).toBeGreaterThan(1);
    expect(exit.rest).toEqual(exit.sharedOutcome?.physicalRest);
    const next = { ...args, from: exit.rest, lie: exit.lieAfter, shotNumber: 2,
      recentOutcomes: [exit], obstacleRecoveryContext: false };
    const returned = resolveLiveShot({ ...next, holeId: args.hole.id!, intent: followUpIntent(next), seed: 2593127475 });
    expect(returned.sharedOutcome?.collision.kind).toBe("none");
    expect(returned.penaltyStrokes).toBe(0);
    expect(distance(returned.rest, args.hole.green!)).toBeLessThan(distance(exit.rest, args.hole.green!) - 40);
    expect(returned.rest).toEqual(returned.sharedOutcome?.physicalRest);
  });

  it.each([6060, 731345])("preserves independent outward clearance for strike %s", seed => {
    const args = fixture();
    const intent = followUpIntent(args);
    const exit = resolveLiveShot({ ...args, holeId: args.hole.id!, intent, seed });
    expect(exit.sharedOutcome?.collision.kind).toBe("none");
    expect(exit.penaltyStrokes).toBe(0);
    expect(distance(exit.rest, { x: 100, y: 38 })).toBeGreaterThan(1.5);
    expect(exit.rest).toEqual(exit.sharedOutcome?.physicalRest);
  });
});
