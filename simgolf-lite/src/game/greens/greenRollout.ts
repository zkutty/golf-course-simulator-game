import { ballTerrainAt, type BallCourse } from "../geometry/bunkerContact";
import { onTreeRough } from "../geometry/treeFootprint";
import { capturesPutt } from "./cup";
import type { AuthoritativeFlightGeometryV1, RetainedFlightResolutionV1 } from "../rules/obstacleCollision";
import type { ClubImpactV1 } from "../rules/shotStyles";
import type { Hole, Point, Terrain } from "../models/types";
import {
  GREEN_SURFACE_FIXED_POINT_SCALE,
  GREEN_SURFACE_SAMPLES_PER_AXIS,
  greenSurfaceHash,
  normalizeGreenLocalState,
  normalizeGreenProgram,
  normalizeGreenSurfaceV1,
  type GreenCourseCarrier,
  type GreenHoleConditionV1,
  type GreenProgram,
  type GreenLocalStateV1,
  type GreenSurfaceV1,
  type GreenZoneConditionV1,
} from "./greenSurface";

export const GREEN_ROLLOUT_VERSION = 1 as const;
export const GREEN_ROLLOUT_MAX_STEPS = 192 as const;
export const GREEN_ROLLOUT_MAX_PATH_POINTS = 98 as const;
export const GREEN_ROLLOUT_MAX_TRANSITIONS = 32 as const;

export type GreenRolloutSpin = "neutral" | "draw" | "fade" | "backspin";
export type GreenRolloutPace = "slow" | "medium" | "fast";

export interface GreenRolloutTimingV1 {
  version: 1;
  /** Fixed 0.1 second solver step of each retained path vertex, from landing. */
  steps: readonly number[];
}

export interface GreenRolloutTransitionV1 {
  step: number;
  from: string;
  to: string;
  at: Point;
}

export interface GreenRolloutEvidenceV1 {
  geometryHash: string;
  program: GreenProgram["preset"];
  realizedSpeedFeet: number;
  realizedFirmness: number;
  effectiveMoisture: number;
  weatherKind: string;
  rainInches: number;
  drainageLevel: number;
  requestedRollYards: number;
  club: string;
  sourceLie: string;
  trajectory: "low" | "standard" | "high";
  launchAngleDegrees: number;
  landingAngleDegrees: number;
  spin: GreenRolloutSpin;
  steps: number;
  workloadCapped: boolean;
}

/**
 * Immutable, JSON-safe green ground-path authority retained by previews,
 * committed shots, live golfers, replays, and architecture evidence.
 */
export interface GreenRolloutV1 {
  version: typeof GREEN_ROLLOUT_VERSION;
  seed: number;
  landing: Point;
  path: Point[];
  /** Older rollouts and moving endpoint-only physics have no timed samples. */
  timing?: GreenRolloutTimingV1;
  rest: Point;
  lieAfter: string;
  rollYards: number;
  breakTiles: number;
  downhillTiles: number;
  pace: GreenRolloutPace;
  transitions: GreenRolloutTransitionV1[];
  evidence: GreenRolloutEvidenceV1;
}

export interface FrozenGreenRolloutCourse extends Pick<
  GreenCourseCarrier,
  "width" | "height" | "tiles" | "elevations" | "greenSurface" | "greenProgram" | "greenLocalState"
> {
  obstacles?: BallCourse["obstacles"];
  holes: readonly Pick<Hole, "id" | "green">[];
}

export interface ResolveGreenRolloutInput {
  /** Only a directly played, grounded putter stroke can drop mid-step. */
  puttCup?: Point;
  course: FrozenGreenRolloutCourse;
  holeId: string;
  landing: Point;
  direction: Point;
  requestedRollYards: number;
  yardsPerTile: number;
  club: string;
  sourceLie: string;
  launchAngleDegrees: number;
  landingAngleDegrees: number;
  trajectory: "low" | "standard" | "high";
  spin: GreenRolloutSpin;
  /** Complete club/style impact budget; replaces historical strike multipliers once. */
  impact?: ClubImpactV1;
  weather?: { kind?: string; rainInches?: number };
  drainageLevel?: number;
  seed: number;
}

interface SurfaceSample {
  height: number;
  gradient: Point;
  terrain: string;
}

const SAMPLE_DIVISIONS = GREEN_SURFACE_SAMPLES_PER_AXIS - 1;
const TIME_STEP = 0.1;
const PATH_STRIDE = 2;
const STOP_SPEED = 0.022;
const BASE_GREEN_FRICTION = 0.22;

const TERRAIN_FRICTION: Readonly<Record<string, number>> = Object.freeze({
  green: BASE_GREEN_FRICTION,
  fairway: 0.3,
  tee: 0.31,
  path: 0.18,
  rough: 0.62,
  deep_rough: 0.9,
  sand: 1.1,
  waste_area: 0.82,
  water: 4,
  wetland: 2.8,
  out_of_bounds: 0.7,
});

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function round(value: number, places = 6): number {
  const scale = 10 ** places;
  const result = Math.round(value * scale) / scale;
  return Object.is(result, -0) ? 0 : result;
}

