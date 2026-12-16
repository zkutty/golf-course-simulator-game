import { expect, it } from "vitest";
import { applyAction } from "../../core/reducer";
import { DEFAULT_STATE } from "../gameState";
import { createNewGame } from "../gen/newGame";
import { terrainCostMult } from "../balance/experience";
import { emptyEditorEditHistory, recordEditorEdit, undoEditorEdit, redoEditorEdit } from "./editorHistory";
import { holePlacement } from "./holePlacement";

const capital = { spent: 0, refunded: 0, byTerrainSpent: {}, byTerrainTiles: {} };
const action = { type: "PLACE_HOLE", holeIndex: 0, tee: { x: 105, y: 101 }, green: { x: 105, y: 75 } } as const;
function fresh() {
  return { ...DEFAULT_STATE, ...createNewGame({ mode: "challenge", theme: "parkland", seed: 995458,
    starterWoodland: true, woodlandVersion: 2, courseName: "Early birds", experienceProfile: "relaxed", economicPressure: "friendly" }) };
}
it("quotes and commits the tee and flag together, with one undo that keeps unrelated receipts", () => {
  const before = fresh();
  const quote = holePlacement(before.course, 0, action.tee, action.green, terrainCostMult("friendly"), before.world.cash);
  expect(quote.error).toBeNull();
  const after = applyAction(before, action);
  expect(after.world.cash).toBe(before.world.cash - quote.cost!);
  expect(after.course.tiles.filter((v, i) => v !== before.course.tiles[i])).toHaveLength(2);
  expect(after.course.holes[0]).toMatchObject({ tee: action.tee, green: action.green });
  expect(applyAction(after, action)).toBe(after);
  const history = recordEditorEdit(emptyEditorEditHistory(), before, after, capital, action);
  const updated = { ...after, world: { ...after.world, cash: after.world.cash + 750, reputation: 41 } };
  const undone = undoEditorEdit(history, updated, capital)!;
  expect(undone.snapshot.world).toMatchObject({ cash: before.world.cash + 750, reputation: 41 });
  expect(undone.snapshot.course).toBe(before.course);
  const redone = redoEditorEdit(undone.history, undone.snapshot, capital)!;
  expect(redone.snapshot.world.cash).toBe(updated.world.cash);
  expect(redone.snapshot.course).toBe(after.course);
});

it("rejects invalid sites without a half-hole, reroute, or partial debit", () => {
  const state = fresh();
  expect(applyAction(state, { ...action, green: action.tee })).toBe(state);
  expect(applyAction(state, { ...action, green: { x: -1, y: 30 } })).toBe(state);
  expect(applyAction(state, { ...action, green: { x: 109, y: 75 } })).toBe(state);
  expect(applyAction(state, { ...action, tee: { x: 111, y: 95 } })).toBe(state);
  const broke = { ...state, world: { ...state.world, cash: 1 } };
  expect(applyAction(broke, action)).toBe(broke);
  const wet = structuredClone(state);
  wet.course.tiles[action.green.y * wet.course.width + action.green.x] = "water";
  expect(applyAction(wet, action)).toBe(wet);
  const after = applyAction(state, action);
  expect(applyAction(after, { ...action, holeIndex: 1 })).toBe(after);
});
