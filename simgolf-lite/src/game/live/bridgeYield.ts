import type { Course, Point } from "../models/types";
import type { Golfer, GolferRenderData, LiveState } from "./types";
import { sampleCartDrive } from "./mixedCompany";
import { companyPath } from "./companyGround";
import { companyRouteDirection, companyRoutePoint, companyWalkRun, sampleCompanyWalker } from "./pathCompany";
import { walkPathAuthority } from "./walkPath";

type Run = NonNullable<ReturnType<typeof companyWalkRun>>;
type Track = { golfer: Golfer; run: Run; departure: number; duration: number; party: string; rank: number; size: number; cart: boolean };
type Knot = { time: number; at: number };
type Plan = { track: Track; knots: Knot[]; hold?: number; entry: number };
type Passage = { tracks: Track[]; bridge: number; entry: number; exit: number; direction: Point; arrival: number; clear: number };

// A compact single-file queue on a contested span avoids accelerating the
// rear walkers as much when they fan back out on the far side.
const rankInset = .25;
const radius = (track: Track) => track.cart ? .6 : (track.size - 1) * (1.2 - rankInset) / 2;
const smooth = (value: number) => { const t = Math.max(0, Math.min(1, value)); return t * t * (3 - 2 * t); };
const elapsed = (g: Golfer) => g.segments.slice(0, g.segIndex).reduce((sum, segment) => sum + segment.dur, g.segElapsed);

function crossingCells(course: Course): Map<number, number> {
  const cells = new Map<number, number>(), remaining = new Set(walkPathAuthority(course).bridges);
  for (const first of remaining) {
    const queue = [first]; remaining.delete(first);
    for (const cell of queue) {
      cells.set(cell, first);
      const x = cell % course.width, y = Math.floor(cell / course.width);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || nx >= course.width || ny < 0 || ny >= course.height) continue;
        const next = ny * course.width + nx;
        if (remaining.delete(next)) queue.push(next);
      }
    }
  }
  return cells;
}

function tracksFor(state: Pick<LiveState, "golfers" | "dayMinute">): Track[] {
  const tracks: Track[] = [];
  for (const golfer of state.golfers) {
    let prefix = 0;
    const visits = new Map<string, number>();
    const started = golfer.groupStartedAt ?? state.dayMinute - elapsed(golfer);
    for (let i = 0; i < golfer.segments.length; i++) {
      const run = companyWalkRun(golfer, i);
      if (!run) { prefix += golfer.segments[i].dur; continue; }
      const legs = golfer.segments.slice(run.start, run.end + 1);
      const duration = legs.reduce((sum, segment) => sum + segment.dur, 0);
      const cart = legs.some(segment => (segment.mobility?.resolvedMode ?? golfer.mobilityMode) === "riding_cart");
      const route = `${legs[0].holeIndex}:${run.key}`;
      const visit = visits.get(route) ?? 0; visits.set(route, visit + 1);
      tracks.push({ golfer, run, duration, departure: started + prefix,
        party: `${golfer.courseId}:${golfer.groupId ?? golfer.id}:${route}:${visit}`, rank: 0, size: 1, cart });
      prefix += duration; i = run.end;
    }
  }
  const parties = new Map<string, Track[]>();
  for (const track of tracks) {
    const party = parties.get(track.party) ?? [];
    party.push(track); parties.set(track.party, party);
  }
  for (const party of parties.values()) {
    party.sort((a, b) => a.departure - b.departure || a.golfer.id - b.golfer.id);
    const walkers = party.filter(track => !track.cart);
    for (const track of party) { track.rank = walkers.indexOf(track); track.size = walkers.length; }
  }
  return tracks;
}

function passagesFor(course: Course, tracks: Track[]): Passage[] {
  const cells = crossingCells(course), parties = new Map<string, Passage>();
  for (const track of tracks) {
    const count = Math.ceil(track.run.length / .15), step = track.run.length / count;
    for (let i = 0; i <= count; i++) {
      const at = i * step, p = companyRoutePoint(track.run, at);
      const bridge = cells.get(Math.round(p.y) * course.width + Math.round(p.x));
      if (bridge == null) continue;
      const key = `${track.party}:${bridge}`;
      let passage = parties.get(key);
      if (!passage) {
        passage = { tracks: [], bridge, entry: at - step / 2, exit: at + step / 2,
          direction: companyRouteDirection(track.run, at), arrival: Infinity, clear: -Infinity };
        parties.set(key, passage);
      }
      if (!passage.tracks.includes(track)) passage.tracks.push(track);
      passage.entry = Math.min(passage.entry, at - step / 2);
      passage.exit = Math.max(passage.exit, at + step / 2);
    }
  }
  for (const passage of parties.values()) {
    for (const track of passage.tracks) {
      const rate = track.duration / track.run.length;
      passage.arrival = Math.min(passage.arrival, track.departure + (passage.entry - radius(track)) * rate);
      passage.clear = Math.max(passage.clear, track.departure + (passage.exit + radius(track)) * rate);
    }
  }
  return [...parties.values()].sort((a, b) => a.arrival - b.arrival || a.tracks[0].golfer.id - b.tracks[0].golfer.id);
}

