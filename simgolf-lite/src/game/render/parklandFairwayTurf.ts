import type { Hole, Point, Terrain } from "../models/types";
import { buildLandscapeBoundaryRuns } from "./landscapeEdges";
import { ringSignedArea, type LandscapeComponent } from "./landscapeGeometry";

const MOWING_PERIOD_TILES = 3.8;
const COLLAR_SAMPLE_SPACING = 0.25;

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

function densify(points: readonly Point[]): Point[] {
  const result: Point[] = [points[0]];
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1];
    const b = points[index];
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / COLLAR_SAMPLE_SPACING);
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      result.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return result;
}

export function parklandFairwayCollar(
  components: readonly LandscapeComponent[],
  tiles: readonly Terrain[],
  width: number,
  height: number,
  project: (point: Point) => Point,
) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  // Rough and deep rough share a cut. Splitting the ribbon at every change
  // of grass would cause transparent notches along an otherwise clean edge.
  const neighbors = tiles.includes("deep_rough")
    ? tiles.map((terrain) => terrain === "deep_rough" ? "rough" : terrain)
    : tiles;
  const turns = new Set<number>();
  for (const component of components) {
    // Internal islands and maintained/hazard neighbors already have their
    // own fringe. The mowing turn is one band with a soft exterior edge.
    const exteriors = component.rings.filter((ring) => ringSignedArea(ring) > 0);
    const runs = buildLandscapeBoundaryRuns(exteriors, "fairway", neighbors, width, height);
    for (const run of runs) {
      if (run.outsideTerrain !== "rough") continue;
      const points = densify(run.points);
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
        const outside = 0.225 + 0.135 * drift;
        const inside = 0.155 - 0.06 * drift;
        const outer = project({
          x: Math.max(0, Math.min(width, point.x + dy / length * outside)),
          y: Math.max(0, Math.min(height, point.y - dx / length * outside)),
        });
        const inner = project({
          x: Math.max(0, Math.min(width, point.x - dy / length * inside)),
          y: Math.max(0, Math.min(height, point.y + dx / length * inside)),
        });
        const fade = !closed && (index === 0 || index === last) ? 0 : 0.5;
        // The same grid corner can be sampled on either side of the arc.
        const cx = Math.round(point.x), cy = Math.round(point.y);
        if (cx > 0 && cy > 0 && cx < width && cy < height) turns.add(cy * width + cx);
        positions.push(outer.x, outer.y, inner.x, inner.y);
        uvs.push(0, fade, 1, fade);
        if (index === 0) continue;
        const vertex = firstVertex + index * 2;
        indices.push(vertex - 2, vertex, vertex + 1, vertex - 2, vertex + 1, vertex - 1);
      }
    }
  }
  // Cover the angular tip left by exact-cell material fields. Only a 1:3
  // split between fairway and natural turf has a unique inside/outside arc.
  // All samples lie in those four cells. No patch can reach a third surface.
  for (const vertex of turns) {
    const cells = [vertex - width - 1, vertex - width, vertex - 1, vertex].map(cell => neighbors[cell]);
    if (cells.some(terrain => terrain !== "fairway" && terrain !== "rough")) continue;
    const count = cells.filter(terrain => terrain === "fairway").length;
    if (count !== 1 && count !== 3) continue;
    const quadrant = cells.indexOf(count === 1 ? "fairway" : "rough");
    const sx = quadrant % 2 ? 1 : -1, sy = quadrant >= 2 ? 1 : -1;
    const cx = vertex % width, cy = Math.floor(vertex / width);
    for (let row = -3; row <= 3; row++) for (let col = -3; col <= 3; col++) {
      const x = col * 0.25, y = row * 0.25;
      const point = project({ x: cx + x, y: cy + y });
      const distance = 1 - Math.hypot(1 - sx * x, 1 - sy * y);
      const cut = smoothstep(-0.13, 0.13, count === 1 ? distance : -distance);
      // Keep the patch over the wedge that actually changes material.
      // A radial fade alone stamps a dark spot onto the untouched meadow.
      const fade = Math.max(smoothstep(.26, .75, Math.hypot(x, y)),
        smoothstep(0, .24, Math.max(-sx * x, -sy * y)));
      const i = positions.length / 2;
      positions.push(point.x, point.y);
      uvs.push(cut, 0.6 + 0.4 * fade);
      if (row > -3 && col > -3) indices.push(i - 8, i - 7, i, i - 8, i, i - 1);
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
  // Reserve the lower part of this same texture for the rounded turn.
  // U describes rough-to-cut color and V feathers the local patch away.
  if (along > 0.55) {
    const alpha = Math.round((1 - smoothstep(0.6, 1, along)) * (standardColorVision ? 235 : 72));
    return standardColorVision
      ? [Math.round(54 + 41 * across), Math.round(117 + 39 * across), Math.round(56 + 19 * across), alpha]
      : [Math.round(94 + 48 * across), Math.round(94 + 48 * across), Math.round(94 + 48 * across), alpha];
  }
  // Blend across the actual tile seam with a midtone, then taper both
  // ways. A dark stroke here makes narrow holes look like parallel rails.
  const strength = smoothstep(0, 0.4, across) * (1 - smoothstep(0.64, 1, across));
  const ends = smoothstep(0, 0.4, Math.min(along, 1 - along));
  const alpha = Math.round(strength * ends * (standardColorVision ? 157 : 80));
  const cut = smoothstep(0.52, 0.84, across);
  return standardColorVision
    ? [Math.round(53 + 32 * cut), Math.round(110 + 30 * cut), Math.round(51 + 15 * cut), alpha]
    : [105, 105, 105, alpha];
}
