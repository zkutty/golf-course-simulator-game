import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { applyAction } from "../core/reducer";
import { terrainCostMult } from "../game/balance/difficulty";
import { emptyEditorEditHistory, recordEditorEdit, redoEditorEdit, undoEditorEdit } from "../game/editor/editorHistory";
import { createNewGame } from "../game/gen/newGame";
import { DEFAULT_STATE } from "../game/gameState";
import { naturalFeatureRemovalQuote } from "../game/models/plantRegistry";
import type { Course, Obstacle } from "../game/models/types";
import { starterPropertyCourse } from "../game/property/property";
import { CURRENT_SAVE_SCHEMA_VERSION, parseSaveText, payloadForPersistence } from "../utils/save";
import { GreenTreeReview } from "./GreenTreeReview";
import { greenTreeRemovalReview, nearbyGreenTrees } from "./greenTreeReviewModel";

const pin = { x: 96, y: 60 };

function fixture() {
  const generated = createNewGame({ mode: "challenge", courseName: "Woodland review", seed: 424242, theme: "parkland", experienceProfile: "classic", starterWoodland: true, woodlandVersion: 2 });
  const course: Course = {
    ...generated.course,
    tiles: generated.course.tiles.map((terrain, index) => index === pin.y * generated.course.width + pin.x ? "green" : index === 60 * generated.course.width + 81 ? "tee" : terrain),
    holes: generated.course.holes.map((hole, index) => index === 0 ? { ...hole, tee: { x: 81, y: 60 }, green: pin } : hole),
  };
  return { ...DEFAULT_STATE, course, world: { ...generated.world, cash: 100_000, economicPressure: "tight" as const } };
}

function buttons(node: ReactNode): Array<{ disabled?: boolean; onClick?: () => void; "data-testid"?: string }> {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement<{ children?: ReactNode; disabled?: boolean; onClick?: () => void; "data-testid"?: string }>(node)) return [];
  return [...(node.type === "button" ? [node.props] : []), ...buttons(node.props.children)];
}

const capital = { spent: 0, refunded: 0, byTerrainSpent: {}, byTerrainTiles: {} };

