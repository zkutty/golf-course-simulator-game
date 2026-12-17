import type { PlayerPlayableRound, PlayerRoundCourseSnapshot, PlayerShotTrace } from "../../game/models/playerProTypes";
import { createGreenRolloutHeightSampler } from "../../game/greens/greenRollout";
import { ISO_ROTATIONS, worldToIso, type IsoRotation } from "../../game/render/iso";
import { ELEVATION_STEP_YARDS } from "../../game/rules/obstacleCollision";
import { decodeControlledRoundSnapshotV2 } from "../../game/rules/roundSnapshot";
import { isValidRetainedShotMotionV1, type RetainedShotMotionV1 } from "../../game/rules/shotMotion";
import type { playerStrokeTimeline } from "../../game/playerPro/shotPlayback";

type Point = { x: number; y: number };
type Route = undefined | null | { points: readonly Point[] };
type Watcher = { point: Point; elevation: number; partner: boolean };
type Segment = { a: Point; b: Point; width: number; height: number };
type Candidate = { watcher: Watcher; screens: Point[] };
type Prepared = { candidates: Candidate[]; height: (point: Point) => number; legal: (point: Point) => boolean };
const EMPTY_ROUTES: readonly Route[] = [];
const prepared = new WeakMap<PlayerPlayableRound, Prepared | null>();
const answers = new WeakMap<PlayerPlayableRound, { routes: readonly Route[]; answer: Watcher | null }>();
const presentationRounds = new WeakMap<PlayerShotTrace, PlayerPlayableRound>();
const heights = new WeakMap<PlayerRoundCourseSnapshot, (point: Point) => number>();
const validMotions = new WeakMap<RetainedShotMotionV1, boolean>();
const WALKABLE = new Set(["green", "fairway", "rough", "tee", "path"]);
const DIRECTIONS = Array.from({ length: 16 }, (_, index) => ({
  x: Math.cos(index * Math.PI / 8), y: Math.sin(index * Math.PI / 8),
}));

function finite(point: Point | null | undefined): point is Point {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y);
}

function motion(value: RetainedShotMotionV1 | undefined, holeId: string): value is RetainedShotMotionV1 {
  if (!value || value.identity?.holeId !== holeId) return false;
  let valid = validMotions.get(value);
  if (valid === undefined) {
    valid = isValidRetainedShotMotionV1(value);
    validMotions.set(value, valid);
  }
  return valid;
}

function retained(trace: PlayerShotTrace | undefined, holeId: string): RetainedShotMotionV1[] | null {
  if (!trace || trace.holeId !== holeId || !motion(trace.sharedOutcome?.motion, holeId)) return null;
  const putts = trace.greenPutting?.strokes ?? [];
  if (!Array.isArray(putts) || putts.length > 32 || trace.sharedOutcome!.motion!.identity.shotId !== trace.id
    || (trace.greenPutting && (!trace.greenPutting.strokes || trace.greenPutting.fallback))) return null;
  const result = [trace.sharedOutcome!.motion!, ...putts];
  return result.every(value => motion(value, holeId)) ? result : null;
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}

/** Segment against the golfer's expanded screen rectangle, including the head. */
function overlaps(point: Point, segment: Segment): boolean {
  let near = 0, far = 1;
  for (const axis of ["x", "y"] as const) {
    const radius = axis === "x" ? segment.width : segment.height;
    const delta = segment.b[axis] - segment.a[axis];
    const offset = segment.a[axis] - point[axis];
    if (Math.abs(delta) < 1e-9) {
      if (Math.abs(offset) > radius) return false;
    } else {
      const first = (-radius - offset) / delta, last = (radius - offset) / delta;
      near = Math.max(near, Math.min(first, last));
      far = Math.min(far, Math.max(first, last));
      if (near > far) return false;
    }
  }
  return true;
}

function project(point: Point, elevation: number, rotation: IsoRotation): Point {
  return worldToIso(point.x + .5, point.y + .5, elevation, rotation);
}

