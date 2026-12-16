import type { Graphics } from "pixi.js";
import type { Course, Point, Terrain } from "../../../game/models/types";
import type { ContinuousPathPlan } from "../../../game/paths/continuousPathPlan";

interface Patch {
  root: Point;
  tip: Point;
  left: Point;
  right: Point;
  seed: number;
  mown: boolean;
}
type Ground = Pick<Course, "width" | "height" | "tiles">;
const turf = (t: Terrain) => t === "rough" || t === "deep_rough" || t === "fairway";

/** Place irregular patches beside the accepted route, in world space. The
 * opaque paving covers their inner ends, including at bends and junctions. */
export function visitPathVerge(course: Ground, plan: ContinuousPathPlan, visit: (patch: Patch) => void) {
  const ground = (p: Point) => {
    if (p.x < 0 || p.y < 0 || p.x >= course.width || p.y >= course.height) return;
    const cell = Math.floor(p.y) * course.width + Math.floor(p.x);
    const t = course.tiles[cell] === "path" ? plan.underlayTiles[cell] : course.tiles[cell];
    return turf(t) ? t : undefined;
  };
  for (const edge of plan.edges) {
    let next = .16;
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1], b = edge.points[i];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (!length) continue;
      const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length;
      for (; next < length; next += .28) for (const side of [-1, 1]) {
        const x = a.x + next * dx, y = a.y + next * dy;
        const key = Math.floor(x * 13) ^ Math.imul(Math.floor(y * 13), 31337) ^ (side * 0x9e3779b9);
        const seed = Math.imul(key ^ key >>> 13, 0x45d9f3b) >>> 0;
        const shift = ((seed >>> 17) & 255) / 1280 - .1;
        const point = (offset: number, across: number) => ({
          x: x + (offset + shift) * dx - across * dy * side, y: y + (offset + shift) * dy + across * dx * side,
        });
        const radius = edge.width * .5;
        const root = point(0, radius - .045), t = ground(root);
        if (!t) continue;
        const mown = t === "fairway";
        const wave = Math.sin(x * 1.8 + side * 3.7) + Math.sin(y * 2.3 - side);
        if ((seed >>> 24) < (mown ? 109 : 54) + 46 * wave) continue;
        const reach = (.11 + ((seed >> 8) & 15) * .014) * (mown ? .52 : 1);
        const left = point(-.26, radius - .035), right = point(.27, radius - .025);
        const tip = point(((seed >> 12) & 15) * .013 - .1, radius + reach);
        if (ground(left) && ground(right) && ground(tip)) visit({ root, left, right, tip, seed, mown });
      }
      next -= length;
    }
  }
}

/** One static batch below the path mesh. Broken soil at the edge gives way
 * to tufts in the rough and a much shorter fringe on maintained grass. */
export function drawPathVerge(g: Graphics, course: Ground, plan: ContinuousPathPlan, project: (p: Point) => Point) {
  visitPathVerge(course, plan, ({ root, left, right, tip, seed, mown }) => {
    const a = project(left), b = project(right), c = project(tip), p = project(root);
    const midX = (c.x + p.x) / 2, midY = (c.y + p.y) / 2;
    g.moveTo(a.x, a.y).lineTo(p.x, p.y).lineTo(b.x, b.y)
      .quadraticCurveTo(c.x, c.y, a.x, a.y).closePath()
      .fill({ color: seed & 64 ? 0x7b542d : 0xc7ae65, alpha: mown ? .31 : .44 });
    if ((seed & 24) === 8) {
      g.ellipse(midX, midY + .6, 1.5, .8).fill({ color: 0x443922, alpha: .52 });
      g.ellipse(midX, midY, 1.25, .7).fill({ color: 0xe7ce9c, alpha: .83 });
    }
    if (mown || (seed & 6) === 0) return;
    // Tufts vary in height and lean. Dropping the base into a dark patch
    // keeps the light tips attached to the same ground as the worn edge.
    const h = 1.9 + ((seed >> 16) & 7) * .46, lean = (seed & 3) - 1.5;
    const x = c.x, y = c.y;
    g.ellipse(x, y, h, h * .38).fill({ color: 0x2e4f20, alpha: .38 });
    g.poly([x - 2, y + .6, x - 4 + lean, y - h * .58, x - 1, y - .7,
      x - 1 + lean, y - h, x + .5, y - 1, x + 3 + lean, y - h * .7, x + 2, y + .6])
      .fill({ color: seed & 128 ? 0x506827 : 0x34572a, alpha: .92 });
    g.poly([x, y, x + lean, y - h, x + 1, y, x + 3 + lean, y - h * .55, x + 1.4, y])
      .fill({ color: seed & 32 ? 0xd8c675 : 0xb8ce61, alpha: .93 });
  });
}
