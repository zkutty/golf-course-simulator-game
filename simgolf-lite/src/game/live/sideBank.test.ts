import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("plays along a steep bank when even the lofted routes stall", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = course.holes[4];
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
  const args = { course, hole, holeId: hole.id!, personality, capabilities, snapshot,
    from: { x: 5.43611, y: 19.950229 }, lie: "rough", shotNumber: 2 };
  const hit = resolveLiveShot({ ...args, shotNumber: 3, intent: followUpIntent(args), seed: 3122968897 });
  expect(hit.sharedOutcome?.collision.kind).toBe("terrain");
  expect(hit.rest).toEqual({ x: 5.483192, y: 19.946479 });
  const next = { ...args, from: hit.rest, lie: hit.lieAfter, shotNumber: 3, recentOutcomes: [hit] };
  const escape = followUpIntent(next);
  for (const seed of [3909134387, 124, 372, 5637]) {
    const out = resolveLiveShot({ ...next, shotNumber: 4, intent: escape, seed });
    expect(out.sharedOutcome?.collision.kind).toBe("none");
    expect(out.penaltyStrokes).toBe(0);
    expect(out.rest).toEqual(out.sharedOutcome?.physicalRest);
    expect(Math.hypot(out.rest.x - hit.rest.x, out.rest.y - hit.rest.y)).toBeGreaterThan(1);
  }
});
