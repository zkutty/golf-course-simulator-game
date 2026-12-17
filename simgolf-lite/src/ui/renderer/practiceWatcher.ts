import type { PlayerPlayableRound, PlayerRoundCourseSnapshot, PlayerShotTrace } from "../../game/models/playerProTypes";
import { createGreenRolloutHeightSampler } from "../../game/greens/greenRollout";
import { ISO_ROTATIONS, worldToIso, type IsoRotation } from "../../game/render/iso";
import { ELEVATION_STEP_YARDS } from "../../game/rules/obstacleCollision";
import { decodeControlledRoundSnapshotV2 } from "../../game/rules/roundSnapshot";
import { isValidRetainedShotMotionV1, type RetainedShotMotionV1 } from "../../game/rules/shotMotion";

type Point = { x: number; y: number };
type Route = undefined | null | { points: readonly Point[] };
type Watcher = { point: Point; elevation: number; partner: boolean };
type Segment = { a: Point; b: Point; width: number; height: number };
type Candidate = { watcher: Watcher; screens: Point[] };
type Prepared = { candidates: Candidate[]; height: (point: Point) => number };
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
  return { candidates, height };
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
