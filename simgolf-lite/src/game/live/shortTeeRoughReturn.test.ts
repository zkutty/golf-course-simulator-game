import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent, generateStrategicHolePlan } from "./strategicOptions";
import { createGolferCapabilities } from "./capabilities";
import type { Personality } from "./personality";

it("returns across a wide rough margin after a short tee exit and failed chip", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  const personality: Personality = {
    skill: .6591760421404615, consistency: .7983511422760785, patience: .5694164379127323,
    spendPropensity: .5027831356413662, pacePreference: .7300851498544216,
    prefs: { difficulty: .4541826205700636, scenery: .2894307052344084, price: .01768023207783699 },
  };
  const capabilities = createGolferCapabilities({ personality, seed: 1217875188 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A", modernShotModel: true,
    weather: { kind: "clear", temperatureF: 62, windMph: 21, rainInches: 0,
      carryMultiplier: .965, dispersionMultiplier: 1.168, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 21, bearingDegrees: 326 } } });
  const layout = course.holes[16];
  const hole = { ...layout, tee: layout.teeBoxes!.championship! };
  const setup = { course, hole, holeId: hole.id!, capabilities, personality, snapshot };
  const drive = resolveLiveShot({ ...setup, from: hole.tee, lie: "tee", shotNumber: 1, seed: 4059020278,
    intent: generateStrategicHolePlan({ ...setup, par: 3 }).chosen });
  expect(drive.lieAfter).toBe("rough");
  const next = { ...setup, from: drive.rest, lie: drive.lieAfter, recentOutcomes: [drive] };
  const chip = resolveLiveShot({ ...next, shotNumber: 2, seed: 2579648288,
    intent: followUpIntent({ ...next, shotNumber: 1 }) });
  expect(chip.club).toBe("Chip");
  expect(chip.lieAfter).toBe("rough");
  const from = chip.rest;
  const args = { ...setup, from, lie: chip.lieAfter, shotNumber: 2, recentOutcomes: [drive, chip] };
  const intent = followUpIntent(args);
  expect(intent.club).toBe("Pitching Wedge");
  const samples = Array.from({ length: 32 }, (_, i) => resolveLiveShot({ ...args,
    intent, shotNumber: 3, seed: 119117 + i * 7919 }));
  expect(samples.filter(shot => shot.lieAfter === "fairway").length).toBeGreaterThanOrEqual(30);
  expect(samples.filter(shot => shot.sharedOutcome?.collision.kind !== "none").length).toBeLessThanOrEqual(2);
  const remaining = (p: typeof from) => Math.hypot(p.x - hole.green!.x, p.y - hole.green!.y);
  for (const shot of samples) {
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    expect(remaining(shot.rest)).toBeLessThan(remaining(from) - 2);
  }
});
