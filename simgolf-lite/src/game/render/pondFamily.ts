import type { Course, Point, Terrain } from "../models/types";
import { decorationTiles } from "../models/decorations";

/** One quiet water pocket within view of a green. A fully wet 5×5 patch
 * leaves a safety margin for the scalloped bank, including at low detail. */
export function findMallardPool(course: Course, tiles: readonly Terrain[]): Point | null {
  if (course.theme !== "parkland") return null;
  const { width, height } = course;
  const occupied = new Set<number>();
  for (const item of course.decorations ?? []) {
    if (item.kind !== "bridge" && item.kind !== "boardwalk") continue;
    for (const p of decorationTiles(item)) occupied.add(p.y * width + p.x);
  }
  // Bound the search by the routing, never by the area of a large estate.
  for (const hole of course.holes.slice(0, 18)) {
    if (!hole.green || !hole.tee) continue;
    const { x, y } = hole.green;
    let best: Point | null = null;
    let distance = Infinity;
    for (let cy = Math.max(2, y - 11); cy <= Math.min(height - 3, y + 11); cy++) {
      candidate: for (let cx = Math.max(2, x - 11); cx <= Math.min(width - 3, x + 11); cx++) {
        const d = (cx - x) ** 2 + (cy - y) ** 2;
        if (d >= distance || tiles[cy * width + cx] !== "water") continue;
        for (let j = cy - 2; j <= cy + 2; j++) for (let i = cx - 2; i <= cx + 2; i++) {
          const key = j * width + i;
          if (tiles[key] !== "water" || occupied.has(key)) continue candidate;
        }
        distance = d;
        best = { x: cx, y: cy };
      }
    }
    if (best) return best;
  }
  return null;
}

export interface PondDisturbance extends Point { at: number }

export function disturbPool(pool: Point, from: Point, at: number): PondDisturbance | null {
  const dx = pool.x - from.x, dy = pool.y - from.y;
  const d = Math.hypot(dx, dy);
  if (d > 5) return null;
  return { at, x: d > .01 ? dx / d : 1, y: d > .01 ? dy / d : 0 };
}

const smooth = (v: number) => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};

/** The smaller birds trail the same circuit. Each alert ripples down the
 * line, bunches the family away from the disturbance, then subsides. */
export function mallardPosition(pool: Point, index: number, seconds: number,
  disturbance: PondDisturbance | null): Point {
  const phase = seconds * .24 - index * .8;
  const elapsed = disturbance ? seconds - disturbance.at - index * .15 : 0;
  const alert = smooth(elapsed / 1.5) * (1 - smooth((elapsed - 3) / 5));
  const radius = 1 - .53 * alert;
  return {
    x: pool.x + 1.31 * radius * Math.cos(phase) + alert * (disturbance?.x ?? 0),
    y: pool.y + .96 * radius * Math.sin(phase) + alert * (disturbance?.y ?? 0),
  };
}
