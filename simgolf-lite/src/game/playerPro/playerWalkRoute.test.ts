import { describe, expect, it } from "vitest";
import type { PlayerRoundCourseSnapshot } from "../models/playerProTypes";
import { createControlledRoundSnapshotV2 } from "../rules/roundSnapshot";
import { playerWalkRoute } from "./playerWalkRoute";

function ground() {
  return { width: 24, height: 12, yardsPerTile: 5, tiles: Array(288).fill("fairway"), elevations: Array(288).fill(0), obstacles: [] } as unknown as PlayerRoundCourseSnapshot;
}
const from = { x: 2.5, y: 5.5 }, to = { x: 8.5, y: 5.5 };

describe("bounded presentation ground routes", () => {
  it("keeps the real endpoints and exact tile distance on clear legal ground", () => {
    const course = ground();
    expect(playerWalkRoute(course, from, to, 80)).toEqual({ points: [from, to], distance: 6 });
    expect(playerWalkRoute(course, to, from, 80)).toEqual({ points: [to, from], distance: 6 });
  });

  it.each(["water", "wetland", "out_of_bounds", "unknown"])("detours deterministically around a local %s tile", terrain => {
    const course = ground();
    course.tiles[5 * course.width + 5] = terrain;
    const route = playerWalkRoute(course, from, to, 80)!;
    expect(route).toBeDefined();
    expect(route.points[0]).toEqual(from);
    expect(route.points.at(-1)).toEqual(to);
    expect(route.distance).toBeGreaterThan(6);
    expect(route).toEqual(playerWalkRoute(course, from, to, 80));
    for (let index = 1; index < route.points.length; index++) {
      const a = route.points[index - 1]!, b = route.points[index]!;
      for (let step = 0; step <= 100; step++) {
        const x = Math.floor(a.x + (b.x - a.x) * step / 100), y = Math.floor(a.y + (b.y - a.y) * step / 100);
        expect(course.tiles[y * course.width + x]).toBe("fairway");
      }
    }
  });

  it.each(["tree", "bush", "rock"])("walks around a %s with ground clearance", type => {
    const course = ground();
    course.obstacles.push({ x: 5.5, y: 5.5, type });
    const route = playerWalkRoute(course, from, to, 80)!;
    expect(route.points.length).toBeGreaterThan(2);
    const radius = type === "tree" ? .45 : type === "bush" ? .85 : .75;
    for (let index = 1; index < route.points.length; index++) {
      const a = route.points[index - 1]!, b = route.points[index]!;
      for (let step = 0; step <= 100; step++) {
        expect(Math.hypot(a.x + (b.x - a.x) * step / 100 - 5.5, a.y + (b.y - a.y) * step / 100 - 5.5)).toBeGreaterThan(radius);
      }
    }
  });

  it("keeps the Heron rock detour under 80 yards without first backtracking to the origin cell center", () => {
    const course = ground();
    course.yardsPerTile = 10;
    course.tiles = course.tiles.map((_, index) => index % course.width < 7 ? "green" : "fairway");
    // Translate the committed fixture by (-60, -70), preserving sub-tile positions.
    const origin = { x: 9.13537, y: 4.966917 }, rest = { x: 2.065247, y: 4.288299 };
    const rock = { x: 7, y: 5, type: "rock" };
    course.obstacles.push(rock);
    const route = playerWalkRoute(course, origin, rest, 80);
    expect(route).toBeDefined();
    expect(route!.points[0]).toEqual(origin);
    expect(route!.points.at(-1)).toEqual(rest);
    expect(route!.points.length).toBeGreaterThan(2);
    expect(route!.distance * course.yardsPerTile).toBeLessThanOrEqual(80);
    let length = 0;
    for (let index = 1; index < route!.points.length; index++) {
      const a = route!.points[index - 1]!, b = route!.points[index]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((rock.x - a.x) * dx + (rock.y - a.y) * dy) / (dx * dx + dy * dy)));
      expect(Math.hypot(rock.x - a.x - dx * t, rock.y - a.y - dy * t)).toBeGreaterThan(.75);
      length += Math.hypot(dx, dy);
    }
    expect(route!.distance).toBeCloseTo(length);
    expect(playerWalkRoute(course, origin, rest, 80)).toEqual(route);
  });

  it("can enter the legal grid beside an obstructed origin-cell center", () => {
    const course = ground();
    course.yardsPerTile = 10;
    const origin = { x: 9.02, y: 4.02 }, rest = { x: 2.02, y: 4.02 };
    course.obstacles.push({ x: 9.5, y: 4.5, type: "tree" }, { x: 6.5, y: 4, type: "rock" });
    const route = playerWalkRoute(course, origin, rest, 80);
    expect(route).toBeDefined();
    expect(route!.points[0]).toEqual(origin);
    expect(route!.points.at(-1)).toEqual(rest);
    expect(route!.distance * course.yardsPerTile).toBeLessThanOrEqual(80);
    expect(route!.points).not.toContainEqual({ x: 9.5, y: 4.5 });
  });

  it("cuts for impassable water, cliffs, unknown elevation, unsafe starts and out-of-bounds", () => {
    const water = ground(), cliff = ground(), unknown = ground(), start = ground();
    for (let y = 0; y < water.height; y++) water.tiles[y * water.width + 5] = "water";
    for (let y = 0; y < cliff.height; y++) for (let x = 5; x < cliff.width; x++) cliff.elevations[y * cliff.width + x] = 8;
    unknown.elevations = [];
    start.obstacles.push({ ...from, type: "tree" });
    for (const course of [water, cliff, unknown, start]) expect(playerWalkRoute(course, from, to, 80)).toBeUndefined();
    expect(playerWalkRoute(ground(), { x: -1, y: 5 }, to, 80)).toBeUndefined();
  });

  it("obeys frozen rules bounds and penalty masks even on fairway", () => {
    const legal = ground(), cells = legal.width * legal.height;
    const snapshot = createControlledRoundSnapshotV2({ width: legal.width, height: legal.height,
      inBounds: Array<boolean>(cells).fill(true), penaltyMask: Array<boolean>(cells).fill(false), holeClassifications: [] });
    if (snapshot.ok) legal.rulesSnapshot = snapshot.value;
    expect(playerWalkRoute(legal, from, to, 80)).toBeDefined();
    for (const penalty of [false, true]) {
      const course = ground(), cells = course.width * course.height;
      const inBounds = Array<boolean>(cells).fill(true), penaltyMask = Array<boolean>(cells).fill(false);
      for (let y = 0; y < course.height; y++) {
        if (penalty) penaltyMask[y * course.width + 5] = true;
        else inBounds[y * course.width + 5] = false;
      }
      const result = createControlledRoundSnapshotV2({ width: course.width, height: course.height, inBounds, penaltyMask, holeClassifications: [] });
      expect(result.ok).toBe(true);
      if (result.ok) course.rulesSnapshot = result.value;
      expect(playerWalkRoute(course, from, to, 80)).toBeUndefined();
    }
  });

  it("forbids corner cutting and routes whose detour exceeds the yard budget", () => {
    const corner = ground();
    corner.tiles[5 * corner.width + 6] = "water";
    corner.tiles[6 * corner.width + 5] = "water";
    expect(playerWalkRoute(corner, { x: 5.5, y: 5.5 }, { x: 6.5, y: 6.5 }, Math.SQRT2 * 5 + .01)).toBeUndefined();
    const course = ground();
    course.tiles[5 * course.width + 5] = "water";
    expect(playerWalkRoute(course, from, to, 30)).toBeUndefined();
    expect(playerWalkRoute(ground(), from, { x: 19.5, y: 5.5 }, 80)).toBeUndefined();
  });
});
