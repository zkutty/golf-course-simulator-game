import { describe, expect, it } from "vitest";
import { COURSE_HEIGHT as H, COURSE_WIDTH as W, STARTER_PARCEL_HEIGHT as SH, STARTER_PARCEL_WIDTH as SW } from "../models/constants";
import { createNewGame } from "./newGame";
import { generateNewGameLandscape, generateWildLandWithObstacles } from "./generateWildLand";
import { ACHIEVEMENTS, achievementProgress } from "../retention/achievements";
import { emptyCourseRecords } from "../retention/records";
import { normalizeLoadedSaveResult } from "../../utils/save";

describe("Real Parkland starter stands", () => {
  it.each([7, 42, 424242, 99001])("uses separated groups with clear sites and bounded relief for seed %s", seed => {
    const zones = [{x: 90, y: 57}, {x: 141, y: 52}];
    const land = generateNewGameLandscape(W, H, seed, zones, "parkland", true);
    const open = generateNewGameLandscape(W, H, seed, zones, "parkland");
    expect(open.obstacles.every(p => p.origin !== "natural")).toBe(true);
    const legacy = generateNewGameLandscape(W, H, seed, zones, "parkland", true, 1);
    expect(legacy.elevations).toEqual(open.elevations);
    const changed = land.elevations.flatMap((v, i) => v !== open.elevations[i] ? [i] : []);
    expect(changed.every(i => Math.abs(land.elevations[i] - open.elevations[i]) === 1
      && zones.every(z => Math.hypot(i % W - z.x, Math.floor(i / W) - z.y) > 5))).toBe(true);
    if (seed === 424242) expect(changed.length).toBeGreaterThan(100);
    const patches = land.tiles.flatMap((t, i) => t !== open.tiles[i] ? [i] : []);
    expect(patches.length).toBeLessThan(SW * SH * .10);
    expect(patches.every(i => open.tiles[i] === "rough" && land.tiles[i] === "deep_rough")).toBe(true);
    if (seed === 424242) expect(patches.length).toBeGreaterThan(200);
    const natives = land.obstacles.filter(p => p.origin === "natural");
    const occupied = new Set(land.obstacles.map(p => p.y * W + p.x));
    expect(occupied.size).toBe(land.obstacles.length);
    expect(natives.length).toBeLessThanOrEqual(Math.floor(SW * SH / 62));
    for (const p of natives) {
      expect(p.type).toBe("tree");
      expect(Math.abs(p.x - W / 2)).toBeLessThan(SW / 2);
      expect(Math.abs(p.y - H / 2)).toBeLessThan(SH / 2);
      expect(Math.hypot(p.x - W / 2, p.y - H / 2)).toBeGreaterThan(10);
      expect(zones.every(z => Math.hypot(p.x - z.x, p.y - z.y) > 2)).toBe(true);
      expect(["rough", "deep_rough"]).toContain(land.tiles[p.y * W + p.x]);
      expect(natives.some(q => p !== q && Math.hypot(p.x - q.x, p.y - q.y) <= Math.sqrt(5))).toBe(true);
    }
    if (seed === 424242) {
      expect(natives.length).toBeGreaterThan(70);
      expect(new Set(natives.map(p => Math.floor(p.x / 20) + "," + Math.floor(p.y / 20))).size).toBeGreaterThan(10);
    }
    expect(generateWildLandWithObstacles(W, H, seed, zones, "parkland").obstacles.some(p => p.origin === "natural")).toBe(false);
  });
  it("persists natural stands and counts player plantings alone for tree awards", () => {
    const {course,world}=createNewGame({mode:"sandbox",theme:"parkland",seed:424242,courseName:"Woodside",starterWoodland:true,experienceProfile:"classic",economicPressure:"balanced"});
    const loaded = normalizeLoadedSaveResult(JSON.parse(JSON.stringify({schemaVersion:9,savedAt:1,course,world})));
    if (!loaded.ok) throw new Error("Could not reload the starter parcel");
    expect(loaded.payload.world.starterWoodland).toBe(true);
    expect(loaded.payload.world.woodlandVersion).toBe(2);
    expect(loaded.payload.course.elevations).toEqual(course.elevations);
    expect(loaded.payload.course.obstacles).toEqual(course.obstacles);
    const context={course,world,records:emptyCourseRecords(9),rating:0,tutorialCompleted:false,profitStreak:0,sculpted:false,recoveredDistress:false,perfectMood:false};
    const award=ACHIEVEMENTS.find(a=>a.id==="arboretum")!;
    expect(achievementProgress(award, context)).toBe(0);
    course.obstacles.push({x:120,y:76,type:"tree",origin:"player",plantId:"parkland-oak"});
    expect(achievementProgress(award,context)).toBe(1);
  });
});

it("redistributes the same starter trees into pairs, medium groups and spreading woods", () => {
  const create = (woodlandVersion: 1 | 2) => createNewGame({
    mode: "sandbox", theme: "parkland", courseName: "Orchard", seed: 424242,
    starterWoodland: true, woodlandVersion,
  });
  const legacy = create(1);
  const current = create(2);
  const preview = generateNewGameLandscape(W, H, 424242, [], "parkland", true);
  expect(legacy.world.woodlandVersion).toBe(1);
  expect(legacy.course.obstacles).toHaveLength(current.course.obstacles.length);
  expect(preview.elevations).toEqual(current.course.elevations);
  expect(preview.tiles).toEqual(current.course.tiles);
  const native = (obstacles: typeof preview.obstacles) => obstacles.filter(o => o.origin === "natural");
  expect(native(preview.obstacles)).toEqual(native(current.course.obstacles));
  const pending = new Set(native(current.course.obstacles));
  const sizes: number[] = [];
  for (const first of pending) {
    pending.delete(first);
    const group = [first];
    for (const p of group) for (const q of pending) {
      if ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 > 5) continue;
      pending.delete(q);
      group.push(q);
    }
    sizes.push(group.length);
  }
  expect(sizes).toContain(2);
  expect(sizes.some(n => n >= 4 && n <= 6)).toBe(true);
  expect(sizes.filter(n => n >= 9).length).toBeGreaterThanOrEqual(2);
});
