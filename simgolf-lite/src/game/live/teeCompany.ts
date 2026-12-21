import { smooth, pathClearOfPoint, distance as separation } from "./companyGeometry";
import type { Course, Point } from "../models/types";
import type { GolferRenderData, LiveState, Segment } from "./types";
import { companyGround, companyPath } from "./companyGround";
import { LIVE } from "./liveConfig";

interface TeeCompanyWindow {
  flight: number;
  flightStart: number;
  address: number;
  arrival: number;
  waiting: number;
  clearing: number;
  departure: number;
  origin: Point;
  forward: Point;
  holeId: string;
}

// Itineraries are replaced when staged/replanned, so this cache cannot retain
// stale windows. Nothing is attached to a golfer or written into a live save.
const teeCompanyWindows = new WeakMap<Segment[], TeeCompanyWindow[]>();
interface TeeCompanySlots { waiting: Point; clearing: Point; onDeck: Point; onDeckPlanned: boolean; enabled: boolean }
const teeCompanySlots = new WeakMap<Segment[], { course: Course; slots: Map<number, TeeCompanySlots> }>();
function pointOnWalk(segment: Segment, t: number): Point {
  return { x: segment.from.x + (segment.to.x - segment.from.x) * t, y: segment.from.y + (segment.to.y - segment.from.y) * t };
}
// A walker joining the next tee needs room to turn into a waiting spot.
// Release the backward stagger over several strides, while joining the
// lateral walking lanes sooner. Extending both makes companions cross lanes.
// Validate the same arc that is drawn.
const joinLength = (segment: Segment, arrival: boolean, lateral = false) => arrival ? segment.holeIndex > 0 ? 4.25 : 1.5 : lateral ? 1.6 : 3.6;
function walkBlend(segment: Segment, t: number, arrival: boolean, lateral = false): number {
  const fraction = Math.min(1, joinLength(segment, arrival, lateral) / Math.max(.001, separation(segment.to, segment.from)));
  const q = Math.max(0, Math.min(1, arrival ? (t - 1 + fraction) / fraction : t / fraction));
  // Ease over the first/last 15%, keeping the longer middle at an even
  // pace. A full smoothstep rushed a long tee offset in mid-stride.
  const edge = .15, middle = 1 - edge;
  const join = q < edge ? q * q / (2 * edge * middle)
    : q > middle ? 1 - (1 - q) ** 2 / (2 * edge * middle) : (q - edge / 2) / middle;
  return arrival ? join : 1 - join;
}
function blendedWalkPoint(segment: Segment, slot: Point, t: number, arrival: boolean, p = pointOnWalk(segment, t)): Point {
  const origin = arrival ? segment.to : segment.from;
  const blend = walkBlend(segment, t, arrival);
  const offset = { x: slot.x - origin.x, y: slot.y - origin.y };
  if (arrival) return { x: p.x + offset.x * blend, y: p.y + offset.y * blend };
  const dx = segment.to.x - segment.from.x, dy = segment.to.y - segment.from.y;
  const length = Math.hypot(dx, dy) || 1, forward = { x: dx / length, y: dy / length };
  const along = offset.x * forward.x + offset.y * forward.y;
  const side = walkBlend(segment, t, false, true);
  return { x: p.x + forward.x * along * blend + (offset.x - forward.x * along) * side,
    y: p.y + forward.y * along * blend + (offset.y - forward.y * along) * side };
}
/** Test the whole curved join, not just the tee-to-slot line. A safe slot can
 * still create a diagonal shortcut across water as its walking offset fades. */
