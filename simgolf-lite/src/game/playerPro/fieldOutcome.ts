import type { PlayerRoundCourseSnapshot, PlayerShotTrace } from "../models/playerProTypes";
import { isValidRetainedShotMotionV1, type ShotMotionPositionV1 } from "../rules/shotMotion";

export interface FieldOutcome {
  kind: "approach" | "bunker" | "penalty_area" | "out_of_bounds";
  durationMs: number;
  rest: ShotMotionPositionV1;
}

/** The ruling identifies a penalty even when the playable position is dry.
 * For a good approach, require a green, the intended target and skill evidence. */
export function fieldOutcome(shot: PlayerShotTrace, course?: PlayerRoundCourseSnapshot): FieldOutcome | undefined {
  const result = shot.sharedOutcome, motion = result?.motion, ruling = result?.ruling;
  if (!course || !ruling || !isValidRetainedShotMotionV1(motion) || motion.identity.club === "Putter"
    || motion.identity.club !== shot.club || motion.identity.holeId !== shot.holeId || motion.identity.shotId !== shot.id
    || motion.units.yardsPerTile !== course.yardsPerTile || motion.events.at(-1)?.kind !== "rest"
    || shot.holed || ruling.penaltyStrokes !== shot.penaltyStrokes
    || (shot.ruling && (shot.ruling.status !== ruling.status || shot.ruling.penaltyKind !== ruling.penaltyKind
      || shot.ruling.penaltyStrokes !== ruling.penaltyStrokes))) return;
  const rest = motion.physicalRest, { x, y } = rest.point;
  if (!result.physicalRest || !(Math.hypot(x - result.physicalRest.x, y - result.physicalRest.y) <= .001)) return;
  if (ruling.status === "penalty" && ruling.penaltyStrokes > 0 &&
    (ruling.penaltyKind === "out_of_bounds" || ruling.penaltyKind === "penalty_area")) {
    return { kind: ruling.penaltyKind, durationMs: 850, rest };
  }
  if (ruling.status !== "in_play" || ruling.penaltyKind !== "none" || shot.penaltyStrokes || motion.reliefPosition
    || result.relief?.status !== "not_required" || shot.lieAfter !== motion.groundRestTerrain) return;
  if (shot.lieAfter === "sand" && shot.lieBefore !== "sand") return { kind: "bunker", durationMs: 750, rest };
  const pin = course.holes.find(hole => hole.id === shot.holeId)?.pin;
  if (!pin || !shot.aim || shot.lieAfter !== "green" || shot.lieBefore === "green" || shot.greenPutting?.fallback
    || !shot.evidence?.some(item => item.successful && item.holeId === shot.holeId && item.shotNumber === shot.shotNumber)) return;
  const yards = (point: typeof pin) => Math.hypot(point.x - pin.x, point.y - pin.y) * course.yardsPerTile;
  const initial = yards(motion.from.point);
  if (initial >= 25 && yards(shot.aim) <= 15 && yards(rest.point) <= Math.min(12, initial * .2)) {
    return { kind: "approach", durationMs: 700, rest };
  }
}
