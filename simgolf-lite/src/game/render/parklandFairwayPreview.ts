import type { Point, Terrain } from "../models/types";
import { traceComponentRings } from "./landscapeGeometry";
import { buildFairwayCurve } from "./parklandFairwayCurve";
import { buildTerrainPresentationMap } from "./terrainPresentationPolicy";

// One existing cell at a join, four knots for the cubic and its smoothing
// stencil, then a neighbor for singleton classification and the crop edge.
const HALO = 7;
const corners = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] as const;

/** Project just the quoted paint using the same displaced grid as the finished cut. */
export function parklandFairwayPreview(
  tiles: readonly Terrain[], width: number, height: number,
  accepted: readonly Point[], changes: readonly Point[],
  project: (x: number, y: number) => Point,
) {
  const fills: number[][] = [];
  const outlines: number[][] = [];
  if (!accepted.length) return { fills, outlines };
  // A drag can cross a whole existing cut before changing just its tip.
  // Keep the emphasis at that tip and its immediate joins.
  const footprint = changes.length ? changes : accepted;
  let left = width, top = height, right = 0, bottom = 0;
  for (const { x, y } of footprint) {
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  }
  left = Math.max(0, left - HALO);
  top = Math.max(0, top - HALO);
  const w = Math.min(width, right + HALO) - left;
  const h = Math.min(height, bottom + HALO) - top;
  const local: Terrain[] = [];
  for (let y = 0; y < h; y++) {
    const start = (top + y) * width + left;
    for (let x = 0; x < w; x++) local.push(tiles[start + x]);
  }
  // Unchanged coverage keeps the effective lie (including surface care).
  for (const { x, y } of changes) local[(y - top) * w + x - left] = "fairway";
  const { presentationTiles } = buildTerrainPresentationMap(local, w, h, "parkland");
  const cells: number[] = [];
  for (let i = 0; i < local.length; i++) if (presentationTiles[i] === "fairway") cells.push(i);
  const rings = traceComponentRings(cells, w, h);
  const bounds = { minX: 0, minY: 0, maxX: w, maxY: h };
  const { surface } = buildFairwayCurve([{ terrain: "fairway", rings, bounds }], local, w, h);
  const add = (points: number[], x: number, y: number) => {
    const p = surface(x, y);
    const iso = project(left + (p?.x ?? x), top + (p?.y ?? y));
    points.push(iso.x, iso.y);
  };
  // Adjacent polygons share samples. No internal strokes or filled islands
  // across an excluded cell, even when the brush closes a loop.
  const visible = new Set<number>();
  for (const tile of footprint) {
    const x = tile.x - left, y = tile.y - top;
    const cell = y * w + x;
    visible.add(cell);
    if (x) visible.add(cell - 1);
    if (x + 1 < w) visible.add(cell + 1);
    visible.add(cell - w);
    visible.add(cell + w);
    const fill: number[] = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = corners[i], [s, t] = corners[i + 1];
      for (let j = 0; j < 4; j++) add(fill, x + u + (s - u) * j / 4, y + v + (t - v) * j / 4);
    }
    fills.push(fill);
  }
  if (!changes.length) return { fills, outlines };
  // Only follow the outside of the resulting fairway. Continue one cell
  // into a join, leaving no transverse line or artificial cap at a crop.
  for (const ring of rings) {
    const lit = ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      const ownerX = Math.floor(a.x + (dx - dy) / 2);
      const ownerY = Math.floor(a.y + (dy + dx) / 2);
      return visible.has(ownerY * w + ownerX);
    });
    // A second brush pass overlaps a short stretch of the old edge at
    // each bend. Bridge those gaps on the same contour, without lighting
    // an unchanged run elsewhere or drawing a chord across the turf.
    for (let i = 0; i < lit.length; i++) {
      if (!lit[i] || lit[(i + 1) % lit.length]) continue;
      let j = 2;
      while (j <= 4 && !lit[(i + j) % lit.length]) j++;
      if (j <= 4 && j < lit.length) {
        for (let k = 1; k < j; k++) lit[(i + k) % lit.length] = true;
      }
    }
    let line: number[] | undefined;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      if (!lit[i]) {
        line = undefined;
        continue;
      }
      if (!line) {
        line = [];
        outlines.push(line);
        add(line, a.x, a.y);
      }
      for (let j = 1; j <= 4; j++) add(line, a.x + dx * j / 4, a.y + dy * j / 4);
    }
  }
  return { fills, outlines };
}
