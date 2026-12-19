import { routedOpeningShots, routeTime } from "../onboarding/openingWalkTiming";
import { advanceExcursion, advanceVendors, beginExcursion, initializeVendors, type PracticeExcursion } from "./neighborDetours";
import { drinkStroke, type NeighborService } from "./neighborLife";
import { groupTimeParMinutes } from "../live/pace";
import { normalizeOperations } from "../models/courseOperations";
import { GAP, INVITATION_MS, MAX_VISITS, validNeighbor } from "./neighborCursor";
import { legacyNeighborRoster, neighborRoster, type NeighborIdentity } from "./neighborRoster";
import { stableGolferSeed } from "../live/capabilities";
import type { RegularGolfer } from "../livingClub/types";
import type { Course, Point, StaffMember } from "../models/types";
import type { NeighborCursor, NeighborScore, PlayerPlayableRound } from "../models/playerProTypes";
import { resolveCourseSetup } from "../models/courseSetup";
import { planSelectedPair } from "../onboarding/invitedPreview";
import { localHoleEligibility } from "../onboarding/localHole";
import { type OpeningPlaybackFrame, advanceOpeningPlaybackPhase, projectOpeningTurn } from "../onboarding/openingDemo";

const TEE_INTERVAL_MS = 2700;
const NEIGHBOR_PLAYBACK_RATE = 1.22;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
type Roster = [NeighborIdentity, NeighborIdentity];
type Stop = { id: string; index: number; par: number; tee: Point; pin: Point; seed: number };

function plan(course: Course, stop: Stop, visit: number, players?: Roster) {
  const pair = planSelectedPair(course, { runSeed: stop.seed }, stop.index, true, {
    par: stop.par, visits: visit, ...(players ? { players } : { golferNamespace: "neighbor-" + stop.index }),
  });
  if (!pair) return;
  // Dispatch and playback use the same plan. Only the shot plays at the
  // neighbor rate, both guests get their full walk in wall time.
  const shots = routedOpeningShots(pair.evidence, course, NEIGHBOR_PLAYBACK_RATE);
  if (!shots.length || shots.some(row => !row.shot.motion)) return;
  const scores = pair.evidence.group.map(player => ({
    name: player.name, strokes: player.strokes,
    holed: shots.filter(s => s.golferId === player.id).at(-1)?.shot.motion?.events.at(-1)?.kind === "hole_out",
  }));
  return { evidence: pair.evidence, shots, scores };
}

export interface NeighborGroup {
  service: NeighborService;
  course: Course;
  slot: number;
  index: number;
  par: number;
  seed: number;
  roster: Roster;
  rosterFor: (visit: number) => Roster;
  route: Stop[];
  cursor: NeighborCursor;
  exhausted?: boolean;
  excursion?: PracticeExcursion;
  previous?: ReturnType<typeof priorHole>;
  plan: NonNullable<ReturnType<typeof plan>>;
}

function priorHole(index: number, played: NeighborGroup["plan"]) {
  return { index, shots: played.shots, thoughts: played.evidence.group.map(g => g.thought) };
}

function score(group: NeighborGroup): NeighborScore {
  const [a, b] = group.plan.scores;
  return { holeId: group.cursor.holeId, index: group.index, par: group.par,
    strokes: [a.holed ? a.strokes : null, b.holed ? b.strokes : null] };
}

function golferIds([a, b]: Roster): [string, string] { return [a.id, b.id]; }

