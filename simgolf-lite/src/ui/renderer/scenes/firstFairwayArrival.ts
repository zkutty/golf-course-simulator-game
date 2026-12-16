import type { Graphics } from "pixi.js";
import type { Point } from "../../../game/models/types";
import type { PropertyAsset } from "../../../game/property/types";
import { clubCharacter } from "../../../game/presentation/clubCharacter";
import { worldToIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";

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
        for (const side of [-1,1]) {
          const u = entry + side * .65, v = depth + .6;
          const base = project(u, v);
          // Flank the free aisle with masonry caps. Raised pennants mark
          // the full-service drop-off without occluding a player's tee.
          box(u - .14, v - .14, .28, .28, 0, 0x584632);
          box(u - .12, v - .12, .24, .24, 3, 0xa48458);
          box(u - .145, v - .145, .29, .29, 6, 0xffe5aa);
          const top = base.y - (character === "club" ? 19 : 36);
          graphic.moveTo(base.x, base.y - 6);
          graphic.lineTo(base.x, top);
          graphic.stroke({ width: 2.5, color: 0x443627 });
          if (character === "club") {
            graphic.circle(base.x, top, 4.2);
            graphic.fill(0xffe8a7);
            graphic.stroke({ width: 1.4, color: 0x443627 });
          } else {
            graphic.poly([base.x, top, base.x + 11, top + 2, base.x + 12, top + 22,
              base.x + 6, top + 18, base.x, top + 21]);
            graphic.fill(0x226866);
            graphic.stroke({ width: 1, color: 0xffeab2 });
            graphic.poly([base.x + 2, top + 9, base.x + 5, top + 4, base.x + 9, top + 9, base.x + 5, top + 14]);
            graphic.fill(0xf8ce68);
          }
        }
      }
    }
    let parked = 0;
    for (const stall of [1, 13, 6, 8, 3, 15, 2, 11, 4, 9, 7, 10, 0, 12, 5, 14]) {
      if (parked >= Math.min(7, asset.tier + 2)) break;
      const u = 0.32 + step * (stall % 8 + 0.5);
      const v = stall < 8 ? 0.92 : height - 0.92;
      if ([walk, drive].some((p) => p && Math.hypot(x + u - p.x - 0.5, y + v - p.y - 0.5) < 1.04)) continue;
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
}
