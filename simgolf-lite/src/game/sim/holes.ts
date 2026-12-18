import { isOwnedTile } from "../estate/estate";
import type { Course, Hole, Obstacle, Point, Terrain } from "../models/types";
import { COURSE_HEIGHT, COURSE_WIDTH } from "../models/constants";
import { computeHoleDistanceTiles, computePathDistanceTiles } from "./holeMetrics";
import { BALANCE } from "../balance/balanceConfig";
import { getGolferProfile } from "./golferProfiles";
import type { ShotPlanStep } from "./shots/solveShotsToGreen";
import { solveShotsToGreen } from "./shots/solveShotsToGreen";
import { courseWithEffectiveSurfaces } from "../conditions/surfaceCare";
import { treeCareTiles } from "../geometry/treeFootprint";
import { prepareShotSearchDomain, sameShotSearchDomain, shotSearchConfigUnchanged, withShotSearchDomain, type ShotSearchDomain } from "./shots/shotSearchDomain";

export const ORDINARY_ROUGH_ADVICE = "Mostly rough on main line";

export interface HoleScore {
  holeIndex: number;
  isComplete: boolean;
  isValid: boolean;
  par: number;
  autoPar: number;
  scratchShotsToGreen: number; // expected strokes to reach green (ex-putting)
  bogeyShotsToGreen: number;
  reachableInTwo: boolean;
  straightDistance: number; // tiles (euclidean)
  effectiveDistance: number; // tiles (path length)
  path: Point[]; // visualization polyline (shot plan sampled points)
  shotPlan: ShotPlanStep[];
  playabilityScore: number; // 0..100
  difficultyScore: number; // 0..100
  aestheticsScore: number; // 0..100
  overallHoleScore: number; // 0..100
  corridor: {
    samples: number;
    fairway: number;
    rough: number;
    deep_rough: number;
    sand: number;
    waste_area: number;
    water: number;
    wetland: number;
    green: number;
    tee: number;
    path: number;
  };
  score: number; // alias for overallHoleScore (0..100)
  layoutIssues: string[];
  issues: string[]; // includes layout + quality warnings
}

export interface CourseHoleSummary {
  holes: HoleScore[];
  holeQualityAvg: number; // 0..100
  variety: number; // 0..100
  globalBonus: number; // -10..+10-ish
  courseQuality: number; // 0..100
}

type OverviewHoleScore = Omit<HoleScore, "bogeyShotsToGreen">;
type CourseHoleOverview = Omit<CourseHoleSummary, "holes"> & { holes: OverviewHoleScore[] };
type ScoreProjection = "rating" | "overview";
type RatingProjectionOptions = { holeLimit?: number; matchingSourceHoles?: readonly (Hole | undefined)[] };

export type RatingHoleScore = Pick<HoleScore, "isComplete" | "isValid" | "effectiveDistance" | "corridor" | "difficultyScore">;
export interface RatingHoleSummary {
  holes: RatingHoleScore[];
}

function clamp(x: number, a: number, b: number) {
  return Math.max(a, Math.min(b, x));
}

function dist(a: Point, b: Point) {
  return computeHoleDistanceTiles(a, b);
}

function deriveAutoParFromShots(shotsToGreen: number): 3 | 4 | 5 {
  const p = Math.round(shotsToGreen + 2);
  return clamp(p, 3, 5) as 3 | 4 | 5;
}

function inBounds(course: Course, p: Point) {
  return p.x >= 0 && p.y >= 0 && p.x < course.width && p.y < course.height;
}

export function tileAt(course: Course, p: Point): Terrain {
  // Scoring enters through scoreHole(), which freezes the effective terrain
  // view before dependency tracking. Reading that view directly preserves the
  // exact per-hole cache footprint used by immutable paint updates.
  return course.tiles[p.y * course.width + p.x];
}

