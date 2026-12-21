import type { Hole, Point, Terrain } from "../models/types";
import { buildFairwayCurve } from "./parklandFairwayCurve";
import type { LandscapeComponent } from "./landscapeGeometry";

const MOWING_PERIOD_TILES = 3.8;


export interface FairwayMowingFrame {
  acrossBands: Point;
  phase: number;
  narrowness: number;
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
  const narrowness = 1 - smoothstep(0, 0.5, crossVariance);
  bearing += 0.34 * narrowness;
  const phase = ((Math.imul(width, 31) ^ Math.imul(height, 113)) >>> 0) % 53 / 53;
  return { acrossBands: { x: Math.cos(bearing), y: Math.sin(bearing) }, phase, narrowness };
}

export function parklandMowingUv(frame: FairwayMowingFrame, x: number, y: number): readonly [number, number] {
  return [(x * frame.acrossBands.x + y * frame.acrossBands.y) / MOWING_PERIOD_TILES + frame.phase, frame.narrowness];
}

// Pinch the ribbon near a third material, including the diagonal cell at a
// junction. A transparent endpoint alone still paints a triangular sliver.
function shoulderClearance(point: Point, tiles: readonly Terrain[], width: number, height: number, apron?: ReadonlySet<number>) {
  let limit = 0.48;
  for (let y = Math.max(0, Math.floor(point.y - 0.48)); y <= Math.min(height - 1, point.y + 0.48); y++) {
    for (let x = Math.max(0, Math.floor(point.x - 0.48)); x <= Math.min(width - 1, point.x + 0.48); x++) {
      const terrain = tiles[y * width + x];
      if (terrain === "fairway" || terrain === "rough" || terrain === "deep_rough"
        || terrain === "green" && apron?.has(y * width + x)) continue;
      limit = Math.min(limit, Math.max(0, x - point.x, point.x - x - 1, y - point.y, point.y - y - 1));
    }
  }
  return limit;
}

// A fairway contour normally stops where the playable green begins.
// Extend its feathered shoulder over the exposed rough corners of a
// compact cut. The putting surface itself is painted above this ribbon.
export function approachShoulders(rough: readonly number[], tiles: readonly Terrain[], width: number) {
  const runs: Point[][] = [];
  for (const cell of rough) {
    const x = cell % width, y = Math.floor(cell / width);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (x + dx < 0 || x + dx >= width || tiles[cell + dx + dy * width] !== "fairway") continue;
      const points: Point[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12, inset = .5 - .055 * Math.sin(Math.PI * t);
        points.push({ x: x + .5 + dx * inset + dy * (t - .5), y: y + .5 + dy * inset - dx * (t - .5) });
      }
      runs.push(points);
    }
  }
  return runs;
}

