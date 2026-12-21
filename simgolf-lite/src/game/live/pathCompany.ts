import { smooth, distance } from "./companyGeometry";
import type { Course, Point } from "../models/types";
import type { Golfer, Segment } from "./types";
import { companyGround, companyPath } from "./companyGround";
import { walkPathAuthority } from "./walkPath";

export type WalkRun = { start: number; end: number; points: Point[]; distances: number[]; length: number; key: string };
const runs = new WeakMap<Segment[], Map<number, WalkRun>>();

/** One continuous walk, including real corners and itinerary-only splits. */
export function companyWalkRun(g: Pick<Golfer, "segments" | "segIndex">, index = g.segIndex): WalkRun | undefined {
  if (g.segments[index]?.kind !== "walk") return;
  let indexed = runs.get(g.segments);
  if (!indexed) runs.set(g.segments, indexed = new Map());
  const cached = indexed.get(index);
  if (cached) return cached;
  // A paid ride and its walking connection have different speeds and
  // clearance rules, even when the itinerary shares a parking waypoint.
  const driving = (i: number) => g.segments[i].mobility?.resolvedMode === "riding_cart";
  const cart = driving(index);
  let start = index, end = start;
  while (start > 0 && g.segments[start - 1].kind === "walk" && driving(start - 1) === cart
    && distance(g.segments[start - 1].to, g.segments[start].from) < .001) start--;
  while (g.segments[end + 1]?.kind === "walk" && driving(end + 1) === cart
    && distance(g.segments[end].to, g.segments[end + 1].from) < .001) end++;
  const points = [g.segments[start].from, ...g.segments.slice(start, end + 1).map(s => s.to)];
  const distances = [0];
  for (let i = 1; i < points.length; i++) distances.push(distances[i - 1] + distance(points[i - 1], points[i]));
  // Two cart legs can touch the shared tile centre and immediately double
  // back to the same point on the curve. Ignore this tiny steering spur,
  // retaining its distance and time in the itinerary.
  if (cart) for (let i = 1; i + 1 < points.length; i++) {
    if (distance(points[i - 1], points[i + 1]) < .001 && distance(points[i - 1], points[i]) < .25) points[i] = points[i - 1];
  }
  const run = { start, end, points, distances, length: distances.at(-1)!, key: (cart ? "cart:" : "") + JSON.stringify(points) };
  for (let i = start; i <= end; i++) indexed.set(i, run);
  return run;
}

