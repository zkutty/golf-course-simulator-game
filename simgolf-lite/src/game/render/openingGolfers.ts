import type { Course, Point } from "../models/types";
import { findWalkPathCells } from "../live/walkPath";
import type { OpeningPlaybackFrame } from "../onboarding/openingDemo";
import { tileCenterIso, worldToIso, type IsoRotation } from "./iso";

/** Presentation only. All timing comes from this one retained playback frame.
 * Coordinates use the reviewed natural-golfer proportions (64.1 model units,
 * 26/48 scale) with a slightly larger silhouette for the invited pair. */
export interface OpeningGround {
  rotation: IsoRotation;
  surfaceHeightAt(x: number, y: number): number;
  walkable(x: number, y: number): boolean;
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
  const cells = findWalkPathCells(course, from, to, 8_192);
  if (!cells || cells.length > 256) return null;
  const legs: WalkLeg[] = [];
  let cursor = from;
  let length = 0;
  for (const end of [...cells, to]) {
    const distance = Math.hypot(end.x - cursor.x, end.y - cursor.y);
    if (distance < 1e-6) continue;
    // A short local adjustment may approach a boundary more closely than
    // a full stride. The interior path retains the complete shoe envelope.
    if (!supported(ground, cursor, end, cursor === from || end === to ? .14 : .23)) return null;
    legs.push({ from: cursor, direction: bearing(cursor, end), start: length, end: length + distance });
    length += distance;
    cursor = end;
  }
  return legs.length ? { legs, length, nextForward: walkAim ? turn(nextTarget) : bearing(to, walkTo) } : null;
}

function faceBetween(a: Point, b: Point, progress: number): Point {
  const angle = Math.atan2(a.y, a.x) + Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y) * progress;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

function walkSample(route: OpeningWalk, transfer: number, startForward: Point) {
  const u = clamp((transfer - .2) / .8);
  // Ease the first and last tenth without lingering at every routed tile.
  const distance = route.length * (u < .1 ? u * u * 5 : u > .9 ? .9 - (1 - u) ** 2 * 5 : u - .05) / .9;
  const n = route.legs.findIndex(leg => leg.end >= distance - 1e-8);
  const index = n < 0 ? route.legs.length - 1 : n;
  const leg = route.legs[index];
  const point = move(leg.from, leg.direction, distance - leg.start);
  const arrival = ease((u - .85) / .15);
  const departure = ease(u / .13);
  const amount = departure * (1 - arrival);
  const turnIn = ease((distance - leg.start) / Math.min(.28, leg.end - leg.start));
  const tangent = index ? faceBetween(route.legs[index - 1].direction, leg.direction, turnIn) : leg.direction;
  const forward = faceBetween(faceBetween(startForward, tangent, departure), route.nextForward, arrival);
  // Distance, never ticker time, owns the gait. Long compressed transfers
  // have a bounded cycle count instead of trying to replay every step.
  const cycles = Math.min(7, route.length / .68);
  const phase = distance / route.length * cycles;
  return { point, forward, amount, phase, arrival, departure };
}

