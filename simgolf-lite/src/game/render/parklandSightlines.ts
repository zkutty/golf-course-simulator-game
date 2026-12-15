import type { Obstacle, Point, Terrain } from "../models/types";

/** Shorter trees at the edge of a hole keep approaches visible from either
 * direction. Never resize an individual planting or change obstacle identity. */
export function edgeTreeScale(tree: Obstacle, scale: number, tiles: readonly Terrain[], width: number) {
  if (tree.type !== "tree" || tree.origin !== "natural") return scale;
  let limit = scale;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const x = tree.x + dx, y = tree.y + dy;
    if (x < 0 || x >= width || y < 0) continue;
    const tile = tiles[y * width + x];
    if (tile !== "green" && tile !== "fairway" && tile !== "tee") continue;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    limit = Math.min(limit, distance <= 1 ? 1.19 : 1.65);
  }
  return limit;
}

/** Index the projected stroke when its geometry changes. Keep pointer and
 * camera movement free of whole-course scans or per-tree projection work. */
export function indexPaintPreview(points: readonly Point[], project: (tile: Point) => Point) {
  if (!points.length) return undefined;
  const ordered = points.map(project).sort((a, b) => a.x - b.x);
  return (x: number, y: number, width: number, height: number) => {
    const radius = width * .5 + 10;
    let lo = 0, hi = ordered.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ordered[mid].x < x - radius) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < ordered.length && ordered[i].x <= x + radius; i++) {
      const depth = y - ordered[i].y;
      if (depth >= -8 && depth <= height + 5) return true;
    }
    return false;
  };
}
