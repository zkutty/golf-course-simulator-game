import type { Graphics } from "pixi.js";
import { isOwnedTile } from "../../../game/estate/estate";
import { blockedMarkerTiles } from "./teeWayfinding";
import { getPinPosition, getTeeBox } from "../../../game/models/courseSetup";
import { PIN_ROTATIONS, TEE_SETS, type Point, type TeeSet } from "../../../game/models/types";
import { worldToIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";

const decks = {
  parkland: { lip: 0x326439, grass: 0x83bd53, sun: 0xc8de74 },
  links: { lip: 0x606935, grass: 0xa8be68, sun: 0xe0da8d },
  desert: { lip: 0x426b3c, grass: 0x76b960, sun: 0xc6d781 },
};
const shades = { forward: 0xb74534, member: 0xfff3cd, championship: 0x243f62 };
const cuts = [[-.69, -1], [.69, -1], [1, -.69], [1, .69], [.69, 1], [-.69, 1], [-1, .69], [-1, -.69]];
const digits = ["75557","26227","71747","71717","55711","74717","74757","71111","75757","75717"];

/** Checked at marker rebuild, never during the flag animation. A spur is a
 * mowing accent only, so transiting any non-grass cell is a hard veto. */
export function teeWalkClearance(s: RenderSnapshot) {
  const { course: c, effectiveTiles } = s;
  const key = (p: Point) => p.y * c.width + p.x;
  const blocked = blockedMarkerTiles(s);
  const reserved = new Map<number, number>();
  for (const [index, hole] of s.holes.entries()) {
    for (const set of TEE_SETS) {
      const tee = getTeeBox(hole, set);
      if (tee) reserved.set(key(tee), index);
    }
    for (const pin of PIN_ROTATIONS) {
      const flag = getPinPosition(hole, pin);
      if (flag) blocked.add(key(flag));
    }
  }
  const free = (x: number, y: number, hole: number) => {
    const id = y * c.width + x;
    if (blocked.has(id) || (reserved.has(id) && reserved.get(id) !== hole)) return false;
    if (!isOwnedTile(c, x, y)) return false;
    if (c.property?.assets.some(a => x >= a.x && y >= a.y && x < a.x + a.width && y < a.y + a.height)) return false;
    return effectiveTiles[id] === "rough" || effectiveTiles[id] === "tee";
  };
  return (a: Point, b: Point, hole: number) => {
    const len = Math.hypot(a.x - b.x, a.y - b.y);
    if (len < 1.6 || len > 7.5) return false;
    // Supercover the whole strip with a conservative half-cell box. Include
    // adjacent cells at a diagonal touch and both banks of a boundary.
    const steps = Math.ceil(len * 8);
    let previous = s.surfaceHeightAt(a.x + .5, a.y + .5);
    const checked = new Set<number>();
    for (let i = 0; i <= steps; i++) {
      const x = a.x + .5 + (b.x - a.x) * i / steps;
      const y = a.y + .5 + (b.y - a.y) * i / steps;
      const z = s.surfaceHeightAt(x, y);
      if (Math.abs(z - previous) > .2) return false;
      previous = z;
      for (let u = Math.floor(x - .24); u <= Math.floor(x + .24); u++) {
        for (let v = Math.floor(y - .24); v <= Math.floor(y + .24); v++) {
          const cell = v * c.width + u;
          if (checked.has(cell)) continue;
          if (!free(u, v, hole)) return false;
          checked.add(cell);
        }
      }
    }
    return true;
  };
}

export function drawTeeWalk(g: Graphics, s: RenderSnapshot, a: Point, b: Point) {
  const colors = decks[s.course.theme ?? "parkland"];
  for (let i = 0; i <= 12; i++) {
    const x = a.x + .5 + (b.x - a.x) * i / 12, y = a.y + .5 + (b.y - a.y) * i / 12;
    const p = worldToIso(x, y, s.surfaceHeightAt(x, y), s.rotation);
    if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y);
  }
  g.stroke({ width: 6, cap: "round", join: "round", color: colors.sun, alpha: .28 });
}

export function numberSign(g: Graphics, base: Point, number: number, color: number) {
  const text = String(number), { x, y } = base;
  const half = 4.8 * text.length + 3;
  g.ellipse(x + 2, y + .3, 5, 1.7);
  g.fill({ color: 0x20331c, alpha: .48 });
  g.moveTo(x, y);
  g.lineTo(x, y - 10);
  g.stroke({ width: 3, color: 0x604425 });
  g.poly([x - half, y - 6, x - half, y - 21, x, y - 23, x + half, y - 21, x + half, y - 6]);
  g.fill(color);
  g.stroke({ width: 1.4, color: 0xf5d49a });
  // Simple vector lettering on the same pooled decal as the deck. No text
  // atlas or new display objects for individual hole numbers.
  for (let i = 0; i < text.length; i++) {
    const glyph = digits[Number(text[i])];
    for (let row = 0; row < 5; row++) for (let col = 0; col < 3; col++) {
      if (!(Number(glyph[row]) & (4 >> col))) continue;
      const left = x - text.length * 4.8 + 1.2 + i * 9.6 + col * 2.4, top = y - 20 + row * 2.4;
      g.poly([left, top, left + 2.4, top, left + 2.4, top + 2.4, left, top + 2.4]);
    }
  }
  g.fill(0xfff6d8);
}

