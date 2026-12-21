import { ballTerrainAt } from "../geometry/bunkerContact";
import { onTreeRough } from "../geometry/treeFootprint";
import type { ObstacleType, Point, Terrain } from "../models/types";
import type { ShotClearanceEvidence, ShotCollision, ShotFlightProfile } from "./contracts";

/** Elevation steps are rendered and balanced as approximately 2–3 yards. */
export const ELEVATION_STEP_YARDS = 2.5;

/** A small fixed step makes narrow trunks deterministic without random casts. */
export const FLIGHT_SAMPLE_STEP_TILES = 0.05;

export const MAX_FLIGHT_CURVE_TILES = 8;
export const MAX_RETAINED_FLIGHT_DIVISIONS = 32768;

/** Signed displacement at the middle of the from → to chord, in tiles. */
export interface FlightCurveV1 {
  kind: "lateral_quadratic_v1";
  lateralOffsetTiles: number;
}

/** Compact frozen geometry; heights are absolute yards above the course datum. */
export interface AuthoritativeFlightGeometryV1 {
  version: 1;
  from: Point;
  to: Point;
  startHeightYards: number;
  endHeightYards: number;
  apexHeightYards: number;
  /** Peak along the level carry. Absent on symmetric legacy arcs. */
  apexFraction?: number;
  curve?: FlightCurveV1;
}

export interface RetainedFlightResolutionV1 {
  geometry: AuthoritativeFlightGeometryV1;
  sampleDivisions: number;
  /** Exact source sample, never a nearest-point match against a later path. */
  endSampleIndex: number;
  collision: ShotCollision;
  /** x/y/type are the existing frozen obstacle identity. */
  obstacle?: FlightObstacle;
}

type VolumeName = "trunk" | "canopy" | "body";

interface ObstacleVolume {
  name: VolumeName;
  radiusTiles: number;
  minHeightYards: number;
  maxHeightYards: number;
}

const TREE_TRUNK_RADIUS_TILES = .24;

const VOLUMES: Readonly<Record<ObstacleType, readonly ObstacleVolume[]>> = {
  tree: [
    { name: "trunk", radiusTiles: TREE_TRUNK_RADIUS_TILES, minHeightYards: 0, maxHeightYards: 8 },
    { name: "canopy", radiusTiles: 0.9, minHeightYards: 8, maxHeightYards: 24 },
  ],
  bush: [{ name: "body", radiusTiles: 0.7, minHeightYards: 0, maxHeightYards: 3 }],
  rock: [{ name: "body", radiusTiles: 0.6, minHeightYards: 0, maxHeightYards: 2.4 }],
};
const OUTER_RADII = {
  tree: Math.max(...VOLUMES.tree.map((volume) => volume.radiusTiles)),
  bush: Math.max(...VOLUMES.bush.map((volume) => volume.radiusTiles)),
  rock: Math.max(...VOLUMES.rock.map((volume) => volume.radiusTiles)),
};

/** Ground-level tree contact uses the same footprint as the flight resolver. */
export function overlapsTreeTrunk(point: Point, tree: Point): boolean {
  const radius = TREE_TRUNK_RADIUS_TILES;
  return Math.abs(point.x - tree.x) <= radius && Math.hypot(point.x - tree.x, point.y - tree.y) <= radius;
}

/** Ground contact uses the body footprint, never the outer canopy. */
export function overlapsGroundObstacle(point: Point, obstacle: Point, type: ObstacleType): boolean {
  return Math.hypot(point.x - obstacle.x, point.y - obstacle.y) <= VOLUMES[type][0].radiusTiles;
}

export interface FlightObstacle {
  x: number;
  y: number;
  type: ObstacleType;
}

export interface ObstacleCollisionInput {
  from: Point;
  to: Point;
  flight: {
    profile: ShotFlightProfile;
    apexHeightYards: number;
    apexFraction?: number;
    curve?: FlightCurveV1;
  };
  width: number;
  height: number;
  yardsPerTile: number;
  /** Optional already sampled physical surface heights, frozen at shot resolve. */
  endpointHeightsYards?: { from: number; to: number };
  /** Frozen physical surface authority for modern shots; absent preserves legacy nearest-tile sampling. */
  terrainHeightAtYards?: (point: Point) => number;
  elevations?: readonly number[];
  tiles?: readonly Terrain[];
  obstacles: readonly FlightObstacle[];
  /** Set when the caller supplies the output of prepareObstacleInput. */
  obstaclesAreStable?: boolean;
  /** Versioned new-shot callers opt in; legacy result bytes remain unchanged. */
  retainGeometry?: boolean;
  /** Planning-only evidence range beyond all possible obstacle contacts. */
  clearanceMarginTiles?: number;
}

