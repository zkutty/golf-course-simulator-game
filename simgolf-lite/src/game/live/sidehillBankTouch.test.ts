import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLivePlanningShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";
it("corrects a dispersed minimum-power sidehill fairway chip beside sand", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = {
    skill: 0.8027117641549557,
    consistency: 0.7899461551941931,
    patience: 0.5995553695224225,
    spendPropensity: 0.5461341760866344,
    prefs: { difficulty: 0.3913538662903011, scenery: 0.3125557893887162, price: 0.09009506469592451 },
    pacePreference: 0.7828454917669296,
  };
  const capabilities = createGolferCapabilities({ personality, seed: 1201097569 });
  const weather = {
    kind: "cloudy",
    temperatureF: 57,
    windMph: 16,
    rainInches: 0,
    carryMultiplier: 0.9775,
    dispersionMultiplier: 1.108,
    paceMultiplier: 1,
    environment: { version: 1, mode: "directional", speedMph: 16, bearingDegrees: 210 },
  } as const;
  const snapshot = liveCourseSnapshot({
    course,
    capabilities,
    teeSet: "championship",
    pinRotation: "A",
    modernShotModel: true,
    weather,
  });
  const hole = course.holes[15],
    from = { x: 13.66937, y: 50.705234 };
  const recentOutcomes = [
    { from: { x: 40.465323, y: 46.257543 }, rest: from, sharedOutcome: { collision: { kind: "none" } } },
  ] as unknown as Parameters<typeof followUpIntent>[0]["recentOutcomes"];
  const args = {
    course,
    hole,
    from,
    lie: "fairway",
    capabilities,
    personality,
    snapshot,
    shotNumber: 3,
    recentOutcomes,
  };
  const intent = followUpIntent(args);
  expect(intent.facts.some((f) => f.detail.includes("sidehill-bank-touch"))).toBe(true);
  const ordinary = { ...intent, power: 0.251146, target: { x: 11.29832794904648, y: 50.551696090483155 } };
  let ordinarySand = 0,
    sand = 0,
    greens = 0,
    ordinaryGreen = 0;
  for (let i = 0; i < 96; i++) {
    const seed = (638773 + Math.imul(i, 0x9e3779b9)) >>> 0;
    const shot = resolveLivePlanningShot({ ...args, holeId: hole.id!, intent, seed });
    const baseline = resolveLivePlanningShot({ ...args, holeId: hole.id!, intent: ordinary, seed });
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    sand += +(shot.lieAfter === "sand");
    ordinarySand += +(baseline.lieAfter === "sand");
    greens += +(shot.lieAfter === "green" || shot.holed);
    ordinaryGreen += +(baseline.lieAfter === "green" || baseline.holed);
  }
  expect(ordinarySand).toBeGreaterThan(48);
  expect(sand).toBe(0);
  expect(greens).toBeGreaterThanOrEqual(ordinaryGreen);
  expect(
    followUpIntent({ ...args, recentOutcomes: undefined }).facts.some((f) =>
      f.detail.includes("sidehill-bank-touch"),
    ),
  ).toBe(false);
});
