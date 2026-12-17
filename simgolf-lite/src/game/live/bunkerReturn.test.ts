import { expect, it } from "vitest";
import type { Course, Terrain } from "../models/types";
import type { GolferCapabilities } from "./m47Types";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("checks independent bunker strikes when one preview appears to hold the green", () => {
  const width = 110, height = 70;
  const tiles: Terrain[] = new Array(width * height).fill("fairway");
  const elevations = new Array(width * height).fill(4);
  // Recorded local geometry of a narrow green with a cut bunker bank.
  const terrainRows: Terrain[][] = [
    ["fairway", "fairway", "fairway", "fairway", "sand", "green", "sand", "rough", "sand", "rough", "rough"],
    ["fairway", "fairway", "fairway", "fairway", "fairway", "fairway", "rough", "rough", "rough", "rough", "rough"],
    ["fairway", "tee", "fairway", "fairway", "fairway", "tee", "rough", "rough", "rough", "tee", "rough"],
    ["fairway", "fairway", "fairway", "fairway", "fairway", "fairway", "rough", "rough", "rough", "rough", "rough"],
    ["fairway", "fairway", "fairway", "fairway", "sand", "sand", "sand", "rough", "rough", "rough", "rough"],
    ["fairway", "fairway", "fairway", "fairway", "green", "green", "sand", "rough", "rough", "rough", "rough"],
    ["fairway", "fairway", "fairway", "fairway", "sand", "green", "sand", "rough", "rough", "rough", "rough"],
    ["fairway", "fairway", "fairway", "fairway", "fairway", "fairway", "rough", "rough", "rough", "rough", "rough"],
    ["fairway", "tee", "fairway", "fairway", "fairway", "tee", "rough", "rough", "rough", "tee", "rough"],
    ["fairway", "fairway", "fairway", "fairway", "fairway", "fairway", "rough", "rough", "rough", "rough", "rough"],
    ["fairway", "fairway", "fairway", "fairway", "sand", "sand", "sand", "rough", "rough", "rough", "rough"],
  ];
  const elevationRows = [
    [2, 2, 2, 2, 3, 3, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 0, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 1, 0, 0, 0, 0],
    [3, 3, 3, 3, 3, 3, 1, 1, 0, 0, 0],
    [4, 4, 4, 4, 4, 4, 1, 1, 1, 1, 0],
    [4, 4, 4, 4, 4, 4, 1, 1, 1, 1, 1],
    [4, 4, 4, 4, 4, 4, 1, 1, 1, 1, 1],
    [4, 4, 5, 5, 5, 5, 2, 2, 1, 1, 1],
    [4, 4, 5, 5, 5, 5, 2, 2, 2, 2, 1],
    [4, 4, 5, 5, 5, 5, 2, 2, 2, 2, 2],
    [5, 5, 5, 5, 5, 5, 2, 2, 2, 2, 2],
  ];
  for (let y = 0; y < terrainRows.length; y++) for (let x = 0; x < terrainRows[y].length; x++) {
    tiles[(30 + y) * width + 94 + x] = terrainRows[y][x];
    elevations[(30 + y) * width + 94 + x] = elevationRows[y][x];
  }
  const course: Course = { name: "Sidehill bunker", width, height, tiles, elevations,
    holes: [{ id: "hole-11", tee: { x: 6, y: 35 }, green: { x: 99, y: 35 }, parMode: "MANUAL", parManual: 4 }],
    obstacles: [
      {"x": 103, "y": 29, "type": "tree"},
      {"x": 105, "y": 30, "type": "tree"},
      {"x": 101, "y": 31, "type": "tree"},
      {"x": 104, "y": 31, "type": "tree"},
      {"x": 100, "y": 32, "type": "tree"},
      {"x": 103, "y": 32, "type": "tree"},
      {"x": 102, "y": 33, "type": "tree"},
      {"x": 105, "y": 33, "type": "tree"},
      {"x": 101, "y": 34, "type": "tree"},
      {"x": 104, "y": 34, "type": "bush"},
      {"x": 103, "y": 35, "type": "tree"},
      {"x": 102, "y": 36, "type": "tree"},
      {"x": 105, "y": 36, "type": "tree"},
      {"x": 101, "y": 37, "type": "tree"},
      {"x": 104, "y": 37, "type": "tree"},
      {"x": 100, "y": 38, "type": "tree"},
      {"x": 103, "y": 38, "type": "tree"},
      {"x": 102, "y": 39, "type": "tree"},
      {"x": 105, "y": 39, "type": "tree"},
      {"x": 101, "y": 40, "type": "tree"},
      {"x": 104, "y": 40, "type": "tree"},
      {"x": 103, "y": 41, "type": "tree"},
    ], buildings: [], yardsPerTile: 3, baseGreenFee: 60, condition: .92, theme: "parkland" };
  const golfer: GolferCapabilities = {
    "version": 1,
    "seed": 1251430426,
    "power": 59.49985265748194,
    "accuracy": 60.97847245025649,
    "irons": 66.07564161507918,
    "shortGame": 65.22129258824717,
    "recovery": 69.54899810362481,
    "consistency": 63.90967054625145,
    "riskTolerance": 0.57647098655051,
    "challengeSeeking": 0.5630011138215907,
    "sceneryAffinity": 0.6690328924264759,
    "valueSensitivity": 0.44539796927943825,
    "riskStyle": "balanced",
    "strengths": [
      "recovery",
      "irons"
    ],
    "weaknesses": [
      "power",
      "accuracy"
    ]
  };
  const snapshot = liveCourseSnapshot({ course, capabilities: golfer, teeSet: "member", pinRotation: "A", modernShotModel: true });
  snapshot.weather = { kind: "rain", temperatureF: 54, windMph: 11, rainInches: .14, carryMultiplier: .9603, dispersionMultiplier: 1.1004, paceMultiplier: 1.08, environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 122 } };
  const from = { x: 99.674798, y: 36.040577 };
  const intent = followUpIntent({ course, hole: course.holes[0], snapshot, from, lie: "sand", capabilities: golfer,
    personality: { skill: .7, consistency: .7, patience: .5, spendPropensity: .5, prefs: { difficulty: 0, scenery: 0, price: 0 } }, shotNumber: 4 });
  const samples = Array.from({ length: 32 }, (_, i) => resolveLiveShot({ snapshot, capabilities: golfer, holeId: "hole-11",
    shotNumber: 5, from, lie: "sand", intent, seed: 29583925 + i }));
  expect(samples.every(sample => sample.penaltyStrokes === 0)).toBe(true);
  expect(samples.filter(sample => sample.holed || sample.lieAfter === "green").length).toBeGreaterThanOrEqual(28);
  expect(samples.filter(sample => sample.sharedOutcome?.collision.kind === "terrain").length).toBeLessThanOrEqual(1);
});