export interface FlightPathSample {
  point: Point;
  t: number;
  pathHeightYards: number;
  terrainHeightYards: number;
}

export interface ObstacleCollisionResolution {
  samples: readonly FlightPathSample[];
  collision: ShotCollision;
  clearance: readonly ShotClearanceEvidence[];
  retained?: RetainedFlightResolutionV1;
}

function rounded(value: number): number {
  if (Number.isInteger(value)) return value === 0 ? 0 : value;
  // Only primitive Numbers may enter this branch; forged runtime carriers must
  // preserve the original toFixed call (including its errors/custom behavior).
  // |value| < 1e6 bounds multiplication error by 2^-14. The .499 guard,
  // including <=2^-54 subtraction error, proves the exact decimal integer is
  // uniquely nearest. Integer/1e6 division and parsing its <=13-digit decimal
  // both round the same rational; near-half/large/nonfinite values fall back.
  // ECMA-262: #sec-number.prototype.tofixed, #sec-math.round,
  // #sec-roundmvresult, #sec-numeric-types-number-divide (https://tc39.es/ecma262/).
  if (typeof value === "number" && Math.abs(value) < 1_000_000) {
    const scaled = value * 1_000_000;
    const nearest = Math.round(scaled);
    if (Math.abs(scaled - nearest) < 0.499) return nearest / 1_000_000;
  }
  return Number(value.toFixed(6));
}

export function prepareObstacleInput(obstacles: readonly FlightObstacle[]): readonly FlightObstacle[] {
  const typeOrder: Readonly<Record<ObstacleType, number>> = { bush: 0, rock: 1, tree: 2 };
  return obstacles
    .filter((obstacle): obstacle is FlightObstacle =>
      Number.isFinite(obstacle.x)
      && Number.isFinite(obstacle.y)
      && (obstacle.type === "tree" || obstacle.type === "bush" || obstacle.type === "rock"),
    )
    .slice()
    .sort((a, b) => a.x - b.x || a.y - b.y || typeOrder[a.type] - typeOrder[b.type]);
}

function segmentDistance(point: Point, from: Point, to: Point): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= 1e-9) return Math.hypot(point.x - from.x, point.y - from.y);
  const progress = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared));
  return Math.hypot(
    point.x - (from.x + dx * progress),
    point.y - (from.y + dy * progress),
  );
}

// The distance and collision scans must advance by the same span as each box.
const FLIGHT_BLOCK = 16;

interface FlightBounds {
  blocks: number[][];
  groups: number[][];
}
const FLIGHT_GROUP_BLOCKS = 16;

function flightSampleBounds(samples: readonly FlightPathSample[]): FlightBounds {
  const bounds: number[][] = [];
  for (let start = 0; start < samples.length; start += FLIGHT_BLOCK) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    const end = Math.min(start + FLIGHT_BLOCK, samples.length);
    for (let index = start; index < end; index++) {
      const { x, y } = samples[index]!.point;
      left = Math.min(left, x); top = Math.min(top, y);
      right = Math.max(right, x); bottom = Math.max(bottom, y);
    }
    const margin = Number.EPSILON * 16 * Math.max(1, Math.abs(left), Math.abs(top), Math.abs(right), Math.abs(bottom));
    bounds.push([left, top, right, bottom, margin]);
  }
  // Coarse boxes contain complete sample blocks. Their margin is at least
  // every contained block's margin, so skipping one preserves nearest ties.
  const groups: number[][] = [];
  for (let start = 0; start < bounds.length; start += FLIGHT_GROUP_BLOCKS) {
    const group = [Infinity, Infinity, -Infinity, -Infinity, 0];
    for (let index = start; index < Math.min(start + FLIGHT_GROUP_BLOCKS, bounds.length); index++) {
      const box = bounds[index]!;
      group[0] = Math.min(group[0]!, box[0]!); group[1] = Math.min(group[1]!, box[1]!);
      group[2] = Math.max(group[2]!, box[2]!); group[3] = Math.max(group[3]!, box[3]!);
      group[4] = Math.max(group[4]!, box[4]!);
    }
    groups.push(group);
  }
  return { blocks: bounds, groups };
}

