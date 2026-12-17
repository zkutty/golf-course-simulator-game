import type { PlayerPlayableRound, PlayerShotTrace } from "../../game/models/playerProTypes";
import type { PlayerShotPlaybackFrame } from "../../game/playerPro/shotPlayback";
import { ELEVATION_STEP_YARDS } from "../../game/rules/obstacleCollision";
import { isValidRetainedShotMotionV1, type RetainedShotMotionV1 } from "../../game/rules/shotMotion";
import type { ViewportPuttCloseUpFocus } from "./viewportInputController";

const envelopes = new WeakMap<PlayerShotTrace, {
  focus: ViewportPuttCloseUpFocus;
  putts: ReadonlySet<RetainedShotMotionV1>;
}>();

/** Frozen presentation subjects: retain one frame across lag putts and tap-ins. */
export function playerPuttCloseUpFocus(
  round: PlayerPlayableRound | null | undefined,
  frame: PlayerShotPlaybackFrame | null | undefined,
): ViewportPuttCloseUpFocus | null {
  const shot = round?.phase === "flight" ? round.pendingShot : null;
  if (!shot || !frame || frame.complete || frame.shotId !== shot.id) return null;
  const strokeIndex = frame.strokeIndex ?? 0;
  if (!Number.isInteger(strokeIndex) || strokeIndex < 0) return null;
  const motions = [shot.sharedOutcome?.motion, ...(shot.greenPutting?.strokes ?? [])];
  const active = motions[strokeIndex];
  if (active?.identity?.club !== "Putter") return null;
  const cached = envelopes.get(shot);
  if (cached) return cached.putts.has(active) ? cached.focus : null;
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
  const focus = { id: shot.id, points };
  envelopes.set(shot, { focus, putts: new Set(putts.filter((motion): motion is RetainedShotMotionV1 => !!motion)) });
  return focus;
}
