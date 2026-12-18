import type { SurfacePoint } from "../models/types";
import { pointInLandscapeRing } from "./componentRings";

type TreeSource = { x: number; y: number; type: string };
export interface TreeGround<T extends string = string> {
  width: number;
  height: number;
  tiles: readonly T[];
  obstacles?: readonly TreeSource[];
}

export interface TreeBed {
  shrub: boolean;
  /** Tile coordinates. The trunk in world space is at (x + .5, y + .5). */
  x: number;
  y: number;
  /** A closed region in world coordinates, implicitly joined from last to first. */
  ring: readonly SurfacePoint[];
  /** Adjacent trunks on grass, including the ones already in rough. */
  neighbors: readonly number[];
}

interface Field {
  width: number;
  height: number;
  beds: Map<number, TreeBed>;
  floor: Map<number, TreeBed>;
  byCell: Map<number, TreeBed[]>;
  care?: string[];
}

// Terrain edits and planting replace independent arrays. A frozen round can
// share either one with the editor, so neither is sufficient as the cache key.
const cache = new WeakMap<readonly string[], WeakMap<readonly TreeSource[], Field>>();
const empty = new Map<number, TreeBed>();
const directions = Array.from({ length: 48 }, (_, i) => {
  const t = i * Math.PI / 24;
  return { t, u: Math.cos(t), v: Math.sin(t) };
});

function buildField(course: TreeGround, obstacles: readonly TreeSource[]): Field {
  const { width, height, tiles } = course;
  const beds = new Map<number, TreeBed>();
  const floor = new Map<number, TreeBed>();
  const byCell = new Map<number, TreeBed[]>();
  const trees = new Set<number>();
  const shrubs = new Set<number>();
  for (const o of obstacles) {
    if ((o.type !== "tree" && o.type !== "bush") || !Number.isInteger(o.x) || !Number.isInteger(o.y)
      || o.x < 0 || o.x >= width || o.y < 0 || o.y >= height) continue;
    const cell = o.y * width + o.x;
    if (o.type === "bush") shrubs.add(cell);
    if (tiles[cell] === "fairway" || tiles[cell] === "rough") trees.add(cell);
  }
  // Include only the first row of an adjoining stand. A whole forest must
  // not acquire new lie or rendering work because of a single fairway edit.
  const sites = new Set<number>();
  for (const cell of trees) {
    if (tiles[cell] !== "fairway") continue;
    sites.add(cell);
    const x = cell % width;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const n = cell + dy * width + dx;
      if (x + dx >= 0 && x + dx < width && trees.has(n)) sites.add(n);
    }
  }
  for (const cell of sites) {
    const x = cell % width, y = Math.floor(cell / width);
    const neighbors: number[] = [];
    const offsets: SurfacePoint[] = [];
    const near: number[] = [];
    // Conservative axis bounds keep even the chords between sampled points
    // off a protected corner. The edge may feather into adjacent fairway.
    let left = -.92, right = .92, top = -.92, bottom = .92;
    const corners: SurfacePoint[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const n = cell + dy * width + dx;
      if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height
        || (tiles[n] !== "fairway" && tiles[n] !== "rough")) {
        if (dx && dy) {
          corners.push({ x: dx, y: dy });
          continue;
        }
        if (dx < 0) left = -.5;
        if (dx > 0) right = .5;
        if (dy < 0) top = -.5;
        if (dy > 0) bottom = .5;
        continue;
      }
      near.push(n);
      if ((dx || dy) && sites.has(n)) {
        neighbors.push(n);
        const length = Math.hypot(dx, dy);
        offsets.push({ x: dx / length, y: dy / length });
      }
    }
    const shrub = shrubs.has(cell);
    const seed = x * 79 + y * 67;
    const ring = directions.map(({ t, u, v }) => {
      let r = (shrub ? .43 : .638) + .043 * Math.sin(3 * t + seed) + .035 * Math.cos(5 * t - seed) + .021 * Math.sin(11 * t + seed);
      for (const d of offsets) {
        // Widen only toward the adjoining trunk, enough for diagonal joins.
        const turn = 1 - (u * d.x + v * d.y);
        r = Math.max(r, (shrub ? .81 : .91) - 1.45 * turn * turn);
      }
      // A diagonal hazard cuts only its own corner, leaving the two adjacent
      // sides free to meet a neighboring tree on the same mowing line.
      for (const d of corners) {
        const projected = u * d.x + v * d.y;
        if (projected > 1) r = Math.min(r, 1 / projected);
      }
      return {
        x: x + .5 + Math.max(left, Math.min(right, u * r)),
        y: y + .5 + Math.max(top, Math.min(bottom, v * r)),
      };
    });
    const bed = { x, y, ring, neighbors, shrub };
    floor.set(cell, bed);
    if (tiles[cell] === "fairway") beds.set(cell, bed);
    for (const n of near) {
      const list = byCell.get(n);
      if (list) list.push(bed);
      else byCell.set(n, [bed]);
    }
  }
  return { width, height, beds, floor, byCell };
}

function fieldFor(course: TreeGround) {
  const { tiles, obstacles, width, height } = course;
  if (!obstacles?.length) return undefined;
  let byObstacle = cache.get(tiles);
  if (!byObstacle) cache.set(tiles, byObstacle = new WeakMap());
  let field = byObstacle.get(obstacles);
  if (!field || field.width !== width || field.height !== height) {
    field = buildField(course, obstacles);
    byObstacle.set(obstacles, field);
  }
  return field;
}

export function treeBeds(course: TreeGround): ReadonlyMap<number, TreeBed> {
  return fieldFor(course)?.beds ?? empty;
}

/** Also join the first trunk on existing rough. Its grass edge participates
 * in the same contact test at the cut, but it adds no second care charge. */
export function treeFloorBeds(course: TreeGround): ReadonlyMap<number, TreeBed> {
  return fieldFor(course)?.floor ?? empty;
}

/** Cell-level management and inspection. Never persist this over player paint. */
export function treeCareTiles<T extends string>(course: TreeGround<T>): readonly (T | "rough")[] {
  const field = fieldFor(course);
  if (!field?.beds.size) return course.tiles;
  if (!field.care) {
    field.care = [...course.tiles];
    for (const cell of field.beds.keys()) field.care[cell] = "rough";
  }
  return field.care as readonly (T | "rough")[];
}

/** Integer shot positions name tile centers, unlike world vertices. */
export function onTreeRough(course: TreeGround, point: SurfacePoint): boolean {
  const x = point.x + .5, y = point.y + .5;
  if (x < 0 || x >= course.width || y < 0 || y >= course.height) return false;
  const cell = Math.floor(y) * course.width + Math.floor(x);
  if (course.tiles[cell] !== "fairway") return false;
  const candidates = fieldFor(course)?.byCell.get(cell);
  return candidates?.some(bed => pointInLandscapeRing(bed.ring, { x, y })) ?? false;
}