function nearestSample(samples: readonly FlightPathSample[], obstacle: FlightObstacle, curved: boolean, bounds?: FlightBounds): { sample: FlightPathSample; distance: number } {
  const lastIndex = Math.max(0, samples.length - 1);
  const first = samples[0]!;
  const last = samples[lastIndex]!;
  const dx = last.point.x - first.point.x;
  const dy = last.point.y - first.point.y;
  const lengthSquared = dx * dx + dy * dy;
  const projected = lengthSquared <= 1e-9
    ? 0
    : Math.max(0, Math.min(1, ((obstacle.x - first.point.x) * dx + (obstacle.y - first.point.y) * dy) / lengthSquared));
  const center = Math.round(projected * lastIndex);
  // A chord projection is not a nearest-point proof for a curved trajectory.
  const start = curved ? 0 : Math.max(0, center - 2);
  const end = curved ? lastIndex : Math.min(lastIndex, center + 2);
  const seed = samples[center]!.point;
  const seedDistance = bounds ? Math.hypot(seed.x - obstacle.x, seed.y - obstacle.y) : Infinity;
  const margin = Number.EPSILON * 16 * Math.max(1, Math.abs(obstacle.x), Math.abs(obstacle.y));
  let closest = first;
  let closestDistance = Infinity;
  let index = start;
  while (index <= end) {
    let blockEnd = end + 1;
    if (bounds) {
      const blockIndex = index / FLIGHT_BLOCK;
      if (blockIndex % FLIGHT_GROUP_BLOCKS === 0) {
        const group = bounds.groups[blockIndex / FLIGHT_GROUP_BLOCKS]!;
        const gx = Math.max(group[0]! - obstacle.x, 0, obstacle.x - group[2]!);
        const gy = Math.max(group[1]! - obstacle.y, 0, obstacle.y - group[3]!);
        const limit = Math.min(seedDistance, closestDistance) + Math.max(margin, group[4]!);
        if (gx * gx + gy * gy > limit * limit) { index += FLIGHT_BLOCK * FLIGHT_GROUP_BLOCKS; continue; }
      }
      const box = bounds.blocks[blockIndex]!;
      const dx = Math.max(box[0]! - obstacle.x, 0, obstacle.x - box[2]!);
      const dy = Math.max(box[1]! - obstacle.y, 0, obstacle.y - box[3]!);
      const limit = Math.min(seedDistance, closestDistance) + Math.max(margin, box[4]!);
      blockEnd = Math.min(index + FLIGHT_BLOCK, end + 1);
      if (dx * dx + dy * dy > limit * limit) { index = blockEnd; continue; }
    }
    // Visit surviving samples in their original order, including near ties.
    for (; index < blockEnd; index++) {
      const sample = samples[index]!;
      const sx = sample.point.x - obstacle.x, sy = sample.point.y - obstacle.y;
      // Reject only clear losers. Keep hypot and first-in-order tie breaking
      // for the winner and near-equal distances in saved clearance records.
      if (sx * sx + sy * sy > closestDistance * closestDistance * (1 + 16 * Number.EPSILON)) continue;
      const distance = Math.hypot(sx, sy);
      if (distance < closestDistance) {
        closest = sample;
        closestDistance = distance;
      }
    }
  }
  return { sample: closest, distance: closestDistance };
}

function boundedNumber(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum;
}

function geometryRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function geometryPoint(value: unknown): value is Point {
  if (!geometryRecord(value)) return false;
  const point = value;
  return Object.keys(point).every((key) => key === "x" || key === "y")
    && boundedNumber(point.x, -1_000_000, 1_000_000) && boundedNumber(point.y, -1_000_000, 1_000_000);
}

