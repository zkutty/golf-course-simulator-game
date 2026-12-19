import { smooth as ease, distance, pathClearOfPoint } from "./companyGeometry";
import type { Course, Point } from "../models/types";
import type { Golfer, GolferRenderData, LiveState, Segment } from "./types";
import { companyGround, companyPath } from "./companyGround";
import { clubhouseProgress } from "./clubhouseProgress";
import { cupWaitingSlot, stagedCupPutt } from "./cupSpacing";

type Leg = { start: number; end: number; minute: number; duration: number; length: number; hole: number; key: string };
type Route = { prefix: number[]; legs: Leg[] };
const routes = new WeakMap<Segment[], Route>();

function route(g: Golfer): Route {
  const cached = routes.get(g.segments);
  if (cached) return cached;
  const prefix = [0], legs: Leg[] = [];
  for (const s of g.segments) prefix.push(prefix.at(-1)! + s.dur);
  for (let i = 0; i < g.segments.length; i++) {
    const s = g.segments[i];
    if (s.kind !== "walk" || i === 0) continue;
    let previous = i - 1;
    if (g.segments[previous].greenTask === "collect") previous--;
    while (previous >= 0 && g.segments[previous].kind === "walk") previous--;
    const stroke = g.segments[previous];
    if (stroke?.kind !== "flight" || stroke.holeIndex < 0 || stroke.holeIndex === s.holeIndex) continue;
    // This must be a completed hole, not a walk between two of its shots.
    if (g.segments.slice(i).some(next => next.kind === "flight" && next.holeIndex === stroke.holeIndex)) continue;
    let end = i;
    while (g.segments[end + 1]?.kind === "walk") end++;
    const segments = g.segments.slice(i, end + 1);
    legs.push({ start: i, end, minute: prefix[i], duration: prefix[end + 1] - prefix[i],
      length: segments.reduce((sum, leg) => sum + distance(leg.from, leg.to), 0), hole: stroke.holeIndex,
      key: JSON.stringify([stroke.holeIndex, segments.map(leg => [leg.from.x, leg.from.y, leg.to.x, leg.to.y, leg.holeIndex])]) });
    i = end;
  }
  const value = { prefix, legs };
  routes.set(g.segments, value);
  return value;
}

type Member = { g: Golfer; r: GolferRenderData; leg: Leg; start: number; end: number };
function straight(a: Segment, b: Segment): boolean {
  const ax = a.to.x - a.from.x, ay = a.to.y - a.from.y;
  const bx = b.to.x - b.from.x, by = b.to.y - b.from.y;
  return distance(a.to, b.from) < .001 && Math.abs(ax * by - ay * bx) < .001 && ax * bx + ay * by > 0;
}
function sample(member: Member, progress: number, lane: number, entrance = .65): Point {
  const { g, leg } = member;
  let elapsed = Math.max(0, Math.min(1, progress)) * leg.duration;
  for (let i = leg.start; i <= leg.end; i++) {
    const s = g.segments[i];
    if (elapsed > s.dur && i < leg.end) { elapsed -= s.dur; continue; }
    const t = Math.max(0, Math.min(1, elapsed / Math.max(.000001, s.dur)));
    const dx = s.to.x - s.from.x, dy = s.to.y - s.from.y, length = Math.hypot(dx, dy) || 1;
    // Keep a lane through collinear itinerary splits; close it at real turns.
    const before = i > leg.start && straight(g.segments[i - 1], s);
    const after = i < leg.end && straight(s, g.segments[i + 1]);
    const close = i === leg.end && s.holeIndex < 0 ? 1.4 : .65;
    const offset = lane * ease(Math.min(before ? 1 : length * t / entrance, after ? 1 : length * (1 - t) / close));
    return { x: s.from.x + dx * t - dy / length * offset, y: s.from.y + dy * t + dx / length * offset };
  }
  return g.segments[leg.end].to;
}

