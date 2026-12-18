import { describe, expect, it } from "vitest";
import { applyAction } from "../../core/reducer";
import type { Action } from "../../core/actions";
import { effectiveSurfaceTiles } from "../conditions/surfaceCare";
import { emptyEditorEditHistory, recordEditorEdit, redoEditorEdit, undoEditorEdit } from "../editor/editorHistory";
import { DEFAULT_STATE } from "../gameState";
import { withNormalizedGreenContract } from "../greens/greenSurface";
import { corridorFeature, rasterizeSurfaceFeatureDetailed } from "./surfaceIntent";
import { prepareSurfaceFeatureEdit } from "./surfaceFeatureEdit";
import { previewTerrainStroke } from "./terrainStroke";
import type { Course, SurfaceFeature, Terrain } from "./types";

const tee = { x: 55, y: 36 };
const pin = { x: 65, y: 36 };
const laterTee = { x: 58, y: 36 };
const laterPin = { x: 68, y: 36 };
const alternateTee = { x: 60, y: 36 };
const alternatePin = { x: 63, y: 36 };
const markers = [tee, pin, laterTee, laterPin, alternateTee, alternatePin];

function fixture() {
  const width = 80;
  const height = 45;
  const tiles = new Array<Terrain>(width * height).fill("rough");
  for (const point of [tee, laterTee, alternateTee]) tiles[point.y * width + point.x] = "tee";
  for (const point of [pin, laterPin, alternatePin]) tiles[point.y * width + point.x] = "green";
  // Unoccupied green remains an explicitly replaceable terrain cell.
  tiles[36 * width + 66] = "green";
  const course: Course = withNormalizedGreenContract({
    ...DEFAULT_STATE.course,
    width, height, tiles,
    elevations: new Array<number>(width * height).fill(0),
    estate: undefined,
    property: undefined,
    surfaceCare: undefined,
    obstacles: [], buildings: [], decorations: [],
    surfaceIntent: { version: 1, nextId: 1, features: [] },
    holes: [
      { id: "first", tee, green: pin, parMode: "AUTO" },
      { id: "later", tee: laterTee, green: laterPin, parMode: "AUTO",
        teeBoxes: { forward: alternateTee, member: laterTee },
        pinPositions: { A: laterPin, B: alternatePin } },
    ],
    greenSurface: { ...DEFAULT_STATE.course.greenSurface!, tiles: [{ ...pin, offsets: new Array<number>(16).fill(1) }] },
  });
  return { ...DEFAULT_STATE, course, world: { ...DEFAULT_STATE.world, cash: 100_000, reputation: 100 } };
}

