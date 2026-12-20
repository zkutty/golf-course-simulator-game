import { expect, it } from "vitest";
import type { Course, Terrain } from "../models/types";
import type { GolferCapabilities } from "./m47Types";
import { generateStrategicHolePlan } from "./strategicOptions";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import fixture from "./teeCanopy.fixture.json";

it.each([false, true])("keeps a rainy five-iron tee dispersion corridor clear of a raised crown (wide=%s)", wide => {
  const width = 150, height = 100;
  const tiles: Terrain[] = Array(width * height).fill("rough");
  const elevations: number[] = Array(width * height).fill(2);
  const terrain: Record<string, Terrain> = { r: "rough", d: "deep_rough", f: "fairway", g: "green", t: "tee", w: "water", s: "sand", a: "waste_area", l: "wetland" };
  fixture.terrain.forEach((row, y) => [...row].forEach((cell, x) => { tiles[(y + 65) * width + x + 108] = terrain[cell]; }));
  fixture.elevations.forEach((row, y) => [...row].forEach((cell, x) => { elevations[(y + 65) * width + x + 108] = Number(cell); }));
  if (wide) for (let x = 117; x <= 135; x++) for (const y of [77, 79]) tiles[y * width + x] = "fairway";
  const hole = { id: "hole-4", tee: { x: 137, y: 78 }, green: { x: 115, y: 78 }, parMode: "AUTO" as const };
  const course: Course = { name: "Raised canopy tee", width, height, tiles, elevations, holes: [hole],
    obstacles: [{ x: 132, y: 75, type: "tree" }, { x: 133, y: 73, type: "tree" }, { x: 122, y: 80, type: "bush" }],
    buildings: [], yardsPerTile: 10, condition: .85, baseGreenFee: 60 };
  const capabilities: GolferCapabilities = { version: 1, seed: 863340823, power: 38.11411869803276,
    accuracy: 41.00416442274713, irons: 41.908745497744604, shortGame: 40.828342497185574,
    recovery: 51.59858587677063, consistency: 51.23947744668801, riskTolerance: .3748756699666999,
    challengeSeeking: .256207561684711, sceneryAffinity: .7184043853264303, valueSensitivity: .6443513152934611,
    riskStyle: "balanced", strengths: ["recovery", "consistency"], weaknesses: ["power", "shortGame"] };
  const personality = { skill: .42461517659015957, consistency: .5458489592559636, patience: .46491809939965606,
    spendPropensity: .6515860956255346, prefs: { difficulty: -.2550576558429748, scenery: .43680877065286045, price: -.2887026305869222 } };
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
  const args = { course, hole, capabilities, personality, snapshot, par: 4 };
  const original = generateStrategicHolePlan({ ...args, includeSelectedPreview: false }).chosen;
  const play = (intent: typeof original, seed: number) => resolveLiveShot({ snapshot, capabilities, from: hole.tee,
    lie: "tee", holeId: hole.id, shotNumber: 1, intent, seed });
  expect(original.club).toBe("5 Iron");
  expect(play(original, 2285257127).sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  const plan = generateStrategicHolePlan(args);
  const chosen = plan.chosen;
  expect(plan.rejected.some(option => option.intentId === original.id)).toBe(true);
  expect(plan.rejected.some(option => option.intentId === chosen.id)).toBe(false);
  expect(snapshot.obstacles).toEqual(course.obstacles);
  expect(chosen.club).toBe("5 Iron");
  expect(chosen.target.y).toBeGreaterThan(original.target.y);
  for (const seed of [2285257127, ...Array.from({ length: 32 }, (_, i) => Math.imul(i + 1, 0x9e3779b9) >>> 0)]) {
    const shot = play(chosen, seed);
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.carryYards).toBeGreaterThan(85);
  }
  const openCourse = { ...course, obstacles: [] };
  const openSnapshot = { ...snapshot, obstacles: [] };
  const open = generateStrategicHolePlan({ ...args, course: openCourse, snapshot: openSnapshot }).chosen;
  expect(open.target).toEqual(original.target);
  expect(open.id).toBe(original.id);
});
