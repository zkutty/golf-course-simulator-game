import { isOwnedTile } from "../estate/estate";
import { buildingFootprintSet } from "./buildings";
import { blockingDecorationSet } from "./decorations";
import { occupiedMarkerIndices } from "./terrainRules";
import type { Course } from "./types";
import type { TerrainPaintTile } from "./terrainStroke";

/** Prepare only a new stroke. Saved corner-only paths remain untouched.
 * Added shoulders are ordinary charged tiles, never renderer-only coverage. */
export function preparePathStrokeCoverage(course: Course, requested: readonly TerrainPaintTile[], protectedTrees = false) {
  const blocked = buildingFootprintSet(course);
  for (const cell of blockingDecorationSet(course)) blocked.add(cell);
  for (const cell of occupiedMarkerIndices(course)) blocked.add(cell);
  const trees = new Set(course.obstacles.filter(o => o.type === "tree").map(o => Math.round(o.y) * course.width + Math.round(o.x)));
  const allowed = (x: number, y: number, automatic: boolean) => {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= course.width || y >= course.height) return false;
    const cell = y * course.width + x, terrain = course.tiles[cell];
    if (!["rough", "deep_rough", "fairway", "path"].includes(terrain) || blocked.has(cell)
      || ((automatic || protectedTrees) && trees.has(cell))) return false;
    const h = course.elevations[cell] ?? 0;
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => {
      const nx = x + dx, ny = y + dy;
      return nx < 0 || ny < 0 || nx >= course.width || ny >= course.height
        || Math.abs((course.elevations[ny * course.width + nx] ?? h) - h) <= 1;
    });
  };
  const protectedCells = new Set(requested.filter(t => t.terrain === "path" && t.x >= 0 && t.y >= 0
    && t.x < course.width && t.y < course.height && !allowed(t.x, t.y, false)).map(t => t.y * course.width + t.x));
  const input = new Map(requested.map(t => [t.y * course.width + t.x, t]));
  const path = requested.filter(t => t.terrain === "path" && allowed(t.x, t.y, false) && isOwnedTile(course, t.x, t.y));
  const pathCells = new Set(path.map(t => t.y * course.width + t.x));
  // An already cardinally connected stroke can deliberately leave two tips
  // touching at a corner. Do not close that remote detour with a shortcut.
  const components = new Map<number, number>();
  for (const cell of pathCells) {
    if (components.has(cell)) continue;
    const queue = [cell]; components.set(cell, cell);
    for (let i = 0; i < queue.length; i++) {
      const x = queue[i] % course.width, y = Math.floor(queue[i] / course.width);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, next = ny * course.width + nx;
        if (nx < 0 || ny < 0 || nx >= course.width || ny >= course.height || !pathCells.has(next) || components.has(next)) continue;
        components.set(next, cell); queue.push(next);
      }
    }
  }
  const additions = new Map<number, TerrainPaintTile>();
  for (const p of path) for (const dy of [-1, 1]) {
    const x = p.x + 1, y = p.y + dy;
    if (x >= course.width || y < 0 || y >= course.height || !pathCells.has(y * course.width + x)
      || components.get(p.y * course.width + p.x) === components.get(y * course.width + x)) continue;
    const sides = [{ x, y: p.y }, { x: p.x, y }];
    // Cardinal ownership already connects this pair. Do not widen staircases
    // or recursively inflate a preview that is handed back for commitment.
    if (sides.some(s => pathCells.has(s.y * course.width + s.x))) continue;
    if (sides.some(side => allowed(side.x, side.y, true) && isOwnedTile(course, side.x, side.y)
      && course.tiles[side.y * course.width + side.x] === "path"
      && (!input.has(side.y * course.width + side.x) || input.get(side.y * course.width + side.x)?.terrain === "path"))) continue;
    const side = sides.filter(side => {
      const cell = side.y * course.width + side.x;
      return !input.has(cell) && allowed(side.x, side.y, true) && isOwnedTile(course, side.x, side.y);
    }).sort((a, b) => a.y * course.width + a.x - b.y * course.width - b.x)[0];
    if (side) additions.set(side.y * course.width + side.x, { ...side, terrain: "path" });
  }
  return { tiles: [...requested, ...[...additions].sort(([a], [b]) => a - b).map(([, t]) => t)], protectedCells };
}
