import type { Point, Terrain } from "../models/types";
import { buildLandscapeBoundaryRuns } from "./landscapeEdges";
import { ringSignedArea, type LandscapeComponent } from "./landscapeGeometry";

const RESOLUTION = 4; // High's grid also contains every Medium and Low vertex.
const MAX_SHIFT = 0.37;
// Retain a small fraction of the original edge to keep the coarse triangles
// on either side of a diagonal from becoming collinear.
const SMOOTHING = 0.85;
const clampShift = (d: number) => Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, d));
const natural = (terrain: Terrain) => terrain === "rough" || terrain === "deep_rough";

// Shared rings retain a sample in every grid corner's half-cell envelope.
// Recover the ordered grid knots so the result is independent of detail tier.
function gridRing(ring: readonly Point[]) {
  const knots: Point[] = [];
  for (const point of ring) {
    const x = Math.round(point.x), y = Math.round(point.y);
    if (knots.at(-1)?.x !== x || knots.at(-1)?.y !== y) knots.push({ x, y });
  }
  if (knots[0].x === knots.at(-1)?.x && knots[0].y === knots.at(-1)?.y) knots.pop();
  return knots;
}

export interface FairwaySurface {
  (x: number, y: number): Point | undefined;
  cells: Uint8Array;
}

export function buildFairwayCurve(
  components: readonly Pick<LandscapeComponent, "terrain" | "bounds" | "rings">[], tiles: readonly Terrain[], width: number, height: number,
) {
  const stride = width * RESOLUTION + 1;
  const key = (x: number, y: number) => RESOLUTION * (y * stride + x);
  const vertices = new Map<number, Point>();
  let left = width, right = 0, top = height, bottom = 0;
  const surface = (x: number, y: number) => x < left || x > right || y < top || y > bottom
    ? undefined : vertices.get(key(x, y));
  const runs: Point[][] = [];
  const turf = tiles.includes("deep_rough") ? tiles.map(t => natural(t) ? "rough" : t) : tiles;
  const affected = new Set<number>();
  for (const component of components) {
    if (component.terrain !== "fairway") continue;
    left = Math.min(left, component.bounds.minX - 1);
    top = Math.min(top, component.bounds.minY - 1);
    right = Math.max(right, component.bounds.maxX + 2);
    bottom = Math.max(bottom, component.bounds.maxY + 2);
    const rings = component.rings.filter(ring => ringSignedArea(ring) > 0).map(gridRing);
    for (const run of buildLandscapeBoundaryRuns(rings, "fairway", turf, width, height)) {
      if (run.outsideTerrain !== "rough") continue;
      const raw = run.points;
      const last = raw.length - 1;
      const closed = raw[0].x === raw[last].x && raw[0].y === raw[last].y;
      const at = (i: number) => closed ? ((i % last) + last) % last : Math.min(last, Math.max(0, i));
      const isStripEnd = (i: number) => {
        const a = raw[at(i - 2)], b = raw[at(i - 1)], c = raw[at(i)];
        const d = raw[at(i + 1)], e = raw[at(i + 2)], f = raw[at(i + 3)];
        const dx = c.x - b.x, dy = c.y - b.y;
        return (dx !== 0 || dy !== 0) && b.x - a.x === dx && b.y - a.y === dy
          && d.x - e.x === dx && d.y - e.y === dy && e.x - f.x === dx && e.y - f.y === dy;
      };
      // One symmetric binomial pass spans six edges. Opposing turns cancel
      // on a staircase. Never pull a shared junction or a diagonal contact.
      const knots = raw.map(({ x, y }, i) => {
        const cell = y * width + x;
        if (!x || !y || x === width || y === height || (!closed && (!i || i === last))) return { x, y };
        const around = [cell - width - 1, cell - width, cell - 1, cell];
        const [a, b, c, d] = around.map(index => turf[index]);
        if (around.some(index => turf[index] !== "fairway" && turf[index] !== "rough")
          || (a === d && b === c)) return { x, y };
        let dx = 0, dy = 0;
        for (const [j, weight] of [1, 6, 15, 20, 15, 6, 1].entries()) {
          const q = raw[at(i + j - 3)];
          dx += (q.x - x) * weight / 64;
          dy += (q.y - y) * weight / 64;
        }
        for (const index of around) affected.add(index);
        // Preserve width at the round ends of one-cell strips. A lone
        // brush tooth has no straight approach and keeps the full smoothing.
        const amount = isStripEnd(i) || isStripEnd(i - 1) ? 0.58 : SMOOTHING;
        return { x: x + amount * clampShift(dx), y: y + amount * clampShift(dy) };
      });
      const curve: Point[] = [];
      for (let i = 0; i < last; i++) {
        const a = raw[i], b = raw[i + 1];
        const p = knots[at(i - 1)], q = knots[i], r = knots[i + 1], s = knots[at(i + 2)];
        for (let j = 0; j < RESOLUTION; j++) {
          const t = j / RESOLUTION;
          const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
          // Cubic Hermite interpolation with a common tangent through each knot.
          const sample = (axis: "x" | "y") => q[axis] + (r[axis] - q[axis]) * t * t * (3 - 2 * t)
            + 0.5 * t * (1 - t) * ((1 - t) * (r[axis] - p[axis]) - t * (s[axis] - q[axis]));
          const point = { x: x + clampShift(sample("x") - x), y: y + clampShift(sample("y") - y) };
          vertices.set(key(x, y), point);
          curve.push(point);
        }
      }
      curve.push(knots[last]);
      runs.push(curve);
    }
  }

  // Interpolate the interior of adjacent quads, sharing *one* displaced
  // vertex across both materials, their motifs, and the mowing overlay.
  // Protected cells have fixed corners and never enter this pass.
  for (const cell of affected) {
    const x = cell % width, y = Math.floor(cell / width);
    for (const step of [0.5, 0.25]) {
      for (let v = 0; v <= 1; v += step) for (let u = 0; u <= 1; u += step) {
        const px = x + u, py = y + v;
        if (surface(px, py)) continue;
        const dx = (u / step) % 2 ? step : 0, dy = (v / step) % 2 ? step : 0;
        if (!dx && !dy) continue;
        const a = surface(px - dx, py - dy), b = surface(px + dx, py + dy);
        const c = surface(px - dx, py + dy), d = surface(px + dx, py - dy);
        if (!a && !b && !c && !d) continue;
        vertices.set(key(px, py), {
          x: ((a?.x ?? px - dx) + (b?.x ?? px + dx) + (c?.x ?? px - dx) + (d?.x ?? px + dx)) / 4,
          y: ((a?.y ?? py - dy) + (b?.y ?? py + dy) + (c?.y ?? py + dy) + (d?.y ?? py - dy)) / 4,
        });
      }
    }
  }
  // Mark both owners of every shared edge. Most of a parcel has no
  // fairway, so the mesh can skip displaced-vertex lookups there.
  const cells = new Uint8Array(width * height);
  for (const id of vertices.keys()) {
    const x = (id % stride) / RESOLUTION, y = Math.floor(id / stride) / RESOLUTION;
    for (let j = Math.max(0, Math.ceil(y) - 1); j <= Math.min(y, height - 1); j++) {
      for (let i = Math.max(0, Math.ceil(x) - 1); i <= Math.min(x, width - 1); i++) cells[j * width + i] = 1;
    }
  }
  return { surface: Object.assign(surface, { cells }), runs };
}