/** Recreate the same pair even if their first hole has already been vacated. */
function createGroup(course: Course, route: Stop[], slot: number, service: NeighborService, rosterFor: NeighborGroup["rosterFor"], saved?: NeighborCursor) {
  const cursor: NeighborCursor = saved ? { ...saved } : {
    holeId: route[0]!.id, visit: 1, turn: 0, phase: 0, waitMs: slot * TEE_INTERVAL_MS,
  };
  const legacy = saved && (saved.slot === undefined || saved.legacy);
  const card = cursor.card ?? [];
  const pos = route.findIndex(stop => stop.id === cursor.holeId);
  if (pos < 0 || card.length < pos || card.length > pos + 1 || card.some((row, i) => {
    const stop = route[i];
    return !stop || stop.id !== row.holeId || stop.index !== row.index || stop.par !== row.par;
  })) return;
  const stop = route[pos]!;
  const original = legacy ? plan(course, route[0]!, cursor.visit) : undefined;
  if (legacy && !original) return;
  const roster = original ? legacyNeighborRoster(original.evidence, cursor.visit) : rosterFor(cursor.visit);
  if (cursor.golferIds?.some((id, i) => id !== roster[i]!.id)) return;
  const current = original && !pos ? original : plan(course, stop, cursor.visit, roster);
  if (!current || cursor.turn > current.shots.length) return;
  const finished = cursor.turn === current.shots.length;
  if (cursor.detour && !finished && (!cursor.detour.midHole || cursor.phase !== 1
    || current.shots[cursor.turn]?.shot.club === "Putter" || current.shots[cursor.turn + 1]?.shot.club === "Putter")) return;
  if (cursor.drinks?.some(r => route[r.leg]?.id !== r.holeId || r.leg > pos
    || (r.leg === pos && (r.turn > cursor.turn)))) return;
  if (saved?.slot !== undefined && card.length !== pos + Number(finished)) return;
  if ((cursor.transferProgress !== undefined && !pos) || (cursor.waitMs && !finished && (pos || cursor.turn || cursor.phase))) return;
  cursor.slot = slot;
  cursor.golferIds = golferIds(roster);
  if (legacy) cursor.legacy = true;
  const group: NeighborGroup = { course, service, slot, route, index: stop.index, par: stop.par, seed: stop.seed,
    cursor, roster, rosterFor, plan: current };
  const minutePerHole = groupTimeParMinutes(route.length, 2, service.operations) / route.length;
  if (cursor.drinks?.some(r => {
    const played = r.leg === pos ? current : r.leg === 0 && original ? original : plan(course, route[r.leg]!, cursor.visit, roster);
    const shot = played?.shots[r.turn]?.shot;
    return !played || !shot || r.turn >= played.shots.length - 1 || (r.leg === pos && r.turn === cursor.turn && cursor.phase !== 1)
      || r.shot !== drinkStroke(played.shots, r.turn, roster[r.seat]!.id) || Math.abs(r.minute - (r.leg + (r.turn + 1) / played.shots.length) * minutePerHole) > 1e-7;
  })) return;
  if (pos > 0) {
    // Keep the same recent-shot history across a mid-walk save. Only the
    // previous stop is needed, regardless of the length of the circuit.
    const stopBefore = route[pos - 1]!;
    const prior = pos === 1 && original ? original : plan(course, stopBefore, cursor.visit, roster);
    if (prior) group.previous = priorHole(stopBefore.index, prior);
  }
  // Treat rows as immutable so a later score cannot change a prior quicksave.
  cursor.card = finished ? [...card.slice(0, pos), { ...score(group), ...(card[pos]?.stops ? { stops: card[pos].stops } : {}) }] : card;
  return group;
}

/** Only use open, published holes in this layout. The two nearest eligible
 * starts feed a shared circuit in published order, skipping the player's hole. */
