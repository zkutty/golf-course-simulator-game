import { worldToIso, type IsoRotation } from "./iso";
import type { LandTheme, Point, Terrain } from "../models/types";

// A frame holds a diamond of roots plus headroom for blades at its far edge.
// Rotate the roots with the course, then grow the blades in screen space.
const W = 84, H = 50, BASE = 30, SCALE = 2;
const GRID = 8, VARIANTS = GRID * GRID / 2;
export const BLADE_WIDTH = W * GRID * SCALE;
export const BLADE_HEIGHT = H * GRID * SCALE;

export function buildBladeAtlas(rotation: IsoRotation, theme: LandTheme = "parkland") {
  // Coastal seed stems lean together. Desert bunchgrass leaves more bare
  // mineral ground between shorter, splayed fans.
  const coastal = theme === "links", arid = theme === "desert";
  const pixels = new Uint8Array(BLADE_WIDTH * BLADE_HEIGHT * 4);
  let state = 378239;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let frame = 0; frame < VARIANTS * 2; frame++) {
    const deep = frame >= VARIANTS;
    const cx = (frame % GRID) * W + W / 2, cy = Math.floor(frame / GRID) * H + BASE;
    // Premultiplied ink in half-pixel steps keeps fine tips visible at Follow zoom.
    function ink(x: number, y: number, rgb: number, opacity: number) {
      const i = ((cy * SCALE + Math.round(y * SCALE)) * BLADE_WIDTH + cx * SCALE + Math.round(x * SCALE)) * 4;
      const keep = 1 - opacity;
      pixels[i] = (rgb >> 16) * opacity + pixels[i] * keep;
      pixels[i + 1] = ((rgb >> 8) & 255) * opacity + pixels[i + 1] * keep;
      pixels[i + 2] = (rgb & 255) * opacity + pixels[i + 2] * keep;
      pixels[i + 3] = 255 * opacity + pixels[i + 3] * keep;
    }
    const density = arid ? (deep ? 52 : 33) : coastal ? (deep ? 85 : 62) : (deep ? 88 : 72);
    const dark = arid ? (deep ? 0x49391e : 0x514724)
      : coastal ? (deep ? 0x343519 : 0x243f24) : deep ? 0x153e20 : 0x254e23;
    const light = arid ? (deep ? 0xc5a655 : 0xbfaf65)
      : coastal ? (deep ? 0xb39544 : 0x9eae58) : deep ? 0x789d45 : 0x94b84f;
    const tufts = density + Math.floor(rand() * 16);
    for (let j = 0; j < tufts; j++) {
      const root = worldToIso(rand() - .5, rand() - .5, 0, rotation);
      const tall = rand() < (deep ? .49 : .33);
      const height = ((tall ? 5.6 : 2.4) + rand() * (deep ? 4.0 : 2.9)) * (arid ? .74 : 1);
      const wind = (coastal ? .46 : arid ? .13 : .27) + (rand() - .5) * .64;
      const shade = (tall ? .43 : .20) + .28 * rand();
      const count = 2 + Math.floor(rand() * 4);
      for (let k = 0; k < count; k++) {
        const spread = (k + rand()) / count - .5;
        const x = root.x + spread * 5.3, y = root.y + rand() * 1.5 - .75;
        const h = Math.round(height * SCALE * (.58 + .42 * rand()));
        const bend = wind + spread * (arid ? 1.45 : coastal ? .64 : .88);
        const lit = rand() < .69;
        const seed = tall && lit && rand() < (coastal ? (deep ? .18 : .08) : deep ? .065 : .024);
        ink(x + 1, y, dark, shade * .28);
        for (let row = 0; row < h; row++) {
          const t = row / h;
          const bx = x + bend * row / SCALE * (.33 + .67 * t);
          const by = y - row / SCALE;
          const color = t < .18 || !lit ? dark : seed && t > .7 ? 0xd8c175 : light;
          ink(bx, by, color, shade * (.6 + .36 * t));
          if (t < .79 || seed) ink(bx + .5, by, color, shade * (.62 - .52 * t));
          if (t < .62) ink(bx + 1, by, dark, shade * .48);
        }
      }
    }
  }
  return pixels;
}

/** One batched mesh for the two cuts. Never seed a path's grass backing. */
export function bladeGeometry(
  tiles: readonly Terrain[], width: number, project: (x: number, y: number) => Point,
) {
  let count = 0;
  for (const tile of tiles) if (tile === "rough" || tile === "deep_rough") count++;
  const positions = new Float32Array(count * 8), uvs = new Float32Array(count * 8);
  const indices = new Uint32Array(count * 6);
  let i = 0;
  for (let cell = 0; cell < tiles.length; cell++) {
    const cut = tiles[cell];
    if (cut !== "rough" && cut !== "deep_rough") continue;
    const at = project(cell % width + .5, Math.floor(cell / width) + .5);
    const l = at.x - W / 2, r = at.x + W / 2, t = at.y - BASE, b = t + H;
    // Hash the cell itself so painting or removing a neighbor never reshuffles the grass.
    const seed = Math.imul(cell + 1, 0x9e3779b1);
    const variant = (Math.imul(seed ^ (seed >>> 16), 0x85ebca6b) >>> 0) / 4294967296;
    const frame = Math.floor(variant * VARIANTS) + (cut === "deep_rough" ? VARIANTS : 0);
    const u = (frame % GRID) / GRID, v = Math.floor(frame / GRID) / GRID, d = 1 / GRID;
    const a = i * 4, j = i * 6;
    writeQuad(positions, i * 8, l, t, r, b);
    writeQuad(uvs, i * 8, u, v, u + d, v + d);
    indices[j] = indices[j + 3] = a;
    indices[j + 1] = a + 1;
    indices[j + 2] = indices[j + 4] = a + 2;
    indices[j + 5] = a + 3;
    i++;
  }
  return { positions, uvs, indices };
}

// Avoid three temporary arrays per rough tile when rebuilding a large course.
function writeQuad(out: Float32Array, i: number, left: number, top: number, right: number, bottom: number) {
  out[i] = out[i + 6] = left;
  out[i + 1] = out[i + 3] = top;
  out[i + 2] = out[i + 4] = right;
  out[i + 5] = out[i + 7] = bottom;
}
