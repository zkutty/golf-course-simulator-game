import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("checks the roll from a wet rough lie between the cup and the sand", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = course.holes[8];
  const personality = { skill: .6253076086193323, consistency: .7793974910862744,
    patience: .5897052288241684, spendPropensity: .5040761664696037,
    prefs: { difficulty: .4625242048688233, scenery: .37354518845677376, price: .13065829979255794 },
    pacePreference: .7200921147502959 };
  const capabilities = createGolferCapabilities({ personality, seed: 1167542331 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "rain", temperatureF: 54, windMph: 11, rainInches: .14,
      carryMultiplier: .9602999999999999, dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 122 } } });
  const from = { x: 98.466178, y: 29.795343 };
  const args = { course, hole, from, lie: "rough", personality, capabilities, snapshot, shotNumber: 4 };
  const intent = followUpIntent(args);
  const shots = Array.from({ length: 32 }, (_, index) => resolveLiveShot({
    ...args, intent, holeId: hole.id!, shotNumber: 5, seed: (2929000008 + Math.imul(index, 0x9e3779b9)) >>> 0,
  }));
  expect(shots.filter(shot => shot.holed || shot.lieAfter === "green").length).toBeGreaterThanOrEqual(28);
  for (const shot of shots) {
    expect(shot.lieAfter).not.toBe("sand");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
  }
});
