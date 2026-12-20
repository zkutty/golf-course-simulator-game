import { expect, it } from "vitest";
import type { Course, Terrain } from "../models/types";
import type { GolferCapabilities } from "./m47Types";
import { followUpIntent, generateRecoveryCandidates } from "./strategicOptions";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import fixture from "./woodlandTrunkExit.fixture.json";

it("compares a short trunk exit that would leave the next shot deeper in the wood", () => {
  const width = 125, height = 65;
  const tiles: Terrain[] = Array(width * height).fill("rough");
  const elevations: number[] = Array(width * height).fill(1);
  const terrain: Record<string, Terrain> = { r: "rough", d: "deep_rough", f: "fairway", g: "green", t: "tee", w: "water", s: "sand", a: "waste_area", l: "wetland" };
  fixture.terrain.forEach((row, y) => [...row].forEach((cell, x) => { tiles[(y + 45) * width + x + 102] = terrain[cell]; }));
  fixture.elevations.forEach((row, y) => [...row].forEach((cell, x) => { elevations[(y + 45) * width + x + 102] = Number(cell); }));
  const hole = { id: "hole-8", tee: fixture.from, green: { x: 108, y: 54 }, parMode: "AUTO" as const };
  const course: Course = { name: "Woodland trunk exit", width, height, tiles, elevations, holes: [hole],
    obstacles: fixture.obstacles as Course["obstacles"], buildings: [], yardsPerTile: 10, condition: .85, baseGreenFee: 60 };
  const capabilities = fixture.capabilities as GolferCapabilities;
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
  const args = { course, hole, capabilities, personality: fixture.personality, snapshot,
    from: fixture.from, lie: "rough", shotNumber: 2 };
  const original = generateRecoveryCandidates({ ...args, sampleCount: 1 })[0];
  const chosen = followUpIntent(args);
  const leave = (point: { x: number; y: number }) => Math.hypot(point.x - hole.green.x, point.y - hole.green.y) * 10;
  expect(chosen.target.y).toBeGreaterThan(original.target.y);
  const play = (intent: typeof chosen, seed: number) => resolveLiveShot({ snapshot, capabilities,
    holeId: hole.id, shotNumber: 3, from: args.from, lie: args.lie, intent, seed });
  expect(leave(play(chosen, fixture.seed).rest)).toBeLessThan(leave(args.from));
  const hash = (value: string) => {
    let result = 2166136261;
    for (const character of value) { result ^= character.charCodeAt(0); result = Math.imul(result, 16777619); }
    return result >>> 0;
  };
  const seeds = Array.from({ length: 64 }, (_, i) => hash(`woodland-validation:${i}`));
  const before = seeds.map(seed => play(original, seed));
  const after = seeds.map(seed => play(chosen, seed));
  const contacts = (shots: typeof after) => shots.filter(shot => shot.sharedOutcome?.collision.kind === "obstacle").length;
  const meanLeave = (shots: typeof after) => shots.reduce((sum, shot) => sum + leave(shot.rest), 0) / shots.length;
  expect(contacts(after)).toBeLessThan(contacts(before));
  expect(meanLeave(after)).toBeLessThan(meanLeave(before) - 10);
  expect(after.every(shot => !shot.penaltyStrokes && leave(shot.rest) < leave(args.from))).toBe(true);
});