export function drawTeeDeck(g: Graphics, s: RenderSnapshot, tee: Point, target: Point | null,
  set: TeeSet, active: boolean, sign: number | null, draft = false) {
  const { course, rotation, surfaceHeightAt } = s;
  const x = tee.x + .5, y = tee.y + .5;
  const z = surfaceHeightAt(x, y);
  const dx = target ? target.x - tee.x : 1, dy = target ? target.y - tee.y : 0;
  const len = Math.hypot(dx, dy);
  const ux = len ? dx / len : 1, uy = len ? dy / len : 0;
  const palette = decks[course.theme ?? "parkland"];
  const alpha = draft ? .56 : 1;
  const ink = course.theme === "desert" ? 0x703e2e : course.theme === "links" ? 0x224658 : 0x214534;
  // A single-tile start is inset even on a diagonal. A plus-shaped block
  // of level tee turf permits a longer pad with clipped corners.
  const broad = !draft && [[1,0],[0,1],[-1,0],[0,-1],[0,0]].every(([a,b]) => {
    const cx = tee.x + a, cy = tee.y + b;
    return isOwnedTile(course, cx, cy) && s.effectiveTiles[cy * course.width + cx] === "tee" &&
      Math.abs(surfaceHeightAt(cx + .5, cy + .5) - z) <= .25 &&
      !s.holes.some(h => TEE_SETS.some(t => {
        const p = getTeeBox(h, t);
        return (a || b) && p?.x === cx && p.y === cy;
      }));
  });
  const half = broad ? .81 : .465 / (Math.abs(ux) + Math.abs(uy));
  const across = broad ? .58 : half * .84;
  const local = (a: number, b: number) => {
    let u = a * ux * half - b * uy * across, v = a * uy * half + b * ux * across;
    // Intersect every corner with the inner diamond of a five-tile cross.
    const scale = Math.max(1, Math.abs(u) + Math.abs(v));
    u /= scale; v /= scale;
    return worldToIso(x + u, y + v, z, rotation);
  };
  function pad(size: number, rise: number, color: number, opacity = 1) {
    g.poly(cuts.flatMap(([a,b]) => {
      const p = local(a * size, b * size);
      return [p.x, p.y - rise];
    }));
    g.fill({ color, alpha: alpha * opacity });
  }
  pad(1, -1.7, 0x254425, .62);
  pad(1, 0, palette.lip);
  pad(.89, 0, palette.grass);
  if (s.graphicsQuality !== "low") {
    for (const b of [-.62, -.16, .30]) {
      const edge = Math.abs(b) > .5 ? .64 : .84;
      g.poly([local(-edge,b),local(edge,b),local(edge,b + .21),local(-edge,b + .21)].flatMap(p => [p.x,p.y]));
    }
    g.fill({ color: palette.sun, alpha: .42 * alpha });
  }
  if (s.seasonalVisualState?.renderer.frost) pad(.87, 0, 0xf7f5df, .42 * s.seasonalVisualState.renderer.frost);
  if (active) {
    const a = local(-.9,-.6), b = local(-.9,.6);
    g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
    g.stroke({ width: 1.7, color: 0xffeb9f, alpha: .9 * alpha });
  }
  for (const side of [-1,1]) {
    const p = local(.05, side * .75);
    const r = active ? 3.4 : 2.8;
    g.ellipse(p.x + 1.8, p.y + .6, r * 1.45, r * .63);
    g.fill({ color: 0x16291b, alpha: .54 * alpha });
    if (set === "member") g.circle(p.x,p.y-r,r);
    else if (set === "forward") g.poly([p.x-r,p.y,p.x,p.y-r*2.3,p.x+r,p.y]);
    else g.poly([p.x-r,p.y,p.x-r,p.y-r*2,p.x+r,p.y-r*2,p.x+r,p.y]);
    g.fill({ color: shades[set], alpha });
    g.stroke({ width: 1.2, color: set === "championship" ? 0xfffbd5 : 0x25381d, alpha });
    g.moveTo(p.x - r*.46, p.y - r*1.4); g.lineTo(p.x + r*.32, p.y - r*1.4);
    g.stroke({ width: 1, color: 0xffffff, alpha: .84 * alpha });
  }
  if (sign !== null) {
    const l = local(-.86,-.98), r = local(-.86,.98);
    numberSign(g, l.y < r.y ? l : r, sign, ink);
  }
}

/** A compact numbered timber fingerpost, with its arrow projected into the
 * current camera bearing rather than assuming screen-right means next. */
export function drawGreenExitSign(g: Graphics, s: RenderSnapshot, point: Point, tee: Point, number: number) {
  const base = worldToIso(point.x + .5, point.y + .5, s.surfaceHeightAt(point.x + .5, point.y + .5), s.rotation);
  const target = worldToIso(tee.x + .5, tee.y + .5, s.surfaceHeightAt(tee.x + .5, tee.y + .5), s.rotation);
  numberSign(g, base, number, 0x294b39);
  const dx = target.x - base.x, dy = target.y - base.y, len = Math.hypot(dx, dy);
  if (len < 1) return;
  const ux = dx / len, uy = dy / len;
  const x = base.x + ux * 15, y = base.y - 12 + uy * 15;
  g.moveTo(base.x + ux * 10, base.y - 12 + uy * 10);
  g.lineTo(x, y);
  g.stroke({ width: 2, color: 0xf5d49a });
  g.poly([x + ux * 4, y + uy * 4, x - uy * 3, y + ux * 3, x + uy * 3, y - ux * 3]);
  g.fill(0xf5d49a);
}
