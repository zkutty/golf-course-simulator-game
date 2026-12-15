import { describe, expect, it } from "vitest";
import { COURSE_HEIGHT as H, COURSE_WIDTH as W, STARTER_PARCEL_HEIGHT as SH, STARTER_PARCEL_WIDTH as SW } from "../models/constants";
import { createNewGame } from "./newGame";
import { generateNewGameLandscape, generateWildLandWithObstacles } from "./generateWildLand";
import { ACHIEVEMENTS, achievementProgress } from "../retention/achievements";
import { emptyCourseRecords } from "../retention/records";
import { normalizeLoadedSaveResult } from "../../utils/save";

describe("Real Parkland starter stands", () => {
  it.each([7, 42, 424242, 99001])("uses separated groups with clear sites and unchanged authority for seed %s", seed => {
    const zones = [{x: 90, y: 57}, {x: 141, y: 52}];
    const land = generateNewGameLandscape(W, H, seed, zones, "parkland", true);
    const open = generateNewGameLandscape(W, H, seed, zones, "parkland");
    expect(open.obstacles.every(p => p.origin !== "natural")).toBe(true);
    expect(land.elevations).toEqual(open.elevations);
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
    expect(loaded.payload.course.obstacles).toEqual(course.obstacles);
    const context={course,world,records:emptyCourseRecords(9),rating:0,tutorialCompleted:false,profitStreak:0,sculpted:false,recoveredDistress:false,perfectMood:false};
    const award=ACHIEVEMENTS.find(a=>a.id==="arboretum")!;
    expect(achievementProgress(award, context)).toBe(0);
    course.obstacles.push({x:120,y:76,type:"tree",origin:"player",plantId:"parkland-oak"});
    expect(achievementProgress(award,context)).toBe(1);
  });
});