function roundedPoint(point: Point): Point {
  return { x: round(point.x), y: round(point.y) };
}

function inBounds(course: FrozenGreenRolloutCourse, point: Point): boolean {
  return point.x >= 0 && point.y >= 0 && point.x < course.width && point.y < course.height;
}

function terrainAt(course: FrozenGreenRolloutCourse, point: Point): string {
  if (!inBounds(course, point)) return "out_of_bounds";
  return String(ballTerrainAt(course, point));
}

function coarseHeight(course: FrozenGreenRolloutCourse, x: number, y: number): number {
  if (course.width < 1 || course.height < 1) return 0;
  const sx = clamp(x, 0, Math.max(0, course.width - 1.000001));
  const sy = clamp(y, 0, Math.max(0, course.height - 1.000001));
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = Math.min(course.width - 1, x0 + 1);
  const y1 = Math.min(course.height - 1, y0 + 1);
  const tx = sx - x0;
  const ty = sy - y0;
  const elevation = (cx: number, cy: number) => finite(course.elevations?.[cy * course.width + cx]);
  const top = elevation(x0, y0) * (1 - tx) + elevation(x1, y0) * tx;
  const bottom = elevation(x0, y1) * (1 - tx) + elevation(x1, y1) * tx;
  return top * (1 - ty) + bottom * ty;
}

function fineHeight(
  course: FrozenGreenRolloutCourse,
  surfaceTiles: ReadonlyMap<number, readonly number[]>,
  point: Point,
): number | null {
  // Height samples belong to the authored green grid. Projecting a ball
  // onto the bank must not move a green's height field onto an adjacent
  // sand cell or introduce a false slope at the cup.
  if (!inBounds(course, point)) return null;
  const x = Math.floor(point.x), y = Math.floor(point.y);
  if (String(course.tiles[y * course.width + x] ?? "rough") !== "green") return null;
  const offsets = surfaceTiles.get(y * course.width + x);
  // A green without a sculpted patch has a constant base, even beside
  // elevated rough. Keep the normal central differences at tile edges.
  if (!offsets) return finite(course.elevations?.[y * course.width + x]);
  const localX = clamp(point.x - x, 0, 0.999999) * SAMPLE_DIVISIONS;
  const localY = clamp(point.y - y, 0, 0.999999) * SAMPLE_DIVISIONS;
  const sampleX = Math.min(SAMPLE_DIVISIONS - 1, Math.floor(localX));
  const sampleY = Math.min(SAMPLE_DIVISIONS - 1, Math.floor(localY));
  const tx = localX - sampleX;
  const ty = localY - sampleY;
  const offset = (dx: number, dy: number) => offsets?.[(sampleY + dy) * GREEN_SURFACE_SAMPLES_PER_AXIS + sampleX + dx] ?? 0;
  const top = offset(0, 0) * (1 - tx) + offset(1, 0) * tx;
  const bottom = offset(0, 1) * (1 - tx) + offset(1, 1) * tx;
  const base = finite(course.elevations?.[y * course.width + x]);
  return base + (top * (1 - ty) + bottom * ty) / GREEN_SURFACE_FIXED_POINT_SCALE;
}

/** Bilinear fine-surface height with a bounded central-difference gradient. */
function preparedSurfaceSampler(
  course: FrozenGreenRolloutCourse,
  surfaceValue: GreenSurfaceV1 | undefined,
): (point: Point) => SurfaceSample {
  return normalizedSurfaceSampler(course, normalizeGreenSurfaceV1(surfaceValue, course)).sample;
}

function normalizedHeightSampler(course: FrozenGreenRolloutCourse, surface: GreenSurfaceV1): (point: Point) => number {
  const surfaceTiles = new Map(surface.tiles.map((tile) => [tile.y * course.width + tile.x, tile.offsets] as const));
  return (point) => fineHeight(course, surfaceTiles, point) ?? coarseHeight(course, point.x, point.y);
}

function normalizedSurfaceSampler(
  course: FrozenGreenRolloutCourse,
  surface: GreenSurfaceV1,
) {
  const height = normalizedHeightSampler(course, surface);
  // Roll integration already knows the terrain under the current point.
  // Keep its four slope probes independent of the public height/lie query.
  const gradient = (point: Point): Point => {
    const epsilon = 1 / 24;
    if (!surface.tiles.length && inBounds(course, point)) {
      const x = Math.floor(point.x), y = Math.floor(point.y);
      const index = y * course.width + x;
      // All four probes hit the same unsculpted green cell.
      if (course.tiles[index] === "green"
        && point.x - epsilon >= x && point.x + epsilon < x + 1
        && point.y - epsilon >= y && point.y + epsilon < y + 1) {
        return { x: 0, y: 0 };
      }
    }
    const left = height({ x: point.x - epsilon, y: point.y });
    const right = height({ x: point.x + epsilon, y: point.y });
    const top = height({ x: point.x, y: point.y - epsilon });
    const bottom = height({ x: point.x, y: point.y + epsilon });
    return {
      x: round(clamp((right - left) / (2 * epsilon), -4, 4), 6),
      y: round(clamp((bottom - top) / (2 * epsilon), -4, 4), 6),
    };
  };
  return {
    gradient,
    sample: (point: Point): SurfaceSample => ({
      height: round(height(point), 6),
      gradient: gradient(point),
      terrain: terrainAt(course, point),
    }),
  };
}

