import type { Point } from "../models/types";
import { legalSegmentIntervals, resamplePath, type PathChain } from "./continuousPathTopology";

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Remove repeated grid stair wiggles only when the replacement stays inside
 * the same cardinally connected paid cells. Authored curves and corners stay
 * with their existing owners; neither terrain nor routing is changed here. */
export function smoothPathStaircases(chains: readonly PathChain[], width: number, height: number): readonly PathChain[] {
  return chains.map(chain => {
    if (chain.source !== "tiles" || chain.closed || chain.points.length < 8) return chain;
    let previous = 0, switches = 0;
    for (let i = 1; i < chain.points.length; i++) {
      const a = chain.points[i - 1], b = chain.points[i], d = Math.abs(b.x - a.x) - Math.abs(b.y - a.y);
      if (Math.abs(d) < 1e-7) continue;
      const axis = d > 0 ? 1 : -1;
      if (previous && previous !== axis) switches++;
      previous = axis;
    }
    if (switches < 4) return chain;
    const allowed = new Set(chain.coverage);
    const simplify = (first: number, last: number): Point[] => {
      const a = chain.points[first], b = chain.points[last], length = distance(a, b);
      if (last <= first + 1 || length < 1e-7) return chain.points.slice(first, last + 1);
      let farthest = first, error = 0;
      for (let i = first + 1; i < last; i++) {
        const p = chain.points[i];
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (length * length)));
        const d = distance(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        if (d > error) { error = d; farthest = i; }
      }
      if (error <= .38 && Math.min(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) >= 1.5) {
        const intervals = legalSegmentIntervals(a, b, allowed, width, height);
        if (intervals.length === 1 && intervals[0][0] <= 1e-7 && intervals[0][1] >= 1 - 1e-7) return [a, b];
      }
      if (farthest === first) return chain.points.slice(first, last + 1);
      return [...simplify(first, farthest).slice(0, -1), ...simplify(farthest, last)];
    };
    const simplified = simplify(0, chain.points.length - 1);
    if (simplified.length >= chain.points.length) return chain;
    // Remove collinear tessellation before rounding the two new joins. Keep
    // existing small bends: they already belong to the original smooth route.
    const corners: Point[] = [];
    for (const p of simplified) {
      while (corners.length > 1) {
        const a = corners.at(-2)!, b = corners.at(-1)!;
        const ax = b.x - a.x, ay = b.y - a.y, bx = p.x - b.x, by = p.y - b.y;
        if (Math.abs(ax * by - ay * bx) > 1e-8 || ax * bx + ay * by <= 0) break;
        corners.pop();
      }
      corners.push(p);
    }
    const legal = (points: readonly Point[]) => points.every((p, i) => {
      if (!i) return true;
      const intervals = legalSegmentIntervals(points[i - 1], p, allowed, width, height);
      return intervals.length === 1 && intervals[0][0] <= 1e-7 && intervals[0][1] >= 1 - 1e-7;
    });
    const rounded: Point[] = [corners[0]];
    for (let i = 1; i < corners.length - 1; i++) {
      const a = corners[i - 1], b = corners[i], c = corners[i + 1];
      const before = distance(a, b), after = distance(b, c);
      const ux = (b.x - a.x) / before, uy = (b.y - a.y) / before;
      const vx = (c.x - b.x) / after, vy = (c.y - b.y) / after;
      let curve: Point[] | undefined;
      if (Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy))) > .3) {
        for (const scale of [1, .6, .3]) {
          const radius = Math.min(.45, before * .4, after * .4) * scale;
          if (radius < .04) break;
          const start = { x: b.x - ux * radius, y: b.y - uy * radius };
          const end = { x: b.x + vx * radius, y: b.y + vy * radius };
          const candidate = Array.from({ length: 5 }, (_, j) => {
            const t = j / 4, s = 1 - t;
            return { x: s * s * start.x + 2 * s * t * b.x + t * t * end.x,
              y: s * s * start.y + 2 * s * t * b.y + t * t * end.y };
          });
          if (legal(candidate)) { curve = candidate; break; }
        }
      }
      rounded.push(...(curve ?? [b]));
    }
    rounded.push(corners.at(-1)!);
    return { ...chain, points: resamplePath(rounded) };
  });
}
