import { walkDistance, walkProfile, type WalkProfile, walkingFraction, walkingMs, walkingRamp, WALK_CYCLE_TILES } from "../presentation/walking";
import { greenHand, type GreenAction } from "../greens/ballMarker";
import type { Course, Point } from "../models/types";
import { getPinPosition } from "../models/courseSetup";
import { findWalkPathCells } from "../live/walkPath";
import type { OpeningStation } from "../onboarding/openingPair";
import type { OpeningPlaybackFrame } from "../onboarding/openingDemo";
import { GOLFER_DISPLAY_W, GOLFER_FRAME_H, GOLFER_FRAME_W, MAX_WALK_CYCLES_PER_SECOND } from "./golferSprites";
import { TILE_H, TILE_W, tileCenterIso, worldToIso, type IsoRotation } from "./iso";

/** Presentation only. All timing comes from this one retained playback frame.
 * Coordinates use the reviewed natural-golfer proportions (64.1 model units,
 * 26/48 scale) with a slightly larger silhouette for the invited pair. */
export interface OpeningGround {
  rotation: IsoRotation;
  surfaceHeightAt(x: number, y: number): number;
  walkable(x: number, y: number): boolean;
  renderPoint?(point: Point): Point;
}

type Stroke = "full" | "pitch" | "putt";
type Role = "striker" | "partner";
type Joint = Point & { depth: number };
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const move = (a: Point, dir: Point, size: number): Point => ({ x: a.x + dir.x * size, y: a.y + dir.y * size });
const turn = (dir: Point) => ({ x: -dir.y, y: dir.x });
function bearing(from: Point, to: Point): Point {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return length > 1e-6 ? { x: (to.x - from.x) / length, y: (to.y - from.y) / length } : { x: 1, y: 0 };
}

export function openingStroke(club: string): Stroke {
  if (club === "Putter") return "putt";
  return ["Chip", "Pitching Wedge", "Sand Wedge", "PW", "SW"].includes(club) ? "pitch" : "full";
}

/** A local stance and one trailing-foot step, never a travel route. A swept
 * footprint must fit on supported tiles, including when it straddles a bank. */
function supported(ground: OpeningGround, a: Point, b: Point, radius: number) {
  for (let y = Math.round(Math.min(a.y, b.y) - radius); y <= Math.round(Math.max(a.y, b.y) + radius); y++) {
    for (let x = Math.round(Math.min(a.x, b.x) - radius); x <= Math.round(Math.max(a.x, b.x) + radius); x++) {
      if (!ground.walkable(x, y)) return false;
    }
  }
  return true;
}

/** The last recorded lie can be the cup. End the route beside it and keep
 * that same supported world position after the other player takes over.
 * Cardinal offsets keep the flag clear through every camera rotation. */
function finishedSpot(lie: Point, id: string, ground: OpeningGround, striker?: Point): Point {
  const sign = id.charCodeAt(id.length - 1) & 1 ? 1 : -1;
  let fallback: Point | undefined;
  for (const radius of [1.12, .82, .58]) {
    for (const direction of [{ x: sign, y: 0 }, { x: 0, y: sign }, { x: -sign, y: 0 }, { x: 0, y: -sign }]) {
      const point = move(lie, direction, radius);
      if (!supported(ground, lie, point, .15)) continue;
      fallback ??= point;
      if (!striker || Math.hypot(point.x - striker.x, point.y - striker.y) > 1.8 ||
        Math.abs(Math.abs(point.x - striker.x) - Math.abs(point.y - striker.y)) > .57) return point;
    }
  }
  return fallback ?? lie;
}

function stance(marker: OpeningPlaybackFrame, ground: OpeningGround, role: Role, target: Point): Point {
  const origin = marker.shot.from;
  const forward = turn(target);
  if (role === "partner" && marker.partner) {
    const waiting = marker.partner.position;
    if (marker.partner.finished) {
      return finishedSpot(waiting, marker.partner.golferId, ground, addressFoot(origin, target, ground));
    }
    if (Math.hypot(waiting.x - origin.x, waiting.y - origin.y) > .85) return waiting;
    // Select one world-space waiting spot for all four views. A 90° camera
    // change exchanges x-y and x+y, so maximize the smaller separation.
    const striker = stance(marker, ground, "striker", target);
    const clearance = (p: Point, q: Point) => Math.abs(Math.abs(p.x - q.x) - Math.abs(p.y - q.y));
    let best = waiting;
    let bestScore = 0;
    for (const [back, lateral] of [[.85, .4], [.9, -.27], [.63, .65], [.25, .8], [.69, -.64], [.25, .38]]) {
      const p = move(move(waiting, target, -back), forward, lateral);
      const score = Math.min(clearance(striker, p), clearance(origin, p));
      if (score > bestScore && supported(ground, waiting, p, .14)) {
        best = p;
        bestScore = score;
      }
    }
    return best;
  }
  return addressFoot(origin, target, ground);
}

function addressFoot(origin: Point, target: Point, ground: OpeningGround): Point {
  const forward = turn(target);
  for (const distance of [.32, .22, .12]) {
    const p = move(move(origin, forward, -distance), target, -.09);
    if (supported(ground, origin, p, .14)) return p;
  }
  return origin;
}

interface WalkLeg {
  from: Point;
  direction: Point;
  start: number;
  end: number;
}
export interface OpeningWalk {
  profile?: WalkProfile;
  legs: WalkLeg[];
  length: number;
  nextForward: Point;
}

/** The same constrained eight-way router as the live group. The cell list
 * includes both endpoints, so preserve the fractional stance on either end.
 * A failed route never degrades to a straight line across a bank. */
export function openingWalkRoute(marker: OpeningPlaybackFrame, course: Course, ground: OpeningGround): OpeningWalk | null {
  if (!marker.walkTo || marker.shot.penaltyStrokes > 0) return null;
  const { shot, walkTo, walkAim } = marker;
  const target = bearing(shot.from, shot.club === "Putter" ? shot.rest : shot.landing);
  const nextTarget = walkAim ? bearing(walkTo, walkAim) : target;
  const from = addressFoot(shot.from, target, ground);
  const to = walkAim ? addressFoot(walkTo, nextTarget, ground) : finishedSpot(walkTo, marker.golferId, ground);
  return routeBetween(course, ground, from, to, walkAim ? turn(nextTarget) : bearing(to, walkTo));
}

/** Keep walkers off the cup even when a rounded endpoint is the flag tile.
 * The short detour must fit the same swept-footprint check as the route. */
function skirtCup(points: Point[], pin: Point, ground: OpeningGround) {
  const result = [points[0]];
  for (const end of points.slice(1)) {
    const start = result.at(-1)!;
    const direction = bearing(start, end);
    const dx = pin.x - start.x, dy = pin.y - start.y;
    const along = dx * direction.x + dy * direction.y;
    const normal = turn(direction);
    const cross = dx * normal.x + dy * normal.y;
    if (along > 0 && along < Math.hypot(end.x - start.x, end.y - start.y) && Math.abs(cross) < .32) {
      const side = cross > 0 ? -1 : 1;
      for (const radius of [.55, -.55, .36, -.36]) {
        const via = move(pin, normal, radius * side);
        if (supported(ground, start, via, .2) && supported(ground, via, end, .2)) {
          result.push(via);
          break;
        }
      }
    }
    result.push(end);
  }
  return result.slice(1);
}