export function sampleLine(a: Point, b: Point, samples = 13): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i < samples; i++) {
    const t = samples === 1 ? 0 : i / (samples - 1);
    pts.push({
      x: Math.round(a.x + (b.x - a.x) * t),
      y: Math.round(a.y + (b.y - a.y) * t),
    });
  }
  // Deduplicate
  const seen = new Set<string>();
  return pts.filter((p) => {
    const k = `${p.x},${p.y}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function scoreHoleUncached(course: Course, hole: Hole, holeIndex: number, mode: "rating"): RatingHoleScore;
function scoreHoleUncached(course: Course, hole: Hole, holeIndex: number, mode: "overview"): OverviewHoleScore;
function scoreHoleUncached(course: Course, hole: Hole, holeIndex: number): HoleScore;
function scoreHoleUncached(course: Course, hole: Hole, holeIndex: number, mode?: ScoreProjection): OverviewHoleScore | RatingHoleScore {
  const issues: string[] = [];
  if (!hole.tee || !hole.green) {
    const par = hole.parMode === "MANUAL" ? (hole.parManual ?? 4) : 4;
    const missing = {
      holeIndex,
      isComplete: false,
      isValid: false,
      par,
      autoPar: 4,
      scratchShotsToGreen: Infinity,
      ...(mode === "overview" ? {} : { bogeyShotsToGreen: Infinity }),
      reachableInTwo: false,
      straightDistance: 0,
      effectiveDistance: 0,
      path: [],
      shotPlan: [],
      playabilityScore: 0,
      difficultyScore: 0,
      aestheticsScore: 0,
      overallHoleScore: 0,
      corridor: {
        samples: 0,
        fairway: 0,
        rough: 0,
        deep_rough: 0,
        sand: 0,
        waste_area: 0,
        water: 0,
        wetland: 0,
        green: 0,
        tee: 0,
        path: 0,
      },
      score: 0,
      layoutIssues: ["Missing tee/green placement"],
      issues: ["Missing tee/green placement"],
    };
    if (mode === "rating") {
      const { isComplete, isValid, effectiveDistance, corridor, difficultyScore } = missing;
      return { isComplete, isValid, effectiveDistance, corridor, difficultyScore };
    }
    return missing;
  }

  const tee = hole.tee;
  const green = hole.green;

  const layoutIssues: string[] = [];
  if (!inBounds(course, tee)) issues.push("Tee is out of bounds");
  else if (!isOwnedTile(course, tee.x, tee.y)) issues.push("Tee outside playable property. Move the tee onto available land.");
  if (!inBounds(course, green)) issues.push("Green is out of bounds");
  else if (!isOwnedTile(course, green.x, green.y)) issues.push("Flag outside playable property. Move the flag onto available land.");
  if (tee.x === green.x && tee.y === green.y) issues.push("Tee and green overlap");
  for (const msg of issues) layoutIssues.push(msg);

  const straightDistance = dist(tee, green);
  const scratch = getGolferProfile("SCRATCH", course);
  const bogey = mode ? null : getGolferProfile("BOGEY", course);
  const scratchSolve = solveShotsToGreen({ course, tee, green, golfer: scratch });
  const bogeySolve = bogey ? solveShotsToGreen({ course, tee, green, golfer: bogey }) : null;

  const scratchShotsToGreen = scratchSolve.expectedShotsToGreen;
  const reachable = scratchSolve.reachable;

  const minDistOk = straightDistance * scratch.yardsPerTile >= BALANCE.shots.hole.minHoleDistanceYards;
  const maxOk = reachable && scratchShotsToGreen <= BALANCE.shots.water.maxExpectedShotsToGreen;

  const autoPar = reachable ? deriveAutoParFromShots(scratchShotsToGreen) : 4;
  const par = hole.parMode === "MANUAL" ? (hole.parManual ?? autoPar) : autoPar;
  const reachableInTwo =
    reachable && scratchShotsToGreen <= BALANCE.shots.hole.reachableInTwoThreshold;

  if (!minDistOk) issues.push("Hole too short (tee too close to green)");
  if (!reachable && !layoutIssues.length) issues.push("Green unreachable with club-based shot planning");
  if (reachable && !maxOk) issues.push("Routing is too costly (forced penalties / no safe layup)");

  const shotPlan = scratchSolve.plan;
  const poly: Point[] = [];
  for (const s of shotPlan) {
    const pts = sampleLine(s.from, s.to, 9);
    for (const p of pts) {
      if (poly.length === 0) poly.push(p);
      else {
        const last = poly[poly.length - 1];
        if (last.x !== p.x || last.y !== p.y) poly.push(p);
      }
    }
  }
  if (poly.length === 0) poly.push(tee, green);
  const effectiveDistance = computePathDistanceTiles(poly);

  const teeTile = inBounds(course, tee) ? tileAt(course, tee) : "rough";
  const greenTile = inBounds(course, green) ? tileAt(course, green) : "rough";
  if (teeTile === "water" || teeTile === "wetland" || teeTile === "sand") issues.push("Tee on hazard");
  if (greenTile === "water" || greenTile === "wetland" || greenTile === "sand") issues.push("Green on hazard");

  // Evaluate "corridor" along the chosen shot plan polyline.
  const pts = poly;
  const corridorCounts = pts.reduce(
    (acc, p) => {
      const t = tileAt(course, p);
      acc[t] += 1;
      acc.samples += 1;
      return acc;
    },
    {
      samples: 0,
      fairway: 0,
      rough: 0,
      deep_rough: 0,
      sand: 0,
      waste_area: 0,
      water: 0,
      wetland: 0,
      green: 0,
      tee: 0,
      path: 0,
    }
  );

  const s = corridorCounts.samples || 1;
  const waterFrac = (corridorCounts.water + corridorCounts.wetland) / s;
  const sandFrac = corridorCounts.sand / s;
  const wasteFrac = corridorCounts.waste_area / s;
  const fairwayFrac = corridorCounts.fairway / s;
  const roughFrac = corridorCounts.rough / s;
  const deepRoughFrac = corridorCounts.deep_rough / s;
  const pathFrac = corridorCounts.path / s;
  const onHazardFrac = waterFrac + sandFrac;
  const onBadLieFrac = roughFrac + deepRoughFrac + wasteFrac + onHazardFrac;

  if (waterFrac > 0.25) issues.push("Lots of water on main line");
  if (roughFrac > 0.7) issues.push(ORDINARY_ROUGH_ADVICE);
  if (deepRoughFrac > 0.25) issues.push("Deep rough dominates the main line");

  // "Near corridor" sampling (3x3 around each on-line point) for aesthetics.
  const nearCounts = pts.reduce(
    (acc, p) => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const q = { x: p.x + dx, y: p.y + dy };
          if (!inBounds(course, q)) continue;
          // exclude on-line points; we already track hazards directly on the line separately
          if (dx === 0 && dy === 0) continue;
          const t = tileAt(course, q);
          acc[t] += 1;
          acc.samples += 1;
        }
      }
      return acc;
    },
    {
      samples: 0,
      fairway: 0,
      rough: 0,
      deep_rough: 0,
      sand: 0,
      waste_area: 0,
      water: 0,
      wetland: 0,
      green: 0,
      tee: 0,
      path: 0,
    }
  );
  const ns = nearCounts.samples || 1;
  const nearWaterFrac = (nearCounts.water + nearCounts.wetland) / ns;
  const nearSandFrac = nearCounts.sand / ns;
  const nearWasteFrac = nearCounts.waste_area / ns;
  const nearDeepRoughFrac = nearCounts.deep_rough / ns;

  // Obstacle influence relative to corridor points
  const obstacleStats = scoreObstaclesAgainstCorridor(course.obstacles ?? [], pts);

  // Per-hole ratings (0..100)
  // Playability: reward fairway/path; penalize rough/hazards on the main line; harsh penalties for hazards at endpoints.
  let playabilityScore =
    90 +
    35 * fairwayFrac +
    10 * pathFrac -
    70 * roughFrac -
    120 * deepRoughFrac -
    130 * waterFrac -
    55 * sandFrac -
    42 * wasteFrac;
  if (teeTile === "water" || teeTile === "wetland" || teeTile === "sand") playabilityScore -= 25;
  if (greenTile === "water" || greenTile === "wetland" || greenTile === "sand") playabilityScore -= 25;
  // Obstacles on/near the line reduce playability (trees more than bushes)
  playabilityScore -= 20 * obstacleStats.treeOnLine;
  playabilityScore -= 10 * obstacleStats.bushOnLine;
  playabilityScore -= 10 * obstacleStats.treeNear;
  playabilityScore -= 5 * obstacleStats.bushNear;
  playabilityScore = clamp(playabilityScore, 0, 100);

  // Difficulty: hazards, distance, and expected shots increase it (higher = harder).
  const distNorm = clamp(effectiveDistance / 40, 0, 1); // 40 tiles ~= "long"
  const shotsNorm = reachable ? clamp((scratchShotsToGreen - 2) / 3, 0, 1) : 1;
  let difficultyScore =
    20 +
    65 * (0.85 * waterFrac + 0.55 * sandFrac + 0.38 * wasteFrac + 0.25 * roughFrac + 0.45 * deepRoughFrac) +
    28 * distNorm +
    38 * shotsNorm;
  if (teeTile === "water" || teeTile === "wetland" || teeTile === "sand") difficultyScore += 10;
  if (greenTile === "water" || greenTile === "wetland" || greenTile === "sand") difficultyScore += 10;
  // Obstacles near/on the corridor raise difficulty (trees more than bushes)
  difficultyScore += 12 * obstacleStats.treeOnLine;
  difficultyScore += 6 * obstacleStats.bushOnLine;
  difficultyScore += 6 * obstacleStats.treeNear;
  difficultyScore += 3 * obstacleStats.bushNear;
  difficultyScore = clamp(difficultyScore, 0, 100);

  // Aesthetics: reward "scenic" hazards near the corridor, but penalize hazards directly on it.
  let aestheticsScore =
    55 +
    75 * (nearWaterFrac + 0.6 * nearSandFrac + 0.35 * nearWasteFrac) -
    120 * (waterFrac + 0.6 * sandFrac + 0.25 * wasteFrac);
  // A small bonus for some contrast, but don't reward excessive hazards.
  aestheticsScore += 10 * clamp(nearWaterFrac, 0, 0.12) / 0.12;
  // Deep rough is visually noisy if overused; allow small amounts without penalty.
  aestheticsScore -= 35 * clamp(nearDeepRoughFrac - 0.12, 0, 1);
  // Obstacles: off/near corridor can look nice, but too many becomes clutter.
  aestheticsScore += 4 * obstacleStats.treeScenic + 3 * obstacleStats.bushScenic;
  aestheticsScore += 1 * obstacleStats.treeOff + 0.5 * obstacleStats.bushOff;
  aestheticsScore -= 12 * obstacleStats.treeOnLine + 6 * obstacleStats.bushOnLine;
  const obstacleTotal = obstacleStats.total;
  if (obstacleTotal > 22) aestheticsScore -= 2 * (obstacleTotal - 22);
  aestheticsScore = clamp(aestheticsScore, 0, 100);

  // Overall: weighted towards playability, then aesthetics, and lightly penalize excessive difficulty.
  let overallHoleScore = 0.6 * playabilityScore + 0.25 * aestheticsScore + 0.15 * (100 - difficultyScore);
  // Extra penalty if corridor is mostly hazards.
  overallHoleScore -= 30 * clamp(onHazardFrac - 0.25, 0, 1);
  // Extra penalty if corridor is mostly "bad lies" (rough/deep rough/hazards).
  overallHoleScore -= 18 * clamp(onBadLieFrac - 0.55, 0, 1);
  overallHoleScore = clamp(overallHoleScore, 0, 100);
  const score = overallHoleScore; // legacy alias used by existing aggregation

  const isValid = issues.length === 0 && maxOk && minDistOk;

  if (mode === "rating") {
    return { isComplete: true, isValid, effectiveDistance, corridor: corridorCounts, difficultyScore };
  }

  return {
    holeIndex,
    isComplete: true,
    isValid,
    par,
    autoPar,
    scratchShotsToGreen,
    ...(mode === "overview" ? {} : { bogeyShotsToGreen: bogeySolve!.expectedShotsToGreen }),
    reachableInTwo,
    straightDistance,
    effectiveDistance,
    path: poly,
    shotPlan,
    playabilityScore,
    difficultyScore,
    aestheticsScore,
    overallHoleScore,
    corridor: corridorCounts,
    score,
    layoutIssues,
    issues,
  };
}

type ScoredHole = { kind: "full"; result: HoleScore }
  | { kind: "overview"; result: OverviewHoleScore }
  | { kind: "rating"; result: RatingHoleScore };

type HoleScoreCacheEntry = ScoredHole & {
  searchDomain: ShotSearchDomain;
  width: number;
  height: number;
  yardsPerTile: number;
  holeIndex: number;
  holeGeometry: ReturnType<typeof holeScoringGeometry> | null;
  theme: Course["theme"];
  estate: Course["estate"];
  property: Course["property"];
  themeSensitive: boolean;
  obstacles: Course["obstacles"];
  tileDependencies: Map<number, Terrain>;
  elevationDependencies: Map<number, number>;
  elevationToken: object | null;
};

let holeScoreCache = new WeakMap<Hole, HoleScoreCacheEntry>();
let holeScoreCacheHits = 0;
let holeScoreCacheMisses = 0;
// An optimized search can omit old rejected-candidate elevation reads. Keep
// immutable elevation replacement conservative without retaining its array in
// each Hole entry: a retained empty token has no reference back to its key.
const elevationTokens = new WeakMap<number[], object>();
function elevationTokenFor(values: number[]): object {
  const cached = elevationTokens.get(values);
  if (cached) return cached;
  const token = {};
  elevationTokens.set(values, token);
  return token;
}

function numericIndex(property: string | symbol): number | null {
  if (typeof property !== "string" || property.length === 0) return null;
  // Short decimal indices are exact integers. Avoid regexp and Number work
  // on the hot array-read path; retain the original conversion for long keys.
  if (property.length <= 9) {
    let index = 0;
    for (let i = 0; i < property.length; i++) {
      const digit = property.charCodeAt(i) - 48;
      if (digit < 0 || digit > 9) return null;
      index = index * 10 + digit;
    }
    return index;
  }
  return /^\d+$/.test(property) ? Number(property) : null;
}

function trackArrayReads<T>(values: T[], dependencies: Map<number, T>): T[] {
  return new Proxy(values, {
    get(target, property, receiver) {
      const index = numericIndex(property);
      if (index !== null) dependencies.set(index, target[index]);
      return Reflect.get(target, property, receiver);
    },
  });
}

function dependenciesMatch<T>(dependencies: Map<number, T>, values: T[]): boolean {
  for (const [index, previous] of dependencies) {
    if (values[index] !== previous) return false;
  }
  return true;
}

function holeScoringGeometry(hole: Hole) {
  return [hole.tee?.x, hole.tee?.y, hole.green?.x, hole.green?.y, hole.parMode, hole.parManual];
}

/**
 * Memoize each hole by the exact terrain/elevation cells its previous solve
 * read. A paint stroke only invalidates a hole when it changes an input that
 * participated in that hole's Dijkstra search, while immutable marker and
 * obstacle identities invalidate naturally.
 */
export function scoreHole(course: Course, hole: Hole, holeIndex: number, preparedDomain: ShotSearchDomain, mode: "rating", matchingSourceHole?: Hole): RatingHoleScore;
export function scoreHole(course: Course, hole: Hole, holeIndex: number, preparedDomain: ShotSearchDomain, mode: "overview"): OverviewHoleScore;
export function scoreHole(course: Course, hole: Hole, holeIndex: number, preparedDomain?: ShotSearchDomain): HoleScore;
export function scoreHole(
  course: Course, hole: Hole, holeIndex: number, preparedDomain?: ShotSearchDomain, mode?: ScoreProjection, matchingSourceHole?: Hole,
): OverviewHoleScore | RatingHoleScore {
  course = courseWithEffectiveSurfaces(course);
  // A draft has no shot search. The missing-marker result only reads par
  // and the marker pair, so avoid scanning both map arrays on every edit.
  if (!preparedDomain && (!hole.tee || !hole.green)) return scoreHoleUncached(course, hole, holeIndex);
  const careTiles = treeCareTiles(course);
  // Score the integer-cell planning grid before tracking the search's tile reads.
  if (careTiles !== course.tiles) course = { ...course, tiles: careTiles as Terrain[] };
  const searchDomain = preparedDomain ?? prepareShotSearchDomain(course, hole);
  const projection = searchDomain.eligible ? mode : undefined;
  const elevations = course.elevations ?? [];
  const elevationToken = searchDomain.config ? elevationTokenFor(elevations) : null;
  const holeGeometry = searchDomain.config ? holeScoringGeometry(hole) : null;
  const readCached = (key: Hole | undefined) => {
    const entry = key && holeScoreCache.get(key);
    if (entry
      && (entry.kind === "full" || entry.kind === projection || (projection === "rating" && entry.kind === "overview"))
      && sameShotSearchDomain(entry.searchDomain, searchDomain)
      && entry.elevationToken === elevationToken
      && entry.width === course.width
      && entry.height === course.height
      && entry.yardsPerTile === (course.yardsPerTile ?? 10)
      && entry.holeIndex === holeIndex
      && (!holeGeometry || holeGeometry.every((value, index) => Object.is(value, entry.holeGeometry?.[index])))
      && (!entry.themeSensitive || entry.theme === course.theme)
      && entry.estate === course.estate && entry.property === course.property
      && entry.obstacles === course.obstacles
      && dependenciesMatch(entry.tileDependencies, course.tiles)
      && dependenciesMatch(entry.elevationDependencies, elevations)) return entry;
  };
  const cached = readCached(hole) ?? readCached(matchingSourceHole);
  if (cached) {
    holeScoreCacheHits++;
    return cached.result;
  }

  holeScoreCacheMisses++;
  const tileDependencies = new Map<number, Terrain>();
  const elevationDependencies = new Map<number, number>();
  const trackedCourse: Course = {
    ...course,
    tiles: trackArrayReads(course.tiles, tileDependencies),
    ...(course.elevations
      ? { elevations: trackArrayReads(course.elevations, elevationDependencies) }
      : {}),
  };
  // Each normalized tile is stable for this synchronous score. Record its
  // first direct read once, keeping the ordered dependency map for cache checks.
  const recordedTerrain = searchDomain.config && course.tiles.length <= COURSE_WIDTH * COURSE_HEIGHT
    ? new Uint8Array(course.tiles.length)
    : null;
  const grid = searchDomain.config ? {
    terrain(index: number) {
      const terrain = course.tiles[index];
      if ((recordedTerrain === null || !recordedTerrain[index]) && Number.isInteger(index) && index >= 0) {
        if (recordedTerrain) recordedTerrain[index] = 1;
        tileDependencies.set(index, terrain);
      }
      return terrain;
    },
    slope: {
      elevation(index: number) {
        const elevation = elevations[index];
        elevationDependencies.set(index, elevation);
        return elevation;
      },
    },
  } : undefined;
  const scored = withShotSearchDomain(trackedCourse, searchDomain, (): ScoredHole => {
    if (projection === "rating") return { kind: projection, result: scoreHoleUncached(trackedCourse, hole, holeIndex, projection) };
    if (projection === "overview") return { kind: projection, result: scoreHoleUncached(trackedCourse, hole, holeIndex, projection) };
    return { kind: "full", result: scoreHoleUncached(trackedCourse, hole, holeIndex) };
  }, grid);
  holeScoreCache.set(hole, {
    searchDomain,
    width: course.width,
    height: course.height,
    yardsPerTile: course.yardsPerTile ?? 10,
    holeIndex,
    holeGeometry,
    theme: course.theme,
    // Theme-specific shot scoring currently applies only to deep rough. If
    // the exact tracked solve footprint never read deep rough, an otherwise
    // identical immutable geometry is safe to reuse across biome roots.
    estate: course.estate,
    property: course.property,
    themeSensitive: [...tileDependencies.values()].some((terrain) => terrain === "deep_rough"),
    obstacles: course.obstacles,
    tileDependencies,
    elevationDependencies,
    elevationToken,
    ...scored,
  });
  return scored.result;
}

export function __getHoleScoreCacheStatsForTests(): { hits: number; misses: number } {
  return { hits: holeScoreCacheHits, misses: holeScoreCacheMisses };
}

export function __getHoleScoreDependenciesForTests(hole: Hole): number[] {
  return [...(holeScoreCache.get(hole)?.tileDependencies.keys() ?? [])];
}

export function __resetHoleScoreCacheForTests(): void {
  holeScoreCache = new WeakMap<Hole, HoleScoreCacheEntry>();
  holeScoreCacheHits = 0;
  holeScoreCacheMisses = 0;
}

// Whole-summary identity caching handles repeated reads in one render. The
// per-hole dependency cache above carries expensive solves across immutable
// course objects produced by drag painting/sculpting.
type CachedCourseSummary = ({ kind: "full"; result: CourseHoleSummary } | { kind: "overview"; result: CourseHoleOverview })
  & { searchDomain: ShotSearchDomain; everOptimized: boolean };
const summaryCache = new WeakMap<Course, CachedCourseSummary>();

export function scoreSelectedCourseHole(course: Course, holeIndex: number): HoleScore | undefined {
  if (!Number.isInteger(holeIndex) || holeIndex < 0 || holeIndex >= course.holes.length) return;
  const effectiveCourse = courseWithEffectiveSurfaces(course);
  const hole = effectiveCourse.holes[holeIndex];
  if (!hole) return;
  if (!hole.tee || !hole.green) return scoreHoleUncached(effectiveCourse, hole, holeIndex);
  // Match the full summary's eligibility even when another hole affects it.
  return scoreHole(effectiveCourse, hole, holeIndex, prepareShotSearchDomain(effectiveCourse));
}

function ratingProjection(course: Course, domain: ShotSearchDomain, options?: RatingProjectionOptions): RatingHoleSummary {
  // Validate the complete course while scoring only the holes the rating uses.
  const holes = course.holes.slice(0, options?.holeLimit);
  return { holes: holes.map((hole, index) => (
    scoreHole(course, hole, index, domain, "rating", options?.matchingSourceHoles?.[index])
  )) };
}

export function scoreCourseHoles(course: Course, mode: "ordinary-rating", options: RatingProjectionOptions): RatingHoleSummary | undefined;
export function scoreCourseHoles(course: Course, mode: "rating", options?: RatingProjectionOptions): RatingHoleSummary;
export function scoreCourseHoles(course: Course, mode: "overview"): CourseHoleOverview;
export function scoreCourseHoles(course: Course): CourseHoleSummary;
export function scoreCourseHoles(course: Course, mode?: ScoreProjection | "ordinary-rating", options?: RatingProjectionOptions): RatingHoleSummary | CourseHoleOverview | undefined {
  // The private rating adapter needs a fresh proof of both owner and solver
  // eligibility. Decline transformed or nonstandard grids before reading a
  // cached result. No prepared domain escapes to a caller that could mutate it.
  if (mode === "ordinary-rating") {
    const domain = prepareShotSearchDomain(course, undefined, true);
    return domain.eligible ? ratingProjection(course, domain, options) : undefined;
  }
  const cached = summaryCache.get(course);
  if (cached && (cached.kind === "full" || mode) && shotSearchConfigUnchanged(cached.searchDomain, cached.everOptimized)) return cached.result;
  const effectiveCourse = courseWithEffectiveSurfaces(course);
  const searchDomain = prepareShotSearchDomain(effectiveCourse);
  if (mode === "rating" && searchDomain.eligible) {
    return ratingProjection(effectiveCourse, searchDomain, options);
  }
  const everOptimized = !!cached?.everOptimized || searchDomain.config !== null;
  if (mode === "overview" && searchDomain.eligible) {
    const holes = effectiveCourse.holes.map((hole, index) => scoreHole(effectiveCourse, hole, index, searchDomain, "overview"));
    const result = summarizeCourseHoles(effectiveCourse, holes);
    summaryCache.set(course, { kind: "overview", result, searchDomain, everOptimized });
    return result;
  }
  const holes = effectiveCourse.holes.map((hole, index) => scoreHole(effectiveCourse, hole, index, searchDomain));
  const result = summarizeCourseHoles(effectiveCourse, holes);
  summaryCache.set(course, { kind: "full", result, searchDomain, everOptimized });
  return result;
}

function summarizeCourseHoles<Score extends OverviewHoleScore>(course: Course, holes: Score[]) {
  const scored = holes.filter((h) => h.isComplete);
  const holeQualityAvg =
    scored.length === 0 ? 0 : scored.reduce((acc, h) => acc + h.overallHoleScore, 0) / scored.length;

  // Variety: reward mix of par 3/4/5 (or derived lengths if par missing)
  const parCounts = new Map<number, number>();
  for (const h of holes) parCounts.set(h.par, (parCounts.get(h.par) ?? 0) + 1);
  const distinctPars = parCounts.size; // 1..3 in MVP
  const variety = clamp(20 + 40 * distinctPars, 0, 100); // 60 for 1 par, 100 for 2+, simple MVP

  // Small global bonuses for some pathing + tasteful water usage
  const total = course.tiles.length || 1;
  const pathFrac = course.tiles.filter((t) => t === "path").length / total;
  const waterFrac = course.tiles.filter((t) => t === "water").length / total;
  const deepRoughFrac = course.tiles.filter((t) => t === "deep_rough").length / total;
  const obstacleFrac = (course.obstacles?.length ?? 0) / total;
  const deepRoughPenalty = 12 * clamp(deepRoughFrac - 0.28, 0, 1); // allow some; penalize heavy overuse
  const obstaclePenalty = 10 * clamp(obstacleFrac - 0.06, 0, 1); // clutter penalty
  const globalBonus = clamp(
    8 * pathFrac - 6 * Math.max(0, waterFrac - 0.08) - deepRoughPenalty - obstaclePenalty,
    -10,
    10
  );

  const courseQuality = clamp(holeQualityAvg + globalBonus + 0.15 * (variety - 70), 0, 100);

  return { holes, holeQualityAvg, variety, globalBonus, courseQuality };
}

function scoreObstaclesAgainstCorridor(obstacles: Obstacle[], corridorPts: Point[]) {
  if (corridorPts.length === 0 || obstacles.length === 0) {
    return {
      treeOnLine: 0,
      bushOnLine: 0,
      treeNear: 0,
      bushNear: 0,
      treeScenic: 0,
      bushScenic: 0,
      treeOff: 0,
      bushOff: 0,
      total: 0,
    };
  }

  function cheb(a: Point, b: Point) {
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  }

  let treeOnLine = 0;
  let bushOnLine = 0;
  let treeNear = 0;
  let bushNear = 0;
  let treeScenic = 0;
  let bushScenic = 0;
  let treeOff = 0;
  let bushOff = 0;

  for (const o of obstacles) {
    let d = Infinity;
    for (const p of corridorPts) d = Math.min(d, cheb(o, p));

    const isTree = o.type === "tree";
    if (d === 0) {
      if (isTree) treeOnLine++;
      else bushOnLine++;
    } else if (d === 1) {
      if (isTree) treeNear++;
      else bushNear++;
    } else if (d <= 3) {
      if (isTree) treeScenic++;
      else bushScenic++;
    } else {
      if (isTree) treeOff++;
      else bushOff++;
    }
  }

  const total = treeOnLine + bushOnLine + treeNear + bushNear + treeScenic + bushScenic + treeOff + bushOff;
  return { treeOnLine, bushOnLine, treeNear, bushNear, treeScenic, bushScenic, treeOff, bushOff, total };
}
