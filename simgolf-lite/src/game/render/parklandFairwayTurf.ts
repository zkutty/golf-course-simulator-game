import type { Hole, Point, Terrain } from "../models/types";
import { buildLandscapeBoundaryRuns } from "./landscapeEdges";
import { ringSignedArea, type LandscapeComponent } from "./landscapeGeometry";

const MOWING_PERIOD_TILES = 2.25;
const COLLAR_WIDTH_TILES = 0.36;
const COLLAR_FALLOFF_OUTSIDE_TILES = 0.13;
const COLLAR_SAMPLE_SPACING = 0.25;
const NATURAL_EDGES: readonly Terrain[] = ["rough", "deep_rough", "waste_area"];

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
  for (const component of components) {
    // Internal islands and maintained/hazard neighbors already have their
    // own fringe. The mowing turn is one band with a soft exterior edge.
    const exteriors = component.rings.filter((ring) => ringSignedArea(ring) > 0);
    const runs = buildLandscapeBoundaryRuns(exteriors, "fairway", tiles, width, height);
    for (const run of runs) {
      if (run.outsideTerrain === null || !NATURAL_EDGES.includes(run.outsideTerrain)) continue;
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
        // Sampling the shared grade every quarter tile keeps the collar on
        // the rolled surface, including long edges that cross height steps.
        const outer = project({
          x: Math.max(0, Math.min(width, point.x + dy / length * COLLAR_FALLOFF_OUTSIDE_TILES)),
          y: Math.max(0, Math.min(height, point.y - dx / length * COLLAR_FALLOFF_OUTSIDE_TILES)),
        });
        const inner = project({
          x: Math.max(0, Math.min(width, point.x - dy / length * COLLAR_WIDTH_TILES)),
          y: Math.max(0, Math.min(height, point.y + dx / length * COLLAR_WIDTH_TILES)),
        });
        const fade = !closed && index === 0 ? 0 : !closed && index === last ? 1 : 0.5;
        positions.push(outer.x, outer.y, inner.x, inner.y);
        uvs.push(0, fade, 1, fade);
        if (index === 0) continue;
        const vertex = firstVertex + index * 2;
        indices.push(vertex - 2, vertex, vertex + 1, vertex - 2, vertex + 1, vertex - 1);
      }
    }
  }
  return { positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint32Array(indices) };
}

function smoothstep(lo: number, hi: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

export function parklandMowingBandsPixel(phase: number, standardColorVision: boolean): [number, number, number, number] {
  const light = standardColorVision ? [170, 188, 106] : [245, 245, 245];
  const dark = standardColorVision ? [49, 111, 58] : [46, 46, 46];
  const mix = smoothstep(-0.19, 0.19, Math.cos(phase * Math.PI * 2));
  return [
    Math.round(dark[0] + (light[0] - dark[0]) * mix),
    Math.round(dark[1] + (light[1] - dark[1]) * mix),
    Math.round(dark[2] + (light[2] - dark[2]) * mix),
    standardColorVision ? 80 : 66,
  ];
}

export function parklandCollarPixel(across: number, along: number, standardColorVision: boolean): [number, number, number, number] {
  const strength = smoothstep(0, 0.25, across) * (1 - smoothstep(0.34, 1, across));
  const ends = smoothstep(0, 0.4, Math.min(along, 1 - along));
  const alpha = Math.round(strength * ends * (standardColorVision ? 128 : 108));
  return standardColorVision ? [40, 91, 48, alpha] : [34, 34, 34, alpha];
}