function routeBetween(course: Course, ground: OpeningGround, from: Point, to: Point, nextForward: Point, pin?: Point, coin?: Point): OpeningWalk | null {
  if (Math.hypot(to.x - from.x, to.y - from.y) < 1e-6) return null;
  const cells = findWalkPathCells(course, from, to, 8_192);
  if (!cells || cells.length > 256) return null;
  let points = [...cells, to];
  if (pin) {
    // Local motion often starts and ends within one tile. Do not visit its
    // center twice or fold back on the final approach to a fractional lie.
    const path = [from, ...cells.slice(1, -1), to];
    for (let i = path.length - 2; i > 0; i--) {
      if (Math.hypot(path[i].x - pin.x, path[i].y - pin.y) < .3 &&
        supported(ground, path[i - 1], path[i + 1], .23)) path.splice(i, 1);
    }
    if (path.every((p, i) => i === 0 || supported(ground, path[i - 1], p, .23))) {
      // A marker is just as easy to step on as the lip. Keep the turn
      // around it on supported ground and recheck the approach to the cup.
      points = skirtCup(coin ? [from, ...skirtCup(path, coin, ground)] : path, pin, ground);
    }
  }
  return walkThrough(course, ground, from, points, nextForward);
}

function walkThrough(course: Course, ground: OpeningGround, from: Point, points: Point[], nextForward: Point): OpeningWalk | null {
  const legs: WalkLeg[] = [];
  let cursor = from;
  let length = 0;
  const to = points.at(-1);
  for (const end of points) {
    const distance = Math.hypot(end.x - cursor.x, end.y - cursor.y);
    if (distance < 1e-6) continue;
    // A short local adjustment may approach a boundary more closely than
    // a full stride. The interior path retains the complete shoe envelope.
    if (!supported(ground, cursor, end, cursor === from || end === to ? .14 : .23)) return null;
    legs.push({ from: cursor, direction: bearing(cursor, end), start: length, end: length + distance });
    length += distance;
    cursor = end;
  }
  return legs.length ? { legs, length, nextForward, profile: walkProfile(course, [from, ...points]) } : null;
}

function faceBetween(a: Point, b: Point, progress: number): Point {
  const angle = Math.atan2(a.y, a.x) + Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y) * progress;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

function walkPosition(route: OpeningWalk, u: number) {
  // Ease the first and last tenth without lingering at every routed tile.
  const distance = walkDistance(route.length, walkingFraction(u, route.length), route.profile);
  const n = route.legs.findIndex(leg => leg.end >= distance - 1e-8);
  const index = n < 0 ? route.legs.length - 1 : n;
  const leg = route.legs[index];
  const point = move(leg.from, leg.direction, distance - leg.start);
  return { index, leg, point, distance };
}

function walkSample(route: OpeningWalk, transfer: number, startForward: Point, durationMs?: number) {
  const u = clamp((transfer - .2) / .8);
  const { index, leg, point, distance } = walkPosition(route, u);
  const ramp = walkingRamp(route.length);
  const arrival = 1 - ease((1 - u) / (1.5 * ramp));
  const departure = ease(u / (1.3 * ramp));
  const amount = departure * (1 - arrival);
  const turnIn = ease((distance - leg.start) / Math.min(.28, leg.end - leg.start));
  const tangent = index ? faceBetween(route.legs[index - 1].direction, leg.direction, .5 + .5 * turnIn) : leg.direction;
  // Look into the turn before planting on the next leg. Feet stay on the
  // clearance-tested path even on the inside of a dogleg.
  const next = route.legs[index + 1];
  const lead = next ? 1 - ease((leg.end - distance) / Math.min(.24, leg.end - leg.start)) : 0;
  const heading = next ? faceBetween(tangent, next.direction, .5 * lead) : tangent;
  const forward = faceBetween(faceBetween(startForward, heading, departure), route.nextForward, arrival);
  // Limit cadence at peak speed, allowing for the two ramps.
  const budget = durationMs == null ? 7 : (1 - ramp) * durationMs * MAX_WALK_CYCLES_PER_SECOND / 1000;
  const cycles = Math.min(budget, route.length / WALK_CYCLE_TILES);
  const phase = distance / route.length * cycles;
  return { point, forward, amount, phase, arrival, departure };
}

// Either isometric axis can be horizontal after a camera turn. Keep a
// single supported stance clear in both projections, including at the flag.
function clearance(a: Point, b: Point) {
  const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
  return Math.max(Math.abs(dx - dy), dx + dy - 2.5);
}

function pairAddress(lie: Point, aim: Point, pin: Point, ground: OpeningGround) {
  const target = bearing(lie, aim);
  let best = addressFoot(lie, target, ground);
  // A diagonal address can project both shoes directly onto the ball.
  // Keep the golfer within club reach even if the bank limits the stance.
  const close = Math.hypot(lie.x - pin.x, lie.y - pin.y) <= 3;
  const space = (p: Point) => {
    if (!close) return clearance(p, pin);
    // The cap leans toward the ball at address. A clear pair of shoes
    // can still leave the cup directly behind the putter's head.
    const cap = move(p, turn(target), .225);
    const dx = cap.x - pin.x, dy = cap.y - pin.y;
    const headGap = Math.min(...[1, -1].map(sign =>
      Math.hypot(TILE_W / 2 * (dx - sign * dy), TILE_H / 2 * Math.abs(dx + sign * dy) - 31)));
    return Math.min(clearance(p, pin), .54) + Math.min(clearance(p, lie), .28) -
      Math.max(0, 13 - headGap) / 20 - Math.max(0, .285 - clearance(p, lie)) * 3;
  };
  let score = space(best);
  if (score >= (close ? .82 : .27)) return best;
  // Adjust the stance, never the lie or the club's contact point.
  for (const back of close ? [.22, -.08, .05, -.19] : [.22, -.08, .05]) {
    for (const reach of close ? [.34, .25, .4, .48] : [.34, .25, .4]) {
      const p = move(move(lie, turn(target), -reach), target, -back);
      const gap = space(p);
      if (gap > score && supported(ground, lie, p, .14)) {
        best = p;
        score = gap;
      }
    }
  }
  return best;
}