function awayFromPutts(p: Point, members: Member[]): boolean {
  return members.every(({ g, leg }) => g.segments.every(s => {
    if (s.kind !== "flight" || s.holeIndex !== leg.hole || s.shot !== "putt" && s.motion?.identity.club !== "Putter") return true;
    return pathClearOfPoint(s.from, s.to, p, .65);
  }));
}

const lanes = new WeakMap<Segment, { course: Course; tiles: Course["tiles"]; key: string; values: number[] | null }>();
function safeLanes(course: Course, members: Member[], stop: number): number[] | null {
  const first = members[0], segment = first.g.segments[first.leg.start], key = members.map(m => m.g.id).join(",") + ":" + stop;
  const cached = lanes.get(segment);
  if (cached?.course === course && cached.tiles === course.tiles && cached.key === key) return cached.values;
  let values: number[] | null = null;
  for (const scale of [1, 1.4, 2, .75]) {
    const offsets = members.map((_, rank) => (rank - (members.length - 1) / 2) * 1.05 * scale);
    const spots = offsets.map(offset => sample(first, stop, offset));
    if (spots.some((p, i) => !companyGround(course, p, true) || !awayFromPutts(p, members)
      || spots.some((other, j) => i !== j && distance(p, other) < .64))) continue;
    if (offsets.every(offset => {
      let previous = sample(first, 0, offset);
      for (let i = 1, count = Math.max(16, Math.ceil(first.leg.length * 4)); i <= count; i++) {
        const point = sample(first, i / count, offset);
        if (!companyPath(course, previous, point, true)) return false;
        previous = point;
      }
      return true;
    })) { values = offsets; break; }
  }
  lanes.set(segment, { course, tiles: course.tiles, key, values });
  return values;
}

/** Display-only company on a real party's shared route after holing out.
 * Its clock is derived from itinerary progress, so pausing and save restoration
 * work without timers, persistent state, score changes, or delayed despawns. */
type PlannedMember = { id: number; identity: number; leg: Leg; start: number; end: number; lane: number };
type Batch = { members: PlannedMember[]; clear: number; waitStart: number; release: number; stop: number };
type Episode = { batches: Batch[]; until: number };
const episodes = new WeakMap<LiveState, Map<string, Episode>>();
const identities = new WeakMap<Golfer, number>();
let nextIdentity = 0;
function identity(g: Golfer) {
  let value = identities.get(g);
  if (value === undefined) identities.set(g, value = ++nextIdentity);
  return value;
}