export const createGreenRolloutSurfaceSampler = preparedSurfaceSampler;

/** Same rounded physical height, without computing unused surface gradients. */
export function createGreenRolloutHeightSampler(
  course: FrozenGreenRolloutCourse,
  surfaceValue: GreenSurfaceV1 | undefined,
): (point: Point) => number {
  const height = normalizedHeightSampler(course, normalizeGreenSurfaceV1(surfaceValue, course));
  return (point) => round(height(point), 6);
}

export function sampleGreenRolloutSurface(
  course: FrozenGreenRolloutCourse,
  surfaceValue: GreenSurfaceV1 | undefined,
  point: Point,
): SurfaceSample {
  return preparedSurfaceSampler(course, surfaceValue)(point);
}

export function zoneFor(hole: GreenHoleConditionV1 | undefined, point: Point, pin: Point | undefined): GreenZoneConditionV1 {
  const usePin = pin != null && Math.hypot(point.x - pin.x, point.y - pin.y) <= 2.25;
  const zone = hole?.zones?.find((candidate) => candidate.zone === (usePin ? "pin" : "landing"));
  return zone ?? {
    zone: usePin ? "pin" : "landing",
    health: hole?.health ?? 1,
    moisture: hole?.moisture ?? 0.58,
    compaction: hole?.compaction ?? 0,
    wear: hole?.wear ?? 0,
    traffic: 0,
  };
}

export function realizedCondition(args: {
  program: GreenProgram;
  zone: GreenZoneConditionV1;
  rainInches: number;
  drainageLevel: number;
  weatherKind: string;
}): { speed: number; firmness: number; moisture: number } {
  const rainRetention = args.rainInches * (0.55 - args.drainageLevel * 0.11);
  const drying = args.weatherKind === "drought" ? 0.11 : args.weatherKind === "heat" ? 0.06 : args.weatherKind === "frost" ? -0.025 : 0;
  const moisture = clamp(args.zone.moisture + rainRetention - drying, 0, 1);
  const healthPenalty = (1 - args.zone.health) * 2.2;
  const wearPenalty = args.zone.wear * 1.25;
  const moistureSpeed = (0.56 - moisture) * 1.8;
  const mowGain = (3.5 - args.program.mowingHeightMillimeters) * 0.18;
  const rollGain = (args.program.rollingPasses - 1) * 0.12;
  const speed = clamp(args.program.targetSpeedFeet + mowGain + rollGain + moistureSpeed - healthPenalty - wearPenalty, 5.5, 15.5);
  const firmness = clamp(
    args.program.targetFirmness + (0.55 - moisture) * 0.48 + args.zone.compaction * 0.16 - (1 - args.zone.health) * 0.22,
    0,
    1,
  );
  return { speed: round(speed, 2), firmness: round(firmness, 3), moisture: round(moisture, 3) };
}

function frictionFor(terrain: string, condition: ReturnType<typeof realizedCondition>): number {
  if (terrain !== "green") return TERRAIN_FRICTION[terrain] ?? TERRAIN_FRICTION.rough;
  const speedFactor = clamp(9.5 / Math.max(5.5, condition.speed), 0.58, 1.7);
  const firmnessFactor = 1.12 - condition.firmness * 0.24;
  const moistureFactor = 0.92 + condition.moisture * 0.28;
  return BASE_GREEN_FRICTION * speedFactor * firmnessFactor * moistureFactor;
}

function pathDistance(path: readonly Point[]): number {
  let total = 0;
  for (let index = 1; index < path.length; index++) total += Math.hypot(path[index].x - path[index - 1].x, path[index].y - path[index - 1].y);
  return total;
}

function spinEnergy(spin: GreenRolloutSpin): number {
  if (spin === "backspin") return 0.72;
  return spin === "draw" || spin === "fade" ? 0.96 : 1;
}

function legacyWeatherRollMultiplier(kind: string): number {
  if (kind === "rain" || kind === "heavy_rain" || kind === "storm") return 0.55;
  if (kind === "drought" || kind === "heat") return 1.22;
  if (kind === "frost") return 0.78;
  return 1;
}

function lineTouchesGreen(course: FrozenGreenRolloutCourse, from: Point, direction: Point, distanceTiles: number, includeOtherContact = false): boolean {
  const samples = Math.min(96, Math.max(1, Math.ceil(distanceTiles * 4)));
  for (let index = 0; index <= samples; index++) {
    const distance = distanceTiles * index / samples;
    const point = { x: from.x + direction.x * distance, y: from.y + direction.y * distance };
    const terrain = terrainAt(course, point);
    if (terrain === "green" || (includeOtherContact && (terrain === "sand" || (terrain === "rough" && onTreeRough(course, point))))) return true;
  }
  return false;
}

