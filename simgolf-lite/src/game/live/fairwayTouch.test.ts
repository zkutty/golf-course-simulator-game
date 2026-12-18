import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLivePlanningShot } from "./livePhysics";
import type { LiveShotOutcome } from "./m47Types";
import { followUpIntent } from "./strategicOptions";

it("refines a skilled apron chip only after an independent spread stays clear of the bank", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .8738214517617598, consistency: .9048845934246977,
    patience: .7014395612105727, spendPropensity: .4961202054098248,
    prefs: { difficulty: .6343203044310212, scenery: .19807972194006046, price: .2852938989922404 },
    pacePreference: .7757629751289883 };
  const capabilities = createGolferCapabilities({ personality, seed: 1150764712 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: { kind: "clear", temperatureF: 62, windMph: 19, rainInches: 0,
      carryMultiplier: .97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 19, bearingDegrees: 318 } } });
  const from = { x: 95.94522, y: 28.190712 };
  const args = { course, hole: course.holes[8], snapshot, capabilities, personality, from,
    lie: "fairway", shotNumber: 2, recentOutcomes: [{ from, rest: from,
      sharedOutcome: { collision: { kind: "none" } } as LiveShotOutcome["sharedOutcome"] }] };
  const selected = followUpIntent(args);
  expect(selected).toEqual(followUpIntent(args));
  expect(selected.facts.some(fact => fact.detail.includes("short-game:fairway-touch"))).toBe(true);
  const developing = followUpIntent({ ...args, capabilities: { ...capabilities, shortGame: 50 } });
  expect(developing.facts.some(fact => fact.detail.includes("short-game:fairway-touch"))).toBe(false);
  const unrefined = followUpIntent({ ...args, recentOutcomes: undefined });
  let refinedSand = 0, ordinarySand = 0, refinedGreen = 0, ordinaryGreen = 0;
  // These strike seeds are separate from every seed used to rank options.
  for (let i = 0; i < 32; i++) {
    const seed = (26198299 + Math.imul(i, 0x9e3779b9)) >>> 0;
    const shot = resolveLivePlanningShot({ ...args, holeId: course.holes[8].id!, intent: selected, seed });
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    const baseline = resolveLivePlanningShot({ ...args, holeId: course.holes[8].id!, intent: unrefined, seed });
    refinedSand += Number(shot.lieAfter === "sand");
    ordinarySand += Number(baseline.lieAfter === "sand");
    refinedGreen += Number(shot.holed || shot.lieAfter === "green");
    ordinaryGreen += Number(baseline.holed || baseline.lieAfter === "green");
  }
  expect(refinedSand).toBeLessThanOrEqual(ordinarySand);
  expect(refinedGreen).toBeGreaterThanOrEqual(ordinaryGreen);
});
