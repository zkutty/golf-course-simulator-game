import type { Point, Terrain } from "../models/types";
import type { LandscapeComponent } from "./landscapeGeometry";

const SAMPLE_STEP = 0.045;
const MAX_WIDTH = 0.34;
const NATURAL_TURF = new Set<Terrain>(["fairway", "tee", "rough"]);

/**
 * A finish over the existing single-cell green seam, never a new green mask.
 * Sample the accepted contour densely enough to follow grade and let its
 * gently varying apron blend into the approach at ordinary playing zoom.
 */
export function parklandGreenCollar(
  components: readonly LandscapeComponent[],
  tiles: readonly Terrain[],
  width: number,
  height: number,
  project: (point: Point) => Point,
) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const component of components) {
    if (component.terrain !== "green" || component.cells.length !== 1) continue;
    const cell = component.cells[0];
    if (tiles[cell] !== "green") continue;
    const cx = cell % width, cy = Math.floor(cell / width);
    if (![[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]].some(([x, y]) => (
      x >= 0 && x < width && y >= 0 && y < height && NATURAL_TURF.has(tiles[y * width + x])
    ))) continue;
    const protectedCells: Point[] = [];
    for (let y = Math.max(0, cy - 2); y <= Math.min(height - 1, cy + 2); y++) {
      for (let x = Math.max(0, cx - 2); x <= Math.min(width - 1, cx + 2); x++) {
        if (y * width + x !== cell && !NATURAL_TURF.has(tiles[y * width + x])) protectedCells.push({ x, y });
      }
    }
    const clearanceAt = (point: Point) => {
      let clearance = Math.min(MAX_WIDTH, point.x, point.y, width - point.x, height - point.y);
      for (const { x, y } of protectedCells) {
        clearance = Math.min(clearance, Math.max(0, x - point.x, point.x - x - 1, y - point.y, point.y - y - 1));
      }
      // Reserve a whole sampling interval: triangles between the samples must
      // clear a third material too, even at diagonal sand/path junctions.
      return Math.max(0, clearance - SAMPLE_STEP);
    };
    for (const ring of component.rings) {
      const points: Point[] = [];
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / SAMPLE_STEP));
        for (let step = 0; step < count; step++) {
          const t = step / count;
          points.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        }
      }
      if (points.length < 3) continue;
      const firstVertex = positions.length / 2;
      for (let i = 0; i <= points.length; i++) {
        const point = points[i % points.length];
        const previous = points[(i + points.length - 1) % points.length];
        const next = points[(i + 1) % points.length];
        const dx = next.x - previous.x, dy = next.y - previous.y;
        const length = Math.hypot(dx, dy) || 1;
        const clearance = clearanceAt(point);
        const drift = Math.sin(point.x * 2.3 + point.y * 1.7) * 0.65
          + Math.sin(point.y * 3.1 - point.x * 1.9) * 0.35;
        const outside = Math.min(clearance, 0.25 + drift * 0.055);
        // The bright center should turn gently through each corner, rather
        // than leave a smaller square inside the outer feather. Concentrate
        // the wider inward fade around the diagonals; side centers retain the
        // narrow collar and the middle of the putting surface stays clear.
        const ox = point.x - cx - 0.5, oy = point.y - cy - 0.5;
        const radius = Math.hypot(ox, oy);
        const corner = radius > 0 ? 2 * Math.abs(ox * oy) / (radius * radius) : 0;
        const inside = Math.min(clearance, 0.075 + 0.23 * corner ** 4, Math.max(0, radius - 0.34));
        const outer = project({ x: point.x + dy / length * outside, y: point.y - dx / length * outside });
        const inner = project({ x: point.x - dy / length * inside, y: point.y + dx / length * inside });
        positions.push(outer.x, outer.y, inner.x, inner.y);
        uvs.push(0, 0.5, 1, 0.5);
        if (!i) continue;
        const vertex = firstVertex + i * 2;
        indices.push(vertex - 2, vertex, vertex + 1, vertex - 2, vertex + 1, vertex - 1);
      }
    }
  }
  return { positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint32Array(indices) };
}

export function parklandGreenCollarPixel(across: number, standardColorVision: boolean): [number, number, number, number] {
  const smooth = (lo: number, hi: number) => {
    const t = Math.max(0, Math.min(1, (across - lo) / (hi - lo)));
    return t * t * (3 - 2 * t);
  };
  const weight = smooth(0, 0.36) * (1 - smooth(0.67, 1));
  const cut = smooth(0.3, 0.9);
  return standardColorVision
    ? [Math.round(76 + cut * 22), Math.round(139 + cut * 34), Math.round(69 + cut * 21), Math.round(weight * 166)]
    : [136, 136, 136, Math.round(weight * 74)];
}
