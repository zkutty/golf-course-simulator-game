import { sampleRetainedShotMotion, type RetainedShotMotionV1 } from "../rules/shotMotion";
import { sampleGreenRolloutPath, type GreenRolloutTimingV1 } from "../greens/greenRollout";
import type { Point } from "../models/types";

/** Fraction of the flight segment spent airborne (rest is bounce/roll). */
export const AIR_FRAC = 0.72;

/**
 * The deliberately small preview receipt consumed by the opening renderer.
 * `flight` and `rollPath` are optional so v1 receipts remain byte-compatible:
 * absent data uses the documented standard arc / endpoint-only fallback, never
 * a new shot solve. A penalized receipt may name a next lie after relief; that
 * position is deliberately excluded from the moving ball path.
 */
export interface RetainedPreviewShot {
  readonly club: string;
  readonly from: Readonly<Point>;
  readonly landing: Readonly<Point>;
  readonly rest: Readonly<Point>;
  readonly penaltyStrokes: number;
  readonly flight?: Readonly<{
    profile?: "low" | "standard" | "high";
    apexHeightYards?: number;
  }>;
  readonly motion?: RetainedShotMotionV1;
  readonly rollTiming?: GreenRolloutTimingV1;
  readonly rollPath?: readonly Readonly<Point>[];
}

export interface RetainedPreviewPose {
  readonly ball: Point;
  readonly phase: "launch" | "airborne" | "collision" | "post_collision" | "touchdown" | "rollout" | "rest" | "relief";
  /** Pixel lift is visual-only and has no impact on the retained ground path. */
  readonly heightPx: number;
  readonly landed: boolean;
  /** A relief location is a static next-lie marker, never a ball destination. */
  readonly hasReliefMarker: boolean;
  /** Makes the old-save default auditable without changing saved receipt bytes. */
  readonly profileSource: "retained" | "legacy-standard";
  readonly profile: "low" | "standard" | "high";
}

/** Magnify the small physical clearance at tile scale, preserving zero and decay. */
export function reboundHeightPx(yards: number): number {
  return Number.isFinite(yards) && yards > 0 ? 14 * Math.sqrt(yards / (1 + yards)) : 0;
}

const previewMix = (from: Readonly<Point>, to: Readonly<Point>, t: number): Point => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
});

function previewRollPosition(shot: RetainedPreviewShot, t: number): Point {
  if (shot.rollPath && shot.rollTiming) {
    const point = sampleGreenRolloutPath(shot.rollPath, shot.rollTiming, t);
    if (point) return point;
  }
  const path = shot.rollPath && shot.rollPath.length > 0
    ? [shot.landing, ...shot.rollPath]
    : [shot.landing, shot.rest];
  if (path.length < 2) return { ...shot.landing };
  const lengths = path.slice(1).map((point, index) => Math.hypot(point.x - path[index].x, point.y - path[index].y));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) * t;
  for (let index = 0; index < lengths.length; index++) {
    if (lengths[index] > 0 && remaining <= lengths[index]) return previewMix(path[index], path[index + 1], remaining / lengths[index]);
    remaining -= lengths[index];
  }
  return { ...path[path.length - 1] };
}

/**
 * Pure selected-preview adapter. It samples only retained endpoints/path and
 * optional authoritative flight metadata. Legacy v1 receipts get a stable
 * standard arc; a penalty freezes the ball at its actual touchdown while the
 * downstream relief position remains a distinct static marker.
 */
export function retainedPreviewShotPose(shot: RetainedPreviewShot, progress: number): RetainedPreviewPose {
  const t = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const motion = shot.motion;
  const sample = motion && sampleRetainedShotMotion(motion, t);
  if (motion && sample) {
    const flight = motion.flight;
    const contact = motion.groundPath[0]!.time;
    const landed = t >= contact;
    // The course projection already includes the ground. Subtract the flight
    // datum, including the truncated progress of a flight intercepted in air.
    let lift = 0;
    if (flight && !landed && flight.endTime > 0) {
      const u = Math.min(1, t / flight.endTime) * flight.endSampleIndex / flight.sampleDivisions;
      const { startHeightYards, endHeightYards } = flight.geometry;
      const datum = startHeightYards + (endHeightYards - startHeightYards) * u;
      const drop = t > flight.endTime ? (t - flight.endTime) / (contact - flight.endTime) : 0;
      lift = Math.max(0, sample.heightYards - (datum + (motion.landing.heightYards - datum) * drop));
    }
    const relief = !!sample.reliefPosition || shot.penaltyStrokes > 0;
    const phase = sample.phase === "first_contact" ? "touchdown"
      : sample.phase === "hole_out" || sample.phase === "rest" ? relief ? "relief" : "rest" : sample.phase;
    return { ball: sample.point, phase, heightPx: landed ? reboundHeightPx(sample.reboundYards ?? 0) : Math.min(60, lift * 1.65), landed, hasReliefMarker: relief,
      profileSource: "retained", profile: shot.flight?.profile ?? "standard" };
  }
  const retainedProfile = shot.flight?.profile;
  const profile = retainedProfile ?? "standard";
  const profileSource = retainedProfile ? "retained" as const : "legacy-standard" as const;
  const putt = shot.club === "Putter";
  const airFraction = putt ? 0 : AIR_FRAC;
  const penalized = shot.penaltyStrokes > 0;
  if (t === 0) return { ball: { ...shot.from }, phase: "launch", heightPx: 0, landed: putt, hasReliefMarker: penalized, profileSource, profile };
  if (!putt && t < airFraction) {
    const u = t / airFraction;
    const distance = Math.hypot(shot.landing.x - shot.from.x, shot.landing.y - shot.from.y);
    const fallbackApex = Math.min(20, 5 + distance * 1.15);
    const profileScale = profile === "low" ? .62 : profile === "high" ? 1.38 : 1;
    const apex = shot.flight?.apexHeightYards != null && Number.isFinite(shot.flight.apexHeightYards)
      ? Math.max(2, Math.min(28, shot.flight.apexHeightYards * 1.6))
      : fallbackApex * profileScale;
    return {
      ball: previewMix(shot.from, shot.landing, u),
      phase: "airborne",
      heightPx: 4 * apex * u * (1 - u),
      landed: false,
      hasReliefMarker: penalized,
      profileSource,
      profile,
    };
  }
  if (penalized) {
    return { ball: { ...shot.landing }, phase: "relief", heightPx: 0, landed: true, hasReliefMarker: true, profileSource, profile };
  }
  const groundT = airFraction === 0 ? t : (t - airFraction) / (1 - airFraction);
  const clampedGroundT = Math.max(0, Math.min(1, groundT));
  return {
    ball: previewRollPosition(shot, clampedGroundT),
    phase: clampedGroundT >= 1 ? "rest" : clampedGroundT <= 0 ? "touchdown" : "rollout",
    heightPx: 0,
    landed: true,
    hasReliefMarker: false,
    profileSource,
    profile,
  };
}
