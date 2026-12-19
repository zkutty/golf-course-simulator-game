import { BALANCE } from "../balance/balanceConfig";
import type { Point } from "./types";

/**
 * Stable, serializable slope facts captured when a shot is evaluated.  They
 * deliberately contain no course reference: a saved/complete shot must keep
 * its original lie even if the course is sculpted later.
 */
export const SHOT_SLOPE_CONTEXT_VERSION = 1 as const;

export type ShotHandedness = "right" | "left";
export type ShotSidehill = "flat" | "ball_above_feet" | "ball_below_feet";
export type ShotCurveTechnique = "normal" | "draw" | "fade" | "punch" | "flop" | "backspin";

/**
 * Elevation change per tile in the target-line coordinate system.
 * `crossTargetLine` is positive when the ground rises to the right of the
 * from → target line (screen/world coordinates: +x east, +y south).
 */
export interface ShotSlopeGradient {
  alongTargetLine: number;
  crossTargetLine: number;
}

export interface ShotSlopeContextV1 {
  version: typeof SHOT_SLOPE_CONTEXT_VERSION;
  flatDistanceYards: number;
  targetElevationDelta: number;
  playsLikeDistanceYards: number;
  localGradient: ShotSlopeGradient;
  handedness: ShotHandedness;
  sidehill: ShotSidehill;
  /**
   * A bounded lateral tendency in tiles. Negative is left of the target line,
   * positive is right. It is a natural-lie tendency only; technique and RNG
   * remain the owning systems for actual shot shape.
   */
  naturalCurveBiasTiles: number;
}

export type ShotSlopeContext = ShotSlopeContextV1;

/**
 * Optional carrier shape shared by new and legacy shot records. `slopeContext`
 * is accepted only as a read compatibility alias; new serializers emit
 * `shotSlope`.
 */
export interface ShotSlopeCompatible {
  shotSlope?: ShotSlopeContext;
  slopeContext?: ShotSlopeContext;
}

/** The minimal immutable elevation snapshot consumed by the analyzer. */
export interface FrozenCourseElevation {
  readonly width: number;
  readonly height: number;
  readonly elevations?: readonly number[] | Float64Array;
}

export interface AnalyzeShotSlopeInput {
  course: FrozenCourseElevation;
  from: Point;
  to: Point;
  yardsPerTile: number;
  handedness?: ShotHandedness;
  /** Kept injectable for deterministic balance experiments. */
  yardsPerElevationStep?: number;
}

type ElevationReader = (index: number) => number;

/** One synchronous scoring pass over an immutable elevation grid. */
export interface FrozenShotSlopeReads {
  elevation: ElevationReader;
  originGradient?: { index: number; x: number; y: number };
}

const SIDEHILL_EPSILON = 0.025;
export const MAX_NATURAL_CURVE_BIAS_TILES = 1.25;
export const MAX_TOTAL_CURVE_BIAS_TILES = 2.75;
const NATURAL_CURVE_BASE_TILES = 0.35;
const NATURAL_CURVE_PER_SHOT_TILE = 0.04;
const MAX_INTENTIONAL_CURVE_BIAS_TILES = 2.2;
const INTENTIONAL_CURVE_PER_SHOT_TILE = 0.055;
export const MIN_ELEVATION_CARRY_MULTIPLIER = 0.5;
export const MAX_ELEVATION_CARRY_MULTIPLIER = 1.5;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function finitePositive(value: unknown, fallback: number): number {
  const result = finite(value, fallback);
  return result > 0 ? result : fallback;
}

function canonicalZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

function boundedCell(value: number, size: number): number {
  if (size < 1) return 0;
  return clamp(Math.round(finite(value)), 0, size - 1);
}

/**
 * Reads only from the supplied frozen grid. Coordinates are rounded to the
 * same tile center used by aimed shots and clamped at the edge, avoiding a
 * synthetic downhill gradient when a ball is beside the course boundary.
 */
export function elevationAtFrozenPoint(course: FrozenCourseElevation, point: Point, readElevation?: ElevationReader): number {
  const width = Math.max(0, Math.floor(finite(course.width)));
  const height = Math.max(0, Math.floor(finite(course.height)));
  if (width < 1 || height < 1) return 0;
  const x = boundedCell(point.x, width);
  const y = boundedCell(point.y, height);
  const index = y * width + x;
  return finite(readElevation ? readElevation(index) : course.elevations?.[index]);
}

