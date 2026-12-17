import { expect, it } from "vitest";
import { DEFAULT_STATE } from "../gameState";
import { editorShotView } from "./shotView";

it("retains shot inputs across furniture edits only and never changes the live course", () => {
  const course = structuredClone(DEFAULT_STATE.course);
  const view = editorShotView(course);
  const bench = { kind: "bench" as const, x: 2, y: 3, rotation: 0 as const };
  const placed = { ...course, decorations: [bench] };
  expect(editorShotView(placed)).toBe(view);
  expect(view.decorations).toBeUndefined();
  expect(placed.decorations).toEqual([bench]);
  expect(editorShotView({ ...placed, obstacles: [...placed.obstacles] })).not.toBe(view);
  expect(editorShotView({ ...placed, tiles: [...placed.tiles] })).not.toBe(view);
  expect(editorShotView({ ...placed, holes: [...placed.holes] })).not.toBe(view);
  expect(editorShotView({ ...placed, elevations: [...placed.elevations] })).not.toBe(view);
});