describe("fairway marker protection", () => {
  it.each([false, true])("quotes and commits overlapping fairway strokes around occupied cells (curve: %s)", (curved) => {
    const before = fixture();
    const feature = corridorFeature(before.course, "fairway", [{ x: 54.5, y: 36.5 }, { x: 69.5, y: 36.5 }], 3);
    if (curved && feature.geometry.kind === "corridor") {
      feature.geometry.tangents = [
        { in: { x: 54.5, y: 36.5 }, out: { x: 59.5, y: 35.5 } },
        { in: { x: 64.5, y: 37.5 }, out: { x: 69.5, y: 36.5 } },
      ];
    }
    const points = rasterizeSurfaceFeatureDetailed(feature, before.course.width, before.course.height).tiles;
    const quote = previewTerrainStroke(before.course, points, "fairway", before.world.cash, 1, 100);
    const markerIndices = new Set(markers.map((point) => point.y * before.course.width + point.x));
    const withoutMarkers = points.filter((point) => !markerIndices.has(point.y * before.course.width + point.x));
    const expectedQuote = previewTerrainStroke(before.course, withoutMarkers, "fairway", before.world.cash, 1, 100);
    expect(quote.net).toBe(expectedQuote.net);
    expect(quote.excluded.protected).toBe(markers.length);
    expect(quote.excludedTiles).toEqual(expect.arrayContaining(markers.map((point) => ({ ...point, terrain: "fairway", reason: "protected" }))));
    expect(quote.acceptedTiles).toEqual(expectedQuote.acceptedTiles);

    const action: Action = { type: "PAINT_TILES", tiles: points.map((point) => ({ ...point, terrain: "fairway" })), surfaceFeature: feature };
    const after = applyAction(before, action);
    expect(after.world.cash).toBe(quote.projectedCash);
    expect(after.course.holes).toEqual(before.course.holes);
    expect(after.course.greenSurface?.tiles).toContainEqual(before.course.greenSurface!.tiles[0]);
    const effective = effectiveSurfaceTiles(after.course);
    const stored = after.course.surfaceIntent!.features[0];
    for (const index of markerIndices) {
      expect(after.course.tiles[index]).toBe(before.course.tiles[index]);
      expect(effective[index]).toBe(before.course.tiles[index]);
      expect(stored.coverage).not.toContain(index);
    }
    const clipped = rasterizeSurfaceFeatureDetailed(stored, after.course.width, after.course.height, new Set(stored.coverage));
    expect(clipped.tiles.some((point) => markerIndices.has(point.y * after.course.width + point.x))).toBe(false);
    expect(after.course.tiles[36 * after.course.width + 66]).toBe("fairway");

    const capital = { spent: 0, refunded: 0, byTerrainSpent: {}, byTerrainTiles: {} };
    const history = recordEditorEdit(emptyEditorEditHistory(), before, after, capital, action);
    const undone = undoEditorEdit(history, after, capital)!;
    expect(undone.snapshot.course).toEqual(before.course);
    expect(undone.snapshot.world.cash).toBe(before.world.cash);
    const redone = redoEditorEdit(undone.history, undone.snapshot, capital)!;
    expect(redone.snapshot.course).toEqual(after.course);
    expect(redone.snapshot.world.cash).toBe(after.world.cash);
  });

  it("makes a stroke containing only occupied cells a zero-cost no-op", () => {
    const before = fixture();
    const quote = previewTerrainStroke(before.course, [pin, pin, tee], "fairway", 0, 1, 100);
    expect(quote).toMatchObject({ changedCount: 0, unchangedCount: 0, duplicateCount: 1, excludedCount: 2, net: 0, affordable: true });
    expect(applyAction(before, { type: "PAINT_TILES", tiles: [pin, tee].map((point) => ({ ...point, terrain: "fairway" })) })).toEqual(before);
  });

  it.each<Terrain>(["water", "wetland"])("rejects the whole %s stroke across a marker", terrain => {
    const before = fixture();
    const points = [{ x: 54, y: 36 }, pin, tee];
    expect(previewTerrainStroke(before.course, points, terrain, before.world.cash, 1, 100).blockedBySite).toBe(true);
    const after = applyAction(before, { type: "PAINT_TILES", tiles: points.map(point => ({ ...point, terrain })) });
    expect(after.course).toBe(before.course);
    expect(after.world.cash).toBe(before.world.cash);
  });

  it.each<Terrain>(["rough", "green", "tee", "sand"])("preserves explicit %s terrain replacement semantics", (terrain) => {
    const before = fixture();
    const quote = previewTerrainStroke(before.course, [pin, tee], terrain, before.world.cash, 1, 100);
    expect(quote.excluded.protected).toBe(0);
    const after = applyAction(before, { type: "PAINT_TILES", tiles: [pin, tee].map((point) => ({ ...point, terrain })) });
    expect(after.course.tiles[pin.y * after.course.width + pin.x]).toBe(terrain);
    expect(after.course.tiles[tee.y * after.course.width + tee.x]).toBe(terrain);
  });

  it("clips edited fairway curves and preserves marker cells during underlay recomposition", () => {
    const before = fixture();
    const existing = corridorFeature(before.course, "fairway", [{ x: 54.5, y: 32.5 }, { x: 69.5, y: 32.5 }], 3);
    const raster = rasterizeSurfaceFeatureDetailed(existing, before.course.width, before.course.height);
    existing.coverage = raster.tiles.map((point) => point.y * before.course.width + point.x);
    existing.renderRings = raster.rings;
    for (const index of existing.coverage) before.course.tiles[index] = "fairway";
    before.course.surfaceIntent = { version: 1, nextId: 2, features: [existing] };
    const candidate: SurfaceFeature = { ...existing, geometry: { kind: "corridor", knots: [{ x: 54.5, y: 36.5 }, { x: 69.5, y: 36.5 }], width: 3 } };
    const prepared = prepareSurfaceFeatureEdit(before.course, candidate, before.world.cash, 1, 100)!;
    expect(prepared.preview.excluded.protected).toBe(markers.length);
    const after = applyAction(before, { type: "EDIT_SURFACE_FEATURE", feature: candidate });
    expect(after.course.tiles).toEqual(prepared.tiles);
    expect(after.world.cash).toBe(prepared.preview.projectedCash);
    for (const point of markers) {
      const index = point.y * before.course.width + point.x;
      expect(after.course.tiles[index]).toBe(before.course.tiles[index]);
      expect(prepared.feature.coverage).not.toContain(index);
      expect(prepared.preview.tiles.some((tile) => tile.x === point.x && tile.y === point.y)).toBe(false);
    }
  });
});
