import type { Point, Terrain } from "../models/types";
import { hashString } from "../geometry/bunkerContours";

// A single direction per connected green. World coordinates keep adjacent
// cells continuous and the mower passes fixed when the camera rotates.
export function puttingDirection(key: string): Point {
  const angle = [.16, -.28, 1.32, 1.77][hashString(key) % 4];
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

export function puttingUv(axis: Point, x: number, y: number, tiles: readonly Terrain[], width: number): [number, number] {
  const phase = (axis.x * x + axis.y * y) / 1.06;
  // Shared vertices on an internal seam have green on both sides.
  // A dark first cut follows only exposed edges, including inside corners.
  const green = (i: number, j: number) => i >= 0 && i < width && tiles[j * width + i] === "green";
  const i = Math.floor(x), j = Math.floor(y);
  // Only the nearest corner can affect this vertex. Roll the first cut
  // around convex tips and the inside of a notch, even on a one-tile green.
  const sx = x - i < .5 ? -1 : 1, sy = y - j < .5 ? -1 : 1;
  const dx = Math.abs(x - Math.round(x)), dy = Math.abs(y - Math.round(y));
  if (!green(i, j)) return [phase, 0];
  const side = green(i + sx, j), end = green(i, j + sy);
  const radius = .48;
  const distance = !side && !end
    ? radius - Math.hypot(Math.max(0, radius - dx), Math.max(0, radius - dy))
    : !side ? dx : !end ? dy : green(i + sx, j + sy) ? 1 : Math.hypot(dx, dy);
  return [phase, Math.min(1, Math.max(0, distance / .26))];
}

export function puttingPixel(u: number, v: number): [number, number, number, number] {
  if (v < .23) return [32, 78, 31, 96];
  const light = Math.tanh(Math.sin(u * Math.PI * 2) * 3.5);
  const blend = Math.min(1, (v - .23) * 2);
  return [Math.round(88 + 105 * blend), Math.round(139 + 86 * blend), 83,
    Math.round(56 + blend * (23 + light * 31))];
}
