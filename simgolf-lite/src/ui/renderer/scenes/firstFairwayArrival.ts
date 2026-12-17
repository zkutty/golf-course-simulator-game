import type { Graphics } from "pixi.js";
import type { Point } from "../../../game/models/types";
import type { PropertyAsset } from "../../../game/property/types";
import { clubCharacter } from "../../../game/presentation/clubCharacter";
import { worldToIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";

/** Draw the vertical trim last so the walk never cuts the supports in half.
 * All geometry sits on the two sides of the real threshold, within the lot. */
function drawEntrance(
  graphic: Graphics,
  project: (u: number, v: number, rise?: number) => Point,
  center: number,
  depth: number,
  covered: boolean,
): void {
  const at = (x: number, y: number, z = 0) => project(center + x, depth + y, z);
  const face = (vertices: Point[], color: number, edge?: number) => {
    graphic.poly(vertices.flatMap(p => [p.x, p.y]));
    graphic.fill(color);
    if (edge !== undefined) graphic.stroke({ width: 1.2, color: edge, join: "round" });
  };
  const corners = (x: number, y: number, w: number, d: number, h: number) =>
    [at(x - w, y - d, h), at(x + w, y - d, h), at(x + w, y + d, h), at(x - w, y + d, h)];
  const stone = (x: number, y: number, r: number, base: number, height: number, light: number, shade: number) => {
    const top = corners(x, y, r, r, height);
    const bottom = corners(x, y, r, r, base);
    const left = top.reduce((best, p, i) => p.x < top[best].x ? i : best, 0);
    const front = (left + 3) % 4;
    const right = (left + 2) % 4;
    face([bottom[left], bottom[front], top[front], top[left]], light);
    face([bottom[front], bottom[right], top[right], top[front]], shade);
    face(top, 0xffe5ac, 0x65482d);
  };

  // The club gets a pair of brick lamp piers. The full-service arrival
  // instead frames its open walk with a high, striped canvas awning.
  const columns = [-1, 1].flatMap(side => (covered ? [-.48, .48] : [0]).map(y => ({ x: side * .65, y })));
  columns.sort((a, b) => at(a.x, a.y).y - at(b.x, b.y).y);
  const shadow = (points: Point[]) => {
    graphic.poly(points.flatMap(p => [p.x + 5, p.y + 3]));
    graphic.fill({ color: 0x332c24, alpha: 0.33 });
  };
  if (covered) shadow(corners(0, 0, .84, .69, 0));
  for (const { x, y } of columns) {
    if (!covered) shadow(corners(x, y, .19, .19, 0));
    stone(x, y, .17, 0, 4, 0x906e4b, 0x56442f);
    stone(x, y, .135, 4, covered ? 10 : 21, covered ? 0xd9ac66 : 0xb66545, covered ? 0x936238 : 0x723c30);
    stone(x, y, .17, covered ? 10 : 21, covered ? 13 : 24, 0xeac592, 0x976b46);
    const p = at(x, y);
    if (covered) {
      graphic.rect(p.x - 2.5, p.y - 35, 5, 22);
      graphic.fill(0x59402a);
      graphic.rect(p.x - 1.5, p.y - 35, 2, 22);
      graphic.fill(0xffdda0);
    } else {
      graphic.rect(p.x - 2, p.y - 32, 4, 8);
      graphic.fill(0x34382c);
      graphic.circle(p.x, p.y - 35, 6);
      graphic.fill(0xffe6a1);
      graphic.stroke({ width: 2, color: 0x3a392b });
      graphic.circle(p.x - 1.5, p.y - 37, 2.5);
      graphic.fill(0xffffd9);
      graphic.poly([p.x - 7, p.y - 39, p.x, p.y - 45, p.x + 7, p.y - 39]);
      graphic.fill(0x2d4037);
    }
  }
  if (!covered) return;
  const eaves = corners(0, 0, .84, .69, 36);
  const apex = at(0, 0, 59);
  // Paint the far slopes first. Identical silhouettes at all quality
  // levels let the awning read from the tee even without texture atlases.
  const edges = eaves.map((a, i) => ({ a, b: eaves[(i + 1) % 4] }));
  edges.sort((l, r) => l.a.y + l.b.y - r.a.y - r.b.y);
  for (const { a, b } of edges) {
    const lit = a.y > b.y;
    const hem = (t: number, drop = 0) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t + drop });
    face([a, b, hem(1, 5), hem(0, 5)], 0x164748, 0x392f23);
    face([a, b, apex], lit ? 0x32958a : 0x226866, 0x132e2a);
    for (const i of [1, 3, 5]) {
      const l = i / 7, r = (i + 1) / 7;
      face([hem(l), hem(r), apex], lit ? 0xffe7ab : 0xd0ae79);
      face([hem(l), hem(r), hem(r, 4), hem((l + r) / 2, 6), hem(l, 4)], 0xe5bc77);
    }
  }
  graphic.circle(apex.x, apex.y - 2, 3.4);
  graphic.fill(0xffcd5f);
  graphic.stroke({ width: 1.3, color: 0x624021 });
}