function addPath(targets: Segment[][], points: readonly Point[], height: (point: Point) => number, width: number): boolean {
  if (!Array.isArray(points) || points.length > 4096 || points.some(point => !finite(point))) return false;
  for (let r = 0; r < ISO_ROTATIONS.length; r++) {
    let previous: Point | undefined;
    for (const point of points) {
      const screen = project(point, height(point), ISO_ROTATIONS[r]);
      targets[r].push({ a: previous ?? screen, b: screen, width, height: 38 });
      previous = screen;
    }
  }
  return true;
}

function prepare(round: PlayerPlayableRound): Prepared | null {
  const partner = round.practicePartner, course = round.course, shot = round.pendingShot;
  if (!partner || partner.version !== 1 || !round.opponent || round.kind !== "exhibition"
    || !round.id.startsWith("practice-") || round.phase !== "flight" || !shot
    || course.holes.length !== 1 || !Array.isArray(partner.shots) || !Array.isArray(round.shots)
    || !Number.isInteger(course.width) || !Number.isInteger(course.height) || course.width < 1 || course.height < 1
    || !Array.isArray(course.tiles) || !Array.isArray(course.elevations) || !Array.isArray(course.obstacles)) return null;
  const hole = course.holes[0];
  if (!hole || !finite(hole.pin) || typeof shot.id !== "string" || shot.holeId !== hole.id) return null;
  const playing = partner.status === "playing";
  if (playing !== shot.id.startsWith("partner-shot-")
    || (!playing && partner.status !== "waiting" && partner.status !== "holed")) return null;
  const other = retained((playing ? round.shots : partner.shots).at(-1), hole.id);
  const active = retained(shot, hole.id);
  if (!other || !active) return null;
  const putts = active.filter(value => value.identity.club === "Putter");
  if (!putts.length) return null;
  const last = other.at(-1)!;
  const holed = last.events.at(-1)?.kind === "hole_out";
  const declaredHoled = playing ? round.scorecard[0]?.complete === true : partner.status === "holed";
  const origin = last.physicalRest.point;
  if (holed !== declaredHoled || last.reliefPosition
    || (holed && Math.hypot(origin.x - hole.pin.x, origin.y - hole.pin.y) > .15)
    || (!holed && playing && (!finite(round.ball) || Math.hypot(origin.x - round.ball.x, origin.y - round.ball.y) > .001))) return null;
  // Never bring a player forward from an old, distant lie just to fill the frame.
  if (!holed && !putts.some(value => Math.hypot(origin.x - value.from.point.x, origin.y - value.from.point.y) <= 3)) return null;

  let height = heights.get(course);
  if (!height) {
    height = createGreenRolloutHeightSampler({ ...course, holes: [] }, course.greenSnapshot?.surface);
    heights.set(course, height);
  }
  const rules = round.rulesSnapshot ?? course.rulesSnapshot;
  const decoded = rules ? decodeControlledRoundSnapshotV2(rules) : null;
  if (decoded && (!decoded.ok || rules!.width !== course.width || rules!.height !== course.height)) return null;
  const mask = decoded?.ok ? decoded.value : null;
  const legal = (point: Point) => {
    if (point.x < 0 || point.y < 0 || point.x >= course.width || point.y >= course.height) return false;
    const index = Math.floor(point.y) * course.width + Math.floor(point.x);
    return WALKABLE.has(course.tiles[index]) && Number.isFinite(course.elevations[index])
      && (!mask || (mask.inBounds[index] && mask.penaltyComponents[index] === 0));
  };
  if (!legal(origin) || course.obstacles.some(obstacle => !finite(obstacle))) return null;
  const targets: Segment[][] = ISO_ROTATIONS.map(() => []);
  addPath(targets, [hole.pin], height, 20);
  for (const value of active) {
    addPath(targets, value.groundPath.map(sample => sample.point), height, 20);
    if (value.identity.club === "Putter") addPath(targets, [value.from.point], height, 34);
  }
  const candidates: Candidate[] = [];
  // Prefer cardinal positions: their silhouettes stay beside the action in all
  // four camera views. Only a short, straight, connected step is permitted.
  for (const radius of [1.25, 1.5, 1.8, 2.1]) {
    for (const index of [0, 4, 8, 12, 1, 3, 5, 7, 9, 11, 13, 15, 2, 6, 10, 14]) {
      const direction = DIRECTIONS[index];
      const point = { x: origin.x + direction.x * radius, y: origin.y + direction.y * radius };
      let safe = true, previousHeight = last.physicalRest.heightYards / ELEVATION_STEP_YARDS;
      for (let step = 0; step <= Math.ceil(radius / .08) && safe; step++) {
        const t = step / Math.ceil(radius / .08);
        const sample = { x: origin.x + (point.x - origin.x) * t, y: origin.y + (point.y - origin.y) * t };
        const elevation = height(sample);
        safe = legal(sample) && Math.abs(elevation - previousHeight) <= .4;
        // A little corridor width prevents grazing a hazard corner.
        for (const [dx, dy] of [[.18, 0], [-.18, 0], [0, .18], [0, -.18]]) {
          if (!legal({ x: sample.x + dx, y: sample.y + dy })) safe = false;
        }
        previousHeight = elevation;
      }
      if (!safe || course.obstacles.some(obstacle => distanceToSegment(obstacle, origin, point)
        < (obstacle.type === "tree" ? 1 : .85))) continue;
      // An unobstructed local sightline to the cup, not a viewpoint behind a tree.
      if (course.obstacles.some(obstacle => distanceToSegment(obstacle, point, hole.pin)
        < (obstacle.type === "tree" ? .9 : .7))) continue;
      const elevation = height(point);
      const screens = ISO_ROTATIONS.map(rotation => project(point, elevation, rotation));
      if (screens.some((screen, r) => targets[r].some(segment => overlaps(screen, segment)))) continue;
      candidates.push({ watcher: { point, elevation, partner: !playing }, screens });
    }
  }
  return { candidates, height, legal };
}