function validPoint(value: unknown): value is Point {
  return value != null && typeof value === "object" && !Array.isArray(value)
    && Number.isFinite((value as Point).x) && Number.isFinite((value as Point).y);
}

/** Timing is shared by the rollout, shot motion, and opening receipts. */
export function isValidGreenRolloutTiming(value: unknown, pathLength: number): value is GreenRolloutTimingV1 {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as GreenRolloutTimingV1;
  if (Object.keys(candidate).length !== 2 || !Object.hasOwn(candidate, "version") || !Object.hasOwn(candidate, "steps")
    || candidate.version !== 1 || !Array.isArray(candidate.steps)
    || candidate.steps.length < 1 || candidate.steps.length > GREEN_ROLLOUT_MAX_PATH_POINTS
    || candidate.steps.length !== pathLength || candidate.steps[0] !== 0) return false;
  for (let index = 1; index < candidate.steps.length; index++) {
    const step = candidate.steps[index]!;
    if (!Number.isSafeInteger(step) || step > GREEN_ROLLOUT_MAX_STEPS || step <= candidate.steps[index - 1]!) return false;
  }
  return true;
}

/** Sample the recorded path in normalized ground time, including short final steps. */
export function sampleGreenRolloutPath(path: readonly Point[], timing: GreenRolloutTimingV1, progress: number): Point | null {
  if (!Array.isArray(path) || !isValidGreenRolloutTiming(timing, path.length) || !Array.from(path).every(validPoint)) return null;
  const fraction = clamp(Number.isNaN(progress) ? 0 : progress, 0, 1);
  const step = fraction * timing.steps[timing.steps.length - 1]!;
  for (let index = 1; index < path.length; index++) {
    const toStep = timing.steps[index]!;
    if (step > toStep) continue;
    const to = path[index]!;
    if (step === toStep) return { ...to };
    const from = path[index - 1]!;
    const fromStep = timing.steps[index - 1]!;
    const local = (step - fromStep) / (toStep - fromStep);
    return { x: from.x + (to.x - from.x) * local, y: from.y + (to.y - from.y) * local };
  }
  return { ...path[path.length - 1]! };
}

/** Strict guard for optional persisted rollout evidence. */
export function isValidGreenRollout(value: unknown): value is GreenRolloutV1 {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as GreenRolloutV1;
  if (
    candidate.version !== GREEN_ROLLOUT_VERSION
    || !Number.isSafeInteger(candidate.seed)
    || !validPoint(candidate.landing)
    || !validPoint(candidate.rest)
    || !Array.isArray(candidate.path)
    || candidate.path.length < 1
    || candidate.path.length > GREEN_ROLLOUT_MAX_PATH_POINTS
    || !Array.from(candidate.path).every(validPoint)
    || (candidate.timing !== undefined && !isValidGreenRolloutTiming(candidate.timing, candidate.path.length))
    || candidate.path[0].x !== candidate.landing.x
    || candidate.path[0].y !== candidate.landing.y
    || candidate.path.at(-1)?.x !== candidate.rest.x
    || candidate.path.at(-1)?.y !== candidate.rest.y
    || !Number.isFinite(candidate.rollYards)
    || candidate.rollYards < 0
    || !Number.isFinite(candidate.breakTiles)
    || !Number.isFinite(candidate.downhillTiles)
    || !["slow", "medium", "fast"].includes(candidate.pace)
    || typeof candidate.lieAfter !== "string"
    || !Array.isArray(candidate.transitions)
    || candidate.transitions.length > GREEN_ROLLOUT_MAX_TRANSITIONS
  ) return false;
  const evidence = candidate.evidence;
  return evidence != null && typeof evidence === "object" && !Array.isArray(evidence)
    && typeof evidence.geometryHash === "string"
    && typeof evidence.program === "string"
    && Number.isFinite(evidence.realizedSpeedFeet)
    && Number.isFinite(evidence.realizedFirmness)
    && Number.isFinite(evidence.effectiveMoisture)
    && Number.isFinite(evidence.steps)
    && typeof evidence.club === "string"
    && typeof evidence.sourceLie === "string"
    && ["low", "standard", "high"].includes(evidence.trajectory)
    && Number.isFinite(evidence.landingAngleDegrees)
    && evidence.steps >= 0
    && evidence.steps <= GREEN_ROLLOUT_MAX_STEPS
    && (candidate.timing === undefined || candidate.timing.steps.at(-1) === evidence.steps)
    && typeof evidence.workloadCapped === "boolean"
    && candidate.transitions.every((transition) => Number.isSafeInteger(transition.step)
      && typeof transition.from === "string" && typeof transition.to === "string" && validPoint(transition.at));
}