function safeWalkJoin(course: Course, segment: Segment | undefined, slot: Point, arrival: boolean): boolean {
  if (!segment || segment.kind !== "walk") return true;
  const length = separation(segment.to, segment.from);
  const span = Math.min(1, joinLength(segment, arrival) / Math.max(.001, length));
  const steps = Math.max(1, Math.ceil((Math.min(length, joinLength(segment, arrival)) + Math.hypot(slot.x - (arrival ? segment.to.x : segment.from.x), slot.y - (arrival ? segment.to.y : segment.from.y))) * 10));
  let previous = blendedWalkPoint(segment, slot, arrival ? 1 - span : 0, arrival);
  if (!companyGround(course, previous)) return false;
  for (let i = 1; i <= steps; i++) {
    const t = arrival ? 1 - span + span * i / steps : span * i / steps;
    const next = blendedWalkPoint(segment, slot, t, arrival);
    if (!companyPath(course, previous, next) || !companyPath(course, pointOnWalk(segment, t), next)) return false;
    previous = next;
  }
  return true;
}
function companyWindows(segments: Segment[]): TeeCompanyWindow[] {
  const cached = teeCompanyWindows.get(segments);
  if (cached) return cached;
  const windows: TeeCompanyWindow[] = [];
  const same = (a: Point, b: Point) => separation(a, b) < 1e-5;
  let flightStart = 0;
  for (let i = 1; i < segments.length; i++) {
    flightStart += segments[i - 1].dur;
    const flight = segments[i], address = segments[i - 1];
    if (flight.kind !== "flight" || flight.motion?.identity.shotNumber !== 1
      || flight.shot === "putt" || address.kind !== "pause" || address.concession) continue;
    const origin = flight.motion.from.point;
    const before = segments[i - 2], after = segments[i + 1];
    const waiting = before?.kind === "pause" && !before.concession && same(before.from, origin) ? i - 2 : -1;
    const clearing = after?.kind === "pause" && !after.concession && same(after.from, origin) ? i + 1 : -1;
    const arrival = (waiting >= 0 ? waiting : i - 1) - 1;
    const departure = clearing >= 0 ? clearing + 1 : i + 1;
    const dx = flight.to.x - origin.x, dy = flight.to.y - origin.y, length = Math.hypot(dx, dy);
    if (length < 1e-5) continue;
    windows.push({ flight: i, flightStart, address: i - 1,
      arrival: segments[arrival]?.kind === "walk" && same(segments[arrival].to, origin) ? arrival : -1,
      waiting, clearing,
      departure: segments[departure]?.kind === "walk" && same(segments[departure].from, origin) ? departure : -1,
      origin, forward: { x: dx / length, y: dy / length },
      holeId: flight.holeId ?? String(flight.holeIndex) });
  }
  teeCompanyWindows.set(segments, windows);
  return windows;
}

/** Booked places to keep clear when setting down a bag at this tee. */
export function teePlaces(course: Course, segments: Segment[], flight: number): Point[] {
  const cache = teeCompanySlots.get(segments);
  const slots = cache?.course === course && cache.slots.get(flight);
  return slots && slots.enabled ? [slots.waiting, slots.clearing, slots.onDeck] : [];
}

/** Stage bodies beside the actual booked tee; the ball and itinerary retain
 * sole authority over contact, scoring, travel time and pace. */
