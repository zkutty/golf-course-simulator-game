import { describe, expect, it } from "vitest";
import { applyAction } from "../../core/reducer";
import { CURRENT_SAVE_SCHEMA_VERSION, normalizeLoadedSaveResult, payloadForPersistence } from "../../utils/save";
import { emptyEditorEditHistory, recordEditorEdit, redoEditorEdit, undoEditorEdit } from "../editor/editorHistory";
import { DEFAULT_STATE, type GameState } from "../gameState";
import { DEFAULT_COURSE, DEFAULT_WORLD } from "./defaults";
import { normalizedBuilding, quoteBuildingRemoval } from "./buildings";
import type { BuildingType } from "./types";

const point = { x: 105, y: 86 };
const index = (dx: number, dy: number) => (point.y + dy) * DEFAULT_COURSE.width + point.x + dx;
function fixture(): GameState {
  const course = structuredClone(DEFAULT_COURSE);
  course.property = undefined;
  course.tiles.fill("fairway");
  course.elevations.fill(2);
  for (let dy = -2; dy <= 3; dy++) for (let dx = -2; dx <= 3; dx++) {
    course.elevations[index(dx, dy)] = Math.max(1, Math.min(5, 2 + dx + dy));
  }
  return { ...DEFAULT_STATE, course, world: { ...DEFAULT_WORLD, cash: 100_000, economicPressure: "friendly" } };
}
function place(state: GameState, buildingType: BuildingType = "snack_bar") {
  const placed = applyAction(state, { type: "PLACE_BUILDING", buildingType, ...point });
  expect(placed.course.buildings).toHaveLength(1);
  return placed;
}
function review(state: GameState) {
  const quote = quoteBuildingRemoval(state.course, state.course.buildings[0], .85);
  return { quote, action: { type: "REMOVE_BUILDING" as const, ...point, site: quote.mode, quoteKey: quote.quoteKey } };
}
function reload(state: GameState) {
  const result = normalizeLoadedSaveResult(JSON.parse(JSON.stringify({
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: 123,
    ...payloadForPersistence({ course: state.course, world: state.world }),
  })));
  if (!result.ok) throw Error(result.error.message);
  return { ...state, course: result.payload.course, world: result.payload.world };
}

describe("building removal and contour restoration", () => {
  it.each(["snack_bar", "pro_shop", "cart_rental"] as const)("restores all eight changes including the shoulder after reload for %s", (type) => {
    const original = fixture();
    const built = reload(place(original, type));
    const { quote, action } = review(built);
    expect(quote.mode).toBe("restore");
    expect(quote.changes).toHaveLength(8);
    expect(quote.changes.filter(({ x, y }) => x < point.x || x > point.x + 1 || y < point.y || y > point.y + 1)).toHaveLength(6);
    expect(quote.earthwork).toBe(408);
    const kept = applyAction(built, { type: "REMOVE_BUILDING", ...point });
    expect(kept.course.elevations).toBe(built.course.elevations);
    const restored = applyAction(built, action);
    expect(restored.course.buildings).toHaveLength(0);
    expect(restored.course.elevations).toEqual(original.course.elevations);
    expect(restored.course.tiles).toBe(built.course.tiles);
    expect(restored.world.cash).toBe(kept.world.cash - 408);
    const capital = { spent: 0, refunded: 0, byTerrainSpent: {}, byTerrainTiles: {} };
    const undo = undoEditorEdit(recordEditorEdit(emptyEditorEditHistory(), built, restored, capital, action), restored, capital)!;
    expect(undo.snapshot.course).toBe(built.course);
    expect(undo.snapshot.world.cash).toBe(built.world.cash);
    const redo = redoEditorEdit(undo.history, undo.snapshot, capital)!;
    expect(redo.snapshot.course).toBe(restored.course);
    expect(redo.snapshot.world.cash).toBe(restored.world.cash);
  });

  it("rejects a stale preview, then leaves later sculpting, paint, furniture and occupied shoulders alone", () => {
    const built = place(fixture());
    const old = review(built);
    const edited = structuredClone(built);
    edited.course.elevations[index(-1, -1)] += 1;
    edited.course.tiles[index(0, -1)] = "path";
    edited.course.decorations = [{ kind: "bench", rotation: 0, x: 104, y: 86 }];
    edited.course.buildings.push({ type: "snack_bar", x: 108, y: 88 });
    expect(applyAction(edited, old.action).course).toBe(edited.course);
    const { action, quote } = review(edited);
    expect(quote.cells.filter((v) => v.blocked)).toHaveLength(5);
    expect(quote.earthwork).toBe(153);
    const result = applyAction(edited, action);
    expect(result.course.buildings).toHaveLength(1);
    for (const cell of quote.cells) {
      expect(result.course.elevations[cell.index]).toBe(cell.blocked ? edited.course.elevations[cell.index] : cell.target);
    }
  });

  it("does not spend past the salvage proceeds or remove a structure when funds run short", () => {
    const original = fixture();
    original.course.elevations.fill(3);
    for (let y = -1; y <= 2; y++) for (let x = -1; x <= 2; x++) {
      original.course.elevations[index(x, y)] = x < 0 || x > 1 || y < 0 || y > 1 ? 7 : 2;
    }
    const built = place(original);
    built.world.cash = 0;
    const { action, quote } = review(built);
    expect(quote.earthwork).toBeGreaterThan(quote.salvage);
    expect(applyAction(built, action).course).toBe(built.course);
    expect(applyAction(built, action).world.cash).toBe(0);
    expect(applyAction(built, { type: "REMOVE_BUILDING", ...point }).world.cash).toBe(quote.salvage);
  });

  it("handles a legacy pad as an optional explicit estimate only", () => {
    const original = fixture();
    const legacy = place(original);
    delete legacy.course.buildings[0].siteGrade;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) legacy.course.elevations[index(dx, dy)] = 5;
    const { action, quote } = review(legacy);
    expect(quote.mode).toBe("blend");
    expect(quote.changes).toHaveLength(4);
    expect(applyAction(legacy, { ...action, site: "restore" }).course).toBe(legacy.course);
    expect(applyAction(legacy, action).course.elevations).not.toEqual(legacy.course.elevations);
    expect(applyAction(legacy, { type: "REMOVE_BUILDING", ...point }).course.elevations).toBe(legacy.course.elevations);
  });

  it("discards out-of-bounds, duplicate or corrupt history without losing the building", () => {
    const built = place(fixture());
    const shop = built.course.buildings[0];
    const cell = shop.siteGrade!.originalGrade![0];
    for (const invalid of [[{ ...cell, dy: -4 }], [cell, cell], [{ ...cell, after: -1 }], [{ ...cell, before: 200 }]]) {
      const source = { ...shop, siteGrade: { ...shop.siteGrade!, originalGrade: invalid } };
      expect(normalizedBuilding(source).siteGrade?.originalGrade).toBeUndefined();
    }
    shop.siteGrade!.originalGrade = [cell, cell];
    const recovered = reload(built);
    expect(recovered.course.buildings).toHaveLength(1);
    expect(review(recovered).quote.mode).toBe("blend");
  });

  it("preserves the construction history when standing support is repaired", () => {
    const original = fixture();
    const built = place(original);
    built.course.elevations[index(0, 0)]++;
    const repaired = applyAction(built, { type: "REPAIR_BUILDING_SITE", ...point });
    expect(repaired.world.cash).toBeLessThan(built.world.cash);
    expect(applyAction(repaired, review(repaired).action).course.elevations).toEqual(original.course.elevations);
  });
});
