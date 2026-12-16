import { decorationTiles } from "../models/decorations";
import type { Course } from "../models/types";
import { ELEVATION_STEP_PX } from "./iso";

type Height = (x: number, y: number) => number;

export function deckRise(kind: "bridge" | "boardwalk", length: number, t: number) {
  return kind === "bridge" ? Math.min(10, length * 1.65) * 4 * t * (1 - t) : 0;
}

/** Follow the painted arch between bank centres. Only feet and wheels use
 * this sampler. Ground, ball flight, water and courses keep their real grade. */
export function crossingSurface(course: Course, terrain: Height): Height {
  const decks = new Map<number, Height>();
  for (const item of course.decorations ?? []) {
    if (item.kind !== "bridge" && item.kind !== "boardwalk") continue;
    const tiles = decorationTiles(item), first = tiles[0], last = tiles.at(-1)!;
    const dx = last.x - first.x, dy = last.y - first.y;
    const a = terrain(first.x + .5, first.y + .5), b = terrain(last.x + .5, last.y + .5);
    const kind = item.kind;
    const height = (x: number, y: number) => {
      const t = ((x - first.x - .5) * dx + (y - first.y - .5) * dy) / (dx * dx + dy * dy);
      if (t < 0 || t > 1) return terrain(x, y);
      return a + (b - a) * t + deckRise(kind, tiles.length - 1, t) / ELEVATION_STEP_PX;
    };
    for (const tile of tiles) decks.set(tile.y * course.width + tile.x, height);
  }
  return decks.size ? (x, y) => (decks.get(Math.floor(y) * course.width + Math.floor(x)) ?? terrain)(x, y) : terrain;
}
