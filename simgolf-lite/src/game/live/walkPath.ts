import type { Course, Point } from "../models/types";
import { isWalkableTerrain } from "../models/terrainRules";
import { bridgeTileSet, blockingDecorationSet } from "../models/decorations";
import { buildingFootprintSet } from "../models/buildings";

// Tile-aware walking routes for golfers so they path AROUND water instead of
// straight-lining over it. A lightweight 8-directional BFS on the tile grid;
// water (and out-of-bounds) is impassable. Returns the list of waypoints from
// just-after `from` through `to` (inclusive), simplified to direction-change
// corners, or null if no walkable route exists.

function inBounds(course: Course, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < course.width && y < course.height;
}

export interface WalkPathAuthority {
  bridges: Set<number>;
  blocked: Set<number>;
  isWalkable(x: number, y: number): boolean;
}

/** Shared terrain/building/decoration authority for every mobility router. */
export function walkPathAuthority(course: Course): WalkPathAuthority {
  const bridges = bridgeTileSet(course);
  const blocked = buildingFootprintSet(course);
  for (const index of blockingDecorationSet(course)) blocked.add(index);
  return { bridges, blocked, isWalkable: (x, y) => walkable(course, x, y, bridges, blocked) };
}

function walkable(course: Course, x: number, y: number, bridges: Set<number>, blocked: Set<number>): boolean {
  if (!inBounds(course, x, y)) return false;
  const index = y * course.width + x;
  if (blocked.has(index)) return false;
  return bridges.has(index) || isWalkableTerrain(course.tiles[index]);
}

const DIRS: Array<[number, number]> = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

export function findWalkPath(
  course: Course,
  from: Point,
  to: Point,
  maxExpansions = 12_000
): Point[] | null {
  const cells = findWalkPathCells(course, from, to, maxExpansions);
  if (!cells) return null;
  return simplifyWalkCells(cells);
}

/** Full unsimplified route evidence. Renderers should use `findWalkPath`. */
export function findWalkPathCells(
  course: Course,
  from: Point,
  to: Point,
  maxExpansions = 12_000,
  allowCell?: (x: number, y: number) => boolean,
): Point[] | null {
  const sx = Math.round(from.x);
  const sy = Math.round(from.y);
  const tx = Math.round(to.x);
  const ty = Math.round(to.y);
  const authority = walkPathAuthority(course);

  const open = allowCell ? (x: number, y: number) => authority.isWalkable(x, y) && allowCell(x, y) : authority.isWalkable;
  // If endpoints sit on water/out-of-bounds we can't route; caller falls back.
  if (!open(sx, sy) || !open(tx, ty)) return null;
  if (sx === tx && sy === ty) return [{ x: to.x, y: to.y }];

  const W = course.width;
  const startK = sy * W + sx;
  const goalK = ty * W + tx;
  // FIFO discovery fixes each predecessor once. The predecessor map also
  // records visited cells, and the goal can be returned as soon as it enters
  // the queue (including on the final permitted expansion).
  const prev = new Map<number, number>([[startK, startK]]);
  const queue = [startK];
  search: for (let head = 0; head < queue.length && head + 1 <= maxExpansions; head++) {
    const cur = queue[head];
    const cx = cur % W;
    const cy = (cur - cx) / W;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      const nk = ny * W + nx;
      if (prev.has(nk) || !open(nx, ny)) continue;
      // Prevent squeezing diagonally through a water pinch.
      if (dx !== 0 && dy !== 0 && (!open(nx, cy) || !open(cx, ny))) continue;
      prev.set(nk, cur);
      if (nk === goalK) break search;
      queue.push(nk);
    }
  }
  if (!prev.has(goalK)) return null;

  // Reconstruct tile path start -> goal.
  const cells: number[] = [];
  let k = goalK;
  cells.push(k);
  while (k !== startK) {
    const p = prev.get(k);
    if (p === undefined) return null;
    cells.push(p);
    k = p;
  }
  cells.reverse();

  return cells.map((c) => ({ x: c % W, y: (c - (c % W)) / W }));
}

/** Corners exclude the start. Keep them independent of the full route
 * evidence retained for terrain validation and worker transfers. */
export function simplifyWalkCells(cells: readonly Point[]): Point[] {
  const corners: Point[] = [];
  for (let i = 1; i < cells.length - 1; i++) {
    const a = cells[i - 1], b = cells[i], c = cells[i + 1];
    if (Math.sign(b.x - a.x) !== Math.sign(c.x - b.x)
      || Math.sign(b.y - a.y) !== Math.sign(c.y - b.y)) corners.push({ ...b });
  }
  if (cells.length) corners.push({ ...cells[cells.length - 1] });
  return corners;
}