export function openingGolferPose(
  marker: OpeningPlaybackFrame, ground: OpeningGround, role: Role, reduced: boolean,
  ballOffset: number, route?: OpeningWalk | null,
) {
  const { shot } = marker;
  const waiting = role === "partner";
  const stroke = openingStroke(shot.club);
  const destination = stroke === "putt" && !shot.penaltyStrokes ? shot.rest : shot.landing;
  const target = bearing(shot.from, destination);
  const plant = stance(marker, ground, role, target);
  const address = marker.addressProgress ?? 0;
  const progress = marker.progress;
  const transfer = progress >= 1 && !reduced ? clamp(marker.transferProgress ?? 0) : 0;
  const walk = !waiting && marker.walkTo && route && transfer > .2 ? walkSample(route, transfer, turn(target)) : null;
  const foot = walk?.point ?? plant;
  const gait = walk?.amount ?? 0;
  const backswing = reduced || waiting || progress > 0 ? 0 :
    ease((address - .29) / .43) * (1 - ease((address - .74) / .26));
  const follow = waiting || reduced ? 0 : ease(progress / (stroke === "putt" ? .12 : .095)) * (1 - (walk?.departure ?? 0));
  const watch = waiting ? 1 : reduced ? Number(progress > 0) :
    ease((progress - (stroke === "putt" ? .26 : .2)) / .23) * (marker.walkAim ? 1 - (walk?.arrival ?? 0) : 1);
  const reaction = waiting || !transfer || marker.complete ? null :
    shot.penaltyStrokes > 0 ? "disappointed" : marker.resultReaction ?? null;
  const reactionEnd = marker.walkTo ? .2 : .54;
  const pulse = reaction && transfer < reactionEnd ? Math.sin(Math.PI * transfer / reactionEnd) : 0;
  const lift = reaction === "pleased" ? pulse : 0;
  const drop = reaction === "disappointed" ? pulse : 0;
  const forward = walk?.forward ?? (waiting ? bearing(foot, shot.from) : turn(target));
  const stepTo = move(move(foot, target, .19), forward, .13);
  const step = waiting || marker.walkTo || shot.penaltyStrokes || !transfer ||
    !supported(ground, foot, stepTo, .14) ? 0 : ease((transfer - .54) / .46);
  const base = move(move(foot, target, .095 * step), forward, .065 * step);
  const side = { x: forward.y, y: -forward.x };
  const face = waiting ? (reduced ? 0 : ease((progress - .035) / .3)) : watch;
  const facing = waiting ? bearing(foot, move(shot.from, target, face * 3)) : walk ? faceBetween(target, forward, walk.departure) : target;
  const project = (p: Point) => tileCenterIso(p.x, p.y, ground.surfaceHeightAt(p.x + .5, p.y + .5), ground.rotation);
  const center = project(base);
  // Vertical dimensions in logical pixels. Only the soles and ball sample the
  // terrain independently. A slope must not stretch the torso, arms or club.
  const joint = (s: number, f: number, h: number): Joint => {
    const delta = worldToIso(s * side.x + f * forward.x, s * side.y + f * forward.y, 0, ground.rotation);
    return { x: center.x + delta.x, y: center.y + delta.y - h, depth: delta.y };
  };
  const angle = stroke === "full" ? 1 : stroke === "pitch" ? .42 : .085;
  const wind = (follow - backswing) * angle;
  const bend = waiting ? 0 : (stroke === "putt" ? .155 : .12) * (1 - watch) * (1 - Math.abs(wind) * .62);
  const stride = Math.sin((walk?.phase ?? 0) * Math.PI * 2) * gait;
  const twist = waiting ? 0 : mix(wind * .72, .78, watch) * (1 - gait) + stride * .16;
  const shoulderHeight = 30 - bend * 13 - drop * 1.5 + Math.abs(stride) * .64;
  const bag = waiting ? {
    base: joint(-.15, -.108, 8), rim: joint(-.178, -.08, 23.8),
    strap: joint(.08, -.03, shoulderHeight),
  } : null;
  const waist = joint(.02 * wind, 0, 18.6);
  const chest = joint(.032 * wind, bend, shoulderHeight);
  const head = joint(.035 * wind, bend * 1.3 + .026, shoulderHeight + 4.7 - drop * 1.9);
  const look = worldToIso(mix(forward.x, facing.x, waiting ? 1 : watch), mix(forward.y, facing.y, waiting ? 1 : watch), 0, ground.rotation);
  const feet = [-1, 1].map(sign => {
    const trail = sign < 0;
    const spread = sign * (waiting ? .071 : .096);
    const phase = ((walk?.phase ?? 0) + (trail ? .5 : 0)) % 1;
    const swing = clamp((phase - .5) * 2);
    const offset = (phase < .5 ? .17 - .68 * phase : -.17 + .34 * ease(swing)) * gait;
    const point = move(move(foot, side, spread + (trail ? step * .19 : 0)), forward, offset + (trail ? step * .13 : 0));
    const ankle = project(point);
    const raised = (trail ? Math.sin(step * Math.PI) * 2.25 : 0) + Math.sin(swing * Math.PI) * 2.7 * gait;
    return {
      ankle: { ...ankle, y: ankle.y - raised, depth: ankle.y - center.y },
      toe: joint(spread - sign * .095 * step, .047 - sign * .065 * step + offset, 0),
      knee: joint(sign * (.082 - .05 * step), bend * .49 + raised * .018 - sign * .04 * step + offset * .57, 9.6 + raised * .55),
      hip: joint(sign * .058, 0, 18.2),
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
  const radians = wind * 2.27;
  const shaftArc = Math.sin(radians) * .39;
  const club = waiting ? null : {
    x: mix(grip.x + (home.x - baseGrip.x) * Math.cos(radians) + direction.x * shaftArc, grip.x + direction.x * .05, watch),
    y: mix(grip.y + (home.y - baseGrip.y) * Math.cos(radians) + direction.y * shaftArc, grip.y + 15.5, watch),
  };
  if (club && gait) {
    const carry = joint(.18, -.28 + stride * .06, 6.4);
    club.x = mix(club.x, carry.x, gait);
    club.y = mix(club.y, carry.y, gait);
  }
  const arms = [-1, 1].map(sign => {
    const shoulder = joint(sign * .119 * Math.cos(twist), bend - sign * .119 * Math.sin(twist), shoulderHeight + sign * wind * .85);
    const relaxed = joint(sign * .135, .05 + lift * .08 + sign * stride * .102, 18.2 + lift * 7 + (sign < 0 ? step * .9 : 0));
    const release = waiting ? 1 : sign < 0 ? watch : 0;
    const hand = {
      x: mix(grip.x, relaxed.x, release), y: mix(grip.y + sign * .52, relaxed.y, release),
      depth: mix(grip.depth, relaxed.depth, release),
    };
    const elbow = joint(sign * .145, bend + .068, shoulderHeight - 6.6);
    elbow.x = mix(elbow.x, hand.x, .34);
    elbow.y = mix(elbow.y, hand.y, .32) + Math.abs(wind) * 1.7;
    return { shoulder, elbow, hand };
  });
  return { role, golferId: waiting ? marker.partner!.golferId : marker.golferId, stroke, foot, center,
    feet, waist, chest, head, look, arms, grip, club, bag, watch, step, gait, reaction: pulse > 0 ? reaction : null };
}

export type OpeningGolferPose = ReturnType<typeof openingGolferPose>;
