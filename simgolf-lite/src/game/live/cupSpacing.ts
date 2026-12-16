import type { Course, Point } from "../models/types";
import type { Golfer, Segment } from "./types";
import { companyPath } from "./companyGround";

// Only an extra staged wait, never a real address or a concession.
export function stagedCupPutt(g: Golfer, index: number): Segment | undefined {
  const wait = g.segments[index], address = g.segments[index + 1], putt = g.segments[index + 2];
  if (wait?.kind !== "pause" || wait.concession || wait.dur < .45 || address?.kind !== "pause"
    || address.concession || putt?.kind !== "flight" || putt.motion?.identity.club !== "Putter"
    || putt.holeIndex !== wait.holeIndex || Math.hypot(putt.from.x - wait.from.x, putt.from.y - wait.from.y) > .01
    || Math.hypot(putt.to.x - wait.from.x, putt.to.y - wait.from.y) > .85) return;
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
export function cupWaitingSlot(golfers: readonly Golfer[], golfer: Golfer, course: Course): Point | undefined {
  const wait = golfer.segments[golfer.segIndex];
  const cached = slots.get(wait);
  if (cached?.course === course) return cached.point;
  const putt = stagedCupPutt(golfer, golfer.segIndex)!;
  const members = golfers.filter(g => g.groupId && g.courseId === golfer.courseId).slice().sort((a, b) => a.id - b.id);
  const origins = members.flatMap(g => g.segments.filter(s => s.kind === "flight"
    && s.holeIndex === putt.holeIndex && s.motion?.identity.club === "Putter"
    && Math.hypot(s.to.x - putt.to.x, s.to.y - putt.to.y) < 3));
  const reserved: { id: number; point: Point }[] = [];
  for (const g of members) for (let i = 0; i < g.segments.length; i++) {
    const stroke = stagedCupPutt(g, i);
    if (!stroke || stroke.holeIndex !== putt.holeIndex || Math.hypot(stroke.to.x - putt.to.x, stroke.to.y - putt.to.y) > 1.7) continue;
    const segment = g.segments[i], known = slots.get(segment);
    let point = known?.course === course ? known.point : undefined;
    if (known?.course !== course) {
      for (const radius of [1.85, 2.4]) {
        for (let lane = 0; lane < 16; lane++) {
          const angle = (lane / 8 + g.id / 2) * Math.PI + .12;
          const candidate = { x: stroke.to.x + Math.cos(angle) * radius, y: stroke.to.y + Math.sin(angle) * radius };
          if (!clear(candidate, stroke.to) || reserved.some(r => r.id !== g.id && !clear(candidate, r.point))
            || !companyPath(course, segment.from, candidate, true)) continue;
          // A spectator must leave the real putt's approach and ball corridor
          // clear, including an earlier partner whose ball is farther away.
          if (origins.some(s => {
            const dx = s.to.x - s.from.x, dy = s.to.y - s.from.y, length = dx * dx + dy * dy;
            const t = length ? Math.max(0, Math.min(1, ((candidate.x - s.from.x) * dx + (candidate.y - s.from.y) * dy) / length)) : 0;
            return !clear(candidate, s.from) || Math.hypot(candidate.x - s.from.x - dx * t, candidate.y - s.from.y - dy * t) < .7;
          })) continue;
          point = candidate;
          break;
        }
        if (point) break;
      }
      slots.set(segment, { course, point });
    }
    if (point) reserved.push({ id: g.id, point });
  }
  return slots.get(wait)?.point;
}