describe("green-side tree review", () => {
  it("finds the two crowded third-hole trees on Classic seed 424242 without changing the landscape", () => {
    const { course } = fixture();
    const before = JSON.stringify(course);
    expect(nearbyGreenTrees(course, pin)).toEqual([
      { x: 95, y: 61, type: "tree", origin: "natural" },
      { x: 93, y: 61, type: "tree", origin: "natural" },
    ]);
    expect(JSON.stringify(course)).toBe(before);
  });

  it("reviews authored and legacy trees too, includes the radius boundary, and ignores distant trees and bushes", () => {
    const { course } = fixture();
    const trees: Obstacle[] = [
      { x: 12, y: 10, type: "tree", origin: "player", plantId: "parkland-oak" },
      { x: 10, y: 12, type: "tree" },
      { x: 13.5, y: 10, type: "tree" },
      { x: 14, y: 10, type: "tree" },
      { x: 10, y: 10, type: "bush" },
    ];
    const local = { ...course, obstacles: trees };
    expect(nearbyGreenTrees(local, { x: 10, y: 10 })).toEqual([trees[0], trees[1], trees[2]]);
    expect(nearbyGreenTrees({ ...local, obstacles: [...trees].reverse() }, { x: 10, y: 10 })).toEqual([trees[0], trees[1], trees[2]]);
    expect(nearbyGreenTrees(local, null)).toEqual([]);
  });

  it("connects numbered map trees to exact removal choices and a woodland-preserving pin move", () => {
    const { course } = fixture();
    const onRemoveTree = vi.fn();
    const onMovePin = vi.fn();
    const props = { course, pin, cash: 100_000, onRemoveTree, onMovePin };
    const html = renderToStaticMarkup(<GreenTreeReview {...props} />);
    expect(html).toContain("North-up sketch");
    expect(html).toContain("Tree 1 · (95, 61)");
    expect(html).toContain("Tree 2 · (93, 61)");
    expect(html).toContain("Natural woodland");
    expect(html).toContain("Move pin · keep the trees");
    const actions = buttons(GreenTreeReview(props));
    actions.find((button) => button["data-testid"] === "remove-green-tree-93-61")?.onClick?.();
    expect(onRemoveTree).toHaveBeenCalledExactlyOnceWith({ x: 93, y: 61 });
    actions.at(-1)?.onClick?.();
    expect(onMovePin).toHaveBeenCalledOnce();
  });

  it("stays absent for an uncrowded or unplaced green", () => {
    const { course } = fixture();
    expect(GreenTreeReview({ course, pin: null })).toBeNull();
    expect(GreenTreeReview({ course: { ...course, obstacles: [] }, pin })).toBeNull();
  });

  it("keeps the review read-only while a round locks course editing", () => {
    const { course } = fixture();
    const onRemoveTree = vi.fn();
    const onMovePin = vi.fn();
    expect(buttons(GreenTreeReview({ course, pin, cash: 100_000, editingLocked: true, onRemoveTree, onMovePin }))).toEqual([]);
    expect(onRemoveTree).not.toHaveBeenCalled();
    expect(onMovePin).not.toHaveBeenCalled();
  });

  it.each(["protected", "unowned", "funds"] as const)("disables individual removal for %s trees and respects reducer authority", (reason) => {
    let state = fixture();
    const target = nearbyGreenTrees(state.course, pin)[0];
    if (reason === "protected") state = { ...state, world: { ...state.world, constraints: { protectedTrees: true } } };
    if (reason === "funds") state = { ...state, world: { ...state.world, cash: 0 } };
    if (reason === "unowned") state = { ...state, course: { ...state.course, property: { ...starterPropertyCourse(), easements: [{ id: "preserved", x: 92, y: 59, width: 5, height: 4, kind: "access", protected: true }] } } };
    const costMult = terrainCostMult(state.world.economicPressure ?? "balanced");
    expect(greenTreeRemovalReview(state.course, target, state.world.cash, costMult, !!state.world.constraints?.protectedTrees).blocked).toBe(reason);
    const props = { course: state.course, pin, cash: state.world.cash, costMult, protectedTrees: state.world.constraints?.protectedTrees, onRemoveTree: vi.fn() };
    const actions = buttons(GreenTreeReview(props));
    expect(actions.every((button) => button.disabled)).toBe(true);
    const action = { type: "REMOVE_OBSTACLE" as const, x: target.x, y: target.y };
    const after = applyAction(state, action);
    expect(after.course).toBe(state.course);
    expect(after.world).toBe(state.world);
  });

  it("removes only the chosen tree at its quoted cost and restores trees and money together through undo/redo", () => {
    const state = fixture();
    const target = nearbyGreenTrees(state.course, pin)[0];
    const costMult = terrainCostMult("tight");
    const review = greenTreeRemovalReview(state.course, target, state.world.cash, costMult);
    const action = { type: "REMOVE_OBSTACLE" as const, x: target.x, y: target.y };
    const after = applyAction(state, action);
    expect(state.world.cash - after.world.cash).toBeCloseTo(review.quote.net);
    expect(after.course.obstacles).toEqual(state.course.obstacles.filter((tree) => tree !== target));
    expect(after.course.tiles).toBe(state.course.tiles);
    expect(after.course.holes).toBe(state.course.holes);
    expect(after.course.estate).toBe(state.course.estate);
    const history = recordEditorEdit(emptyEditorEditHistory(), state, after, capital, action);
    const undone = undoEditorEdit(history, after, capital)!;
    expect(undone.snapshot.course).toBe(state.course);
    expect(undone.snapshot.world.cash).toBe(state.world.cash);
    const redone = redoEditorEdit(undone.history, undone.snapshot, capital)!;
    expect(redone.snapshot.course).toBe(after.course);
    expect(redone.snapshot.world.cash).toBe(after.world.cash);
    const persisted = payloadForPersistence({ course: after.course, world: after.world, history: [] });
    const loaded = parseSaveText(JSON.stringify({ schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: 123, ...persisted }));
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
    expect(loaded.payload.course.obstacles).toEqual(after.course.obstacles);
    expect(loaded.payload.world.cash).toBe(after.world.cash);
  });

  it("shows authored tree salvage accurately while leaving its removal to the player", () => {
    const { course } = fixture();
    const planted: Obstacle = { x: 95, y: 61, type: "tree", origin: "player", plantId: "parkland-oak" };
    const review = greenTreeRemovalReview(course, planted, 0, 1);
    expect(review.quote).toEqual(naturalFeatureRemovalQuote({ theme: course.theme, obstacle: planted }));
    expect(review.quote.net).toBeLessThan(0);
    expect(review.blocked).toBeNull();
    const html = renderToStaticMarkup(<GreenTreeReview course={{ ...course, obstacles: [planted] }} pin={pin} onRemoveTree={() => undefined} />);
    expect(html).toContain("Player planted");
    expect(html).toContain("refund");
  });

  it("can move the pin on existing green terrain without removing trees or spending money", () => {
    let state = fixture();
    const position = { x: 98, y: 60 };
    const tiles = [...state.course.tiles];
    tiles[position.y * state.course.width + position.x] = "green";
    tiles[pin.y * state.course.width + pin.x] = "green";
    state = { ...state, course: { ...state.course, tiles } };
    const after = applyAction(state, { type: "SET_PIN_POSITION", holeIndex: 0, pinRotation: "A", position });
    expect(after.course.holes[0].green).toEqual(position);
    expect(after.course.obstacles).toBe(state.course.obstacles);
    expect(after.world.cash).toBe(state.world.cash);
    expect(nearbyGreenTrees(after.course, position)).toHaveLength(1);
  });
});
