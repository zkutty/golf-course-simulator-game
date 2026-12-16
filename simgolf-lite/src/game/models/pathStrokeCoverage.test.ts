import { describe, expect, it } from "vitest";
import { applyAction } from "../../core/reducer";
import type { GameState } from "../gameState";
import { emptyEditorEditHistory, recordEditorEdit, redoEditorEdit, undoEditorEdit } from "../editor/editorHistory";
import { DEFAULT_COURSE, DEFAULT_WORLD } from "./defaults";
import type { Course, Terrain } from "./types";
import { previewTerrainStroke } from "./terrainStroke";
import { appendSurfaceFeature, corridorFeature, rasterizeSurfaceFeatureDetailed } from "./surfaceIntent";
import { preparePathStrokeCoverage } from "./pathStrokeCoverage";
import { buildContinuousPathPlan } from "../paths/continuousPathPlan";

function fixture() {
  const course: Course = { ...DEFAULT_COURSE, width: 12, height: 12, tiles: Array(144).fill("rough"), elevations: Array(144).fill(0),
    holes: [], layouts: [], obstacles: [], buildings: [], decorations: [], estate: undefined, surfaceIntent: undefined };
  const state: GameState = { course, world: { ...DEFAULT_WORLD, cash: 10000, reputation: 100 }, selectedTerrain: "path",
    terrainVersion: 0, obstaclesVersion: 0, markersVersion: 0, economyVersion: 0 };
  const points = [{ x: 3, y: 3 }, { x: 4, y: 4 }, { x: 5, y: 5 }, { x: 6, y: 6 }];
  const preview = (p = points, cash = state.world.cash) => previewTerrainStroke(course, p, "path", cash, 1, 100, true);
  return { course, state, points, preview };
}

