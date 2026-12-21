import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE } from "../models/defaults";
import type { Course, Point } from "../models/types";
import { createPathWalkingRouter, exportWalkingCache, importWalkingCache } from "../paths/pathMovementAdapter";
import { findWalkPath, findWalkPathCells, simplifyWalkCells } from "./walkPath";

function grid(): Course {
  return { ...DEFAULT_COURSE, width: 6, height: 5, tiles: Array(30).fill("fairway"),
    elevations: Array(30).fill(0), decorations: [], buildings: [], holes: [], obstacles: [] };
}

describe("walking routes shared by simulation and presentation", () => {
  it("preserves breadth-first ties, the expansion limit and exact same-tile endpoints", () => {
    const course = grid(), from = { x: 0, y: 0 }, to = { x: 2, y: 1 };
    expect(findWalkPathCells(course, from, to, 1)).toBeNull();
    expect(findWalkPathCells(course, from, to, 2)).toEqual([from, { x: 1, y: 0 }, to]);
    expect(findWalkPath(course, from, to, 2)).toEqual([{ x: 1, y: 0 }, to]);
    const near = { x: .3, y: .2 };
    expect(findWalkPath(course, from, near, 0)).toEqual([near]);
  });

  it("does not wrap rows or take a diagonal shortcut across a restricted corner", () => {
    const course = grid(), start = { x: 5, y: 0 }, end = { x: 4, y: 1 };
    course.tiles[4] = "water";
    expect(findWalkPathCells(course, start, end, 50, (x, y) => x !== 5 || y === 0)).toBeNull();
    expect(findWalkPathCells(course, start, end)).toEqual([start, { x: 5, y: 1 }, end]);
  });

  it("keeps the original cell proof independent of the corners after worker transfer", () => {
    const course = grid(), from = { x: 0, y: 1 }, to = { x: 5, y: 1 };
    course.tiles[8] = "water";
    const cache = new Map<string, Point[] | null>();
    createPathWalkingRouter(course, cache)(from, to);
    const entries = exportWalkingCache(course, cache);
    const [, corners, cells] = entries[0];
    expect(cells).toEqual(findWalkPathCells(course, from, to));
    expect(corners).toEqual(simplifyWalkCells(cells!));
    expect(corners!.length).toBeLessThan(cells!.length);
    const worker = new Map<string, Point[] | null>();
    importWalkingCache(course, worker, structuredClone(entries));
    expect(exportWalkingCache(course, worker)).toEqual(entries);
    corners![0].x = -1;
    expect(cells).toEqual(findWalkPathCells(course, from, to));
  });
});
