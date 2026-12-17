import { describe, expect, it } from "vitest";
import { createNewGame } from "../gen/newGame";
import { DEFAULT_STATE } from "../gameState";
import { emptyEditorEditHistory, recordEditorEdit, redoEditorEdit, undoEditorEdit } from "./editorHistory";
import { compareTerrainEdit, terrainReceipt } from "./terrainReceipt";

function oneHoleCourse(): ReturnType<typeof createNewGame> {
  const game = createNewGame({ mode: "sandbox", courseName: "Preview Links", seed: 686, theme: "parkland", experienceProfile: "relaxed", economicPressure: "friendly" });
  const course = game.course;
  const tiles = course.tiles.slice();
  const tee = { x: 12, y: 12 };
  const green = { x: 30, y: 12 };
  const width = course.width;
  for (let x = tee.x; x <= green.x; x++) tiles[tee.y * width + x] = "fairway";
  tiles[tee.y * width + tee.x] = "tee";
  for (let y = green.y - 1; y <= green.y + 1; y++) for (let x = green.x - 1; x <= green.x + 1; x++) tiles[y * width + x] = "green";
  // This synthetic test hole sits in Northwest Meadow, outside the starter parcel.
  const estate = course.estate!;
  game.course = { ...course, estate: { ...estate, ownedParcelIds: [...estate.ownedParcelIds, "parcel-1"] }, tiles, holes: [{ ...course.holes[0], id: "preview-hole", tee, green, parMode: "MANUAL", parManual: 3 }] };
  return game;
}

function fixture() {
  const { course, world } = oneHoleCourse();
  const second = course.holes[0];
  const first = { ...second, id: "other", tee: { x: 12, y: 25 }, green: { x: 30, y: 25 } };
  const before = { ...DEFAULT_STATE, world, course: { ...course, holes: [first, second] } };
  const tiles = course.tiles.slice();
  tiles[12 * course.width + 22] = "rough";
  const after = { ...before, course: { ...before.course, tiles }, world: { ...world, cash: world.cash - 123 } };
  return { before, after };
}

describe("committed terrain edits", () => {
  it("uses played lines, including doglegs, and leaves ambiguous edges unassigned", () => {
    const { before, after } = fixture();
    const course = after.course;
    const [a, b] = course.holes;
    const dogleg = { ...a, waypoints: [{ x: 22, y: 13 }] };
    const changes = (holes: typeof course.holes) => terrainReceipt(before.course, { ...course, holes });
    expect(changes([a, b])).toEqual({ holes: [1], count: 1 });
    expect(changes([dogleg, b])?.holes).toEqual([0, 1]);
    expect(changes([a])?.holes).toEqual([]);
    expect(terrainReceipt(course, { ...course, tiles: course.tiles.slice() })).toBeNull();
  });

  it("compares privately, preserves later payments and does not save an undo receipt", () => {
    const { before, after } = fixture();
    const capital = { spent: 0, refunded: 0, byTerrainSpent: {}, byTerrainTiles: {} };
    const history = recordEditorEdit(emptyEditorEditHistory(), before, after, capital, {
      type: "PAINT_TILES", tiles: [{ x: 22, y: 12, terrain: "rough" }],
    });
    const fingerprint = JSON.stringify([before, after]);
    const edit = history.undo[0];
    expect(edit.editCash).toBe(123);
    const test = compareTerrainEdit(edit, 1);
    expect(test).toHaveLength(2);
    expect(compareTerrainEdit(edit, 1)).toEqual(test);
    expect(JSON.stringify([before, after])).toBe(fingerprint);
    const undone = undoEditorEdit(history, { ...after, world: { ...after.world, cash: after.world.cash + 60 } }, capital)!;
    expect(undone.snapshot.world.cash).toBe(before.world.cash + 60);
    expect(undone.history.undo).toHaveLength(0);
    const redo = redoEditorEdit(undone.history, undone.snapshot, capital)!;
    expect(redo.snapshot.world.cash).toBe(after.world.cash + 60);
    expect(compareTerrainEdit(redo.history.undo[0], 1)).toEqual(test);
    expect(JSON.stringify(after)).not.toContain("afterPaint");
  });
});