export function startNeighbors(course: Course, round: PlayerPlayableRound, runSeed: number, regulars: readonly RegularGolfer[] = [], staff: readonly StaffMember[] = []) {
  const home = round.course.holes[round.currentHoleIndex];
  const opponent = round.opponent;
  if (!home?.tee || !home.pin || !opponent || !round.practicePartner || round.kind !== "exhibition"
    || course.holes.length < 2) return [];
  const layout = course.layouts?.find(row => row.id === round.course.courseId);
  if (course.layouts?.length && layout?.state !== "open") return [];
  const courseId = round.course.courseId;
  const service: NeighborService = {
    courseId, temperatureF: round.course.weather?.temperatureF, operations: normalizeOperations(layout?.operations),
    attendants: staff.filter(a => a.role === "cart_attendant" && (a.courseId ?? course.layouts?.[0]?.id ?? courseId) === courseId),
  };
  const occupied = [home.tee, home.pin];
  const candidates = course.holes.flatMap((hole, index) => {
    const id = hole.id ?? `hole-${index + 1}`;
    if (!hole.tee || !hole.green || id === home.id || (layout && !layout.publishedHoleIds.includes(id))) return [];
    const { tee, pin } = resolveCourseSetup(hole, "member", course.activePinRotation ?? "A");
    if (!tee || !pin) return [];
    const near = Math.min(...occupied.flatMap(p => [distance(tee, p), distance(pin, p)]));
    return near <= 36 ? [{ index, id, tee, pin, near }] : [];
  }).sort((a, b) => a.near - b.near);
  const stops: Stop[] = [];
  for (const { index, id, tee, pin } of candidates) {
    if (stops.some(stop => stop.id === id) || occupied.some(p => distance(tee, p) < 4 || distance(pin, p) < 4)) continue;
    const safety = localHoleEligibility(course, index);
    if (!safety.canOpen) continue;
    const seed = stableGolferSeed(`${runSeed}:${round.id}:${id}`, runSeed);
    occupied.push(tee, pin);
    stops.push({ id, index, tee, pin, seed, par: safety.par });
  }
  const starts = stops.slice(0, 2);
  const order = (s: Stop) => layout ? layout.publishedHoleIds.indexOf(s.id) : s.index;
  stops.sort((a, b) => order(a) - order(b));
  const seed = stableGolferSeed(`${runSeed}:${round.id}`, runSeed);
  const create = (saved?: NeighborCursor[]) => starts.flatMap((first, slot) => {
    const start = stops.indexOf(first);
    const route = [...stops.slice(start), ...stops.slice(0, start)];
    const cursor = saved?.find(row => row.slot === undefined ? row.holeId === first.id : row.slot === slot);
    if (saved && !cursor) return [];
    const group = createGroup(course, route, slot, service, visit => neighborRoster(regulars, opponent.id, seed, slot, visit), cursor);
    return group ? [group] : [];
  });
  const saved = round.neighbors;
  if (Array.isArray(saved) && saved.length === starts.length && saved.every(validNeighbor)
    && new Set(saved.map(c => c.holeId)).size === saved.length) {
    const restored = create(saved);
    if (restored.length === starts.length && initializeVendors(restored)) return restored;
  }
  const playing = create();
  initializeVendors(playing);
  return playing;
}

// Routing is stable for the snapshotted visit. A dogleg or bridge needs
// its actual walking time even when the next tee is close across water.
const tripTimes = new WeakMap<NeighborGroup, { to: Point; durationMs: number }>();
function transfer(group: NeighborGroup) {
  const { cursor, route } = group;
  const progress = cursor.transferProgress;
  if (progress === undefined) return;
  const i = cursor.card!.length;
  const from = route[i - 1]!.pin, to = route[i]!.tee;
  let trip = tripTimes.get(group);
  if (trip?.to !== to) {
    const { evidence, shots } = group.plan;
    const marker = projectOpeningTurn(evidence, shots, 0, 0)!;
    const walk = nextTeeMarker(marker, { from, to, stations: group.previous?.shots.at(-1)?.pair?.end, progress: 0, durationMs: 0 });
    trip = { to, durationMs: Math.max(2400, routeTime(group.course, walk) * (1 + group.slot * .035)) };
    tripTimes.set(group, trip);
  }
  const { durationMs } = trip;
  return { from, to, durationMs, progress, stations: group.previous?.shots.at(-1)?.pair?.end };
}

/** Routing and drawing must use the very same starting and ending feet. */
export function nextTeeMarker(marker: OpeningPlaybackFrame, trip: ReturnType<typeof transfer>): OpeningPlaybackFrame {
  if (!trip || !marker.pair) return marker;
  return {
    ...marker, index: -1, progress: 1, transferProgress: .2 + .8 * trip.progress,
    transferDurationMs: trip.durationMs / .8,
    walkTo: undefined, walkAim: undefined, resultReaction: undefined,
    pair: { pin: marker.pair.pin, startPin: trip.from, end: marker.pair.start,
      start: trip.stations ?? marker.pair.start.map(player => ({ golferId: player.golferId, lie: trip.from, finished: true })) },
  };
}