function frozenGradient(course: FrozenCourseElevation, point: Point, reads?: FrozenShotSlopeReads): { x: number; y: number } {
  const width = Math.max(0, Math.floor(finite(course.width)));
  const height = Math.max(0, Math.floor(finite(course.height)));
  if (width < 1 || height < 1) return { x: 0, y: 0 };
  const x = boundedCell(point.x, width);
  const y = boundedCell(point.y, height);
  const index = y * width + x;
  if (reads?.originGradient?.index === index) return reads.originGradient;
  const readElevation = reads?.elevation;
  const sample = readElevation
    ? (sampleX: number, sampleY: number) => finite(readElevation(sampleY * width + sampleX))
    : (sampleX: number, sampleY: number) => elevationAtFrozenPoint(course, { x: sampleX, y: sampleY });
  const left = sample(Math.max(0, x - 1), y);
  const right = sample(Math.min(width - 1, x + 1), y);
  const up = sample(x, Math.max(0, y - 1));
  const down = sample(x, Math.min(height - 1, y + 1));
  // Divide by the actual sample span so edge gradients remain one-sided but
  // physically scaled like their interior neighbors.
  const gradient = {
    x: (right - left) / Math.max(1, Math.min(width - 1, x + 1) - Math.max(0, x - 1)),
    y: (down - up) / Math.max(1, Math.min(height - 1, y + 1) - Math.max(0, y - 1)),
  };
  if (reads) reads.originGradient = { index, ...gradient };
  return gradient;
}

function freezeContext(context: ShotSlopeContextV1): ShotSlopeContextV1 {
  return Object.freeze({
    ...context,
    localGradient: Object.freeze({ ...context.localGradient }),
  });
}

/**
 * Maximum natural curve from a one-step cross slope. Longer airborne shots
 * have more time to move laterally, but the lie effect stays bounded.
 */
export function oneStepNaturalCurveCapTiles(shotLengthTiles: number): number {
  const length = Math.max(0, finite(shotLengthTiles));
  return Math.min(
    MAX_NATURAL_CURVE_BIAS_TILES,
    NATURAL_CURVE_BASE_TILES + length * NATURAL_CURVE_PER_SHOT_TILE,
  );
}

export interface ShotCurveResolution {
  handedness: ShotHandedness;
  sidehill: ShotSidehill;
  naturalCurveTiles: number;
  intentionalCurveTiles: number;
  combinedCurveTiles: number;
  oneStepNaturalCapTiles: number;
}

/**
 * Combines immutable sidehill tendency with the selected shot shape. Negative
 * values finish left of the target line and positive values finish right.
 * Draw/fade are player-relative, so they mirror for a left-handed golfer.
 */
export function resolveShotCurve(args: {
  shotSlope: ShotSlopeContext;
  shotLengthTiles: number;
  club: string;
  technique: ShotCurveTechnique;
  /** Source-lie spin affects deliberate shape, never the underlying slope. */
  shapeRetention?: number;
}): ShotCurveResolution {
  const context = normalizeShotSlopeContext(args.shotSlope);
  if (!context) throw new Error("Cannot resolve curve from an invalid shot-slope context.");
  const length = Math.max(0, finite(args.shotLengthTiles));
  const oneStepNaturalCapTiles = oneStepNaturalCurveCapTiles(length);
  const putter = args.club.trim().toLowerCase() === "putter";
  if (putter || length <= 1e-9) {
    return Object.freeze({
      handedness: context.handedness,
      sidehill: context.sidehill,
      naturalCurveTiles: 0,
      intentionalCurveTiles: 0,
      combinedCurveTiles: 0,
      oneStepNaturalCapTiles,
    });
  }
  const naturalCurveTiles = clamp(
    context.naturalCurveBiasTiles,
    -oneStepNaturalCapTiles,
    oneStepNaturalCapTiles,
  );
  const handednessSign = context.handedness === "right" ? 1 : -1;
  const techniqueSign = args.technique === "draw"
    ? -handednessSign
    : args.technique === "fade"
      ? handednessSign
      : 0;
  const intentionalCurveTiles = techniqueSign * clamp(finite(args.shapeRetention ?? 1), 0, 1) * Math.min(
    MAX_INTENTIONAL_CURVE_BIAS_TILES,
    length * INTENTIONAL_CURVE_PER_SHOT_TILE,
  );
  const combinedCurveTiles = clamp(
    naturalCurveTiles + intentionalCurveTiles,
    -MAX_TOTAL_CURVE_BIAS_TILES,
    MAX_TOTAL_CURVE_BIAS_TILES,
  );
  return Object.freeze({
    handedness: context.handedness,
    sidehill: context.sidehill,
    naturalCurveTiles,
    intentionalCurveTiles,
    combinedCurveTiles,
    oneStepNaturalCapTiles,
  });
}