export function applyTeeCompany(state: LiveState, out: GolferRenderData[], course?: Course): void {
  for (const render of out) render.teeCompany = undefined;
  // Without terrain, avoid inventing safe standing ground (legacy callers).
  if (!course) return;
  const records = state.golfers.flatMap((golfer, index) => {
    if (!golfer.groupId || golfer.finished) return [];
    const window = companyWindows(golfer.segments).find(w => golfer.segIndex >= (w.arrival >= 0 ? w.arrival : w.waiting >= 0 ? w.waiting : w.address)
      && golfer.segIndex <= (w.departure >= 0 ? w.departure : w.clearing >= 0 ? w.clearing : w.flight));
    return window ? [{ golfer, render: out[index], window }] : [];
  });
  if (!records.length) return;
  // Include all booked tee origins for a hole, including split sets, in the
  // exclusion area. A companion must never stand on another player's ball.
  const activeHoles = new Set(records.map(r => JSON.stringify([r.golfer.courseId, r.window.holeId])));
  const origins = state.golfers.flatMap(g => companyWindows(g.segments)
    .filter(w => activeHoles.has(JSON.stringify([g.courseId, w.holeId])))
    .map(w => w.origin));
  const reservations: Point[] = [];
  // Score the whole release in both isometric projections. Standing slots
  // alone miss the moment diagonal walkers merge into their fairway lanes.
  const departures: { window: TeeCompanyWindow; segment: Segment; clearing: Point }[] = [];
  const departureOverlap = (segment: Segment, slot: Point, peer: typeof departures[number]) => {
    let score = 0;
    for (let stride = 0; stride <= 3.6; stride += .3) {
      const a = blendedWalkPoint(segment, slot, Math.min(1, stride / Math.max(.001, separation(segment.from, segment.to))), false);
      const b = blendedWalkPoint(peer.segment, peer.clearing, Math.min(1, stride / Math.max(.001, separation(peer.segment.from, peer.segment.to))), false);
      const x = Math.abs(a.x - b.x + a.y - b.y), y = Math.abs(a.x - b.x - a.y + b.y);
      score += Math.max(0, 26 - x * 32) * Math.max(0, 39 - y * 16)
        + Math.max(0, 26 - y * 32) * Math.max(0, 39 - x * 16);
    }
    return score;
  };
  const layouts = records.map(record => {
    const { golfer, window } = record;
    let cache = teeCompanySlots.get(golfer.segments);
    if (cache?.course !== course) {
      cache = { course, slots: new Map() };
      teeCompanySlots.set(golfer.segments, cache);
    }
    const cached = cache.slots.get(window.flight);
    if (cached) {
      if (cached.enabled) {
        if (window.waiting >= 0) reservations.push(cached.waiting);
        if (window.clearing >= 0) {
          reservations.push(cached.clearing);
          if (window.departure >= 0) departures.push({ window, segment: golfer.segments[window.departure], clearing: cached.clearing });
        }
      }
      return { ...record, ...cached };
    }
    // Split tees and different walking speeds change the order of play.
    // Position the next player by staged turn, independent of booking ID.
    const start = (segments: Segment[]) => companyWindows(segments).find(w => w.holeId === window.holeId)?.flightStart ?? Infinity;
    const cohort = state.golfers.filter(g => g.groupId === golfer.groupId && g.courseId === golfer.courseId)
      .sort((a, b) => start(a.segments) - start(b.segments) || a.id - b.id);
    if (cohort.length < 2) return { ...record, waiting: window.origin, clearing: window.origin, onDeck: window.origin, onDeckPlanned: false, enabled: false };
    const rank = cohort.findIndex(g => g.id === golfer.id);
    const f = window.forward, side = { x: -f.y, y: f.x };
    const slot = (sign: number) => {
      // A staggered fan reads as separate silhouettes at quarter-turn camera
      // angles. Cleared players fan from back to side, leaving the next
      // hitter's short route out clear of everyone who has already played.
      const waitingFan = [[.6, 1.15], [.8, 1.7], [2.25, .35], [1.8, 1.65]];
      const clearingFan = [[2, .55], [1.45, 1.65], [.35, 2.25], [1.7, 1.8]];
      const [preferredBack, preferredSide] = (sign > 0 ? waitingFan : clearingFan)[rank % 4];
      // A forward tee can sit directly across the preferred line. Try a
      // shorter side step before sending the player farther back.
      const hole = course.holes[golfer.segments[window.flight].holeIndex];
      const hx = hole?.green ? hole.green.x - window.origin.x : 0, hy = hole?.green ? hole.green.y - window.origin.y : 0;
      // Earlier hitters have a full following turn to settle. Preserve the
      // familiar clear fan for the final handoff before the group departs.
      const diagonal = rank < cohort.length - 2 && sign < 0 && window.departure >= 0 && Math.abs(hx * hy) / Math.max(.001, hx * hx + hy * hy) > .2;
      const peers = departures.filter(p => p.window.holeId === window.holeId);
      let best: Point | null = null, bestScore = Infinity;
      // Compact and slightly forward side steps fit a narrow diagonal tee
      // without forcing every cleared player into the same backward fan.
      const options = diagonal ? [[.5, .9], [.9, 1.6], [1.6, .9], [1.6, 1.6],
        [2.2, .6], [.6, 2.2], [2.2, 1.2], [1.2, 2.2], [.3, 1.8], [.3, 1.1],
        [1.2, .4], [2.4, .3], [.4, 2.4], [-.3, 1.2], [-.3, 1.8]] : [];
      for (const [back, across] of [[preferredBack, preferredSide], ...options, [.18, 1.12],
        [.4, 2.14], [1.15, .48], [preferredBack + .7, preferredSide], [preferredBack + 1.4, preferredSide],
        // On a banked tee the back edge can be entirely blocked. Try
        // the open side, keeping at least a tile clear of the shot line.
        [-.35, 1.2], [-.55, 2.1], [-.9, 1.5], [-1.25, 2.15], [-1.25, 1.1]]) {
        for (const direction of [sign, -sign]) {
          const candidate = { x: window.origin.x - f.x * back + side.x * direction * across,
            y: window.origin.y - f.y * back + side.y * direction * across };
          if (origins.some(origin => separation(origin, candidate) < .8)
            || reservations.some(p => separation(p, candidate) < .82)
            || origins.some(origin => separation(origin, window.origin) > 1e-5
              && !pathClearOfPoint(window.origin, candidate, origin, .8))
            || !companyPath(course, window.origin, candidate)
            || !safeWalkJoin(course, golfer.segments[sign > 0 ? window.arrival : window.departure], candidate, sign > 0)) continue;
          if (!diagonal) { reservations.push(candidate); return candidate; }
          const score = peers.reduce((sum, peer) => sum + departureOverlap(golfer.segments[window.departure], candidate, peer), 0);
          if (score < bestScore) { best = candidate; bestScore = score; }
        }
      }
      if (best) {
        reservations.push(best);
        departures.push({ window, segment: golfer.segments[window.departure], clearing: best });
      }
      return best;
    };
    const waiting = window.waiting >= 0 ? slot(1) : window.origin;
    const clearing = window.clearing >= 0 ? slot(-1) : window.origin;
    // A narrow/unsafe site keeps its existing authoritative pose rather than
    // putting a person in a pond, building, tree or off the estate.
    const slots = { waiting: waiting ?? window.origin, clearing: clearing ?? window.origin,
      onDeck: waiting ?? window.origin, onDeckPlanned: false, enabled: !!waiting && !!clearing };
    cache.slots.set(window.flight, slots);
    return { ...record, ...slots };
  });
  // Plan on-deck only after every slot is reserved. Earlier partners have
  // moved to their clear slots by this turn; later partners are still waiting.
  for (const layout of layouts) {
    const { golfer, window, waiting, enabled } = layout;
    if (!enabled || window.waiting < 0 || layout.onDeckPlanned) continue;
    const side = { x: -window.forward.y, y: window.forward.x };
    const direction = Math.sign((waiting.x - window.origin.x) * side.x + (waiting.y - window.origin.y) * side.y);
    const occupied = layouts.flatMap(other => {
      if (!other.enabled || other.golfer.id === golfer.id) return [];
      if (other.golfer.groupId === golfer.groupId && other.golfer.courseId === golfer.courseId && other.window.holeId === window.holeId) {
        return other.window.flightStart < window.flightStart ? other.window.clearing >= 0 ? [other.clearing] : []
          : other.window.waiting >= 0 ? [other.waiting] : [];
      }
      return [other.waiting, other.clearing];
    });
    const safe = (from: Point, to: Point) => companyPath(course, from, to)
      && origins.every(origin => separation(origin, window.origin) < 1e-5 || pathClearOfPoint(from, to, origin, .8))
      && occupied.every(p => pathClearOfPoint(from, to, p, .65));
    for (const [back, lateral] of [[.15, 1.1], [.4, 1.1], [.15, .85], [.6, .9]]) {
      const nearby = { x: window.origin.x - window.forward.x * back + side.x * direction * lateral,
        y: window.origin.y - window.forward.y * back + side.y * direction * lateral };
      if (!safe(waiting, nearby) || !safe(nearby, window.origin)) continue;
      layout.onDeck = nearby;
      break;
    }
    layout.onDeckPlanned = true;
    const cached = teeCompanySlots.get(golfer.segments)?.slots.get(window.flight);
    if (cached) { cached.onDeck = layout.onDeck; cached.onDeckPlanned = true; }
  }
  for (const { golfer, render, window, waiting, clearing, onDeck, enabled } of layouts) {
    if (!enabled) continue;
    const segment = golfer.segments[golfer.segIndex];
    const t = segment.dur > 0 ? Math.max(0, Math.min(1, golfer.segElapsed / segment.dur)) : 1;
    let from: Point | undefined, to: Point | undefined, progress = 0;
    let role: NonNullable<GolferRenderData["teeCompany"]>["role"] = "waiting";
    let addressT: number | undefined;
    if (golfer.segIndex === window.arrival && window.waiting >= 0) {
      // Redirect the last approach leg to its own slot, continuously at both
      // ends. The authoritative walk still finishes at the booked tee.
      if (walkBlend(segment, t, true) === 0) continue;
      from = { x: render.x, y: render.y };
      const walker = render.arrival?.entrance ? from : golfer.pos;
      to = { x: walker.x + waiting.x - window.origin.x, y: walker.y + waiting.y - window.origin.y };
      progress = walkBlend(segment, t, true); role = "approaching";
    } else if (golfer.segIndex === window.waiting) {
      const approach = Math.min(segment.dur * .45, Math.max(.2, separation(onDeck, waiting) * LIVE.pace.walkPerTile));
      from = waiting; to = onDeck;
      progress = smooth((golfer.segElapsed - segment.dur + approach) / approach);
      role = progress > 0 ? "approaching" : "waiting";
    } else if (golfer.segIndex === window.address && window.waiting >= 0) {
      // The staged flight ends exactly when this address begins. Let the
      // previous hitter clear first, then walk in; contact stays on its real
      // clock and the remaining sprite windup starts only once planted.
      // A short setup still needs time to walk from the on-deck spot.
      // Budget the clearance and actual step, leaving at least 30% planted.
      const stepIn = .11 + separation(onDeck, window.origin) * LIVE.pace.walkPerTile;
      const handoff = Math.min(.4, segment.dur * .7, Math.max(segment.dur * .4, stepIn));
      const hold = Math.min(.11, handoff * .4);
      from = onDeck; to = window.origin;
      progress = smooth((golfer.segElapsed - hold) / (handoff - hold));
      role = golfer.segElapsed < handoff ? "approaching" : "addressing";
      addressT = Math.max(0, (golfer.segElapsed - handoff) / (segment.dur - handoff));
    } else if (golfer.segIndex === window.clearing) {
      from = window.origin; to = clearing;
      const duration = Math.max(.11, separation(clearing, window.origin) * LIVE.pace.walkPerTile);
      progress = smooth(golfer.segElapsed / Math.min(duration, segment.dur)); role = "clearing";
    } else if (golfer.segIndex === window.departure && window.clearing >= 0) {
      if (walkBlend(segment, t, false) === 0) continue;
      const point = blendedWalkPoint(segment, clearing, t, false, golfer.pos);
      const lane = 1 - walkBlend(segment, t, false, true);
      from = point;
      to = { x: point.x + (render.x - golfer.pos.x) * lane, y: point.y + (render.y - golfer.pos.y) * lane };
      progress = 1; role = "clearing";
    }
    if (!from || !to) continue;
    render.x = from.x + (to.x - from.x) * progress;
    render.y = from.y + (to.y - from.y) * progress;
    if (segment.kind === "walk" && !companyPath(course, golfer.pos, { x: render.x, y: render.y })) {
      // A separate walker lane may add another offset. Use the prevalidated
      // curve when combining the two would cut a corner onto unsafe ground.
      const point = blendedWalkPoint(segment, golfer.segIndex === window.arrival ? waiting : clearing, t, golfer.segIndex === window.arrival);
      render.x = point.x; render.y = point.y;
    }
    const moving = role !== "addressing" && (segment.kind === "walk"
      ? separation(segment.to, segment.from) > 1e-5
      : separation(to, from) > 1e-5 && progress > 0 && progress < 1);
    render.teeCompany = { role, moving, addressT };
    if (moving) {
      // Actual walks keep their forward travel as the lateral lane blends.
      const dx = to.x - from.x + (segment.kind === "walk" ? segment.to.x - segment.from.x : 0);
      const dy = to.y - from.y + (segment.kind === "walk" ? segment.to.y - segment.from.y : 0);
      const distance = Math.hypot(dx, dy);
      if (distance < 1e-5) continue;
      render.dirX = dx / distance; render.dirY = dy / distance;
    }
  }
}
