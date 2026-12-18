import { buildingEntranceCandidates, BUILDING_SPECS } from "../models/buildings";
import type { Building, Course, CourseOperations, Point } from "../models/types";
import { noticeNeeds, relieveNeeds, serviceBudget, wantsSnack } from "./golferNeeds";
import { offerRefreshment, refreshmentChoice } from "./courseEncounters";
import { LIVE } from "./liveConfig";
import type { Golfer, GolferRenderData, LiveState } from "./types";
import { releaseVendor, reserveVendor } from "./vendorPatrol";
import { recordFacilityVisit } from "./visitReceipts";
import { findWalkPathCells } from "./walkPath";

type Menu = CourseOperations["beverage"];
export type RefreshmentDetour = {
  /** The exact point on the original itinerary, followed by the walkable cells to the stop. */
  path: Point[];
  phase: "outbound" | "service" | "return";
  elapsed: number;
  walk: number;
  pause: number;
  hole: number;
  /** Freeze the next address cursor, retaining the completed shot as evidence. */
  midHole?: { segmentIndex: number; shotSegmentIndex: number; shotNumber: number };
} & ({ kind: "cart"; vendorId: string } | { kind: "snack"; buildingId?: string; x: number; y: number });

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const maxWalk = 12;
const positive = (n: number) => Number.isFinite(n) && n > 0;
const pathLength = (path: Point[]) => path.slice(1).reduce((n, p, i) => n + distance(p, path[i]), 0);

function route(course: Course, from: Point, to: Point, midHole = false) {
  if (distance(from, to) > maxWalk) return;
  const ground = midHole ? { ...course, tiles: course.tiles.map(t => t === "green" || t === "tee" ? "water" : t) } : course;
  const cells = findWalkPathCells(ground, from, to, 820);
  if (!cells) return;
  // Do not cut diagonally across a corner on the way from a fractional lie.
  if (distance(from, cells[0]) > .000001) cells.unshift({ ...from });
  if (cells.length === 1) cells.unshift({ ...from });
  const length = pathLength(cells);
  if (length > maxWalk) return;
  return { path: cells, walk: Math.max(.05, length * LIVE.pace.walkPerTile) };
}

export function snackPrice(site: Building) {
  return Math.max(1, Math.round(site.price ?? BUILDING_SPECS.snack_bar.defaultPrice!));
}

function wantsFood(g: Golfer, site: Building) {
  return g.needs && wantsSnack(g.needs, g.personality.spendPropensity)
    && Number.isFinite(g.wallet) && g.wallet >= snackPrice(site)
    && snackPrice(site) <= serviceBudget(g.needs, g.personality.spendPropensity, "snack");
}

/** A hungry guest can step out independently, even if the pre-round shopping
 * roll skipped this building. Do not duplicate an existing planned lunch. */
function snackRoute(state: LiveState, course: Course, g: Golfer): RefreshmentDetour | undefined {
  if (!g.needs || g.needs.hunger < 35 || g.snack || state.dayMinute - (g.lastRefreshmentAt ?? -Infinity) < 28
    || !course.buildings.some(site => site.type === "snack_bar")
    || g.segments.some((s, i) => i >= g.segIndex && s.concession?.buildingType === "snack_bar")) return;
  const options = (course.buildings ?? []).flatMap(site => {
    if (site.type !== "snack_bar" || !wantsFood(g, site) || distance(g.pos, site) > maxWalk + 4) return [];
    return buildingEntranceCandidates(course, site).map(door => ({ site, door, distance: distance(g.pos, door) }));
  }).sort((a, b) => a.distance - b.distance);
  for (const { site, door } of options) {
    const journey = route(course, g.pos, door);
    if (!journey) continue;
    return { ...journey, kind: "snack", x: site.x, y: site.y, buildingId: site.id, hole: g.scoredHoles,
      pause: BUILDING_SPECS.snack_bar.serviceMinutes! / Math.max(1, site.tier ?? 1), phase: "outbound", elapsed: 0 };
  }
}

/** Only a completed swing followed by a walk to another swing can pause.
 * Final approaches, putting, arrival walks, address and relief are excluded. */