export function applyGreenExit(state: LiveState, display: GolferRenderData[], course?: Course): void {
  const renders = new Map(display.map(r => { r.greenExit = undefined; return [r.id, r]; }));
  if (!course) return;
  const golfers = new Map(state.golfers.map(g => [g.id, g]));
  const handled = new Set<string>();
  let retained = episodes.get(state);
  if (!retained) episodes.set(state, retained = new Map());
  for (const [key, episode] of retained) {
    if (episode.batches.some(batch => batch.members.some(member => {
      const golfer = golfers.get(member.id);
      if (!golfer || identity(golfer) === member.identity) return false;
      const itinerary = route(golfer), leg = itinerary.legs.find(next => next.key === member.leg.key);
      if (!leg || leg.duration !== member.leg.duration) return true;
      member.identity = identity(golfer);
      return false;
    }))) { retained.delete(key); continue; }
    // Congestion and hospitality holds advance the day clock without moving
    // the itinerary. Rebase existing episodes before expiry, preserving both
    // their current pose and their remaining clearing/waiting time.
    for (const batch of episode.batches) {
      const previousWaitStart = batch.waitStart;
      for (const member of batch.members) {
        const golfer = golfers.get(member.id);
        if (!golfer || golfer.finished || golfer.segIndex > member.leg.end) continue;
        const itinerary = route(golfer);
        const start = state.dayMinute + member.leg.minute - itinerary.prefix[golfer.segIndex] - golfer.segElapsed;
        member.end += start - member.start;
        member.start = start;
      }
      batch.waitStart = Math.max(...batch.members.map(member => member.start)) + batch.clear;
      batch.release += batch.waitStart - previousWaitStart;
    }
    // Preserve the original horizon for walkers without a shared slot.
    // Otherwise the first pair's retirement can restart a later walk.
    for (const batch of episode.batches) for (const member of batch.members) {
      episode.until = Math.max(episode.until, member.end);
    }
    if (episode.until < state.dayMinute) retained.delete(key);
  }
  for (const g of state.golfers) {
    const r = renders.get(g.id);
    if (!r || !g.groupId || g.finished || (r.mobilityTravelMode ?? r.mobilityUnitMode) === "riding_cart") continue;
    const ownRoute = route(g), active = ownRoute.legs.find(leg => g.segIndex >= leg.start && g.segIndex <= leg.end);
    if (!active) continue;
    const key = JSON.stringify([g.groupId, g.courseId, active.key]);
    if (handled.has(key)) continue;
    handled.add(key);
    let episode = retained.get(key);
    if (!episode) {
      if (r.heldForGroup) continue;
      const members: Member[] = [];
      for (const peer of state.golfers) {
        const row = renders.get(peer.id);
        if (!row || peer.finished || peer.groupId !== g.groupId || peer.courseId !== g.courseId
          || (row.mobilityTravelMode ?? row.mobilityUnitMode) === "riding_cart" || row.heldForGroup) continue;
        const itinerary = route(peer), leg = itinerary.legs.find(next => next.key === active.key);
        if (!leg || peer.segIndex > leg.end) continue;
        const start = state.dayMinute + leg.minute - itinerary.prefix[peer.segIndex] - peer.segElapsed;
        members.push({ g: peer, r: row, leg, start, end: start + leg.duration });
      }
      members.sort((a, b) => a.start - b.start || a.g.id - b.g.id);
      const batches = members.length > 2 && Math.min(...members.map(m => m.end)) - members.at(-1)!.start < 1 + (active.length - 1.4) * .085
        ? [members.slice(0, 2), members.slice(2)] : [members];
      episode = { batches: [], until: Math.max(...members.map(m => m.end)) };
      const reserved: Point[] = [];
      for (const batch of batches) {
        if (batch.length < 2) continue;
        const clear = Math.min(.3, Math.min(...batch.map(m => m.leg.duration)) * .12);
        const cleared = Math.max(...batch.map(m => m.start)) + clear;
        const overlap = Math.min(...batch.map(m => m.end)) - cleared;
        const wait = Math.min(.7, overlap - Math.max(.45, (batch[0].leg.length - 1.4) * .085));
        if (wait < .08) continue;
        // Prefer a safe fringe; keep a short route's clearing walk bounded.
        const distances = batch[0].leg.duration >= 3 ? [2.2, 1.4, .6] : [1.4, .6, 2.2];
        let slots: { stop: number; offsets: number[] } | undefined;
        for (const green of [false, true]) {
          for (const step of distances) {
            const stop = Math.min(.25, step / batch[0].leg.length);
            const offsets = safeLanes(course, batch, stop);
            if (!offsets) continue;
            const spots = offsets.map(offset => sample(batch[0], stop, offset));
            if (spots.some(p => !companyGround(course, p, green) || reserved.some(other => distance(p, other) < .8))) continue;
            slots = { stop, offsets };
            reserved.push(...spots);
            break;
          }
          if (slots) break;
        }
        if (!slots) continue;
        episode.batches.push({ clear, waitStart: cleared, release: cleared + wait, stop: slots.stop,
          members: batch.map((member, rank) => ({ id: member.g.id, identity: identity(member.g),
            leg: member.leg, start: member.start, end: member.end, lane: slots!.offsets[rank] })) });
      }
      retained.set(key, episode);
    }
    for (const batch of episode.batches) for (const [rank, member] of batch.members.entries()) {
      const golfer = golfers.get(member.id), row = renders.get(member.id), leg = member.leg;
      if (!golfer || !row || golfer.finished || golfer.segIndex < leg.start || golfer.segIndex > leg.end) continue;
      const elapsed = state.dayMinute - member.start;
      const final = golfer.segments[leg.end].holeIndex < 0;
      const flowing = !final && leg.duration < 3;
      const clearing = elapsed < batch.clear, waiting = !flowing && !clearing && state.dayMinute < batch.release;
      const walking = Math.max(0, state.dayMinute - batch.release);
      const individual = flowing ? Math.max(0, Math.min(1, elapsed / leg.duration))
        : final ? clubhouseProgress(walking, member.end - batch.release,
          batch.members.map(m => m.end - batch.release), leg.length, batch.stop)
          : walking / Math.max(.001, member.end - batch.release);
      // Transfers have little time for a stop. Trade a little pace gradually:
      // the leader eases back as the later partner joins, then both regain
      // their itinerary stride at the next tee without a last-second sprint.
      const shift = Math.max(-.25, Math.min(.25,
        (member.start - (batch.members[0].start + batch.members.at(-1)!.start) / 2) / leg.duration));
      // Carry the first stride away from the cup as the next golfer takes
      // address. Ease to a stop at the fringe without lingering on the line.
      const stride = Math.max(0, elapsed / batch.clear);
      const progress = flowing ? individual + shift * Math.sin(Math.PI * individual) ** 2
        : clearing ? batch.stop * stride * (1 + stride * (1 - stride) + .5 * (1 - stride) ** 3) : waiting ? batch.stop : batch.stop + (1 - batch.stop) * individual;
      const current = { g: golfer, r: row, leg, start: member.start, end: member.end };
      const point = sample(current, progress, member.lane);
      const ahead = sample(current, Math.min(1, progress + .001), member.lane);
      // Keep the next tee's existing safe approach continuous at the handoff.
      const terminal = final || waiting || clearing ? 0 : ease((individual - .3) / .7);
      const target = { x: point.x + (row.x - golfer.pos.x) * terminal, y: point.y + (row.y - golfer.pos.y) * terminal };
      if (!companyPath(course, point, target, true)) continue;
      row.x = target.x; row.y = target.y;
      const facing = distance(point, ahead) || 1;
      row.dirX = (ahead.x - point.x) / facing; row.dirY = (ahead.y - point.y) / facing;
      row.steppingAside = false; row.preShotPose = undefined;
      row.greenExit = { phase: clearing ? "clearing" : waiting ? "waiting" : "leaving",
        departureTiles: Math.max(0, progress - (flowing ? 0 : batch.stop)) * leg.length,
        partnerId: batch.members[rank ^ 1]?.id,
        ...(waiting ? { waitElapsed: state.dayMinute - batch.waitStart,
          waitRemaining: batch.release - state.dayMinute } : {}) };
    }
  }
  clearUnpairedDepartures(state, renders, course);
}