export function companyRoutePoint(run: WalkRun, at: number): Point {
  at = Math.max(0, Math.min(run.length, at));
  for (let i = 1; i < run.points.length; i++) {
    if (at > run.distances[i] && i < run.points.length - 1) continue;
    const a = run.points[i - 1], b = run.points[i];
    const t = (at - run.distances[i - 1]) / Math.max(.000001, run.distances[i] - run.distances[i - 1]);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  return run.points.at(-1)!;
}
export function companyRouteDirection(run: WalkRun, at: number, reach = .65): Point {
  const a = companyRoutePoint(run, at - reach), b = companyRoutePoint(run, at + reach);
  const length = distance(a, b) || 1;
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

// Clearance belongs to the route, rather than the current frame. Look ahead
// before a narrow deck or hazard so companions close their lanes gradually.
type Clearance = { course: Course; tiles: Course["tiles"]; obstacles: Course["obstacles"]; buildings: Course["buildings"];
  decorations: Course["decorations"]; elevations: Course["elevations"]; extent: number; step: number;
  widths: number[]; joining: number[]; crossing: boolean };
const clearances = new WeakMap<WalkRun, Clearance>();
// A foursome has four independent itineraries but often the same opening
// walk. Reuse just the last exact polyline without retaining a route history.
// Cart steering can alter points while preserving different distances.
const lastWalk = new WeakMap<Course, { key: string; profile: Clearance }>();
const walkKeys = new WeakMap<Segment[], Map<string, number>>();
export function sharesCompanyWalk(g: Golfer, key: string): boolean {
  let keys = walkKeys.get(g.segments);
  if (!keys) {
    keys = new Map();
    for (let i = 0; i < g.segments.length; i++) {
      const run = companyWalkRun(g, i);
      if (run) { keys.set(run.key, g.segments.slice(0, run.start).reduce((sum, s) => sum + s.dur, 0)); i = run.end; }
    }
    walkKeys.set(g.segments, keys);
  }
  return keys.has(key);
}
export function companyWalkDeparture(g: Golfer, key: string): number {
  sharesCompanyWalk(g, key);
  return (g.groupStartedAt ?? 0) + (walkKeys.get(g.segments)?.get(key) ?? 0);
}
const authorities = new WeakMap<Course, { decorations: Course["decorations"]; buildings: Course["buildings"]; tiles: Course["tiles"]; value: ReturnType<typeof walkPathAuthority> }>();
function authorityFor(course: Course) {
  let cached = authorities.get(course);
  if (!cached || cached.decorations !== course.decorations || cached.buildings !== course.buildings || cached.tiles !== course.tiles) {
    cached = { decorations: course.decorations, buildings: course.buildings, tiles: course.tiles, value: walkPathAuthority(course) };
    authorities.set(course, cached);
  }
  return cached.value;
}
// Leave the bridge queue in sole control of the approach and exit.
// Measure from the walker's booked feet so a lane never changes its own weight.
export function bridgeLaneRoom(course: Course, point: Point) {
  let nearest = 8;
  for (const cell of authorityFor(course).bridges) {
    const dx = point.x - cell % course.width, dy = point.y - Math.floor(cell / course.width);
    if (Math.abs(dx) >= nearest || Math.abs(dy) >= nearest) continue;
    nearest = Math.min(nearest, Math.hypot(dx, dy));
  }
  return smooth((nearest - 5) / 3);
}

function clearance(course: Course, run: WalkRun, extent: number): Clearance {
  const prior = lastWalk.get(course);
  const cached = clearances.get(run) ?? (prior?.key === run.key ? prior.profile : undefined);
  if (cached?.course === course && cached.tiles === course.tiles && cached.obstacles === course.obstacles
    && cached.buildings === course.buildings && cached.decorations === course.decorations
    && cached.elevations === course.elevations && cached.extent === extent) {
    if (!clearances.has(run)) clearances.set(run, cached);
    return cached;
  }
  const count = Math.max(1, Math.ceil(run.length / .2)), step = run.length / count;
  const raw: number[] = [], open: number[] = [];
  const authority = authorityFor(course);
  let crossing = false;
  for (let i = 0; i <= count; i++) {
    const p = companyRoutePoint(run, i * step), dir = companyRouteDirection(run, i * step);
    const x = Math.round(p.x), y = Math.round(p.y);
    const tile = y * course.width + x, bridge = authority.bridges.has(tile);
    if (bridge) crossing = true;
    let width = 0;
    const ground = companyGround(course, p, true);
    open.push(ground || bridge && authority.isWalkable(x, y) ? 1 : 0);
    if (ground) {
      // Require the whole lateral step to be clear, not only its endpoint.
      let low = 0, high = 1;
      for (let n = 0; n < 5; n++) {
        const test = (low + high) / 2;
        if ([-1, 1].every(sign => companyPath(course, p,
          { x: p.x - dir.y * extent * test * sign, y: p.y + dir.x * extent * test * sign }, true))) low = test;
        else high = test;
      }
      width = low;
    }
    // A half-width lane only puts shoulders over the water. Reserve
    // single file before smoothing the entry and exit of a tight path.
    raw.push(width < .5 && course.tiles[tile] === "path" ? 0 : width);
  }
  // Close side lanes before a narrow crossing. Fade longitudinal spacing
  // separately where a tree forces the queue onto the booked route.
  const taper = (samples: number[], reach: number) => {
    const radius = Math.ceil(reach / Math.max(.001, step));
    return samples.map((value, i) => {
      for (let j = Math.max(0, i - radius); j <= Math.min(count, i + radius); j++) {
        if (samples[j] >= value) continue;
        const t = smooth((Math.abs(j - i) * step - .25) / (reach - .25));
        value = Math.min(value, samples[j] + (1 - samples[j]) * t);
      }
      return value;
    });
  };
  const widths = taper(raw, 3.5), joining = taper(open, 2);
  const value = { course, tiles: course.tiles, obstacles: course.obstacles, buildings: course.buildings,
    decorations: course.decorations, elevations: course.elevations, extent, step, widths, joining, crossing };
  clearances.set(run, value);
  if (!run.key.startsWith("cart:")) lastWalk.set(course, { key: run.key, profile: value });
  return value;
}

/** Keep the established open-fairway company; queues are needed at actual
 * corners and wherever the route cannot carry the party's full-width lanes. */
export function needsCompanyQueue(course: Course, g: Golfer, size: number): boolean {
  const run = companyWalkRun(g);
  if (!run) return false;
  for (let i = 1; i < run.points.length - 1; i++) {
    const a = run.points[i - 1], b = run.points[i], c = run.points[i + 1];
    if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) > .001) return true;
  }
  const profile = clearance(course, run, (size - 1) / 2 * .77);
  return profile.widths.some((width, index) => width < .8 && index * profile.step >= Math.min(2.5, run.length / 2)
    && index * profile.step <= Math.max(run.length - 2.5, run.length / 2));
}