export function isValidFlightCurveV1(value: unknown): value is FlightCurveV1 {
  if (!geometryRecord(value)) return false;
  const curve = value;
  return Object.keys(curve).every((key) => key === "kind" || key === "lateralOffsetTiles")
    && curve.kind === "lateral_quadratic_v1"
    && boundedNumber(curve.lateralOffsetTiles, -MAX_FLIGHT_CURVE_TILES, MAX_FLIGHT_CURVE_TILES);
}

// Beyond this peak the descending cubic would develop an inflection
// near touchdown, making the peak on a steep grade ambiguous.
export const MAX_APEX_FRACTION = .5625;

export function isValidAuthoritativeFlightGeometryV1(value: unknown): value is AuthoritativeFlightGeometryV1 {
  if (!geometryRecord(value)) return false;
  const geometry = value;
  if (!Object.keys(geometry).every((key) => ["version", "from", "to", "startHeightYards", "endHeightYards", "apexHeightYards", "apexFraction", "curve"].includes(key))
    || geometry.version !== 1 || !geometryPoint(geometry.from) || !geometryPoint(geometry.to)
    || !boundedNumber(geometry.startHeightYards, -1_000_000, 1_000_000)
    || !boundedNumber(geometry.endHeightYards, -1_000_000, 1_000_000)
    || !boundedNumber(geometry.apexHeightYards, 0, 10_000)
    || (geometry.apexFraction !== undefined && !boundedNumber(geometry.apexFraction, .5, MAX_APEX_FRACTION))
    || (geometry.curve !== undefined && !isValidFlightCurveV1(geometry.curve))) return false;
  const travelBound = Math.hypot(geometry.to.x - geometry.from.x, geometry.to.y - geometry.from.y)
    + 4 * Math.abs((geometry.curve as FlightCurveV1 | undefined)?.lateralOffsetTiles ?? 0);
  const lateralBound = Math.abs((geometry.curve as FlightCurveV1 | undefined)?.lateralOffsetTiles ?? 0);
  return travelBound <= MAX_RETAINED_FLIGHT_DIVISIONS * FLIGHT_SAMPLE_STEP_TILES
    && Math.max(Math.abs(geometry.from.x), Math.abs(geometry.to.x), Math.abs(geometry.from.y), Math.abs(geometry.to.y)) + lateralBound <= 1_000_000
    && Math.max(geometry.startHeightYards, geometry.endHeightYards) + geometry.apexHeightYards <= 1_000_000;
}

export function createAuthoritativeFlightGeometry(args: ObstacleCollisionInput): AuthoritativeFlightGeometryV1 {
  if (args.flight.apexFraction !== undefined && !boundedNumber(args.flight.apexFraction, .5, MAX_APEX_FRACTION)) {
    throw new RangeError("Invalid authoritative flight apex fraction");
  }
  if (args.flight.curve !== undefined && !isValidFlightCurveV1(args.flight.curve)) {
    throw new RangeError("Invalid authoritative flight curve");
  }
  if (args.endpointHeightsYards !== undefined
    && (!geometryRecord(args.endpointHeightsYards)
      || !boundedNumber(args.endpointHeightsYards.from, -1_000_000, 1_000_000)
      || !boundedNumber(args.endpointHeightsYards.to, -1_000_000, 1_000_000))) {
    throw new RangeError("Invalid authoritative flight endpoint heights");
  }
  return {
    version: 1,
    from: { ...args.from },
    to: { ...args.to },
    startHeightYards: args.endpointHeightsYards?.from ?? terrainAt(args, args.from).elevationYards,
    endHeightYards: args.endpointHeightsYards?.to ?? terrainAt(args, args.to).elevationYards,
    apexHeightYards: Math.max(0, args.flight.apexHeightYards),
    ...(args.flight.apexFraction !== undefined ? { apexFraction: args.flight.apexFraction } : {}),
    ...(args.flight.curve ? { curve: { ...args.flight.curve } } : {}),
  };
}

// Preserve the calibrated launch and touchdown portions. Stretch the
// middle half of the carry toward the summit and shorten its descent.
const LIFT_START = .25;
const LIFT_WIDTH = 1 - 2 * LIFT_START;

/** The endpoint grade tilts both halves of the arc. Solve for zero slope
 * on the rising half for downhill shots and the falling half for uphill shots. */