function makePlans(course: Course, tracks: Track[]): Plan[] {
  const plans: Plan[] = [], planned = new Set<Passage>();
  const passages = passagesFor(course, tracks);
  // Separate encounters on a long walk have independent time budgets. At
  // the midpoint of the connecting bank, resume the original route clock.
  const bounds = new Map<Passage, [number, number]>();
  const last = new Map<string, Passage>();
  for (const p of passages) {
    const track = p.tracks[0], prior = last.get(track.party);
    const start = prior ? (prior.exit + p.entry) / 2 : 0;
    if (prior) bounds.get(prior)![1] = start;
    bounds.set(p, [start, track.run.length]);
    last.set(track.party, p);
  }
  const dot = (a: Passage, b: Passage) => a.direction.x * b.direction.x + a.direction.y * b.direction.y;
  for (const first of passages) {
    if (planned.has(first)) continue;
    // Include followers within five walking tiles of a busy bank. A lone
    // party or a span with only one direction keeps the normal walk.
    const meeting = passages.filter(p => !planned.has(p) && first.bridge === p.bridge
      && p.clear > first.arrival && p.arrival < first.clear + .75 && Math.abs(dot(first, p)) > .6);
    if (!meeting.some(p => dot(first, p) < 0 && p.arrival < first.clear)) continue;
    // Bookings separated by less than a few strides form one file. Use
    // copies so those ranks cannot leak into the next crossing on the walk.
    const groups = new Map<Passage, Track[]>();
    for (const p of meeting) {
      const lead = p.tracks[0];
      const prior = !lead.cart && [...groups.keys()].find(q => q.tracks[0].run.key === lead.run.key
        && Math.abs(q.arrival - p.arrival) < .42);
      if (prior) {
        const joined = [...groups.get(prior)!, ...p.tracks];
        groups.set(prior, joined.map((t, rank) => ({ ...t, rank, size: joined.length })));
      } else groups.set(p, p.tracks);
    }
    const parties = [...groups.keys()];
    const incoming = parties.filter(p => dot(first, p) < 0);
    const crossing = parties.filter(p => dot(first, p) > 0);
    const crowded = meeting.length > 2;
    // If the first direction cannot clear in time, the loop also tries
    // giving the other bank priority. Never book only part of a meeting.
    const clearAt = (p: Passage, track: Track) => {
      const [start, end] = bounds.get(p)!;
      const lead = track.cart && !incoming[0].tracks[0].cart ? 1
        : end - start < 19 || (crowded && track.size > 2) ? 1.47
        : crowded ? 1.37 : track.size > 2 ? 1.33 : 1.25;
      const distance = start + (p.exit + radius(track) + 1.4 - start) / lead;
      return track.departure + distance * track.duration / track.run.length;
    };
    const clear = Math.max(...crossing.flatMap(p => groups.get(p)!.map(t => clearAt(p, t))));
    const candidates: Plan[] = [];
    let line = 0;
    for (const p of [...crossing, ...incoming]) {
      const yields = incoming.includes(p);
      const [start, end] = bounds.get(p)!;
      const members = groups.get(p)!;
      for (const track of members) {
        const rate = track.duration / track.run.length;
        const at = yields ? Math.max(start + (p.entry - start) * .43, p.entry - radius(track) - 2.05) - line
          : p.exit + radius(track) + 1.4;
        // A later party need not rush to a waiting spot that will be
        // empty by the time it arrives.
        const time = yields ? Math.max(at * rate, clear - track.departure) : clearAt(p, track) - track.departure;
        if (at <= start + 1 || at >= end - 1 || time <= start * rate || time >= end * rate) continue;
        const knots: Knot[] = [{ time: start * rate, at: start }];
        if (yields && at * rate < time) knots.push({ time: Math.max(at * rate, time * .46), at });
        knots.push({ time, at });
        if (yields) knots.push({ time: time + (end * rate - time) * .22, at: at + (end - at) * .17 });
        knots.push({ time: end * rate, at: end });
        // Never manufacture an impossible sprint to meet the actual booking.
        if (yields && (end - at) / (end * rate - time) > 1.65 / rate) continue;
        candidates.push({ track, knots, hold: yields ? at : undefined, entry: p.entry });
      }
      if (yields) line += 2 * radius(members[0]) + 1.3;
    }
    if (candidates.length !== meeting.reduce((n, p) => n + p.tracks.length, 0)) continue;
    for (const p of meeting) planned.add(p);
    // An unimpeded cart already has safe acceleration, steering and parking.
    plans.push(...candidates.filter(plan => !plan.track.cart || plan.hold != null || incoming[0].tracks[0].cart));
  }
  return plans;
}

/** Monotone cubic time sampling: no backwards steps, teleports, or abrupt
 * stop/restart at the bank. Horizontal knots are the actual yielding pause. */
