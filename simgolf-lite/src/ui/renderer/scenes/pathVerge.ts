import type { Graphics } from "pixi.js";
import { buildingFootprintSet } from "../../../game/models/buildings";
import { isOwnedTile } from "../../../game/estate/estate";
import type { SeasonName } from "../../../game/seasons/types";
import type { Course, Point, Terrain } from "../../../game/models/types";
import type { ContinuousPathPlan } from "../../../game/paths/continuousPathPlan";

interface Patch {
  root: Point;
  tip: Point;
  left: Point;
  right: Point;
  seed: number;
  mown: boolean;
  outward: Point;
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
        if (ground(left) && ground(right) && ground(tip)) visit({ root, left, right, tip, seed, mown, outward: { x: -dy * side, y: dx * side } });
      }
      next -= length;
    }
  }
}

export interface VergePlant extends Point {
  kind: "short_grass" | "tall_grass" | "flowers" | "leaf_litter" | "shore_stones";
  seed: number;
  scale: number;
}

/** A few related plants share a patch of rough. World positions and spacing
 * stay fixed when the camera turns or a seasonal texture is swapped in. */
export function pathPlanting(course: Course, plan: ContinuousPathPlan, worldSeed: number, season: SeasonName = "summer") {
  const plants: VergePlant[] = [];
  if (!plan.edges.length) return plants;
  const occupied = buildingFootprintSet(course);
  for (const items of [course.obstacles, course.decorations ?? []]) {
    for (const p of items) occupied.add(Math.round(p.y) * course.width + Math.round(p.x));
  }
  const used = new Set<number>();
  const { width, height } = course;
  visitPathVerge(course, plan, ({ tip, outward, seed, mown }) => {
    if (mown) return;
    const hash = Math.imul(seed ^ worldSeed, 0x27d4eb2d) >>> 0;
    // Rest the eye between drifts, without outlining the entire path.
    const drift = Math.sin(tip.x * 1.16 + worldSeed) + Math.sin(tip.y * 1.41 + outward.x * 3);
    if ((hash >>> 24) < 180 + 54 * drift) return;
    const flower = ((hash >>> 13) & 7) < 4;
    for (let i = 0; i < 2 + ((hash >> 5) & 1); i++) {
      const roll = Math.imul(hash ^ (i * 17137), 0x45d9f3b) >>> 0;
      const reach = .17 + (roll >>> 24) * .0024;
      const side = i === 0 ? 0 : (i === 1 ? -1 : 1) * (.32 + ((roll >> 12) & 15) * .025);
      const x = tip.x + outward.x * reach - outward.y * side;
      const y = tip.y + outward.y * reach + outward.x * side;
      const col = Math.floor(x), row = Math.floor(y), cell = row * width + col;
      if (col < 0 || row < 0 || col >= width || row >= height || occupied.has(cell)) continue;
      const t = course.tiles[cell];
      if ((t !== "rough" && t !== "deep_rough") || !isOwnedTile(course, col, row)) continue;
      const key = Math.floor(y * 2) * width * 2 + Math.floor(x * 2);
      if (used.has(key)) continue;
      const shore = [cell - width, cell + width, col ? cell - 1 : cell, col + 1 < width ? cell + 1 : cell]
        .some(n => course.tiles[n] === "water" || course.tiles[n] === "wetland");
      const kind = shore && i === 0 ? "shore_stones"
        : t === "deep_rough" ? "tall_grass"
        : flower && i !== 1 && season !== "winter" ? season === "autumn" ? "leaf_litter" : "flowers"
        : "short_grass";
      used.add(key);
      plants.push({ x, y, kind, seed: roll, scale: (.53 + ((roll >> 4) & 15) * .022) * (i ? .82 : 1) });
    }
  });
  return plants;
}

/** Grouped leaves and seed heads share a contact shadow. Use the existing
 * seasonal atlas for the bank stones and fallen leaves. */
export function drawVergeClump(g: Graphics, plant: VergePlant, p: Point) {
  const { seed, kind, scale } = plant;
  const h = scale * (kind === "tall_grass" ? 14 : 10), x = p.x, y = p.y;
  const lean = ((seed >>> 16) & 15) / 6 - 1.2;
  g.ellipse(x + lean, y, h * 1.54, h * .54).fill({ color: 0x718535, alpha: .16 });
  g.ellipse(x - .5, y - .3, h * .81, h * .26).fill({ color: 0x213f1b, alpha: .38 });
  const blades = (size: number, color: number, bias: number) => {
    const points: number[] = [x - size * .53, y];
    for (let i = -2; i <= 2; i++) {
      const reach = .68 + ((seed >>> (4 * (i + 2))) & 7) / 14 - Math.abs(i) * .15;
      points.push(x + size * (i * .45 + bias) + lean, y - size * reach,
        x + size * (i * .21 + .1), y - size * (i === 2 ? 0 : .17));
    }
    g.poly(points).fill({ color });
  };
  blades(h, seed & 128 ? 0x3e6328 : 0x38602b, .06);
  blades(h * .74, seed & 512 ? 0x8ba342 : 0x70963a, -.21);
  if (kind !== "flowers") return;
  const petal = seed & 8192 ? 0xffefc5 : 0xffcd57;
  const count = 1 + (seed >>> 21) % 3;
  for (let j = 0; j < count; j++) {
    const i = j - (count - 1) / 2;
    const cx = x + i * h * .49 + lean;
    const cy = y - h * (.8 + ((seed >>> (7 + j * 4)) & 7) * .064) + Math.abs(i);
    g.moveTo(x + i, y - 1).lineTo(cx, cy).stroke({ width: .8, color: 0x61762e });
    g.ellipse(cx + .35, cy + .8, 2.1 * scale, 1.4 * scale).fill(0x724a24);
    g.ellipse(cx, cy, 2 * scale, 1.55 * scale).fill(petal);
    g.circle(cx, cy, .76 * scale).fill(0xe88b27);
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
