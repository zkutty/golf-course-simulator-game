import type { Hole, Point, Terrain } from "../models/types";
import { buildFairwayCurve } from "./parklandFairwayCurve";
import type { LandscapeComponent } from "./landscapeGeometry";

const MOWING_PERIOD_TILES = 3.8;


export interface FairwayMowingFrame {
  acrossBands: Point;
  phase: number;
}

export function parklandMowingFrame(
  component: LandscapeComponent, width: number, height: number, holes: readonly Pick<Hole, "tee" | "green">[],
): FairwayMowingFrame {
  let originX = 0;
  let originY = 0;
  for (const cell of component.cells) {
    originX += cell % width + 0.5;
    originY += Math.floor(cell / width) + 0.5;
  }
  originX /= component.cells.length;
  originY /= component.cells.length;

  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const cell of component.cells) {
    const x = cell % width + 0.5 - originX;
    const y = Math.floor(cell / width) + 0.5 - originY;
    xx += x * x;
    xy += x * y;
    yy += y * y;
  }
  // A private course still has organized mowing while the first hole has no
  // markers. Once routed, the nearest nearby tee-to-green line takes over.
  let bearing = Math.abs(xx - yy) + Math.abs(xy) < 0.1 ? Math.PI / 5 : 0.5 * Math.atan2(2 * xy, xx - yy);
  let nearestRoute = 5 * 5;
  for (const { tee, green } of holes) {
    if (!tee || !green) continue;
    const dx = green.x - tee.x;
    const dy = green.y - tee.y;
    const length2 = dx * dx + dy * dy;
    if (length2 < 4) continue;
    const x = originX - (tee.x + 0.5);
    const y = originY - (tee.y + 0.5);
    const along = Math.min(1, Math.max(0, (x * dx + y * dy) / length2));
    const distance2 = (x - dx * along) ** 2 + (y - dy * along) ** 2;
    if (distance2 >= nearestRoute) continue;
    nearestRoute = distance2;
    bearing = Math.atan2(dy, dx);
  }
  // A shallow diagonal pass on narrow cuts avoids evenly spaced, tile-sized
  // blocks. Ease back to the route bearing as the surface opens up.
  const crossVariance = (xx + yy - Math.hypot(xx - yy, 2 * xy)) / (2 * component.cells.length);
  bearing += 0.34 * (1 - smoothstep(0, 0.5, crossVariance));
  const phase = ((Math.imul(width, 31) ^ Math.imul(height, 113)) >>> 0) % 53 / 53;
  return { acrossBands: { x: Math.cos(bearing), y: Math.sin(bearing) }, phase };
}

export function parklandMowingUv(frame: FairwayMowingFrame, x: number, y: number): readonly [number, number] {
  return [(x * frame.acrossBands.x + y * frame.acrossBands.y) / MOWING_PERIOD_TILES + frame.phase, 0.5];
}

// Pinch the ribbon near a third material, including the diagonal cell at a
// junction. A transparent endpoint alone still paints a triangular sliver.
function shoulderClearance(point: Point, tiles: readonly Terrain[], width: number, height: number) {
  let limit = 0.4;
  for (let y = Math.max(0, Math.floor(point.y - 0.4)); y <= Math.min(height - 1, point.y + 0.4); y++) {
    for (let x = Math.max(0, Math.floor(point.x - 0.4)); x <= Math.min(width - 1, point.x + 0.4); x++) {
      const terrain = tiles[y * width + x];
      if (terrain === "fairway" || terrain === "rough" || terrain === "deep_rough") continue;
      limit = Math.min(limit, Math.max(0, x - point.x, point.x - x - 1, y - point.y, point.y - y - 1));
    }
  }
  return limit;
}

export function parklandFairwayCollar(
  components: readonly LandscapeComponent[],
  tiles: readonly Terrain[],
  width: number,
  height: number,
  project: (point: Point) => Point,
  runs = buildFairwayCurve(components, tiles, width, height).runs,
) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const points of runs) {
    const last = points.length - 1;
    const closed = points[0].x === points[last].x && points[0].y === points[last].y;
    const firstVertex = positions.length / 2;
    for (const [index, point] of points.entries()) {
      const previous = points[index > 0 ? index - 1 : closed ? last - 1 : 0];
      const next = points[index < last ? index + 1 : closed ? 1 : last];
      const dx = next.x - previous.x;
      const dy = next.y - previous.y;
      const length = Math.hypot(dx, dy) || 1;
      // Both margins follow the same slow, world-space drift. The outer
      // falloff never reaches halfway across the adjacent cell, and the
      // inner falloff leaves a clear mown center even on one-cell strips.
      const drift = 0.68 * Math.sin(point.x * 0.67 + point.y * 0.91)
        + 0.32 * Math.sin(point.y * 1.49 - point.x * 1.28);
      const grain = Math.sin(point.x * 17.3 + point.y * 9.7) * Math.cos(point.y * 21.3 - point.x * 5.6);
      const clearance = shoulderClearance(point, tiles, width, height);
      const outside = Math.min(clearance, 0.23 + 0.13 * drift + 0.012 * grain);
      const inside = Math.min(clearance, 0.13 - 0.05 * drift + 0.012 * grain);
      const outer = project({
        x: Math.max(0, Math.min(width, point.x + dy / length * outside)),
        y: Math.max(0, Math.min(height, point.y - dx / length * outside)),
      });
      const inner = project({
        x: Math.max(0, Math.min(width, point.x - dy / length * inside)),
        y: Math.max(0, Math.min(height, point.y + dx / length * inside)),
      });
      const fade = !closed && (index === 0 || index === last) ? 0 : 0.5;
      positions.push(outer.x, outer.y, inner.x, inner.y);
      uvs.push(0, fade, 1, fade);
      if (index === 0) continue;
      const vertex = firstVertex + index * 2;
      indices.push(vertex - 2, vertex, vertex + 1, vertex - 2, vertex + 1, vertex - 1);
    }
  }
  return { positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint32Array(indices) };
}

function smoothstep(lo: number, hi: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

export function parklandMowingBandsPixel(phase: number, standardColorVision: boolean): [number, number, number, number] {
  const light = standardColorVision ? [170, 194, 109] : [245, 245, 245];
  const dark = standardColorVision ? [54, 111, 58] : [46, 46, 46];
  const mix = smoothstep(-0.21, 0.21, Math.cos(phase * Math.PI * 2));
  return [
    Math.round(dark[0] + (light[0] - dark[0]) * mix),
    Math.round(dark[1] + (light[1] - dark[1]) * mix),
    Math.round(dark[2] + (light[2] - dark[2]) * mix),
    standardColorVision ? 65 : 48,
  ];
}

export function parklandCollarPixel(across: number, along: number, standardColorVision: boolean): [number, number, number, number] {
  // Blend across the actual tile seam with a midtone, then taper both
  // ways. A dark stroke here makes narrow holes look like parallel rails.
  const strength = smoothstep(0, 0.35, across) * (1 - smoothstep(0.66, 1, across));
  const ends = smoothstep(0, 0.4, Math.min(along, 1 - along));
  const alpha = Math.round(strength * ends * (standardColorVision ? 167 : 80));
  const cut = smoothstep(0.38, 0.84, across);
  return standardColorVision
    ? [Math.round(60 + 26 * cut), Math.round(128 + 18 * cut), Math.round(65 + 9 * cut), alpha]
    : [105, 105, 105, alpha];
}
