import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("clears a bank after a sideways chip before wasting a stroke against the face", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .6557468361360952, consistency: .778604406863451, patience: .5816694619134068,
    spendPropensity: .44427985614165666, pacePreference: .788115694578737,
    prefs: { difficulty: .43689135376363997, scenery: .3674203558079898, price: .054764648210257304 } };
  const capabilities = createGolferCapabilities({ personality, seed: 1251430426 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "clear", temperatureF: 62, windMph: 23, rainInches: 0,
      carryMultiplier: .96, dispersionMultiplier: 1.192, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 23, bearingDegrees: 359 } } });
  const from = { x: 99.5, y: 37.5 };
  const hole = { ...course.holes[11], tee: from };
  const args = { course, hole, snapshot, capabilities, personality, from, lie: "fairway", shotNumber: 2,
    recentOutcomes: [{ from: { x: 100.078658, y: 37.789294 }, rest: from, club: "Chip" }] };
  const intent = followUpIntent(args);
  for (let i = 0; i < 13; i++) {
    const seed = (3166240496 + Math.imul(i, 0x9e3779b9)) >>> 0;
    const result = resolveLiveShot({ ...args, intent, seed, holeId: hole.id!, shotNumber: 3 });
    expect(result.sharedOutcome?.collision.kind).toBe("none");
    expect(result.penaltyStrokes).toBe(0);
    expect(result.rest).toEqual(result.sharedOutcome?.physicalRest);
    expect(result.rest.x).toBeLessThan(from.x - 4);
  }
});

it("looks for a fairway carry when two short chips have left the golfer in rough far from the pin", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = { skill: .6591760421404615, consistency: .6937508916296065, patience: .6965810511633753,
    spendPropensity: .48607853055000305, pacePreference: .7620308454707265,
    prefs: { difficulty: .4236354211345315, scenery: .3143173684924841, price: .025586831439286473 } };
  const capabilities = createGolferCapabilities({ personality, seed: 1217875188 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "cloudy", temperatureF: 58, windMph: 15, rainInches: 0,
      carryMultiplier: .98, dispersionMultiplier: 1.096, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 15, bearingDegrees: 246 } } });
  const from = { x: 19.692823, y: 58.544 }, previous = { x: 16.394823, y: 58.559 };
  const hole = { ...course.holes[16], tee: from };
  const sharedOutcome = { collision: { kind: "none" }, ruling: { status: "in_play" } } as
    NonNullable<ReturnType<typeof resolveLiveShot>["sharedOutcome"]>;
  const args = { course, hole, snapshot, capabilities, personality, from, lie: "rough", shotNumber: 3,
    recentOutcomes: [{ from: { x: 13.052327, y: 58.551453 }, rest: previous, club: "Chip", sharedOutcome },
      { from: previous, rest: from, club: "Chip", sharedOutcome }] };
  const intent = followUpIntent(args);
  expect(intent.club).toBe("Pitching Wedge");
  for (let seed = 1; seed <= 12; seed++) {
    const shot = resolveLiveShot({ ...args, intent, seed, holeId: hole.id!, shotNumber: 4 });
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.rest.x).toBeGreaterThan(from.x + 7);
    expect(Math.abs(shot.rest.y - hole.green!.y)).toBeLessThan(5);
  }
});
