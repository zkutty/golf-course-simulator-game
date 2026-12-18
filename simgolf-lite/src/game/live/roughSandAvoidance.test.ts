import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("avoids trading a clear rough escape for the adjacent bunker", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  const personality = { skill: 0.8450572847900912, consistency: 0.62, patience: 0.27276034001260996,
    spendPropensity: .6842383355926722, pacePreference: .5266050571762027,
    prefs: { difficulty: -0.3541341023147106, scenery: 0.3870421199221164, price: -0.24737563537433743 } };
  const capabilities = createGolferCapabilities({ personality, seed: 2486382328 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: { kind: "clear", temperatureF: 60, windMph: 17, rainInches: 0,
      carryMultiplier: 0.975, dispersionMultiplier: 1.12, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 17, bearingDegrees: 296 } } });
  const from = { x: 95.91719, y: 2.450198 };
  const intent = followUpIntent({ course, hole: course.holes[0], snapshot, capabilities, personality,
    from, lie: "rough", shotNumber: 3 });
  const samples = Array.from({ length: 32 }, (_, i) => resolveLiveShot({ snapshot, capabilities,
    holeId: "hole-1", shotNumber: 4, from, lie: "rough", intent, seed: (3197889165 + Math.imul(i, 0x9e3779b9)) >>> 0 }));
  expect(samples.filter(shot => shot.lieAfter === "sand")).toHaveLength(0);
  expect(samples.every(shot => !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none")).toBe(true);
});
