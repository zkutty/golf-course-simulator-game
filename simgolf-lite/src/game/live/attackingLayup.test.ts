import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import type { LiveShotOutcome } from "./m47Types";
import { followUpIntent } from "./strategicOptions";

it("offers an aggressive player a clear route into chipping range on a long fairway", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .8014406018843874, consistency: .8646371070792278,
    patience: .6735741397241751, spendPropensity: .4909651807074745,
    prefs: { difficulty: .6239515167847276, scenery: .21386504749457041, price: .34411955796182153 },
    pacePreference: .7872976351032653 };
  const capabilities = createGolferCapabilities({ personality, seed: 2519937566 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: { kind: "cloudy", temperatureF: 58, windMph: 15, rainInches: 0,
      carryMultiplier: .98, dispersionMultiplier: 1.096, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 15, bearingDegrees: 246 } } });
  const from = { x: 19.436122, y: 35.895649 };
  const hole = { ...course.holes[8], tee: from };
  const args = { course, hole, from, lie: "fairway", personality, capabilities, snapshot, shotNumber: 1,
    recentOutcomes: [{ from: { x: 6, y: 29 }, rest: from,
      sharedOutcome: { collision: { kind: "none" }, ruling: { status: "in_play" } } as LiveShotOutcome["sharedOutcome"] }] };
  const intent = followUpIntent(args);
  expect(intent).toEqual(followUpIntent(args));
  expect(intent.club).toBe("Driver");
  const cautious = followUpIntent({ ...args, capabilities: { ...capabilities, riskStyle: "balanced" } });
  expect(cautious.club).not.toBe("Driver");
  for (let index = 0; index < 17; index++) {
    const seed = (260674267 + Math.imul(index, 0x9e3779b9)) >>> 0;
    const shot = resolveLiveShot({ ...args, holeId: hole.id!, intent, seed, shotNumber: 2 });
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    expect(shot.lieAfter).not.toBe("sand");
    expect(Math.hypot(shot.rest.x - hole.green!.x, shot.rest.y - hole.green!.y) * snapshot.yardsPerTile).toBeLessThan(35);
  }
});
