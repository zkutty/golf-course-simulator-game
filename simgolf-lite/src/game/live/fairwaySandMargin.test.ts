import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLivePlanningShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("keeps a clear fairway approach advancing across independent strikes beside sand", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const personality = {
    skill: 0.7070000059530139,
    consistency: 0.78606899227947,
    patience: 0.519481942821294,
    spendPropensity: 0.44335787557065487,
    prefs: { difficulty: 0.3891277729906142, scenery: 0.36470591252669693, price: 0.08659850772470236 },
    pacePreference: 0.7759691924415528,
  };
  const capabilities = createGolferCapabilities({ personality, seed: 2536715185 });
  const weather = {
    kind: "clear",
    temperatureF: 58,
    windMph: 18,
    rainInches: 0,
    carryMultiplier: 0.9725,
    dispersionMultiplier: 1.1320000000000001,
    paceMultiplier: 1,
    environment: { version: 1, mode: "directional", speedMph: 18, bearingDegrees: 165 },
  } as const;
  const snapshot = liveCourseSnapshot({
    course,
    capabilities,
    teeSet: "championship",
    pinRotation: "A",
    modernShotModel: true,
    weather,
  });
  const from = { x: 67.869746, y: 53.752088 };
  const hole = course.holes[14];
  const args = { course, hole, capabilities, personality, snapshot, from, lie: "fairway", shotNumber: 2 };
  const intent = followUpIntent(args);
  expect(intent.facts.some((fact) => fact.detail.includes("approach:independent-sand-margin"))).toBe(true);
  // Captured ordinary approach before the margin search. Test strikes are
  // disjoint from the deterministic seeds used to rank the alternatives.
  const baseline = { ...intent, target: { x: 98, y: 47 }, power: 0.9149423018631418 };
  expect(intent.club).toBe("Pitching Wedge");
  let sand = 0,
    ordinarySand = 0;
  for (let i = 0; i < 64; i++) {
    const shot = resolveLivePlanningShot({
      ...args,
      holeId: hole.id!,
      intent,
      seed: (91001 + Math.imul(i, 7919)) >>> 0,
    });
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(Math.hypot(shot.rest.x - hole.green!.x, shot.rest.y - hole.green!.y)).toBeLessThan(15);
    sand += Number(shot.lieAfter === "sand");
    ordinarySand += Number(
      resolveLivePlanningShot({
        ...args,
        holeId: hole.id!,
        intent: baseline,
        seed: (91001 + Math.imul(i, 7919)) >>> 0,
      }).lieAfter === "sand",
    );
  }
  expect(sand).toBeLessThan(ordinarySand);
  expect(
    followUpIntent({ ...args, shotNumber: 3 }).facts.some((fact) =>
      fact.detail.includes("approach:independent-sand-margin"),
    ),
  ).toBe(false);
  expect(
    followUpIntent({ ...args, lie: "rough" }).facts.some((fact) =>
      fact.detail.includes("approach:independent-sand-margin"),
    ),
  ).toBe(false);
});
