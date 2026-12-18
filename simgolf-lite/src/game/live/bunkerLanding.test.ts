import { describe, expect, it } from "vitest";
import type { Course } from "../models/types";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

function bunkerFixture() {
  const width = 30, height = 20, pin = { x: 16, y: 10 };
  const course: Course = { name: "Bunker return", width, height,
    tiles: new Array(width * height).fill("fairway"), elevations: new Array(width * height).fill(5),
    holes: [{ id: "short", tee: { x: 1, y: 10 }, green: pin, parMode: "MANUAL", parManual: 3 }],
    obstacles: [], buildings: [], yardsPerTile: 3, baseGreenFee: 60, condition: .8 };
  for (let y = 9; y <= 11; y++) for (let x = 15; x <= 17; x++) course.tiles[y * width + x] = "sand";
  for (const { x, y } of [{ x: 15, y: 10 }, pin, { x: 16, y: 11 }]) course.tiles[y * width + x] = "green";
  for (let y = 0; y < height; y++) for (let x = 17; x < width; x++) course.elevations[y * width + x] = 2;
  const personality = { skill: .7, consistency: .7, patience: .5, spendPropensity: .5,
    prefs: { difficulty: 0, scenery: 0, price: 0 } };
  const capabilities = createGolferCapabilities({ personality, seed: 551 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", modernShotModel: true, capabilities });
  return { course, hole: course.holes[0], capabilities, snapshot, personality, lie: "sand", shotNumber: 5 };
}

describe("short bunker landing beside a multi-cell green", () => {
  it.each([{ x: 14.94, y: 10.95 }, { x: 15.35, y: 11 }])(
    "holds the green from %j across independent strikes", (from) => {
      const args = { ...bunkerFixture(), from };
      const intent = followUpIntent(args);
      const alternate = followUpIntent({ ...args, capabilities: { ...args.capabilities, seed: 624 } });
      expect(intent.club).toBe("Chip");
      expect(alternate.target).toEqual(intent.target);
      expect(alternate.power).toBe(intent.power);
      expect(alternate.flightProfile).toBe(intent.flightProfile);
      let arrivals = 0;
      for (let seed = 6100; seed < 6180; seed++) {
        const outcome = resolveLiveShot({ ...args, holeId: args.hole.id!, intent, seed });
        arrivals += Number(outcome.lieAfter === "green" || outcome.holed);
        expect(outcome.penaltyStrokes).toBe(0);
      }
      // Direct chips at the cup held only 11/80 and 5/80 of these strikes.
      expect(arrivals).toBeGreaterThanOrEqual(75);
      expect(resolveLiveShot({ ...args, holeId: args.hole.id!, intent, seed: intent.previewSeed! }).rest)
        .toEqual(intent.previewRest);
    },
  );
});

describe("bank recoveries on a coarse green tile", () => {
  it("uses the physical sand lie to hold the landing", () => {
    const args = { ...bunkerFixture(), from: { x: 16.668271, y: 10.34697 } };
    // The fine bank occupies part of this coarse green tile. The actual
    // sand lie must still trigger a conservative landing.
    expect(args.snapshot.tiles[10 * args.snapshot.width + 16]).toBe("green");
    const contact = resolveLiveShot({ ...args, holeId: args.hole.id!, intent: followUpIntent(args), seed: 6100 });
    const recentOutcomes = [
      { ...contact, club: "Sand Wedge", from: { x: 16.644591, y: 10.426699 },
        rest: { x: 16.760508, y: 9.590715 }, lieAfter: "sand" as const },
      { ...contact, club: "Chip", from: { x: 16.760508, y: 9.590715 },
        rest: args.from, lieAfter: "sand" as const },
    ];
    const intent = followUpIntent({ ...args, recentOutcomes });
    let arrivals = 0, bunkerReturns = 0;
    for (let seed = 6100; seed < 6180; seed++) {
      const outcome = resolveLiveShot({ ...args, holeId: args.hole.id!, intent, seed });
      arrivals += Number(outcome.lieAfter === "green" || outcome.holed);
      bunkerReturns += Number(outcome.lieAfter === "sand");
      expect(outcome.penaltyStrokes).toBe(0);
    }
    // The cup-directed wedge held 10/80 strikes and returned 53 to sand.
    expect(arrivals).toBeGreaterThanOrEqual(65);
    expect(bunkerReturns).toBeLessThanOrEqual(12);
    expect(resolveLiveShot({ ...args, holeId: args.hole.id!, intent, seed: intent.previewSeed! }).rest)
      .toEqual(intent.previewRest);
  });
});
