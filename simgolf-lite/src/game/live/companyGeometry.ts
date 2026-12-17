import type { Point } from "../models/types";
import { clamp01 } from "../../utils/clamp";

/** Shared by the tee, walking lanes, waiting spots and green exits. */
export function smooth(progress: number): number {
  const t = clamp01(progress);
  return t * t * (3 - 2 * t);
}

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function pathClearOfPoint(from: Point, to: Point, point: Point, clearance: number): boolean {
  const dx = to.x - from.x, dy = to.y - from.y, lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? clamp01(((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared) : 0;
  return Math.hypot(from.x + dx * t - point.x, from.y + dy * t - point.y) >= clearance;
}
