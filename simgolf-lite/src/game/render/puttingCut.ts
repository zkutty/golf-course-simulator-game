import type { Terrain } from "../models/types";
import { hashString } from "../geometry/bunkerContours";
import type { LandscapeBounds } from "./landscapeGeometry";

/** A path may borrow green turf for its shoulders. Its underlay must
 * neither stretch the playable putting cut nor move its center. */
export function puttingPlot(component: { cells: readonly number[]; bounds: LandscapeBounds },
  tiles: readonly Terrain[], width: number) {
  const cells = component.cells.filter(cell => tiles[cell] === "green");
  if (!cells.length || cells.length === component.cells.length) return { cells, bounds: component.bounds };
  const bounds = { minX: width, minY: tiles.length, maxX: 0, maxY: 0 };
  for (const cell of cells) {
    const x = cell % width, y = Math.floor(cell / width);
    bounds.minX = Math.min(bounds.minX, x);
    bounds.maxX = Math.max(bounds.maxX, x + 1);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxY = Math.max(bounds.maxY, y + 1);
  }
  return { cells, bounds };
}

export function compactPuttingPlot(width: number, height: number, cells?: number) {
  return cells === width * height && Math.min(width, height) >= 2 && Math.max(width, height) <= 3;
}

// One profile per connected surface. The same green keeps its shoulders,
// waist and direction of cut through rotation and changes in detail.
export function puttingDirection(key: string, bounds?: LandscapeBounds, cells?: number) {
  const seed = hashString(key);
  const angle = [.16, -.28, 1.32, 1.77][seed % 4];
  const width = bounds ? bounds.maxX - bounds.minX : 1;
  const height = bounds ? bounds.maxY - bounds.minY : 1;
  const compact = compactPuttingPlot(width, height, cells);
  return { compact, x: Math.cos(angle), y: Math.sin(angle), width, height,
    cx: (bounds?.minX ?? 0) + width / 2, cy: (bounds?.minY ?? 0) + height / 2,
    shape: seed >>> 12 & 3, flip: seed & 16 ? 1 : -1, cross: !!(seed & 32) };
}

export function puttingUv(axis: ReturnType<typeof puttingDirection>, x: number, y: number,
  tiles: readonly Terrain[], width: number): [number, number] {
  const phase = (axis.x * x + axis.y * y) / 1.06;
  const green = (i: number, j: number) => i >= 0 && i < width && tiles[j * width + i] === "green";
  // Vary the setback, never the terrain. Even a one-tile neck must retain
  // short grass at the centre of every playable cell, including alternate pins.
  const u = 2 * (x - axis.cx) / axis.width, v = 2 * (y - axis.cy) / axis.height;
  const along = axis.flip * (axis.cross ? v : u), across = axis.cross ? u : v;
  // On a compact intact plot a continuous curve can cross cell seams.
  // Retain the signed falloff outside the collar so mesh interpolation
  // doesn't turn a curved shoulder into a row of tiny teeth.
  if (axis.compact) {
    const power = [4.1, 3.7, 4, 2.85][axis.shape];
    const span = axis.shape === 0 ? .905 - .095 * along
      : axis.shape === 1 ? .97 - .245 * Math.exp(-7 * along * along) * (.58 + .42 * across)
      : .97;
    const skew = axis.shape === 2 ? .12 * along : 0;
    const radius = (Math.abs(along / .975) ** power + Math.abs((across + skew) / span) ** power) ** (1 / power);
    const distance = (1 - radius) * Math.min(axis.width, axis.height) / 2;
    return [phase, Math.max(0, Math.min(1, .32 + distance * 3.1))];
  }
  const i = Math.floor(x), j = Math.floor(y);
  if (!green(i, j)) return [phase, 0];
  const small = Math.min(axis.width, axis.height) < 2;
  const shoulder = axis.shape === 0 ? .5 + .5 * along
    : axis.shape === 1 ? Math.exp(-6 * along * along) * (.55 + .45 * across)
    : axis.shape === 2 ? .5 + .5 * along * across
    : Math.min(1, .55 * (along * along + across * across));
  const inset = small ? 0 : .026 + .257 * shoulder;
  const radius = small ? .48 : .92 - .35 * shoulder;
  let distance = 1;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const dx = sx < 0 ? x - i : i + 1 - x, dy = sy < 0 ? y - j : j + 1 - y;
    const side = green(i + sx, j), end = green(i, j + sy);
    const d = !side && !end
      ? radius - Math.hypot(Math.max(0, radius - dx), Math.max(0, radius - dy))
      : !side ? dx : !end ? dy : green(i + sx, j + sy) ? 1 : Math.hypot(dx, dy);
    distance = Math.min(distance, d);
  }
  return [phase, Math.min(1, Math.max(0, (distance - inset) / .22))];
}

export function puttingPixel(u: number, v: number): [number, number, number, number] {
  if (v < .22) return [63, 119, 58, Math.round(60 * (v / .22) ** 2)];
  if (v < .41) return [35, 75, 31, 132];
  const light = Math.tanh(Math.sin(u * Math.PI * 2) * 3.5);
  const blend = Math.min(1, (v - .41) * 2.6);
  // Leave a little underlying turf grain, but keep the fairway stripe
  // beneath the putting cut from reading as a second set of mower passes.
  return [Math.round(88 + (41 + 9 * light) * blend), Math.round(139 + (35 + 7 * light) * blend), 72,
    Math.round(94 + 121 * blend)];
}
