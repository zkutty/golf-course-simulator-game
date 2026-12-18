import { fairwayPose, practiceTeeStance } from "../../game/playerPro/fairwayWalk";
import type { PlayerPlayableRound, PlayerShotTrace } from "../../game/models/playerProTypes";
import { playerStrokeTimeline, type PlayerShotPlaybackFrame } from "../../game/playerPro/shotPlayback";
import { ELEVATION_STEP_YARDS } from "../../game/rules/obstacleCollision";
import { isValidRetainedShotMotionV1, type RetainedShotMotionV1 } from "../../game/rules/shotMotion";
import type { ViewportPuttCloseUpFocus } from "./viewportInputController";
import { practiceWatcher, practiceWatcherExit } from "./practiceWatcher";
import type { IsoRotation } from "../../game/render/iso";

const stages = new WeakMap<PlayerShotTrace, {
  course: PlayerPlayableRound["course"];
  rotation: IsoRotation;
  timeline: ReturnType<typeof playerStrokeTimeline>;
  watcher: ReturnType<typeof practiceWatcher>;
  tee: ReturnType<typeof practiceTeeStance>;
}>();

/** The camera and sprite layer must resolve the same place to wait. */
export function playerGreenStage(round: PlayerPlayableRound, shot: PlayerShotTrace, rotation: IsoRotation) {
  const existing = stages.get(shot);
  const timeline = existing?.course === round.course ? existing.timeline : playerStrokeTimeline(shot, round.course, round);
  const watcher = round.practicePartner && round.course?.tiles
    ? practiceWatcher(round, rotation, timeline.routes) : null;
  if (existing?.timeline === timeline && existing.rotation === rotation && existing.watcher === watcher) return existing;
  const stage = { course: round.course, rotation, timeline, watcher, tee: practiceTeeStance(round) };
  stages.set(shot, stage);
  return stage;
}

const envelopes = new WeakMap<PlayerShotTrace, {
  focus: ViewportPuttCloseUpFocus;
  arrival: ViewportPuttCloseUpFocus;
  stage: ReturnType<typeof playerGreenStage>;
  putts: ReadonlySet<RetainedShotMotionV1>;
}>();

const fieldFrames = new WeakMap<PlayerShotTrace, { course: PlayerPlayableRound["course"]; focus: ViewportPuttCloseUpFocus }>();

/** Frame a committed practice shot from its target line and requested carry.
 * A pre-contact camera move must never disclose the actual miss or hazard. */
function practiceSwingFocus(round: PlayerPlayableRound, shot: PlayerShotTrace, frame: PlayerShotPlaybackFrame) {
  const { course } = round;
  const travel = frame.fairway;
  const at = (point: PlayerShotTrace["from"]) => ({
    x: point.x + .5, y: point.y + .5,
    elevation: course.elevations[Math.floor(point.y) * course.width + Math.floor(point.x)] ?? 0,
  });
  if (travel) {
    const { plan, elapsedMs } = travel;
    const walkers = fairwayPose(plan, elapsedMs);
    return { id: shot.id + "/fairway",
      points: [...plan.striker.route.points, ...plan.companion.route.points].map(at),
      walkers: [at(walkers.striker.point), at(walkers.companion.point)] };
  }
  const cached = fieldFrames.get(shot);
  if (cached?.course === course) return cached.focus;
  const origin = shot.from, carry = shot.sharedOutcome?.requestedCarryYards;
  if (!origin || !shot.aim || !carry || !Number.isFinite(carry) || !(course.yardsPerTile > 0)) return null;
  const dx = shot.aim.x - origin.x, dy = shot.aim.y - origin.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < .01) return null;
  const reach = Math.min(40, carry / course.yardsPerTile * 1.2 + 2);
  const point = (d: number) => at({ x: origin.x + dx / length * d, y: origin.y + dy / length * d });
  const focus = { id: shot.id + "/swing", points: [point(-2), point(reach),
    { ...point(reach / 2), elevation: at(origin).elevation + 10 }] };
  fieldFrames.set(shot, { course, focus });
  return focus;
}

/** Frozen presentation subjects: retain one frame across lag putts and tap-ins. */
export function playerPuttCloseUpFocus(
  round: PlayerPlayableRound | null | undefined,
  frame: PlayerShotPlaybackFrame | null | undefined,
  rotation: IsoRotation = 0,
): ViewportPuttCloseUpFocus | null {
  const shot = round?.phase === "flight" ? round.pendingShot : null;
  if (!shot || !frame || frame.complete || frame.shotId !== shot.id) return null;
  const strokeIndex = frame.strokeIndex ?? 0;
  if (!Number.isInteger(strokeIndex) || strokeIndex < 0) return null;
  const motions = [shot.sharedOutcome?.motion, ...(shot.greenPutting?.strokes ?? [])];
  const active = motions[strokeIndex];
  if (active?.identity?.club !== "Putter") {
    if (strokeIndex || !round?.practicePartner || round.kind !== "exhibition"
      || !active || active.identity?.shotId !== shot.id) return null;
    return practiceSwingFocus(round, shot, frame);
  }
  const stage = playerGreenStage(round!, shot, rotation);
  const arriving = frame.transition?.phase === "walk" && frame.transition.fromStrokeIndex === 0
    && shot.club !== "Putter";
  const cached = envelopes.get(shot);
  if (cached?.stage === stage) return cached.putts.has(active) ? (arriving ? cached.arrival : cached.focus) : null;
  if (!isValidRetainedShotMotionV1(active)) return null;
  const putts = motions.filter(motion => motion?.identity.club === "Putter" && isValidRetainedShotMotionV1(motion));
  const points = putts.flatMap(motion => motion
    ? [motion.from, ...motion.groundPath, motion.physicalRest].map(({ point, heightYards }) => ({
      x: point.x + .5, y: point.y + .5, elevation: heightYards / ELEVATION_STEP_YARDS,
    })) : []);
  const hole = round!.course.holes.find(candidate => candidate.id === shot.holeId);
  if (hole) {
    const { pin } = hole;
    const index = Math.floor(pin.y) * round!.course.width + Math.floor(pin.x);
    points.push({ x: pin.x + .5, y: pin.y + .5, elevation: round!.course.elevations[index] ?? 0 });
  }
  if (stage.watcher) {
    const { point, elevation } = stage.watcher;
    points.push({ x: point.x + .5, y: point.y + .5, elevation });
  }
  const focus = { id: shot.id, points };
  // Pull in once when the approach walk is over. Never chase a moving player
  // or change framing in the middle of a lag putt or the following tap-in.
  const course = round!.course;
  const path = shot.club !== "Putter" ? stage.timeline.routes[1]?.points : undefined;
  const exit = path && stage.watcher ? practiceWatcherExit(round!, rotation, stage.timeline, 0) : null;
  const route = path && exit ? [...path, ...exit.points] : path;
  const arrival = route ? { id: shot.id + "/arrival", points: [...points, ...route.map(point => ({
    x: point.x + .5, y: point.y + .5,
    elevation: course.elevations[Math.floor(point.y) * course.width + Math.floor(point.x)] ?? 0,
  }))] } : focus;
  envelopes.set(shot, { focus, arrival, stage, putts: new Set(putts.filter((motion): motion is RetainedShotMotionV1 => !!motion)) });
  return arriving ? arrival : focus;
}
