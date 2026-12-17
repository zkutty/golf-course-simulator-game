import type { PlayerPlayableRound, PlayerShotTrace } from "../models/playerProTypes";
import type { Point } from "../models/types";
import { isValidRetainedShotMotionV1 } from "../rules/shotMotion";
import { playerWalkRoute, playerWalkSample, type PlayerWalkRoute } from "./playerWalkRoute";

type Leg = { route: PlayerWalkRoute; delay: number; duration: number };
export type FairwayWalk = { striker: Leg; companion: Leg; durationMs: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function playable(shot: PlayerShotTrace, round: PlayerPlayableRound) {
  const m = shot.sharedOutcome?.motion;
  return isValidRetainedShotMotionV1(m) && m.identity.shotId === shot.id && m.identity.holeId === shot.holeId
    && m.identity.club === shot.club && shot.club !== "Putter" && !shot.holed && !shot.penaltyStrokes
    && !!shot.from && !!shot.rest && m.units.yardsPerTile === round.course.yardsPerTile && m.events.at(-1)?.kind === "rest"
    && !m.reliefPosition && shot.sharedOutcome?.ruling?.status === "in_play"
    && shot.sharedOutcome.relief?.status === "not_required"
    && distance(m.from.point, shot.from) < .001 && distance(m.physicalRest.point, shot.finalPosition ?? shot.rest) < .001
    ? m : undefined;
}

function step(leg: Leg, ms: number) {
  const t = Math.min(1, Math.max(0, (ms - leg.delay) / leg.duration));
  // Short acceleration and braking ramps keep most strides at cruising speed.
  const p = t < .1 ? 5 * t * t : t > .9 ? .9 - 5 * (1 - t) ** 2 : t - .05;
  return { ...playerWalkSample(leg.route, p / .9)!, walking: t > 0 && t < 1 };
}

export function fairwayPose(plan: FairwayWalk, ms: number) {
  return { striker: step(plan.striker, ms), companion: step(plan.companion, ms) };
}

const cache = new WeakMap<PlayerShotTrace, { course: PlayerPlayableRound["course"]; other: PlayerShotTrace; plan?: FairwayWalk }>();

/** The second swing finishes the pair's turn. Only then are both real lies known.
 * Only a confirmed penalty-area drop can replace a physical stop. */
export function fairwayWalk(round: PlayerPlayableRound | undefined, shot: PlayerShotTrace) {
  const pair = round?.practicePartner;
  if (!round || round.phase !== "flight" || round.kind !== "exhibition" || !round.opponent
    || round.pendingShot !== shot || pair?.status !== "playing" || !shot.id.startsWith("partner-shot-")
    || round.shots.length !== pair.shots.length + 1 || round.scorecard[0]?.complete
    || round.course.holes[round.currentHoleIndex]?.id !== shot.holeId) return;
  const other = round.shots.at(-1);
  if (!other || other.holeId !== shot.holeId || other.greenPutting || other.id.startsWith("partner-")) return;
  const hit = cache.get(shot);
  if (hit?.other === other && hit.course === round.course) return hit.plan;
  const plan = planWalk(round, shot, other);
  cache.set(shot, { course: round.course, other, plan });
  return plan;
}

/** Wait clear of the tee before either player swings, even when relief
 * will prevent a joint walk. Never use the eventual landing to choose a side. */
export function practiceTeeStance(round: PlayerPlayableRound) {
  const hole = round.course.holes?.[round.currentHoleIndex];
  const shot = round.pendingShot;
  if (round.kind !== "exhibition" || !round.opponent || !hole?.tee || !hole.pin || !round.practicePartner
    || round.practicePartner.shots.length || !shot?.from || shot.holeId !== hole.id || shot.lieBefore !== "tee"
    || distance(shot.from, hole.tee) > .01 || round.shots.length > 1 || !round.course.tiles) return;
  const from = hole.tee, length = distance(from, hole.pin);
  if (!(length > 1)) return;
  const dx = (hole.pin.x - from.x) / length, dy = (hole.pin.y - from.y) / length;
  for (const side of [1, -1]) {
    const point = { x: from.x - .5 * dx - side * 1.7 * dy, y: from.y - .5 * dy + side * 1.7 * dx };
    const terrain = round.course.tiles[Math.floor(point.y) * round.course.width + Math.floor(point.x)];
    if (terrain && ["tee", "rough", "fairway", "path"].includes(terrain)
      && playerWalkRoute(round.course, from, point, 45)) return point;
  }
}

function planWalk(round: PlayerPlayableRound, shot: PlayerShotTrace, other: PlayerShotTrace): FairwayWalk | undefined {
  const course = round.course;
  if (!Array.isArray(course.obstacles) || !Array.isArray(course.tiles)) return;
  const to = walkLie(shot, round), target = walkLie(other, round);
  if (!to || !target) return;
  const from = shot.from;
  const length = distance(from, to);
  if (length < 1 || distance(to, target) < 1.15) return;
  // Give the other resting ball the same clearance as a small on-course
  // obstruction. Include it in route search so a direct line can bend around it.
  const routeTo = (start: Point, end: Point, avoid: Point, trace: PlayerShotTrace) => {
    const ground = { ...course, obstacles: [...course.obstacles, { ...avoid, type: "bush" as const }] };
    const exact = playerWalkRoute(ground, start, end, 340, "fairway");
    if (exact || !trace.penaltyStrokes) return exact;
    // A legal drop can sit exactly on a water boundary. Keep the ball there
    // and test a stance just inside the dry cell with the same route checks.
    const inset = (v: number) => Number.isInteger(v) ? v + .05 : v;
    const stance = { x: inset(end.x), y: inset(end.y) };
    if (distance(stance, end)) return playerWalkRoute(ground, start, stance, 340, "fairway");
  };
  const route = routeTo(from, to, target, shot);
  if (!route) return;
  // A shared tee needs a waiting stance beside the striker, never two bodies
  // occupying the tee marker. On later turns keep each actual starting lie.
  const shared = distance(from, other.from) < .01 && !round.practicePartner!.shots.length;
  const stance = shared ? practiceTeeStance(round) : other.from;
  const starts = stance ? [stance] : [];
  const duration = (path: PlayerWalkRoute) => Math.round(Math.max(950, path.distance * course.yardsPerTile * 20));
  for (const start of starts) {
    const path = routeTo(start, target, to, other);
    if (!path) continue;
    for (const [first, second] of [[0, 360], [0, 720], [0, 1050], [480, 0]]) {
      const striker = { route, delay: first, duration: duration(route) };
      const companion = { route: path, delay: second, duration: duration(path) };
      const durationMs = Math.max(first + striker.duration, second + companion.duration) + 260;
      const plan = { striker, companion, durationMs };
      // Sample at sub-stride intervals, including the parked golfer. Changing
      // who leaves first can clear a crossing without modifying either lie.
      const samples = Math.ceil(24 * (route.distance + path.distance));
      let clear = true;
      for (let i = 0; i <= samples; i++) {
        const pose = fairwayPose(plan, durationMs * i / samples);
        if (distance(pose.striker.point, pose.companion.point) < 1.1
          || distance(pose.companion.point, to) < .8 || distance(pose.striker.point, target) < .8) {
          clear = false;
          break;
        }
      }
      if (clear) return plan;
    }
  }
}

function walkLie(shot: PlayerShotTrace, round: PlayerPlayableRound) {
  const result = shot.sharedOutcome;
  if (!shot.penaltyStrokes) return playable(shot, round)?.physicalRest.point;
  if (shot.penaltyStrokes !== 1 || shot.club === "Putter" || !shot.from
    || ![shot.ruling, result?.ruling].every(r => r?.status === "penalty"
      && r.penaltyKind === "penalty_area" && r.penaltyStrokes === 1)) return;
  const lie = waitingLie(shot, round);
  if (lie && result?.motion && distance(result.motion.from.point, shot.from) < .001) return lie;
}

/** After a drop, the golfers can reappear at their legal lies. This never
 * authorizes routing across the hazard or back to the physical resting point. */
function waitingLie(shot: PlayerShotTrace, round: PlayerPlayableRound) {
  const ordinary = playable(shot, round);
  if (ordinary) return ordinary.physicalRest.point;
  const result = shot.sharedOutcome, motion = result?.motion;
  if (!isValidRetainedShotMotionV1(motion) || !motion.reliefPosition || motion.identity.shotId !== shot.id
    || motion.identity.holeId !== shot.holeId || motion.identity.club !== shot.club || shot.holed
    || motion.units.yardsPerTile !== round.course.yardsPerTile || motion.events.at(-1)?.kind !== "rest"
    || result?.relief?.status !== "resolved" || !result.relief.finalPosition || !shot.finalPosition
    || result.ruling?.penaltyStrokes !== shot.penaltyStrokes || !shot.rest) return;
  const drop = motion.reliefPosition;
  if (![shot.rest, shot.finalPosition, result.relief.finalPosition].every(p => distance(p, drop) < .001)) return;
  const { width, height, tiles } = round.course;
  if (drop.x < 0 || drop.y < 0 || drop.x >= width || drop.y >= height) return;
  const lie = tiles[Math.floor(drop.y) * width + Math.floor(drop.x)];
  if (lie && ["fairway", "rough", "deep_rough", "tee", "sand", "waste_area"].includes(lie)) return drop;
}

/** Once both have arrived, keep them at their actual lies while the player
 * chooses a club and the partner waits for the next turn. */
export function waitingFairwayPair(round: PlayerPlayableRound) {
  const pair = round.practicePartner;
  if (round.kind !== "exhibition" || pair?.status !== "waiting" || !round.opponent
    || round.shots.length !== pair.shots.length || round.scorecard[0]?.complete) return;
  const a = round.shots.at(-1), b = pair.shots.at(-1);
  if (!a || !b || a.holeId !== b.holeId || a.greenPutting || b.greenPutting
    || a.holeId !== round.course.holes[round.currentHoleIndex]?.id) return;
  const player = waitingLie(a, round), partner = waitingLie(b, round);
  if (player && partner && distance(player, partner) >= 1.15 && distance(player, round.ball) < .001) {
    return { player, partner };
  }
}