export function stationFeet(stations: OpeningStation[], pin: Point, ground: OpeningGround, course?: Course) {
  // Keep a waiting golfer on their own side of a shared green. Use the
  // fixed pins, so a changing turn on the other hole never moves their feet.
  const neighbors: Point[] = [];
  if (course && stations.some(s => Math.hypot(s.lie.x - pin.x, s.lie.y - pin.y) < 3)) {
    for (const hole of course.holes) {
      const other = getPinPosition(hole, course.activePinRotation ?? "A") ?? hole.green;
      if (!other) continue;
      const d = Math.hypot(other.x - pin.x, other.y - pin.y);
      if (d > .01 && d < 6) neighbors.push(other);
    }
  }
  const active = stations.find(player => player.aim);
  const striker = active && pairAddress(active.lie, active.aim!, pin, ground);
  const waitingSpot = (player: OpeningStation, i: number, avoid: Point[]) => {
    const sign = i ? -1 : 1;
    let best = player.lie, score = -Infinity;
    const onGreen = Math.hypot(player.lie.x - pin.x, player.lie.y - pin.y) < 3;
    for (const radius of player.finished ? [1.45, 1.12, .8, .52] : [1.32, 1, .74, .52]) {
      for (const dir of [{ x: sign, y: 0 }, { x: 0, y: sign }, { x: -sign, y: 0 }, { x: 0, y: -sign }]) {
        const p = move(player.lie, dir, radius);
        // Allow room for the bag and clubs as well as the torso. At the
        // cup prefer a clear lane past the adjacent pin in both projections.
        let separation = Math.min(...avoid.map(q => clearance(p, q)), radius, onGreen && !player.finished ? 1.04 : .78);
        if (onGreen && neighbors.length) {
          const lane = Math.min(...neighbors.map(q => clearance(p, q)));
          separation += .35 * Math.min(2.5, lane);
        }
        // Wait beside the line. Walking to the opposite side of the cup
        // would force a head-on exchange with the player retrieving a ball.
        if (player.marked && active) {
          const line = bearing(active.lie, pin);
          separation -= .58 * Math.abs(line.x * dir.x + line.y * dir.y);
        }
        if (separation > score && supported(ground, player.lie, p, .15)) {
          best = p;
          score = separation;
        }
      }
    }
    return best;
  };
  const firstOut = stations.findIndex(p => p.remaining);
  const waiting = stations[firstOut];
  const reserved = waiting && waitingSpot(waiting, firstOut, [pin, ...waiting.remaining!.flatMap(
    p => [p.lie, pairAddress(p.lie, p.aim, pin, ground)],
  )]);
  const avoid = active && striker ? [striker, active.lie, pin] : [pin];
  if (reserved) avoid.push(reserved);
  return stations.map((player, i) =>
    player.finished && player.retreat && supported(ground, pin, player.retreat, .23) ? player.retreat
    : player.marked && player.markWait ? player.markWait
    : player === active ? striker!
    : i === firstOut ? reserved : waitingSpot(player, i, avoid));
}

interface WalkPause {
  point: Point;
  facing: Point;
  approach: OpeningWalk | null;
  exit: OpeningWalk;
  arrive: number;
  leave: number;
}

interface GroundStop extends WalkPause {
  kind: GreenAction["kind"];
  target: Point;
}

export interface OpeningTransfer {
  markedFor?: { lie: Point; aim: Point; feet: Point }[];
  passing?: WalkPause & { readingLine?: boolean };
  plannedSpan?: number;
  stop?: GroundStop;
  companion?: Point;
  startFacing?: Point;
  from: Point;
  to: Point;
  route: OpeningWalk | null;
  start: number;
  end: number;
}

// The spacing search and the actual walk must use the same two legs,
// including the time spent standing still within reach of the cup.
function transferLeg(t: OpeningTransfer, u: number) {
  const stop = t.stop ?? t.passing;
  if (!stop) return { route: t.route, u, span: 1 };
  if (u < stop.arrive) return { route: stop.approach, u: u / stop.arrive, span: stop.arrive };
  if (u > stop.leave) return { route: stop.exit, u: (u - stop.leave) / (1 - stop.leave), span: 1 - stop.leave };
  return { route: null, u: (u - stop.arrive) / (stop.leave - stop.arrive), span: stop.leave - stop.arrive };
}

function transferPoint(t: OpeningTransfer, progress: number) {
  const leg = transferLeg(t, progress);
  return leg.route ? walkPosition(leg.route, leg.u).point : t.stop?.point ?? t.passing?.point ?? t.from;
}

function groundStop(course: Course, ground: OpeningGround, from: Point, to: Point, pin: Point, forward: Point,
  kind: GreenAction["kind"], target: Point): GroundStop | undefined {
  const distance = Math.hypot(from.x - target.x, from.y - target.y);
  const near = kind === "replace" ? move(target, bearing(target, to), .41)
    : distance <= .4 ? from : move(target, bearing(target, from), .36);
  const point = kind !== "pickup" && Math.hypot(near.x - pin.x, near.y - pin.y) < .34
    ? move(target, bearing(pin, target), .36) : near;
  if (!supported(ground, point, point, .18) || !supported(ground, point, target, .08)) return;
  const facing = bearing(point, target);
  const approach = point === from ? null : routeBetween(course, ground, from, point, facing, pin, kind === "replace" ? target : undefined);
  const exit = routeBetween(course, ground, point, to, forward, pin);
  if (!exit || (!approach && point !== from)) return;
  const approachMs = approach ? walkingMs(approach.profile?.effort ?? approach.length) : 0;
  const holdMs = kind === "pickup" ? 1050 : 950;
  const total = approachMs + holdMs + walkingMs(exit.profile?.effort ?? exit.length);
  return { kind, target, point, facing, approach, exit, arrive: approachMs / total, leave: (approachMs + holdMs) / total };
}

function transferMs({ route, stop }: OpeningTransfer) {
  if (stop) return walkingMs(stop.exit.profile?.effort ?? stop.exit.length) / (1 - stop.leave);
  return route ? walkingMs(route.profile?.effort ?? route.length) : 0;
}

// Approximate the shared fraction of two golfer silhouettes at zoom 1.
// Pan and zoom affect both equally. Turning the camera interchanges u and v.
const figureHeight = GOLFER_DISPLAY_W * GOLFER_FRAME_H / GOLFER_FRAME_W;
function sharedArea(u: number, v: number) {
  return Math.max(0, 1 - u * TILE_W / (2 * GOLFER_DISPLAY_W)) *
    Math.max(0, 1 - v * TILE_H / (2 * figureHeight));
}

/** Start the leading walker first on a shared fairway or narrow bridge.
 * Evaluate once at route creation, never from previous frames or wall time. */