function midHoleBreak(g: Golfer) {
  const next = g.segments[g.segIndex];
  if (g.ball || g.segElapsed !== 0 || next?.kind !== "pause" || next.concession) return;
  // Staged partners can have a ready-golf wait before the address pause.
  let nextIndex = g.segIndex;
  while (g.segments[nextIndex]?.kind === "pause") {
    const pause = g.segments[nextIndex++];
    if (pause.concession || pause.holeIndex !== next.holeIndex || distance(pause.from, next.from) > 1e-6) return;
  }
  const flight = g.segments[nextIndex];
  if (flight?.kind !== "flight" || flight.shot === "putt" || next.holeIndex < 0
    || next.holeIndex !== flight.holeIndex || next.holeId !== flight.holeId) return;
  let index = g.segIndex - 1;
  if (g.segments[index]?.kind !== "walk") return;
  while (index >= 0 && g.segments[index].kind !== "flight"
    && !g.segments[index].concession && g.segments[index].holeIndex === next.holeIndex) index--;
  const prior = g.segments[index];
  if (index === g.segIndex - 1 || prior?.kind !== "flight" || prior.shot === "putt"
    || prior.holeIndex !== next.holeIndex || prior.holeId !== next.holeId
    || distance(prior.to, next.from) > 1e-6 || prior.motion?.reliefPosition
    || prior.motion && prior.motion.events.at(-1)?.kind !== "rest") return;
  const hole = g.scoredHoles + 1;
  if (!g.holeIds?.[hole - 1] || next.holeId && next.holeId !== g.holeIds[hole - 1]) return;
  return { hole, segmentIndex: g.segIndex, shotSegmentIndex: index,
    shotNumber: prior.motion?.identity.shotNumber ?? g.segments.slice(0, index + 1)
      .filter(s => s.kind === "flight" && s.holeIndex === next.holeIndex).length };
}

/** Attempt once at the walk/next-address boundary. A missed or declined
 * encounter leaves the existing walk-off opportunity available. */
export function startMidHoleDetour(state: LiveState, course: Course, g: Golfer, menu: Menu): boolean {
  if (g.finished || g.tournamentId || g.tournamentEntrantId || g.detour || !g.courseId) return false;
  const opportunity = midHoleBreak(g);
  if (!opportunity || distance(g.pos, g.segments[g.segIndex].from) > 1e-6) return false;
  const x = Math.round(g.pos.x), y = Math.round(g.pos.y);
  if (["green", "tee"].includes(course.tiles[y * course.width + x])) return false;
  if (refreshmentChoice(state, g, menu, opportunity.hole)?.result !== "served") return false;
  const vendor = reserveVendor(state, course, g);
  if (!vendor) return false;
  const journey = route(course, g.pos, vendor.rendezvous, true);
  if (!journey) {
    releaseVendor(state, g.id);
    return false;
  }
  const { hole, ...midHole } = opportunity;
  g.detour = { ...journey, kind: "cart", vendorId: vendor.id, hole, midHole,
    phase: "outbound", elapsed: 0, pause: Math.max(.9, 2 - 2 * journey.walk) };
  return true;
}

export function startDetour(state: LiveState, course: Course, g: Golfer, menu: Menu) {
  if (g.finished || g.tournamentId || g.tournamentEntrantId || g.detour || !g.courseId || !g.holeIds?.[g.scoredHoles - 1]
    || g.ball || g.segments[g.segIndex]?.kind !== "walk") return;
  const choice = refreshmentChoice(state, g, menu);
  const food = snackRoute(state, course, g);
  if (food && (choice?.result !== "served" || g.needs!.hunger >= g.needs!.thirst)) {
    g.detour = food;
    return;
  }
  if (choice?.result === "served") {
    const vendor = reserveVendor(state, course, g);
    if (vendor) {
      const journey = route(course, g.pos, vendor.rendezvous);
      if (journey) {
        g.detour = { ...journey, kind: "cart", vendorId: vendor.id, hole: g.scoredHoles,
          phase: "outbound", elapsed: 0, pause: Math.max(.9, 2 - 2 * journey.walk) };
        return;
      }
      releaseVendor(state, g.id);
    }
    if (food) g.detour = food;
  } else if (choice) {
    // Only the refusal is recorded here. A sale requires the rendezvous.
    offerRefreshment(state, g, menu);
  }
}

