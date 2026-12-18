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

type Ground = { width: number; height: number; tiles: readonly string[]; elevations: readonly number[] };
type Position = { x: number; y: number };
export interface WalkProfile {
  effort: number;
  samples: { distance: number; effort: number }[];
}

/** Sample heights between tile centres so a grade changes the whole stride,
 * rather than charging the entire climb at the grid boundary. */
function level(course: Ground, x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y);
  const height = (u: number, v: number) => course.elevations?.[
    Math.max(0, Math.min(course.height - 1, v)) * course.width + Math.max(0, Math.min(course.width - 1, u))
  ] ?? 0;
  const row = (v: number) => height(i, v) * (i + 1 - x) + height(i + 1, v) * (x - i);
  return row(j) * (j + 1 - y) + row(j + 1) * (y - j);
}

/** Equivalent flat distance for this step. The public and preview routers
 * index centres at integers, whereas a Player Pro lie starts at a vertex. */
export function stepEffort(course: Ground, a: Position, b: Position, offset = 0) {
  const x = Math.round((a.x + b.x) / 2 - offset), y = Math.round((a.y + b.y) / 2 - offset);
  const terrain = course.tiles[y * course.width + x];
  const drag = terrain === "path" ? .88 : terrain === "rough" ? 1.08 :
    terrain === "deep_rough" ? 1.29 : terrain === "sand" || terrain === "waste_area" ? 1.4 : 1;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const rise = level(course, b.x - offset, b.y - offset) - level(course, a.x - offset, a.y - offset);
  return length * drag + Math.min(2 * length, Math.abs(rise)) * (rise > 0 ? .16 : .065);
}

export function walkProfile(course: Ground, points: readonly Position[], offset = 0): WalkProfile | undefined {
  let distance = 0, effort = 0, varied = false;
  const samples = [{ distance, effort }];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    const count = Math.ceil(length * 2);
    let prev = a;
    for (let j = 1; j <= count; j++) {
      const next = { x: a.x + dx * j / count, y: a.y + dy * j / count };
      distance += length / count;
      effort += stepEffort(course, prev, next, offset);
      if (Math.abs(effort - distance) > 1e-6) varied = true;
      samples.push({ distance, effort });
      prev = next;
    }
  }
  return varied ? { effort, samples } : undefined;
}

/** Invert the time budget without changing the route or the footfall phase. */
export function walkDistance(length: number, t: number, profile?: WalkProfile) {
  if (!profile || t <= 0 || t >= 1) return length * t;
  const target = profile.effort * t;
  const { samples } = profile;
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].effort < target) lo = mid;
    else hi = mid;
  }
  const a = samples[lo], b = samples[hi];
  return a.distance + (b.distance - a.distance) * (target - a.effort) / (b.effort - a.effort);
}