interface PreparedGreenRollout {
  program: GreenProgram;
  local: GreenLocalStateV1;
  geometryHash: string;
  sampler: () => ReturnType<typeof normalizedSurfaceSampler>;
}

function prepareGreenRollout(course: FrozenGreenRolloutCourse): PreparedGreenRollout {
  const surface = normalizeGreenSurfaceV1(course.greenSurface, course);
  let sampler: ReturnType<typeof normalizedSurfaceSampler> | undefined;
  return {
    program: normalizeGreenProgram(course.greenProgram),
    local: normalizeGreenLocalState(course.greenLocalState, course),
    geometryHash: greenSurfaceHash(surface),
    sampler: () => sampler ??= normalizedSurfaceSampler(course, surface),
  };
}

/**
 * Reuse preparation within one bounded planning call. Copy every physical input
 * into the closure so caller edits cannot invalidate a previously prepared
 * candidate batch. Results still come from the same ground resolver below.
 */
export function createGreenRolloutContext(course: FrozenGreenRolloutCourse) {
  const captured: FrozenGreenRolloutCourse = {
    width: course.width,
    height: course.height,
    tiles: course.tiles.slice(),
    obstacles: course.obstacles?.map(({ x, y, type }) => ({ x, y, type })),
    elevations: course.elevations?.slice(),
    holes: course.holes.map((hole) => ({ id: hole.id, green: hole.green ? { ...hole.green } : null })),
  };
  return createFrozenGreenRolloutContext({ ...captured,
    greenSurface: course.greenSurface,
    greenProgram: course.greenProgram,
    greenLocalState: course.greenLocalState,
  });
}

/** Borrow inputs already owned by an immutable shot snapshot. */
export function createFrozenGreenRolloutContext(course: FrozenGreenRolloutCourse) {
  const prepared = prepareGreenRollout(course);
  return Object.freeze({
    sampleSurface: (point: Point) => prepared.sampler().sample(point),
    resolve: (input: Omit<ResolveGreenRolloutInput, "course">) => resolvePreparedGreenRollout({ ...input, course }, prepared),
  });
}

/**
 * One deterministic ground-path resolver for every shot consumer. The fixed
 * step and bounded retained path make pathological tiers/false fronts safe.
 */
export function resolveGreenRollout(input: ResolveGreenRolloutInput): GreenRolloutV1 {
  return resolvePreparedGreenRollout(input, prepareGreenRollout(input.course));
}