function sellSnack(state: LiveState, course: Course, g: Golfer, stop: Extract<RefreshmentDetour, { kind: "snack" }>) {
  const site = course.buildings.find(b => b.type === "snack_bar" && b.x === stop.x && b.y === stop.y && b.id === stop.buildingId);
  const holeId = g.holeIds?.[stop.hole - 1];
  if (!site || !g.courseId || !holeId || g.snack || !wantsFood(g, site)
    || !buildingEntranceCandidates(course, site).some(p => distance(g.pos, p) < .00001)) return 0;
  const amount = snackPrice(site);
  const transaction = {
    id: [state.seed, g.id, "snack", stop.hole].join("-"), personId: g.personId, golferId: g.id, golferName: g.name,
    courseId: g.courseId, holeId, buildingType: "snack_bar" as const, buildingX: site.x, buildingY: site.y,
    item: BUILDING_SPECS.snack_bar.item!, amount, atMinute: state.dayMinute,
  };
  g.wallet -= amount;
  g.spent += amount;
  g.snack = { courseId: g.courseId, holeId, hole: stop.hole, minute: state.dayMinute, amount };
  g.lastRefreshmentAt = state.dayMinute;
  g.needRemark = undefined;
  g.needs = relieveNeeds(g.needs!, "snack");
  state.concessionTransactions.push(transaction);
  state.concessionCollected += amount;
  state.concessionByType.snack_bar = (state.concessionByType.snack_bar ?? 0) + amount;
  recordFacilityVisit(state, state.bookingWeek ?? 1, transaction, g, site);
  return amount;
}

function pose(stop: RefreshmentDetour) {
  const { path, phase, elapsed, walk } = stop;
  const t = phase === "service" ? 1 : phase === "outbound" ? elapsed / walk : 1 - elapsed / walk;
  let remaining = t * pathLength(path);
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1], to = path[i], length = distance(from, to);
    if (remaining <= length || i === path.length - 1) {
      const f = length ? Math.min(1, Math.max(0, remaining / length)) : 1;
      const dx = to.x - from.x, dy = to.y - from.y;
      const sign = (phase === "return" ? -1 : 1) / (length || 1);
      return { x: from.x + dx * f, y: from.y + dy * f, dirX: dx * sign, dirY: dy * sign };
    }
    remaining -= length;
  }
  throw new Error("A service walk requires two endpoints");
}

export function cancelDetour(state: LiveState, g: Golfer) {
  if (g.detour?.kind === "cart") releaseVendor(state, g.id);
  delete g.detour;
}

function hasRendezvous(state: Pick<LiveState, "vendors">, g: Golfer, stop: Extract<RefreshmentDetour, { kind: "cart" }>) {
  return state.vendors?.some(v => v.id === stop.vendorId && v.guestId === g.id
    && v.courseId === g.courseId && distance(stop.path[stop.path.length - 1], v.pos) <= 1.5) ?? false;
}

/** Advance along the same waypoints in reverse after service. No itinerary
 * splice, plan rebuild, extra stroke, or second charge when reloading. */
export function stepDetour(state: LiveState, course: Course, g: Golfer, menu: Menu, dt: number) {
  const stop = g.detour!;
  // A shift can end mid-walk. Reverse from this exact position instead
  // of walking to an empty stop or stranding a paid guest during service.
  if (stop.kind === "cart" && stop.phase !== "return" && !hasRendezvous(state, g, stop)) {
    releaseVendor(state, g.id);
    if (stop.phase === "outbound") noticeNeeds(g, state.dayMinute);
    stop.elapsed = stop.phase === "outbound" ? stop.walk - stop.elapsed : 0;
    stop.phase = "return";
  }
  let paid = 0;
  while (dt > 0 && g.detour) {
    const duration = stop.phase === "service" ? stop.pause : stop.walk;
    const used = Math.min(dt, duration - stop.elapsed);
    stop.elapsed += used;
    dt -= used;
    const { x, y } = pose(stop);
    g.pos = { x, y };
    if (stop.elapsed + 1e-9 < duration) break;
    stop.elapsed = 0;
    if (stop.phase === "outbound") {
      stop.phase = "service";
      if (stop.kind === "snack") paid = sellSnack(state, course, g, stop);
      else paid = offerRefreshment(state, g, menu, stop.midHole && { hole: stop.hole, shotNumber: stop.midHole.shotNumber });
      noticeNeeds(g, state.dayMinute);
      if (paid === 0) {
        if (stop.kind === "cart") releaseVendor(state, g.id);
        stop.phase = "return";
      }
    } else if (stop.phase === "service") {
      if (stop.kind === "cart") releaseVendor(state, g.id);
      stop.phase = "return";
    } else {
      g.pos = { ...stop.path[0] };
      delete g.detour;
    }
  }
  return paid;
}

