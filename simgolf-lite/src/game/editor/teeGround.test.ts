import { describe, expect, it } from "vitest";
import { applyAction } from "../../core/reducer";
import { CURRENT_SAVE_SCHEMA_VERSION, normalizeLoadedSaveResult, payloadForPersistence } from "../../utils/save";
import { DEFAULT_STATE, type GameState } from "../gameState";
import { DEFAULT_COURSE, DEFAULT_WORLD } from "../models/defaults";
import { computeTerrainChangeCost } from "../models/terrainEconomics";
import { getTeeBox } from "../models/courseSetup";
import { emptyEditorEditHistory, recordEditorEdit, redoEditorEdit, undoEditorEdit } from "./editorHistory";
import { quoteTeeGround } from "./teeGround";

const tee = { x: 100, y: 86 }, green = { x: 126, y: 86 }, next = { x: 105, y: 86 };
const idx = (p: typeof tee) => p.y * DEFAULT_COURSE.width + p.x;
const remove = { type: "REMOVE_TEE_BOX" as const, holeIndex: 0, teeSet: "member" as const };
function courseFixture(): GameState {
  const course = structuredClone(DEFAULT_COURSE);
  course.tiles[idx(tee)] = "fairway";
  course.tiles[idx(next)] = "path";
  return { ...DEFAULT_STATE, course, world: { ...DEFAULT_WORLD, cash: 100_000, economicPressure: "friendly" } };
}
function load(state: GameState): GameState {
  const loaded = normalizeLoadedSaveResult(JSON.parse(JSON.stringify({
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: 1,
    ...payloadForPersistence({ course: state.course, world: state.world }),
  })));
  if (!loaded.ok) throw new Error(loaded.error.message);
  return { ...state, course: loaded.payload.course, world: loaded.payload.world };
}
const capital = { spent: 0, refunded: 0, byTerrainSpent: {}, byTerrainTiles: {} };

describe("retiring a tee", () => {
  it("remembers a complete hole's original surface through save, priced relocation, history and removal", () => {
    const initial = courseFixture();
    const placed = load(applyAction(initial, { type: "PLACE_HOLE", tee, green, holeIndex: 0 }));
    const quote = quoteTeeGround(placed.course, 0, "member", next, .85);
    expect(quote.restore?.terrain).toBe("fairway");
    expect(quote.restore!.net - quote.net).toBeCloseTo(102);
    const action = { type: "MOVE_TEE" as const, oldPosition: tee, position: next, holeIndex: 0,
      restoreTeeGround: "fairway" as const, quotedNet: quote.restore!.net };
    const moved = applyAction(placed, action);
    expect(moved.world.cash).toBeCloseTo(placed.world.cash - action.quotedNet);
    expect(moved.course.tiles[idx(tee)]).toBe("fairway");
    expect(moved.course.tiles[idx(next)]).toBe("tee");
    const history = recordEditorEdit(emptyEditorEditHistory(), placed, moved, capital, action);
    const undo = undoEditorEdit(history, moved, capital)!;
    expect(undo.snapshot.course).toBe(placed.course);
    const redo = redoEditorEdit(undo.history, undo.snapshot, capital)!;
    expect(redo.snapshot.course).toBe(moved.course);
    const restored = load(moved);
    const again = quoteTeeGround(restored.course, 0, "member", null, .85);
    expect(again.restore?.terrain).toBe("path");
    const retired = applyAction(restored, { ...remove, restoreTeeGround: "path", quotedNet: again.restore!.net });
    expect(retired.course.tiles[idx(next)]).toBe("path");
    expect(retired.course.holes[0].teeGround).toBeUndefined();
    expect(retired.course.tiles[idx(green)]).toBe("green");
  });

  it.each(["forward", "member", "championship"] as const)("records %s independently and preserves the rough default", (teeSet) => {
    const original = courseFixture();
    const a = applyAction(original, { type: "SET_TEE_BOX", teeSet, holeIndex: 0, position: tee });
    const quote = quoteTeeGround(a.course, 0, teeSet, next, .85);
    const moved = applyAction(a, { type: "SET_TEE_BOX", teeSet, holeIndex: 0, position: next, restoreTeeGround: "fairway", quotedNet: quote.restore!.net });
    expect(moved.course.tiles[idx(tee)]).toBe("fairway");
    expect(getTeeBox(moved.course.holes[0], teeSet)).toEqual(next);
    const retired = applyAction(moved, { ...remove, teeSet });
    expect(retired.course.tiles[idx(next)]).toBe("rough");
    expect(retired.course.holes[0].teeGround).toBeUndefined();
  });

  it("rejects stale requests and unaffordable restoration without touching the tee", () => {
    const placed = applyAction(courseFixture(), { type: "PLACE_TEE", holeIndex: 0, position: tee });
    const quote = quoteTeeGround(placed.course, 0, "member", null, .85);
    const action = { ...remove, restoreTeeGround: "fairway" as const, quotedNet: quote.restore!.net };
    expect(action.quotedNet).toBeGreaterThan(0);
    expect(applyAction(placed, { ...action, quotedNet: 0 }).course).toBe(placed.course);
    expect(applyAction(placed, { ...action, restoreTeeGround: "water" }).course).toBe(placed.course);
    expect(applyAction({ ...placed, world: { ...placed.world, cash: 0 } }, action).course).toBe(placed.course);
    expect(applyAction(placed, { type: "MOVE_TEE", holeIndex: 0, position: next, oldPosition: green }).course).toBe(placed.course);
  });

  it("keeps newer paint and shared marker ground, while an unknown legacy tee returns to rough", () => {
    const placed = applyAction(courseFixture(), { type: "PLACE_TEE", holeIndex: 0, position: tee });
    const newer = structuredClone(placed);
    newer.course.tiles[idx(tee)] = "sand";
    const retired = applyAction(newer, remove);
    expect(retired.course.tiles[idx(tee)]).toBe("sand");
    expect(retired.world.cash).toBe(newer.world.cash);
    const shared = structuredClone(placed);
    shared.course.holes[1].teeBoxes!.forward = tee;
    expect(applyAction(shared, remove).course.tiles[idx(tee)]).toBe("tee");
    const legacy = structuredClone(placed);
    delete legacy.course.holes[0].teeGround;
    expect(quoteTeeGround(legacy.course, 0, "member", null, .85).restore).toBeUndefined();
    expect(applyAction(legacy, remove).course.tiles[idx(tee)]).toBe("rough");
  });

  it("keeps the old green and charges just the new pin surface", () => {
    const placed = applyAction(courseFixture(), { type: "PLACE_HOLE", tee, green, holeIndex: 0 });
    const moved = applyAction(placed, { type: "MOVE_GREEN", oldPosition: green, position: next, holeIndex: 0 });
    expect(moved.course.tiles[idx(green)]).toBe("green");
    expect(moved.world.cash).toBeCloseTo(placed.world.cash - computeTerrainChangeCost("path", "green", .85, placed.course.theme).net);
  });
});