describe("new diagonal path strokes", () => {
  it("quotes all legal connecting cells and commits exactly the quoted ground and cash", () => {
    const f = fixture(), quote = f.preview();
    expect(quote.acceptedTiles.length).toBe(7);
    expect(quote.changedCount).toBe(7);
    const after = applyAction(f.state, { type: "PAINT_TILES", tiles: quote.acceptedTiles });
    expect(after.world.cash).toBe(quote.projectedCash);
    expect(after.course.tiles.flatMap((t, i) => t === "path" ? [i] : [])).toEqual(quote.acceptedTiles.map(p => p.y * 12 + p.x).sort((a, b) => a - b));
    const direct = applyAction(f.state, { type: "PAINT_TILES", tiles: f.points.map(p => ({ ...p, terrain: "path" })), connectPathDiagonals: true });
    expect(direct).toEqual(after);
    expect(buildContinuousPathPlan(after.course).edges).toHaveLength(1);
    expect(f.course.tiles.every(t => t === "rough")).toBe(true);
    expect(f.preview(f.points, 1).affordable).toBe(false);
    expect(applyAction({ ...f.state, world: { ...f.state.world, cash: 1 } }, { type: "PAINT_TILES", tiles: quote.acceptedTiles }).course).toBe(f.course);
  });
  it.each(["water", "wetland", "green", "tee", "sand"] as Terrain[])("keeps %s side ground protected and connects on the legal side", terrain => {
    const f = fixture(); f.course.tiles[3 * 12 + 4] = terrain;
    const quote = f.preview(f.points.slice(0, 2));
    expect(quote.acceptedTiles).not.toContainEqual({ x: 4, y: 3, terrain: "path" });
    expect(quote.acceptedTiles).toContainEqual({ x: 3, y: 4, terrain: "path" });
    const direct = f.preview([{ x: 4, y: 3 }]);
    expect(direct.excluded.protected).toBe(1);
  });
  it("matches the normal corridor editor preview and committed feature geometry", () => {
    const f = fixture(), feature = corridorFeature(f.course, "path", [{ x: 3.5, y: 3.5 }, { x: 6.5, y: 6.5 }], .9);
    f.course.tiles[3 * 12 + 4] = "water";
    const raster = rasterizeSurfaceFeatureDetailed(feature, 12, 12), quote = f.preview(raster.tiles);
    const accepted = new Set(quote.acceptedTiles.map(p => p.y * 12 + p.x));
    const clipped = rasterizeSurfaceFeatureDetailed(feature, 12, 12, accepted);
    feature.coverage = clipped.tiles.map(p => p.y * 12 + p.x); feature.renderRings = clipped.rings;
    const tiles = [...f.course.tiles]; for (const p of quote.acceptedTiles) tiles[p.y * 12 + p.x] = "path";
    const previewCourse = { ...f.course, tiles, surfaceIntent: appendSurfaceFeature({ ...f.course, tiles }, feature) };
    const after = applyAction(f.state, { type: "PAINT_TILES", tiles: quote.acceptedTiles, surfaceFeature: feature });
    expect(after.world.cash).toBe(quote.projectedCash);
    expect(after.course.tiles[3 * 12 + 4]).toBe("water");
    expect(buildContinuousPathPlan(after.course)).toEqual(buildContinuousPathPlan(previewCourse));
  });
  it("leaves a deliberate stroke detour's corner-only tips open", () => {
    const f = fixture(), points = [[3, 3], [3, 2], [4, 2], [5, 2], [5, 3], [5, 4], [4, 4]].map(([x, y]) => ({ x, y }));
    expect(f.preview(points).acceptedTiles).toHaveLength(points.length);
  });
  it("reuses an existing side path without charging for extra width", () => {
    const f = fixture(); f.course.tiles[3 * 12 + 4] = "path";
    const quote = f.preview(f.points.slice(0, 2));
    expect(quote.changedCount).toBe(2);
    expect(quote.acceptedTiles).not.toContainEqual({ x: 3, y: 4, terrain: "path" });
    expect(quote.acceptedTiles).not.toContainEqual({ x: 4, y: 3, terrain: "path" });
  });
  it("does not bridge blocked sides, buildings, protected trees or cliffs", () => {
    const f = fixture();
    f.course.tiles[3 * 12 + 4] = "water";
    f.course.obstacles = [{ x: 3, y: 4, type: "tree" }];
    expect(f.preview(f.points.slice(0, 2)).acceptedTiles).toHaveLength(2);
    f.course.obstacles = [];
    f.course.buildings = [{ x: 3, y: 4, type: "cart_rental" }];
    expect(f.preview(f.points.slice(0, 2)).acceptedTiles).not.toContainEqual({ x: 3, y: 4, terrain: "path" });
    f.course.buildings = []; f.course.elevations[4 * 12 + 3] = 3;
    expect(f.preview(f.points.slice(0, 2)).acceptedTiles).not.toContainEqual({ x: 3, y: 4, terrain: "path" });
  });
  it("is stable on preview coverage and leaves intentional saved corner contacts separate", () => {
    const f = fixture(), quote = f.preview();
    expect(preparePathStrokeCoverage(f.course, quote.acceptedTiles).tiles).toEqual(quote.acceptedTiles);
    for (const p of f.points) f.course.tiles[p.y * 12 + p.x] = "path";
    expect(buildContinuousPathPlan(f.course).edges).toHaveLength(0);
    const before = [...f.course.tiles]; f.preview([{ x: 10, y: 10 }]);
    expect(f.course.tiles).toEqual(before);
  });
  it("restores the entire diagonal purchase with normal editor undo and redo", () => {
    const f = fixture(), quote = f.preview(), action = { type: "PAINT_TILES" as const, tiles: quote.acceptedTiles };
    const after = applyAction(f.state, action);
    const capital = { spent: 0, refunded: 0, byTerrainSpent: {}, byTerrainTiles: {} };
    const history = recordEditorEdit(emptyEditorEditHistory(), f.state, after, capital, action);
    const undo = undoEditorEdit(history, after, capital)!;
    expect(undo.snapshot.course).toBe(f.course); expect(undo.snapshot.world.cash).toBe(f.state.world.cash);
    const redo = redoEditorEdit(undo.history, undo.snapshot, capital)!;
    expect(redo.snapshot.course).toBe(after.course); expect(redo.snapshot.world.cash).toBe(after.world.cash);
  });
});
