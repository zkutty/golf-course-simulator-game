import { FIXED_GAME_STEP_MINUTES } from "./clock";
import { smooth, pathClearOfPoint, distance as separation } from "./companyGeometry";
import type { Course, Point } from "../models/types";
import type { Golfer, Segment } from "./types";
import { companyGround, companyPath } from "./companyGround";

// Only an extra staged wait, never a real address or a concession.
// A short chip beside the cup needs the same sideline as a putter.
export function stagedCupPutt(g: Golfer, index: number): Segment | undefined {
  const wait = g.segments[index], address = g.segments[index + 1], putt = g.segments[index + 2];
  const approach = g.segments[index - 1];
  const minimum = approach?.kind === "walk" && approach.dur >= .24 ? .24 : .3;
  if (wait?.kind !== "pause" || wait.concession || wait.dur < minimum || address?.kind !== "pause"
    || address.concession || putt?.kind !== "flight" || !["Putter", "Chip"].includes(putt.motion?.identity.club ?? "")
    || putt.holeIndex !== wait.holeIndex || separation(putt.from, wait.from) > .01
    || separation(putt.to, wait.from) > (putt.motion?.identity.club === "Chip" ? 4 : 2.5)) return;
  return putt;
}

// The two axis pairs cover every cardinal isometric view. Keep overlap below
// 12% of the 26x39 sprite frame, including partners directly behind the cup.
function clear(a: Point, b: Point): boolean {
  const x = Math.abs(a.x - b.x - a.y + b.y), y = Math.abs(a.x - b.x + a.y - b.y);
  return Math.max(0, 26 - x * 32) * Math.max(0, 39 - y * 16) < 26 * 39 * .12
    && Math.max(0, 26 - y * 32) * Math.max(0, 39 - x * 16) < 26 * 39 * .12;
}
// Round the final corner close to the booked turn. Starting sooner can
// cut across the next putter while partners are still level on approach.
export const CUP_TURN_TIME = .25;
export function cupTurnBlend(remaining: number): number {
  return smooth(1 - remaining / CUP_TURN_TIME);
}
// Share the booked return pace between slot scoring and its rendered trip.
export function cupReturnTime(distance: number): number {
  return Math.max(.17, distance * .11);
}
// A local step back stays walking until address, so it does not linger
// beside the preceding putter. Longer returns retain their gentler stop.
export function cupReturnBlend(t: number, distance: number): number {
  return t * (2 - t - (distance <= 2 ? 1 : 2) * (1 - t) ** 6);
}
type WaitingSpot = Point & { afterArrival?: boolean; lead?: number; bookedJoin?: Point };
const slots = new WeakMap<Segment, { course: Course; point?: WaitingSpot }>();

/** Reserve the whole itinerary together, independent of render order, arrivals
 * or earlier finishers. Cache only presentation data; saves stay authoritative. */
