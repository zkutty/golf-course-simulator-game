import { expect, it } from "vitest";
import { courseForCourseSetup } from "../models/courseSetup";
import type { Course, Hole, Terrain } from "../models/types";
import { scoreSelectedCourseHole } from "../sim/holes";
import { DEFAULT_STATE } from "../gameState";
import { editorMinimapView, editorShotSetupView, editorShotView } from "./shotView";

it("retains shot inputs across furniture and flat building edits without changing the live course", () => {
  const course = structuredClone(DEFAULT_STATE.course);
  const view = editorShotView(course);
  const bench = { kind: "bench" as const, x: 2, y: 3, rotation: 0 as const };
  const building = { type: "snack_bar" as const, x: 2, y: 5 };
  const placed = { ...course, decorations: [bench], buildings: [building] };
  expect(editorShotView(placed)).toBe(view);
  expect(view.decorations).toBeUndefined();
  expect(view.buildings).toEqual([]);
  expect(placed.decorations).toEqual([bench]);
  expect(placed.buildings).toEqual([building]);
  expect(editorShotView({ ...placed, decorations: [], buildings: [] })).toBe(view);
  expect(editorShotView({ ...placed, obstacles: [...placed.obstacles] })).not.toBe(view);
  expect(editorShotView({ ...placed, tiles: [...placed.tiles] })).not.toBe(view);
  expect(editorShotView({ ...placed, holes: [...placed.holes] })).not.toBe(view);
  expect(editorShotView({ ...placed, elevations: [...placed.elevations] })).not.toBe(view);
});

it("reuses unchanged setups and preserves alternate tee, pin, par, and score data", () => {
  const tee = { x: 2, y: 3 };
  const green = { x: 16, y: 3 };
  const hole: Hole = {
    tee, green, parMode: "MANUAL", parManual: 3,
    teeBoxes: { member: { ...tee }, forward: { x: 5, y: 3 } },
    pinPositions: { A: { ...green }, B: { x: 16, y: 4 } },
    parByTee: { forward: { mode: "MANUAL", par: 4 } },
  };
  const width = 20, height = 10;
  const course: Course = { ...DEFAULT_STATE.course, width, height, estate: undefined, property: undefined,
    holes: [hole], tiles: Array<Terrain>(width * height).fill("fairway"), elevations: Array<number>(width * height).fill(0) };
  const view = editorShotView(course);
  expect(editorShotSetupView(view, "member", "A")).toBe(view);
  const forward = editorShotSetupView(view, "forward", "B");
  expect(forward).toEqual(courseForCourseSetup(view, "forward", "B"));
  expect(editorShotSetupView({ ...view, elevations: view.elevations.slice() }, "forward", "B").holes[0]).toBe(forward.holes[0]);
  expect(scoreSelectedCourseHole(forward, 0)).toEqual(scoreSelectedCourseHole(courseForCourseSetup(course, "forward", "B"), 0));
});


it("keeps the overview backing stable during tree edits without hiding obstacles from scoring", () => {
  const course = DEFAULT_STATE.course;
  const planted = { ...course, obstacles: [...course.obstacles, { type: "tree" as const, x: 7, y: 9 }] };
  expect(editorMinimapView(planted)).toBe(editorMinimapView(course));
  expect(editorShotView(planted).obstacles).toBe(planted.obstacles);
  expect(editorMinimapView({ ...planted, holes: [...course.holes] })).not.toBe(editorMinimapView(course));
});