function stagger(a: OpeningTransfer, b: OpeningTransfer, betweenHoles: boolean) {
  if (!a.route || !b.route) return;
  // A full-hole walk can be much longer than a green transfer. Try a
  // shorter head start first to keep both guests in the camera together.
  const delays = [.16, -.16, .25, -.25, .36, -.36];
  const longWalk = Math.max(a.route.length, b.route.length) > 4;
  if (betweenHoles || longWalk) delays.unshift(.04, -.04, .08, -.08);
  const msA = transferMs(a), msB = transferMs(b);
  const longest = Math.max(msA, msB);
  if (longest > 15000) delays.unshift(640 / longest, -640 / longest);
  const exchange = b.stop?.kind === "replace" && a.stop?.kind === "pickup";
  if (exchange) delays.splice(0, delays.length, .16, .25, .32, .38, .42);
  const compareLeads = longWalk && !betweenHoles && !a.stop && !b.stop;
  const measure = (delay: number) => {
    const startA = .2 + Math.max(0, -delay);
    const startB = .2 + Math.max(0, delay);
    // The guest with a shorter route can settle first. Use those exact
    // clocks during the spacing search as well as during playback.
    const span = .8 - Math.abs(delay);
    const spanA = span * msA / longest, spanB = span * msB / longest;
    let closest = Infinity, across = 0, along = 0;
    for (let i = 0; i <= 80; i++) {
      const t = .2 + i / 100;
      const p = transferPoint(a, clamp((t - startA) / spanA));
      const q = transferPoint(b, clamp((t - startB) / spanB));
      const separation = Math.hypot(p.x - q.x, p.y - q.y);
      if (compareLeads) {
        const dx = p.x - q.x, dy = p.y - q.y;
        const u = Math.abs(dx - dy), v = Math.abs(dx + dy);
        across += sharedArea(u, v);
        along += sharedArea(v, u);
      }
      closest = Math.min(closest, separation, exchange ? .6 + clearance(p, q) * .42 : Infinity);
    }
    const endA = startA + spanA, endB = startB + spanB;
    return { delay, closest, across, along, startA, startB, endA, endB };
  };
  let plan = measure(delays[0]);
  for (let i = 1; i < delays.length && plan.closest < .78; i++) {
    const next = measure(delays[i]);
    if (next.closest > plan.closest) plan = next;
  }
  // Freeze the original walking budget before a lead swap or a pause.
  // Recomputing the same span at a different start can round up by 1 ms.
  if (compareLeads) {
    a.plannedSpan = plan.endA - plan.startA;
    b.plannedSpan = plan.endB - plan.startB;
  }
  // On a long walk one guest can hide the other even with space underfoot.
  // Keep the physical plan unless swapping the lead at the same pace
  // reduces total overlap without worsening either view or the closest pass.
  if (compareLeads && plan.across + plan.along > .12) {
    const reverse = measure(-plan.delay);
    if (reverse.closest >= plan.closest &&
      reverse.across <= plan.across && reverse.along <= plan.along &&
      reverse.across + reverse.along < plan.across + plan.along - .12) plan = reverse;
  }
  a.start = plan.startA;
  b.start = plan.startB;
  a.end = plan.endA;
  b.end = plan.endB;
  return (compareLeads && plan.closest < .78) || (b.stop?.kind === "mark" && plan.closest < .5);
}

/** A guest whose partner would walk through their waiting spot can step
 * aside along the last few strides. All alternatives end at the same feet. */
function yieldOnApproach(wait: OpeningTransfer, passer: OpeningTransfer, course: Course, ground: OpeningGround, avoid: Point[], read?: Point) {
  if (!wait.route || !passer.route || wait.end >= passer.end) return;
  const clock = transferMs(wait) / (wait.end - wait.start);
  // A late putter can start a beat after the marking player, then settle
  // before the next shot. Never shift the hand contact to make room.
  const lateRead = read && wait.start > passer.start;
  const shift = lateRead ? 0 : Math.max(0, wait.start - passer.start);
  const start = lateRead ? Math.min(wait.start, passer.start + 180 / clock) : wait.start - shift;
  const passStart = passer.start + shift, passEnd = passer.end + shift;
  const end = lateRead ? 1 - 750 / clock : 1;
  const budget = (end - start) * clock;
  if (budget <= 600) return;
  const route = wait.route;
  let at = route.legs.length - 1;
  while (at > 0 && route.length - route.legs[at].start < 2.5) at--;
  if (!read && route.length - route.legs[at].start < 2.5) return;
  const direction = bearing(route.legs[at].from, wait.to);
  const prefix = route.legs.slice(1, at + 1).map(leg => leg.from);
  // Rest just off the incoming line, then walk back to the exact station
  // that starts the next shot. Use only time previously spent standing.
  const pauses = read ? [read] : [1.4, -1.4].map(side => move(move(wait.to, direction, -1), turn(direction), side));
  for (const point of pauses) {
    // Only the final two segments change. Keep their swept shoe area
    // on walkable ground and clear of the cup and recorded balls.
    const pivot = route.legs[at].from;
    // Rejoin the existing final stride so the putter crosses the line of
    // sight at the same angle and speed as before.
    const resume = lateRead && route.legs.length > 1 ? route.legs.at(-1)!.from : wait.to;
    if (!supported(ground, pivot, point, .23) || !supported(ground, point, resume, .23)) continue;
    const blocked = avoid.some(p => {
      const near = (end: Point) => {
        const dir = bearing(point, end);
        const length = Math.hypot(end.x - point.x, end.y - point.y);
        const along = (p.x - point.x) * dir.x + (p.y - point.y) * dir.y;
        const nearest = move(point, dir, Math.min(length, Math.max(0, along)));
        return Math.hypot(p.x - nearest.x, p.y - nearest.y) < .32;
      };
      return near(pivot) || near(resume);
    });
    if (blocked) continue;
    const facing = bearing(point, read && passer.stop ? passer.stop.target : wait.to);
    const approach = walkThrough(course, ground, wait.from, [...prefix, point], facing);
    const exit = walkThrough(course, ground, point, resume === wait.to ? [wait.to] : [resume, wait.to], route.nextForward);
    if (!approach || !exit) continue;
    const arrive = walkingMs(approach.profile?.effort ?? approach.length) / budget;
    const leave = 1 - walkingMs(exit.profile?.effort ?? exit.length) / budget;
    if ((leave - arrive) * budget < 600) continue;
    const passing = { point, facing, approach, exit, arrive, leave, readingLine: !!read };
    const trial = { ...wait, passing, start, end };
    let clear = true;
    let prior = Infinity, closest = Infinity;
    for (let i = 0; i <= 80; i++) {
      const t = .2 + i / 100;
      const p = feetAt(trial, t);
      const q = transferPoint(passer, clamp((t - passStart) / (passEnd - passStart)));
      const dx = p.x - q.x, dy = p.y - q.y;
      const u = Math.abs(dx - dy), v = Math.abs(dx + dy);
      const distance = Math.hypot(dx, dy);
      if (read) {
        const original = feetAt(wait, t);
        prior = Math.min(prior, Math.hypot(original.x - q.x, original.y - q.y));
        closest = Math.min(closest, distance);
      }
      if (distance < .78 || Math.max(sharedArea(u, v), sharedArea(v, u)) > .12) {
        clear = false;
        break;
      }
    }
    if (clear && (!read || closest >= prior)) {
      wait.plannedSpan ??= wait.end - wait.start;
      wait.passing = passing;
      wait.start = start;
      passer.start = passStart;
      passer.end = passEnd;
      wait.end = end;
      return;
    }
  }
}

/** Step back on the pickup side rather than crossing the returning player's
 * path. Keep their clock, including the exact beat the hand leaves the cup. */
function stepBack(trip: OpeningTransfer, to: Point, course: Course, ground: OpeningGround) {
  const pickup = trip.stop;
  if (pickup?.kind !== "pickup" || !supported(ground, pickup.point, to, .23)) return;
  const exit = walkThrough(course, ground, pickup.point, [to], bearing(to, pickup.target));
  if (!exit) return;
  const ms = transferMs(trip);
  const total = pickup.leave * ms + walkingMs(exit.profile?.effort ?? exit.length);
  const end = trip.start + (trip.end - trip.start) * total / ms;
  if (end > 1) return;
  const stop = { ...pickup, exit, arrive: pickup.arrive * ms / total, leave: pickup.leave * ms / total };
  return { ...trip, stop, to, end };
}