function sample(knots: Knot[], time: number, speed: number): number {
  if (time <= knots[0].time) return knots[0].at;
  if (time >= knots.at(-1)!.time) return knots.at(-1)!.at;
  const slopes = knots.slice(1).map((knot, i) => (knot.at - knots[i].at) / Math.max(.000001, knot.time - knots[i].time));
  const tangent = (i: number) => {
    if (i === 0) return Math.min(speed, slopes[0] * 3);
    if (i === knots.length - 1) return Math.min(speed, slopes.at(-1)! * 3);
    const a = slopes[i - 1], b = slopes[i];
    return a > 0 && b > 0 ? Math.min(2 * a * b / (a + b), Math.min(a, b) * 3) : 0;
  };
  for (let i = 1; i < knots.length; i++) {
    if (time > knots[i].time) continue;
    const a = knots[i - 1], b = knots[i], span = b.time - a.time, t = (time - a.time) / span;
    return (2 * t ** 3 - 3 * t ** 2 + 1) * a.at + (t ** 3 - 2 * t ** 2 + t) * span * tangent(i - 1)
      + (-2 * t ** 3 + 3 * t ** 2) * b.at + (t ** 3 - t ** 2) * span * tangent(i);
  }
  return knots.at(-1)!.at;
}

type Roster = { id: number; segments: Golfer["segments"]; groupId: string | undefined; started: number | undefined }[];
type Cached = { roster: Roster; plans: Plan[]; decorations: Course["decorations"]; tiles: Course["tiles"] };
const cache = new WeakMap<Course, Cached>();

/** Display-only right of way on real narrow decks. Same-direction bookings
 * retain their established company. Itineraries, bookings and shots are pure
 * inputs; the yielding party waits on safe dry ground beside its own route. */
export function applyBridgeYield(state: Pick<LiveState, "golfers" | "dayMinute">, rows: GolferRenderData[], course?: Course): void {
  for (const row of rows) row.bridgeWaiting = false;
  if (!course?.decorations?.some(decoration => decoration.kind === "bridge" || decoration.kind === "boardwalk")) return;
  if (!rows.some(row => row.segKind === "walk")) return;
  let cached = cache.get(course);
  if (!cached || cached.decorations !== course.decorations || cached.tiles !== course.tiles || cached.roster.length !== state.golfers.length
    || state.golfers.some((g, i) => g.id !== cached!.roster[i].id || g.segments !== cached!.roster[i].segments
      || g.groupId !== cached!.roster[i].groupId || g.groupStartedAt !== cached!.roster[i].started)) {
    const tracks = tracksFor(state);
    cached = { roster: state.golfers.map(g => ({ id: g.id, segments: g.segments, groupId: g.groupId, started: g.groupStartedAt })),
      plans: makePlans(course, tracks), decorations: course.decorations, tiles: course.tiles };
    cache.set(course, cached);
  }
  const byId = new Map(rows.map(row => [row.id, row]));
  const golfers = new Map(state.golfers.map(g => [g.id, g]));
  for (const plan of cached.plans) {
    const { track } = plan, g = golfers.get(track.golfer.id), row = byId.get(track.golfer.id);
    if (!g || !row || row.segKind !== "walk" || row.shot || row.heldForGroup || row.teeCompany || row.greenExit
      || g.segIndex < track.run.start || g.segIndex > track.run.end) continue;
    const time = g.segments.slice(track.run.start, g.segIndex).reduce((sum, segment) => sum + segment.dur, g.segElapsed);
    const start = plan.knots[0], end = plan.knots.at(-1)!;
    if (time < start.time || time > end.time) continue;
    const at = sample(plan.knots, time, track.run.length / track.duration);
    const queue = smooth((at - start.at) / Math.min(5.5, (plan.hold ?? end.at) - start.at)) * smooth((end.at - at) / 7);
    const inset = rankInset * (track.rank - (track.size - 1) / 2) * queue ** 4;
    const pose = track.cart ? sampleCartDrive(course, track.run, at)
      : sampleCompanyWalker(course, g, track.rank, track.size, at + inset, queue);
    if (!pose) continue;
    row.x = pose.point.x; row.y = pose.point.y; row.dirX = pose.direction.x; row.dirY = pose.direction.y;
    if (plan.knots.some((knot, i) => i > 0 && knot.at === plan.knots[i - 1].at
      && time >= plan.knots[i - 1].time && time < knot.time)) row.bridgeWaiting = true;
    if (plan.hold != null) {
      // The shoulder exists only on dry bank ground. Fold back onto the actual
      // deck centerline before the first plank; never divert across water.
      const center = companyRoutePoint(track.run, at);
      const memberAt = at + (pose.point.x - center.x) * pose.direction.x + (pose.point.y - center.y) * pose.direction.y;
      const approach = smooth(1 + (at - plan.hold) / Math.min(3, plan.hold - start.at));
      const fold = Math.min(1.55, plan.entry - plan.hold - .86);
      const across = 1.1 * approach * (1 - smooth(1 + (memberAt - plan.entry + .5) / fold));
      const shoulder = { x: row.x - row.dirY * across, y: row.y + row.dirX * across };
      if (memberAt < plan.entry - .5 && companyPath(course, row, shoulder, true)) { row.x = shoulder.x; row.y = shoulder.y; }
    }
  }
}