export function cupWaitingSlot(golfers: readonly Golfer[], golfer: Golfer, course: Course, index = golfer.segIndex): WaitingSpot | undefined {
  const wait = golfer.segments[index];
  const cached = slots.get(wait);
  if (cached?.course === course) return cached.point;
  const putt = stagedCupPutt(golfer, index);
  if (!putt) return;
  const green = course.holes[putt.holeIndex]?.green;
  if (!green || separation(putt.to, green) > 2.5) return;
  // Adjacent greens share waiting space. Use the connected set of nearby
  // cups so either group can request its slots first with the same result.
  const nearbyHoles = new Set([putt.holeIndex]);
  for (const index of nearbyHoles) {
    const cup = course.holes[index].green!;
    for (const [otherIndex, hole] of course.holes.entries()) {
      if (hole.green && separation(cup, hole.green) <= 5.8) nearbyHoles.add(otherIndex);
    }
  }
  const members = golfers.filter(g => g.groupId && g.courseId === golfer.courseId);
  // Both reservations use the same booked clock, including group delays.
  const waits: { g: Golfer; i: number; segment: Segment; stroke: Segment; start: number; end: number }[] = [];
  const travel: { g: Golfer; segment: Segment; start: number; end: number }[] = [];
  const origins = members.flatMap(g => {
    let time = g.groupStartedAt ?? 0;
    return g.segments.flatMap((s, i) => {
      const start = time - (g.segments[i - 1]?.kind === "pause" ? g.segments[i - 1].dur : 0);
      time += s.dur;
      if (!nearbyHoles.has(s.holeIndex)) return [];
      if (s.kind === "walk") travel.push({ g, segment: s, start: time - s.dur, end: time });
      const stroke = stagedCupPutt(g, i);
      const cup = stroke && course.holes[stroke.holeIndex]?.green;
      if (stroke && cup && separation(stroke.to, cup) <= 2.5) {
        waits.push({ g, i, segment: s, stroke, start: time - s.dur - .45, end: time });
      }
      return s.kind === "flight" ? [{ segment: s, start, end: time,
        path: s.motion?.groundPath ?? [{ point: s.from, time: 0 }, { point: s.to, time: 1 }] }] : [];
    });
  });
  // A booked partner is already walking back to address during the
  // final part of the wait. Use the same return curve as the renderer.
  const reserved: { id: number; point: WaitingSpot; start: number; end: number; segment: Segment }[] = [];
  const returningPartner = (r: typeof reserved[number], time: number, body: Point) => {
    const { from, dur } = r.segment;
    const distance = separation(from, r.point);
    const step = r.point.afterArrival ? Math.min(Math.max(.24, distance * .14), dur / 2)
      : Math.min(dur, cupReturnTime(distance));
    const t = (r.end - time) / step;
    if (t < 0 || t > 1) return false;
    const amount = r.point.afterArrival ? smooth(t) : cupReturnBlend(t, distance);
    return !clear(body, { x: from.x + (r.point.x - from.x) * amount, y: from.y + (r.point.y - from.y) * amount });
  };
  waits.sort((a, b) => a.start - b.start || a.g.id - b.g.id);
  // Reserve by arrival so later partners use the remaining safe fringe.
  for (const { g, i, segment, stroke, start, end } of waits) {
    const known = slots.get(segment);
    let point = known?.course === course ? known.point : undefined;
    if (known?.course !== course) {
      const approach = g.segments[i - 1];
      const incoming = approach?.from ?? segment.from;
      // Some retained lies sit inside a tree margin while the booked walk
      // stops just outside it. Keep that original final gap, and use only
      // the safe endpoint for the extra sideline trip.
      const bookedJoin = approach?.kind === "walk" && separation(approach.to, segment.from) <= .6
        && !companyGround(course, segment.from, true) && companyGround(course, approach.to, true)
        ? approach.to : undefined;
      // Longer incoming walks have room to choose a clear shoulder early.
      // Keep short retrievals local so an alternate slot cannot force a sharp turn.
      const crossingCost = approach?.kind === "walk" && approach.dur >= .7 ? 20 : 4;
      let best = Infinity, fallbackCost = Infinity;
      let fallback: WaitingSpot | undefined;
      for (const lanes of [32, 64, 128]) {
        for (const radius of [1.55, 1.95, 2.4, 2.8, 3.2, 3.6]) {
          if (lanes === 32 && radius > 2.8) break;
          // Only new angles need testing on a finer pass.
          const refine = lanes === 128 || lanes === 64 && radius <= 2.8;
          for (let lane = refine ? 1 : 0; lane < lanes; lane += refine ? 2 : 1) {
            const angle = (lane * 2 / lanes + g.id / 2) * Math.PI + .12;
            const candidate = { x: stroke.to.x + Math.cos(angle) * radius, y: stroke.to.y + Math.sin(angle) * radius };
            const distance = separation(candidate, segment.from);
            // Bound the final sideways detour so a clear slot cannot require a rush.
            if (approach?.kind === "walk" && distance > 3) continue;
            // The last leg back to the ball is time-limited by address.
            // Give it more weight than the walk into the waiting spot.
            let cost = 2 * distance + separation(candidate, incoming);
            if (cost >= best) continue;
            if (!clear(candidate, stroke.to) || !companyPath(course, bookedJoin ?? segment.from, candidate, true)) continue;
            const afterArrival = !!bookedJoin || !safeCupApproach(course, g.segments[i - 1], candidate);
            if (afterArrival && (segment.dur < .7 || distance > 2)) continue;
            const candidateStart = start + (afterArrival ? .45 : 0);
            // A fringe chip can require a wider approach than a tap-in. Keep
            // that extra trip clear of a partner already addressing their ball.
            if (!afterArrival && approach?.kind === "walk" && separation(stroke.to, segment.from) > 2.5) {
              let blocked = false;
              for (let sample = 1; sample <= 24 && !blocked; sample++) {
                const t = sample / 24, time = start + .45 - approach.dur * (1 - t);
                const body = cupApproach(approach, candidate, t);
                blocked = origins.some(origin => origin.start <= time && origin.end >= time
                  && !clear(body, origin.segment.from));
              }
              if (blocked) continue;
            }
            if (reserved.some(r => r.id !== g.id && r.start <= end
              && candidateStart <= r.end && !clear(candidate, r.point))) continue;
            // A spectator must leave the real putt's approach and ball corridor
            // clear, including an earlier partner whose ball is farther away.
            const occupiedFrom = candidateStart + (afterArrival ? Math.max(.24, distance * .14) : 0);
            if (origins.some(origin => {
              if (origin.start > end + .001 || origin.end < candidateStart) return false;
              const s = origin.segment;
              if (!clear(candidate, s.from)) return true;
              return origin.path.some((sample, j, path) => {
                const next = path[j + 1] ?? sample;
                // A finished roll vertex no longer occupies the waiting lane.
                const shotStart = origin.end - s.dur;
                if (shotStart + next.time * s.dur < occupiedFrom || shotStart + sample.time * s.dur > end) return false;
                const from = sample.point, to = next.point;
                return !pathClearOfPoint(from, to, candidate, .7);
              });
            })) continue;
            // Reserve the trip as well as its endpoint. A clear shoulder can
            // still send the returning partner across the previous putter.
            // Score the whole scheduled approach and return, so constrained
            // greens retain a safe fallback without changing booked time.
            const returnStep = Math.min(segment.dur, cupReturnTime(distance));
            // A free spot can still sit on the route of a partner walking
            // by during the wait. Score only the part of that walk that
            // overlaps the stationary interval, before the step back.
            if (travel.some(w => {
              const first = Math.max(occupiedFrom, w.start);
              const last = Math.min(end - returnStep, w.end);
              if (w.g === g || last <= first) return false;
              const { from, to, dur } = w.segment;
              const at = (time: number) => {
                const t = (time - w.start) / dur;
                return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
              };
              return !pathClearOfPoint(at(first), at(last), candidate, .7);
            })) cost += 1;
            for (let sample = 1; sample <= 16; sample++) {
              const t = sample / 16;
              const amount = cupReturnBlend(t, distance);
              const body = { x: segment.from.x + (candidate.x - segment.from.x) * amount,
                y: segment.from.y + (candidate.y - segment.from.y) * amount };
              const time = end - returnStep * t;
              if (origins.some(o => o.segment !== stroke
                && o.start <= time && o.end >= time && !clear(body, o.segment.from))) cost += crossingCost;
              if (reserved.some(r => r.id !== g.id && r.start <= time && r.end >= time
                && !clear(body, r.point))) cost += 4;
              if (afterArrival) {
                const body = { x: segment.from.x + (candidate.x - segment.from.x) * smooth(t),
                  y: segment.from.y + (candidate.y - segment.from.y) * smooth(t) };
                const time = candidateStart + Math.min(Math.max(.24, distance * .14), segment.dur / 2) * t;
                if (origins.some(o => o.segment !== stroke
                  && o.start <= time && o.end >= time && !clear(body, o.segment.from))) cost += crossingCost;
                if (reserved.some(r => r.id !== g.id && r.start <= time && r.end >= time
                  && !clear(body, r.point))) cost += 4;
              }
              // A retrieval shorter than one simulation step can start and
              // end between samples. Check the stride that continues into
              // the wait against a partner stepping back to address.
              if (!afterArrival && approach?.kind === "walk" && approach.dur < FIXED_GAME_STEP_MINUTES) {
                const carry = Math.min(segment.dur + approach.dur - .21,
                  Math.max(.24, separation(candidate, approach.from) * .1));
                if (carry > approach.dur && companyPath(course, approach.from, candidate, true)) {
                  const elapsed = approach.dur + (carry - approach.dur) * t;
                  const stride = elapsed / carry, amount = stride * (1.5 - .5 * stride * stride);
                  const body = { x: approach.from.x + (candidate.x - approach.from.x) * amount,
                    y: approach.from.y + (candidate.y - approach.from.y) * amount };
                  const time = start + .45 + elapsed - approach.dur;
                  if (reserved.some(r => r.id !== g.id && returningPartner(r, time, body))) cost += 2;
                }
              }
              if (!afterArrival && approach?.kind === "walk") {
                const time = start + .45 - approach.dur * (1 - t);
                const body = cupApproach(approach, candidate, t);
                if (origins.some(o => o.segment !== stroke
                  && o.start <= time && o.end >= time && !clear(body, o.segment.from))) cost += crossingCost;
                if (reserved.some(r => r.id !== g.id && r.start <= time && r.end >= time
                  && !clear(body, r.point))) cost += 4;
                if (travel.some(w => {
                  if (w.g === g || time < w.start || time > w.end) return false;
                  const t = (time - w.start) / w.segment.dur;
                  const partner = { x: w.segment.from.x + (w.segment.to.x - w.segment.from.x) * t,
                    y: w.segment.from.y + (w.segment.to.y - w.segment.from.y) * t };
                  // A long shared approach carries its existing outside lanes.
                  // Leave those lanes room as the partners merge into slots.
                  return approach.dur >= 1.2
                    ? separation(body, partner) < 1.6 : !clear(body, partner);
                })) cost += 4;
              }
            }
            if (cost >= best) continue;
            // Prefer the same side as the incoming walk and the real ball,
            // so the golfer can step up without crossing a partner at the cup.
            if (!afterArrival) {
              best = cost; point = candidate;
            } else if (!point && cost < fallbackCost) {
              // A tree or deep rough may block the shortcut. Only step out
              // from the ball if the wait allows a short round trip on turf.
              fallbackCost = cost; fallback = { ...candidate, afterArrival: true, ...(bookedJoin ? { bookedJoin } : {}) };
            }
          }
          // Check farther rings unless the whole detour is already short.
          if (point && best < 2) break;
        }
        // A coarse clear endpoint can still leave a crowded return. Compare
        // the intermediate angles once before accepting that reservation.
        if ((lanes >= 64 || separation(stroke.to, segment.from) > 2.5) && (point || fallback)) break;
      }
      point ??= fallback;
      // When two short legs meet beside a partner's address, round the corner
      // toward the reserved spot before walking through the active putter.
      const incomingLeg = g.segments[i - 2], turn = g.segments[i - 1];
      if (point && !point.afterArrival && incomingLeg?.kind === "walk" && turn?.kind === "walk"
        && turn.dur < .6 && incomingLeg.dur > CUP_TURN_TIME && incomingLeg.holeIndex === segment.holeIndex
        && separation(incomingLeg.to, turn.from) < .05 && separation(turn.from, point) < 5
        && origins.some(o => o.segment.shot === "putt" && o.start <= start + .45 && o.end >= start - turn.dur
          && separation(o.segment.from, turn.from) < 1.45)) {
        const lead = Math.min(.7, 1.24 / Math.max(.1, separation(point, turn.from)));
        const corner = { ...point, lead };
        let clearLead = true;
        for (let sample = 0; sample <= 24 && clearLead; sample++) {
          const remaining = CUP_TURN_TIME * sample / 24;
          const t = 1 - remaining / incomingLeg.dur;
          const from = { x: incomingLeg.from.x + (incomingLeg.to.x - incomingLeg.from.x) * t,
            y: incomingLeg.from.y + (incomingLeg.to.y - incomingLeg.from.y) * t };
          const weight = lead * cupTurnBlend(remaining);
          const to = { x: from.x + (point.x - from.x) * weight, y: from.y + (point.y - from.y) * weight };
          clearLead = companyPath(course, from, to, true);
        }
        if (clearLead && companyPath(course, turn.from, point, true) && safeCupApproach(course, turn, corner)) point = corner;
      }
      slots.set(segment, { course, point });
    }
    if (point) reserved.push({ id: g.id, point, start: start + (point.afterArrival ? .45 : 0), end, segment });
  }
  return slots.get(wait)?.point;
}

export function cupApproachBlend(segment: Segment, t: number): number {
  const length = separation(segment.to, segment.from);
  // Keep a short retrieval moving into its shoulder from the first stride.
  // Longer approaches open the lane before reaching a partner at address.
  if (length < 4) return t * (1 + t * (1 - t));
  return smooth(1 - (1 - t) * Math.max(1, length / 4));
}
export function cupApproach(segment: Segment, point: WaitingSpot, t: number): Point {
  const blend = cupApproachBlend(segment, t);
  const x = segment.from.x + (segment.to.x - segment.from.x) * t + (point.x - segment.to.x) * blend;
  const y = segment.from.y + (segment.to.y - segment.from.y) * t + (point.y - segment.to.y) * blend;
  const weight = (point.lead ?? 0) * (1 - smooth(t));
  return { x: x + (point.x - x) * weight, y: y + (point.y - y) * weight };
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
