import type { Graphics } from "pixi.js";
import type { Point } from "../../../game/models/types";
import type { PropertyAsset } from "../../../game/property/types";
import type { RenderSnapshot } from "../RenderSnapshot";
import { face, groundPoint, line } from "./arrivalPaving";
import type { ParkingLayout } from "./parkingLayout";

/** Neighbouring pavers, cars and the road all use the same two openings.
 * Nothing is painted across the driveway or the pedestrian kerb cut. */
export function drawParkingGround(g: Graphics, snapshot: RenderSnapshot, lot: PropertyAsset, elevation: number, plan: ParkingLayout) {
  const { x, y, width, height } = lot;
  const at = (p: Point) => groundPoint(snapshot, p, elevation);
  const corners = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
  face(g, corners.map(at), 0x9d9079);
  if (snapshot.graphicsQuality !== "low") {
    const count = Math.min(1200, 35 * width * height);
    for (let shade = 0; shade < 2; shade++) {
      for (let i = shade; i < count; i += 2) {
        const h = Math.imul(i * i + 31 * i + 1, 0x45d9f3b) >>> 0;
        const p = at({ x: x + .05 + (width - .1) * (h & 1023) / 1023, y: y + .05 + (height - .1) * (h >>> 16) / 65535 });
        g.rect(p.x, p.y, .65 + i % 3 * .48, .82);
      }
      g.fill({ color: shade ? 0xe6d3ab : 0x544b3b, alpha: .3 });
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
    const edge = (t: number) => at({ x: a.x + dx * t, y: a.y + dy * t });
    const length = i % 2 ? height : width;
    const gaps = [];
    for (const opening of [plan.walk, plan.drive]) {
      if (!opening || opening.dx !== dy || opening.dy !== -dx) continue;
      const t = (opening.x - a.x) * dx + (opening.y - a.y) * dy;
      const r = opening === plan.drive ? .72 : .41;
      gaps.push([t - r, t + r]);
    }
    let start = 0;
    for (const [left, right] of gaps.sort((l, r) => l[0] - r[0]).concat([[length, length]])) {
      if (left > start) {
        const p = edge(start), q = edge(left);
        line(g, { ...p, y: p.y + 1.25 }, { ...q, y: q.y + 1.25 }, 2.25, 0x544d39);
        line(g, p, q, 2.1, 0xd0b48b);
      }
      start = Math.max(start, right);
    }
  }
  const spacing = (plan.depth - .32) / Math.floor(plan.depth);
  for (const { along, side } of plan.bays) {
    const row = (u: number, v: number) => at(plan.point(along + u, side * (plan.width / 2 - v)));
    for (const direction of [-1, 1]) {
      const edge = spacing / 2 * direction;
      line(g, row(edge, .25), row(edge, 1.64), 1.05, 0xffe5b9, .83);
    }
    line(g, row(-.26, .42), row(.26, .42), 3.4, 0x615841);
    line(g, row(-.26, .44), row(.26, .44), 1.9, 0xe2c99f);
  }
  if (plan.walk) {
    const { x: u, y: v, dx, dy } = plan.walk;
    const slab = (d: number, s: number) => at({ x: u - dx*d - dy*s, y: v - dy*d + dx*s });
    const depth = plan.footway ? Math.hypot(plan.footway.from.x-u, plan.footway.from.y-v) : .56;
    if (depth) face(g, [slab(0,-.39), slab(0,.39), slab(depth,.39), slab(depth,-.39)], 0xdbc2a2);
  }
  if (!plan.footway) return;
  const { from, to, normal } = plan.footway;
  const paver = (p: Point, offset: number) => at({ x: p.x + offset * normal.x, y: p.y + offset * normal.y });
  const count = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) * 3));
  let a = from;
  for (let i = 1; i <= count; i++) {
    const b = { x: from.x + (to.x - from.x) * i / count, y: from.y + (to.y - from.y) * i / count };
    face(g, [paver(a, -.39), paver(a, .39), paver(b, .39), paver(b, -.39)], i === count ? 0xca9364 : 0xdbc2a2);
    line(g, paver(b, -.39), paver(b, .39), .85, 0x816b4d);
    a = b;
  }
}
