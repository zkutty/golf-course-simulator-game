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
const smooth = (value: number) => { const t = Math.max(0, Math.min(1, value)); return t * t * (3 - 2 * t); };
function pointOnWalk(segment: Segment, t: number): Point {
  return { x: segment.from.x + (segment.to.x - segment.from.x) * t, y: segment.from.y + (segment.to.y - segment.from.y) * t };
}
// A walker joining the next tee needs room to turn into a waiting spot.
// Sample the same extended arc when validating obstacles and when drawing.
const joinLength = (segment: Segment, arrival: boolean) => arrival && segment.holeIndex > 0 ? 4.25 : 1.5;
function walkBlend(segment: Segment, t: number, arrival: boolean): number {
  const fraction = Math.min(1, joinLength(segment, arrival) / Math.max(.001, Math.hypot(segment.to.x - segment.from.x, segment.to.y - segment.from.y)));
  return arrival ? smooth((t - 1 + fraction) / fraction) : 1 - smooth(t / fraction);
}
function blendedWalkPoint(segment: Segment, slot: Point, t: number, arrival: boolean): Point {
  const p = pointOnWalk(segment, t), origin = arrival ? segment.to : segment.from;
  const blend = walkBlend(segment, t, arrival);
  return { x: p.x + (slot.x - origin.x) * blend, y: p.y + (slot.y - origin.y) * blend };
}
/** Test the whole curved join, not just the tee-to-slot line. A safe slot can
 * still create a diagonal shortcut across water as its walking offset fades. */
function safeWalkJoin(course: Course, segment: Segment | undefined, slot: Point, arrival: boolean): boolean {
  if (!segment || segment.kind !== "walk") return true;
  const length = Math.hypot(segment.to.x - segment.from.x, segment.to.y - segment.from.y);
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
function pathClearOfPoint(from: Point, to: Point, point: Point, clearance: number): boolean {
  const dx = to.x - from.x, dy = to.y - from.y, lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared > 0 ? Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared)) : 0;
  return Math.hypot(from.x + dx * t - point.x, from.y + dy * t - point.y) >= clearance;
}
function companyWindows(segments: Segment[]): TeeCompanyWindow[] {
  const cached = teeCompanyWindows.get(segments);
  if (cached) return cached;
  const windows: TeeCompanyWindow[] = [];
  const same = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-5;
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
        if (window.clearing >= 0) reservations.push(cached.clearing);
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
      for (const [back, across] of [[preferredBack, preferredSide], [.18, 1.12],
        [.4, 2.14], [1.15, .48], [preferredBack + .7, preferredSide], [preferredBack + 1.4, preferredSide]]) {
        for (const direction of [sign, -sign]) {
          const candidate = { x: window.origin.x - f.x * back + side.x * direction * across,
            y: window.origin.y - f.y * back + side.y * direction * across };
          if (origins.some(origin => Math.hypot(origin.x - candidate.x, origin.y - candidate.y) < .8)
            || reservations.some(p => Math.hypot(p.x - candidate.x, p.y - candidate.y) < .82)
            || origins.some(origin => Math.hypot(origin.x - window.origin.x, origin.y - window.origin.y) > 1e-5
              && !pathClearOfPoint(window.origin, candidate, origin, .8))
            || !companyPath(course, window.origin, candidate)
            || !safeWalkJoin(course, golfer.segments[sign > 0 ? window.arrival : window.departure], candidate, sign > 0)) continue;
          reservations.push(candidate);
          return candidate;
        }
      }
      return null;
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
      && origins.every(origin => Math.hypot(origin.x - window.origin.x, origin.y - window.origin.y) < 1e-5 || pathClearOfPoint(from, to, origin, .8))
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
      to = { x: golfer.pos.x + waiting.x - window.origin.x, y: golfer.pos.y + waiting.y - window.origin.y };
      progress = walkBlend(segment, t, true); role = "approaching";
    } else if (golfer.segIndex === window.waiting) {
      const approach = Math.min(segment.dur * .45, Math.max(.2, Math.hypot(onDeck.x - waiting.x, onDeck.y - waiting.y) * LIVE.pace.walkPerTile));
      from = waiting; to = onDeck;
      progress = smooth((golfer.segElapsed - segment.dur + approach) / approach);
      role = progress > 0 ? "approaching" : "waiting";
    } else if (golfer.segIndex === window.address && window.waiting >= 0) {
      // The staged flight ends exactly when this address begins. Let the
      // previous hitter clear first, then walk in; contact stays on its real
      // clock and the remaining sprite windup starts only once planted.
      const handoff = Math.min(.4, segment.dur * .4);
      const hold = Math.min(.11, handoff * .4);
      from = onDeck; to = window.origin;
      progress = smooth((golfer.segElapsed - hold) / (handoff - hold));
      role = golfer.segElapsed < handoff ? "approaching" : "addressing";
      addressT = Math.max(0, (golfer.segElapsed - handoff) / (segment.dur - handoff));
    } else if (golfer.segIndex === window.clearing) {
      from = window.origin; to = clearing;
      const duration = Math.max(.11, Math.hypot(clearing.x - window.origin.x, clearing.y - window.origin.y) * LIVE.pace.walkPerTile);
      progress = smooth(golfer.segElapsed / Math.min(duration, segment.dur)); role = "clearing";
    } else if (golfer.segIndex === window.departure && window.clearing >= 0) {
      if (walkBlend(segment, t, false) === 0) continue;
      from = { x: golfer.pos.x + clearing.x - window.origin.x, y: golfer.pos.y + clearing.y - window.origin.y };
      to = { x: render.x, y: render.y };
      progress = 1 - walkBlend(segment, t, false); role = "clearing";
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
    const moving = role !== "addressing" && Math.hypot(to.x - from.x, to.y - from.y) > 1e-5
      && (golfer.segIndex === window.arrival || golfer.segIndex === window.departure || progress > 0 && progress < 1);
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