/** Display-only arclength spacing. A single-file queue stays on the real
 * routed deck, and never takes a straight chord across a turn or pond. */
export function sampleCompanyWalker(course: Course, g: Golfer, rank: number, size: number, distanceOverride?: number, queueOverride = 0): { point: Point; direction: Point } | undefined {
  const run = companyWalkRun(g);
  if (!run || run.length < 2) return;
  const authority = authorityFor(course), gx = Math.round(g.pos.x), gy = Math.round(g.pos.y);
  if (!authority.isWalkable(gx, gy) || !authority.bridges.has(gy * course.width + gx) && !companyGround(course, g.pos, true)) return;
  const s = g.segments[g.segIndex];
  const base = distanceOverride ?? run.distances[g.segIndex - run.start] + distance(s.from, g.pos);
  const slot = rank - (size - 1) / 2;
  const profile = clearance(course, run, (size - 1) / 2 * .77);
  const sample = (values: number[], at: number) => {
    const index = Math.max(0, Math.min(values.length - 1, at / Math.max(.000001, profile.step)));
    const lo = Math.floor(index);
    return values[lo] + ((values[lo + 1] ?? values[lo]) - values[lo]) * (index - lo);
  };
  const widthAt = (at: number) => sample(profile.widths, at) * (1 - queueOverride);
  const join = sample(profile.joining, base);
  const narrow = 1 - widthAt(base);
  // Stay in the assigned lane a little longer on the open bank. Give a
  // single-file queue the full braking distance to reach the booked lie.
  const leaving = run.start === 0 ? 1 : smooth(base / 2.5);
  const ends = Math.min(leaving, smooth((run.length - base) / (1.9 + .6 * narrow)));
  // Keep shoulders clear in both projections on the approach. Alternating
  // large forward offsets stack the middle pair before the deck narrows.
  const broadStagger = profile.crossing ? slot * .035 : (rank % 2 === 0 ? -.18 : .18) + slot * .04;
  const along = broadStagger * (1 - narrow) - slot * 1.2 * narrow;
  const at = Math.max(0, Math.min(run.length, base + along * ends * join));
  const p = companyRoutePoint(run, at), dir = companyRouteDirection(run, at), width = widthAt(at);
  // Finish folding into line before the first plank, even when the
  // walkability mask contains only the interior water cells.
  const lateral = slot * .77 * Math.max(0, (width - .035) / .965) * ends;
  const point = { x: p.x - dir.y * lateral, y: p.y + dir.x * lateral };
  // Bridges are deliberately excluded from companyGround (standing lanes),
  // but are valid for centerline travel under the existing path authority.
  const x = Math.round(p.x), y = Math.round(p.y);
  if (!authority.isWalkable(x, y) || !authority.bridges.has(y * course.width + x) && !companyGround(course, p, true)) return;
  if (authority.bridges.has(y * course.width + x)) return { point: p, direction: dir };
  if (Math.abs(lateral) > .00001 && !companyPath(course, p, point, true)) return { point: p, direction: dir };
  return { point, direction: dir };
}