export function parklandFairwayCollar(
  components: readonly LandscapeComponent[],
  tiles: readonly Terrain[],
  width: number,
  height: number,
  project: (point: Point) => Point,
  runs = buildFairwayCurve(components, tiles, width, height).runs,
  roughApron: readonly number[] = [],
) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  // Only a finishing green with one authoritative cell receives an approach
  // flare. Larger authored greens already have their own broad surrounds.
  const finishingGreens: Point[] = [];
  for (let cell = 0; cell < tiles.length; cell++) {
    if (tiles[cell] !== "green") continue;
    const x = cell % width, y = Math.floor(cell / width);
    const neighbors = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]
      .filter(([u, v]) => u >= 0 && u < width && v >= 0 && v < height)
      .map(([u, v]) => tiles[v * width + u]);
    if (!neighbors.includes("green") && neighbors.includes("fairway")) finishingGreens.push({ x: x + 0.5, y: y + 0.5 });
  }
  const apron = roughApron.length ? new Set(roughApron) : undefined;
  const shoulders = apron ? [...runs, ...approachShoulders(roughApron, tiles, width)] : runs;
  for (const points of shoulders) {
    const last = points.length - 1;
    const closed = points[0].x === points[last].x && points[0].y === points[last].y;
    const firstVertex = positions.length / 2;
    for (const [index, point] of points.entries()) {
      const previous = points[index > 0 ? index - 1 : closed ? last - 1 : 0];
      const next = points[index < last ? index + 1 : closed ? 1 : last];
      const dx = next.x - previous.x;
      const dy = next.y - previous.y;
      const length = Math.hypot(dx, dy) || 1;
      // A broad, uneven first cut softens long straight brush passes. Keep
      // its outer limit short of the neighboring lie center and leave the
      // center of even a one-cell fairway available for the mowing bands.
      const drift = 0.68 * Math.sin(point.x * 0.67 + point.y * 0.91)
        + 0.32 * Math.sin(point.y * 1.49 - point.x * 1.28);
      const grain = Math.sin(point.x * 17.3 + point.y * 9.7) * Math.cos(point.y * 21.3 - point.x * 5.6);
      const clearance = shoulderClearance(point, tiles, width, height, apron);
      let approach = 0;
      for (const green of finishingGreens) {
        approach = Math.max(approach, 1 - smoothstep(0.75, 3.5, Math.hypot(point.x - green.x, point.y - green.y)));
      }
      const outside = Math.min(clearance, 0.35 + 0.11 * drift + 0.007 * grain + 0.075 * approach);
      const inside = Math.min(clearance, 0.13 - 0.025 * drift + 0.008 * grain);
      const outer = project({
        x: Math.max(0, Math.min(width, point.x + dy / length * outside)),
        y: Math.max(0, Math.min(height, point.y - dx / length * outside)),
      });
      const inner = project({
        x: Math.max(0, Math.min(width, point.x - dy / length * inside)),
        y: Math.max(0, Math.min(height, point.y + dx / length * inside)),
      });
      const fade = !closed && (index === 0 || index === last) ? 0 : 0.5;
      const seam = project(point);
      // Pin the shared midtone to the actual boundary. With only two ribbon
      // vertices, varying the outside width moved that midtone away from the
      // seam and left a dark rail showing through on straight approaches.
      positions.push(outer.x, outer.y, seam.x, seam.y, inner.x, inner.y);
      uvs.push(0, fade, 0.6, fade, 1, fade);
      if (index === 0) continue;
      const vertex = firstVertex + index * 3;
      for (let band = 0; band < 2; band++) {
        const v = vertex + band;
        indices.push(v - 3, v, v + 1, v - 3, v + 1, v - 2);
      }
    }
  }
  return { positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint32Array(indices) };
}

function smoothstep(lo: number, hi: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

export function parklandMowingBandsPixel(phase: number, standardColorVision: boolean, narrowness = 0): [number, number, number, number] {
  // Both nap directions carry a warm short-cut body above the meadow.
  // This value floor survives overview downsampling on one-cell approaches;
  // alternating nap remains a single world-phase pass without a tile grid.
  // Accessibility retains its established neutral contrast.
  const narrow = standardColorVision ? Math.max(0, Math.min(1, narrowness)) : 0;
  const light = standardColorVision ? [181, 207, 124] : [245, 245, 245];
  const dark = standardColorVision ? [103, 151, 77] : [46, 46, 46];
  const transition = 0.21 + 0.17 * narrow;
  const mix = smoothstep(-transition, transition, Math.cos(phase * Math.PI * 2));
  return [
    Math.round(dark[0] + (light[0] - dark[0]) * mix),
    Math.round(dark[1] + (light[1] - dark[1]) * mix),
    Math.round(dark[2] + (light[2] - dark[2]) * mix),
    standardColorVision ? Math.round(102 - 14 * narrow) : 48,
  ];
}

export function parklandCollarPixel(across: number, along: number, standardColorVision: boolean): [number, number, number, number] {
  // Blend across the actual tile seam with a midtone, then taper both
  // ways. A dark stroke here makes narrow holes look like parallel rails.
  const strength = smoothstep(0, 0.35, across) * (1 - smoothstep(0.66, 1, across));
  const ends = smoothstep(0, 0.4, Math.min(along, 1 - along));
  const alpha = Math.round(strength * ends * (standardColorVision ? 194 : 80));
  const cut = smoothstep(0.38, 0.84, across);
  return standardColorVision
    ? [Math.round(85 + 29 * cut), Math.round(145 + 20 * cut), Math.round(70 + 13 * cut), alpha]
    : [105, 105, 105, alpha];
}
