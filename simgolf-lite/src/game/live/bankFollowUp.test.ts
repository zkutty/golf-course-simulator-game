import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("gets over a rise even when the preceding drive travelled several tiles before hitting it", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = { ...course.holes[1], tee: { x: 103, y: 8 } };
  const personality = { skill: .713990274197422, consistency: .8804594887544711,
    patience: .6467364101608594, spendPropensity: .5028693874552846,
    prefs: { difficulty: .6028573937093218, scenery: .22380479795237385, price: .28581661844005185 },
    pacePreference: .7501248507077494 };
  const capabilities = createGolferCapabilities({ personality, seed: 1184319950 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "cloudy", temperatureF: 57, windMph: 14, rainInches: 0,
      carryMultiplier: .9825, dispersionMultiplier: 1.084, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 14, bearingDegrees: 223 } } });
  const start = { course, hole, holeId: hole.id!, personality, capabilities, snapshot, par: 3 };
  const drive = resolveLiveShot({ ...start, from: hole.tee, lie: "tee", shotNumber: 1,
    intent: { id: "drive", from: hole.tee, target: { x: 60, y: 11 }, kind: "positional",
      club: "Driver", power: .5932139232546696, technique: "punch", style: "punch",
      expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [] }, seed: 3274275286 });
  expect(drive.sharedOutcome?.collision.kind).toBe("terrain");
  expect(drive.rest.x).toBeLessThan(hole.tee.x - 3);
  const next = { ...start, from: drive.rest, lie: drive.lieAfter, shotNumber: 1 };
  const intent = followUpIntent({ ...next, recentOutcomes: [drive] });
  for (const seed of [1237361160, 942, 718, 5921]) {
    const shot = resolveLiveShot({ ...next, intent, seed, shotNumber: 2 });
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    expect(shot.rest.x).toBeLessThan(drive.rest.x - 4);
  }
});