function advanceTurn(group: NeighborGroup, dt: number, groups: NeighborGroup[]) {
  if (group.excursion) { advanceExcursion(group, dt); return; }
  const c = group.cursor;
  const trip = transfer(group);
  if (trip) {
    const progress = trip.progress + dt / trip.durationMs;
    if (progress >= 1) delete c.transferProgress;
    else c.transferProgress = progress;
  } else if (c.waitMs > 0) {
    c.waitMs = Math.max(0, c.waitMs - dt);
    if (c.waitMs <= GAP - INVITATION_MS) delete c.invitation;
  }
  else if (c.turn === group.plan.shots.length) return;
  else if (c.phase >= 1) {
    const current = group.plan.shots[c.turn]!;
    const next = group.plan.shots[c.turn + 1];
    if (next && current.shot.club !== "Putter" && next.shot.club !== "Putter" && !current.shot.penaltyStrokes
      && !current.shot.motion?.reliefPosition && current.shot.motion?.events.at(-1)?.kind === "rest"
      && current.shot.lieAfter !== "green" && c.midBreakTurn !== c.turn) {
      c.midBreakTurn = c.turn;
      if (beginExcursion(group, groups, true)) return;
    }
    c.turn++; c.phase = 0;
    if (c.turn === group.plan.shots.length) {
      c.card = [...c.card!, score(group)];
      c.waitMs = GAP;
      beginExcursion(group, groups);
    }
  } else c.phase = advanceOpeningPlaybackPhase(group.plan.shots, c.turn, c.phase, dt, NEIGHBOR_PLAYBACK_RATE);
}

function changeHole(group: NeighborGroup) {
  const c = group.cursor;
  const leg = c.card!.length % group.route.length;
  const next = group.route[leg]!;
  const visit = c.visit + Number(!leg);
  const roster = leg ? group.roster : group.rosterFor(visit);
  const current = visit <= MAX_VISITS && plan(group.course, next, visit, roster);
  if (!current) { group.exhausted = true; return; }
  group.previous = leg ? priorHole(group.index, group.plan) : undefined;
  if (leg) c.transferProgress = 0;
  else {
    delete c.legacy;
    c.card = [];
    delete c.drinks;
    c.visit = visit;
    c.waitMs = group.slot * TEE_INTERVAL_MS;
    c.golferIds = golferIds(roster);
    group.roster = roster;
  }
  delete c.midBreakTurn;
  c.holeId = next.id;
  c.turn = 0;
  c.phase = 0;
  group.index = next.index;
  group.par = next.par;
  group.seed = next.seed;
  group.plan = current;
}

function frame(group: NeighborGroup) {
  const c = group.cursor;
  if (group.exhausted || (!c.turn && c.waitMs)) return;
  const { evidence, shots, scores } = group.plan;
  const marker = projectOpeningTurn(evidence, shots, c.turn, c.phase);
  if (!marker) return;
  if (marker.transferDurationMs) marker.transferDurationMs /= NEIGHBOR_PLAYBACK_RATE;
  if (marker.complete && !group.excursion && !c.invitation) marker.farewell = 1 - c.waitMs / GAP;
  const leaving = marker.complete && c.card!.length === group.route.length;
  return { marker, transfer: transfer(group), scores: marker.complete ? scores : undefined,
    alpha: leaving ? Math.min(1, c.waitMs / 800) : 1 };
}

/** Each pair owns its clock. Reserve the next holes before moving anyone so
 * two finished pairs can exchange greens without ever sharing a tee time. */
export function advanceNeighbors(groups: NeighborGroup[], dtMs: number) {
  const dt = Number.isFinite(dtMs) ? Math.max(0, Math.min(100, dtMs)) : 0;
  if (dt) {
    advanceVendors(groups, dt);
    for (const group of groups) if (!group.exhausted) advanceTurn(group, dt, groups);
    const ready = groups.filter(g => !g.exhausted && !g.cursor.waitMs && g.cursor.turn === g.plan.shots.length);
    for (const group of ready) {
      const next = group.route[group.cursor.card!.length % group.route.length]!;
      if (!groups.some(g => !g.exhausted && !ready.includes(g) && g.cursor.holeId === next.id)) changeHole(group);
    }
  }
  return groups.map(frame);
}