function resolvePreparedGreenRollout(input: ResolveGreenRolloutInput, prepared: PreparedGreenRollout): GreenRolloutV1 {
  const { program, local } = prepared;
  const hole = input.course.holes.find((candidate) => candidate.id === input.holeId);
  const conditionHole = local.holes.find((candidate) => candidate.holeId === input.holeId);
  const pin = hole && "green" in hole && hole.green && typeof hole.green === "object" ? hole.green as Point : undefined;
  const rainInches = clamp(finite(input.weather?.rainInches), 0, 4);
  const weatherKind = String(input.weather?.kind ?? "unknown").slice(0, 32);
  const drainageLevel = clamp(Math.round(finite(input.drainageLevel)), 0, 3);
  const condition = realizedCondition({
    program,
    zone: zoneFor(conditionHole, input.landing, pin),
    rainInches,
    drainageLevel,
    weatherKind,
  });
  const requestedTiles = clamp(finite(input.requestedRollYards) / Math.max(1, finite(input.yardsPerTile, 10)), 0, 24);
  const directionLength = Math.hypot(finite(input.direction.x), finite(input.direction.y));
  const direction = directionLength > 1e-9
    ? { x: input.direction.x / directionLength, y: input.direction.y / directionLength }
    : { x: 1, y: 0 };
  const landing = roundedPoint(input.landing);
  const initialTerrain = terrainAt(input.course, landing);
  const legacyRequestedTiles = requestedTiles * legacyWeatherRollMultiplier(weatherKind);
  let path: Point[] = [landing];
  let timing: GreenRolloutTimingV1 | undefined;
  let transitions: GreenRolloutTransitionV1[] = [];
  let rest = landing;
  let steps = 0;
  let workloadCapped = false;
  const fineInteraction = Boolean(input.impact) || initialTerrain === "green"
    || lineTouchesGreen(input.course, landing, direction, legacyRequestedTiles, true);
  // Greens, bunker contours and tree beds need timed samples so the
  // local material can slow the ball within a tile.
  if (!fineInteraction) {
    rest = roundedPoint({
      x: landing.x + direction.x * legacyRequestedTiles,
      y: landing.y + direction.y * legacyRequestedTiles,
    });
    const lieAfter = terrainAt(input.course, rest);
    path = legacyRequestedTiles > 0 ? [landing, rest] : [landing];
    transitions = lieAfter !== initialTerrain
      ? [{ step: 1, from: initialTerrain, to: lieAfter, at: rest }]
      : [];
    steps = legacyRequestedTiles > 0 ? 1 : 0;
    if (steps === 0) timing = { version: 1, steps: [0] };
  } else {
    const pathSteps = [0];
    const slopeAt = prepared.sampler().gradient;
    // Club/strike energy is independent of maintenance condition. Surface
    // speed, moisture, and firmness act through deceleration after impact.
    const landingFriction = initialTerrain === "green" ? BASE_GREEN_FRICTION : frictionFor(initialTerrain, condition);
    // Inverting thick-grass drag for a full roll budget gives a chip
    // excess speed if it immediately crosses onto the green. Bound only
    // the launch energy. Each step below still uses actual local drag.
    const initialFriction = input.impact?.clubId === "chip" && landingFriction > 2 * BASE_GREEN_FRICTION
      && lineTouchesGreen(input.course, landing, direction, requestedTiles)
      ? 2 * BASE_GREEN_FRICTION : landingFriction;
    const angleEnergy = input.club === "Putter"
      ? 1
      : clamp(1.1 - clamp(finite(input.landingAngleDegrees), 0, 90) / 135, 0.5, 1.05);
    const lieEnergy = input.sourceLie === "green" || input.sourceLie === "fairway" || input.sourceLie === "tee"
      ? 1
      : input.sourceLie === "rough" ? 0.94 : input.sourceLie === "sand" || input.sourceLie === "deep_rough" ? 0.82 : 0.9;
    const trajectoryEnergy = input.trajectory === "low" ? 1.04 : input.trajectory === "high" ? 0.94 : 1;
    let speed = Math.sqrt(Math.max(0, 2 * Math.max(0.08, initialFriction) * requestedTiles))
      * (input.impact ? 1 : spinEnergy(input.spin) * angleEnergy * lieEnergy * trajectoryEnergy);
    let velocity = { x: direction.x * speed, y: direction.y * speed };
    let position = { ...landing };
    let terrain = initialTerrain;
    let stoppedInWater = false;
    // Retain the speed of the actual vector. Capping can change it by a rounding bit.
    speed = Math.hypot(velocity.x, velocity.y);
    while (steps < GREEN_ROLLOUT_MAX_STEPS && requestedTiles > 0.0001) {
      const gradient = slopeAt(position);
      const friction = frictionFor(terrain, condition);
      const gravity = {
        x: clamp(-gradient.x * 0.34, -0.58, 0.58),
        y: clamp(-gradient.y * 0.34, -0.58, 0.58),
      };
      const alongGravity = speed > 1e-9 ? (gravity.x * velocity.x + gravity.y * velocity.y) / speed : 0;
      if (speed <= STOP_SPEED && alongGravity <= friction * 0.78) break;
      const drag = speed > 1e-9 ? { x: velocity.x / speed * friction, y: velocity.y / speed * friction } : { x: 0, y: 0 };
      let nextVelocity = {
        x: velocity.x + (gravity.x - drag.x) * TIME_STEP,
        y: velocity.y + (gravity.y - drag.y) * TIME_STEP,
      };
      if (speed > 0 && nextVelocity.x * velocity.x + nextVelocity.y * velocity.y < 0 && Math.hypot(gravity.x, gravity.y) < friction) nextVelocity = { x: 0, y: 0 };
      let nextSpeed = Math.hypot(nextVelocity.x, nextVelocity.y);
      if (nextSpeed > 4) {
        nextVelocity.x *= 4 / nextSpeed;
        nextVelocity.y *= 4 / nextSpeed;
        nextSpeed = Math.hypot(nextVelocity.x, nextVelocity.y);
      }
      const next = {
        x: position.x + (velocity.x + nextVelocity.x) * 0.5 * TIME_STEP,
        y: position.y + (velocity.y + nextVelocity.y) * 0.5 * TIME_STEP,
      };
      const drop = input.club === "Putter" && input.puttCup && capturesPutt(position, next, input.puttCup, input.yardsPerTile,
        speed * input.yardsPerTile, nextSpeed * input.yardsPerTile);
      if (drop) Object.assign(next, input.puttCup);
      const nextTerrain = terrainAt(input.course, next);
      steps++;
      if (nextTerrain !== terrain && transitions.length < GREEN_ROLLOUT_MAX_TRANSITIONS) transitions.push({ step: steps, from: terrain, to: nextTerrain, at: roundedPoint(next) });
      position = next;
      velocity = nextVelocity;
      speed = nextSpeed;
      terrain = nextTerrain;
      if (steps % PATH_STRIDE === 0 && path.length < GREEN_ROLLOUT_MAX_PATH_POINTS - 1) {
        path.push(roundedPoint(position));
        pathSteps.push(steps);
      }
      stoppedInWater = terrain === "water" || terrain === "wetland";
      if (stoppedInWater || drop) break;
    }
    workloadCapped = steps >= GREEN_ROLLOUT_MAX_STEPS && !stoppedInWater;
    rest = roundedPoint(position);
    if (pathSteps.at(-1) !== steps) {
      path.push(rest);
      pathSteps.push(steps);
    }
    timing = { version: 1, steps: pathSteps };
  }
  const displacement = { x: rest.x - landing.x, y: rest.y - landing.y };
  const lateral = displacement.x * -direction.y + displacement.y * direction.x;
  const forward = displacement.x * direction.x + displacement.y * direction.y;
  const rollYards = pathDistance(path) * Math.max(1, finite(input.yardsPerTile, 10));
  const pace: GreenRolloutPace = condition.speed < 8.8 ? "slow" : condition.speed > 10.6 ? "fast" : "medium";
  return {
    version: GREEN_ROLLOUT_VERSION,
    seed: input.seed | 0,
    landing,
    path,
    ...(timing ? { timing } : {}),
    rest,
    lieAfter: terrainAt(input.course, rest),
    rollYards: round(rollYards, 1),
    breakTiles: fineInteraction ? round(lateral, 3) : 0,
    downhillTiles: fineInteraction ? round(forward - requestedTiles, 3) : 0,
    pace,
    transitions,
    evidence: {
      geometryHash: prepared.geometryHash,
      program: program.preset,
      realizedSpeedFeet: condition.speed,
      realizedFirmness: condition.firmness,
      effectiveMoisture: condition.moisture,
      weatherKind,
      rainInches: round(rainInches, 3),
      drainageLevel,
      requestedRollYards: round(Math.max(0, finite(input.requestedRollYards)), 1),
      club: String(input.club).slice(0, 40),
      sourceLie: String(input.sourceLie).slice(0, 32),
      trajectory: input.trajectory,
      launchAngleDegrees: round(clamp(finite(input.launchAngleDegrees), 0, 90), 2),
      landingAngleDegrees: round(clamp(finite(input.landingAngleDegrees), 0, 90), 2),
      spin: input.spin,
      steps: Math.min(steps, GREEN_ROLLOUT_MAX_STEPS),
      workloadCapped,
    },
  };
}

