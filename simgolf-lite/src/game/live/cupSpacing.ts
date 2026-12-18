import type { Course, Point } from "../models/types";
import type { Golfer, Segment } from "./types";
import { companyPath } from "./companyGround";

// Only an extra staged wait, never a real address or a concession.
export function stagedCupPutt(g: Golfer, index: number): Segment | undefined {
  const wait = g.segments[index], address = g.segments[index + 1], putt = g.segments[index + 2];
  const approach = g.segments[index - 1];
  const minimum = approach?.kind === "walk" && approach.dur >= .24 ? .24 : .45;
  if (wait?.kind !== "pause" || wait.concession || wait.dur < minimum || address?.kind !== "pause"
    || address.concession || putt?.kind !== "flight" || putt.motion?.identity.club !== "Putter"
    || putt.holeIndex !== wait.holeIndex || Math.hypot(putt.from.x - wait.from.x, putt.from.y - wait.from.y) > .01
    || Math.hypot(putt.to.x - wait.from.x, putt.to.y - wait.from.y) > 2.5) return;
  return putt;
}

// The two axis pairs cover every cardinal isometric view. Keep overlap below
// 12% of the 26x39 sprite frame, including partners directly behind the cup.
function clear(a: Point, b: Point): boolean {
  const x = Math.abs(a.x - b.x - a.y + b.y), y = Math.abs(a.x - b.x + a.y - b.y);
  return Math.max(0, 26 - x * 32) * Math.max(0, 39 - y * 16) < 122
    && Math.max(0, 26 - y * 32) * Math.max(0, 39 - x * 16) < 122;
}
const slots = new WeakMap<Segment, { course: Course; point?: Point }>();

/** Reserve the whole itinerary together, independent of render order, arrivals
 * or earlier finishers. Cache only presentation data; saves stay authoritative. */
export function cupWaitingSlot(golfers: readonly Golfer[], golfer: Golfer, course: Course, index = golfer.segIndex): Point | undefined {
  const wait = golfer.segments[index];
  const cached = slots.get(wait);
  if (cached?.course === course) return cached.point;
  const putt = stagedCupPutt(golfer, index)!;
  const members = golfers.filter(g => g.groupId && g.courseId === golfer.courseId).slice().sort((a, b) => a.id - b.id);
  // A double green can have two distinct hole IDs. A bag at the edge of
  // either putting surface can overlap a player up to two waiting radii
  // and a body width away. Only concurrent waits consume a shared slot.
  const adjacent = (s: Segment) => Math.hypot(s.to.x - putt.to.x, s.to.y - putt.to.y) <= 5.8;
  const origins = members.flatMap(g => g.segments.filter(s => s.kind === "flight"
    && s.motion?.identity.club === "Putter" && adjacent(s)));
  const reserved: { id: number; point: Point; start: number; end: number }[] = [];
  for (const g of members) for (let i = 0; i < g.segments.length; i++) {
    const stroke = stagedCupPutt(g, i);
    if (!stroke || !adjacent(stroke)) continue;
    const segment = g.segments[i], known = slots.get(segment);
    // A later group can reuse a fringe slot after the previous party leaves.
    const end = (g.groupStartedAt ?? 0) + g.segments.slice(0, i + 1).reduce((t, s) => t + s.dur, 0);
    const start = end - segment.dur - .45;
    let point = known?.course === course ? known.point : undefined;
    if (known?.course !== course) {
      const incoming = g.segments[i - 1]?.from ?? segment.from;
      let best = Infinity;
      for (const radius of [1.55, 1.95, 2.4]) {
        for (let lane = 0; lane < 16; lane++) {
          const angle = (lane / 8 + g.id / 2) * Math.PI + .12;
          const candidate = { x: stroke.to.x + Math.cos(angle) * radius, y: stroke.to.y + Math.sin(angle) * radius };
          if (!clear(candidate, stroke.to) || reserved.some(r => r.id !== g.id && r.start <= end
            && start <= r.end && !clear(candidate, r.point))) continue;
          // A spectator must leave the real putt's approach and ball corridor
          // clear, including an earlier partner whose ball is farther away.
          if (origins.some(s => {
            const dx = s.to.x - s.from.x, dy = s.to.y - s.from.y, length = dx * dx + dy * dy;
            const t = length ? Math.max(0, Math.min(1, ((candidate.x - s.from.x) * dx + (candidate.y - s.from.y) * dy) / length)) : 0;
            return !clear(candidate, s.from) || !clear(candidate, s.to) || Math.hypot(candidate.x - s.from.x - dx * t, candidate.y - s.from.y - dy * t) < .7;
          })) continue;
          // Prefer the same side as the incoming walk and the real ball,
          // so the golfer can step up without crossing a partner at the cup.
          const cost = Math.hypot(candidate.x - segment.from.x, candidate.y - segment.from.y)
            + Math.hypot(candidate.x - incoming.x, candidate.y - incoming.y);
          if (cost >= best || !companyPath(course, segment.from, candidate, true)
            || !safeCupApproach(course, g.segments[i - 1], candidate)) continue;
          best = cost; point = candidate;
        }
        if (point) break;
      }
      slots.set(segment, { course, point });
    }
    if (point) reserved.push({ id: g.id, point, start, end });
  }
  return slots.get(wait)?.point;
}

const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
export function cupApproachBlend(segment: Segment, t: number): number {
  return smooth(1 - (1 - t) * Math.max(1, Math.hypot(segment.to.x - segment.from.x, segment.to.y - segment.from.y) / 2.8));
}
export function cupApproach(segment: Segment, point: Point, t: number): Point {
  const blend = cupApproachBlend(segment, t);
  return { x: segment.from.x + (segment.to.x - segment.from.x) * t + (point.x - segment.to.x) * blend,
    y: segment.from.y + (segment.to.y - segment.from.y) * t + (point.y - segment.to.y) * blend };
}
function safeCupApproach(course: Course, segment: Segment | undefined, point: Point): boolean {
  if (segment?.kind !== "walk") return true;
  if (segment.dur < .24) return companyPath(course, segment.from, point, true);
  let previous = segment.from;
  for (let i = 1; i <= 24; i++) {
    const p = cupApproach(segment, point, i / 24);
    if (!companyPath(course, previous, p, true)) return false;
    previous = p;
  }
  return true;
}