export function flightPeakProgress(geometry: AuthoritativeFlightGeometryV1): number {
  const peak = geometry.apexFraction ?? .5;
  const rise = geometry.endHeightYards - geometry.startHeightYards;
  if (!geometry.apexHeightYards) return rise > 0 ? 1 : 0;
  if (!rise) return peak;
  const ordinary = .5 + rise / (8 * geometry.apexHeightYards);
  if (peak === .5 || ordinary <= LIFT_START || ordinary >= 1 - LIFT_START) {
    return Math.max(0, Math.min(1, ordinary));
  }
  const span = ((rise > 0 ? 1 - peak : peak) - LIFT_START) / LIFT_WIDTH;
  const slope = Math.abs(rise) * span / (geometry.apexHeightYards * LIFT_WIDTH);
  // For v = distance from the peak / span, the local slope is
  // v * (2 - 2k + 3kv). Use the root that is stable near level ground.
  const k = 4 * span - 2;
  const b = 2 - 2 * k;
  const v = 2 * slope / (b + Math.sqrt(b * b + 12 * k * slope));
  return peak + Math.sign(rise) * LIFT_WIDTH * span * v;
}

/** The sole airborne geometry function, shared by collision and retained playback. */
export function sampleAuthoritativeFlightGeometry(geometry: AuthoritativeFlightGeometryV1, progress: number): Omit<FlightPathSample, "terrainHeightYards"> {
  const t = Math.max(0, Math.min(1, typeof progress !== "number" || Number.isNaN(progress) ? 0 : progress));
  const chord = prepareFlightChord(geometry.from, geometry.to);
  return { point: flightPoint(geometry, chord, t), t: rounded(t), pathHeightYards: flightHeight(geometry, t) };
}

function prepareFlightChord(from: Point, to: Point) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  return { dx, dy, distance, normalX: distance > 0 ? -dy / distance : 0, normalY: distance > 0 ? dx / distance : 0 };
}

function flightPoint(geometry: AuthoritativeFlightGeometryV1, chord: ReturnType<typeof prepareFlightChord>, t: number): Point {
  const offset = (geometry.curve?.lateralOffsetTiles ?? 0) * 4 * t * (1 - t);
  return {
    x: rounded(geometry.from.x + chord.dx * t + (chord.distance > 0 ? chord.normalX * offset : 0)),
    y: rounded(geometry.from.y + chord.dy * t + (chord.distance > 0 ? chord.normalY * offset : 0)),
  };
}

function flightHeight(geometry: AuthoritativeFlightGeometryV1, t: number): number {
  // Hermite segments meet at a level summit. Keeping both endpoint
  // tangents preserves initial clearance and the calibrated rebound speed.
  const peak = geometry.apexFraction;
  let lift = geometry.apexHeightYards * 4 * t * (1 - t);
  if (peak !== undefined && t > LIFT_START && t < 1 - LIFT_START) {
    const span = ((t <= peak ? peak : 1 - peak) - LIFT_START) / LIFT_WIDTH;
    const u = ((t <= peak ? t : 1 - t) - LIFT_START) / (span * LIFT_WIDTH);
    const arc = u * (2 - u + (4 * span - 2) * (1 - u) ** 2);
    lift = geometry.apexHeightYards * (1 - LIFT_WIDTH ** 2 * (1 - arc));
  }
  return rounded(geometry.startHeightYards + (geometry.endHeightYards - geometry.startHeightYards) * t + lift);
}

function terrainAt(args: ObstacleCollisionInput, point: Point): { elevationYards: number; terrain: Terrain } {
  const x = Math.max(0, Math.min(args.width - 1, Math.round(point.x)));
  const y = Math.max(0, Math.min(args.height - 1, Math.round(point.y)));
  const index = y * args.width + x;
  const elevation = args.elevations?.[index] ?? 0;
  return {
    elevationYards: Number.isFinite(elevation) ? elevation * ELEVATION_STEP_YARDS : 0,
    terrain: args.tiles?.[index] ?? "rough",
  };
}

/**
 * Samples the same flight used by the shared outcome. Lift follows the
 * frozen apex above the line connecting the start and landing heights.
 */
