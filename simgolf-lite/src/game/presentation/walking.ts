/** A level tile projects to about one standing golfer on a course axis.
 * At normal speed allow roughly a second per tile, including the two ramps.
 * This is a presentation clock. Yardage and shot physics do not set stride. */
export const WALK_MS_PER_TILE = 1080;
export const WALK_CYCLE_TILES = .68;
export function walkingMs(tiles: number) {
  return Math.max(650, Math.round(tiles * WALK_MS_PER_TILE));
}

/** Keep starts short even on a long fairway. Distances and rates never
 * depend on camera rotation, zoom, or how often a frame is sampled. */
export function walkingRamp(tiles: number) {
  return Math.min(.1, 600 / walkingMs(tiles));
}

export function walkingFraction(t: number, tiles: number) {
  const ramp = walkingRamp(tiles);
  const lead = (u: number) => u * u / (2 * ramp * (1 - ramp));
  if (t < ramp) return lead(t);
  if (t > 1 - ramp) return 1 - lead(1 - t);
  return (t - ramp / 2) / (1 - ramp);
}