export function terrainForGreenRollout(course: FrozenGreenRolloutCourse, point: Point): Terrain | "out_of_bounds" {
  return terrainAt(course, point) as Terrain | "out_of_bounds";
}

/** Physical solver time, independent of the playback clock and speed setting. */
export const ROLLOUT_STEP_SECONDS = TIME_STEP;
export const REBOUND_GRAVITY = 9.80665 / .9144; // yards / second²
export const MAX_REBOUND_HOPS = 3;
export const MIN_REBOUND_SPEED = .4; // below a ball radius of lift
const MAX_REBOUND_SPEED = 6.5;
export const MIN_HOP_SECONDS = .04;
export const MAX_HOP_SECONDS = 1.5;
const MATERIAL_RESTITUTION = { green: .155, fairway: .21, tee: .21, path: .34 } as const;
type ReboundSurface = keyof typeof MATERIAL_RESTITUTION;
type GroundVertex = { point: Point; heightYards: number };

export interface RolloutReboundV1 {
  version: 1;
  terrain: ReboundSurface;
  firmness: number;
  moisture: number;
  stoppingPotential: number;
  /** Contiguous ballistic intervals measured in solver seconds since landing. */
  hops: readonly { startSeconds: number; endSeconds: number; startHeightYards: number; launchYardsPerSecond: number }[];
}

export function reboundRestitution(surface: Omit<RolloutReboundV1, "version" | "hops">): number {
  // Restitution acts on normal velocity. Squaring it gives retained normal energy.
  const material = MATERIAL_RESTITUTION[surface.terrain];
  const condition = surface.terrain === "path" ? 1 : .8 + .44 * surface.firmness - .2 * surface.moisture;
  return material * condition * (1 - .5 * surface.stoppingPotential);
}

/** Estimate incident speed from the frozen carry and gravitational flight time.
 * The club's descent angle supplies the direction at impact, relative to grade.
 * This normal impulse never adds energy to the existing forward roll budget.
 */
export function reboundLaunchSpeed(
  flight: AuthoritativeFlightGeometryV1, yardsPerTile: number, angle: number,
  ground: readonly GroundVertex[], restitution: number,
): number {
  const apex = flight.apexHeightYards;
  const carry = Math.hypot(flight.to.x - flight.from.x, flight.to.y - flight.from.y) * yardsPerTile;
  const run = Math.hypot(ground[1].point.x - ground[0].point.x, ground[1].point.y - ground[0].point.y) * yardsPerTile;
  if (apex <= 0 || carry <= 0 || run <= 0 || angle <= 0) return 0;
  const duration = Math.sqrt(8 * apex / REBOUND_GRAVITY);
  const descent = 4 * apex + flight.startHeightYards - flight.endHeightYards;
  if (descent <= 0) return 0;
  const speed = Math.hypot(carry, descent) / duration;
  const grade = Math.atan2(ground[1].heightYards - ground[0].heightYards, run);
  const normal = speed * Math.sin(angle * Math.PI / 180 + grade);
  return clamp(normal * restitution, 0, MAX_REBOUND_SPEED);
}