/** Presentation only. The caller gates on the currently playing retained putt.
 * Frozen round/route identities cache safety work; returned points are raw
 * player coordinates. Every accepted position is clear in all four rotations. */
export function practiceWatcher(round: PlayerPlayableRound, rotation: IsoRotation, routes: readonly Route[] = EMPTY_ROUTES): Watcher | null {
  if (!ISO_ROTATIONS.includes(rotation)) return null;
  // The playback cursor replaces the round object during a swing. Reuse its
  // safety proof when only that display clock changed, never across handoffs.
  if (round.pendingShot) {
    const previous = presentationRounds.get(round.pendingShot);
    if (previous && previous.id === round.id && previous.kind === round.kind && previous.phase === round.phase
      && previous.course === round.course && previous.practicePartner === round.practicePartner
      && previous.opponent === round.opponent && previous.shots === round.shots && previous.ball === round.ball
      && previous.scorecard === round.scorecard && previous.rulesSnapshot === round.rulesSnapshot) round = previous;
    else presentationRounds.set(round.pendingShot, round);
  }
  const cached = answers.get(round);
  if (cached && (cached.routes === routes || (Array.isArray(routes) && cached.routes.length === routes.length
    && routes.every((route, index) => route?.points === cached.routes[index]?.points)))) return cached.answer;
  let context = prepared.get(round);
  if (context === undefined) {
    context = prepare(round);
    prepared.set(round, context);
  }
  let answer: Watcher | null = null;
  if (context) {
    const targets: Segment[][] = ISO_ROTATIONS.map(() => []);
    const valid = Array.isArray(routes) && routes.length <= 64
      && routes.every(route => !route || addPath(targets, route.points, context!.height, 32));
    if (valid) answer = context.candidates.find(candidate => candidate.screens.every((screen, r) =>
      targets[r].every(segment => !overlaps(screen, segment))))?.watcher ?? null;
  }
  answers.set(round, { routes, answer });
  return answer;
}

export interface PracticeWatcherExitPose {
  point: Point;
  elevation: number;
  partner: boolean;
  direction: Point;
  /** Tile distance already traveled and still to travel. */
  distance: number;
  remaining: number;
  walking: boolean;
  /** Stable verified camera envelope, including the retained prior stance. */
  points: readonly Point[];
}

type Timeline = ReturnType<typeof playerStrokeTimeline>;
type ExitPlan = { points: readonly [Point, Point]; distance: number; startMs: number; walkMs: number;
  height: (point: Point) => number; partner: boolean };
const exits = new WeakMap<Watcher, { route: Route; prior: PlayerShotTrace; plan: ExitPlan | null }>();
const EXIT_FOOTPRINT = [-.18, 0, .18].flatMap(x => [-.18, 0, .18].map(y => ({ x, y })));

