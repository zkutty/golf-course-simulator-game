import type { Point, Terrain } from "../models/types";
import type { LandscapeComponent } from "./landscapeGeometry";

const SAMPLE_STEP = 0.045;
const MAX_WIDTH = 0.34;
const NATURAL_TURF = new Set<Terrain>(["fairway", "tee", "rough"]);

/**
 * Follow the perimeter of each green, leaving adjacent green cells seamless.
 * Sample the accepted contour densely enough to follow grade and let its
 * gently varying apron blend into the approach at ordinary playing zoom.
 */
export function parklandGreenCollar(
  components: readonly LandscapeComponent[],
  tiles: readonly Terrain[],
  width: number,
  height: number,
  project: (point: Point) => Point,
  joined = false,
) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const component of components) {
    const single = component.cells.length === 1;
    if (component.terrain !== "green" || (!single && !joined)) continue;
    const owned = new Set(component.cells);
    if (component.cells.some(cell => tiles[cell] !== "green")) continue;
    const cx = component.cells[0] % width, cy = Math.floor(component.cells[0] / width);
    if (!component.cells.some(i => {
      const x = i % width;
      return (x > 0 && NATURAL_TURF.has(tiles[i - 1])) || (x < width - 1 && NATURAL_TURF.has(tiles[i + 1]))
        || NATURAL_TURF.has(tiles[i - width]) || NATURAL_TURF.has(tiles[i + width]);
    })) continue;
    const clearanceAt = (point: Point) => {
      let clearance = Math.min(MAX_WIDTH, point.x, point.y, width - point.x, height - point.y);
      // The strip is narrower than one cell. Look locally even on large greens.
      const col = Math.floor(point.x), row = Math.floor(point.y);
      for (let y = Math.max(0, row - 1); y <= Math.min(height - 1, row + 1); y++) {
        for (let x = Math.max(0, col - 1); x <= Math.min(width - 1, col + 1); x++) {
          const cell = y * width + x;
          if (owned.has(cell) || NATURAL_TURF.has(tiles[cell])) continue;
          clearance = Math.min(clearance, Math.max(0, x - point.x, point.x - x - 1, y - point.y, point.y - y - 1));
        }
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
        const reach = single ? 1 : Math.max(1, Math.min(6, Math.floor(points.length / 4)));
        const previous = points[(i + points.length - reach) % points.length];
        const next = points[(i + reach) % points.length];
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
        const bend = Math.hypot(2 * point.x - previous.x - next.x, 2 * point.y - previous.y - next.y);
        const inside = single
          ? Math.min(clearance, 0.075 + 0.23 * corner ** 4, Math.max(0, radius - 0.34))
          : Math.min(clearance, .105 + .55 * bend);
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
