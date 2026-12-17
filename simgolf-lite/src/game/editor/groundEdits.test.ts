import { describe, expect, it } from "vitest";
import { applyAction } from "../../core/reducer";
import { DEFAULT_STATE } from "../gameState";
import { treeCareTiles } from "../geometry/treeFootprint";
import { decorationTiles } from "../models/decorations";
import { quoteBuildingPlacement } from "../models/buildings";
import { previewTerrainStroke } from "../models/terrainStroke";
import type { Decoration, Terrain } from "../models/types";
import { crossingDetour, planGroundMove } from "./groundEdits";
import { emptyEditorEditHistory, recordEditorEdit, redoEditorEdit, undoEditorEdit } from "./editorHistory";

function fresh() {
  const state = structuredClone(DEFAULT_STATE);
  Object.assign(state.course, { width: 20, height: 16, tiles: Array<Terrain>(320).fill("fairway"),
    elevations: Array(320).fill(2), buildings: [], obstacles: [], decorations: [], estate: undefined, property: undefined });
  state.world.cash = 100_000;
  state.world.reputation = 100;
  return state;
}
const at = { x: 8, y: 8 };
const to = { x: 10, y: 9 };
const capital = { spent: 0, refunded: 0, byTerrainSpent: {}, byTerrainTiles: {} };
const tree = { type: "PLACE_OBSTACLE", ...at, obstacleType: "tree" } as const;
const bench = { type: "PLACE_DECORATION", decoration: { ...at, kind: "bench", rotation: 0 } } as const;
const shop = { type: "PLACE_BUILDING", ...at, buildingType: "snack_bar" } as const;

describe("ground ownership", () => {
  it("uses the same site in all six placement orders", () => {
    for (const a of [tree, bench, shop]) for (const b of [tree, bench, shop]) {
      if (a === b) continue;
      const start = fresh();
      const first = applyAction(start, a);
      expect(first.course).not.toBe(start.course);
      const second = applyAction(first, b);
      expect(second.course).toBe(first.course);
      expect(second.world.cash).toBe(first.world.cash);
    }
  });

  it("guards alternate positions and both directions of marker placement", () => {
    const before = fresh();
    before.course.holes[0].pinPositions = { C: at };
    before.course.holes[0].teeBoxes = { championship: to };
    for (const action of [tree, bench, shop, { ...tree, ...to }]) {
      expect(applyAction(before, action).course).toBe(before.course);
    }
    const occupied = applyAction(fresh(), bench);
    expect(applyAction(occupied, { type: "SET_TEE_BOX", holeIndex: 0, position: at, teeSet: "forward" }).course).toBe(occupied.course);
    expect(quoteBuildingPlacement(occupied.course, "snack_bar", at.x - 1, at.y - 1).ok).toBe(false);
  });

  it("rejects a flooded site without charging or painting adjacent cells", () => {
    for (const action of [bench, shop]) {
      const state = applyAction(fresh(), action);
      const points = [to, at];
      const quote = previewTerrainStroke(state.course, points, "water", state.world.cash, 1, 100);
      expect(quote).toMatchObject({ blockedBySite: true, net: 0, changedCount: 0, elevationDeltas: [] });
      expect(applyAction(state, { type: "PAINT_TILES", tiles: points.map(p => ({ ...p, terrain: "water" })) }).course).toBe(state.course);
    }
  });

  it("relocates the actual planting without a second charge and preserves newer paint", () => {
    const start = applyAction(fresh(), { ...tree, obstacleType: "bush" });
    const painted = applyAction(start, { type: "PAINT_TILES", tiles: [{ ...at, terrain: "path" }] });
    const move = { type: "MOVE_GROUND_OBJECT", kind: "nature", from: at, to } as const;
    const moved = applyAction(painted, move);
    expect(moved.course.obstacles).toEqual([{ ...start.course.obstacles[0], ...to }]);
    expect(moved.world.cash).toBe(painted.world.cash);
    expect(treeCareTiles(moved.course)[168]).toBe("path");
    expect(treeCareTiles(moved.course)[190]).toBe("rough");
    const cleared = applyAction(moved, { type: "REMOVE_OBSTACLE", ...to });
    expect(treeCareTiles(cleared.course)[190]).toBe("fairway");
    expect(cleared.course.tiles[168]).toBe("path");
    expect(planGroundMove(start.course, { ...move, to: { x: 20, y: 0 } })).toBeNull();
    const native = fresh();
    native.course.obstacles = [{ ...at, type: "tree", origin: "natural" }];
    expect(applyAction(native, move).course).toBe(native.course);
  });

  it("keeps unrelated receipts and ignores rejected placements in history", () => {
    const before = fresh(), after = applyAction(before, bench);
    const history = recordEditorEdit(emptyEditorEditHistory(), before, after, capital, bench);
    const rejected = applyAction(after, tree);
    expect(recordEditorEdit(history, after, rejected, capital, tree)).toBe(history);
    const updated = { ...after, world: { ...after.world, cash: after.world.cash + 300, reputation: 75 } };
    const undo = undoEditorEdit(history, updated, capital)!;
    expect(undo.snapshot.world).toMatchObject({ cash: before.world.cash + 300, reputation: 75 });
    expect(redoEditorEdit(undo.history, undo.snapshot, capital)?.snapshot.world.cash).toBe(updated.world.cash);
    const changed = { ...after.course, decorations: [] };
    expect(undoEditorEdit(history, { ...after, course: changed }, capital)).toBeNull();
  });

  it.each(["bridge", "boardwalk"] as const)("checks both approaches and the full %s bed", kind => {
    const state = fresh();
    const wet = kind === "bridge" ? "water" : "wetland";
    for (let y = 0; y < 16; y++) for (let x = 9; x <= 11; x++) state.course.tiles[y * 20 + x] = wet;
    const deck: Decoration = { ...at, kind, rotation: 0, span: 3 };
    const built = applyAction(state, { type: "PLACE_DECORATION", decoration: deck });
    expect(built.course.decorations).toHaveLength(1);
    expect(crossingDetour(built.course, built.course.decorations![0])).toEqual({ oldSteps: 4, newSteps: null });
    for (const p of decorationTiles(deck)) {
      const terrain = p.x === 8 || p.x === 12 ? wet : "rough";
      expect(applyAction(built, { type: "PAINT_TILES", tiles: [{ ...p, terrain }] }).course).toBe(built.course);
      const cleared = applyAction(built, { type: "REMOVE_DECORATION", ...p });
      expect(cleared.course.decorations).toHaveLength(0);
      expect(cleared.course.tiles).toEqual(state.course.tiles);
    }
    const moved = applyAction(built, { type: "MOVE_GROUND_OBJECT", kind: "decor", from: { x: 10, y: 8 }, to: { ...at, y: 10 } });
    expect(moved.course.decorations).toMatchObject([{ ...deck, y: 10 }]);
    expect(moved.world.cash).toBe(built.world.cash);
    expect(crossingDetour(built.course, built.course.decorations![0], moved.course.decorations![0])?.newSteps).toBe(8);
  });
});