export function renderDetour(g: Golfer, data: GolferRenderData, state: LiveState) {
  const stop = g.detour;
  if (!stop) return;
  const paused = stop.phase === "service";
  const duration = paused ? stop.pause : stop.walk;
  const heading = pose(stop);
  // The final path edge can be parallel to the counter or the attendant.
  // Turn to receive the order and face down the path again on departure.
  if (paused) {
    const target = stop.kind === "cart" ? state.vendors?.find(v => v.id === stop.vendorId)?.pos
      : { x: stop.x + .5, y: stop.y + .5 };
    if (target) {
      const length = distance(heading, target) || 1;
      heading.dirX = (target.x - heading.x) / length;
      heading.dirY = (target.y - heading.y) / length;
    }
  }
  Object.assign(data, {
    ...heading, segKind: paused ? "pause" : "walk", segDurationMinutes: duration, segT: stop.elapsed / duration,
    detour: stop.phase, detourKind: stop.kind, vendorId: stop.kind === "cart" ? stop.vendorId : undefined,
    handoffProgress: paused && stop.kind === "cart" ? stop.elapsed / duration : undefined,
    heldForGroup: false, leavingCourse: false, shortWalk: false, shot: null, ballX: stop.midHole ? stop.path[0].x : null, ballY: stop.midHole ? stop.path[0].y : null,
    greenExit: undefined, bridgeWaiting: undefined, teeCompany: undefined, groupAttention: undefined,
    socialPose: paused ? "ack" : undefined, socialProgress: paused ? stop.elapsed / duration : undefined, socialPartnerId: undefined, preShotPose: undefined,
    steppingAside: undefined, addressingPutt: undefined, compactSwing: undefined,
    mobilityTravelMode: "walk", mobilityUnitX: undefined, mobilityUnitY: undefined,
  });
}

export function validDetour(g: Golfer, state: Pick<LiveState, "vendors">) {
  const wait = g.serviceWait;
  if (wait !== undefined && (!wait || !positive(wait.remaining) || wait.remaining > 720
    || !Number.isInteger(wait.hole) || wait.hole < 1 || wait.hole > g.holePar.length)) return false;
  const d = g.detour;
  if (d === undefined) return true;
  const mid = d?.midHole;
  const opportunity = mid && midHoleBreak(g);
  if (mid && (!opportunity || d.kind !== "cart" || mid.segmentIndex !== opportunity.segmentIndex
    || mid.shotSegmentIndex !== opportunity.shotSegmentIndex || mid.shotNumber !== opportunity.shotNumber
    || distance(d.path?.[0] ?? { x: Infinity, y: Infinity }, g.segments[g.segIndex].from) > 1e-6)) return false;
  if (!d || g.finished || g.tournamentId || g.tournamentEntrantId || g.ball || (!mid && g.segments[g.segIndex]?.kind !== "walk")
    || d.hole !== g.scoredHoles + (mid ? 1 : 0) || !g.holeIds?.[d.hole - 1] || !Array.isArray(d.path)
    || d.path.length < 2 || d.path.length > 16 || !d.path.every((p, i) => p && Number.isFinite(p.x) && Number.isFinite(p.y)
      && (i === 0 || Number.isInteger(p.x) && Number.isInteger(p.y)
        && Math.abs(p.x - d.path[i - 1].x) <= 1 && Math.abs(p.y - d.path[i - 1].y) <= 1))
    || !["outbound", "service", "return"].includes(d.phase)
    || !positive(d.walk) || !positive(d.pause) || d.pause > 4 || pathLength(d.path) > maxWalk
    || Math.abs(Math.max(.05, pathLength(d.path) * LIVE.pace.walkPerTile) - d.walk) > 1e-6
    || !Number.isFinite(d.elapsed) || d.elapsed < 0 || d.elapsed >= (d.phase === "service" ? d.pause : d.walk)
    || distance(g.pos, pose(d)) > 1e-5) return false;
  if (d.kind === "cart") return typeof d.vendorId === "string" && d.vendorId.length > 0 && d.vendorId.length <= 1024
    && (d.phase === "return" || hasRendezvous(state, g, d))
    && (d.phase !== "outbound" || g.lastDrink?.hole !== d.hole)
    && (d.phase !== "service" || g.lastDrink?.hole === d.hole);
  return d.kind === "snack" && Number.isInteger(d.x) && Number.isInteger(d.y)
    && (d.buildingId === undefined || typeof d.buildingId === "string" && d.buildingId.length <= 512)
    && (d.phase !== "outbound" || !g.snack)
    && (d.phase !== "service" || g.snack?.hole === d.hole);
}