export function sampleAuthoritativeFlightPath(args: ObstacleCollisionInput): readonly FlightPathSample[] {
  const geometry = createAuthoritativeFlightGeometry(args);
  return sampleFlightPath(args, geometry, prepareFlightChord(geometry.from, geometry.to));
}

function sampleFlightPath(args: ObstacleCollisionInput, geometry: AuthoritativeFlightGeometryV1, chord: ReturnType<typeof prepareFlightChord>): FlightPathSample[] {
  if ((args.flight.curve || args.retainGeometry) && !isValidAuthoritativeFlightGeometryV1(geometry)) {
    throw new RangeError("Authoritative flight exceeds retained geometry bounds");
  }
  // Integral of speed is at most chord length + integral of |offset'|;
  // this conservative bound preserves the existing maximum sample spacing.
  const travelBound = chord.distance + 4 * Math.abs(args.flight.curve?.lateralOffsetTiles ?? 0);
  const count = Math.max(1, Math.ceil(travelBound / FLIGHT_SAMPLE_STEP_TILES));
  const samples: FlightPathSample[] = [];
  for (let index = 0; index <= count; index += 1) {
    const progress = index / count;
    const point = flightPoint(geometry, chord, progress);
    const t = rounded(progress);
    const pathHeightYards = flightHeight(geometry, progress);
    const terrain = args.terrainHeightAtYards?.(point) ?? terrainAt(args, point).elevationYards;
    samples.push({
      point,
      t,
      pathHeightYards,
      terrainHeightYards: rounded(terrain),
    });
  }
  return samples;
}

interface CandidateCollision {
  t: number;
  sampleIndex: number;
  priority: number;
  collision: ShotCollision;
  obstacle?: FlightObstacle;
}