function routePoint(points: readonly Point[], progress: number): Point | null {
  if (points.length < 2 || points.length > 4096 || points.some(point => !finite(point))) return null;
  const lengths = points.slice(1).map((point, i) => Math.hypot(point.x - points[i].x, point.y - points[i].y));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) * progress;
  for (let i = 1; i < points.length; i++) {
    const length = lengths[i - 1];
    if (remaining <= length || i === points.length - 1) {
      const t = length ? Math.min(1, remaining / length) : 0;
      return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * t };
    }
    remaining -= length;
  }
  return null;
}

function exitPlan(round: PlayerPlayableRound, watcher: Watcher, timeline: Timeline, prior: PlayerShotTrace): ExitPlan | null {
  const shot = round.pendingShot!, course = round.course;
  const history = retained(prior, shot.holeId), last = history?.at(-1);
  const incoming = timeline.routes[1], next = timeline.strokes[1];
  const context = prepare(round);
  if (!context || shot.club === "Putter" || !incoming || !next || timeline.strokes[0] !== shot.sharedOutcome?.motion
    || next !== shot.greenPutting?.strokes?.[0] || next.identity.club !== "Putter"
    || !last || last.identity.club !== "Putter" || last.events.at(-1)?.kind !== "hole_out" || last.reliefPosition
    || incoming.points.length < 2 || incoming.points.length > 4096
    || incoming.points.some(point => !finite(point)) || !Number.isFinite(incoming.distance) || incoming.distance <= 0 || incoming.distance > 18
    || !Number.isFinite(course.yardsPerTile) || course.yardsPerTile <= 0) return null;
  const routeDistance = incoming.points.slice(1).reduce((sum, point, i) =>
    sum + Math.hypot(point.x - incoming.points[i].x, point.y - incoming.points[i].y), 0);
  const routeFrom = incoming.points[0], routeTo = incoming.points.at(-1)!;
  const retainedFrom = timeline.strokes[0]!.from.point;
  if (Math.abs(routeDistance - incoming.distance) > 1e-6
    || Math.hypot(routeFrom.x - retainedFrom.x, routeFrom.y - retainedFrom.y) > 1e-6
    || Math.hypot(routeTo.x - next.from.point.x, routeTo.y - next.from.point.y) > 1e-6) return null;
  const start = last.from.point, end = watcher.point;
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  const startMs = timeline.elapsedAt(timeline.spans[1].start);
  const transition = timeline.transitionAt(timeline.spans[1].start);
  const arrivalMs = Math.round(Math.max(650, Math.min(4000, incoming.distance * course.yardsPerTile * 85)));
  const walkMs = Math.round(Math.max(650, distance * course.yardsPerTile * 85));
  if (!transition || transition.phase !== "walk" || transition.fromStrokeIndex !== 0 || transition.route !== incoming
    || !Number.isFinite(startMs) || distance < .025 || distance > 4
    || walkMs > arrivalMs
    || Math.abs(context.height(start) - last.from.heightYards / ELEVATION_STEP_YARDS) > .4
    || Math.hypot(start.x - last.physicalRest.point.x, start.y - last.physicalRest.point.y) > 3) return null;

  // The entire body corridor must stay on safe ground, including exact tile
  // crossings and both sides of a grid corner. Never find a path through sand,
  // a penalty mask, or a narrow diagonal hazard gap just to animate an actor.
  const dx = end.x - start.x, dy = end.y - start.y;
  const cuts = new Set([0, 1]);
  for (let step = 1; step < Math.ceil(distance / .04); step++) cuts.add(step / Math.ceil(distance / .04));
  for (const { x: ox, y: oy } of EXIT_FOOTPRINT) {
    for (const [origin, delta] of [[start.x + ox, dx], [start.y + oy, dy]]) {
      if (!delta) continue;
      for (let edge = Math.floor(Math.min(origin, origin + delta)) + 1; edge <= Math.max(origin, origin + delta); edge++) {
        const t = (edge - origin) / delta;
        cuts.add(Math.max(0, t - 1e-7)); cuts.add(t); cuts.add(Math.min(1, t + 1e-7));
      }
    }
  }
  let previousHeight = context.height(start);
  for (const t of [...cuts].sort((a, b) => a - b)) {
    const point = { x: start.x + dx * t, y: start.y + dy * t }, elevation = context.height(point);
    if (!Number.isFinite(elevation) || Math.abs(elevation - previousHeight) > .4
      || EXIT_FOOTPRINT.some(offset => !context.legal({ x: point.x + offset.x, y: point.y + offset.y }))) return null;
    previousHeight = elevation;
  }
  if (course.obstacles.some(obstacle => distanceToSegment(obstacle, start, end) < (obstacle.type === "tree" ? 1 : .85))) return null;

  // While both players move the only live ball is at the incoming putting lie.
  // The inactive player's own holed ball may be departed. All later ball paths
  // are already excluded by practiceWatcher's final-position proof.
  const ball = next.from.point;
  const count = Math.max(128, Math.ceil((distance + incoming.distance) / .025));
  const previous: Point[] = [], previousBall: Point[] = [];
  for (let step = 0; step <= count; step++) {
    const t = step / count, smooth = t * t * (3 - 2 * t);
    const exitT = Math.min(1, t * arrivalMs / walkMs), exitSmooth = exitT * exitT * (3 - 2 * exitT);
    const point = { x: start.x + dx * exitSmooth, y: start.y + dy * exitSmooth };
    const actor = routePoint(incoming.points, smooth);
    if (!actor) return null;
    for (const [r, rotation] of ISO_ROTATIONS.entries()) {
      const screen = project(point, context.height(point), rotation);
      const active = project(actor, context.height(actor), rotation);
      const ballScreen = project(ball, context.height(ball), rotation);
      const relative = { x: screen.x - active.x, y: screen.y - active.y };
      const relativeBall = { x: screen.x - ballScreen.x, y: screen.y - ballScreen.y };
      if (overlaps({ x: 0, y: 0 }, { a: previous[r] ?? relative, b: relative, width: 30, height: 42 })
        || overlaps({ x: 0, y: 0 }, { a: previousBall[r] ?? relativeBall, b: relativeBall, width: 20, height: 38 })) return null;
      previous[r] = relative; previousBall[r] = relativeBall;
    }
  }
  return { points: [{ ...start }, end], distance, startMs, walkMs, height: context.height, partner: watcher.partner };
}