function feetAt(trip: OpeningTransfer, t: number) {
  return transferPoint(trip, clamp((t - trip.start) / (trip.end - trip.start)));
}

function clearPair(a: Point, b: Point) {
  const dx = a.x - b.x, dy = a.y - b.y;
  const u = Math.abs(dx - dy), v = Math.abs(dx + dy);
  return Math.hypot(dx, dy) >= .78 && Math.max(sharedArea(u, v), sharedArea(v, u)) < .12;
}

/** Reserve a single supported spot through the last replacement, putt and
 * pickup. Both turns use the same point even on an out-of-order replay. */
export function pickupRetreat(out: OpeningTransfer, incoming: OpeningTransfer, last: OpeningTransfer,
  course: Course, ground: OpeningGround) {
  if (out.stop?.kind !== "pickup" || incoming.stop?.kind !== "replace" || last.stop?.kind !== "pickup") return;
  const pin = out.stop.target;
  // Only retreat if the pickup already faces this side. A sideways
  // departure cuts across the coin even if it clears the other golfer.
  const away = bearing(out.to, pin), start = bearing(pin, out.stop.point);
  if (start.x * away.x + start.y * away.y < Math.SQRT1_2) return;
  // Stand one stride beyond the normal 1.45-tile finishing station.
  const target = move(pin, away, 2.3);
  if (!supported(ground, pin, target, .23)) return;
  for (const hole of course.holes) {
    const other = getPinPosition(hole, course.activePinRotation ?? "A") ?? hole.green;
    if (other && Math.hypot(other.x - pin.x, other.y - pin.y) > .01 &&
      Math.hypot(other.x - target.x, other.y - target.y) < 3) return;
  }
  const trial = stepBack(out, target, course, ground);
  if (!trial || clearance(target, incoming.to) < .78) return;
  // Recomputing the interval can round up by a millisecond.
  const budget = (t: OpeningTransfer) => Math.ceil(transferMs(t) * .8 / (t.end - t.start));
  if (budget(trial) !== budget(out)) return;
  let collision = false;
  for (let i = 0; i <= 80; i++) {
    const t = .2 + i / 100;
    const p = feetAt(trial, t), q = feetAt(incoming, t), prior = feetAt(out, t);
    if (Math.hypot(prior.x - q.x, prior.y - q.y) < .5) collision = true;
    if (Math.hypot(p.x - pin.x, p.y - pin.y) < .32 ||
      Math.hypot(p.x - incoming.stop.target.x, p.y - incoming.stop.target.y) < .32) return;
    if (!clearPair(p, q) || !clearPair(target, feetAt(last, t))) return;
  }
  return collision ? target : undefined;
}

/** Two independent routes between the exact same stations used for address.
 * Only movement after the ball has stopped consumes this clock. */
export function openingPairRoutes(marker: OpeningPlaybackFrame, course: Course, ground: OpeningGround) {
  const transfers = new Map<string, OpeningTransfer>();
  const pair = marker.pair;
  if (!pair) return transfers;
  const from = stationFeet(pair.start, pair.startPin ?? pair.pin, ground, course);
  // Plan the same pickup and stagger before substituting its shorter exit.
  // All later walks and detours start at the reserved, supported station.
  const end = pair.end.some((p, i) => p.retreat && !pair.start[i].finished)
    ? pair.end.map(p => ({ ...p, retreat: undefined })) : pair.end;
  const to = stationFeet(end, pair.pin, ground, course);
  const striker = pair.end.find(player => player.aim);
  for (const [i, player] of pair.end.entries()) {
    const companion = !striker && player.finished ? to[1 - i] : undefined;
    const forward = player.aim ? turn(bearing(player.lie, player.aim)) : bearing(to[i], companion ?? striker?.lie ?? pair.pin);
    const route = routeBetween(course, ground, from[i], to[i], forward, pair.pin);
    const first = player.golferId === marker.golferId;
    const before = pair.start[i];
    let action: GroundStop | undefined;
    if (route && marker.index >= 0) {
      const stop = (kind: GreenAction["kind"], target: Point) =>
        groundStop(course, ground, from[i], to[i], pair.pin, forward, kind, target);
      if (first && player.finished && !marker.shot.penaltyStrokes && marker.shot.motion?.events.at(-1)?.kind === "hole_out") {
        action = stop("pickup", pair.pin);
      } else if (player.marked && !before.marked && player.ball) {
        action = stop("mark", player.ball);
      } else if (before.marked && !player.marked && before.ball) {
        action = stop("replace", before.ball);
      }
    }
    transfers.set(player.golferId, {
      // Resolve the other addresses once per route, never per animation frame.
      markedFor: (before.marked ? before : player).markedFor?.map(({ lie, aim }) =>
        ({ lie, aim, feet: pairAddress(lie, aim, pair.pin, ground) })),
      stop: action, companion, startFacing: marker.index < 0 && from[1 - i] ? bearing(from[i], from[1 - i]) : undefined,
      from: from[i], to: to[i], route,
      start: first ? .2 : marker.index === 0 ? .56 : .36,
      end: first ? marker.index === 0 ? .63 : .84 : 1,
    });
  }
  const active = transfers.get(marker.golferId);
  const other = marker.partner && transfers.get(marker.partner.golferId);
  if (active && other && marker.index !== 0 && stagger(active, other, marker.index < 0) && striker) {
    const next = transfers.get(striker.golferId)!;
    const waiter = next === active ? other : active;
    if (other.stop?.kind === "mark" && other.markedFor && next === active && active.start > other.start &&
      active.route && active.route.length < 2.5 && !active.stop) {
      // If both walkers round the same side of the cup, the putter can
      // watch the mark from a stride off the line before taking address.
      const side = move(active.from, bearing(pair.pin, striker.lie), 1.32);
      if (clearance(side, striker.lie) >= .44) {
        yieldOnApproach(active, other, course, ground, [pair.pin, striker.lie, other.stop.target], side);
      }
    } else if (!pair.end.some(player => player.finished || player.marked)) {
      yieldOnApproach(waiter, next, course, ground, [pair.pin, ...pair.end.map(player => player.ball ?? player.lie)]);
    }
  }
  // A putter already at address can hide a partner marking at the lip.
  // Read the line from behind the leave, using the existing waiting time.
  if (active && other?.stop?.kind === "mark" && !active.stop && striker?.golferId === marker.golferId &&
    active.start <= other.start && active.end <= other.start + (other.end - other.start) * other.stop.arrive &&
    clearance(active.to, other.stop.point) < .44 && active.route && active.route.length < 2.5) {
    const read = move(striker.lie, bearing(pair.pin, striker.lie), .8);
    if (clearance(read, striker.lie) >= .44) {
      yieldOnApproach(active, other, course, ground, [pair.pin, striker.lie, other.stop.target], read);
    }
    // A short putt can put the read directly behind the marking hand.
    // Allow the same pause one step to the side, still within this walk.
    if (!active.passing && pair.end.some(player => player.markWait)) {
      const side = move(active.to, bearing(other.stop.target, other.stop.point), -1);
      if (clearance(side, striker.lie) >= .44) {
        yieldOnApproach(active, other, course, ground, [pair.pin, striker.lie, other.stop.target], side);
      }
    }
  }
  const retreat = pair.end.find(p => p.golferId === marker.golferId)?.retreat;
  if (active && retreat) {
    const adjusted = stepBack(active, retreat, course, ground);
    if (adjusted) transfers.set(marker.golferId, adjusted);
  }
  return transfers;
}

