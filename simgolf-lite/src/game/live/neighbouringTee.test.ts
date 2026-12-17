import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("finds an exit after penalty relief on a neighbouring wooded tee", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .7070000059530139, consistency: .7291323874890804, patience: .5532520443946123,
    spendPropensity: .5481378784961999, pacePreference: .7522827360033989,
    prefs: { difficulty: .4260255248099566, scenery: .3358536793477833, price: .07239992976188661 } };
  const capabilities = createGolferCapabilities({ personality, seed: 2536715185 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "clear", temperatureF: 59, windMph: 19, rainInches: 0,
      carryMultiplier: .97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 19, bearingDegrees: 186 } } });
  const approach = { x: 69.330145, y: 23.264208 };
  const hole = { ...course.holes[7], tee: approach };
  const args = { course, hole, snapshot, capabilities, personality, from: approach, lie: "fairway", shotNumber: 2 };
  const long = resolveLiveShot({ ...args, intent: followUpIntent(args), holeId: hole.id!, shotNumber: 3, seed: 822619511 });
  expect(long.sharedOutcome?.ruling.penaltyKind).toBe("penalty_area");
  expect(long.lieAfter).toBe("tee");
  const next = { ...args, hole: { ...hole, tee: long.rest }, from: long.rest, lie: long.lieAfter,
    recentOutcomes: [long], shotNumber: 3 };
  const intent = followUpIntent(next);
  const exits = Array.from({ length: 32 }, (_, i) => resolveLiveShot({ ...next, intent, holeId: hole.id!,
    shotNumber: 4, seed: (2760703207 + Math.imul(i, 0x9e3779b9)) >>> 0 }));
  expect(exits[0].sharedOutcome?.collision.kind).toBe("none");
  expect(exits.filter(shot => shot.sharedOutcome?.collision.kind === "none" && shot.lieAfter !== "tee").length)
    .toBeGreaterThanOrEqual(30);
  expect(exits.filter(shot => shot.penaltyStrokes)).toHaveLength(0);
});