/** A pure presentation sample driven only by the existing saved shot cursor.
 * An unsafe/unsupported plan returns null at EVERY cursor, allowing the caller
 * to retain its existing static watcher from the outset. No fallback starts a
 * new walk mid-shot. Reduced motion also uses that static caller behavior. */
export function practiceWatcherExit(round: PlayerPlayableRound, rotation: IsoRotation, timeline: Timeline,
  progress: number, reducedMotion = false): PracticeWatcherExitPose | null {
  if (reducedMotion || !Number.isFinite(progress) || progress < 0 || progress > 1) return null;
  const watcher = practiceWatcher(round, rotation, timeline.routes);
  if (!watcher) return null;
  const prior = (watcher.partner ? round.practicePartner?.shots : round.shots)?.at(-1);
  if (!prior) return null;
  let cached = exits.get(watcher);
  if (!cached || cached.route !== timeline.routes[1] || cached.prior !== prior) {
    cached = { route: timeline.routes[1], prior, plan: exitPlan(round, watcher, timeline, prior) };
    exits.set(watcher, cached);
  }
  const plan = cached.plan;
  if (!plan) return null;
  const elapsed = timeline.elapsedAt(progress);
  if (!Number.isFinite(elapsed)) return null;
  const t = Math.max(0, Math.min(1, (elapsed - plan.startMs) / plan.walkMs));
  const smooth = t * t * (3 - 2 * t), [start, end] = plan.points;
  const point = t >= 1 ? end : { x: start.x + (end.x - start.x) * smooth, y: start.y + (end.y - start.y) * smooth };
  return { point, elevation: plan.height(point), partner: plan.partner,
    direction: { x: (end.x - start.x) / plan.distance, y: (end.y - start.y) / plan.distance },
    distance: plan.distance * smooth, remaining: plan.distance * (1 - smooth), walking: t > 0 && t < 1, points: plan.points };
}