/** If the first wait coincides with the previous stance, a distant ball
 * would turn into a coin without a reach. Try the final wait for the whole
 * mark so its owner can step in once and stay clear until replacement. */
export function reserveMark(frames: OpeningPlaybackFrame[], seat: number, course: Course, ground: OpeningGround) {
  const last = frames.at(-1)!.pair!;
  const wait = stationFeet(last.start, last.pin, ground, course)[seat];
  const owner = last.start[seat];
  if (!supported(ground, owner.lie, wait, .23)) return;
  // Each end is the next start. Leave the final replacement path intact.
  const approaches = frames.slice(0, -1);
  for (const frame of approaches) frame.pair!.end[seat].markWait = wait;
  const safe = approaches.every((frame, i) => {
    const trips = openingPairRoutes(frame, course, ground);
    const putter = trips.get(frame.golferId)!;
    const partner = trips.get(owner.golferId)!;
    if (i === 0 && partner.stop?.kind !== "mark") return false;
    for (let j = 0; j <= 80; j++) {
      const t = .2 + j / 100;
      if (!clearPair(feetAt(putter, t), feetAt(partner, t))) return false;
    }
    return true;
  });
  if (!safe) {
    for (const frame of approaches) delete frame.pair!.end[seat].markWait;
  }
}

/** Reserve enough shared time for both routes, including the head start,
 * the stop at the cup or marker, and the exit to a supported stance. */
export function pairWalkingMs(routes: ReadonlyMap<string, OpeningTransfer>) {
  let ms = 950;
  for (const trip of routes.values()) {
    ms = Math.max(ms, transferMs(trip) * .8 / (trip.plannedSpan ?? (trip.end - trip.start)));
  }
  return Math.ceil(ms);
}

export interface WalkingPose {
  point: Point;
  forward: Point;
  moving: boolean;
  distance: number;
}