function obstacleEvidence(args: {
  obstacle: FlightObstacle;
  samples: readonly FlightPathSample[];
  input: ObstacleCollisionInput;
  distanceAt?: (index: number) => number;
  bounds?: FlightBounds;
  chordDistance?: number;
}): { evidence: ShotClearanceEvidence; collision: CandidateCollision | null } {
  const volumes = VOLUMES[args.obstacle.type];
  const baseHeight = args.input.terrainHeightAtYards?.(args.obstacle) ?? terrainAt(args.input, args.obstacle).elevationYards;
  const nearest = nearestSample(args.samples, args.obstacle, !!args.input.flight.curve, args.bounds);
  const closest = nearest.sample;
  const closestDistance = nearest.distance;
  let hit: { sample: FlightPathSample; volume: ObstacleVolume; index: number } | null = null;
  // A prior contact can leave the ball one sampling step inside a volume.
  // Permit an outward departure from that overlap, but never an inward shot
  // through the trunk. Re-entry later in the same curved flight still collides.
  const departing = new Set<ObstacleVolume>();
  if (args.input.retainGeometry && args.samples.length > 1) {
    const first = args.samples[0]!;
    const second = args.samples[1]!;
    const radial = { x: first.point.x - args.obstacle.x, y: first.point.y - args.obstacle.y };
    // A step that crosses the center is inward, even if it ends farther away.
    const outward = radial.x * (second.point.x - args.obstacle.x) + radial.y * (second.point.y - args.obstacle.y) >= 0
      && Math.hypot(second.point.x - args.obstacle.x, second.point.y - args.obstacle.y)
        > Math.hypot(radial.x, radial.y) + 1e-9;
    // On a slope the ball can be on the fine surface just below the
    // obstacle's center elevation. It still touches the same footprint.
    if (outward) for (const volume of volumes) {
      if (Math.hypot(radial.x, radial.y) <= volume.radiusTiles
        && (first.pathHeightYards >= baseHeight + volume.minHeightYards
          || volume.minHeightYards === 0 && first.pathHeightYards >= first.terrainHeightYards - 1e-6)
        && first.pathHeightYards <= baseHeight + volume.maxHeightYards) departing.add(volume);
    }
  }
  const maxRadius = OUTER_RADII[args.obstacle.type];
  const curveBound = Math.abs(args.input.flight.curve?.lateralOffsetTiles ?? 0);
  if ((!args.input.flight.curve || closestDistance <= maxRadius)
    && (args.chordDistance ?? segmentDistance(args.obstacle, args.input.from, args.input.to)) <= maxRadius + curveBound) {
    scan: for (let index = 0; index < args.samples.length; index++) {
      if (args.bounds && index % FLIGHT_BLOCK === 0) {
        // Every point in this block is outside all volumes when its box is.
        const box = args.bounds.blocks[index / FLIGHT_BLOCK]!;
        if (box[0]! - args.obstacle.x > maxRadius || args.obstacle.x - box[2]! > maxRadius
          || box[1]! - args.obstacle.y > maxRadius || args.obstacle.y - box[3]! > maxRadius) {
          if (departing.size) departing.clear();
          index += FLIGHT_BLOCK - 1;
          continue;
        }
      }
      const sample = args.samples[index]!;
      const dx = sample.point.x - args.obstacle.x;
      const dy = sample.point.y - args.obstacle.y;
      // Outside the enclosing square no volume can contain this sample.
      // Clear departure state exactly as visiting the outside sample would.
      if (Math.abs(dx) > maxRadius || Math.abs(dy) > maxRadius) {
        if (departing.size) departing.clear();
        continue;
      }
      const distance = Math.hypot(dx, dy);
      for (const volume of volumes) {
        const lower = baseHeight + volume.minHeightYards;
        const upper = baseHeight + volume.maxHeightYards;
        const inside = distance <= volume.radiusTiles && sample.pathHeightYards >= lower && sample.pathHeightYards <= upper;
        if (departing.has(volume)) {
          // Stay in departure mode below the root until we actually leave
          // the footprint. A separate canopy or a later re-entry still hits.
          if (volume.minHeightYards === 0 ? distance > volume.radiusTiles || sample.pathHeightYards > upper : !inside) {
            departing.delete(volume);
          }
          continue;
        }
        if (inside) {
          hit = { sample, volume, index };
          break scan;
        }
      }
    }
  }

  const nearby = volumes.filter((volume) => closestDistance <= volume.radiusTiles);
  const selected = hit?.volume ?? nearby[nearby.length - 1] ?? volumes[volumes.length - 1]!;
  const sample = hit?.sample ?? closest;
  const requiredHeightYards = baseHeight + selected.maxHeightYards;
  const horizontalClearanceYards = Math.max(0, closestDistance - selected.radiusTiles) * args.input.yardsPerTile;
  const relationship = hit
    ? "through"
    : nearby.length === 0
      ? "around"
      : sample.pathHeightYards < baseHeight + selected.minHeightYards
        ? "under"
        : "over";
  const clearanceYards = relationship === "around"
    ? horizontalClearanceYards
    : sample.pathHeightYards - requiredHeightYards;
  const evidence: ShotClearanceEvidence = {
    point: { ...sample.point },
    pathHeightYards: sample.pathHeightYards + 0,
    requiredHeightYards: rounded(requiredHeightYards),
    clearanceYards: rounded(clearanceYards),
    obstacleType: args.obstacle.type,
    relationship,
    ...(relationship === "around" ? { horizontalClearanceYards: rounded(horizontalClearanceYards) } : {}),
  };
  return {
    evidence,
    collision: hit ? {
      t: hit.sample.t,
      sampleIndex: hit.index,
      priority: 0,
      obstacle: { ...args.obstacle },
      collision: {
        kind: "obstacle",
        point: { ...hit.sample.point },
        obstacleType: args.obstacle.type,
        distanceFromStartYards: args.distanceAt?.(hit.index)
          ?? rounded(hit.sample.t * Math.hypot(args.input.to.x - args.input.from.x, args.input.to.y - args.input.from.y) * args.input.yardsPerTile),
        clearance: evidence,
      },
    } : null,
  };
}

/**
 * Resolve the first physical interruption of a deterministic flight. Terrain
 * is considered first at equal sample distance, then obstacles are ordered by
 * x/y/type so caller array order cannot affect the outcome.
 */
