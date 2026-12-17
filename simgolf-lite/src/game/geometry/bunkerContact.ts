import type { Point, SurfacePoint } from "../models/types";
import { buildBunkerVisualRings, classifyBunkerVisualType, type BunkerVisualType } from "./bunkerContours";
import {
  fnv1a, pointInLandscapeRing, pointToSegmentDistance, ringSignedArea, roundLandscapeRing, traceComponentRings,
} from "./componentRings";
import { onTreeRough, type TreeGround } from "./treeFootprint";

export type BallCourse = TreeGround;

/**
 * The bank is an inset cut into rough, not the terrain seam outside it.
 * Trace only the sand union, in row-major order, so neither quality-specific
 * tessellation nor neighbouring turf seams can move the playable edge.
 */
export function bunkerContactRings(
  cells: readonly number[], width: number, height: number, type: BunkerVisualType,
): SurfacePoint[][] {
  const key = `sand-${fnv1a(`${width}x${height}:${cells.join(",")}`)}`;
  const rings = traceComponentRings(cells, width, height)
    .map(ring => roundLandscapeRing(ring, .4, 4))
    .sort((a, b) => Math.abs(ringSignedArea(b)) - Math.abs(ringSignedArea(a)));
  return buildBunkerVisualRings(rings, key, cells.length, type);
}

interface Bunker {
  cells: number[];
  rings: SurfacePoint[][];
}

// The live and frozen terrain arrays are immutable projections. A paint,
// split, join, or load supplies a new array. Build only a contacted bunker.
const byTiles = new WeakMap<readonly string[], { width: number; height: number; byCell: Map<number, Bunker> }>();

function bunkerAt(course: BallCourse, index: number): Bunker {
  const { tiles, width, height } = course;
  let cache = byTiles.get(tiles);
  if (!cache || cache.width !== width || cache.height !== height) {
    cache = { width, height, byCell: new Map() };
    byTiles.set(tiles, cache);
  }
  const cached = cache.byCell.get(index);
  if (cached) return cached;
  const cells = [index];
  const seen = new Set(cells);
  const add = (i: number) => {
    if (tiles[i] === "sand" && !seen.has(i)) {
      cells.push(i);
      seen.add(i);
    }
  };
  for (const i of cells) {
    if (i % width > 0) add(i - 1);
    if (i % width < width - 1) add(i + 1);
    if (i >= width) add(i - width);
    if (i + width < tiles.length) add(i + width);
  }
  cells.sort((a, b) => a - b);
  const type = classifyBunkerVisualType(cells, tiles, width, height);
  const bunker = { cells, rings: bunkerContactRings(cells, width, height, type) };
  for (const i of cells) cache.byCell.set(i, bunker);
  return bunker;
}

function contains(bunker: Bunker, world: Point): boolean {
  let inside = false;
  for (const ring of bunker.rings) if (pointInLandscapeRing(ring, world)) inside = !inside;
  return inside;
}

// At a concave neck the smoothed arc can cross the corner of the
// neighbouring turf. Include that corner only when both bordering cells
// are sand. Never classify a path or water cell by the adjacent contour.
function contactAtWorld(course: BallCourse, x: number, y: number): Bunker | null {
  if (x < 0 || y < 0 || x >= course.width || y >= course.height) return null;
  const { tiles, width, height } = course;
  const col = Math.floor(x), row = Math.floor(y);
  const index = row * width + col;
  let owner = index;
  if (tiles[index] !== "sand") {
    const sx = x - col < .5 ? -1 : 1, sy = y - row < .5 ? -1 : 1;
    if (col + sx < 0 || col + sx >= width || row + sy < 0 || row + sy >= height
      || tiles[index + sx] !== "sand" || tiles[index + sy * width] !== "sand"
      || tiles[index] === "water" || tiles[index] === "wetland" || tiles[index] === "path") return null;
    owner += sx;
  }
  const bunker = bunkerAt(course, owner);
  return contains(bunker, { x, y }) ? bunker : null;
}

/** Shot positions name tile centres. The bank is in world (vertex) space.
 * Keep the controlled-round cell convention for paths, penalties and all
 * other surfaces, even when the projected marker crosses a rules boundary. */
export function ballTerrainAt(course: BallCourse, point: Point): string {
  const { tiles, width, height } = course;
  const x = Math.max(0, Math.min(width - 1, Math.floor(point.x)));
  const y = Math.max(0, Math.min(height - 1, Math.floor(point.y)));
  const base = tiles[y * width + x] ?? "rough";
  if (base === "water" || base === "wetland" || base === "path") return base;
  const wx = point.x + .5, wy = point.y + .5;
  if (wx >= 0 && wy >= 0 && wx < width && wy < height) {
    if (contactAtWorld(course, wx, wy)) return "sand";
    const projected = tiles[Math.floor(wy) * width + Math.floor(wx)];
    if (projected === "sand") return "rough";
    if (projected === "fairway" && onTreeRough(course, point)) return "rough";
    if (base === "sand" && projected && projected !== "water" && projected !== "wetland" && projected !== "path") {
      return projected;
    }
  }
  return base === "sand" ? "rough" : base;
}

/** Distance to the closest edge, in world units, for points inside the sand. */
export function bunkerInteriorAtWorld(
  course: BallCourse, x: number, y: number,
): { cellCount: number; distance: number } | null {
  const bunker = contactAtWorld(course, x, y);
  if (!bunker) return null;
  const point = { x, y };
  let distance = Infinity;
  for (const ring of bunker.rings) for (let i = 0; i < ring.length; i++) {
    distance = Math.min(distance, pointToSegmentDistance(point, ring[i], ring[(i + 1) % ring.length]));
  }
  return { cellCount: bunker.cells.length, distance };
}