/**
 * The single authoritative shot-slope analyzer. Its output is independent of
 * mutable course objects, deterministic, and safe to persist with a shot.
 */
export function analyzeShotSlope(input: AnalyzeShotSlopeInput, reads?: FrozenShotSlopeReads): ShotSlopeContextV1 {
  const handedness: ShotHandedness = input.handedness === "left" ? "left" : "right";
  const dx = finite(input.to.x) - finite(input.from.x);
  const dy = finite(input.to.y) - finite(input.from.y);
  const distanceTiles = Math.hypot(dx, dy);
  const flatDistanceYards = distanceTiles * finitePositive(input.yardsPerTile, 10);
  const unitX = distanceTiles > 1e-9 ? dx / distanceTiles : 1;
  const unitY = distanceTiles > 1e-9 ? dy / distanceTiles : 0;
  const targetElevationDelta = elevationAtFrozenPoint(input.course, input.to, reads?.elevation)
    - elevationAtFrozenPoint(input.course, input.from, reads?.elevation);
  const stepYards = finitePositive(input.yardsPerElevationStep, BALANCE.elevation.shotYardsPerStep);
  const playsLikeDistanceYards = Math.max(
    flatDistanceYards * 0.5,
    flatDistanceYards + targetElevationDelta * stepYards,
  );
  const gradient = frozenGradient(input.course, input.from, reads);
  const localGradient: ShotSlopeGradient = {
    alongTargetLine: canonicalZero(gradient.x * unitX + gradient.y * unitY),
    crossTargetLine: canonicalZero(gradient.x * -unitY + gradient.y * unitX),
  };
  const handednessSign = handedness === "right" ? 1 : -1;
  const playerRelativeCrossSlope = localGradient.crossTargetLine * handednessSign;
  const sidehill: ShotSidehill = playerRelativeCrossSlope > SIDEHILL_EPSILON
    ? "ball_above_feet"
    : playerRelativeCrossSlope < -SIDEHILL_EPSILON
      ? "ball_below_feet"
      : "flat";
  const naturalCurveCap = oneStepNaturalCurveCapTiles(distanceTiles);
  const naturalCurveBiasTiles = sidehill === "flat" || distanceTiles <= 1e-9
    ? 0
    : clamp(
        -Math.sign(localGradient.crossTargetLine)
          * Math.min(1, Math.abs(localGradient.crossTargetLine))
          * naturalCurveCap,
        -naturalCurveCap,
        naturalCurveCap,
      );

  return freezeContext({
    version: SHOT_SLOPE_CONTEXT_VERSION,
    flatDistanceYards,
    targetElevationDelta,
    playsLikeDistanceYards,
    localGradient,
    handedness,
    sidehill,
    naturalCurveBiasTiles,
  });
}

/** Compatibility spelling for consumers that name their value a context. */
export const analyzeShotSlopeContext = analyzeShotSlope;

/**
 * Converts a fully-modified nominal carry into horizontal reach for the
 * captured target elevation. The elevation correction is applied once, after
 * lie/skill/weather/flight/power/obstruction modifiers, and is bounded against
 * that nominal value. Flat shots deliberately return the original number so
 * their physical path is unchanged.
 */