export function openingGolferPose(
  marker: OpeningPlaybackFrame, ground: OpeningGround, role: Role, reduced: boolean,
  ballOffset: number, route?: OpeningWalk | null, paired?: OpeningTransfer, excursion?: WalkingPose, other?: OpeningTransfer,
) {
  const { shot } = marker;
  const waiting = role === "partner";
  const stroke = openingStroke(shot.club);
  const destination = stroke === "putt" && !shot.penaltyStrokes ? shot.rest : shot.landing;
  const target = bearing(shot.from, destination);
  const plant = paired?.from ?? stance(marker, ground, role, target);
  const address = marker.addressProgress ?? 0;
  const progress = marker.progress;
  const transfer = progress >= 1 && !reduced ? clamp(marker.transferProgress ?? 0) : 0;
  const leg = paired ? clamp((transfer - paired.start) / (paired.end - paired.start)) : 0;
  const walkMs = marker.transferDurationMs == null ? undefined
    : marker.transferDurationMs * (paired ? paired.end - paired.start : .8);
  const transit = paired && leg > 0 && !excursion ? transferLeg(paired, leg) : null;
  const stop = transit && !transit.route ? paired?.stop : undefined;
  const handAction = stop && transit ? greenHand({ kind: stop.kind, target: stop.target, progress: transit.u }) : null;
  const reach = handAction?.reach ?? 0;
  const change = paired?.stop;
  const marked = !change || change.kind === "pickup" ? undefined : change.kind === "mark"
    ? leg >= (change.arrive + change.leave) / 2 : leg < (change.arrive + change.leave) / 2;
  const pause = paired?.stop ?? paired?.passing;
  const resting = transit && !transit.route ? pause : undefined;
  const leavingStop = transit?.route && transit.route === pause?.exit;
  const startFacing = paired?.startFacing ?? (waiting ? bearing(plant, destination) : turn(target));
  const walk = excursion ? {
    point: excursion.point, forward: excursion.forward, departure: 1, arrival: 0,
    amount: Number(excursion.moving && !reduced), phase: excursion.distance / WALK_CYCLE_TILES,
  } : resting ? {
    point: resting.point, forward: faceBetween(startFacing, resting.facing, resting.approach ? 1 : ease(transit!.u / .3)),
    amount: 0, phase: 0, departure: 1, arrival: 0,
  } : transit?.route
    ? walkSample(transit.route, .2 + .8 * transit.u,
      leavingStop ? pause!.facing : startFacing,
      walkMs == null ? undefined : walkMs * transit.span)
    : !waiting && marker.walkTo && route && transfer > .2 ? walkSample(route, transfer, turn(target), walkMs) : null;
  // No walkable connection (for example, an island with no bridge).
  // Dissolve between supported stances, never stride across the water.
  const disconnected = !excursion && paired && !paired.route && Math.hypot(paired.to.x - plant.x, paired.to.y - plant.y) > 1e-6;
  const opacity = disconnected ? ease((Math.abs(leg - .5) - .1) / .4) : 1;
  const foot = walk?.point ?? (disconnected && leg > .5 ? paired.to : plant);
  const gait = walk?.amount ?? 0;
  // A board frozen on the previous shot must not leave the walking
  // player swinging a club, celebrating, or reaching for a distant ball.
  const betweenHoles = marker.index < 0;
  // Keep the club in hand through both steps of a short green read.
  const carryBag = !paired?.passing?.readingLine &&
    ((!!paired?.passing && leg > 0) || (!paired?.stop && gait > .5 && stroke !== "putt"));
  const carrying = !!excursion || betweenHoles || (!!paired?.companion && leg === 1) || carryBag;
  const handsFree = waiting || carrying;
  const backswing = reduced || handsFree || progress > 0 ? 0 :
    ease((address - .29) / .43) * (1 - ease((address - .74) / .26));
  const follow = handsFree || reduced || leavingStop ? 0 : ease(progress / (stroke === "putt" ? .12 : .095)) * (1 - (walk?.departure ?? 0));
  const watch = handsFree ? 1 : reduced ? Number(progress > 0) :
    ease((progress - (stroke === "putt" ? .26 : .2)) / .23) * (marker.walkAim ? 1 - (walk?.arrival ?? 0) : 1);
  // A physical sink owns the acknowledgement, including a chip-in. Automatic
  // putts in a score receipt must never manufacture a celebration.
  const holed = !shot.penaltyStrokes && (shot.motion
    ? shot.motion.events.at(-1)?.kind === "hole_out" : shot.lieAfter === "cup");
  const rested = shot.motion?.events.at(-1)?.kind === "rest" && stroke !== "putt";
  const trouble = rested && (shot.lieAfter === "sand" || shot.lieAfter === "deep_rough");
  const observed = shot.penaltyStrokes > 0 || trouble ? "disappointed"
    : holed || (rested && shot.lieAfter === "green") ? "pleased" : marker.resultReaction;
  // The partner saves the bigger gesture for a green found or a real miss;
  // routine fairway shots retain their quiet ball-following pose.
  const shared = observed === "disappointed" || holed || (stroke !== "putt" && shot.lieAfter === "green");
  const reaction = betweenHoles || excursion || !transfer || marker.complete || (waiting && !shared) ? null : observed ?? null;
  const reactionEnd = waiting ? Math.min(paired?.start ?? .4, .4) : marker.walkTo || paired ? .2 : .54;
  const responseTime = transfer / reactionEnd;
  // A short held gesture reads at normal zoom without a repeated wave cycle.
  const pulse = reaction ? ease(responseTime / .25) * (1 - ease((responseTime - .65) / .35)) : 0;
  const lift = reaction === "pleased" ? pulse : 0;
  const drop = reaction === "disappointed" ? pulse : 0;
  const partnerAddress = bearing(foot, shot.from);
  const partnerWatch = bearing(foot, marker.ball ?? destination);
  const partnerTurn = faceBetween(partnerAddress, partnerWatch, reduced ? 0 : ease((progress - .04) / .32));
  const observe = betweenHoles ? startFacing : waiting ? faceBetween(partnerTurn, partnerAddress, pulse) : turn(target);
  const forward = walk?.forward ?? (paired?.companion
    ? faceBetween(observe, bearing(foot, paired.companion), ease((leg - .55) / .45)) : observe);
  const stepTo = move(move(foot, target, .19), forward, .13);
  const step = handsFree || paired || marker.walkTo || shot.penaltyStrokes || !transfer ||
    !supported(ground, foot, stepTo, .14) ? 0 : ease((transfer - .54) / .46);
  const base = move(move(foot, target, .095 * step), forward, .065 * step);
  const side = { x: forward.y, y: -forward.x };
  const face = waiting ? (reduced ? 0 : ease((progress - .035) / .3)) : watch;
  let facing = betweenHoles ? forward : waiting ? walk?.forward ?? (marker.pair ? forward : bearing(foot, move(shot.from, target, face * 3))) : walk ? faceBetween(target, forward, walk.departure) : target;
  // A glance follows the other golfer's actual feet. Keep the trunk,
  // planted shoe and bag aligned with the route, even when looking back.
  if (other && marker.speakingId && gait && !excursion && !betweenHoles && !reduced) {
    const buddy = transferPoint(other, clamp((transfer - other.start) / (other.end - other.start)));
    const near = 1 - ease((Math.hypot(buddy.x - foot.x, buddy.y - foot.y) - 2) / 2);
    const ms = (transfer - .2) * (marker.transferDurationMs ?? 0);
    const glance = ease(ms / 520) * (1 - ease((ms - 2300) / 1000));
    facing = faceBetween(facing, bearing(foot, buddy), .36 * gait * near * glance);
  }
  const project = (p: Point) => {
    const adjusted = ground.renderPoint?.(p) ?? p;
    return tileCenterIso(adjusted.x, adjusted.y, ground.surfaceHeightAt(adjusted.x + .5, adjusted.y + .5), ground.rotation);
  };
  const center = project(base);
  // Vertical dimensions in logical pixels. Only the soles and ball sample the
  // terrain independently. A slope must not stretch the torso, arms or club.
  const joint = (s: number, f: number, h: number): Joint => {
    const delta = worldToIso(s * side.x + f * forward.x, s * side.y + f * forward.y, 0, ground.rotation);
    return { x: center.x + delta.x, y: center.y + delta.y - h, depth: delta.y };
  };
  const angle = stroke === "full" ? 1 : stroke === "pitch" ? .42 : .085;
  const wind = (follow - backswing) * angle;
  // The lower body changes direction before the shoulders unwind. Use
  // the shot cursor for both turns so pause, replay and contact stay exact.
  const full = stroke === "full" && !reduced && !handsFree;
  const hipLead = full ? ease(((progress > 0 ? 1 : address) - .66) / .26) * (1 - gait) : 0;
  const release = full ? ease(progress / .13) * (1 - gait) : 0;
  const load = full ? backswing * (1 - hipLead) : 0;
  // The finisher opens a hand, the partner answers with a nod. A small
  // change of weight follows. Both settle before their first walking step.
  const idle = !reduced && !excursion && paired?.companion && marker.complete && !betweenHoles
    ? marker.farewell ?? 0 : 0;
  const beat = (start: number, span: number) => idle <= start || idle >= start + span ? 0
    : Math.sin(Math.PI * (idle - start) / span) ** 2;
  const talk = beat(waiting ? .48 : .08, .28);
  const nod = beat(waiting ? .27 : .69, .15);
  const shift = beat(waiting ? .18 : .33, .62);
  const weight = .04 * hipLead + .035 * release - .018 * load + (waiting ? -.055 : .055) * shift;
  const read = !handsFree && !reduced && marker.readProgress != null && !progress
    ? ease(marker.readProgress / .32) * (1 - ease((marker.readProgress - .55) / .45)) : 0;
  const crouch = reach + read * .62;
  const lean = waiting && stroke === "putt" && !excursion && !betweenHoles && !reduced
    ? ease((progress - .15) / .42) * (1 - ease((progress - .84) / .16)) : 0;
  const bend = handsFree ? .072 * lean + .22 * reach + .028 * nod : .22 * reach + .055 * read +
    (stroke === "putt" ? .155 : .12) * (1 - watch) * (1 - Math.abs(wind) * .62);
  const stride = Math.sin((walk?.phase ?? 0) * Math.PI * 2) * gait;
  const twist = (handsFree ? 0 : mix(wind * .72, .78, watch) * (1 - gait)) + stride * .16;
  const shoulderHeight = 30 - crouch * 8 - bend * 13 - drop * 1.5 + Math.abs(stride) * .64;
  // Rest the bag beside the planted feet during the post-hole exchange.
  // The partners lift it in succession before turning for the next tee.
  const rest = ease((idle - (waiting ? .055 : 0)) / .14) * (1 - ease((idle - (waiting ? .76 : .83)) / .16));
  // Keep the bag against the back when reaching next to a second ball.
  // Settle the strap on approach, then let it swing free on departure.
  let tuck = 0;
  if (waiting && !excursion && change?.kind === "mark" && change.approach && leg > 0 && leg < 1) {
    const { point, facing } = change;
    // The untucked pocket sits between heel and rim. Check both axes
    // so turning the camera cannot change which shoulder carries it.
    const pocket = move(move(point, turn(facing), .16), facing, -.1);
    if (Math.hypot(point.x - shot.rest.x, point.y - shot.rest.y) < .5 &&
      clearance(pocket, shot.rest) < .09 && clearance(point, shot.rest) > .2) {
      tuck = ease(2 * leg / change.arrive - 1) * (1 - ease(3 * (leg - change.leave) / (1 - change.leave)));
    }
  }
  const bag = handsFree ? {
    base: joint(-.15 - .13 * rest + (.12 + .08 * reach) * tuck, -.108 + .04 * tuck, 8 - rest * 7.5 + tuck),
    rim: joint(-.178 - .06 * rest + (.06 + .03 * reach) * tuck, -.08, 23.8 - rest * 7.5 - 2 * reach * tuck),
    strap: joint(.08 - .27 * rest, -.03, shoulderHeight - 11 * rest),
  } : null;
  const waist = joint(.02 * wind + weight, 0, 18.6 - crouch * 5);
  const chest = joint(.032 * wind + .04 * release, bend, shoulderHeight);
  const head = joint(.035 * wind + weight * shift, bend * 1.3 + .026, shoulderHeight + 4.7 - nod * 2.6 - drop * 1.9 - (holed && !waiting ? pulse * 1.5 : 0));
  const attention = handsFree ? 1 : Math.max(read, watch);
  const look = worldToIso(mix(forward.x, facing.x, attention), mix(forward.y, facing.y, attention), 0, ground.rotation);
  const feet = [-1, 1].map(sign => {
    const trail = sign < 0;
    const spread = sign * (waiting ? .071 : .096);
    const phase = ((walk?.phase ?? 0) + (trail ? .5 : 0)) % 1;
    const swing = clamp((phase - .5) * 2);
    const offset = WALK_CYCLE_TILES * (phase < .5 ? .25 - phase : -.25 + .5 * ease(swing)) * gait;
    const point = move(move(foot, side, spread + (trail ? step * .19 : 0)), forward, offset + (trail ? step * .13 : 0));
    const ankle = project(point);
    const raised = (trail ? Math.sin(step * Math.PI) * 2.25 : 0) + Math.sin(swing * Math.PI) * 2.7 * gait;
    return {
      ankle: { ...ankle, y: ankle.y - raised, depth: ankle.y - center.y },
      toe: joint(spread - sign * .095 * step, .047 - sign * .065 * step + offset, 0),
      knee: joint(sign * (.082 - .05 * step), bend * .49 + raised * .018 - sign * .04 * step + offset * .57, 9.6 - crouch * 2.2 + raised * .55),
      hip: joint(sign * .058 + weight, 0, 18.2 - crouch * 5),
    };
  });
  const grip = joint(mix(.015 + wind * .29, .145, watch), mix(.19 - Math.abs(wind) * .14, .045, watch),
    mix(17.7 + Math.abs(wind) ** 1.7 * 15.2, 18.5, watch));
  const ball = project(walk && marker.walkTo ? marker.walkTo : shot.from);
  const home = { x: ball.x, y: ball.y - ballOffset };
  // Rotate the shaft around the grip. The retained ball is the zero-angle
  // endpoint, even on a slope or at a shortened stance near a hazard.
  const direction = worldToIso(side.x, side.y, 0, ground.rotation);
  const baseGrip = joint(.015, .19, 17.7);
  // The hands drop into the slot first. The clubhead keeps its angle
  // through the transition, then releases through the retained ball.
  const lag = full && progress === 0 ? ease((address - .72) / .15) * (1 - ease((address - .87) / .13)) : 0;
  const radians = wind * (full ? 2.75 : 2.27) - lag * .65;
  const shaftArc = Math.sin(radians) * .39;
  const club = handsFree ? null : {
    x: mix(grip.x + (home.x - baseGrip.x) * Math.cos(radians) + direction.x * shaftArc, grip.x + direction.x * .05, watch),
    y: mix(grip.y + (home.y - baseGrip.y) * Math.cos(radians) + direction.y * shaftArc, grip.y + 15.5, watch),
  };
  if (club && gait) {
    const carry = joint(.18, -.28 + stride * .06, 6.4);
    club.x = mix(club.x, carry.x, gait);
    club.y = mix(club.y, carry.y, gait);
  }
  // The positive side is the player's left, toward the target. Keep the
  // gloved hand above the trail hand along the shaft as it changes angle.
  const shaftX = (club?.x ?? grip.x) - grip.x;
  const shaftY = (club?.y ?? grip.y) - grip.y;
  const shaftLength = Math.max(1, Math.hypot(shaftX, shaftY));
  const arms = [-1, 1].map(sign => {
    const shoulder = joint(sign * .119 * Math.cos(twist), bend - sign * .119 * Math.sin(twist), shoulderHeight + sign * wind * .85);
    const gesture = waiting && sign > 0 ? pulse : !waiting && (holed || trouble || shot.penaltyStrokes > 0) && sign < 0 ? pulse : 0;
    // One free hand: an open salute to a good leave, a hand to the cap on a
    // miss, or the striker's small cap acknowledgement after the ball sinks.
    const relaxed = joint(sign * mix(.135, waiting && !drop ? .22 : .045, gesture),
      .05 + lift * .08 + sign * stride * .102,
      mix(18.2 + (waiting ? 0 : lift * 7) + (sign < 0 ? step * .9 : 0), waiting && !drop ? 38 : 34, gesture));
    const release = handsFree ? 1 : sign < 0 ? watch : 0;
    const hand = {
      x: mix(grip.x - sign * .86 * shaftX / shaftLength, relaxed.x, release),
      y: mix(grip.y - sign * .86 * shaftY / shaftLength, relaxed.y, release),
      depth: mix(grip.depth, relaxed.depth, release),
    };
    if (sign > 0 && talk) {
      const palm = joint(.19, .26, 24);
      hand.x = mix(hand.x, palm.x, talk);
      hand.y = mix(hand.y, palm.y, talk);
      hand.depth = mix(hand.depth, palm.depth, talk);
    }
    if (sign < 0 && rest && bag) {
      hand.x = mix(hand.x, bag.strap.x, rest);
      hand.y = mix(hand.y, bag.strap.y, rest);
      hand.depth = mix(hand.depth, bag.strap.depth, rest);
    }
    if (sign < 0 && reach && stop) {
      const cup = project(stop.target);
      hand.x = mix(hand.x, cup.x, reach);
      hand.y = mix(hand.y, cup.y - 4.8, reach);
      hand.depth = mix(hand.depth, cup.y - center.y, reach);
    }
    const tuck = sign < 0 ? lag : 0;
    const elbow = joint(sign * (.145 - .065 * tuck), bend + .068 - .04 * tuck, shoulderHeight - 6.6);
    elbow.x = mix(elbow.x, hand.x, .34);
    elbow.y = mix(elbow.y, hand.y, .32) + Math.abs(wind) * 1.7;
    return { shoulder, elbow, hand };
  });
  return { role, opacity, golferId: waiting ? marker.partner!.golferId : marker.golferId, stroke, foot, center,
    marked, recoveredBall: handAction?.ball ?? false,
    feet, waist, chest, head, look, arms, grip, club, bag, watch, step, gait, reaction: pulse > 0 ? reaction : null };
}

export type OpeningGolferPose = ReturnType<typeof openingGolferPose>;
