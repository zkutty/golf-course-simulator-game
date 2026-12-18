import { expect, it } from "vitest";
import type { Course, Terrain } from "../models/types";
import type { GolferCapabilities } from "./m47Types";
import { followUpIntent } from "./strategicOptions";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";

it("reduces dispersed bunker finishes on a windy fairway chip without consulting the committed seed", () => {
  const width = 40, height = 20;
  const tiles: Terrain[] = Array(width * height).fill("fairway");
  const green = { x: 30, y: 10 }, from = { x: 22.1, y: 10.15 };
  for (let y = 9; y <= 12; y++) for (let x = 29; x <= 32; x++) tiles[y * width + x] = "sand";
  for (const [dx, dy] of [[0, 0], [-1, 0], [0, 1]]) tiles[(green.y + dy) * width + green.x + dx] = "green";
  const course: Course = { name: "Windy chip", width, height, tiles, elevations: Array(width * height).fill(0),
    holes: [{ id: "windy-chip", tee: { x: 3, y: 10 }, green, parMode: "MANUAL", parManual: 4 }],
    obstacles: [], buildings: [], yardsPerTile: 3, baseGreenFee: 60, condition: .85 };
  const capabilities: GolferCapabilities = { version: 1, seed: 551, power: 72, accuracy: 72, irons: 72,
    shortGame: 65, recovery: 65, consistency: 72, riskTolerance: .5, challengeSeeking: .5,
    sceneryAffinity: .5, valueSensitivity: .5, riskStyle: "balanced", strengths: ["irons"], weaknesses: [] };
  const personality = { skill: .7, consistency: .7, patience: .5, spendPropensity: .5,
    prefs: { difficulty: 0, scenery: 0, price: 0 } };
  const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities, modernShotModel: true });
  snapshot.weather = { kind: "clear", temperatureF: 62, windMph: 23, rainInches: 0, carryMultiplier: .96, dispersionMultiplier: 1.192, paceMultiplier: 1, environment: { version: 1, mode: "directional", speedMph: 23, bearingDegrees: 359 } };
  const args = { course, hole: course.holes[0], snapshot, capabilities, personality, from, lie: "fairway", shotNumber: 2 };
  const initial = followUpIntent(args);
  const previous = resolveLiveShot({ snapshot, capabilities, holeId: "windy-chip", from, lie: "fairway",
    shotNumber: 2, intent: initial, seed: 1 });
  const intent = followUpIntent({ ...args, recentOutcomes: [{ from: { x: 5, y: 10 }, rest: from,
    sharedOutcome: previous.sharedOutcome }] });
  const sand = (selected: typeof intent) => Array.from({ length: 64 }, (_, index) => resolveLiveShot({
    snapshot, capabilities, holeId: "windy-chip", from, lie: "fairway", shotNumber: 3, intent: selected,
    seed: 91001 + Math.imul(index, 7919) }).lieAfter).filter(lie => lie === "sand").length;
  expect(sand(intent)).toBeLessThan(sand(initial));
  expect(intent.facts.some(fact => fact.detail.includes("independent-strikes:24"))).toBe(true);
  expect(resolveLiveShot({ snapshot, capabilities, holeId: "windy-chip", from, lie: "fairway", shotNumber: 3,
    intent, seed: intent.previewSeed! }).rest).toEqual(intent.previewRest);
});
