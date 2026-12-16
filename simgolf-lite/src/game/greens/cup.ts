import type { Point } from "../models/types";

export const CUP_RADIUS_YARDS = 4.25 / 72;
const MAX_CAPTURE_YARDS_PER_SECOND = 1.1;

/** Sweep the whole integration step. An off-center pass has less time to drop. */
export function capturesPutt(
  from: Point, to: Point, pin: Point, yardsPerTile: number, fromSpeed: number, toSpeed: number,
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  const fraction = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
    ((pin.x - from.x) * dx + (pin.y - from.y) * dy) / lengthSquared));
  const miss = Math.hypot(from.x + fraction * dx - pin.x, from.y + fraction * dy - pin.y) * yardsPerTile;
  const speed = fromSpeed + (toSpeed - fromSpeed) * fraction;
  return miss <= CUP_RADIUS_YARDS && speed <= MAX_CAPTURE_YARDS_PER_SECOND * Math.sqrt(1 - (miss / CUP_RADIUS_YARDS) ** 2);
}
