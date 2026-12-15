import { expect, it } from "vitest";
import { DEFAULT_COURSE } from "../models/defaults";
import type { Course, Terrain } from "../models/types";
import { parklandReeds } from "./parklandReeds";

it("keeps a gap between clumps on the dry bank and yields to edits and reservations", () => {
  const course: Course = { ...DEFAULT_COURSE, theme: "parkland", width: 25, height: 12,
    tiles: Array.from({length:300}, (_,i): Terrain => i < 125 ? "water" : "rough") };
  const blocked = new Set([128, 129]);
  const stand = parklandReeds(course, blocked, 42);
  expect(stand.length).toBeGreaterThan(3);
  expect(stand.length).toBeLessThan(20);
  const cells = stand.map(a => a.tile.y * course.width + a.tile.x);
  expect(new Set(cells).size).toBe(cells.length);
  expect(cells.every(i => i >= 125 && i < 150 && !blocked.has(i))).toBe(true);
  expect(parklandReeds(course, blocked, 3)).toEqual(stand.slice(0,3));
  course.tiles[cells[0]] = "path";
  expect(parklandReeds(course, blocked, 42).map(a => a.tile)).not.toContainEqual(stand[0].tile);
  expect(parklandReeds(course, blocked, 0)).toEqual([]);
  expect(parklandReeds({...course,theme:"links"},blocked,42)).toEqual([]);
});
