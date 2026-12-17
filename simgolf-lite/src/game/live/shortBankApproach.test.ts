import { expect, it } from "vitest";
import type { Course, Terrain } from "../models/types";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";
import type { GolferCapabilities } from "./m47Types";
import type { Personality } from "./personality";

// Frozen cut-bank geometry: three elevation steps from sand to the green.
// The incoming ball is fixed; these seeds vary only its next strike.
it("avoids repeating a short chip into a raised green bank", () => {
  const rows = ["ffffsgsrsrrr", "ffffffrrrrrr", "ftffftrrrtrr", "ffffffrrrrrr", "ffffsssrrrrr", "ffffggsrrrrr", "ffffsgsrrrrr", "ffffffrrrrrr", "ftffftrrrtrr", "ffffffrrrrrr"];
  const levels = ["222233000000", "333333000000", "333333100000", "333333110000", "444444111100", "444444111111", "444444111111", "445555221111", "445555222211", "445555222222"];
  const terrain: Record<string, Terrain> = { f: "fairway", r: "rough", s: "sand", g: "green", t: "tee" };
  const course: Course = {
    name: "Cut bank", width: 12, height: 10,
    tiles: rows.flatMap(row => [...row].map(tile => terrain[tile])),
    elevations: levels.flatMap(row => [...row].map(Number)),
    holes: [{ id: "bank", tee: { x: 0, y: 5 }, green: { x: 5, y: 5 }, parMode: "MANUAL", parManual: 5 }],
    obstacles: [
      { x: 11, y: 0, type: "tree" },
      { x: 7, y: 1, type: "tree" },
      { x: 10, y: 1, type: "tree" },
      { x: 6, y: 2, type: "tree" },
      { x: 9, y: 2, type: "tree" },
      { x: 8, y: 3, type: "tree" },
      { x: 11, y: 3, type: "tree" },
      { x: 7, y: 4, type: "tree" },
      { x: 10, y: 4, type: "bush" },
      { x: 9, y: 5, type: "tree" },
      { x: 8, y: 6, type: "tree" },
      { x: 11, y: 6, type: "tree" },
      { x: 7, y: 7, type: "tree" },
      { x: 10, y: 7, type: "tree" },
      { x: 6, y: 8, type: "tree" },
      { x: 9, y: 8, type: "tree" },
      { x: 8, y: 9, type: "tree" },
      { x: 11, y: 9, type: "tree" },
    ], buildings: [], yardsPerTile: 3, baseGreenFee: 60, condition: .85,
  };
  const capabilities: GolferCapabilities = {
    version: 1,
    seed: 1234652807,
    power: 57.32552518653518,
    accuracy: 61.0560355461132,
    irons: 67.39500701171967,
    shortGame: 63.87727749656993,
    recovery: 67.27828209469813,
    consistency: 68.29628413892169,
    riskTolerance: 0.6242663824510098,
    challengeSeeking: 0.5800018556924228,
    sceneryAffinity: 0.6216523315105588,
    valueSensitivity: 0.44102874597534536,
    riskStyle: "balanced",
    strengths: [
      "consistency",
      "irons"
    ],
    weaknesses: [
      "power",
      "accuracy"
    ]
  };
  const personality: Personality = {
    skill: 0.6227877616882325,
    consistency: 0.7630406951718033,
    patience: 0.5694108056463301,
    spendPropensity: 0.5165908736363053,
    prefs: {
      difficulty: 0.36346849482506516,
      scenery: 0.24330466302111745,
      price: 0.11794250804930925
    },
    pacePreference: 0.708265908230096
  };
  const from = { x: 6.130767, y: 5.848309 }, lie = "sand";
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true });
  const intent = followUpIntent({ course, capabilities, personality, snapshot, hole: course.holes[0], from, lie, shotNumber: 8 });
  const outcomes = Array.from({ length: 32 }, (_, seed) => resolveLiveShot({ snapshot, capabilities,
    holeId: "bank", from, lie, intent, shotNumber: 8, seed: 8300 + seed }));
  expect(outcomes.filter(outcome => outcome.sharedOutcome?.collision.kind === "terrain")).toHaveLength(0);
  expect(outcomes.every(outcome => outcome.penaltyStrokes === 0 && Math.hypot(outcome.rest.x - from.x, outcome.rest.y - from.y) > .4)).toBe(true);
});
