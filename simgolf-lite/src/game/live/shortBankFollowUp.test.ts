import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("uses independent contacts when a bank scrape moves forward before stopping", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = course.holes[3];
  const personality = { skill: .8014406018843874, consistency: .870912660981218,
    patience: .7204659589752554, spendPropensity: .5042352309326331,
    prefs: { difficulty: .5914123963192105, scenery: .1720212412873904, price: .26986937346557777 },
    pacePreference: .7917798048506179 };
  const capabilities = createGolferCapabilities({ personality, seed: 2519937566 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
    modernShotModel: true, weather: { kind: "rain", temperatureF: 54, windMph: 11, rainInches: .14,
      carryMultiplier: .9602999999999999, dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 122 } } });
  const start = { course, hole, holeId: hole.id!, personality, capabilities, snapshot };
  const incoming = { ...start, from: { x: 100.72918, y: 12.004176 }, lie: "rough", shotNumber: 3 };
  const contact = resolveLiveShot({ ...incoming, shotNumber: 4, seed: 1553995003,
    intent: followUpIntent(incoming) });
  expect(contact.sharedOutcome?.collision.kind).toBe("terrain");
  expect(contact.rest).toEqual({ x: 100.5, y: 13.5 });
  const next = { ...start, from: contact.rest, lie: contact.lieAfter, shotNumber: 4, recentOutcomes: [contact] };
  const escape = followUpIntent(next);
  for (const seed of [4248549987, 4248549988, 4248549989, 942, 718, 5921]) {
    const shot = resolveLiveShot({ ...next, shotNumber: 5, intent: escape, seed });
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    expect(Math.hypot(shot.rest.x - contact.rest.x, shot.rest.y - contact.rest.y)).toBeGreaterThan(4);
  }
});

it("keeps a clear lofted exit when a bank halts the ball beside a tree", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = course.holes[3];
  const personality = { skill: .6557468361360952, consistency: .7919398356042803,
    patience: .6348395559564233, spendPropensity: .5101532027684152,
    prefs: { difficulty: .4327075000852347, scenery: .3152381479181349, price: .17284507824108003 },
    pacePreference: .7220735591463745 };
  const capabilities = createGolferCapabilities({ personality, seed: 1251430426 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: { kind: "clear", temperatureF: 62, windMph: 19, rainInches: 0,
      carryMultiplier: .97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
      environment: { version: 1, mode: "directional", speedMph: 19, bearingDegrees: 318 } } });
  const base = { course, hole, holeId: hole.id!, personality, capabilities, snapshot };
  const incoming = { ...base, from: { x: 100.013281, y: 13.798039 }, lie: "rough" };
  const stalled = resolveLiveShot({ ...incoming, shotNumber: 3, seed: 2195660573,
    intent: { id: "uphill", kind: "hero", from: incoming.from, target: hole.green!, club: "3 Wood", power: 1.15,
      technique: "normal", flightProfile: "high", style: "straight_run", expectedStrokes: 1, variance: 0,
      hazardRisk: 0, nextShotQuality: 0, facts: [] } });
  expect(stalled.sharedOutcome?.collision.kind).toBe("terrain");
  expect(stalled.carryYards).toBeLessThan(1);
  const next = { ...base, from: stalled.rest, lie: stalled.lieAfter, shotNumber: 3, recentOutcomes: [stalled] };
  const intent = followUpIntent(next);
  for (let i = 0; i < 12; i++) {
    const shot = resolveLiveShot({ ...next, shotNumber: 4, intent, seed: (616939510 + Math.imul(i, 0x9e3779b9)) >>> 0 });
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    expect(shot.rest.x).toBeLessThan(stalled.rest.x - 8);
  }
});
