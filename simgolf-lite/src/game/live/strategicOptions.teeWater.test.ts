import { expect, it } from "vitest";
import type { Course, Terrain } from "../models/types";
import type { GolferCapabilities } from "./m47Types";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { generateStrategicHolePlan } from "./strategicOptions";

it("leaves a wooded tee beside water through a legal lane across independent strikes", () => {
  const width = 110, height = 25;
  const tiles: Terrain[] = new Array(width * height).fill("fairway");
  const tee = { x: 103, y: 12 }, green = { x: 10, y: 12 };
  tiles[12 * width + 103] = "tee";
  for (let x = 100; x <= 102; x++) tiles[12 * width + x] = "water";
  tiles[12 * width + 10] = "green";
  const course: Course = { name: "Wooded water launch", width, height, tiles,
    elevations: new Array(width * height).fill(0), holes: [{ id: "launch", tee, green, parMode: "MANUAL", parManual: 4 }],
    obstacles: [{ type: "tree", x: 100, y: 12 }], buildings: [], yardsPerTile: 3, baseGreenFee: 60, condition: .85 };
  const capabilities: GolferCapabilities = { version: 1, seed: 1150764712, power: 86, accuracy: 90, irons: 90,
    shortGame: 91, recovery: 92, consistency: 89, riskTolerance: .75, challengeSeeking: .77,
    sceneryAffinity: .6, valueSensitivity: .33, riskStyle: "aggressive", strengths: ["recovery", "shortGame"], weaknesses: ["power", "consistency"] };
  const personality = { skill: .87, consistency: .96, patience: .67, spendPropensity: .5,
    prefs: { difficulty: .59, scenery: .19, price: .34 } };
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true });
  const intent = generateStrategicHolePlan({ course, hole: course.holes[0], par: 4, snapshot, capabilities, personality }).chosen;
  expect(intent.club).toBe("Pitching Wedge");
  for (let index = 0; index < 32; index++) {
    const shot = resolveLiveShot({ snapshot, capabilities, from: tee, lie: "tee", holeId: "launch", shotNumber: 1,
      intent, seed: Math.imul(index + 1, 0x9e3779b9) >>> 0 });
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.rest.x).toBeLessThan(tee.x - 3);
  }
});
