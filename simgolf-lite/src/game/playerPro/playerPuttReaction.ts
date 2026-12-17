import type { FieldOutcome } from "./fieldOutcome";
import type { PlayerRoundCourseSnapshot, PlayerShotTrace } from "../models/playerProTypes";
import type { GolferPoseInput } from "../render/golferSprites";
import { CUP_RADIUS_YARDS } from "../greens/cup";
import { isValidRetainedShotMotionV1, type RetainedShotMotionV1, type ShotMotionPositionV1 } from "../rules/shotMotion";

export interface PlayerPuttOutcome {
  kind: "holed" | "near_miss";
  /** Distance recognizes a good putt without guessing a score or celebrating a bogey. */
  make?: "normal" | "long";
  rest: ShotMotionPositionV1;
  distanceYards: number;
  durationMs: number;
}

export type PlayerShotOutcomeBeat = (PlayerPuttOutcome | FieldOutcome) & {
  strokeIndex: number;
  progress: number;
};

/** Evidence only: a score receipt, automatic putt count or planned aim is insufficient. */
export function playerPuttOutcome(shot: PlayerShotTrace, motion: RetainedShotMotionV1 | undefined,
  course?: PlayerRoundCourseSnapshot): PlayerPuttOutcome | undefined {
  if (!isValidRetainedShotMotionV1(motion) || motion.identity.club !== "Putter" || motion.flight
    || motion.reliefPosition || motion.rebound || shot.greenPutting?.fallback
    || (shot.holeId && shot.holeId !== motion.identity.holeId)
    || (course && Math.abs(course.yardsPerTile - motion.units.yardsPerTile) > 1e-6)
    || (shot.penaltyStrokes ?? 0) > 0 || (shot.sharedOutcome?.ruling?.penaltyStrokes ?? 0) > 0
    || (shot.ruling?.penaltyStrokes ?? 0) > 0
    || [shot.ruling, shot.sharedOutcome?.ruling].some(ruling => ruling?.status === "penalty")
    || [shot.relief, shot.sharedOutcome?.relief].some(relief => relief && relief.status !== "not_required")
    || (motion.groundRestTerrain && motion.groundRestTerrain !== "green")) return undefined;
  const terminal = motion.events.at(-1)!;
  const pin = course?.holes?.find(hole => hole.id === motion.identity.holeId)?.pin;
  const retainedCup = shot.greenPutting?.cup;
  const finitePoint = (point: typeof pin) => point && Number.isFinite(point.x) && Number.isFinite(point.y);
  if (retainedCup && !finitePoint(retainedCup) || pin && !finitePoint(pin)) return undefined;
  const yards = motion.units.yardsPerTile;
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) * yards;
  // Conflicting frozen targets are ambiguous, even when one happens to be nearby.
  if (pin && retainedCup && distance(pin, retainedCup) > 1e-6) return undefined;
  const cup = pin ?? retainedCup;
  const rest = { point: { ...motion.physicalRest.point }, heightYards: motion.physicalRest.heightYards };
  if (terminal.kind === "hole_out") {
    if (cup && distance(rest.point, cup) > CUP_RADIUS_YARDS) return undefined;
    const distanceYards = distance(motion.from.point, rest.point);
    const make = distanceYards >= 8 ? "long" : "normal";
    return { kind: "holed", make, rest, distanceYards, durationMs: make === "long" ? 900 : 700 };
  }
  if (terminal.kind !== "rest" || !cup) return undefined;
  const distanceYards = distance(rest.point, cup);
  // A ball apparently in the cup without a retained sink is ambiguous. Tiny
  // nudges also cannot manufacture an expressive near miss.
  if (distanceYards <= CUP_RADIUS_YARDS || distanceYards > .5
    || distance(motion.from.point, cup) < 1
    || distance(motion.from.point, rest.point) < .5) return undefined;
  return { kind: "near_miss", rest, distanceYards, durationMs: 650 };
}

/** Stationary, directional atlas gestures. A waiting partner never receives this cue. */
export function playerPuttReaction(beat: PlayerShotOutcomeBeat | undefined,
  options: { reducedMotion?: boolean; complete?: boolean } = {}): Pick<GolferPoseInput, "socialPose" | "socialProgress" | "reaction"> | null {
  if (!beat || options.reducedMotion || options.complete || !Number.isFinite(beat.progress)
    || beat.progress < 0 || beat.progress >= 1) return null;
  return { socialPose: beat.kind === "holed" || beat.kind === "approach" ? "ack" : "miss", socialProgress: beat.progress, reaction: null };
}