export function elevationAdjustedCarryYards(
  nominalCarryYards: number,
  context: ShotSlopeContext,
): number {
  const nominal = Math.max(0, finite(nominalCarryYards));
  const normalized = normalizeShotSlopeContext(context);
  if (!normalized || nominal === 0 || normalized.targetElevationDelta === 0) return nominal;
  const elevationYards = normalized.targetElevationDelta * BALANCE.elevation.shotYardsPerStep;
  return clamp(
    nominal - elevationYards,
    nominal * MIN_ELEVATION_CARRY_MULTIPLIER,
    nominal * MAX_ELEVATION_CARRY_MULTIPLIER,
  );
}

/**
 * Produces a canonical, JSON-safe V1 context. Invalid optional payloads are
 * ignored rather than changing historical shot outcomes during a save load.
 */
export function normalizeShotSlopeContext(value: unknown): ShotSlopeContextV1 | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const candidate = value as Record<string, unknown>;
  const gradient = candidate.localGradient;
  if (
    candidate.version !== SHOT_SLOPE_CONTEXT_VERSION
    || !gradient || typeof gradient !== "object" || Array.isArray(gradient)
    || (candidate.handedness !== "right" && candidate.handedness !== "left")
    || !["flat", "ball_above_feet", "ball_below_feet"].includes(String(candidate.sidehill))
  ) return undefined;
  const local = gradient as Record<string, unknown>;
  const numbers = [
    candidate.flatDistanceYards,
    candidate.targetElevationDelta,
    candidate.playsLikeDistanceYards,
    local.alongTargetLine,
    local.crossTargetLine,
    candidate.naturalCurveBiasTiles,
  ];
  if (!numbers.every((number) => typeof number === "number" && Number.isFinite(number))) return undefined;
  return freezeContext({
    version: SHOT_SLOPE_CONTEXT_VERSION,
    flatDistanceYards: candidate.flatDistanceYards as number,
    targetElevationDelta: candidate.targetElevationDelta as number,
    playsLikeDistanceYards: Math.max(0, candidate.playsLikeDistanceYards as number),
    localGradient: {
      alongTargetLine: canonicalZero(local.alongTargetLine as number),
      crossTargetLine: canonicalZero(local.crossTargetLine as number),
    },
    handedness: candidate.handedness,
    sidehill: candidate.sidehill as ShotSidehill,
    naturalCurveBiasTiles: clamp(
      candidate.naturalCurveBiasTiles as number,
      -MAX_NATURAL_CURVE_BIAS_TILES,
      MAX_NATURAL_CURVE_BIAS_TILES,
    ),
  });
}

/** Explicit adapter for save/trace serializers; field order is deliberate. */
export function serializeShotSlopeContext(context: ShotSlopeContext): ShotSlopeContextV1 {
  const normalized = normalizeShotSlopeContext(context);
  if (!normalized) throw new Error("Cannot serialize an invalid shot-slope context.");
  return {
    version: normalized.version,
    flatDistanceYards: normalized.flatDistanceYards,
    targetElevationDelta: normalized.targetElevationDelta,
    playsLikeDistanceYards: normalized.playsLikeDistanceYards,
    localGradient: {
      alongTargetLine: normalized.localGradient.alongTargetLine,
      crossTargetLine: normalized.localGradient.crossTargetLine,
    },
    handedness: normalized.handedness,
    sidehill: normalized.sidehill,
    naturalCurveBiasTiles: normalized.naturalCurveBiasTiles,
  };
}

/**
 * Deterministic adapter for a persisted shot-like record. Records with no
 * slope data are returned unchanged, preserving historical shots byte-for-
 * byte; malformed optional data is discarded without invalidating the shot.
 */
export function normalizeShotSlopeCarrier<T extends Record<string, unknown>>(record: T): T & { shotSlope?: ShotSlopeContextV1 } {
  if (!("shotSlope" in record) && !("slopeContext" in record)) return record;
  const context = normalizeShotSlopeContext(record.shotSlope ?? record.slopeContext);
  const { slopeContext: _legacySlopeContext, shotSlope: _shotSlope, ...rest } = record;
  return (context
    ? { ...rest, shotSlope: serializeShotSlopeContext(context) }
    : rest) as T & { shotSlope?: ShotSlopeContextV1 };
}
