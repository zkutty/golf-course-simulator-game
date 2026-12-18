import { describe, expect, it } from "vitest";
import { DEFAULT_STATE } from "../gameState";
import type { Terrain } from "../models/types";
import { committedPlacement } from "./committedPlacement";

const before = { ...DEFAULT_STATE, course: { ...DEFAULT_STATE.course,
  width: 3, height: 2, tiles: Array<Terrain>(6).fill("rough") } };
const after = { ...before, world: { ...before.world, cash: before.world.cash - 42 },
  course: { ...before.course, tiles: ["rough", "path", "path", "rough", "path", "rough"] as Terrain[] } };
const stroke = { type: "PAINT_TILES" as const,
  tiles: [{ x: 1, y: 1 }, { x: 2, y: 0 }, { x: 0, y: 0 }, { x: 4, y: 0 }]
    .map(p => ({ ...p, terrain: "path" as const })) };

describe("committed placement", () => {
  it("rewards auto-connected tiles, skips clipped cells and charges at the last accepted input", () => {
    expect(committedPlacement(before, after, stroke, 300)).toEqual({
      x: 2, y: 0, at: 300, cost: 42, kind: "paint",
      tiles: [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }],
    });
  });

  it("shows the tee and cup together after the two-click hole commits", () => {
    const tee = { x: 1, y: 0 }, green = { x: 2, y: 1 };
    expect(committedPlacement(before, after, { type: "PLACE_HOLE", holeIndex: 0, tee, green }, 0))
      .toMatchObject({ kind: "markers", tiles: [tee, green], cost: 42 });
  });

  it("stays quiet on rejection, unchanged paint and unrelated course changes", () => {
    expect(committedPlacement(before, before, stroke, 0)).toBeNull();
    expect(committedPlacement(before, { ...before, course: { ...before.course, tiles: [...before.course.tiles] } }, stroke, 0)).toBeNull();
    expect(committedPlacement(before, after, { type: "REMOVE_OBSTACLE", x: 1, y: 1 }, 0)).toBeNull();
  });
});
