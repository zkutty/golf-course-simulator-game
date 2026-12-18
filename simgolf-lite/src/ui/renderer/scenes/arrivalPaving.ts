import type { Graphics } from "pixi.js";
import type { Point } from "../../../game/models/types";
import { worldToIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";

export type Section = Point & { dx: number; dy: number; distance: number; radius?: number };
export const center = ({ x, y }: Point) => ({ x: x + .5, y: y + .5 });
export const between = (a: Point, b: Point, t: number) => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
export const shift = (p: Section, forward: number, side: number) => ({
  x: p.x + p.dx * forward - p.dy * side,
  y: p.y + p.dy * forward + p.dx * side,
});

/** Follow the saved tile centres. Round only the inside of cardinal bends,
 * keeping the mouth and the kerb exactly perpendicular to the saved route. */
export function arrivalSections(path: readonly Point[]): Section[] {
  const points: Section[] = [];
  function add(p: Point, dx: number, dy: number, radius?: number) {
    const last = points.at(-1);
    const length = last ? Math.hypot(p.x - last.x, p.y - last.y) : 0;
    if (last && length < 1e-6) return;
    points.push({ x: p.x, y: p.y, dx, dy, radius, distance: (last?.distance ?? 0) + length });
  }
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], c = path[i + 1];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length;
    if (!points.length) add(a, dx, dy);
    if (!c || Math.abs((c.x - b.x) * dy - (c.y - b.y) * dx) < 1e-6) {
      add(b, dx, dy);
      continue;
    }
    const next = Math.hypot(c.x - b.x, c.y - b.y);
    const nx = (c.x - b.x) / next, ny = (c.y - b.y) / next;
    const r = Math.min(.49, length * (i === 1 ? 1 : .5), next * (i === path.length - 2 ? 1 : .5));
    for (let j = 0; j <= 4; j++) {
      const s = Math.sin(j * Math.PI / 8), k = Math.cos(j * Math.PI / 8);
      add({
        x: b.x + r * ((s - 1) * dx + (1 - k) * nx),
        y: b.y + r * ((s - 1) * dy + (1 - k) * ny),
      }, k * dx + s * nx, k * dy + s * ny, r);
    }
  }
  return points;
}

export function groundPoint(snapshot: RenderSnapshot, point: Point, height?: number) {
  const { x, y } = point;
  return worldToIso(x, y, height ?? snapshot.surfaceHeightAt(x, y), snapshot.rotation);
}

export function face(g: Graphics, points: Point[], color: number, alpha = 1) {
  g.poly(points.flatMap(p => [p.x, p.y]));
  g.fill({ color, alpha });
}

export function line(g: Graphics, a: Point, b: Point, width: number, color: number, alpha = 1) {
  g.moveTo(a.x, a.y);
  g.lineTo(b.x, b.y);
  g.stroke({ width, color, alpha, cap: "butt" });
}

/** Both edges use the lot's elevation at the joint, then return to the
 * sampled terrain. Subdivide the slabs in world space, before projection. */
export function drawArrivalPaving(
  g: Graphics,
  snapshot: RenderSnapshot,
  sections: Section[],
  kind: "gravel" | "walk",
  finish: number,
  lotHeight?: number,
) {
  const last = sections.at(-1);
  if (!last) return;
  const gravel = kind === "gravel";
  const low = snapshot.graphicsQuality === "low";
  const edge = (p: Section, d: number) => {
    const height = lotHeight !== undefined && (gravel ? p === last : p.distance === 0) ? lotHeight : undefined;
    return groundPoint(snapshot, shift(p, 0, d), height);
  };
  function section(p: Section) {
    const mouth = Math.max(0, 1 - p.distance / 1.35);
    const width = gravel ? Math.min(.54 + mouth * mouth * .52, (p.radius ?? 2) * .93) : .39;
    const border = gravel ? .075 : .054;
    return { left: edge(p, -width), right: edge(p, width), a: edge(p, -width + border), b: edge(p, width - border) };
  }
  let prior = section(sections[0]);
  for (let i = 1; i < sections.length; i++) {
    const p = sections[i], next = section(p);
    const length = p.distance - sections[i - 1].distance;
    const mix = (t: number, u: number) => between(between(prior.a, next.a, t), between(prior.b, next.b, t), u);
    face(g, [prior.left, next.left, next.right, prior.right], gravel ? 0x867954 : 0x91785b);
    face(g, [prior.a, next.a, next.b, prior.b], finish);
    if (gravel) {
      for (const u of [.21, .79]) line(g, mix(0,u), mix(1,u), 3.1, 0xffe4b6, .34);
      if (!low) {
        // Stable flecks with one batched fill per segment.
        for (let j = 0; j < Math.ceil(length * 10); j++) {
          const hash = Math.imul(i * 71 + j, 0x45d9f3b) >>> 0;
          const dot = mix((hash & 255) / 255, ((hash >>> 16) & 255) / 255);
          g.rect(dot.x, dot.y, 1 + hash % 2, .86);
        }
        g.fill({ color: 0x645338, alpha: .36 });
      }
    } else {
      const count = Math.max(1, Math.round(length * 2.6));
      for (let j = 1; j <= count; j++) line(g, mix(j/count, 0), mix(j/count, 1), .9, 0x806749, .65);
      line(g, prior.a, next.a, .82, 0xffe9bf, .74);
    }
    prior = next;
  }
}