export function reboundAltitude(hop: RolloutReboundV1["hops"][number], seconds: number): number {
  const t = seconds - hop.startSeconds;
  return hop.startHeightYards + t * (hop.launchYardsPerSecond - .5 * REBOUND_GRAVITY * t);
}

/**
 * Use a conservative swept footprint. Never claim a hop through a material
 * boundary or an obstacle. The existing flight volumes fit within .9 tiles.
 * A retained segment is at most two solver steps at four tiles per second.
 */
function clearReboundSegment(course: FrozenGreenRolloutCourse, obstacles: readonly Point[], terrain: string, a: Point, b: Point): boolean {
  const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
  if (right - left > 1 || bottom - top > 1) return false;
  // A curved lip may enter this segment without crossing a raw tile edge.
  // Sand has no rebound. Conservatively end a hop at any projected sand cell.
  for (let x = Math.floor(left + .5); x <= Math.floor(right + .5) && x < course.width; x++) {
    for (let y = Math.floor(top + .5); y <= Math.floor(bottom + .5) && y < course.height; y++) {
      if (x >= 0 && y >= 0 && course.tiles[y * course.width + x] === "sand") return false;
    }
  }
  for (let x = Math.floor(left); x <= Math.floor(right); x++) {
    for (let y = Math.floor(top); y <= Math.floor(bottom); y++) {
      if (terrainAt(course, { x, y }) !== terrain) return false;
    }
  }
  return !obstacles.some(({ x, y }) => x >= left - .9 && x <= right + .9 && y >= top - .9 && y <= bottom + .9);
}

/**
 * Commit only. Intersect a free-falling ball with each timed linear ground
 * segment, retaining complete hops only. A partial arc is never stretched to
 * rest. Planning candidates do not run this pass or allocate rebound records.
 */
export function resolveRolloutRebound(args: {
  course: FrozenGreenRolloutCourse; obstacles: readonly Point[]; rollout: GreenRolloutV1;
  ground: readonly GroundVertex[]; flight: RetainedFlightResolutionV1; impact: ClubImpactV1; yardsPerTile: number;
}): RolloutReboundV1 | undefined {
  const { course, obstacles, rollout, ground, flight, impact, yardsPerTile } = args;
  const steps = rollout.timing?.steps;
  const terrain = terrainAt(course, rollout.landing);
  if (!steps || steps.length !== ground.length || ground.length < 2 || flight.collision.kind !== "none"
    || impact.clubId === "putter" || rollout.rollYards <= 0 || rollout.evidence.workloadCapped
    || !Object.hasOwn(MATERIAL_RESTITUTION, terrain)) return;
  const surface = { terrain: terrain as ReboundSurface, firmness: rollout.evidence.realizedFirmness,
    moisture: rollout.evidence.effectiveMoisture, stoppingPotential: impact.stoppingPotential };
  const restitution = reboundRestitution(surface);
  let speed = reboundLaunchSpeed(flight.geometry, yardsPerTile, impact.landingAngleDegrees, ground, restitution);
  const hops: RolloutReboundV1["hops"][number][] = [];
  let startSeconds = 0, startHeightYards = ground[0].heightYards;
  let index = 1;
  outer: while (hops.length < MAX_REBOUND_HOPS && speed >= MIN_REBOUND_SPEED && index < ground.length) {
    let launchYardsPerSecond: number | undefined;
    for (; index < ground.length; index++) {
      const from = ground[index - 1], to = ground[index];
      const left = steps[index - 1] * TIME_STEP, right = steps[index] * TIME_STEP;
      if (right <= startSeconds) continue;
      if ((rollout.transitions[0]?.step ?? Infinity) <= steps[index]
        || !clearReboundSegment(course, obstacles, terrain, from.point, to.point)) break outer;
      const slope = (to.heightYards - from.heightYards) / (right - left);
      launchYardsPerSecond ??= speed + slope;
      const dt = right - startSeconds;
      if (startHeightYards + dt * (launchYardsPerSecond - .5 * REBOUND_GRAVITY * dt) > to.heightYards) continue;
      // Positive root of ball(t) - ground(t) = 0 on this segment.
      const v = launchYardsPerSecond - slope;
      const h = startHeightYards - (from.heightYards + slope * (startSeconds - left));
      const elapsed = (v + Math.sqrt(Math.max(0, v * v + 2 * REBOUND_GRAVITY * h))) / REBOUND_GRAVITY;
      const endSeconds = Math.min(right, startSeconds + elapsed);
      if (elapsed < MIN_HOP_SECONDS || endSeconds >= steps.at(-1)! * TIME_STEP || elapsed > MAX_HOP_SECONDS) break outer;
      hops.push({ startSeconds, endSeconds, startHeightYards, launchYardsPerSecond });
      const closingSpeed = REBOUND_GRAVITY * elapsed - v;
      speed = Math.min(speed, closingSpeed) * restitution;
      startHeightYards = from.heightYards + slope * (endSeconds - left);
      startSeconds = endSeconds;
      continue outer;
    }
  }
  return hops.length ? { version: 1, ...surface, hops } : undefined;
}