export function resolveObstacleCollision(args: ObstacleCollisionInput): ObstacleCollisionResolution {
  const geometry = createAuthoritativeFlightGeometry(args);
  const samples = sampleFlightPath(args, geometry, prepareFlightChord(geometry.from, geometry.to));
  const bounds = args.flight.curve && args.obstacles.length ? flightSampleBounds(samples) : undefined;
  let distanceAt: ((index: number) => number) | undefined;
  if (args.flight.curve) {
    const distances = [0];
    distanceAt = (index) => {
      for (let next = distances.length; next <= index; next++) distances.push(distances[next - 1]!
        + Math.hypot(samples[next]!.point.x - samples[next - 1]!.point.x,
          samples[next]!.point.y - samples[next - 1]!.point.y) * args.yardsPerTile);
      return rounded(distances[index]!);
    };
  }
  const candidates: CandidateCollision[] = [];
  for (let sampleIndex = 1; sampleIndex < samples.length - 1; sampleIndex += 1) {
    const sample = samples[sampleIndex]!;
    if (sample.pathHeightYards < sample.terrainHeightYards) {
      const nearest = terrainAt(args, sample.point).terrain;
      const course = args.tiles && { width: args.width, height: args.height, tiles: args.tiles, obstacles: args.obstacles };
      const contact = course ? ballTerrainAt(course, sample.point) as Terrain : nearest;
      const useContactTerrain = nearest === "sand" || contact === "sand"
        || (contact === "rough" && nearest === "fairway" && course && onTreeRough(course, sample.point));
      const terrain = useContactTerrain ? contact : nearest;
      candidates.push({
        t: sample.t,
        sampleIndex,
        priority: 0,
        collision: {
          kind: "terrain",
          point: { ...sample.point },
          terrain,
          distanceFromStartYards: distanceAt?.(sampleIndex)
            ?? rounded(sample.t * Math.hypot(args.to.x - args.from.x, args.to.y - args.from.y) * args.yardsPerTile),
        },
      });
      break;
    }
  }
  const evidence: ShotClearanceEvidence[] = [];
  const orderedObstacles = args.obstaclesAreStable ? args.obstacles : prepareObstacleInput(args.obstacles);
  const curveBound = Math.abs(args.flight.curve?.lateralOffsetTiles ?? 0);
  const clearanceMargin = args.clearanceMarginTiles === undefined ? undefined : Math.max(0, args.clearanceMarginTiles);
  // Widen the chord box to cover the rounding error in the projection used
  // by segmentDistance. The exact distance check still decides near misses.
  const slack = Number.EPSILON * 16 * Math.max(1, Math.abs(geometry.from.x), Math.abs(geometry.from.y),
    Math.abs(geometry.to.x), Math.abs(geometry.to.y));
  const left = Math.min(geometry.from.x, geometry.to.x) - slack;
  const right = Math.max(geometry.from.x, geometry.to.x) + slack;
  const top = Math.min(geometry.from.y, geometry.to.y) - slack;
  const bottom = Math.max(geometry.from.y, geometry.to.y) + slack;
  for (const [index, obstacle] of orderedObstacles.entries()) {
    // The same chord bound gates collision in obstacleEvidence. Planning may
    // omit clearance beyond that bound without removing any possible contact.
    let chordDistance: number | undefined;
    if (clearanceMargin !== undefined) {
      const range = OUTER_RADII[obstacle.type] + curveBound + clearanceMargin;
      if (Number.isFinite(obstacle.x) && Number.isFinite(obstacle.y)
        && (obstacle.x < left - range || obstacle.x > right + range
          || obstacle.y < top - range || obstacle.y > bottom + range)) continue;
      chordDistance = segmentDistance(obstacle, args.from, args.to);
      if (chordDistance > range) continue;
    }
    const resolved = obstacleEvidence({ obstacle, samples, input: args, distanceAt, bounds, chordDistance });
    evidence.push(resolved.evidence);
    if (resolved.collision) candidates.push({ ...resolved.collision, priority: index + 1 });
  }
  candidates.sort((a, b) => a.t - b.t || a.priority - b.priority);
  const first = candidates[0];
  return {
    samples,
    collision: first?.collision ?? { kind: "none" },
    clearance: evidence,
    ...(args.retainGeometry ? {
      retained: {
        geometry,
        sampleDivisions: samples.length - 1,
        endSampleIndex: first?.sampleIndex ?? samples.length - 1,
        collision: first?.collision ?? { kind: "none" },
        ...(first?.obstacle ? { obstacle: { ...first.obstacle } } : {}),
      },
    } : {}),
  };
}