// A partner may already be on the next-hole walk while the rest still putt.
// Keep that first departure beside the line until the party is clear of the
// green. The itinerary, contact point, and paired exit clock stay untouched.
const departureLanes = new WeakMap<Segment, { course: Course; lane: number; entrance: number }>();
function clearUnpairedDepartures(state: LiveState, renders: Map<number, GolferRenderData>, course: Course) {
  for (const g of state.golfers) {
    const r = renders.get(g.id);
    if (!r || r.segKind !== "walk" || r.greenExit || r.shot || r.heldForGroup || !g.groupId
      || (r.mobilityTravelMode ?? r.mobilityUnitMode) === "riding_cart") continue;
    const own = route(g), leg = own.legs.find(l => g.segIndex >= l.start && g.segIndex <= l.end);
    if (!leg) continue;
    const member: Member = { g, r, leg, start: 0, end: leg.duration };
    const progress = (own.prefix[g.segIndex] + g.segElapsed - leg.minute) / leg.duration;
    const travel = progress * leg.length;
    if (travel >= 5) continue;
    // Preserve the first stride, then open extra shoulder width gradually.
    // This clears later putters without increasing the initial lateral pace.
    const pointAt = (t: number, lane: number, entrance = .8) => sample(member, t,
      Math.sign(lane) * (Math.min(Math.abs(lane), 1.6)
        + Math.max(0, Math.abs(lane) - 1.6) * ease((t * leg.length - .8) / 1.2))
        * (1 - ease((t * leg.length - 2) / 3)), entrance);
    const segment = g.segments[leg.start];
    let cached = departureLanes.get(segment);
    if (cached?.course !== course) {
      const peers = state.golfers.filter(p => p.id !== g.id && p.groupId === g.groupId && p.courseId === g.courseId);
      // Score each address only while its golfer is there. A later tap-in
      // near the cup must not steer an earlier departure into the current putter.
      const origins: { point: Point; start: number; end: number }[] = [];
      const departAt = (g.groupStartedAt ?? 0) + leg.minute;
      for (const peer of peers) {
        let minute = peer.groupStartedAt ?? 0;
        for (const [index, segment] of peer.segments.entries()) {
          const end = minute + segment.dur;
          if (segment.holeIndex === leg.hole && end >= departAt && minute <= departAt + leg.duration) {
            if (segment.kind === "flight" && (segment.shot === "putt" || segment.motion?.identity.club === "Putter")) {
              const address = peer.segments[index - 1];
              origins.push({ point: segment.from, start: minute - (address?.kind === "pause" ? address.dur : 0), end });
            }
            if (stagedCupPutt(peer, index)) {
              const slot = cupWaitingSlot(state.golfers, peer, course, index);
              if (slot) origins.push({ point: slot, start: minute, end });
            }
          }
          minute = end;
        }
      }
      if (!origins.length) continue;
      const overlap = (p: Point, q: Point) => {
        const a = Math.abs(p.x - q.x + p.y - q.y), b = Math.abs(p.x - q.x - p.y + q.y);
        return Math.max(Math.max(0, 26 - a * 32) * Math.max(0, 39 - b * 16),
          Math.max(0, 26 - b * 32) * Math.max(0, 39 - a * 16));
      };
      const cost = (lane: number, entrance: number) => [.2, .4, .6, .8, 1.1, 1.4, 1.8, 2.2].reduce((sum, at) =>
        sum + origins.reduce((n, origin) => {
          const minute = departAt + at / leg.length * leg.duration;
          return n + (origin.start <= minute && minute <= origin.end
            ? overlap(pointAt(Math.min(1, at / leg.length), lane, entrance), origin.point) : 0);
        }, 0), 0);
      let lane = 0, entrance = .8, best = cost(0, entrance);
      // A slower opening can stay below a blocked shoulder until the walker
      // is clear of it, rather than forcing the lane toward a partner.
      for (const opening of [.8, 1.5]) for (const candidate of [-1.15, 1.15, -1.6, 1.6, -1.95, 1.95, -2.3, 2.3]) {
        const value = cost(candidate, opening);
        if (value >= best) continue;
        let previous = pointAt(0, candidate, opening), safe = true;
        for (let i = 1; i <= 32; i++) {
          const t = Math.min(1, 5 / leg.length) * i / 32, p = pointAt(t, candidate, opening);
          if (!companyPath(course, previous, p, true) || !companyPath(course, sample(member, t, 0), p, true)) { safe = false; break; }
          previous = p;
        }
        if (safe) { best = value; lane = candidate; entrance = opening; }
      }
      cached = { course, lane, entrance };
      departureLanes.set(segment, cached);
    }
    if (!cached.lane) continue;
    const point = pointAt(progress, cached.lane, cached.entrance), merge = ease((travel - 2) / 3);
    const offset = { x: r.x - g.pos.x, y: r.y - g.pos.y };
    point.x += offset.x * merge; point.y += offset.y * merge;
    if (!companyPath(course, g.pos, point, true)) continue;
    const next = Math.min(1, progress + .001), ahead = pointAt(next, cached.lane, cached.entrance);
    ahead.x += offset.x * ease((next * leg.length - 2) / 3);
    ahead.y += offset.y * ease((next * leg.length - 2) / 3);
    r.x = point.x; r.y = point.y;
    const length = distance(point, ahead) || 1;
    r.dirX = (ahead.x - point.x) / length; r.dirY = (ahead.y - point.y) / length;
  }
}
