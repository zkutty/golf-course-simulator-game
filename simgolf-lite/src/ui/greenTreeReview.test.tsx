import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { applyAction } from "../core/reducer";
import { terrainCostMult } from "../game/balance/difficulty";
import { emptyEditorEditHistory, recordEditorEdit, redoEditorEdit, undoEditorEdit } from "../game/editor/editorHistory";
import { createNewGame } from "../game/gen/newGame";
import { DEFAULT_STATE, type GameState } from "../game/gameState";
import { treeBeds, treeCareTiles } from "../game/geometry/treeFootprint";
import { naturalFeatureRemovalQuote } from "../game/models/plantRegistry";
import { computeTerrainChangeCost } from "../game/models/terrainEconomics";
import type { Course, Obstacle, Terrain } from "../game/models/types";
import { starterPropertyCourse } from "../game/property/property";
import { CURRENT_SAVE_SCHEMA_VERSION, parseSaveText, payloadForPersistence } from "../utils/save";
import { GreenTreeReview } from "./GreenTreeReview";
import { greenTreeRemovalReview, nearbyGreenTrees, resolveGreenTreeHighlight } from "./greenTreeReviewModel";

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

  it("locates a tree independently of removal, including when course editing is locked", () => {
    const { course } = fixture();
    const before = JSON.stringify(course);
    const onLocateTree = vi.fn(), onClearTree = vi.fn(), onRemoveTree = vi.fn();
    const props = { course, pin, editingLocked: true, highlightedTree: { x: 93, y: 61 }, onLocateTree, onClearTree, onRemoveTree };
    const html = renderToStaticMarkup(<GreenTreeReview {...props} />);
    expect(html).toContain('aria-label="Locate tree 2 on the course" aria-pressed="true"');
    expect(html).toContain('data-testid="review-green-tree-93-61" data-highlighted="true"');
    const actions = buttons(GreenTreeReview(props));
    expect(actions.some((button) => button["data-testid"]?.startsWith("remove-green-tree"))).toBe(false);
    actions.find((button) => button["data-testid"] === "locate-green-tree-93-61")?.onClick?.();
    expect(onLocateTree).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ x: 93, y: 61 }));
    actions.find((button) => button["data-testid"] === "clear-green-tree-highlight")?.onClick?.();
    expect(onClearTree).toHaveBeenCalledOnce();
    expect(onRemoveTree).not.toHaveBeenCalled();
    expect(JSON.stringify(course)).toBe(before);
  });

  it("previews the corresponding numbered tree on pointer and keyboard focus, and clears on leaving", () => {
    const { course } = fixture();
    const onPreviewTree = vi.fn(), onFocusTree = vi.fn(), onLocateTree = vi.fn();
    const tree = GreenTreeReview({ course, pin, onPreviewTree, onFocusTree, onLocateTree });
    type Events = { children?: ReactNode; "data-testid"?: string; onPointerEnter?: () => void; onPointerLeave?: () => void; onFocus?: () => void; onBlur?: (event: unknown) => void };
    const find = (node: ReactNode): Events | undefined => {
      if (Array.isArray(node)) return node.map(find).find(Boolean);
      if (!isValidElement<Events>(node)) return undefined;
      return node.props["data-testid"] === "review-green-tree-93-61" ? node.props : find(node.props.children);
    };
    const row = find(tree)!;
    row.onPointerEnter?.();
    expect(onPreviewTree).toHaveBeenLastCalledWith(expect.objectContaining({ x: 93, y: 61 }));
    row.onPointerLeave?.();
    expect(onPreviewTree).toHaveBeenLastCalledWith(null);
    row.onFocus?.();
    expect(onFocusTree).toHaveBeenLastCalledWith(expect.objectContaining({ x: 93, y: 61 }));
    row.onBlur?.({ currentTarget: { contains: () => false }, relatedTarget: null });
    expect(onFocusTree).toHaveBeenLastCalledWith(null);
    expect(onLocateTree).not.toHaveBeenCalled();
  });

  it("resolves current list numbering and drops removed, distant, and obsolete-pin targets", () => {
    const { course } = fixture();
    const target = { x: 93, y: 61 };
    expect(resolveGreenTreeHighlight(course, pin, target)).toEqual({ ...target, number: 2 });
    const removed = { ...course, obstacles: course.obstacles.filter((tree) => tree.x !== 95 || tree.y !== 61) };
    expect(resolveGreenTreeHighlight(removed, pin, target)).toEqual({ ...target, number: 1 });
    expect(resolveGreenTreeHighlight(removed, pin, { x: 95, y: 61 })).toBeNull();
    expect(resolveGreenTreeHighlight(course, { x: 20, y: 20 }, target)).toBeNull();
    expect(resolveGreenTreeHighlight(course, null, target)).toBeNull();
    expect(resolveGreenTreeHighlight(course, pin, null)).toBeNull();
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

  it("reads derived rough after reload and undo, and restores the last paint when the tree goes", () => {
    const state = fixture();
    const at = { x: 96, y: 61 };
    const index = at.y * state.course.width + at.x;
    const costMult = terrainCostMult(state.world.economicPressure ?? "balanced");
    const paint = (before: GameState, terrain: Terrain) => applyAction(before, {
      type: "PAINT_TILES", tiles: [{ ...at, terrain }],
    });
    const markup = (course: Course) => renderToStaticMarkup(<GreenTreeReview course={course} pin={pin} />);

    const initial = paint({ ...state, world: { ...state.world, reputation: 100 } }, "fairway");
    const planted = applyAction(initial, { type: "PLACE_OBSTACLE", ...at, obstacleType: "tree" });
    expect(markup(planted.course)).toContain("Rough lie under tree");
    expect(planted.course.tiles[index]).toBe("fairway");
    expect(treeCareTiles(planted.course)[index]).toBe("rough");

    const sand = paint(planted, "sand");
    expect(sand.world.cash).toBeCloseTo(planted.world.cash - computeTerrainChangeCost("fairway", "sand", costMult, "parkland").net);
    expect(sand.course.obstacles).toEqual(planted.course.obstacles);
    expect(treeCareTiles(sand.course)[index]).toBe("sand");
    expect(markup(sand.course)).not.toContain("Rough lie under tree");

    const restoredFairway = paint(sand, "fairway");
    expect(treeBeds(restoredFairway.course).get(index)).toEqual(treeBeds(planted.course).get(index));
    const saved = payloadForPersistence({ course: restoredFairway.course, world: restoredFairway.world, history: [] });
    const loaded = parseSaveText(JSON.stringify({ schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: 123, ...saved }));
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
    expect(loaded.payload.course.tiles[index]).toBe("fairway");
    expect(treeCareTiles(loaded.payload.course)[index]).toBe("rough");
    expect(treeBeds(loaded.payload.course).get(index)).toEqual(treeBeds(restoredFairway.course).get(index));
    expect(markup(loaded.payload.course)).toContain("Rough lie under tree");

    const before = { ...restoredFairway, course: loaded.payload.course, world: loaded.payload.world };
    const remove = { type: "REMOVE_OBSTACLE" as const, ...at };
    const after = applyAction(before, remove);
    expect(after.course.tiles).toBe(before.course.tiles);
    expect(treeCareTiles(after.course)[index]).toBe("fairway");
    expect(markup(after.course)).not.toContain("Rough lie under tree");
    const history = recordEditorEdit(emptyEditorEditHistory(), before, after, capital, remove);
    const undone = undoEditorEdit(history, after, capital)!;
    expect(treeCareTiles(undone.snapshot.course)[index]).toBe("rough");
    expect(undone.snapshot.world.cash).toBe(before.world.cash);
    const redone = redoEditorEdit(undone.history, undone.snapshot, capital)!;
    expect(treeCareTiles(redone.snapshot.course)[index]).toBe("fairway");
    expect(redone.snapshot.world.cash).toBe(after.world.cash);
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