/** Refinish the two starter access assets on their existing ground plane. */
export function drawFirstFairwayArrival(
  graphic: Graphics,
  snapshot: RenderSnapshot,
  asset: PropertyAsset,
  elevation: number,
): void {
  const { x, y, width, height } = asset;
  const project = (u: number, v: number, rise = 0) => {
    const p = worldToIso(x + u, y + v, elevation, snapshot.rotation);
    return { x: p.x, y: p.y - rise };
  };
  const box = (u: number, v: number, w: number, h: number, rise: number, color: number, alpha = 1) => {
    const points = [project(u, v, rise), project(u + w, v, rise),
      project(u + w, v + h, rise), project(u, v + h, rise)];
    graphic.poly(points.flatMap((p) => [p.x, p.y]));
    graphic.fill({ color, alpha });
  };

  const character = asset.kind === "parking" ? clubCharacter(snapshot.course) : "walkup";
  const court = character === "resort" ? 0xc4ab83 : character === "club" ? 0x998e7e : 0xaa9a7e;
  // A stone kerb catches the light above a thin, darker exposed foundation.
  box(0, 0, width, height, -3, 0x494a39);
  box(0, 0, width, height, 0, 0xd5bf93);
  box(0.08, 0.08, width - 0.16, height - 0.16, 0, 0x776c58);
  box(0.13, 0.13, width - 0.26, height - 0.26, 0, court);

  // Small groups of loose aggregate. Stable across camera rotation and edits.
  for (let i = 0; i < 72; i++) {
    const grain = Math.imul(i * i + 31 * i + 1, 0x45d9f3b) >>> 0;
    const p = project(0.2 + (width - 0.4) * (grain & 255) / 255, 0.2 + (height - 0.4) * ((grain >>> 16) & 255) / 255);
    graphic.rect(p.x, p.y, 1 + i % 3, 1);
  }
  graphic.fill({ color: 0x675337, alpha: 0.36 });

  let entrance: { center: number; depth: number } | undefined;
  if (asset.kind === "parking") {
    // Leave the drive aisle clear. Keep the existing tier's car count, with
    // a dark sill, painted body, glass and a smaller roof in the same plane.
    const step = (width - 0.64) / 8;
    for (const row of [0.34, height - 1.46]) {
      for (let i = 0; i <= 8; i++) {
        const a = project(0.32 + step * i, row);
        const b = project(0.32 + step * i, row + 1.12);
        graphic.moveTo(a.x, a.y);
        graphic.lineTo(b.x, b.y);
      }
    }
    graphic.stroke({ width: 1.5, color: 0xffe8b6, alpha: 0.76 });
    const colors = [0xe1ce99, 0x7a9aa3, 0xa74b3a, 0x416554, 0xc3984c];
    const walk = asset.pedestrianRoute?.points[0];
    const drive = snapshot.course.property?.assets.find((item) => item.id === "property-road-starter")?.route?.points.at(-1);
    // Align the forecourt with the real pedestrian entrance. The block
    // paving and thresholds are flat so no new barriers cross the drive.
    if (walk && character !== "walkup") {
      const entry = walk.x - x + .5;
      const near = walk.y - y < height / 2;
      const depth = near ? .16 : height - 1.45;
      if (entry > .88 && entry < width - .88 && height >= 3) {
        box(entry - .82, depth, 1.64, 1.29, 0, 0x67583f);
        box(entry - .77, depth + .04, 1.54, 1.21, 0, character === "club" ? 0xb57358 : 0xf6dca4);
        for (let i = 0; i < 4; i++) {
          box(entry - .71, depth + .08 + i * .29, 1.42, .23, 0, character === "club" ? 0xd78e67 : 0xe2bd88);
        }
        // Only span an actual straight exit. A redirected path may turn
        // through a support, or start in the drive aisle instead.
        const next = asset.pedestrianRoute?.points[1];
        if (walk.y === (near ? y : y + height - 1) && next?.x === walk.x
          && next.y === walk.y + (near ? -1 : 1)) {
          entrance = { center: entry, depth: depth + .645 };
        }
      }
    }
    let parked = 0;
    for (const stall of [1, 13, 6, 8, 3, 15, 2, 11, 4, 9, 7, 10, 0, 12, 5, 14]) {
      if (parked >= Math.min(7, asset.tier + 2)) break;
      const u = 0.32 + step * (stall % 8 + 0.5);
      const v = stall < 8 ? 0.92 : height - 0.92;
      if ([walk, drive].some((p) => p && Math.hypot(x + u - p.x - 0.5, y + v - p.y - 0.5) < 1.04)) continue;
      if (entrance && Math.abs(u - entrance.center) < 1.04 && Math.abs(v - entrance.depth) < 1.12) continue;
      const color = colors[parked++ % colors.length];
      box(u - 0.2, v - 0.4, 0.4, 0.8, -2, 0x473d30, 0.55);
      box(u - 0.17, v - 0.38, 0.34, 0.76, 0, 0x393b37);
      box(u - 0.17, v - 0.38, 0.34, 0.76, 3, color);
      box(u - 0.15, v - 0.24, 0.3, 0.48, 5, 0x354d51);
      box(u - 0.14, v - 0.14, 0.28, 0.28, 7, color);
    }
  }

  const walk = asset.kind === "parking";
  const route = walk ? asset.pedestrianRoute : asset.route;
  const points = route?.points.map(({ x, y }) => worldToIso(x + 0.5, y + 0.5,
    snapshot.surfaceHeightAt(x + 0.5, y + 0.5), snapshot.rotation)) ?? [];
  if (points.length < 2) return;
  const line = (width: number, color: number, drop = 0) => {
    points.forEach((p, index) => index === 0 ? graphic.moveTo(p.x, p.y + drop) : graphic.lineTo(p.x, p.y + drop));
    graphic.stroke({ width, color, cap: "round", join: "round" });
  };
  line(walk ? 19 : 25, 0x52523b, 2);
  line(walk ? 18 : 24, 0x867352);
  const finish = character === "club" ? 0xc98865 : character === "resort" ? 0xffe2a6 : 0xe0c595;
  line(walk ? 14 : 20, walk ? finish : 0xb2a283);
  if (!walk) return;

  // Paver joints stay perpendicular to each segment of the real walk.
  const joint = (a: Point, b: Point, t: number) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const r = 7 / Math.max(1, Math.hypot(dx, dy));
    graphic.moveTo(a.x + dx * t - dy * r, a.y + dy * t + dx * r);
    graphic.lineTo(a.x + dx * t + dy * r, a.y + dy * t - dx * r);
  };
  for (let i = 1; i < points.length; i++) {
    for (const t of [0.125, 0.375, 0.625, 0.875]) joint(points[i - 1], points[i], t);
  }
  graphic.stroke({ width: 1.3, color: 0x806749, alpha: 0.6 });
  if (entrance) drawEntrance(graphic, project, entrance.center, entrance.depth, character === "resort");
}
