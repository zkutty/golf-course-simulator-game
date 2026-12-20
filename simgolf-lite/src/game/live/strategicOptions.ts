import { isOwnedTile } from "../estate/estate";
import { usesClubShotModel } from "../rules/shotModelSnapshot";
import { calculateShotStyleEffects, shotStyleForTechnique, type ShotStyleId } from "../rules/shotStyles";
import { createGreenRolloutContext } from "../greens/greenRollout";
import { isShortFringePutt } from "../greens/greenPutting";
import { plannerDistanceProfile, projectPlannerClubCarries } from "../rules/plannerClubProjection";
import type { Course, Hole, Point } from "../models/types";
import type { PlayerRoundCourseSnapshot } from "../models/playerProTypes";
import type { GolferProfile } from "../sim/golferProfiles";
import { evalShotExpectedCost } from "../sim/shots/evalShotExpectedCost";
import { getGolferProfile } from "../sim/golferProfiles";
import type { ShotFlightProfile, ShotLie } from "../rules/contracts";
import {
  availableShotClubs,
  calculateShotEffects,
  type CalculatedShotEffects,
  type ShotClubDefinition,
  type ShotTechnique,
} from "../rules/shotEffects";
import { DISPERSION_CLUBS } from "../rules/dispersionRegistry";
import { resolveBivariateDispersionRuntime } from "../rules/dispersionRuntime";
import { ELEVATION_STEP_YARDS, overlapsGroundObstacle, overlapsTreeTrunk, resolveObstacleCollision, type AuthoritativeFlightGeometryV1, type FlightObstacle } from "../rules/obstacleCollision";
import type { GolferCapabilities, LiveShotOutcome, RejectedAlternative, ShotIntent, StrategicHolePlan, StrategicIntentKind, StrategyFact } from "./m47Types";
import type { Personality } from "./personality";
import { liveCourseSnapshot, resolveLivePlanningShot, terrainAt } from "./livePhysics";
import { analyzeShotSlope, resolveShotCurve, type ShotCurveTechnique } from "../models/shotSlope";
import { planGreenLandingZones, type GreenLandingCandidate } from "./greenLandingStrategy";
import { capabilitiesToPlayerSkills, stableGolferHandedness } from "./capabilities";
import { shotSlopeEvidenceFacts } from "../models/shotSlopeEvidence";

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const playable = new Set(["tee", "fairway", "rough", "deep_rough", "green", "sand", "waste_area"]);
const recoveryLies = new Set(["rough", "deep_rough", "sand", "waste_area"]);
const SHORT_GAME_CUP_WINDOW_YARDS = 90;
const INTENTS: StrategicIntentKind[] = ["safe", "hero", "positional", "recovery", "approach"];
const CLUBS: Record<string, { carry: number; dispersion: number }> = Object.fromEntries(
  DISPERSION_CLUBS.map((club) => [club.label, { carry: club.carryYards, dispersion: club.dispersionTiles }]),
);

function distance(a: Point, b: Point): number { return Math.hypot(a.x - b.x, a.y - b.y); }
function unit(a: Point, b: Point): Point {
  const d = Math.max(.001, distance(a, b));
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
}
function pointAt(a: Point, b: Point, fraction: number, offset = 0): Point {
  const u = unit(a, b);
  return { x: a.x + (b.x - a.x) * fraction - u.y * offset, y: a.y + (b.y - a.y) * fraction + u.x * offset };
}
function inBounds(course: Course, point: Point): boolean {
  return isOwnedTile(course, Math.floor(point.x), Math.floor(point.y));
}

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function lieQuality(lie: string): number {
  if (lie === "cup") return 1;
  if (lie === "green") return .96;
  if (lie === "tee" || lie === "fairway") return .82;
  if (lie === "rough") return .58;
  if (lie === "waste_area") return .46;
  if (lie === "sand") return .42;
  if (lie === "deep_rough") return .34;
  return .08;
}

function segmentDistance(point: Point, from: Point, to: Point): { distance: number; progress: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= 1e-9) return { distance: distance(point, from), progress: 0 };
  const progress = clamp(((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared, 0, 1);
  return {
    distance: distance(point, { x: from.x + dx * progress, y: from.y + dy * progress }),
    progress,
  };
}

type RouteObstacle = {
  obstacle: Course["obstacles"][number];
  distance: number;
  progress: number;
};

function routeObstacle(course: Course, from: Point, to: Point): RouteObstacle | null {
  let best: RouteObstacle | null = null;
  for (const obstacle of course.obstacles) {
    const projection = segmentDistance(obstacle, from, to);
    if (projection.progress <= .015 || projection.progress >= .98 || projection.distance > 1.45) continue;
    const candidate: RouteObstacle = { obstacle, ...projection };
    if (!best
      || candidate.progress < best.progress
      || candidate.progress === best.progress && candidate.distance < best.distance
      || candidate.progress === best.progress && candidate.distance === best.distance && candidate.obstacle.x < best.obstacle.x
      || candidate.progress === best.progress && candidate.distance === best.distance && candidate.obstacle.x === best.obstacle.x && candidate.obstacle.y < best.obstacle.y) {
      best = candidate;
    }
  }
  return best;
}

function saferAroundTarget(course: Course, from: Point, green: Point, obstacle: Point | null, advance: number, side: -1 | 1): Point {
  const u = unit(from, green);
  const base = obstacle
    ? {
        x: obstacle.x + u.x * advance,
        y: obstacle.y + u.y * advance,
      }
    : {
        x: from.x + u.x * advance,
        y: from.y + u.y * advance,
      };
  const offset = obstacle ? 2.25 : 3.25;
  return targetNear(course, {
    x: base.x - u.y * offset * side,
    y: base.y + u.x * offset * side,
  }, true);
}
function targetNear(course: Course, raw: Point, preferSafe: boolean): Point {
  const candidates: Point[] = [];
  for (let radius = 0; radius <= 5; radius++) {
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) {
      if (Math.max(Math.abs(x), Math.abs(y)) !== radius) continue;
      const candidate = { x: Math.round(raw.x + x), y: Math.round(raw.y + y) };
      if (inBounds(course, candidate) && playable.has(terrainAt(course, candidate))) candidates.push(candidate);
    }
    if (candidates.length) break;
  }
  if (!candidates.length) return { x: clamp(Math.round(raw.x), 0, course.width - 1), y: clamp(Math.round(raw.y), 0, course.height - 1) };
  return candidates.sort((a, b) => {
    const terrainScore = (point: Point) => {
      const terrain = terrainAt(course, point);
      if (terrain === "fairway" || terrain === "green" || terrain === "tee") return 0;
      if (terrain === "rough") return preferSafe ? 1 : 2;
      if (terrain === "deep_rough") return preferSafe ? 3 : 1;
      return preferSafe ? 4 : 0;
    };
    return terrainScore(a) - terrainScore(b) || distance(a, raw) - distance(b, raw) || a.y - b.y || a.x - b.x;
  })[0];
}

/** Counter-aims with the authoritative curve resolver; flight still applies it once. */
function slopeAwareAim(args: {
  course: Course;
  from: Point;
  desired: Point;
  club: string;
  technique: ShotCurveTechnique;
  capabilities: GolferCapabilities;
}): Point {
  const shotSlope = analyzeShotSlope({
    course: args.course,
    from: args.from,
    to: args.desired,
    yardsPerTile: args.course.yardsPerTile,
    handedness: stableGolferHandedness(args.capabilities.seed),
  });
  const length = distance(args.from, args.desired);
  const curve = resolveShotCurve({
    shotSlope,
    shotLengthTiles: length,
    club: args.club,
    technique: args.technique,
  }).combinedCurveTiles;
  if (Math.abs(curve) < 1e-9 || length < 1e-9) return { ...args.desired };
  const direction = unit(args.from, args.desired);
  return targetNear(args.course, {
    x: args.desired.x + direction.y * curve,
    y: args.desired.y - direction.x * curve,
  }, true);
}

function profileFor(capabilities: GolferCapabilities, course: Course, snapshot?: PlayerRoundCourseSnapshot): GolferProfile {
  const base = getGolferProfile(capabilities.accuracy >= 65 ? "SCRATCH" : "BOGEY", course);
  const calibrated = plannerDistanceProfile(snapshot);
  const scale = (club: { name: string; carryYards: number; dispersionTilesBase: number }) => ({
    ...club,
    carryYards: calibrated ? club.carryYards : club.carryYards * (.84 + capabilities.power / 480),
    dispersionTilesBase: club.dispersionTilesBase * (1.38 - capabilities.accuracy / 220),
  });
  return {
    ...base,
    clubs: (calibrated ? projectPlannerClubCarries(calibrated, base.clubs) : base.clubs).map(scale),
    ratingMultipliers: {
      hazard: 1.42 - capabilities.recovery / 190,
      rough: 1.34 - capabilities.recovery / 210,
      deepRough: 1.62 - capabilities.recovery / 175,
      obstacle: 1.42 - capabilities.recovery / 190,
    },
  };
}

export type RecoveryRoute = "safe" | "advance" | "hero";
export type RecoveryShape = "around" | "under" | "over";

interface RecoveryCandidateSpec {
  route: RecoveryRoute;
  shape: RecoveryShape | "green";
  target: Point;
  technique: ShotTechnique;
  flightProfile: ShotFlightProfile;
  club?: string;
  key?: string;
  style?: ShotStyleId;
}

interface LegalRecoverySelection {
  club: ShotClubDefinition;
  effects: CalculatedShotEffects;
  power: number;
}

function legalRecoverySelection(args: {
  course: Course;
  lie: ShotLie;
  from: Point;
  target: Point;
  route: RecoveryRoute;
  technique: ShotTechnique;
  flightProfile: ShotFlightProfile;
  capabilities: GolferCapabilities;
  yardsPerTile: number;
  snapshot?: PlayerRoundCourseSnapshot;
  club?: string;
}): LegalRecoverySelection | null {
  const targetYards = analyzeShotSlope({
    course: args.course,
    from: args.from,
    to: args.target,
    yardsPerTile: args.yardsPerTile,
  }).playsLikeDistanceYards;
  const powerScale = .82 + args.capabilities.power / 500;
  const calibrated = plannerDistanceProfile(args.snapshot);
  // On a clear short approach, prefer control over the longest legal club.
  const proportionate = calibrated && !args.club && targetYards <= 130
    && !routeObstacle(args.course, args.from, args.target);
  const legal = availableShotClubs(args.lie).flatMap((club) => {
    if (args.club && args.club !== club.label) return [];
    const result = calculateShotEffects({
      clubId: club.id,
      lie: args.lie,
      recoverySkill: args.capabilities.recovery,
      technique: args.technique,
      flightProfile: args.flightProfile,
    });
    if (!result.ok) return [];
    const fullCarry = calibrated
      ? result.value.carryYards * (club.id === "putter" ? 1 : calibrated.clubCarryYards[club.id] / club.carryYards)
      : result.value.carryYards * powerScale;
    const power = clamp(targetYards / Math.max(1, fullCarry), .25, 1.15);
    const utilization = targetYards / Math.max(1, fullCarry * power);
    const routeBias = args.route === "safe" || proportionate
      ? result.value.dispersionTiles * .08 + Math.abs(power - .72) * .22
      : args.route === "hero"
        ? Math.max(0, 1 - fullCarry / Math.max(1, targetYards)) * .8 - fullCarry / 2_000
        : result.value.dispersionTiles * .035 + Math.abs(power - .88) * .12;
    return [{ club, effects: result.value, power, score: Math.abs(1 - utilization) + routeBias }];
  });
  const selected = legal.sort((a, b) =>
    a.score - b.score
    || a.effects.dispersionTiles - b.effects.dispersionTiles
    || a.club.carryYards - b.club.carryYards
    || a.club.id.localeCompare(b.club.id),
  )[0];
  return selected ? { club: selected.club, effects: selected.effects, power: selected.power } : null;
}

function hasModernShortObstacleRecovery(course: Course, from: Point, pin: Point, snapshot?: PlayerRoundCourseSnapshot): boolean {
  return usesClubShotModel(snapshot?.shotModel)
    && distance(from, pin) * course.yardsPerTile <= SHORT_GAME_CUP_WINDOW_YARDS
    && course.obstacles.some((obstacle) => segmentDistance(obstacle, from, pin).distance < 2);
}

/** Small physical escape lanes beside greenside obstacles. */
function modernShortRecoverySpecs(course: Course, hole: Hole, from: Point, snapshot: PlayerRoundCourseSnapshot, lie: ShotLie, capabilities: GolferCapabilities): RecoveryCandidateSpec[] {
  const pin = hole.green!;
  const landing = shortGreenTarget(course, pin, from, snapshot) ?? pin;
  const chip = physicalShortGreenChip({ course, pin, from, snapshot, lie, capabilities });
  const specs: RecoveryCandidateSpec[] = [
    { route: "safe", shape: "green", target: chip?.target ?? landing, technique: "normal", flightProfile: chip?.flightProfile ?? "low", club: "Chip", key: "cup-chip", style: chip?.style },
    { route: "safe", shape: "green", target: landing, technique: "normal", flightProfile: "standard", club: "Sand Wedge", key: "cup-wedge" },
    { route: "advance", shape: "over", target: landing, technique: "normal", flightProfile: "high", club: "Sand Wedge", key: "cup-high" },
    { route: "advance", shape: "under", target: landing, technique: "punch", flightProfile: "low", club: "Chip", key: "cup-punch" },
    { route: "advance", shape: "green", target: landing, technique: "normal", flightProfile: "standard", club: "Pitching Wedge", key: "cup-pitching-wedge" },
    { route: "advance", shape: "over", target: landing, technique: "normal", flightProfile: "high", club: "Pitching Wedge", key: "cup-pitching-high" },
  ];
  const longerRecovery = distance(from, pin) * course.yardsPerTile > 30
    && !course.obstacles.some((obstacle) => distance(obstacle, from) < 1);
  if (longerRecovery) {
    // Keep four long options and four local departures when there is room to launch.
    specs.push(...recoverySpecs(course, hole, from).slice(0, 4)
      .map((spec, index) => ({ ...spec, key: `long-${index}` })));
  }
  // Include both sides and outward departures from a prior trunk contact.
  // Fractional targets preserve a short lane on a ten-yard cell grid.
  const forward = unit(from, pin);
  const step = Math.min(2, Math.max(.8, distance(from, pin) * .5));
  const bearings = longerRecovery ? [2, 3, 5, 6] : [0, 1, 2, 3, 4, 5, 6, 7];
  // Test only the two gaps either side of the direct line. Preserve the
  // established sample identity for every existing 45-degree bearing.
  if (!longerRecovery && routeObstacle(course, from, landing)
    && !snapshot.obstacles.some(o => o.type === "tree" && overlapsTreeTrunk(from, o))) bearings.push(.5, 7.5);
  for (const index of bearings) {
    const angle = index * Math.PI / 4;
    const target = {
      x: from.x + (forward.x * Math.cos(angle) - forward.y * Math.sin(angle)) * step,
      y: from.y + (forward.y * Math.cos(angle) + forward.x * Math.sin(angle)) * step,
    };
    if (!inBounds(course, target) || !playable.has(terrainAt(course, target))) continue;
    specs.push({ route: "safe", shape: "around", target, technique: "normal", flightProfile: "low", club: "Chip", key: `lane-${index}` });
  }
  return specs;
}

function recoverySpecs(course: Course, hole: Hole, from: Point, modern = false): RecoveryCandidateSpec[] {
  const green = { ...hole.green! };
  const route = routeObstacle(course, from, green);
  const obstacle = route?.obstacle ?? null;
  const remaining = distance(from, green);
  // Once the cup is inside a credible short-game window, a lateral advance is
  // not a recovery: it is the exact pattern that can bounce a golfer between
  // two greenside rough tiles.  Keep obstruction-driven routes below, but on
  // an open line make the green the explicit target and let the legal-club
  // selector proportion the chip, wedge, or pitch.
  if (!route && remaining * course.yardsPerTile <= SHORT_GAME_CUP_WINDOW_YARDS) {
    return [{
      route: "safe",
      shape: "green",
      target: green,
      technique: "normal",
      flightProfile: "standard",
    }];
  }
  const safeAdvance = Math.min(Math.max(3, remaining * .16), 7);
  const positionalAdvance = Math.min(Math.max(7, remaining * .36), 16);
  const safeLeft = saferAroundTarget(course, from, green, obstacle, safeAdvance, -1);
  const safeRight = saferAroundTarget(course, from, green, obstacle, safeAdvance, 1);
  const saferSide = lieQuality(terrainAt(course, safeLeft)) > lieQuality(terrainAt(course, safeRight))
    ? -1
    : lieQuality(terrainAt(course, safeRight)) > lieQuality(terrainAt(course, safeLeft))
      ? 1
      : safeLeft.y < safeRight.y ? -1 : 1;
  const safeSide = saferSide === -1 ? safeLeft : safeRight;
  // An open line needs no detour unless the side route offers a better lie.
  const straight = modern && !route
    ? targetNear(course, pointAt(from, green, Math.min(1, distance(from, safeSide) / remaining)), true)
    : null;
  const advanceAround = saferAroundTarget(course, from, green, obstacle, positionalAdvance, saferSide);
  const directAdvance = targetNear(course, {
    x: from.x + unit(from, green).x * positionalAdvance,
    y: from.y + unit(from, green).y * positionalAdvance,
  }, false);
  return [
    {
      route: "safe",
      shape: "around",
      target: straight && lieQuality(terrainAt(course, straight)) >= lieQuality(terrainAt(course, safeSide))
        ? straight : safeSide,
      technique: "normal",
      flightProfile: "standard",
    },
    {
      route: "advance",
      shape: "around",
      target: advanceAround,
      technique: saferSide === -1 ? "draw" : "fade",
      flightProfile: "standard",
    },
    {
      route: "advance",
      shape: "under",
      target: directAdvance,
      technique: "punch",
      flightProfile: "low",
    },
    {
      route: "advance",
      shape: "over",
      target: directAdvance,
      technique: "normal",
      flightProfile: "high",
    },
    {
      route: "hero",
      shape: "over",
      target: green,
      technique: "normal",
      flightProfile: "high",
    },
  ];
}

function recoveryKind(route: RecoveryRoute): StrategicIntentKind {
  return route === "safe" ? "recovery" : route === "hero" ? "hero" : "positional";
}

function recoveryScore(intent: ShotIntent, capabilities: GolferCapabilities): number {
  const riskPenalty = intent.hazardRisk * (1 - capabilities.riskTolerance) * 1.7;
  const consistencyPenalty = intent.variance * (1 - capabilities.consistency / 100) * .28;
  const styleBonus = capabilities.riskStyle === "aggressive" && intent.kind === "hero"
    ? .58
    : capabilities.riskStyle === "conservative" && intent.kind === "recovery"
      ? 1.35
      : capabilities.riskStyle === "balanced" && intent.kind === "positional"
        ? .22
        : 0;
  const challengeBonus = intent.kind === "hero" ? capabilities.challengeSeeking * .28 : 0;
  return intent.expectedStrokes + riskPenalty + consistencyPenalty - intent.nextShotQuality * .24 - styleBonus - challengeBonus;
}

function hasRecoveryContext(course: Course, from: Point, green: Point, lie: string): boolean {
  const route = routeObstacle(course, from, green);
  return recoveryLies.has(lie)
    || lie === "water"
    || lie === "wetland"
    || (route !== null && distance(route.obstacle, from) <= 4);
}

function recoveryCandidate(args: {
  course: Course;
  hole: Hole;
  from: Point;
  lie: ShotLie;
  capabilities: GolferCapabilities;
  personality: Personality;
  shotNumber: number;
  profile: GolferProfile;
  snapshot: PlayerRoundCourseSnapshot;
  spec: RecoveryCandidateSpec;
  sampleCount?: number;
}): ShotIntent | null {
  const selection = legalRecoverySelection({
    course: args.course,
    lie: args.lie,
    from: args.from,
    target: args.spec.target,
    route: args.spec.route,
    technique: args.spec.technique,
    flightProfile: args.spec.flightProfile,
    capabilities: args.capabilities,
    yardsPerTile: args.course.yardsPerTile,
    snapshot: args.snapshot,
    club: args.spec.club,
  });
  if (!selection) return null;

  const kind = recoveryKind(args.spec.route);
  const modernShortRecovery = usesClubShotModel(args.snapshot.shotModel) && args.spec.key !== undefined;
  const id = `${args.hole.id ?? "hole"}-recovery-${args.shotNumber}-${args.spec.route}-${args.spec.shape}${args.spec.key ? `-${args.spec.key}` : ""}`;
  const clubSpec = args.profile.clubs.find((candidate) => candidate.name === selection.club.label) ?? args.profile.clubs[0];
  const expected = evalShotExpectedCost({
    course: args.course,
    from: args.from,
    to: args.spec.target,
    golfer: args.profile,
    club: clubSpec,
  });
  const plannedClearance = resolveObstacleCollision({
    from: args.from,
    to: args.spec.target,
    flight: {
      profile: args.spec.flightProfile,
      apexHeightYards: selection.effects.flight.apexHeightYards, apexFraction: selection.effects.flight.apexFraction,
    },
    width: args.course.width,
    height: args.course.height,
    yardsPerTile: args.course.yardsPerTile,
    elevations: args.course.elevations,
    tiles: args.course.tiles,
    obstacles: args.course.obstacles,
    // Ranking uses around-clearance only within three tiles. Leave one tile
    // of slack for sampling and decimal rounding at that boundary.
    clearanceMarginTiles: 4,
  });
  const baseIntent: ShotIntent = {
    id,
    kind,
    from: { ...args.from },
    target: { ...args.spec.target },
    club: selection.club.label,
    power: selection.power,
    technique: args.spec.technique,
    flightProfile: args.spec.flightProfile,
    ...(modernShortRecovery ? { style: args.spec.style ?? shotStyleForTechnique(selection.club.id, args.spec.technique) } : {}),
    expectedStrokes: 1,
    variance: 0,
    hazardRisk: 0,
    nextShotQuality: 0,
    facts: [],
    shotSlope: analyzeShotSlope({
      course: args.course,
      from: args.from,
      to: args.spec.target,
      yardsPerTile: args.course.yardsPerTile,
      handedness: stableGolferHandedness(args.capabilities.seed),
    }),
  };
  const samples = Array.from({ length: args.sampleCount ?? 3 }, (_, index) => resolveLivePlanningShot({
    snapshot: args.snapshot,
    capabilities: args.capabilities,
    holeId: args.hole.id ?? args.snapshot.holes[0]?.id ?? "hole-1",
    shotNumber: args.shotNumber,
    from: args.from,
    lie: args.lie,
    intent: baseIntent,
    seed: stableHash(`${args.capabilities.seed}:${id}:${index}`),
  }));
  const obstacleHits = samples.filter((outcome) => outcome.sharedOutcome?.collision.kind === "obstacle").length;
  const terrainHits = samples.filter((outcome) => outcome.sharedOutcome?.collision.kind === "terrain").length;
  const penaltyCost = samples.reduce((sum, outcome) => sum + outcome.penaltyStrokes, 0) / samples.length;
  const reliefCount = samples.filter((outcome) => outcome.relief?.status === "resolved").length;
  const averageRemaining = samples.reduce((sum, outcome) => sum + distance(outcome.finalPosition ?? outcome.rest, args.hole.green!), 0) / samples.length;
  const averageLieQuality = samples.reduce((sum, outcome) => sum + lieQuality(outcome.lieAfter), 0) / samples.length;
  const stalledRate = samples.filter((outcome) => distance(outcome.finalPosition ?? outcome.rest, args.from) < .3).length / samples.length;
  const collisionRate = (obstacleHits + terrainHits * .65) / samples.length;
  const relevantClearance = plannedClearance.clearance
    .filter((evidence) => evidence.relationship !== "around" || (evidence.horizontalClearanceYards ?? 0) < args.course.yardsPerTile * 3)
    .sort((a, b) => Math.abs(a.clearanceYards) - Math.abs(b.clearanceYards))[0];
  const dispersionYards = selection.effects.dispersionTiles
    * (1.42 - args.capabilities.accuracy / 180)
    * args.course.yardsPerTile;
  const clearanceRisk = relevantClearance?.relationship === "through"
    ? 1
    : relevantClearance?.relationship === "around"
      ? clamp((dispersionYards - (relevantClearance.horizontalClearanceYards ?? 0)) / Math.max(1, dispersionYards) * .5 + .2, 0, .8)
      : relevantClearance?.relationship === "over"
        ? clamp((dispersionYards * .35 - relevantClearance.clearanceYards) / Math.max(1, dispersionYards), 0, .8)
        : relevantClearance?.relationship === "under"
          ? clamp(.18 + dispersionYards / 80, .18, .5)
          : 0;
  const collisionRisk = clamp(collisionRate * .72 + clearanceRisk * .28, 0, 1);
  const landingRisk = samples.reduce((sum, outcome) => sum + (lieQuality(outcome.lieAfter) < .2 ? 1 : lieQuality(outcome.lieAfter) < .5 ? .34 : .06), 0) / samples.length;
  const hazardRisk = clamp(penaltyCost * .72 + collisionRisk * .68 + landingRisk * .28, 0, 1);
  const nextShotQuality = clamp(
    averageLieQuality * .62
      + (1 - clamp(averageRemaining / Math.max(1, distance(args.from, args.hole.green!)), 0, 1)) * .38,
    0,
    1,
  );
  const variance = clamp(
    (100 - args.capabilities.consistency) / 100 * .5
      + (100 - args.capabilities.accuracy) / 100 * .2
      + hazardRisk * .3,
    .04,
    1,
  );
  const routeCost = args.spec.route === "safe" ? .04 : args.spec.route === "hero" ? -.08 : .04;
  // A sideways escape can leave the next chip behind another tree.
  // Use the dispersed rests only when a two-tile exit can reach chip range.
  const toChipRange = distance(args.from, args.hole.green!) - 40 / args.course.yardsPerTile;
  const blockedReturn = modernShortRecovery && samples.length === 3 && args.lie === "deep_rough"
    && toChipRange > 0 && toChipRange <= 2
    ? samples.filter(shot => shot.lieAfter !== "green" && !shot.holed
      && args.course.obstacles.some(tree => tree.type === "tree"
        && segmentDistance(tree, shot.rest, args.hole.green!).distance < .9)).length / samples.length
    : 0;
  const expectedStrokes = 1 + blockedReturn * .6
    + Math.max(0, expected.expectedShotCost - 1)
    + penaltyCost
    + collisionRisk * (1.15 - args.capabilities.recovery / 260)
    + (1 - nextShotQuality) * .52
    + routeCost
    // A tree near a line is not proof of a collision. Rank the actual shared
    // outcome, including short outward escapes, and reject repeated contacts.
    + (modernShortRecovery ? averageRemaining * args.course.yardsPerTile / 35 + stalledRate * 5 : 0);
  const collisionDetail = relevantClearance
    ? `obstacle:${relevantClearance.obstacleType ?? "terrain"} relationship:${relevantClearance.relationship ?? "clear"} clearance:${relevantClearance.clearanceYards.toFixed(1)}yd collision-risk:${Math.round(collisionRisk * 100)}%`
    : `obstacle:clear collision-risk:${Math.round(collisionRisk * 100)}%`;
  const firstRules = samples[0]?.sharedOutcome;
  const facts: StrategyFact[] = [
    { code: "capability-fit", detail: `recovery:${Math.round(args.capabilities.recovery)} accuracy:${Math.round(args.capabilities.accuracy)} consistency:${Math.round(args.capabilities.consistency)}` },
    { code: "risk", detail: `hazard:${Math.round(hazardRisk * 100)}% collision:${Math.round(collisionRisk * 100)}% penalty:${Math.round(penaltyCost * 100)}%` },
    { code: "terrain", detail: `source:${args.lie} expected-landing:${terrainAt(args.course, args.spec.target)}` },
    { code: "next-shot", detail: `quality:${Math.round(nextShotQuality * 100)}% remaining:${Math.round(averageRemaining * args.course.yardsPerTile)}yd expected-leave:${Math.round(averageRemaining * args.course.yardsPerTile)}yd` },
    { code: "context", detail: `recovery:${args.spec.route} shape:${args.spec.shape} target:${args.spec.shape === "green" ? "cup" : "recovery-lane"} flight:${args.spec.flightProfile} technique:${args.spec.technique} club:${selection.club.label} power:${selection.power.toFixed(2)}` },
    { code: "outcome", detail: collisionDetail },
    { code: "outcome", detail: `rules:${firstRules?.ruling.status ?? "legacy"} relief:${firstRules?.relief.type ?? "none"} relief-rate:${Math.round(reliefCount / samples.length * 100)}%` },
    { code: "outcome", detail: `expected-cost:${expectedStrokes.toFixed(3)}` },
    { code: "context", detail: `preference:${args.personality.prefs.difficulty.toFixed(2)}` },
  ];
  return {
    ...baseIntent,
    expectedStrokes,
    variance,
    hazardRisk,
    nextShotQuality,
    facts,
    previewLanding: samples[0] ? { ...samples[0].landing } : undefined,
    previewRest: samples[0] ? { ...samples[0].rest } : undefined,
    previewSeed: samples[0]?.seed,
  };
}

function expectedLeaveYards(intent: ShotIntent): number | null {
  const detail = intent.facts.find((fact) => fact.code === "next-shot")?.detail ?? "";
  const match = detail.match(/expected-leave:(\d+(?:\.\d+)?)yd/);
  return match ? Number(match[1]) : null;
}

function justifiedRecoveryDetour(intent: ShotIntent): boolean {
  const hazard = intent.facts.find((fact) => fact.code === "risk")?.detail.match(/hazard:(\d+)%/)?.[1];
  const outcomeDetails = intent.facts.filter((fact) => fact.code === "outcome").map((fact) => fact.detail);
  const explicitObstacle = outcomeDetails.some((detail) => detail.startsWith("obstacle:") && !detail.startsWith("obstacle:clear"));
  const rules = outcomeDetails.find((detail) => detail.startsWith("rules:"))?.match(/^rules:([^\s]+) relief:([^\s]+)/);
  const adverseRuling = rules?.[1] !== undefined && !["legacy", "in_play", "holed"].includes(rules[1]);
  const nonNoneRelief = rules?.[2] !== undefined && rules[2] !== "none";
  return Number(hazard ?? 0) >= 50 || explicitObstacle || adverseRuling || nonNoneRelief;
}

function recoveryProgressPenalty(intent: ShotIntent, currentDistanceYards: number, cycleRisk: boolean): number {
  const expectedLeave = expectedLeaveYards(intent);
  if (expectedLeave === null || expectedLeave < currentDistanceYards - 4 || justifiedRecoveryDetour(intent)) return 0;
  // A candidate that cannot project at least a small step toward the cup is
  // still visible for inspection, but cannot win an ordinary recovery rank.
  // Repeated realized stalls receive a decisive extra penalty so the same
  // deterministic route cannot consume the hole's shot budget.
  return 2.4 + (cycleRisk ? 3.6 : 0);
}

/**
 * Build a stable, legal M50 recovery set from the current ball state. The
 * candidates retain the old M47 intent vocabulary while adding explicit
 * around/under/over flight and authoritative outcome evidence.
 */
export function generateRecoveryCandidates(args: {
  course: Course;
  hole: Hole;
  from: Point;
  lie: string;
  capabilities: GolferCapabilities;
  personality: Personality;
  shotNumber?: number;
  sampleCount?: number;
  snapshot?: PlayerRoundCourseSnapshot;
  /** The round loop supplies recent immutable outcomes to break recovery stalls. */
  recentOutcomes?: readonly { from: Point; rest: Point }[];
}): ShotIntent[] {
  if (!args.hole.green || !hasRecoveryContext(args.course, args.from, args.hole.green, args.lie)) return [];
  const lie = args.lie as ShotLie;
  const snapshot = args.snapshot ?? liveCourseSnapshot({
    course: args.course,
    teeSet: "member",
    pinRotation: args.course.activePinRotation ?? "A",
  });
  const profile = profileFor(args.capabilities, args.course, snapshot);
  const currentDistanceYards = distance(args.from, args.hole.green) * args.course.yardsPerTile;
  const latest = args.recentOutcomes?.at(-1);
  const prior = args.recentOutcomes?.at(-2);
  const priorDistanceYards = distance(prior?.rest ?? latest?.from ?? args.from, args.hole.green) * args.course.yardsPerTile;
  const cycleRisk = !!latest && currentDistanceYards >= priorDistanceYards - 4;
  const openCycleGuard = cycleRisk && routeObstacle(args.course, args.from, args.hole.green) === null;
  const modernShortRecovery = hasModernShortObstacleRecovery(args.course, args.from, args.hole.green, snapshot);
  const specs = modernShortRecovery
    ? modernShortRecoverySpecs(args.course, args.hole, args.from, snapshot, lie, args.capabilities)
    : recoverySpecs(args.course, args.hole, args.from, usesClubShotModel(snapshot.shotModel));
  const candidates = specs
    .filter(spec => inBounds(args.course, spec.target))
    .map((spec) => recoveryCandidate({
      ...args,
      lie,
      shotNumber: args.shotNumber ?? 1,
      profile,
      snapshot,
      spec,
      sampleCount: args.sampleCount,
    }))
    .filter((candidate): candidate is ShotIntent => candidate !== null);
  // An open repeated stall consumes only candidates that materially shorten
  // the intended leave. Obstructed routes retain their sideways choices.
  const converging = openCycleGuard && !modernShortRecovery
    ? candidates.filter((candidate) => distance(candidate.target, args.hole.green!) <= Math.max(3, distance(args.from, args.hole.green!) * .5))
    : candidates;
  return (converging.length > 0 ? converging : candidates)
    .sort((a, b) =>
      recoveryScore(a, args.capabilities)
        + recoveryProgressPenalty(a, currentDistanceYards, cycleRisk)
        - recoveryScore(b, args.capabilities)
        - recoveryProgressPenalty(b, currentDistanceYards, cycleRisk)
        || a.id.localeCompare(b.id));
}

function chooseClub(course: Course, kind: StrategicIntentKind, from: Point, target: Point, capabilities: GolferCapabilities, lie: string, snapshot?: PlayerRoundCourseSnapshot): { name: string; power: number } {
  const shotSlope = analyzeShotSlope({ course, from, to: target, yardsPerTile: course.yardsPerTile });
  const d = shotSlope.playsLikeDistanceYards;
  const names = lie === "green" ? (usesClubShotModel(snapshot?.shotModel) ? ["Putter"] : ["Putter", "Chip"]) : kind === "hero" ? ["Driver", "3 Wood", "5 Iron"] : kind === "safe" ? ["3 Wood", "5 Iron", "Driver"] : ["Driver", "3 Wood", "5 Iron", "7 Iron", "Pitching Wedge"];
  const available = names.filter((name) => CLUBS[name]);
  const calibrated = plannerDistanceProfile(snapshot);
  if (calibrated) {
    const carries = projectPlannerClubCarries(calibrated, available.map((name) => ({ name, carryYards: CLUBS[name].carry })));
    const reachable = carries.find((club) => club.carryYards * 1.1 >= d) ?? carries[carries.length - 1];
    const chosen = shotSlope.targetElevationDelta === 0 ? reachable : carries.slice().sort((a, b) =>
      Math.abs(a.carryYards - d) - Math.abs(b.carryYards - d)
      || a.carryYards - b.carryYards || a.name.localeCompare(b.name))[0];
    return { name: chosen?.name ?? "7 Iron", power: clamp(d / Math.max(1, chosen?.carryYards ?? 1), .35, kind === "hero" ? 1.12 : .98) };
  }
  const legacyName = available.find((candidate) => CLUBS[candidate].carry * 1.1 >= d) ?? available[available.length - 1] ?? "7 Iron";
  const powerScale = .84 + capabilities.power / 480;
  const name = shotSlope.targetElevationDelta === 0
    ? legacyName
    : available.slice().sort((a, b) =>
        Math.abs(CLUBS[a].carry * powerScale - d) - Math.abs(CLUBS[b].carry * powerScale - d)
        || CLUBS[a].carry - CLUBS[b].carry
        || a.localeCompare(b),
      )[0] ?? legacyName;
  const carry = CLUBS[name].carry * (.84 + capabilities.power / 480);
  return { name, power: clamp(d / Math.max(1, carry), .35, kind === "hero" ? 1.12 : .98) };
}

function candidateTarget(course: Course, hole: Hole, kind: StrategicIntentKind): Point {
  const tee = hole.tee!;
  const green = hole.green!;
  if (kind === "hero" || kind === "approach") return { ...green };
  if (kind === "safe") return targetNear(course, pointAt(tee, green, .66, 0), true);
  if (kind === "positional") {
    const waypoint = hole.waypoints?.[0];
    return targetNear(course, waypoint ? { ...waypoint } : pointAt(tee, green, .58, 3.5), true);
  }
  return targetNear(course, pointAt(tee, green, .46, -3.5), true);
}

function buildIntent(args: { course: Course; hole: Hole; kind: StrategicIntentKind; capabilities: GolferCapabilities; personality: Personality; profile: GolferProfile; snapshot?: PlayerRoundCourseSnapshot }): ShotIntent {
  const from = { ...args.hole.tee! };
  const candidate = candidateTarget(args.course, args.hole, args.kind);
  const desiredTarget = inBounds(args.course, candidate) ? candidate : args.hole.green!;
  const club = chooseClub(args.course, args.kind, from, desiredTarget, args.capabilities, terrainAt(args.course, from), args.snapshot);
  const technique = args.kind === "recovery" ? "punch" : "normal";
  const target = slopeAwareAim({ course: args.course, from, desired: desiredTarget, club: club.name, technique, capabilities: args.capabilities });
  return evaluateIntent(args, from, inBounds(args.course, target) ? target : desiredTarget, club, technique);
}

function evaluateIntent(
  args: { course: Course; hole: Hole; kind: StrategicIntentKind; capabilities: GolferCapabilities; personality: Personality; profile: GolferProfile },
  from: Point,
  target: Point,
  club: { name: string; power: number },
  technique: ShotTechnique,
): ShotIntent {
  const clubSpec = args.profile.clubs.find((candidate) => candidate.name === club.name) ?? args.profile.clubs[0];
  const shotSlope = analyzeShotSlope({
    course: args.course,
    from,
    to: target,
    yardsPerTile: args.course.yardsPerTile,
    handedness: stableGolferHandedness(args.capabilities.seed),
  });
  const evaluation = evalShotExpectedCost({ course: args.course, from, to: target, golfer: args.profile, club: clubSpec, shotSlope });
  const terrain = terrainAt(args.course, target);
  const terrainRisk = terrain === "water" || terrain === "wetland" ? .95 : terrain === "deep_rough" ? .46 : terrain === "sand" || terrain === "waste_area" ? .32 : .08;
  const distanceRisk = clamp(evaluation.utilization - .82, 0, .4);
  const hazardRisk = clamp(terrainRisk + distanceRisk + clubSpec.dispersionTilesBase / 14, 0, 1);
  const variance = clamp((100 - args.capabilities.consistency) / 100 * .65 + hazardRisk * .35, .05, 1);
  const nextShotQuality = clamp((terrain === "fairway" || terrain === "green" ? .82 : terrain === "rough" ? .55 : .3) + args.capabilities.irons / 500, 0, 1);
  const capability = args.kind === "hero" ? args.capabilities.power : args.kind === "safe" ? args.capabilities.accuracy : args.kind === "recovery" ? args.capabilities.recovery : args.capabilities.irons;
  const facts: StrategyFact[] = [
    { code: "capability-fit", detail: `${args.kind}:${Math.round(capability)}` },
    { code: "risk", detail: `hazard:${Math.round(hazardRisk * 100)}% variance:${Math.round(variance * 100)}%` },
    { code: "terrain", detail: `landing:${terrain}` },
    { code: "next-shot", detail: `quality:${Math.round(nextShotQuality * 100)}%` },
    { code: "context", detail: `preference:${args.personality.prefs.difficulty.toFixed(2)}` },
    ...shotSlopeEvidenceFacts(shotSlope),
  ];
  return {
    id: `${args.hole.id ?? "hole"}-${args.kind}`,
    kind: args.kind,
    from,
    target,
    club: club.name,
    power: club.power,
    technique,
    expectedStrokes: 1 + Math.max(0, evaluation.expectedShotCost - 1) + hazardRisk * (1.25 - args.capabilities.riskTolerance),
    variance,
    hazardRisk,
    nextShotQuality,
    facts,
    shotSlope,
  };
}

interface TeeFlightPreview {
  geometry?: AuthoritativeFlightGeometryV1;
  shot?: LiveShotOutcome;
}

function withSelectedPreview(args: {
  course: Course;
  hole: Hole;
  capabilities: GolferCapabilities;
  intent: ShotIntent;
  from: Point;
  lie: string;
  shotNumber: number;
  snapshot?: PlayerRoundCourseSnapshot;
}, flight?: TeeFlightPreview): ShotIntent {
  const retainedPreview = args.intent.previewSeed != null && args.intent.previewLanding && args.intent.previewRest;
  if (retainedPreview && (!usesClubShotModel(args.snapshot?.shotModel) || args.intent.style !== undefined)) return args.intent;
  const snapshot = args.snapshot ?? liveCourseSnapshot({
    course: args.course,
    teeSet: "member",
    pinRotation: args.course.activePinRotation ?? "A",
  });
  if (usesClubShotModel(snapshot.shotModel)) {
    const requested = DISPERSION_CLUBS.find((club) => club.label === args.intent.club);
    if (requested && !requested.allowedLies.includes(args.lie as ShotLie)) {
      const targetYards = analyzeShotSlope({ course: args.course, from: args.from, to: args.intent.target,
        yardsPerTile: args.course.yardsPerTile }).playsLikeDistanceYards;
      const carry = (club: typeof requested) => snapshot.distanceProfile?.clubCarryYards[club.id] ?? club.carryYards;
      const legal = DISPERSION_CLUBS.filter((club) => club.allowedLies.includes(args.lie as ShotLie));
      const chosen = [...legal].sort((a, b) => Math.abs(carry(a) - targetYards) - Math.abs(carry(b) - targetYards))[0];
      if (chosen) args = { ...args, intent: { ...args.intent, club: chosen.label, technique: "normal", flightProfile: "standard",
        power: clamp(targetYards / Math.max(1, carry(chosen)), .25, 1.08),
        facts: [...args.intent.facts.slice(0, 11), { code: "context", detail: `legal-club:${requested.label}->${chosen.label} lie:${args.lie}` }] } };
    }
    const club = DISPERSION_CLUBS.find((candidate) => candidate.label === args.intent.club);
    if (club && args.intent.style === undefined) {
      const technique = club.allowedTechniques.includes(args.intent.technique) ? args.intent.technique : "normal";
      let style = shotStyleForTechnique(club.id, technique);
      let power = args.intent.power;
      const fullCarry = snapshot.distanceProfile?.clubCarryYards[club.id] ?? club.carryYards;
      const targetYards = analyzeShotSlope({ course: args.course, from: args.from, to: args.intent.target,
        yardsPerTile: args.course.yardsPerTile }).playsLikeDistanceYards;
      if (technique === "normal" && club.family === "wedge" && args.intent.kind === "approach"
        && targetYards > 0 && targetYards <= fullCarry * .65) {
        style = "pitch";
        // Pitch owns its .55 effort conversion. Compensate once so its effective
        // power remains the intended partial swing, bounded by the style API.
        power = clamp(clamp(targetYards / Math.max(1, fullCarry), .25, .65) / .55, .25, 1.15);
      }
      args = { ...args, intent: { ...args.intent, technique, style, power,
        ...(style === "pitch" ? { flightProfile: "standard" as const } : {}),
        facts: [...args.intent.facts.slice(0, 11), { code: "context",
          detail: `intent-style:${style}; source:CourseCraft-shot-style-v1; full-carry:${fullCarry.toFixed(2)}` }] } };
    }
  }
  const previewSeed = stableHash(`${args.capabilities.seed}:${args.intent.id}:slope-preview`);
  const preview = resolveLivePlanningShot({
    snapshot,
    capabilities: args.capabilities,
    holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1",
    shotNumber: args.shotNumber,
    from: args.from,
    lie: args.lie,
    intent: args.intent,
    seed: previewSeed,
  }, args.intent.club === "Putter" && args.lie === "fairway" ? "individual" : "simplified", flight);
  if (flight) flight.shot = preview;
  return {
    ...args.intent,
    shotSlope: preview.shotSlope,
    previewLanding: { ...preview.landing },
    previewRest: { ...preview.rest },
    previewSeed,
  };
}

function greenReachable(course: Course, hole: Hole, from: Point, capabilities: GolferCapabilities, snapshot?: PlayerRoundCourseSnapshot): boolean {
  if (!hole.green) return false;
  const playsLikeYards = analyzeShotSlope({ course, from, to: hole.green, yardsPerTile: course.yardsPerTile }).playsLikeDistanceYards;
  const calibrated = plannerDistanceProfile(snapshot);
  const maximumCarry = (calibrated ? calibrated.clubCarryYards.driver : CLUBS.Driver.carry * (.84 + capabilities.power / 480)) * 1.12;
  // A golfer needs a little reserve for dispersion and elevation; a target at
  // the absolute 112% hero ceiling is not treated as a viable green attack.
  return playsLikeYards <= maximumCarry * .92;
}

function chooseGreenClub(course: Course, from: Point, target: Point, capabilities: GolferCapabilities, snapshot?: PlayerRoundCourseSnapshot): { name: string; power: number } {
  const playsLikeYards = analyzeShotSlope({ course, from, to: target, yardsPerTile: course.yardsPerTile }).playsLikeDistanceYards;
  const powerScale = .84 + capabilities.power / 480;
  const names = ["Chip", "Sand Wedge", "Pitching Wedge", "7 Iron", "5 Iron", "3 Wood", "Driver"];
  const calibrated = plannerDistanceProfile(snapshot);
  if (calibrated) {
    const carries = projectPlannerClubCarries(calibrated, names.map((name) => ({ name, carryYards: CLUBS[name].carry })));
    const chosen = carries.find((club) => club.carryYards * 1.08 >= playsLikeYards) ?? carries[carries.length - 1];
    return { name: chosen.name, power: clamp(playsLikeYards / Math.max(1, chosen.carryYards), .25, 1.08) };
  }
  const name = names.find((candidate) => CLUBS[candidate].carry * powerScale * 1.08 >= playsLikeYards) ?? "Driver";
  return { name, power: clamp(playsLikeYards / Math.max(1, CLUBS[name].carry * powerScale), .25, 1.08) };
}

function buildGreenLandingIntent(args: {
  course: Course;
  hole: Hole;
  from: Point;
  lie: string;
  capabilities: GolferCapabilities;
  candidate: GreenLandingCandidate;
  snapshot: PlayerRoundCourseSnapshot;
}): ShotIntent {
  const club = chooseGreenClub(args.course, args.from, args.candidate.target, args.capabilities, args.snapshot);
  const shotSlope = analyzeShotSlope({
    course: args.course,
    from: args.from,
    to: args.candidate.target,
    yardsPerTile: args.course.yardsPerTile,
    handedness: stableGolferHandedness(args.capabilities.seed),
  });
  return {
    id: args.candidate.id,
    kind: "approach",
    from: { ...args.from },
    target: { ...args.candidate.target },
    club: club.name,
    power: club.power,
    technique: args.candidate.role === "run-up" ? "punch" : args.candidate.role === "attack" && args.capabilities.irons >= 72 ? "backspin" : "normal",
    flightProfile: args.candidate.role === "run-up" ? "low" : args.candidate.role === "attack" ? "high" : "standard",
    expectedStrokes: args.candidate.score,
    variance: args.candidate.variance,
    hazardRisk: args.candidate.hazardRisk,
    nextShotQuality: args.candidate.nextShotQuality,
    facts: args.candidate.facts,
    shotSlope,
  };
}

function greenLandingIntents(args: {
  course: Course;
  hole: Hole;
  from: Point;
  lie: string;
  capabilities: GolferCapabilities;
  personality: Personality;
  snapshot: PlayerRoundCourseSnapshot;
}): ShotIntent[] {
  if (!greenReachable(args.course, args.hole, args.from, args.capabilities, args.snapshot)) return [];
  return planGreenLandingZones(args).map((candidate) => buildGreenLandingIntent({ ...args, candidate }));
}

export function generateStrategicHolePlan(args: {
  course: Course;
  hole: Hole;
  par: number;
  capabilities: GolferCapabilities;
  personality: Personality;
  snapshot?: PlayerRoundCourseSnapshot;
  /** Architecture review compares named route types rather than green-zone aims. */
  includeGreenLandingZones?: boolean;
  /** Skip physical preview resolution when a caller consumes only analytic ranking fields. */
  includeSelectedPreview?: boolean;
}): StrategicHolePlan {
  const snapshot = args.snapshot ?? (args.includeGreenLandingZones === false
    ? undefined
    : liveCourseSnapshot({
        course: args.course,
        teeSet: "member",
        pinRotation: args.course.activePinRotation ?? "A",
      }));
  const profile = profileFor(args.capabilities, args.course, snapshot);
  const teeLie = args.hole.tee ? terrainAt(args.course, args.hole.tee) : null;
  const recoveryCandidates = args.hole.tee && args.hole.green && teeLie && recoveryLies.has(teeLie)
    ? generateRecoveryCandidates({
        course: args.course,
        hole: args.hole,
        from: args.hole.tee,
        lie: teeLie,
        capabilities: args.capabilities,
        personality: args.personality,
        shotNumber: 1,
        sampleCount: 1,
        snapshot,
      })
    : [];
  const landingCandidates = snapshot && args.includeGreenLandingZones !== false && recoveryCandidates.length === 0 && args.hole.tee && teeLie
    ? greenLandingIntents({ ...args, from: args.hole.tee, lie: teeLie, snapshot })
    : [];
  const candidates = recoveryCandidates.length > 0
    ? recoveryCandidates
    : landingCandidates.length > 0
      ? landingCandidates
      : INTENTS.map((kind) => buildIntent({ ...args, kind, profile, snapshot }));
  const legacyScore = (intent: ShotIntent) => {
    const riskPenalty = intent.hazardRisk * (1 - args.capabilities.riskTolerance) * 1.4;
    const challengeBonus = intent.kind === "hero" ? args.capabilities.challengeSeeking * .25 : 0;
    const styleBonus = args.capabilities.riskStyle === "aggressive" && intent.kind === "hero"
      ? .18
      : args.capabilities.riskStyle === "conservative" && intent.kind === "safe"
        ? .18
        : args.capabilities.riskStyle === "balanced" && (intent.kind === "positional" || intent.kind === "approach")
          ? .1
          : 0;
    return intent.expectedStrokes + riskPenalty - challengeBonus - styleBonus - intent.nextShotQuality * .08;
  };
  const score = recoveryCandidates.length > 0
    ? (intent: ShotIntent) => recoveryScore(intent, args.capabilities)
    : landingCandidates.length > 0
      ? (intent: ShotIntent) => intent.expectedStrokes
      : legacyScore;
  const ordered = candidates.slice().sort((a, b) => score(a) - score(b) || INTENTS.indexOf(a.kind) - INTENTS.indexOf(b.kind));
  const chosenCandidate = ordered[0];
  const flight: TeeFlightPreview = {};
  const previewed = args.includeSelectedPreview === false
    ? chosenCandidate
    : withSelectedPreview({
        course: args.course,
        hole: args.hole,
        capabilities: args.capabilities,
        intent: chosenCandidate,
        from: chosenCandidate.from,
        lie: teeLie ?? "tee",
        shotNumber: 1,
        snapshot,
      }, flight);
  const escape = snapshot && teeLie === "tee" && args.includeSelectedPreview !== false
    ? bankedTeeExit({ ...args, snapshot, from: previewed.from, lie: teeLie, shotNumber: 1 }, previewed)
    : null;
  const canopy = !escape && snapshot && teeLie === "tee" && args.includeSelectedPreview !== false
    ? teeCanopyAim({ ...args, snapshot, from: previewed.from, lie: teeLie, shotNumber: 1 }, previewed, flight)
    : null;
  const chosen = escape ?? canopy ?? previewed;
  if (escape) ordered.unshift(escape);
  else if (canopy) ordered.unshift(canopy);
  const rejected: RejectedAlternative[] = ordered.slice(1, 6).map((alternative) => ({
    intentId: alternative.id,
    kind: alternative.kind,
    target: { ...alternative.target },
    score: Number(score(alternative).toFixed(3)),
    expectedStrokes: Number(alternative.expectedStrokes.toFixed(3)),
    reason: (escape || canopy) && alternative === chosenCandidate ? "drive exposes a blocked launch or tree canopy corridor"
      : landingCandidates.length > 0
      ? score(alternative) > score(chosen) + .25
        ? "higher expected putts, miss risk, or rollout exposure"
        : "viable green zone, but less aligned with this golfer's capability and risk profile"
      : score(alternative) > score(chosen) + .25 ? "higher modeled risk or lower next-shot quality" : "slightly less fit for this golfer",
    facts: alternative.facts,
  }));
  return {
    version: 1,
    holeId: args.hole.id ?? `hole-${args.course.holes.indexOf(args.hole) + 1}`,
    par: args.par,
    expectedScore: Number((args.par + score(chosen) - 1).toFixed(3)),
    chosen,
    rejected,
  };
}

function needsSoftLanding(lie?: ShotLie): boolean {
  return lie === "rough" || lie === "deep_rough" || lie === "sand";
}

// A one-tile green is only one chip rollout wide. The cup sits at its
// corner under the floor-based rules. Aim inside it and leave room to roll.
function shortGreenTarget(course: Course, pin: Point, from: Point, snapshot: PlayerRoundCourseSnapshot, lie?: ShotLie, stalled = false): Point | null {
  const yards = distance(from, pin) * course.yardsPerTile;
  if (!usesClubShotModel(snapshot.shotModel) || yards > SHORT_GAME_CUP_WINDOW_YARDS) return null;
  const x = Math.floor(pin.x), y = Math.floor(pin.y);
  const green = (i: number, j: number) => i >= 0 && i < snapshot.width && j >= 0 && j < snapshot.height
    && snapshot.tiles[j * snapshot.width + i] === "green";
  if (!green(x, y)) return null;
  // The same exposed corner occurs on a larger green when the apron
  // meets both sides of the cup. Keep normal approaches to interior pins.
  const exposed = needsSoftLanding(lie) && yards <= 15
    && !green(x - 1, y) && !green(x, y - 1);
  // Inspect at most six connected cells; a small cross-shaped authored green
  // has the same exposed cup boundary as a single cell.
  const connected: Point[] = [{ x, y }];
  for (let index = 0; index < connected.length && connected.length <= 5; index++) {
    const cell = connected[index];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = { x: cell.x + dx, y: cell.y + dy };
      if (green(next.x, next.y) && !connected.some(point => point.x === next.x && point.y === next.y)) connected.push(next);
      if (connected.length >= 6) break;
    }
  }
  // The multi-cell inset assumes room for roughly four yards of rollout.
  // On finer grids keep the bank and bunker checks below in charge.
  const small = connected.length === 1 || (course.yardsPerTile >= 8 && connected.length <= 5);
  // A few feet off an exposed edge still needs a touch shot when the
  // green extends beside or behind the cup. Neighboring turf on those
  // axes does not make a direct chip at the corner safe.
  const seam = (needsSoftLanding(lie) || lie === "fairway")
    && yards <= 8
    && ((from.x < x && !green(x - 1, y)) || (from.y < y && !green(x, y - 1)));
  // A neighboring green tile only supplies rollout room along its own axis.
  // Crosswise returns to a one-cell strip still need the short-chip inset;
  // an approach over green turf can use the existing landing point.
  const narrow = yards <= 35
    && ((!green(x, y - 1) && !green(x, y + 1) && Math.floor(from.y) !== y)
      || (!green(x - 1, y) && !green(x + 1, y) && Math.floor(from.x) !== x));
  // A return from beyond the far edge needs run-up room even when a
  // neighboring tile extends the strip along the approach line.
  // Half a tile must accommodate the four-yard run-up. Fine-grained
  // surfaces keep their existing landing search across multiple cells.
  const edge = course.yardsPerTile >= 8 && yards <= 40
    && ((from.x >= x + 1 && !green(x + 1, y)) || (from.y >= y + 1 && !green(x, y + 1)));
  // A short bunker return still needs a physical landing search when the
  // cup has neighboring green cells; the bank can occupy the approach side.
  const bunker = lie === "sand" && yards <= 8
    && !green(Math.floor(from.x), Math.floor(from.y));
  // A short chip from turf on either side of the apron can roll through
  // a multi-cell green into sand. Check the landing even off the fairway.
  const bunkerApproach = (lie === "fairway" || lie === "rough" || lie === "deep_rough") && yards <= 15
    && [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => {
      const i = x + dx, j = y + dy;
      return i >= 0 && i < snapshot.width && j >= 0 && j < snapshot.height
        && snapshot.tiles[j * snapshot.width + i] === "sand";
    });
  if (!stalled && !small && !bunkerApproach && !bunker && !exposed && !seam && !narrow && !edge) return null;
  const center = { x: x + .5, y: y + .5 };
  const line = unit(from, center);
  // Reserve about half the chip’s full rollout for a partial shot. The
  // landing point must stay inside this cell even on a fine-grained map.
  const allowance = Math.min(.42, 4 / course.yardsPerTile, distance(from, center) * .5);
  return { x: center.x - line.x * allowance, y: center.y - line.y * allowance };
}

interface ShortGreenChip {
  target: Point;
  power: number;
  flightProfile: "low" | "high";
  style: "chip" | "straight_run";
}

function hasFlatChipCorridor(snapshot: PlayerRoundCourseSnapshot, from: Point, center: Point, lie: ShotLie): boolean {
  if (lie !== "rough" && lie !== "fairway") return false;
  const pinX = Math.floor(center.x), pinY = Math.floor(center.y);
  const left = Math.min(pinX - 1, Math.floor(from.x)), right = Math.max(pinX + 1, Math.floor(from.x));
  const top = Math.min(pinY - 1, Math.floor(from.y)), bottom = Math.max(pinY + 1, Math.floor(from.y));
  if (left < 0 || right >= snapshot.width || top < 0 || bottom >= snapshot.height) return false;
  const elevation = snapshot.elevations[pinY * snapshot.width + pinX];
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const cell = y * snapshot.width + x;
    const terrain = x === pinX && y === pinY ? "green" : lie;
    if (snapshot.tiles[cell] !== terrain || snapshot.elevations[cell] !== elevation) return false;
  }
  const inside = ({ x, y }: Point) => x >= left && x < right + 1 && y >= top && y < bottom + 1;
  // Also exclude obstacles whose volume can extend into the tile corridor.
  const near = ({ x, y }: Point) => x >= left - 1 && x < right + 2 && y >= top - 1 && y < bottom + 2;
  return !snapshot.greenSnapshot?.surface.tiles.some(inside) && !snapshot.obstacles.some(near);
}

function sandBesidePin(snapshot: PlayerRoundCourseSnapshot, pin: Point): boolean {
  const col = Math.floor(pin.x), row = Math.floor(pin.y);
  for (let y = Math.max(0, row - 1); y <= Math.min(snapshot.height - 1, row + 1); y++) {
    for (let x = Math.max(0, col - 1); x <= Math.min(snapshot.width - 1, col + 1); x++) {
      if (snapshot.tiles[y * snapshot.width + x] === "sand") return true;
    }
  }
  return false;
}

/** Centerline landing search; no preview or committed outcome RNG is consulted. */
function physicalShortGreenChip(args: {
  course: Course; pin: Point; from: Point; snapshot: PlayerRoundCourseSnapshot;
  lie: ShotLie; capabilities: GolferCapabilities; stalled?: boolean; boundaryReturn?: boolean; treeExit?: boolean; bankReturn?: boolean;
}): ShortGreenChip | null {
  // Search the short-chip range before longer recovery routes share the inset.
  const yards = distance(args.from, args.pin) * args.snapshot.yardsPerTile;
  if (yards > 40 || (yards > 35 && (routeObstacle(args.course, args.from, args.pin)
    || args.snapshot.yardsPerTile < 8))) return null;
  const inset = shortGreenTarget(args.course, args.pin, args.from, args.snapshot, args.lie, args.stalled);
  if (!inset) return null;
  // From just off the surface, the center of a single tile can be
  // farther away than the original lie. Keep room on both sides of the cup.
  // Equivalent eight-yard lies can differ by a few floating-point bits
  // after course rotation. Use the same touch shot in either direction.
  const close = distance(args.from, args.pin) * args.snapshot.yardsPerTile <= 8 + 1e-8;
  // Boundary chips from turf need enough landing margin to cross the seam
  // despite short-game strike scatter. Preserve the bunker and deep-rough grid.
  const boundaryTouch = (yards > 1 || args.boundaryReturn) && yards <= 2 + 1e-8
    && (args.lie === "rough" || args.lie === "fairway");
  const tiny = yards <= 1 + 1e-8 || boundaryTouch;
  const touch = close && (needsSoftLanding(args.lie) || args.lie === "fairway");
  // A cut bank can leave green turf on either side of the grid line.
  // Search both sides only for a short recovery beside that bank.
  const pinX = Math.floor(args.pin.x), pinY = Math.floor(args.pin.y);
  const onBank = touch && sandBesidePin(args.snapshot, args.pin);
  // After two clean misses on the same line, move the search toward
  // the interior even if the exposed edge already triggered a touch shot.
  const inside = (axis: number) => Math.floor(axis) + (close && !args.stalled ? clamp(axis - Math.floor(axis), .32, .68) : .5);
  const center = { x: inside(args.pin.x), y: inside(args.pin.y) };
  const direction = unit(args.from, center);
  const holeId = args.snapshot.holes.find(({ pin }) => pin.x === args.pin.x && pin.y === args.pin.y)?.id;
  if (holeId == null) return null;
  const context = createGreenRolloutContext({
    width: args.snapshot.width, height: args.snapshot.height, tiles: args.snapshot.tiles,
    obstacles: args.snapshot.obstacles,
    elevations: args.snapshot.elevations, holes: args.snapshot.holes.map((hole) => ({ id: hole.id, green: hole.pin })),
    greenSurface: args.snapshot.greenSnapshot?.surface, greenProgram: args.snapshot.greenSnapshot?.program,
    greenLocalState: args.snapshot.greenSnapshot?.localState,
  });
  const skills = capabilitiesToPlayerSkills(args.capabilities);
  const strikeSkill = args.lie === "sand" || args.lie === "deep_rough" || args.lie === "waste_area" ? skills.recovery : skills.shortGame;
  const landingSpread = (dispersionTiles: number) => {
    const dispersion = resolveBivariateDispersionRuntime({
      clubId: "chip",
      effectiveDispersionTiles: Math.max(.05, dispersionTiles * (args.snapshot.weather?.dispersionMultiplier ?? 1)),
      accuracy: strikeSkill,
      consistency: args.capabilities.consistency,
    });
    return dispersion.ok ? { along: Math.sqrt(dispersion.value.covariance.longitudinalVariance),
      across: Math.sqrt(dispersion.value.covariance.lateralVariance) } : null;
  };
  // A bump crossing a fringe or slope can bounce through a small green
  // despite a good nominal landing. Compare the same nine strike offsets
  // used for touch shots before deciding whether to fly the ball higher.
  // On a larger green the safest inset can still leave a long putt.
  // Check the turf beyond the cup on each axis before favoring proximity.
  const horizontal = pinX + (args.pin.x - pinX < .5 ? -1 : 1);
  const vertical = pinY + (args.pin.y - pinY < .5 ? -1 : 1);
  const roomAtCup = horizontal >= 0 && horizontal < args.snapshot.width
    && vertical >= 0 && vertical < args.snapshot.height
    && args.snapshot.tiles[pinY * args.snapshot.width + horizontal] === "green"
    && args.snapshot.tiles[vertical * args.snapshot.width + pinX] === "green";
  // Cross-slope drift can carry a short chip past a corner pin. Longer
  // returns after a miss already compare complete strikes from a centered
  // starting line. Keep that search when there is room for it.
  const slopeTouch = touch && !roomAtCup && args.lie === "rough"
    && (tiny || !(args.boundaryReturn || args.bankReturn));
  const finishTarget = touch ? args.pin : center;
  const finishCost = (rest: Point) => distance(rest, finishTarget) + (!close && roomAtCup
    ? Math.max(0, distance(rest, args.pin) - 8 / args.snapshot.yardsPerTile) : 0);
  const checkFringe = !close && (args.lie === "rough" || args.lie === "fairway")
    && !hasFlatChipCorridor(args.snapshot, args.from, center, args.lie);
  const search = (flightProfile: ShortGreenChip["flightProfile"], style: ShortGreenChip["style"], incumbent?: Point) => {
    const best: { value: (ShortGreenChip & { rest: Point; cost: number; onGreen: boolean; dispersionTiles: number; greenSamples: number; drifted: boolean }) | null } = { value: null };
    let spread: ReturnType<typeof landingSpread> = null;
    const evaluate = (target: Point) => {
      if (!inBounds(args.course, target) || !playable.has(terrainAt(args.course, target))) return;
      const selection = legalRecoverySelection({ ...args, target, route: "safe", technique: "normal", flightProfile,
        club: "Chip", yardsPerTile: args.snapshot.yardsPerTile });
      if (!selection) return;
      const styled = calculateShotStyleEffects({ clubId: "chip", lie: args.lie, style, flightProfile, power: selection.power,
        recoverySkill: skills.recovery, shortGameSkill: skills.shortGame,
        strikeQuality: .7 + strikeSkill / 333.333333 });
      if (!styled.ok) return;
      const line = unit(args.from, target);
      const settle = (landing: Point) => context.resolve({ holeId,
        landing, direction: line, requestedRollYards: styled.value.effects.rolloutYards,
        yardsPerTile: args.snapshot.yardsPerTile, club: "Chip", sourceLie: args.lie,
        launchAngleDegrees: styled.value.impact.launchAngleDegrees, landingAngleDegrees: styled.value.impact.landingAngleDegrees,
        impact: styled.value.impact, trajectory: flightProfile, spin: "neutral", weather: args.snapshot.weather,
        drainageLevel: args.snapshot.greenDrainageLevel, seed: 0 });
      const holdsGreen = (rollout: ReturnType<typeof settle>) => rollout.lieAfter === "green"
        && ((Math.floor(rollout.rest.x) === Math.floor(center.x)
          && Math.floor(rollout.rest.y) === Math.floor(center.y))
          || (onBank && Math.round(rollout.rest.x) === pinX
            && Math.round(rollout.rest.y) === pinY));
      let landing = target;
      // Forecast the shifted landing only. The resolver applies the
      // curve once to the original aim when the golfer actually hits.
      if (onBank || slopeTouch || yards > 20) {
        const slope = analyzeShotSlope({ course: args.course, from: args.from, to: target,
          yardsPerTile: args.snapshot.yardsPerTile, handedness: stableGolferHandedness(args.capabilities.seed) });
        const curve = resolveShotCurve({ shotSlope: slope, shotLengthTiles: distance(args.from, target),
          club: "Chip", technique: "normal" }).combinedCurveTiles;
        landing = { x: target.x - line.y * curve, y: target.y + line.x * curve };
      }
      const rollout = settle(landing);
      const onGreen = holdsGreen(rollout);
      let greenSamples = Number(onGreen);
      let cost = finishCost(rollout.rest) + (onGreen ? 0 : 1);
      // Judge every landing against independent spread, including side approaches.
      spread ??= landingSpread(styled.value.effects.dispersionTiles);
      if (spread) {
        // Leave extra room for dispersion in deep rough and on a bank
        // that has already sent consecutive short shots off the green.
        // Mid-range chips need a wider strike margin. Beyond thirty yards,
        // retain the reach-constrained search and its full-power loft gate.
        const wideMargin = args.lie === "deep_rough" || (args.stalled && onBank)
          || (boundaryTouch && args.lie === "fairway");
        const margin = !touch ? (yards > 20 && yards <= 30 ? 1.6 : 1)
          : wideMargin ? 2 : boundaryTouch ? 1.85 : args.treeExit ? 1.65 : 1.3;
        const along = spread.along * margin, across = spread.across * margin;
        // Probe the expected landing spread, independently of the shot seed.
        // Landing on a fringe next to the green changes the bounce and roll.
        for (const forward of [-along, 0, along]) for (const side of [-across, 0, across]) {
          if (forward === 0 && side === 0) continue;
          const sample = settle({ x: landing.x + line.x * forward - line.y * side,
            y: landing.y + line.y * forward + line.x * side });
          const sampleOnGreen = holdsGreen(sample);
          greenSamples += Number(sampleOnGreen);
          cost += finishCost(sample.rest) + (sampleOnGreen ? 0 : 1);
        }
        cost /= 9;
      }
      // On touch shots the cost already charges a missed green. Let a shorter
      // leave outweigh a single edge sample instead of always playing long.
      if (!best.value || (!touch && spread && best.value.greenSamples !== greenSamples
        ? greenSamples > best.value.greenSamples : cost < best.value.cost)) {
        best.value = { target, power: Number(selection.power.toFixed(6)), rest: rollout.rest, cost, onGreen, flightProfile, style,
          dispersionTiles: styled.value.effects.dispersionTiles, greenSamples, drifted: landing.x !== target.x || landing.y !== target.y };
      }
    };
    if (incumbent) evaluate(incumbent);
    const incumbentSamples = best.value?.greenSamples;
    // A direct bump has a full tile of landing width from the side.
    // Near a corner, search all landing points when minimum carry dominates.
    const sideOn = Math.floor(args.from.x) === Math.floor(center.x)
      || Math.floor(args.from.y) === Math.floor(center.y);
    if (!close && flightProfile === "low" && (sideOn || distance(args.from, args.pin) >= .5)) {
      evaluate(inset);
      if (!incumbent && best.value?.onGreen && best.value.cost <= .25 && (!spread || best.value.greenSamples >= 8)) return best.value;
    }
    // A partial chip still rolls forward. Permit fringe run-up landings.
    const retreat = Math.min(1.6, distance(args.from, center) * .8);
    for (let index = 0; index <= 6; index++) evaluate({ x: center.x - direction.x * retreat * index / 6,
      y: center.y - direction.y * retreat * index / 6 });
    // Search off the centerline toward the pin. Leave some margin
    // even on the closest row, where landing scatter can cross the edge.
    // Beside the cup, a coarse landing grid can leave several extra feet.
    // Refine the aim while retaining the same independent spread margin.
    const offsets = tiny ? [.875, .75, .625, .5, .375, 0] : [.75, .375, 0];
    if (touch) for (const dx of offsets) for (const dy of offsets) {
      if (dx === 0 && dy === 0) continue; // Center already sampled above.
      evaluate({ x: center.x + (args.pin.x - center.x) * dx, y: center.y + (args.pin.y - center.y) * dy });
    }
    // A sidehill can shift a short landing almost half a tile. Include
    // that compensation while staying beside the same pin.
    if (onBank) for (const dx of [-.5, -.24, 0, .24, .5]) for (const dy of [-.5, -.24, 0, .24, .5]) {
      evaluate({ x: args.pin.x + dx, y: args.pin.y + dy });
    }
    // Two bounded corrections account for cross-slope ground break.
    for (let index = 0; index < 2; index++) {
      const prior = best.value;
      if (!prior) break;
      const corrected = { x: prior.target.x + clamp(center.x - prior.rest.x, -.4, .4),
        y: prior.target.y + clamp(center.y - prior.rest.y, -.4, .4) };
      if (distance(corrected, args.from) > distance(center, args.from) + .5) break;
      evaluate(corrected);
    }
    // The corner grid can skip a close leave between two otherwise
    // safe targets. Refine locally without giving up a green sample.
    if (slopeTouch && best.value?.onGreen && best.value.drifted) {
      const safe = best.value;
      const step = .4 / args.snapshot.yardsPerTile;
      for (const dx of [-step, 0, step]) for (const dy of [-step, 0, step]) {
        if (dx || dy) evaluate({ x: safe.target.x + dx, y: safe.target.y + dy });
      }
      if (!best.value.onGreen || best.value.greenSamples < safe.greenSamples) best.value = safe;
    }
    // Keep the nominal plan when only one edge sample favors the adjustment.
    return incumbentSamples !== undefined && (best.value?.greenSamples ?? 0) < incumbentSamples + 2 ? null : best.value;
  };
  let low = search("low", "chip");
  const acrossCorner = !checkFringe && !close && Math.floor(args.from.x) !== pinX && Math.floor(args.from.y) !== pinY;
  if (acrossCorner && low?.onGreen && hasFlatChipCorridor(args.snapshot, args.from, center, args.lie)) {
    const spread = landingSpread(low.dispersionTiles);
    if (spread) {
      const line = unit(args.from, low.target);
      const cornerX = center.x - Math.sign(direction.x) * .5 - low.target.x;
      const cornerY = center.y - Math.sign(direction.y) * .5 - low.target.y;
      const cornerOffset = Math.hypot((cornerX * line.x + cornerY * line.y) / spread.along,
        (-cornerX * line.y + cornerY * line.x) / spread.across);
      if (cornerOffset <= 1) low = search("low", "chip", low.target) ?? low;
    }
  }
  // Inside twenty yards, deep rough can hold the nominal line while its
  // spread catches the fringe. Compare the softer short landing as well.
  const dispersedShortRecovery = args.lie === "deep_rough"
    && distance(args.from, args.pin) * args.snapshot.yardsPerTile <= 20
    && low?.greenSamples !== 9;
  if (!low) return null;
  // A short bump diagonally across a corner can roll through the green
  // even on flat ground. Compare loft if at least two probes miss.
  const cornerBump = acrossCorner && args.lie === "rough" && yards <= 20;
  const reliableBump = checkFringe || cornerBump ? low.greenSamples >= 8 : close ? low.cost <= .08
    : yards > 20 && (args.lie === "rough" || args.lie === "fairway")
      ? low.greenSamples >= 8 : !dispersedShortRecovery;
  if (low.onGreen && reliableBump) return low;
  // Compare a softer landing if the bump runs through or leaves
  // a long return putt from beside the cup.
  const high = search("high", "straight_run");
  // A loft that needs an overpowered swing gives up distance control.
  // Preserve a reach-constrained bump; inside thirty yards only accept
  // an overpowered loft when at least two more independent samples hold.
  if (!high || (yards > 20 && high.power > 1 && low.onGreen && (yards > 30 || high.greenSamples < low.greenSamples + 2))
    || (!touch && high.greenSamples !== low.greenSamples
    ? high.greenSamples < low.greenSamples : high.cost >= low.cost)) return low;
  const effects = calculateShotEffects({ clubId: "chip", lie: args.lie, recoverySkill: skills.recovery,
    technique: "normal", flightProfile: "high" });
  if (!effects.ok) return low;
  const obstacles: FlightObstacle[] = args.snapshot.obstacles.flatMap(({ x, y, type }) =>
    type === "tree" || type === "bush" || type === "rock" ? [{ x, y, type }] : []);
  const clearance = resolveObstacleCollision({ from: args.from, to: high.target, flight: effects.value.flight,
    width: args.snapshot.width, height: args.snapshot.height, yardsPerTile: args.snapshot.yardsPerTile,
    elevations: args.snapshot.elevations, tiles: args.snapshot.tiles as Course["tiles"], obstacles });
  return clearance.collision.kind === "none" ? high : low;
}

interface FollowUpArgs {
  course: Course;
  hole: Hole;
  from: Point;
  lie: string;
  capabilities: GolferCapabilities;
  personality: Personality;
  shotNumber: number;
  snapshot?: PlayerRoundCourseSnapshot;
  obstacleRecoveryContext?: boolean;
  recentOutcomes?: readonly (Pick<LiveShotOutcome, "from" | "rest" | "sharedOutcome"> & Partial<Pick<LiveShotOutcome, "aim" | "club" | "penaltyStrokes" | "lieAfter" | "lieBefore">>)[];
}

// Check a dispersion-width corridor beside distant crowns before committing
// a tee line. A single clean preview can hide a marginal canopy strike.
function teeCanopyAim(args: FollowUpArgs & { snapshot: PlayerRoundCourseSnapshot }, drive: ShotIntent, preview: TeeFlightPreview): ShotIntent | null {
  const { snapshot, capabilities, from } = args;
  if (!usesClubShotModel(snapshot.shotModel) || drive.previewSeed == null || !args.hole.green) return null;
  const trees: FlightObstacle[] = [];
  const minX = Math.min(from.x, drive.target.x) - 3, maxX = Math.max(from.x, drive.target.x) + 3;
  const minY = Math.min(from.y, drive.target.y) - 3, maxY = Math.max(from.y, drive.target.y) + 3;
  for (const o of snapshot.obstacles) {
    if (o.type !== "tree" || o.x < minX || o.x > maxX || o.y < minY || o.y > maxY || distance(o, from) <= 4) continue;
    const projection = segmentDistance(o, from, drive.target);
    if (projection.progress > .02 && projection.progress < .8 && projection.distance < 3) {
      trees.push({ x: o.x, y: o.y, type: "tree" });
    }
  }
  if (!trees.length) return null;
  const holeId = args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1";
  const simulate = (intent: ShotIntent, seed: number, flight?: { geometry?: AuthoritativeFlightGeometryV1 }) =>
    resolveLivePlanningShot({ snapshot, capabilities, holeId, shotNumber: 1, from, lie: args.lie, intent, seed }, "simplified", flight);
  const corridor = (intent: ShotIntent, flight: TeeFlightPreview) => {
    // Reuse the discarded preview. Retained plans supplied by a caller may
    // have only their endpoints, in which case recover the same seeded arc.
    const shot = flight.shot ?? simulate(intent, intent.previewSeed!, flight);
    const shared = shot.sharedOutcome;
    const geometry = flight.geometry;
    if (shared?.collision.kind === "obstacle" && shared.collision.obstacleType === "tree") return "tree";
    if (!shared || !geometry || shot.penaltyStrokes || shared.collision.kind !== "none") return "blocked";
    const line = unit(from, intent.target);
    const dispersion = shared.appliedDispersion;
    const sample = dispersion?.sample;
    const end = {
      x: shared.flight.carryEnd.x - line.x * (sample?.longitudinalTiles ?? 0) + line.y * (sample?.lateralTiles ?? 0),
      y: shared.flight.carryEnd.y - line.y * (sample?.longitudinalTiles ?? 0) - line.x * (sample?.lateralTiles ?? 0),
    };
    const spread = shared.requestedDispersionTiles;
    // This check supplements bank and water handling. A non-tree contact
    // alone must not redirect an otherwise intentional route.
    let result = "clear";
    for (const offset of [-spread, 0, spread]) {
      const { collision, clearance } = resolveObstacleCollision({ from,
        to: { x: end.x - line.y * offset, y: end.y + line.x * offset },
        flight: { profile: shared.flight.profile, apexHeightYards: geometry.apexHeightYards,
          apexFraction: geometry.apexFraction, curve: geometry.curve },
        endpointHeightsYards: { from: geometry.startHeightYards, to: geometry.endHeightYards },
        width: snapshot.width, height: snapshot.height, yardsPerTile: snapshot.yardsPerTile,
        elevations: snapshot.elevations, tiles: snapshot.tiles as Course["tiles"], obstacles: trees,
      });
      // Clearance is measured at the closest horizontal pass. A rising ball
      // can still catch the near rim of a crown before reaching that height.
      if (clearance.some(c => c.relationship === "over" && c.clearanceYards < ELEVATION_STEP_YARDS)) return "tree";
      if (collision.kind === "obstacle" && collision.obstacleType === "tree") return "tree";
      if (collision.kind !== "none") result = "blocked";
    }
    return result;
  };
  if (corridor(drive, preview) !== "tree") return null;
  const line = unit(from, drive.target);
  const seeds = Array.from({ length: 8 }, (_, i) => stableHash(`${capabilities.seed}:tee-canopy:${i}`));
  for (const offset of [-1, 1, -2, 2, -3, 3]) {
    const target = { x: drive.target.x - line.y * offset, y: drive.target.y + line.x * offset };
    if (!inBounds(args.course, target) || lieQuality(terrainAt(args.course, target)) < lieQuality(terrainAt(args.course, drive.target))) continue;
    const candidate: TeeFlightPreview = {};
    const intent = withSelectedPreview({ ...args, intent: { ...drive, target, id: `${drive.id}-canopy-${offset}`,
      previewSeed: undefined, previewLanding: undefined, previewRest: undefined,
      facts: [...drive.facts, { code: "context", detail: "tee aim clears a dispersion-width canopy corridor" }] } }, candidate);
    if (corridor(intent, candidate) === "clear" && seeds.every(seed => {
      const shot = simulate(intent, seed);
      return !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"
        && lieQuality(shot.lieAfter) >= .34;
    })) return intent;
  }
  return null;
}

// A tree can share the tee itself, or sit just ahead on the uphill face.
// Check for repeated stalls and for short tree deflections into water
// before looking for a safer lane off the tee.
function bankedTeeExit(args: FollowUpArgs & { snapshot: PlayerRoundCourseSnapshot }, drive: ShotIntent): ShotIntent | null {
  const { from, snapshot, capabilities } = args;
  const pin = args.hole.green;
  const stalled = (rest: Point) => distance(rest, from) < Math.min(1.4, 4 / snapshot.yardsPerTile);
  if (!pin || !usesClubShotModel(snapshot.shotModel) || !drive.previewRest) return null;
  const height = (p: Point) => snapshot.elevations[Math.floor(p.y) * snapshot.width + Math.floor(p.x)];
  const uphill = snapshot.obstacles.some(o => o.type === "tree" && distance(o, from) <= 1.05 && height(o) > height(from)
    && (o.x - from.x) * (drive.target.x - from.x) + (o.y - from.y) * (drive.target.y - from.y) > 0);
  const overlappingTrunk = snapshot.obstacles.some(o => o.type === "tree" && overlapsTreeTrunk(from, o));
  // A nearby crown can stop an otherwise flat tee before a lane opens.
  // Verify that stop below before considering the same legal wedge search.
  const nearbyCrown = !uphill && !overlappingTrunk && snapshot.obstacles.some(o => o.type === "tree"
    && distance(o, from) <= 1.5
    && (o.x - from.x) * (drive.target.x - from.x) + (o.y - from.y) * (drive.target.y - from.y) > 0);
  // A crown down the launch line can deflect into adjacent water even
  // when the preview advances. Restrict verification to a short corridor.
  const launchTree = snapshot.obstacles.some(o => {
    if (o.type !== "tree" || distance(o, from) > 4) return false;
    const projection = segmentDistance(o, from, drive.target);
    return projection.distance <= 1.2 && projection.progress > 0;
  });
  if (!uphill && !overlappingTrunk && !nearbyCrown && !launchTree) return null;
  const holeId = args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1";
  const simulate = (intent: ShotIntent, seed: number) => resolveLivePlanningShot({
    snapshot, capabilities, holeId, shotNumber: 1, from, lie: args.lie, intent, seed,
  });
  const previews = [0, 1, 2].map(i => simulate(drive, stableHash(`${capabilities.seed}:banked-tee:${i}`)));
  const bankStall = stalled(drive.previewRest) && previews.every(p =>
    (p.sharedOutcome?.collision.kind === "terrain" || p.sharedOutcome?.collision.kind === "obstacle") && stalled(p.rest));
  const deflectedPenalty = (shot: LiveShotOutcome) => shot.penaltyStrokes > 0
    && shot.sharedOutcome?.ruling.status === "penalty" && shot.sharedOutcome.ruling.penaltyKind === "penalty_area"
    && shot.sharedOutcome.collision.kind === "obstacle" && shot.sharedOutcome.collision.obstacleType === "tree"
    && distance(shot.sharedOutcome.collision.point, from) <= 4;
  const launchPenalty = !bankStall && launchTree && (previews.some(deflectedPenalty)
    || [3, 4, 5, 6, 7].some(i => deflectedPenalty(simulate(drive,
      stableHash(`${capabilities.seed}:banked-tee:${i}`)))));
  if (!bankStall && !launchPenalty) return null;

  // A diagonal wedge can find fairway before a sideways escape is needed.
  // Require the retained preview and a wider independent strike sample
  // to clear the rise; marginal low launches can otherwise hit the bank.
  const leave = distance(from, pin);
  const minimumReach = (nearbyCrown ? 18 : 36) / snapshot.yardsPerTile;
  if (leave > minimumReach * 2) {
    const profile = profileFor(capabilities, args.course, snapshot);
    const seeds = Array.from({ length: 32 }, (_, i) => stableHash(`${capabilities.seed}:rise-clear:${i}`));
    let fallback: ShotIntent | undefined;
    // Prefer a modest lateral departure for a nearby crown. Established
    // bank and trunk departures retain their original offset order.
    const sides = nearbyCrown || launchPenalty ? [0, .125, -.125, .25, -.25, .33, -.33, .42, -.42, .5, -.5, .67, -.67]
      : [.25, .5, -.33, -.25, -.42, .42, -.5, .33, -.67, .67];
    // Try the established short lane first, then two bounded longer carries.
    for (const reach of [minimumReach, minimumReach * 1.5, minimumReach * 2]) {
      for (const flightProfile of ["low", "standard", "high"] as const) {
        for (const side of sides) {
          const target = pointAt(from, pin, reach / leave, reach * side);
          if (!inBounds(args.course, target) || terrainAt(args.course, target) !== "fairway") continue;
          const wedge = recoveryCandidate({ ...args, profile, lie: "tee", sampleCount: 1,
            spec: { route: "safe", shape: "around", technique: "normal", flightProfile,
              target, club: "Pitching Wedge", key: "rise-" + side + "-" + flightProfile + "-" + reach } });
          if (wedge?.previewSeed == null) continue;
          if ([wedge.previewSeed, ...seeds.slice(0, 16)].every(seed => {
            const shot = simulate(wedge, seed);
            return !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"
              && shot.lieAfter === "fairway" && distance(shot.rest, pin) < leave - reach / 2;
          })) {
            // A low wedge can graze the rise only at the edge of dispersion.
            // Check that edge for contact without rejecting ordinary rough.
            if (seeds.slice(16).every(seed => {
              const shot = simulate(wedge, seed);
              return !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none";
            })) return wedge;
            fallback ??= wedge;
          }
        }
      }
    }
    if (fallback) return fallback;
  }
  return uphill ? pinnedEscape(drive, args, previews[0]) : null;
}

// A ball can stop inside the trunk volume. The physical resolver permits
// departure away from the wood, but an inward swing can stop at the origin.
function pinnedEscape(ordinary: ShotIntent, args: FollowUpArgs, teePreview?: LiveShotOutcome, widerCheck = false): ShotIntent | null {
  const { snapshot, from, capabilities, lie, shotNumber } = args;
  const latest = teePreview ?? args.recentOutcomes?.at(-1);
  const pin = args.hole.green;
  if (!snapshot || !pin || !usesClubShotModel(snapshot.shotModel) || !latest
    || distance(latest.rest, from) >= .1 || (lie !== "tee" && lie !== "fairway" && !recoveryLies.has(lie))) return null;
  const contact = latest.sharedOutcome?.collision;
  // A bank can pin a launch beside a trunk on any grass lie. On a penalty
  // replay the ball returns to the tee, away from the actual impact.
  const slope = contact?.kind === "terrain" && distance(latest.from, from) < .1;
  const stalled = slope || args.obstacleRecoveryContext && distance(latest.from, from) < .05;
  const realizedTree = !teePreview && contact?.kind === "obstacle" && contact.obstacleType === "tree";
  // Relief after a missed approach can leave the ball on a neighbouring tee.
  // A tree beside that tee may block even a short pitch back to the pin.
  const nearGreenTee = lie === "tee" && !teePreview && distance(from, pin) * snapshot.yardsPerTile <= 35;
  const longRoughContact = realizedTree && lie === "rough" && distance(from, pin) * snapshot.yardsPerTile > 80;
  // A drop can straddle a shrub and a tree canopy. After contact,
  // measure the exit from the shrub that physically stopped the ball.
  const struckShrub = nearGreenTee && contact?.kind === "obstacle" && contact.obstacleType === "bush"
    ? snapshot.obstacles.find(o => o.type === "bush" && overlapsGroundObstacle(from, o, o.type)) : undefined;
  const blocker = struckShrub ?? snapshot.obstacles.find(o => o.type === "tree" && (overlapsTreeTrunk(from, o) || slope && distance(from, o) <= 1.05))
    ?? (nearGreenTee ? snapshot.obstacles.filter(o => o.type === "tree" && distance(o, from) <= 3)
      .sort((a, b) => distance(a, from) - distance(b, from))[0] : undefined)
    ?? (longRoughContact ? snapshot.obstacles.filter(o => o.type === "tree" && distance(o, contact.point) <= 1.05
      && distance(o, from) <= 3).sort((a, b) => distance(a, contact.point) - distance(b, contact.point))[0] : undefined)
    ?? (stalled && contact?.kind === "obstacle"
      ? lie === "tee" ? { ...contact.point, type: contact.obstacleType }
        : snapshot.obstacles.find(o => o.type === contact.obstacleType && overlapsGroundObstacle(from, o, o.type))
          // A canopy strike can replay a rough shot from well outside the
          // trunk. Identify the struck crown from the actual contact point.
          ?? (contact.obstacleType === "tree" ? snapshot.obstacles.filter(o => o.type === "tree" && distance(o, contact.point) <= 1.05)
            .sort((a, b) => distance(a, contact.point) - distance(b, contact.point))[0] : undefined) : undefined);
  if (!blocker) return null;
  const remoteTree = lie !== "tee" && stalled && contact?.kind === "obstacle"
    && contact.obstacleType === "tree" && !overlapsTreeTrunk(from, blocker);
  const radial = { x: from.x - blocker.x, y: from.y - blocker.y };
  const inward = radial.x * (ordinary.target.x - from.x) + radial.y * (ordinary.target.y - from.y) < 0;
  // Keep a useful outward line until actual contact proves it can stall.
  // A single favorable preview must not override that evidence.
  const repeatTree = lie === "tee" && contact?.kind === "obstacle" && contact.obstacleType === "tree"
    && args.recentOutcomes?.at(-2)?.sharedOutcome?.collision.kind === "obstacle"
    && !!ordinary.previewRest && distance(ordinary.previewRest, from) < .05;
  const holeId = args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1";
  const simulate = (intent: ShotIntent, seed: number) => resolveLivePlanningShot({
    snapshot, capabilities, holeId, shotNumber, from, lie, intent, seed,
  });
  // A bank can stop a ball next to a tree without blocking a lofted
  // exit. Keep the wedge when the full flight clears both the trunk and
  // the rise across independent strikes, before trying a sideways chip.
  if (slope && ordinary.flightProfile === "high" && ordinary.previewRest
    && distance(ordinary.previewRest, pin) < distance(from, pin) - 1
    && Array.from({ length: 12 }, (_, i) => stableHash(`${capabilities.seed}:bank-clear:${i}`)).every(seed => {
      const shot = simulate(ordinary, seed);
      return !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"
        && distance(shot.rest, pin) < distance(from, pin) - 1;
    })) {
    return { ...ordinary, id: `${args.hole.id ?? "hole"}-follow-${shotNumber}-escape-over-bank`,
      facts: [...ordinary.facts.slice(0, 11), { code: "context", detail: "escape:lofted-bank-clearance" }] };
  }
  // A canopy replay may already have prompted a useful new lane. Preserve
  // that ordinary choice when independent samples all clear the obstruction.
  if (remoteTree && [0, 1, 2].every(index => {
    const next = simulate(ordinary, stableHash(`${capabilities.seed}:pin-check:${index}`));
    return next.penaltyStrokes === 0 && next.sharedOutcome?.collision.kind === "none"
      && distance(next.rest, from) >= .4;
  })) return null;
  // A moving strike can leave the ball outside the trunk, while its crown
  // still blocks the next launch. Verify that departure after actual contact.
  const blockedContact = (nearGreenTee || (realizedTree && (lie === "tee" || longRoughContact))) && [0, 1, 2].some(index => {
      const next = simulate(ordinary, stableHash(`${capabilities.seed}:pin-check:${index}`));
      return next.penaltyStrokes > 0 || next.sharedOutcome?.collision.kind === "obstacle"
        || distance(next.rest, from) < .4;
    });
  // A shot away from the first trunk can still rebound off its neighbor.
  // Change that line only when all three previews replay from the same lie.
  const trapped = !inward && !stalled && repeatTree && [0, 1, 2].every(index => {
    const next = simulate(ordinary, stableHash(`${capabilities.seed}:pin-check:${index}`));
    return next.penaltyStrokes > 0 && distance(next.rest, from) < .05;
  });
  if (!inward && !stalled && !trapped && !blockedContact) return null;
  // A glancing line may already play cleanly. Only intervene on a realized
  // stall or a stationary collision in the independent planning samples.
  if (!stalled && !trapped && !blockedContact && ![0, 1, 2].some(index => {
    const projected = simulate(ordinary, stableHash(`${capabilities.seed}:pin-check:${index}`));
    return projected.sharedOutcome?.collision.kind === "obstacle" && distance(projected.rest, from) < .05;
  })) return null;
  const outward = distance(blocker, from) > .001 ? unit(blocker, from) : unit(pin, from);
  const obstacles = snapshot.obstacles.filter(o => o.type === "tree" || o.type === "bush" || o.type === "rock");
  const profile = profileFor(capabilities, args.course, snapshot);
  // A realized tee escape must also leave a return lane. Keep this
  // bounded check separate from the pre-tee launch search.
  const teeReturn = lie === "tee" && !!contact && !teePreview && !repeatTree;
  let best: { intent: ShotIntent; cost: number; blockedReturn: number; index: number } | null = null;
  let fallback: { intent: ShotIntent; missed: number } | undefined;
  // Favor the established near exits. Only search longer lanes if none
  // survives the three independent checks (e.g. a minimum-power wedge).
  const bearings = stalled || trapped ? [-22.5, 22.5, -45, 45, 0] : [-67.5, 67.5, -45, 45, 0];
  // From just outside a trunk, an exit can squeeze past a second
  // trunk or stop against the edge of the course. Keep it in reserve
  // while trying intermediate angles for a less exposed return.
  const teeChip = longRoughContact && latest.lieBefore === "tee";
  let refine = false;
  for (let pass = 0; pass < 3; pass++) {
    // The spread check can disqualify the original exit and leave a
    // short fallback against another trunk. Try the longer bearings when
    // most previewed follow-ups from that fallback are still blocked.
    if (pass === 1 && best && !(teeReturn && best.blockedReturn > 0)
      && !(teeChip && (refine || widerCheck && best.blockedReturn >= 2))) continue;
    if (pass === 2 && (!teeChip || !refine)) break;
    const routes = pass === 0 ? bearings.map(degrees => ({ degrees, reach: .8 }))
      : (pass === 1 ? [2, 4] : [2, 3, 4]).flatMap(reach => Array.from({ length: 16 }, (_, index) =>
        ({ degrees: (index + (pass === 2 ? .5 : 0)) * 22.5, reach })));
    const options = [...routes.entries()];
    if (teeReturn && realizedTree && pass === 1 && fallback) {
      const between = [-78.75, 78.75, -56.25, 56.25, -33.75, 33.75, -11.25, 11.25, -60, 60, -30, 30, -15, 15, -75, 75];
      options.unshift(...between.map((degrees, i): [number, { degrees: number; reach: number }] =>
        [routes.length + i, { degrees, reach: .8 }]));
    }
    for (const [slot, { degrees, reach }] of options) {
      const index = pass === 2 ? slot + 32 : slot;
      const angle = degrees * Math.PI / 180;
      const direction = { x: outward.x * Math.cos(angle) - outward.y * Math.sin(angle),
        y: outward.y * Math.cos(angle) + outward.x * Math.sin(angle) };
      // The chip is unavailable on tee grass. Let the legal club selector
      // choose the shortest suitable option there and verify the full motion.
      const target = { x: from.x + direction.x * reach, y: from.y + direction.y * reach };
      if (!inBounds(args.course, target) || !playable.has(terrainAt(args.course, target))) continue;
      const intent = recoveryCandidate({ ...args, snapshot, profile, lie: lie as ShotLie,
        spec: { route: "safe", shape: "around", target, technique: "normal", flightProfile: "low",
          ...(lie === "tee" ? {} : { club: "Chip", style: "chip" as const }), key: `escape-${index}` }, sampleCount: 1 });
      if (intent?.previewSeed == null) continue;
      const samples: LiveShotOutcome[] = [];
      // Moving rough impacts can leave narrow exits between crowns and
      // penalty areas. Check a bounded wider spread after actual contact;
      // retain three samples for ranking and return-lane costs.
      const wideExit = widerCheck && teeChip && pass === 0;
      const strikeCount = wideExit ? 128 : longRoughContact ? 48 : (nearGreenTee || widerCheck) ? 16 : 3;
      let blocked = false;
      for (let sample = 0; sample < strikeCount; sample++) {
        const seed = sample === 0 ? intent.previewSeed
          : sample < 48 ? stableHash(`${capabilities.seed}:escape-check:${index}:${sample}`)
          : stableHash(`${capabilities.seed}:escape-spread:${index}:${sample - 48}`);
        const outcome = simulate(intent, seed);
        if (outcome.penaltyStrokes > 0 || (!playable.has(outcome.lieAfter) && !outcome.holed)
          || longRoughContact && outcome.lieAfter === "sand"
          // Before an actual collision, only replace a pitch back from
          // a neighbouring tee if the exit reliably gains ground.
          || nearGreenTee && !realizedTree && !struckShrub && distance(outcome.rest, pin) >= distance(from, pin)
          || outcome.sharedOutcome?.collision.kind !== "none" || distance(outcome.rest, from) < .4
          || distance(outcome.rest, blocker) - distance(from, blocker) < .6) {
          blocked = true;
          break;
        }
        if (sample < 3) samples.push(outcome);
      }
      if (blocked) continue;
      // On tee grass a minimum-power wedge can clip the next tree.
      // Keep the original safe candidate if every wider check is risky.
      let missed = 0;
      if (teeReturn && realizedTree && !nearGreenTee) {
        for (let sample = strikeCount; sample < 48; sample++) {
          const shot = simulate(intent, stableHash(`${capabilities.seed}:escape-check:${index}:${sample}`));
          if (shot.penaltyStrokes || shot.sharedOutcome?.collision.kind === "obstacle") {
            missed++;
            if (fallback && missed >= fallback.missed) break;
          }
        }
      }
      if (missed) {
        if (!fallback || missed < fallback.missed) fallback = { missed, intent: { ...intent,
          facts: [...intent.facts.slice(0, 11), { code: "context", detail: "escape:" + blocker.type + "-clearance" }] } };
        continue;
      }
      const clearance = Math.min(...samples.map((outcome) =>
        obstacles.reduce((nearest, obstacle) => Math.min(nearest, distance(outcome.rest, obstacle)), Infinity)));
      const remaining = samples.reduce((sum, outcome) => sum + distance(outcome.rest, pin), 0) / samples.length;
      // A minimum-power wedge can scatter across the bank even when its
      // previews all finish on grass. Prefer room for a small landing miss.
      const bank = lie === "tee" && samples.some(({ landing: { x, y } }) =>
        [[x - .25, y], [x + .25, y], [x, y - .25], [x, y + .25]].some(([a, b]) =>
          a < 0 || a >= snapshot.width || b < 0 || b >= snapshot.height
          || !playable.has(snapshot.tiles[Math.floor(b) * snapshot.width + Math.floor(a)])));
      // An exit needs a playable return as well as room beside the trunk.
      // Use independent follow-up evidence before committing to that lane.
      const returnedDistances: number[] = [];
      const returnBlocked = (outcome: LiveShotOutcome) => {
        if (outcome.holed || outcome.lieAfter === "green") return false;
        const next = { ...args, from: outcome.rest, lie: outcome.lieAfter, shotNumber: shotNumber + 1,
          recentOutcomes: teePreview ? [outcome] : [latest, outcome], obstacleRecoveryContext: false };
        const intent = ordinaryFollowUp(next);
        const returns = (teeReturn ? [0, 1, 2] : [0]).map(index => resolveLivePlanningShot({ ...next, snapshot, holeId, intent,
          seed: stableHash(index === 0 ? `${capabilities.seed}:return-check` : `${capabilities.seed}:return-check:${index}`) }));
        returnedDistances.push(distance(returns[0].rest, pin));
        return returns.some(returned => returned.penaltyStrokes > 0 || distance(returned.rest, outcome.rest) < .4
          || returned.sharedOutcome?.collision.kind === "obstacle");
      };
      const blockedReturn = lie === "tee" && !teePreview && !teeReturn ? 0
        : teeReturn ? Number(samples.some(returnBlocked)) : samples.filter(returnBlocked).length;
      // Moving behind the same crown is useful only if the next ordinary
      // shot clears it. Continue the wider search when near exits do not.
      if (remoteTree && blockedReturn > 0) continue;
      const afterReturn = returnedDistances.length
        ? returnedDistances.reduce((sum, leave) => sum + leave, 0) / returnedDistances.length : remaining;
      const corner = teeChip && blockedReturn === samples.length && afterReturn >= remaining - 3
        && samples.some(({ rest: { x, y } }) => Math.min(x, y, snapshot.width - x, snapshot.height - y) < 3);
      // Check the entire roll past the neighboring trunk. A clean landing
      // can still roll across the wood before bending away.
      // Preserve a clean short follow-up. Committing a full swing from
      // a tight lie or facing another blocked shot warrants the detour.
      const grazes = teeChip && reach < 1 && clearance < .7
        && (blockedReturn > 0 || afterReturn < remaining * .5) && obstacles.some(tree =>
        tree !== blocker && tree.type === "tree"
        && samples.every(shot => segmentDistance(tree, from, shot.rest).distance < .24)
        && samples.filter(shot => segmentDistance(tree, from, shot.landing).distance < .65).length > samples.length / 2);
      const cost = remaining * .6 + afterReturn * .4
        + Math.max(0, 1.2 - clearance) * 4 + (bank ? 2 : 0) + blockedReturn * 3 + (corner || grazes ? 10 : 0);
      if (!best || (teeReturn && blockedReturn !== best.blockedReturn ? blockedReturn < best.blockedReturn : cost < best.cost)) {
        refine = corner || grazes;
        best = { intent: { ...intent,
          id: `${args.hole.id ?? "hole"}-follow-${shotNumber}-escape-${index}`,
          facts: [...intent.facts.slice(0, 11), { code: "context", detail: "escape:" + blocker.type + "-clearance" }] },
          cost, blockedReturn, index };
      }
      // Stop the widened search as soon as an exit and its return clear
      // the independent strikes; near exits retain their usual ranking.
      if (teeReturn && pass > 0 && blockedReturn === 0) break;
    }
  }
  // Only probe the short, tangential departures and exits with a
  // blocked follow-up. A rare graze need not displace a good return.
  // Repeated stalls at launch or a second tree on an already blocked
  // path warrant the wider search. Preserve a playable fallback.
  if (teeChip && best && best.index < bearings.length && !widerCheck
    && (best.blockedReturn > 0 || Math.abs(bearings[best.index]) > 45)) {
    let stalls = 0;
    for (let sample = 0; sample < 80; sample++) {
      const seed = stableHash(`${capabilities.seed}:escape-spread:${best.index}:${sample}`);
      const shot = simulate(best.intent, seed);
      if (shot.sharedOutcome?.collision.kind !== "obstacle") continue;
      const stationary = distance(shot.rest, from) < .4;
      if (stationary ? ++stalls >= 3 : best.blockedReturn > 0) {
        return pinnedEscape(ordinary, args, teePreview, true) ?? best.intent;
      }
    }
  }
  // Recheck the best lane for penalties and repeated tee impacts.
  // Widen the search once and keep the original if no lane passes.
  if (best && (teeReturn || best.intent.club === "Chip") && !widerCheck && !nearGreenTee && !longRoughContact) {
    let stationary = 0;
    for (let sample = 3; sample < 16; sample++) {
      const shot = simulate(best.intent, stableHash(`${capabilities.seed}:escape-check:${best.index}:${sample}`));
      // A chip just beyond a trunk can roll into water and force the
      // same replay even when all three initial strikes cleared the tree.
      if (shot.penaltyStrokes && best.intent.club === "Chip") {
        return pinnedEscape(ordinary, args, teePreview, true) ?? best.intent;
      }
      if (teeReturn && shot.sharedOutcome?.collision.kind === "obstacle" && distance(shot.rest, from) < .05) {
        if (++stationary === 2) return pinnedEscape(ordinary, args, teePreview, true) ?? best.intent;
      }
    }
  }
  return best?.intent ?? fallback?.intent ?? null;
}

// Under a crown, full low carry can repeatedly stop in heavy grass even
// after clearing the wood. A small change of bearing can reach the nearby
// fairway without asking for a longer swing through the same canopy.
function refineTreeExitLie(args: FollowUpArgs, ordinary: ShotIntent): ShotIntent | null {
  const { snapshot, capabilities, from } = args;
  const pin = args.hole.green, latest = args.recentOutcomes?.at(-1);
  if (!snapshot || !pin || !usesClubShotModel(snapshot.shotModel)
    || !latest || latest.sharedOutcome?.collision.kind !== "obstacle"
    || latest.sharedOutcome.collision.obstacleType !== "tree" || distance(latest.rest, from) >= .1
    || !["rough", "deep_rough"].includes(args.lie) || ordinary.club !== "Chip"
    || ordinary.flightProfile !== "low" || ordinary.power < 1.08
    || !ordinary.previewRest || terrainAt(args.course, ordinary.previewRest) !== "deep_rough") return null;
  const yards = distance(from, pin) * snapshot.yardsPerTile;
  if (yards <= 40 || yards > 80) return null;
  const assess = (intent: ShotIntent, start: number, count: number) => {
    let heavy = 0, leave = 0, cost = 0, contacts = 0;
    for (let index = start; index < start + count; index++) {
      const shot = resolveLivePlanningShot({ snapshot, capabilities,
        holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1", shotNumber: args.shotNumber,
        from, lie: args.lie, intent,
        seed: (stableHash("tree-exit-lie") + Math.imul(index, 0x9e3779b9)) >>> 0 }, "individual");
      if (shot.penaltyStrokes || !shot.holed && !["green", "fairway", "rough", "deep_rough", "tee"].includes(shot.lieAfter)) return null;
      contacts += Number(shot.sharedOutcome?.collision.kind !== "none");
      heavy += Number(shot.lieAfter === "deep_rough");
      const remaining = distance(shot.rest, pin);
      leave += remaining / count;
      cost += (remaining + (shot.lieAfter === "deep_rough" ? .7 : shot.lieAfter === "rough" ? .2 : 0)) / count;
    }
    return { heavy, leave, cost, contacts };
  };
  const baseline = assess(ordinary, 0, 16);
  if (!baseline || baseline.heavy < 12) return null;
  const improves = (before: NonNullable<ReturnType<typeof assess>>, after: NonNullable<ReturnType<typeof assess>>, count: number) =>
    !after.contacts && after.heavy <= before.heavy - count / 4
    && after.leave < before.leave + .3 && after.cost < before.cost - .15;
  const dx = ordinary.target.x - from.x, dy = ordinary.target.y - from.y;
  const ranked: { intent: ShotIntent; cost: number }[] = [];
  for (const degrees of [-7.5, 7.5, -15, 15, -22.5, 22.5]) {
    const angle = degrees * Math.PI / 180;
    const target = { x: from.x + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: from.y + dy * Math.cos(angle) + dx * Math.sin(angle) };
    if (!inBounds(args.course, target) || !playable.has(terrainAt(args.course, target))) continue;
    const intent = { ...ordinary, target, previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
    const check = assess(intent, 0, 16);
    if (check && improves(baseline, check, 16)) ranked.push({ intent, cost: check.cost });
  }
  ranked.sort((a, b) => a.cost - b.cost);
  const before = ranked.length ? assess(ordinary, 16, 64) : null;
  if (!before) return null;
  const best = ranked.slice(0, 2).find(candidate => {
    const after = assess(candidate.intent, 16, 64);
    return after && improves(before, after, 64);
  });
  return best ? withSelectedPreview({ ...args, intent: { ...best.intent,
    facts: [...best.intent.facts.slice(0, 11),
      { code: "context", detail: "escape:tree-exit-lie; independent-strikes:80" }] } }) : null;
}

// A sideways departure can also leave an open short approach aimed at a
// rounded fringe point. Compare physical rollout at the green interior
// before spending another stroke off the surface.
function escapedShortApproach(ordinary: ShotIntent, args: FollowUpArgs): ShotIntent | null {
  const { snapshot, capabilities, from } = args;
  const pin = args.hole.green;
  if (!snapshot || !pin || !["Chip", "Sand Wedge", "Pitching Wedge", "Lob Wedge"].includes(ordinary.club)
    || !["rough", "fairway", "deep_rough"].includes(args.lie)) return null;
  const yards = distance(from, pin) * snapshot.yardsPerTile;
  if (yards <= 20 || yards > 75) return null;
  if (args.lie === "deep_rough") return escapedHeavyApproach(ordinary, args);
  const assess = (intent: ShotIntent, start: number, count: number) => {
    let greens = 0, leave = 0;
    for (let index = start; index < start + count; index++) {
      const shot = resolveLivePlanningShot({ snapshot, capabilities,
        holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1", shotNumber: args.shotNumber,
        from, lie: args.lie, intent, seed: stableHash(`escaped-chip-approach:${index}`) });
      if (shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none"
        || !shot.holed && !playable.has(shot.lieAfter) || shot.lieAfter === "sand") return null;
      greens += Number(shot.holed || shot.lieAfter === "green");
      leave += distance(shot.rest, pin) / count;
    }
    return { greens, leave };
  };
  const baseline = assess(ordinary, 0, 12);
  if (!baseline || baseline.greens >= 10) return null;
  const target = { x: Math.floor(pin.x) + .5, y: Math.floor(pin.y) + .5 };
  if (!inBounds(args.course, target) || terrainAt(args.course, target) !== "green") return null;
  const improves = (before: NonNullable<ReturnType<typeof assess>>, after: NonNullable<ReturnType<typeof assess>>, gain: number) =>
    after.greens >= before.greens + gain && after.leave < before.leave + .5;
  const candidates: { intent: ShotIntent; greens: number; leave: number }[] = [];
  // Keep the established club and trajectory, and compare four efforts
  // toward an interior aim. This also repairs a partial wedge whose
  // integer aim sits beyond the green after a clear tree departure.
  for (const factor of [.75, .85, .95, 1]) {
    const intent: ShotIntent = { ...ordinary, target, power: clamp(ordinary.power * factor, .25, 1.15),
      previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
    const check = assess(intent, 0, 12);
    if (check && improves(baseline, check, 3)) candidates.push({ intent, ...check });
  }
  candidates.sort((a, b) => b.greens - a.greens || a.leave - b.leave);
  if (!candidates.length) return null;
  const before = assess(ordinary, 12, 24);
  if (!before) return null;
  const best = candidates.slice(0, 2).find(candidate => {
    const after = assess(candidate.intent, 12, 24);
    return after && improves(before, after, 4) && !!assess(candidate.intent, 36, 48);
  });
  return best ? withSelectedPreview({ ...args, intent: { ...best.intent,
    facts: [...best.intent.facts.slice(0, 11),
      { code: "context", detail: "escape:tree-return-rollout; independent-strikes:84" }] } }) : null;
}

// A clean tree departure can stop in heavy grass. Compare a few softer
// interior landings before repeating its low chip, using real cup capture.
function escapedHeavyApproach(ordinary: ShotIntent, args: FollowUpArgs): ShotIntent | null {
  const { snapshot, from, capabilities } = args;
  const pin = args.hole.green;
  if (!snapshot || !pin || ordinary.club !== "Chip" || ordinary.flightProfile === "high") return null;
  const assess = (intent: ShotIntent, start: number, count: number) => {
    let greens = 0, leave = 0;
    for (let index = start; index < start + count; index++) {
      const shot = resolveLivePlanningShot({ snapshot, capabilities,
        holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1", shotNumber: args.shotNumber,
        from, lie: args.lie, intent,
        seed: (stableHash("escaped-heavy-approach") + Math.imul(index, 0x9e3779b9)) >>> 0 }, "individual");
      if (shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none"
        || !shot.holed && (!playable.has(shot.lieAfter) || shot.lieAfter === "sand")) return null;
      greens += Number(shot.holed || shot.lieAfter === "green");
      leave += distance(shot.rest, pin) / count;
    }
    return { greens, leave };
  };
  const baseline = assess(ordinary, 0, 24);
  if (!baseline) return null;
  const improves = (before: { greens: number; leave: number }, after: { greens: number; leave: number }) =>
    after.greens >= before.greens && after.leave < before.leave - .05;
  const center = { x: Math.floor(pin.x) + .5, y: Math.floor(pin.y) + .5 };
  const nearPin = Math.abs(from.x - pin.x) > Math.abs(from.y - pin.y)
    ? { ...center, x: (center.x + pin.x) / 2 } : { ...center, y: (center.y + pin.y) / 2 };
  const candidates: { intent: ShotIntent; greens: number; leave: number }[] = [];
  for (const target of [center, nearPin]) {
    if (!inBounds(args.course, target) || terrainAt(args.course, target) !== "green") continue;
    for (const factor of [1.3, 1.4]) {
      const power = ordinary.power * factor;
      if (power > 1.15) continue;
      const intent: ShotIntent = { ...ordinary, target, flightProfile: "high", style: "straight_run", power,
        previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
      const check = assess(intent, 0, 24);
      if (check && check.greens >= baseline.greens - 2 && check.leave < baseline.leave - .05) candidates.push({ intent, ...check });
    }
  }
  candidates.sort((a, b) => b.greens - a.greens || a.leave - b.leave);
  const before = candidates.length ? assess(ordinary, 24, 48) : null;
  if (!before) return null;
  const finalists = candidates.slice(0, 2).flatMap(candidate => {
    const check = assess(candidate.intent, 24, 48);
    return check && improves(before, check) ? [{ ...candidate, ...check }] : [];
  });
  finalists.sort((a, b) => b.greens - a.greens || a.leave - b.leave);
  const best = finalists[0];
  return best ? withSelectedPreview({ ...args, intent: { ...best.intent,
    facts: [...best.intent.facts.slice(0, 11),
      { code: "context", detail: "escape:heavy-tree-return; independent-strikes:72" }] } }) : null;
}

// A clear escape can leave the next launch beside a crown, and a long
// follow-up can cross another tree farther down the hole. Check physical
// strikes only when the realized escape or the planned corridor warrants it.
function escapedTreeReturn(ordinary: ShotIntent, args: FollowUpArgs): ShotIntent | null {
  const { snapshot, from, capabilities } = args;
  const pin = args.hole.green;
  const latest = args.recentOutcomes?.at(-1);
  const prior = args.recentOutcomes?.at(-2);
  if (!snapshot || !pin || !usesClubShotModel(snapshot.shotModel) || !latest
    || distance(latest.rest, from) >= .1 || args.lie === "green"
    || !playable.has(args.lie)) return null;
  // A clean departure from rough still needs a return lane past the crown.
  const escaped = !!prior && prior.sharedOutcome?.collision.kind === "obstacle"
    && prior.sharedOutcome.collision.obstacleType === "tree"
    && latest.sharedOutcome?.collision.kind === "none" && !latest.penaltyStrokes
    && distance(latest.from, from) >= .4 && distance(latest.from, prior.rest) < .1;
  // Tee grass remains an ordinary drive unless a realized tree escape placed the ball here.
  if (args.lie === "tee" && !escaped) return null;
  const yards = distance(from, pin) * snapshot.yardsPerTile;
  // A lone clean recovery in a partial history cannot tell us whether
  // the golfer is returning from a tee strike or taking a normal approach.
  const roughReturn = args.lie === "rough" && (args.shotNumber === 1 || !!prior)
    && latest.sharedOutcome?.collision.kind === "none"
    && !latest.penaltyStrokes;
  // A long iron can drift into the far edge of a grove even when the
  // centerline misses every crown. Only sample the wider corridor on
  // full fairway shots, then require real contact in independent flights.
  const longFairway = args.lie === "fairway" && distance(from, ordinary.target) * snapshot.yardsPerTile > 80;
  const treeCorridor = (args.lie === "fairway" || roughReturn) && yards > 80
    && snapshot.obstacles.some(tree => tree.type === "tree"
      && ((roughReturn && distance(tree, from) < 2.5)
        || segmentDistance(tree, from, ordinary.target).distance < (longFairway ? 2.5 : 1.1)));
  const teeImpact = yards > 150 && latest.lieBefore === "tee"
    && latest.sharedOutcome?.collision.kind === "obstacle"
    && latest.sharedOutcome.collision.obstacleType === "tree";
  const recentTree = (args.lie === "rough" || args.lie === "fairway") && yards > 80 && latest.sharedOutcome?.collision.kind === "obstacle"
    && latest.sharedOutcome.collision.obstacleType === "tree";
  // A clipped approach has a different exit than a blocked drive or a
  // chip already played to escape. Keep their existing recovery plans.
  const clippedApproach = args.lie === "deep_rough" && yards <= SHORT_GAME_CUP_WINDOW_YARDS
    && latest.lieBefore !== "tee" && latest.club !== "Chip"
    && latest.sharedOutcome?.collision.kind === "obstacle" && latest.sharedOutcome.collision.obstacleType === "tree";
  if (!escaped && !treeCorridor && !teeImpact && !recentTree && !clippedApproach) return null;
  const holeId = args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1";
  // Test a small strike set before searching. Long fairway flights cross
  // more crowns and spread farther, so their replacement must also survive
  // a wider bounded sample; near exits retain the established twelve checks.
  const seeds = Array.from({ length: 12 }, (_, i) => stableHash(`${capabilities.seed}:tree-return:${i}`));
  const simulate = (intent: ShotIntent, seed: number) => resolveLivePlanningShot({
    snapshot, capabilities, holeId, shotNumber: args.shotNumber, from, lie: args.lie, intent, seed,
  });
  // Confirmed escapes warrant a wider contact probe, while alternatives
  // retain their established screening budget before finalist validation.
  const probes = escaped ? [...seeds, ...Array.from({ length: 12 }, (_, i) =>
    stableHash(`${capabilities.seed}:tree-return:${i + 12}`))] : seeds;
  // Short departures near trunks need seeds spread across the full strike range.
  if (escaped && args.lie === "rough" && yards > 80 && ordinary.club === "Chip") probes.push(...Array.from({ length: 64 }, (_, i) =>
    (stableHash(`${capabilities.seed}:tree-return-spread`) + Math.imul(i, 0x9e3779b9)) >>> 0));
  const outcomes = probes.map(seed => simulate(ordinary, seed));
  const contact = (shot: LiveShotOutcome) => shot.sharedOutcome?.collision.kind === "obstacle";
  const contacts = outcomes.filter(contact).length;
  if (escaped && !contacts) return escapedShortApproach(ordinary, args);
  // Isolated clips in the wider sample matter most when trying to carry
  // back from rough. Preserve the usual chip and open fairway lines.
  if (!contacts || (contacts < 3 && (args.lie !== "rough" || ordinary.club === "Chip")
    && !outcomes.slice(0, seeds.length).some(contact))) return null;
  // An isolated clip should not turn a reliable fairway chip into another
  // sideways escape. Require progress as well as a good lie on every other swing.
  const leave = distance(from, pin);
  if (ordinary.club === "Chip" && outcomes.filter(shot => !shot.penaltyStrokes
    && shot.sharedOutcome?.collision.kind === "none" && shot.lieAfter === "fairway"
    && distance(shot.rest, pin) < leave - 1).length >= outcomes.length - 1) return null;
  const profile = profileFor(capabilities, args.course, snapshot);
  const candidates = generateRecoveryCandidates({ ...args, sampleCount: 1 });
  const addLoftedLane = (reach: number, offset: number) => {
    const target = pointAt(from, pin, reach, offset);
    if (!inBounds(args.course, target) || !playable.has(terrainAt(args.course, target))) return;
    for (const flightProfile of ["high", "standard"] as const) {
      const option = recoveryCandidate({ ...args, snapshot, profile, lie: args.lie as ShotLie, sampleCount: 1,
        spec: { route: "safe", shape: "over", technique: "normal", flightProfile, target,
          key: `tree-return-${reach}-${offset}-${flightProfile}` } });
      if (option) candidates.push(option);
    }
  };
  // Keep the established lane order before considering wider departures.
  for (const reach of escaped ? [1, .65, .4] : [1, .65]) {
    for (const offset of [0, -1.5, 1.5, -3, 3]) addLoftedLane(reach, offset);
  }
  const addSideLane = (reach: number, index: number) => {
    const angle = index * Math.PI / 8;
    const target = { x: from.x + Math.cos(angle) * reach, y: from.y + Math.sin(angle) * reach };
    if (!inBounds(args.course, target) || !playable.has(terrainAt(args.course, target))) return;
    const option = recoveryCandidate({ ...args, snapshot, profile, lie: args.lie as ShotLie, sampleCount: 1,
      spec: { route: "safe", shape: "around", technique: "normal", flightProfile: "low", target,
        ...(args.lie === "tee" ? {} : { club: "Chip", style: "chip" as const }), key: `tree-return-side-${reach}-${index}` } });
    if (option) candidates.push(option);
  };
  for (const reach of [2, 4]) {
    for (let index = 0; index < 16; index++) addSideLane(reach, index);
  }
  // A short punch can hit the same trunk even after a promising preview.
  // Sample both sides relative to the flag as well as the fixed compass
  // bearings, so a clear diagonal can still make progress toward the green.
  if (clippedApproach) {
    const pinBearing = Math.atan2(pin.y - from.y, pin.x - from.x) / (Math.PI / 8);
    for (const offset of [-1, 1, -1.5, 1.5, -2, 2]) {
      addSideLane(Math.min(leave, 4), pinBearing + offset);
      addSideLane(Math.min(leave * .65, 2), pinBearing + offset);
    }
  }
  const ranked: { intent: ShotIntent; cost: number }[] = [];
  const trees = snapshot.obstacles.filter(o => o.type === "tree");
  const clearance = (point: Point) => trees
    .reduce((nearest, tree) => Math.min(nearest, distance(point, tree)), Infinity);
  const initialClearance = clearance(from);
  // A longer alternative that clears the trees can reach greenside
  // bunkers. Prefer a safe lay-up over trading one hazard for another.
  const safeLie = (shot: LiveShotOutcome) => shot.holed
    || (playable.has(shot.lieAfter) && (!longFairway || shot.lieAfter !== "sand"));
  const screen = (options: ShotIntent[]) => {
    for (const intent of options) {
      const checks = intent.previewSeed == null ? seeds : [...seeds, intent.previewSeed];
      const samples: LiveShotOutcome[] = [];
      for (const seed of checks) {
        const outcome = simulate(intent, seed);
        if (outcome.penaltyStrokes || outcome.sharedOutcome?.collision.kind !== "none"
          || !safeLie(outcome)
          || !outcome.holed && outcome.lieAfter !== "green" && (distance(outcome.rest, from) < .6
            || distance(outcome.rest, pin) >= leave - .4 && (distance(outcome.rest, pin) > leave + 3
              || clearance(outcome.rest) < initialClearance + .6))) break;
        samples.push(outcome);
      }
      if (samples.length !== checks.length) continue;
      // A few extra tiles on grass beat escaping one hazard straight into another.
      const cost = samples.reduce((sum, outcome) => {
        const lieCost = outcome.lieAfter === "sand" ? 6 : 1 - lieQuality(outcome.lieAfter);
        return sum + distance(outcome.rest, pin) + (outcome.lieAfter === "green" || outcome.holed ? 0 : lieCost);
      }, 0) / samples.length;
      ranked.push({ intent, cost });
    }
  };
  screen(candidates);
  ranked.sort((a, b) => a.cost - b.cost);
  const legacyBest = ranked[0];
  // Preserve an established clear lane before exploring extra geometry.
  // A realized tee or fairway impact warrants the same finalist validation
  // as a return from an escape; a small screening set can miss a crown.
  // Two clean chips can still leave the next long takeoff under a crown.
  const chipReturn = roughReturn && prior?.club === "Chip" && latest.club === "Chip"
    && prior.sharedOutcome?.collision.kind === "none" && legacyBest?.intent.club !== "Chip";
  const verifyReturn = clippedApproach || escaped || teeImpact || chipReturn || recentTree && args.lie === "fairway";
  // Rough tee contacts need a wider spread before committing to a long carry.
  const clear = ({ intent }: { intent: ShotIntent }) =>
    Array.from({ length: (teeImpact || chipReturn) && args.lie === "rough" ? 84 : 52 }, (_, i) => stableHash(`${capabilities.seed}:tree-return:${i + 12}`))
      .every(seed => {
        const shot = simulate(intent, seed);
        return !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"
          && safeLie(shot) && distance(shot.rest, from) >= .6;
      });
  // A sideways chip can cost an extra tile and still clear the bunker beyond the tree.
  const allowance = escaped && legacyBest?.intent.club === "Chip" ? 7 : 6;
  const legacy = !verifyReturn && (!treeCorridor || roughReturn) ? legacyBest : ranked.slice(0, 4).find(candidate =>
    (!(escaped || chipReturn) || candidate.cost < ranked[0].cost + allowance) && clear(candidate));
  let best = legacy;
  // If the whole return corridor is blocked, keep a safe chip in reserve
  // while checking for a wider carry out of the grove.
  if (verifyReturn && (!best || escaped && contacts === outcomes.length && best.intent.club === "Chip")) {
    const screenedCount = candidates.length;
    for (const reach of [1, .8, .65, .4]) {
      for (const offset of reach === .8 ? [0, -1.5, 1.5, -3, 3, -4.5, 4.5] : [-4.5, 4.5]) {
        addLoftedLane(reach, offset);
      }
    }
    // After a short escape, try wider angles only if most ordinary
    // strikes still hit an obstacle and the first lanes failed validation.
    if (escaped && contacts >= outcomes.length / 2) {
      for (const reach of [.65, .4]) {
        for (const offset of [-6, 6, -8, 8]) addLoftedLane(reach, offset);
      }
    }
    // Probe the gaps between the original bearings only for trapped
    // returns. A safe short shot can be preferable to a blocked wedge.
    for (let index = 0; index < 16; index++) {
      addSideLane(6, index);
      if (!legacyBest) {
        addSideLane(2, index + .5);
        addSideLane(4, index + .5);
        if (contacts >= outcomes.length / 2) addSideLane(8, index + .5);
      }
    }
    screen(candidates.slice(screenedCount));
    ranked.sort((a, b) => a.cost - b.cost);
    const trapped = !legacyBest && contacts >= outcomes.length / 2;
    // An ambitious new carry can fail validation. Its projected distance
    // must not exclude a clear route comparable to the original fallback.
    const reference = escaped && legacyBest ? legacyBest : ranked[0];
    best = ranked.slice(0, 8).find(candidate =>
      (candidate.cost < reference.cost + allowance || trapped && candidate.cost < leave - .4)
      && clear(candidate)) ?? best ?? legacyBest;
  }
  return best ? { ...best.intent, facts: [...best.intent.facts.slice(0, 11),
    { code: "context", detail: "escape:tree-return-clearance" }] } : null;
}

// Beside a bunker, a chip from rough can roll straight into the same
// hazard. Compare alternative lies only if independent shots find sand.
function bunkerReturn(args: FollowUpArgs, selected: ShotIntent): ShotIntent | null {
  const { snapshot, course, from, capabilities } = args;
  const target = args.hole.green;
  const rough = args.lie === "rough" || args.lie === "deep_rough";
  if (!target || (!rough && args.lie !== "sand") || !snapshot || !usesClubShotModel(snapshot.shotModel)
    || args.obstacleRecoveryContext || distance(from, target) * snapshot.yardsPerTile > 15
    || !selected.previewRest
    || routeObstacle(course, from, target)) return null;
  if (rough && terrainAt(course, selected.previewRest) !== "sand"
    && !sandBesidePin(snapshot, target)) return null;
  const profile = profileFor(capabilities, course, snapshot);
  const seeds = Array.from({ length: 12 }, (_, i) => stableHash(`${capabilities.seed}:bunker-return:${i}`));
  const holeId = args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1";
  const assess = (intent: ShotIntent, ceiling = Infinity) => {
    let misses = 0, cost = 0, sand = 0;
    for (const seed of seeds) {
      const result = resolveLivePlanningShot({ snapshot, capabilities, holeId, shotNumber: args.shotNumber,
        from, lie: args.lie, intent, seed });
      const clear = !result.penaltyStrokes && result.sharedOutcome?.collision.kind === "none";
      if (result.lieAfter === "sand") sand++;
      const holds = clear && (result.holed || result.lieAfter === "green");
      misses += Number(!holds);
      cost += (holds ? 0 : result.lieAfter === "sand" ? 4 : 2)
        + (clear ? 0 : 3) + result.penaltyStrokes * 8
        + Math.min(10, distance(result.rest, target) * snapshot.yardsPerTile) / 20;
      if (misses > 0 && cost >= ceiling) break;
    }
    return { misses, cost, sand };
  };
  // An all-or-nothing gate can reject every lane on a small green, leaving
  // the first fortunate three-strike sample in charge. Compare the whole
  // independent spread so a reliable exit survives an occasional fringe miss.
  let best = { intent: selected, ...assess(selected) };
  if (best.misses === 0 || (rough && best.sand === 0)) return null;
  // Keep the minimum-power search first. Quarter-cell aims and a little
  // more carry cover a sidehill return whose bank falls between those
  // coarse directions; every candidate still has to clear the actual face.
  for (const power of [.25, .35, .5]) for (const flightProfile of ["high", "low"] as const) {
    const style = flightProfile === "high" ? "straight_run" : "chip";
    const offsets = power === .25 ? [0, -.5, .5, -.25, .25, -.75, .75] : [0, -.5, .5, -.25, .25];
    for (const dx of offsets) for (const dy of offsets) {
      const aim = { x: target.x + dx, y: target.y + dy };
      if (!inBounds(course, aim) || !playable.has(terrainAt(course, aim)) || routeObstacle(course, from, aim)) continue;
      const option = evaluateIntent({ ...args, kind: "recovery", profile }, from, aim, { name: "Chip", power }, "normal");
      const intent: ShotIntent = { ...option, id: `${holeId}-follow-${args.shotNumber}-chip`, style, flightProfile };
      const result = assess(intent, best.cost);
      if (result.misses === 0) return withSelectedPreview({ ...args, intent });
      if (result.cost < best.cost) best = { intent, ...result };
    }
  }
  return best.intent !== selected ? withSelectedPreview({ ...args, intent: best.intent }) : null;
}

// A clear sideways chip can still exchange a tree lie for a bunker.
// Check the selected exit against independent strikes before accepting it.
function roughSandAvoidance(args: FollowUpArgs, selected: ShotIntent): ShotIntent | null {
  const { snapshot, capabilities, course, from } = args;
  const pin = args.hole.green;
  if (!snapshot || !usesClubShotModel(snapshot.shotModel) || !pin
    || !["rough", "deep_rough"].includes(args.lie)
    || !selected.previewRest) return null;
  if (selected.club !== "Chip") return roughCarrySandAvoidance(args, selected);
  const rest = selected.previewRest;
  let nearSand = false;
  for (let y = Math.floor(rest.y) - 1; y <= Math.floor(rest.y) + 1; y++) {
    for (let x = Math.floor(rest.x) - 1; x <= Math.floor(rest.x) + 1; x++) {
      if (inBounds(course, { x, y }) && terrainAt(course, { x, y }) === "sand") nearSand = true;
    }
  }
  if (!nearSand) return null;
  const holeId = args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1";
  const seeds = Array.from({ length: 12 }, (_, i) => stableHash(`${capabilities.seed}:rough-sand:${i}`));
  const simulate = (intent: ShotIntent, seed: number) => resolveLivePlanningShot({
    snapshot, capabilities, holeId, shotNumber: args.shotNumber, from, lie: args.lie, intent, seed,
  });
  const baseline = seeds.map(seed => simulate(selected, seed));
  if (!baseline.some(shot => shot.lieAfter === "sand")) return null;
  const leave = distance(from, pin);
  const trees = snapshot.obstacles.filter(tree => tree.type === "tree");
  const clearance = (p: Point) => trees.reduce((value, tree) => Math.min(value, distance(p, tree)), 8);
  const initialClearance = clearance(from);
  const profile = profileFor(capabilities, course, snapshot);
  const candidates: ShotIntent[] = [];
  for (const reach of [2, 4, 6]) for (let index = 0; index < 16; index++) {
    const angle = index * Math.PI / 8;
    const target = { x: from.x + Math.cos(angle) * reach, y: from.y + Math.sin(angle) * reach };
    if (!inBounds(course, target) || !["fairway", "green", "rough"].includes(terrainAt(course, target))
      || distance(target, pin) > leave + 3) continue;
    for (const flightProfile of ["low", "high"] as const) {
      const option = recoveryCandidate({ ...args, snapshot, profile, lie: args.lie as ShotLie, sampleCount: 1,
        spec: { route: "safe", shape: "around", technique: "normal", flightProfile, target,
          club: "Chip", style: flightProfile === "high" ? "straight_run" : "chip",
          key: `rough-sand-${reach}-${index}-${flightProfile}` } });
      if (option) candidates.push(option);
    }
  }
  const ranked: { intent: ShotIntent; cost: number }[] = [];
  for (const intent of candidates) {
    let cost = 0, safe = true;
    const checks = intent.previewSeed == null ? seeds : [...seeds, intent.previewSeed];
    for (const seed of checks) {
      const shot = simulate(intent, seed);
      if (shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none"
        || !["fairway", "green", "rough", "tee"].includes(shot.lieAfter)
        || distance(shot.rest, from) < .8 || distance(shot.rest, pin) > leave + 3
        || distance(shot.rest, pin) >= leave - .4 && clearance(shot.rest) < initialClearance + .7) {
        safe = false; break;
      }
      cost += distance(shot.rest, pin) + (shot.lieAfter === "rough" ? 3 : 0) + Math.max(0, 2 - clearance(shot.rest));
    }
    if (safe) ranked.push({ intent, cost: cost / checks.length });
  }
  ranked.sort((a, b) => a.cost - b.cost);
  // Preserve trunk clearance when avoiding the bunker beyond an escape.
  // Screen cheaply, then verify only the leading alternatives on a new spread.
  const verifyExit = args.recentOutcomes?.at(-2)?.sharedOutcome?.collision.kind === "obstacle";
  const best = !verifyExit ? ranked[0] : ranked.slice(0, 4).find(({ intent }) => {
    for (let i = 0; i < 64; i++) {
      const seed = stableHash(`${capabilities.seed}:rough-sand-clear:${i}`);
      const shot = simulate(intent, seed);
      if (shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none"
        || !["fairway", "green", "rough", "tee"].includes(shot.lieAfter)
        || distance(shot.rest, from) < .8) return false;
    }
    return true;
  });
  return best ? { ...best.intent, facts: [...best.intent.facts.slice(0, 11),
    { code: "context", detail: `escape:rough-sand-avoidance; independent-strikes:${verifyExit ? 76 : 12}` }] } : null;
}

// Full carries need landing variations that preserve their useful advance.
function roughCarrySandAvoidance(args: FollowUpArgs, selected: ShotIntent): ShotIntent | null {
  const { snapshot, capabilities, course, from } = args;
  const pin = args.hole.green;
  if (!snapshot || !usesClubShotModel(snapshot.shotModel) || !pin
    || !["rough", "deep_rough"].includes(args.lie) || selected.club === "Chip"
    || !selected.previewRest) return null;
  const sandMargin = (point: Point, radius: number) => {
    for (let y = Math.floor(point.y - radius); y <= Math.floor(point.y + radius); y++) {
      for (let x = Math.floor(point.x - radius); x <= Math.floor(point.x + radius); x++) {
        if (inBounds(course, { x, y }) && terrainAt(course, { x, y }) === "sand") return true;
      }
    }
    return false;
  };
  // The nominal preview can miss a bank encountered by the wider spread,
  // especially when a departure from rough clips a neighbouring green.
  if (![from, selected.previewRest, selected.target].some(point => sandMargin(point, 2))) return null;
  const holeId = args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1";
  const seeds = Array.from({ length: 48 }, (_, i) => stableHash(`${capabilities.seed}:rough-sand:${i}`));
  const simulate = (intent: ShotIntent, seed: number) => resolveLivePlanningShot({
    snapshot, capabilities, holeId, shotNumber: args.shotNumber, from, lie: args.lie, intent, seed,
  });
  const baseline = seeds.map(seed => simulate(selected, seed));
  if (!baseline.some(shot => shot.lieAfter === "sand")) return null;
  const leave = distance(from, pin);
  const trees = snapshot.obstacles.filter(tree => tree.type === "tree");
  const clearance = (p: Point) => trees.reduce((value, tree) => Math.min(value, distance(p, tree)), 8);
  const initialClearance = clearance(from);
  const candidates: ShotIntent[] = [];
  // Vary aim and effort together to move the landing footprint off sand.
  const direction = unit(from, selected.target);
  for (const offset of [-4, -2, -1, 0, 1, 2, 4]) for (const scale of [.8, .9, .95, 1, 1.05]) {
    const target = { x: selected.target.x - direction.y * offset, y: selected.target.y + direction.x * offset };
    if (!inBounds(course, target) || !playable.has(terrainAt(course, target))) continue;
    const intent = { ...selected, target, power: clamp(selected.power * scale, .25, 1),
      previewSeed: undefined, previewLanding: undefined, previewRest: undefined,
      id: `${selected.id}-bunker-${offset}-${scale}` };
    candidates.push(withSelectedPreview({ ...args, intent }));
  }
  const baselineLeave = baseline.reduce((sum, shot) => sum + distance(shot.rest, pin), 0) / baseline.length;
  let best = { intent: selected, cost: Infinity };
  const consider = (intent: ShotIntent) => {
    let cost = 0, remaining = 0, safe = true;
    const checks = intent.previewSeed == null ? seeds : [...seeds, intent.previewSeed];
    for (const seed of checks) {
      const shot = simulate(intent, seed);
      if (shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none"
        || !["fairway", "green", "rough", "tee"].includes(shot.lieAfter)
        || distance(shot.rest, from) < .8 || distance(shot.rest, pin) > leave + 3
        || distance(shot.rest, pin) >= leave - .4 && clearance(shot.rest) < initialClearance + .7) {
        safe = false; break;
      }
      remaining += distance(shot.rest, pin);
      cost += distance(shot.rest, pin) + (shot.lieAfter === "rough" ? 3 : 0) + Math.max(0, 2 - clearance(shot.rest));
    }
    const retainsAdvance = remaining / checks.length <= baselineLeave + Math.max(.5, (leave - baselineLeave) * .1);
    if (safe && retainsAdvance && cost / checks.length < best.cost) {
      best = { intent, cost: cost / checks.length };
    }
  };
  for (const intent of candidates) consider(intent);
  // A coarse safe carry can stop well short of the green. Refine that
  // landing boundary with independent strikes before accepting the extra chip.
  const coarse = best.intent;
  if (coarse !== selected) {
    const line = unit(from, coarse.target);
    for (const offset of [-.5, 0, .5]) for (const scale of [.975, 1.025, 1.05]) {
      const target = { x: coarse.target.x - line.y * offset, y: coarse.target.y + line.x * offset };
      if (!inBounds(course, target) || !playable.has(terrainAt(course, target))) continue;
      const intent = { ...coarse, target, power: clamp(coarse.power * scale, .25, 1),
        previewSeed: undefined, previewLanding: undefined, previewRest: undefined,
        id: `${coarse.id}-refine-${offset}-${scale}` };
      consider(withSelectedPreview({ ...args, intent }));
    }
  }
  return best.intent !== selected ? { ...best.intent, facts: [...best.intent.facts.slice(0, 11),
    { code: "context", detail: "escape:rough-carry-sand-avoidance; independent-strikes:48" }] } : null;
}

// Refine a clear fairway chip without guessing the next strike. Compare
// landing and effort adjustments against an independent spread.
function refineFairwayTouch(args: FollowUpArgs, ordinary: ShotIntent): ShotIntent | null {
  const { snapshot, capabilities, from } = args;
  const pin = args.hole.green;
  if (!snapshot || !usesClubShotModel(snapshot.shotModel) || !pin || args.lie !== "fairway"
    || ordinary.club !== "Chip"
    || distance(from, pin) * snapshot.yardsPerTile > 40 || args.obstacleRecoveryContext
    || !sandBesidePin(snapshot, pin) || routeObstacle(args.course, from, pin) || !ordinary.previewRest
    || args.recentOutcomes?.at(-1)?.sharedOutcome?.collision.kind !== "none") return null;
  const seeds = Array.from({ length: 24 }, (_, i) => stableHash(`${capabilities.seed}:fairway-touch:${i}`));
  const assess = (intent: ShotIntent, requireSafe: boolean, ceiling = Infinity) => {
    let greens = 0, cost = 0, safeShots = 0, sandShots = 0;
    const meanRest = { x: 0, y: 0 };
    for (const seed of seeds) {
      const shot = resolveLivePlanningShot({ snapshot, capabilities, holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1",
        shotNumber: args.shotNumber, from, lie: args.lie, intent, seed });
      const safe = !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"
        && (shot.holed || shot.lieAfter === "green" || shot.lieAfter === "fairway");
      if (requireSafe && !safe) return null;
      safeShots += Number(safe);
      sandShots += Number(shot.lieAfter === "sand");
      meanRest.x += shot.rest.x / seeds.length;
      meanRest.y += shot.rest.y / seeds.length;
      const green = shot.holed || shot.lieAfter === "green";
      greens += Number(green);
      cost += distance(shot.rest, pin) * snapshot.yardsPerTile + (green ? 0 : 3) + (safe ? 0 : 12);
      if (cost >= ceiling * seeds.length) return null;
    }
    return { greens, safeShots, sandShots, meanRest, cost: cost / seeds.length };
  };
  const baseline = assess(ordinary, false)!;
  let best = { intent: ordinary, ...baseline };
  // A longer fairway chip can have a clear flight while its normal rollout
  // consistently crosses the green into sand. Correct the mean carry and
  // bearing, then compare a small independent spread around that correction.
  const longerChip = distance(from, pin) * snapshot.yardsPerTile > 12;
  if (longerChip || capabilities.shortGame < 70) {
    if (baseline.safeShots === seeds.length) return null;
    // Longer chips can already have fewer than four misses in this spread.
    // Require half the remaining misses to improve, retaining the apron gate.
    const requiredSafetyGain = longerChip ? Math.min(4, Math.ceil((seeds.length - baseline.safeShots) / 2)) : 4;
    const center = { x: Math.floor(pin.x) + .5, y: Math.floor(pin.y) + .5 };
    const line = unit(from, center);
    const power = ordinary.power * distance(from, center) / Math.max(.1, distance(from, baseline.meanRest));
    const corrected = { x: ordinary.target.x + center.x - baseline.meanRest.x,
      y: ordinary.target.y + center.y - baseline.meanRest.y };
    for (const effort of [1, .9, 1.1, .8]) for (const side of [0, -.5, .5, -1, 1]) {
      const target = { x: corrected.x - line.y * side, y: corrected.y + line.x * side };
      if (!inBounds(args.course, target) || routeObstacle(args.course, from, target)) continue;
      const candidate = { ...ordinary, target, power: clamp(power * effort, .25, 1.08),
        previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
      const assessment = assess(candidate, false, best.cost - .1);
      if (assessment && assessment.safeShots >= baseline.safeShots + requiredSafetyGain && assessment.greens >= baseline.greens
        && assessment.cost < best.cost - .1) best = { intent: candidate, ...assessment };
    }
    return best.intent === ordinary ? null : withSelectedPreview({ ...args,
      intent: { ...best.intent, facts: [...best.intent.facts.slice(0, 11),
        { code: "context", detail: "short-game:fairway-touch; independent-strikes:24" }] } });
  }
  // A minimum-effort sidehill chip can repeatedly miss sideways into sand.
  // Open a small lateral search only when a substantial independent sample finds it.
  if (baseline.sandShots >= seeds.length / 3 && ordinary.power <= .35
    && ordinary.shotSlope?.sidehill === "ball_below_feet") {
    const line = unit(from, ordinary.target);
    const verifySeeds = Array.from({ length: 32 }, (_, i) => stableHash(`${capabilities.seed}:fairway-bank-touch:${i}`));
    const verify = (intent: ShotIntent) => verifySeeds.map(seed => resolveLivePlanningShot({ snapshot, capabilities,
      holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1", shotNumber: args.shotNumber,
      from, lie: args.lie, intent, seed }));
    const original = verify(ordinary);
    const independentHazard = original.filter(shot => shot.lieAfter === "sand").length >= verifySeeds.length / 3;
    const originalGreens = original.filter(shot => shot.holed || shot.lieAfter === "green").length;
    const originalLeave = original.reduce((sum, shot) => sum + distance(shot.rest, pin), 0);
    for (const effort of independentHazard ? [1, 1.05, 1.1] : []) for (const side of [-.5, -.25, .25, .5]) {
      const target = { x: ordinary.target.x - line.y * side, y: ordinary.target.y + line.x * side };
      if (!inBounds(args.course, target) || routeObstacle(args.course, from, target)) continue;
      const candidate = { ...ordinary, target, power: clamp(ordinary.power * effort, .25, 1.08),
        previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
      const assessment = assess(candidate, true, best.cost - .1);
      if (!assessment || assessment.greens < Math.max(18, baseline.greens) || assessment.cost >= best.cost - .1) continue;
      const check = verify(candidate);
      if (check.some(shot => shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none"
        || !shot.holed && shot.lieAfter !== "green" && shot.lieAfter !== "fairway")
        || check.filter(shot => shot.holed || shot.lieAfter === "green").length < originalGreens
        || check.reduce((sum, shot) => sum + distance(shot.rest, pin), 0) >= originalLeave) continue;
      best = { intent: candidate, ...assessment };
    }
    if (best.intent !== ordinary) return withSelectedPreview({ ...args, intent: { ...best.intent,
      facts: [...best.intent.facts.slice(0, 11), { code: "context",
        detail: "short-game:sidehill-bank-touch; independent-strikes:56" }] } });
  }
  for (const effort of [.97, 1.015, 1.045]) for (const inward of [0, .25, .5]) {
    const target = { x: ordinary.target.x + (pin.x - ordinary.target.x) * inward,
      y: ordinary.target.y + (pin.y - ordinary.target.y) * inward };
    const candidate = { ...ordinary, target, power: clamp(ordinary.power * effort, .25, 1.08),
      previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
    const assessment = assess(candidate, true, best.cost - .1);
    if (assessment && assessment.greens >= Math.max(18, baseline.greens) && assessment.cost < best.cost - .1) {
      best = { intent: candidate, ...assessment };
    }
  }
  return best.intent === ordinary ? null : withSelectedPreview({ ...args,
    intent: { ...best.intent, facts: [...best.intent.facts.slice(0, 11),
      { code: "context", detail: "short-game:fairway-touch; independent-strikes:24" }] } });
}

// A clear chip after a heavy-lie escape can retain excess loft and effort.
// Compare legal profiles on discarded strikes, including the longest leaves,
// and retain the original aim unless both independent spreads improve.
function refinePostEscapeChip(args: FollowUpArgs, ordinary: ShotIntent): ShotIntent | null {
  const { snapshot, capabilities, from } = args;
  const pin = args.hole.green;
  const recent = args.recentOutcomes;
  const prior = recent?.at(-1);
  if (!snapshot || !usesClubShotModel(snapshot.shotModel) || !pin || args.lie !== "fairway"
    || ordinary.club !== "Chip" || ordinary.technique !== "normal" || ordinary.flightProfile !== "high"
    || args.obstacleRecoveryContext || routeObstacle(args.course, from, pin)
    || !prior || prior.club !== "Chip" || prior.lieBefore !== "deep_rough" || prior.lieAfter !== "fairway"
    || prior.penaltyStrokes || prior.sharedOutcome?.collision.kind !== "none" || distance(prior.rest, from) > .01
    || !recent?.some(shot => shot.sharedOutcome?.collision.kind === "obstacle"
      && shot.sharedOutcome.collision.obstacleType === "tree")) return null;
  const yards = distance(from, pin) * snapshot.yardsPerTile;
  if (yards <= 20 || yards > 40) return null;
  const assess = (intent: ShotIntent, start: number, count: number) => {
    let greens = 0;
    const leaves: number[] = [];
    for (let index = start; index < start + count; index++) {
      const shot = resolveLivePlanningShot({ snapshot, capabilities, holeId: args.hole.id ?? "hole-1",
        shotNumber: args.shotNumber, from, lie: args.lie, intent, seed: stableHash(`post-escape-touch:${index}`) });
      if (shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none"
        || !shot.holed && !["green", "fairway", "rough"].includes(shot.lieAfter)) return null;
      greens += Number(shot.holed || shot.lieAfter === "green");
      leaves.push(distance(shot.rest, pin) * snapshot.yardsPerTile);
    }
    leaves.sort((a, b) => a - b);
    const leave = leaves.reduce((sum, value) => sum + value, 0) / count;
    const tail = leaves.slice(Math.floor(count * .9));
    const tailLeave = tail.reduce((sum, value) => sum + value, 0) / tail.length;
    return { greens, leave, tailLeave, cost: leave + tailLeave * .25 + (1 - greens / count) * 10 };
  };
  const baseline = assess(ordinary, 0, 32);
  if (!baseline || baseline.greens >= 30) return null;
  const improves = (before: NonNullable<ReturnType<typeof assess>>, after: NonNullable<ReturnType<typeof assess>>) =>
    after.greens >= before.greens && after.leave < before.leave - .5
    && after.tailLeave < before.tailLeave && after.cost < before.cost - .5;
  const candidates: { intent: ShotIntent; cost: number }[] = [];
  for (const flightProfile of ["high", "standard"] as const) for (const effort of [.85, 1, 1.1]) {
    if (flightProfile === ordinary.flightProfile && effort === 1) continue;
    const intent: ShotIntent = { ...ordinary, flightProfile, style: "straight_run",
      power: clamp(ordinary.power * effort, .25, 1.15),
      previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
    const check = assess(intent, 0, 32);
    if (check && improves(baseline, check)) candidates.push({ intent, cost: check.cost });
  }
  candidates.sort((a, b) => a.cost - b.cost);
  if (!candidates.length) return null;
  const before = assess(ordinary, 32, 64);
  if (!before) return null;
  const best = candidates.slice(0, 2).find(candidate => {
    const after = assess(candidate.intent, 32, 64);
    return after && improves(before, after);
  });
  return best ? withSelectedPreview({ ...args, intent: { ...best.intent,
    facts: [...best.intent.facts.slice(0, 11),
      { code: "context", detail: "short-game:post-escape-touch; independent-strikes:96" }] } }) : null;
}

// A nominal clear approach can still roll into a nearby bunker. Compare
// small legal changes using the incoming lie and independent strike samples.
function fairwaySandApproach(args: FollowUpArgs, ordinary: ShotIntent): ShotIntent | null {
  const { snapshot, capabilities, from, course } = args;
  const pin = args.hole.green;
  if (!snapshot || !pin || !usesClubShotModel(snapshot.shotModel) || args.lie !== "fairway"
    || args.obstacleRecoveryContext || !ordinary.previewRest || ordinary.club === "Putter") return null;
  // Leave recovery sequences to their own planners. This is a routine second
  // or third shot after a clean drive or layup, with no intervening trouble.
  if (args.shotNumber > 2 || args.recentOutcomes?.some(shot =>
    shot.penaltyStrokes || shot.lieAfter !== "fairway" || shot.sharedOutcome?.collision.kind !== "none")) return null;
  const yards = distance(from, pin) * snapshot.yardsPerTile;
  if (yards > 135 || yards <= 40 || !sandBesidePin(snapshot, pin) || routeObstacle(course, from, pin)) return null;
  const seeds = Array.from({ length: 32 }, (_, i) => stableHash(`${capabilities.seed}:approach-sand:${i}`));
  const simulate = (intent: ShotIntent, seed: number) => resolveLivePlanningShot({ snapshot, capabilities,
    holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1", shotNumber: args.shotNumber,
    from, lie: args.lie, intent, seed });
  const samples = seeds.map(seed => simulate(ordinary, seed));
  const sand = samples.filter(shot => shot.lieAfter === "sand").length;
  if (sand < 2 || samples.some(shot => shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none")) return null;
  const cost = (shot: LiveShotOutcome) => distance(shot.rest, pin) * snapshot.yardsPerTile
    + (shot.lieAfter === "sand" ? 20 : shot.lieAfter === "green" || shot.holed ? 0 : 3);
  const greens = samples.filter(shot => shot.holed || shot.lieAfter === "green").length;
  const baselineCost = samples.reduce((sum, shot) => sum + cost(shot), 0) / samples.length;
  const baselineLeave = samples.reduce((sum, shot) => sum + distance(shot.rest, pin), 0) / samples.length;
  const line = unit(from, ordinary.target);
  let best: { intent: ShotIntent; cost: number } | null = null;
  for (const effort of [1, .97, 1.03, .94, 1.06, .9, 1.1]) for (const side of [0, -.5, .5, -1, 1]) {
    if (effort === 1 && side === 0) continue;
    const target = { x: ordinary.target.x - line.y * side, y: ordinary.target.y + line.x * side };
    if (!inBounds(course, target) || routeObstacle(course, from, target)) continue;
    const intent = { ...ordinary, target, power: clamp(ordinary.power * effort, .25, 1.08),
      previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
    let total = 0, leave = 0, bunkerMisses = 0, greenHits = 0, valid = true;
    for (const seed of seeds) {
      const shot = simulate(intent, seed);
      if (shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none"
        || !["green", "fairway", "rough", "tee", "sand"].includes(shot.lieAfter) && !shot.holed
        || distance(shot.rest, pin) >= distance(from, pin)) { valid = false; break; }
      greenHits += Number(shot.holed || shot.lieAfter === "green");
      bunkerMisses += Number(shot.lieAfter === "sand");
      if (bunkerMisses > Math.floor(sand / 2)) { valid = false; break; }
      total += cost(shot); leave += distance(shot.rest, pin);
      if (total >= (best?.cost ?? baselineCost - 1) * seeds.length) { valid = false; break; }
    }
    if (valid && greenHits >= greens && leave / seeds.length <= baselineLeave + 5 / snapshot.yardsPerTile
      && total / seeds.length < (best?.cost ?? baselineCost - 1)) best = { intent, cost: total / seeds.length };
  }
  return best ? withSelectedPreview({ ...args, intent: { ...best.intent, facts: [...best.intent.facts.slice(0, 11),
    { code: "context", detail: "approach:independent-sand-margin; independent-strikes:32" }] } }) : null;
}

// When the tee shot leaves an open fairway, a confident player can try
// to get within chipping range instead of repeating a mid-iron lay-up.
function attackingLayup(args: FollowUpArgs, ordinary: ShotIntent): ShotIntent | null {
  const { snapshot, from, capabilities } = args;
  const pin = args.hole.green;
  if (!snapshot || !pin || args.lie !== "fairway" || !usesClubShotModel(snapshot.shotModel)
    || capabilities.riskStyle !== "aggressive" || args.obstacleRecoveryContext
    || !ordinary.previewRest || !sandBesidePin(snapshot, pin)
    || args.recentOutcomes?.at(-1)?.sharedOutcome?.collision.kind !== "none") return null;
  const yards = distance(from, pin) * snapshot.yardsPerTile;
  if (yards < 185 || yards > 265 || distance(ordinary.previewRest, pin) * snapshot.yardsPerTile < 55) return null;
  const profile = profileFor(capabilities, args.course, snapshot);
  const seeds = Array.from({ length: 16 }, (_, i) => stableHash(`${capabilities.seed}:layup:${i}`));
  for (const leave of [18, 28]) for (const offset of [0, 2, -2]) {
    const target = pointAt(from, pin, 1 - leave / yards, offset);
    if (!inBounds(args.course, target) || terrainAt(args.course, target) !== "fairway") continue;
    const intent = recoveryCandidate({ ...args, snapshot, profile, lie: "fairway", sampleCount: 1,
      spec: { route: "advance", shape: "over", technique: "normal", flightProfile: "high", target,
        club: "Driver", key: `long-layup-${leave}-${offset}` } });
    if (intent?.previewSeed == null) continue;
    if ([intent.previewSeed, ...seeds].every(seed => {
      const shot = resolveLivePlanningShot({ snapshot, capabilities, holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1",
        shotNumber: args.shotNumber, from, lie: args.lie, intent, seed });
      return !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"
        && (shot.lieAfter === "fairway" || shot.lieAfter === "green" || shot.holed)
        && distance(shot.rest, pin) * snapshot.yardsPerTile < 35;
    })) return intent;
  }
  return null;
}

export function followUpIntent(args: FollowUpArgs): ShotIntent {
  const initial = ordinaryFollowUp(args);
  const ordinary = attackingLayup(args, initial) ?? fairwaySandApproach(args, initial) ?? refineFairwayTouch(args, initial) ?? initial;
  const selected = pinnedEscape(ordinary, args) ?? escapedTreeReturn(ordinary, args) ?? bunkerReturn(args, ordinary) ?? bankEscape(ordinary, args) ?? ordinary;
  const safeExit = postReliefApproach(args, selected) ?? roughSandAvoidance(args, selected) ?? selected;
  const carry = repeatedRoughChip(args, safeExit) ?? safeExit;
  // Long or heavy-lie chips can be legal while their full carry repeatedly
  // falls short. Check the final escape against a controlled wedge landing.
  const pin = args.hole.green;
  const refined = pin && (args.lie === "deep_rough" || distance(args.from, pin) * (args.snapshot?.yardsPerTile ?? args.course.yardsPerTile) > 40)
    && carry.club === "Chip" ? refineLongGreenChip(args, carry) ?? carry : carry;
  const touch = refinePostEscapeChip(args, refined) ?? refined;
  return refineTreeExitLie(args, touch) ?? touch;
}

// A penalty drop beside the green can put the ball under another crown.
// Compare short legal carries across independent strikes before spending
// the next stroke on a contact already exposed by the planning samples.
function postReliefApproach(args: FollowUpArgs, ordinary: ShotIntent): ShotIntent | null {
  const { snapshot, course, capabilities, from } = args;
  const last = args.recentOutcomes?.at(-1), pin = args.hole.green;
  if (!snapshot || !usesClubShotModel(snapshot.shotModel) || !pin || !last?.penaltyStrokes
    || distance(last.rest, from) >= .1 || !["tee", "rough", "fairway", "deep_rough"].includes(args.lie)) return null;
  const leave = distance(from, pin);
  if (leave * snapshot.yardsPerTile > 30 || leave < .1) return null;
  const seeds = Array.from({ length: 12 }, (_, i) => stableHash(`${capabilities.seed}:relief-approach:${i}`));
  const sample = (intent: ShotIntent, seed: number) => resolveLivePlanningShot({ snapshot, capabilities,
    holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1", shotNumber: args.shotNumber,
    from, lie: args.lie, intent, seed });
  if (seeds.slice(0, 3).every(seed => {
    const shot = sample(ordinary, seed);
    return !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none";
  })) return null;
  const profile = profileFor(capabilities, course, snapshot);
  let best: { intent: ShotIntent; cost: number } | undefined;
  for (const reach of [1, 1.25, 1.5]) for (const offset of [0, -1, 1, -1.5, 1.5, -2, 2]) {
    const target = pointAt(from, pin, reach, offset);
    if (!inBounds(course, target) || !playable.has(terrainAt(course, target))) continue;
    for (const club of ["Chip", "Pitching Wedge", "Sand Wedge"]) for (const flightProfile of ["high", "low"] as const) {
      const candidate = recoveryCandidate({ ...args, snapshot, profile, lie: args.lie as ShotLie, sampleCount: 1,
        spec: { route: "safe", shape: "over", technique: "normal", flightProfile, target, club, key: "relief-approach" } });
      if (!candidate) continue;
      let cost = 0, safe = true;
      for (const seed of seeds) {
        const shot = sample(candidate, seed), remaining = distance(shot.rest, pin);
        if (shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none"
          || !["tee", "fairway", "green", "rough"].includes(shot.lieAfter) || remaining > leave + 1) { safe = false; break; }
        cost += remaining + (shot.lieAfter === "green" ? 0 : 1);
      }
      if (safe && (!best || cost < best.cost)) best = { intent: candidate, cost };
    }
  }
  return best ? { ...best.intent, facts: [...best.intent.facts.slice(0, 11),
    { code: "context", detail: "short-game:post-relief; independent-strikes:12" }] } : null;
}

// A sideways chip can leave another plausible chip all the way along a
// wooded boundary. After two, look for a clean carry back onto fairway.
// A very short tee exit already spent a stroke escaping that boundary.
function repeatedRoughChip(args: FollowUpArgs, selected: ShotIntent): ShotIntent | null {
  const { snapshot, capabilities, course, from, recentOutcomes } = args;
  const pin = args.hole.green;
  if (selected.club !== "Chip" || args.lie !== "rough" || !snapshot || !pin
    || !usesClubShotModel(snapshot.shotModel) || recentOutcomes?.length !== 2
    || !recentOutcomes.every(s => !s.penaltyStrokes
      && s.sharedOutcome?.collision.kind === "none")
    || distance(recentOutcomes[0].rest, recentOutcomes[1].from) >= .1
    || distance(recentOutcomes[1].rest, from) >= .1) return null;
  const [prior, last] = recentOutcomes;
  const yards = (shot: Pick<LiveShotOutcome, "from" | "rest">) => distance(shot.from, shot.rest) * snapshot.yardsPerTile;
  const leave = distance(from, pin);
  if (last.club !== "Chip" || yards(last) >= 24 || leave * snapshot.yardsPerTile < 100) return null;
  const shortTeeExit = prior.lieBefore === "tee" && prior.lieAfter === "rough"
    && yards(prior) < 30 && leave * snapshot.yardsPerTile >= 150;
  if (!shortTeeExit && (prior.club !== "Chip" || yards(prior) >= 24)) return null;
  const profile = profileFor(capabilities, course, snapshot);
  const seeds = Array.from({ length: 16 }, (_, i) => stableHash(`${capabilities.seed}:rough-carry:${i}`));
  // A short tee exit can stop outside the fairway beyond the normal
  // return envelope. Allow a wider diagonal after its first failed chip.
  // every sampled carry must still return cleanly to fairway and advance.
  const lateralLimit = shortTeeExit ? 12 : 8;
  // Try the straightest lane first and bound the lateral miss so the
  // carry cannot cut across several neighboring fairways.
  const sides = [0, -.15, .15, -.3, .3, -.45, .45, -.6, .6, -.5, .5, -2 / 3, 2 / 3, -1, 1];
  const carries = [90, 60, 42, 30, 36, 24];
  for (const flightProfile of ["high", "low"] as const) for (const side of sides) for (const yards of carries) {
    const reach = yards / snapshot.yardsPerTile;
    const target = pointAt(from, pin, reach / leave, reach * side);
    if (Math.abs(reach * side) > lateralLimit || !inBounds(course, target) || terrainAt(course, target) !== "fairway") continue;
    const carry = recoveryCandidate({ ...args, snapshot, profile, lie: "rough", sampleCount: 1,
      spec: { route: "advance", shape: "over", technique: "normal", flightProfile, target,
        club: "Pitching Wedge", key: "rough-carry" } });
    if (carry?.previewSeed == null) continue;
    if ([carry.previewSeed, ...seeds].every(seed => {
      const shot = resolveLivePlanningShot({ snapshot, capabilities, holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1",
        shotNumber: args.shotNumber, from, lie: "rough", intent: carry, seed });
      return !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none" && shot.lieAfter === "fairway"
        && segmentDistance(shot.rest, from, pin).distance <= lateralLimit && distance(shot.rest, pin) < leave - reach / 2;
    })) return carry;
  }
  return null;
}

// A shallow punch can scrape the same rising face even when a lofted
// approach is unavailable. Verify short contacts before choosing an exit.
function bankEscape(ordinary: ShotIntent, args: FollowUpArgs): ShotIntent | null {
  const { snapshot, course, from, lie, capabilities } = args;
  const last = args.recentOutcomes?.at(-1);
  const pin = args.hole.green;
  if (!snapshot || !usesClubShotModel(snapshot.shotModel) || !pin || !last
    || distance(last.rest, from) >= .1 || !ordinary.previewRest
    || !(lie === "tee" || lie === "fairway" || recoveryLies.has(lie))) return null;
  const leave = distance(from, pin);
  if (leave < .1) return null;
  const holeId = args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1";
  const advance = distance(ordinary.previewRest, from);
  const hitBank = last.sharedOutcome?.collision.kind === "terrain";
  // A tree deflection or sideways recovery can leave the next launch
  // against a steep face. Check for repeated short scrapes in the flight
  // model before spending a stroke on a shot that cannot leave the bank.
  if (!hitBank && (leave * snapshot.yardsPerTile <= 45 || advance * snapshot.yardsPerTile > 12
    || (lie === "tee" && last.club !== "Chip") || last.penaltyStrokes)) return null;
  if (!hitBank || advance >= .1) {
    if (advance * snapshot.yardsPerTile > 12 && distance(last.from, from) * snapshot.yardsPerTile > 6) return null;
    let blocked = 0;
    for (let i = 0; i < 8 && blocked < 2; i++) {
      const shot = resolveLivePlanningShot({ snapshot, capabilities, holeId, shotNumber: args.shotNumber,
        from, lie: lie as ShotLie, intent: ordinary, seed: stableHash(`${capabilities.seed}:bank-stall:${i}`) });
      if (shot.sharedOutcome?.collision.kind === "terrain"
        && distance(shot.rest, from) * snapshot.yardsPerTile <= 12) blocked++;
      if (!hitBank && i === 2 && !blocked) return null;
    }
    if (blocked < 2) return null;
  }
  const profile = profileFor(capabilities, course, snapshot);
  // A long strike can finish at the foot of a rise. Judge the next
  // launch at the new lie even when the previous ball travelled far.
  const fullReach = Math.min(leave, 36 / snapshot.yardsPerTile);
  // The lofted exit must clear both the rise and the tree just escaped.
  const afterTree = !hitBank && args.recentOutcomes?.at(-2)?.sharedOutcome?.collision.kind === "obstacle";
  const sampleCount = !hitBank || advance >= .1 ? 12 : 3;
  const loftStrikes = Array.from({ length: afterTree ? 32 : sampleCount }, (_, i) =>
    stableHash(`${capabilities.seed}:bank-clear:${i}`));
  for (const reach of hitBank ? [fullReach] : [fullReach, fullReach / 2]) for (const side of [0, .25, -.25, .5, -.5, 1, -1]) {
    const target = pointAt(from, pin, reach / leave, reach * side);
    if (!inBounds(course, target) || !playable.has(terrainAt(course, target))) continue;
    const exit = recoveryCandidate({ ...args, snapshot, profile, lie: lie as ShotLie, sampleCount: 1,
      spec: { route: "safe", shape: "over", technique: "normal", flightProfile: "high", target, club: "Pitching Wedge", key: "rise" } });
    if (!exit?.previewRest || distance(exit.previewRest, pin) >= leave - reach / 3) continue;
    if (loftStrikes.every(seed => {
      const shot = resolveLivePlanningShot({ snapshot, capabilities, holeId, shotNumber: args.shotNumber,
        from, lie: lie as ShotLie, intent: exit, seed });
      return !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none" &&
        (hitBank || shot.lieAfter !== "sand") && distance(shot.rest, pin) < leave - reach / 3;
    })) return exit;
  }
  if (lie === "tee" || leave * course.yardsPerTile <= 15) return null;
  // An escape can stop at a bank in the next gap between trunks.
  // Keep the first playable chip in reserve when checking the wider
  // dispersion for another glancing tree impact.
  const strikes = loftStrikes.slice(0, sampleCount);
  let fallback: ShotIntent | undefined;
  const checkedExit = (intent: ShotIntent) => afterTree ? escapedTreeReturn(intent, args) ?? intent : intent;
  for (const forward of [2, 0, -2]) for (const offset of [-2, 2, -4, 4]) {
    // A sideways lane that already cleared the initial sample is safer
    // than retreating deeper into the grove to avoid a rare miss.
    if (fallback && forward < 0) return checkedExit(fallback);
    const target = pointAt(from, pin, forward / leave, offset);
    if (!inBounds(course, target) || !playable.has(terrainAt(course, target))) continue;
    const exit = recoveryCandidate({ ...args, snapshot, profile, lie: lie as ShotLie, sampleCount: 3,
      spec: { route: "safe", shape: "around", technique: "normal", flightProfile: "low", target, club: "Chip", key: "bank" } });
    if (!exit?.previewRest || distance(exit.previewRest, from) <= 1 || exit.hazardRisk >= .18) continue;
    // Before a first scrape, require the sideways exit to clear the tree
    // and avoid the bunkers beyond it across the same strike sample.
    if (hitBank) return exit;
    const strike = (seed: number) => resolveLivePlanningShot({
      snapshot, capabilities, holeId, shotNumber: args.shotNumber, from, lie: lie as ShotLie, intent: exit, seed,
    });
    if (!strikes.every(seed => {
      const shot = strike(seed);
      return !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"
        && shot.lieAfter !== "sand" && distance(shot.rest, from) > .6;
    })) continue;
    if (!afterTree) return exit;
    // Leave sand avoidance to the landing check that follows this search.
    let clipped = false;
    for (let i = strikes.length; i < loftStrikes.length; i++) {
      const shot = strike(loftStrikes[i]);
      if (shot.sharedOutcome?.collision.kind === "obstacle") {
        clipped = true;
        break;
      }
    }
    // This chip replaced the already checked ordinary shot. Check its own tree corridor.
    if (!clipped) return checkedExit(exit);
    fallback ??= exit;
  }
  return fallback ? checkedExit(fallback) : null;
}

// The landing-only search cannot see carry loss, wind drift, or airborne
// terrain contact. Check a bounded correction with actual discarded flights,
// then require a separate spread to confirm fewer returns and a lower cost.
function refineLongGreenChip(args: FollowUpArgs, ordinary: ShotIntent): ShotIntent | null {
  const { snapshot, capabilities, from } = args;
  const pin = args.hole.green;
  if (!snapshot || !usesClubShotModel(snapshot.shotModel) || !pin
    || !["rough", "fairway", "deep_rough"].includes(args.lie)) return null;
  const yards = distance(from, pin) * snapshot.yardsPerTile;
  const heavyOrLong = args.lie === "deep_rough" || yards > 40;
  if (yards <= 20 || yards > 100 || ordinary.club !== "Chip"
    || (yards > 75 && (args.lie !== "rough" || ordinary.power < 1.08))
    || (!heavyOrLong && ((args.lie !== "rough" && ordinary.power < 1.08)
      || args.obstacleRecoveryContext || routeObstacle(args.course, from, pin)))) return null;
  if (yards > 40 && args.lie !== "deep_rough" && !snapshot.obstacles.some(obstacle => obstacle.type === "tree"
    && segmentDistance(obstacle, from, pin).distance <= 3)) return null;
  const holeId = args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1";
  // Fixed discarded samples are independent of golfer identity and future play.
  const assess = (intent: ShotIntent, start: number, count: number, maximumAdverse = Infinity, pitch = false) => {
    let greens = 0, adverse = 0, trees = 0, cost = 0, deep = 0, leave = 0;
    const meanRest = { x: 0, y: 0 };
    for (let index = start; index < start + count; index++) {
      const shot = resolveLivePlanningShot({ snapshot, capabilities, holeId, shotNumber: args.shotNumber,
        from, lie: args.lie, intent, seed: stableHash(`long-green-chip:${index}`) });
      const green = shot.holed || shot.lieAfter === "green";
      const collision = shot.sharedOutcome?.collision;
      const tree = collision?.kind === "obstacle" && collision.obstacleType === "tree";
      const badLie = shot.penaltyStrokes || !playable.has(shot.lieAfter) || shot.lieAfter === "sand";
      const hazard = badLie || collision?.kind !== "none";
      greens += Number(green);
      trees += Number(tree);
      adverse += Number(Boolean(hazard));
      // A pitch may reduce tree exposure, never trade it for a different hazard.
      if (adverse > maximumAdverse || (pitch && (badLie || (hazard && !tree)))) {
        return { greens, adverse, trees, cost: Infinity, meanRest, deep, leave };
      }
      meanRest.x += shot.rest.x / count;
      meanRest.y += shot.rest.y / count;
      deep += Number(shot.lieAfter === "deep_rough");
      leave += distance(shot.rest, pin) * snapshot.yardsPerTile / count;
      cost += (green ? 0 : 10) + distance(shot.rest, pin) * snapshot.yardsPerTile + (hazard ? 20 : 0)
        + (heavyOrLong && shot.lieAfter === "deep_rough" ? 5 : 0);
    }
    return { greens, adverse, trees, cost: cost / count, meanRest, deep, leave };
  };
  const baseline = assess(ordinary, 0, 12);
  if (baseline.greens >= 11) return null;
  const center = { x: Math.floor(pin.x) + .5, y: Math.floor(pin.y) + .5 };
  const finalists: { intent: ShotIntent; cost: number }[] = [];
  const improves = (before: ReturnType<typeof assess>, after: ReturnType<typeof assess>) =>
    after.adverse <= before.adverse && after.greens >= before.greens
    && (after.greens >= before.greens + 2 || heavyOrLong && after.deep <= before.deep
      && after.leave < before.leave - 6 && after.leave < yards - 10)
    && after.cost < before.cost - .1;
  const consider = (intent: ShotIntent, check: ReturnType<typeof assess>) => {
    if (improves(baseline, check) && (heavyOrLong || !finalists.length || check.cost < finalists[0].cost - .1)) {
      finalists.push({ intent, cost: check.cost });
      finalists.sort((left, right) => left.cost - right.cost);
      if (finalists.length > (heavyOrLong ? 4 : 1)) finalists.pop();
    }
  };
  // A full running chip can stop under the same trees. Check the landing
  // on each side of the pin before accepting another deep-rough recovery.
  if (yards > 40 && baseline.trees > 0 && baseline.deep >= 6 && baseline.leave > 20 && !args.obstacleRecoveryContext) {
    const lanes: { intent: ShotIntent; cost: number }[] = [];
    for (const offset of [0, -.5, .5, -1, 1, -1.5, 1.5, -2, 2]) {
      const target = pointAt(from, center, 1, offset);
      if (!inBounds(args.course, target) || !playable.has(terrainAt(args.course, target))) continue;
      const selection = legalRecoverySelection({ ...args, snapshot, lie: args.lie as ShotLie, target,
        route: "safe", technique: "normal", flightProfile: "high", club: "Pitching Wedge", yardsPerTile: snapshot.yardsPerTile });
      if (!selection) continue;
      const intent: ShotIntent = { ...ordinary, target, club: "Pitching Wedge", technique: "normal", flightProfile: "high",
        style: "straight_run", power: selection.power, previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
      const check = assess(intent, 0, 12, baseline.trees, true);
      if (improves(baseline, check) && check.deep < baseline.deep && check.leave < baseline.leave - 6)
        lanes.push({ intent, cost: check.cost });
    }
    if (lanes.length) {
      // A tie on a handful of strikes can hide a new tree line. Require
      // a clear margin over the chip on a separate, wider sample.
      const reference = assess(ordinary, 12, 256);
      for (const { intent } of lanes.sort((a, b) => a.cost - b.cost)) {
        const check = assess(intent, 12, 256, Math.floor(reference.trees / 2), true);
        if (check.trees < reference.trees && improves(reference, check) && check.deep < reference.deep && check.leave < reference.leave - 6) {
          return withSelectedPreview({ ...args, intent: { ...intent, facts: [...intent.facts.slice(0, 11),
            { code: "context", detail: "short-game:woodland-pitch; independent-strikes:268" }] } });
        }
      }
    }
  }
  if (yards > 75) return null;
  // From ordinary rough, verify the softer chip with real carry and roll.
  // Landing-only ranking can favor a bump whose actual spread misses the seam.
  if (!heavyOrLong && args.lie === "rough") {
    const selection = legalRecoverySelection({ ...args, snapshot, lie: args.lie as ShotLie, target: center,
      route: "safe", technique: "normal", flightProfile: "high", club: "Chip", yardsPerTile: snapshot.yardsPerTile });
    let intent = ordinary;
    let check = baseline;
    if (ordinary.flightProfile !== "high" && selection) {
      intent = { ...ordinary, target: center, power: selection.power, flightProfile: "high", style: "straight_run",
        previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
      check = assess(intent, 0, 12, baseline.adverse);
      consider(intent, check);
    }
    for (let iteration = 0; iteration < 2 && check.adverse <= baseline.adverse; iteration++) {
      const target = { x: intent.target.x + clamp(center.x - check.meanRest.x, -.5, .5),
        y: intent.target.y + clamp(center.y - check.meanRest.y, -.5, .5) };
      if (!inBounds(args.course, target) || !playable.has(terrainAt(args.course, target))
        || routeObstacle(args.course, from, target)) break;
      const power = intent.power * clamp(distance(from, center) / Math.max(.1, distance(from, check.meanRest)), .85, 1.15);
      intent = { ...intent, target, power: clamp(power, .25, 1.15),
        previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
      check = assess(intent, 0, 12, baseline.adverse);
      consider(intent, check);
      if (check.greens >= 11) break;
    }
  }
  // A reach-limited or dispersed chip can need more loft. Compare just two
  // proportionate wedge flights, each with one correction for its mean rest.
  for (const flightProfile of ["standard", "high"] as const) {
    const selection = legalRecoverySelection({ ...args, snapshot, lie: args.lie as ShotLie, target: center,
      route: "safe", technique: "normal", flightProfile, club: "Sand Wedge", yardsPerTile: snapshot.yardsPerTile });
    if (!selection || selection.power > 1) continue;
    const initial: ShotIntent = { ...ordinary, technique: "normal", club: "Sand Wedge", flightProfile, style: "straight_run", target: center,
      power: selection.power, previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
    const nominal = assess(initial, 0, 12, heavyOrLong ? baseline.adverse : Infinity);
    consider(initial, nominal);
    if (nominal.adverse > baseline.adverse) continue;
    const target = { x: center.x + clamp(center.x - nominal.meanRest.x, -.5, .5),
      y: center.y + clamp(center.y - nominal.meanRest.y, -.5, .5) };
    if (!inBounds(args.course, target) || !playable.has(terrainAt(args.course, target))
      || routeObstacle(args.course, from, target)) continue;
    const power = initial.power * clamp(distance(from, center) / Math.max(.1, distance(from, nominal.meanRest)), .8, 1.2);
    const candidate = { ...initial, target, power: clamp(power, .25, 1) };
    consider(candidate, assess(candidate, 0, 12, heavyOrLong ? baseline.adverse : Infinity));
  }
  // Under a crown, a controlled low wedge can reach a useful apron lane
  // when a full chip cannot. Bound the fan to two tiles beside this green.
  if (heavyOrLong) for (const club of ["Sand Wedge", "Pitching Wedge"]) for (const offset of [0, -.5, .5, -1, 1, -2, 2]) {
    const target = pointAt(from, center, 1, offset);
    if (!inBounds(args.course, target) || !playable.has(terrainAt(args.course, target))) continue;
    const selection = legalRecoverySelection({ ...args, snapshot, lie: args.lie as ShotLie, target,
      route: "safe", technique: "punch", flightProfile: "low", club, yardsPerTile: snapshot.yardsPerTile });
    if (!selection) continue;
    const candidate: ShotIntent = { ...ordinary, target, club, technique: "punch", flightProfile: "low", style: "punch",
      power: selection.power, previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
    consider(candidate, assess(candidate, 0, 12, heavyOrLong ? baseline.adverse : Infinity));
  }
  const before = finalists.length ? assess(ordinary, 12, 24) : null;
  // A narrow gap can win the first spread and fail the wider check. Keep
  // a bounded safer alternative rather than discarding the whole fan.
  const best = before && finalists.find(candidate => {
    const after = assess(candidate.intent, 12, 24, heavyOrLong ? 0 : before.adverse);
    return improves(before, after) && (!heavyOrLong || after.adverse === 0
      && assess(candidate.intent, 36, 64, 0).adverse === 0);
  });
  if (best) return withSelectedPreview({ ...args, intent: { ...best.intent, facts: [...best.intent.facts.slice(0, 11),
    { code: "context", detail: `short-game:long-green-carry; independent-strikes:${heavyOrLong ? 100 : 36}` }] } });

  // A low chip can have enough speed to clear the bank but too much
  // runout. Adjust the landing within the mid-range dispersion band.
  // Longer chips already use a separate reach-constrained search.
  if (yards > 30 || args.lie !== "rough" || ordinary.flightProfile !== "low"
    || distance(from, baseline.meanRest) <= distance(from, center)) return null;
  const target = {
    x: ordinary.target.x + .75 * clamp(center.x - baseline.meanRest.x, -.5, .5),
    y: ordinary.target.y + .75 * clamp(center.y - baseline.meanRest.y, -.5, .5),
  };
  if (!inBounds(args.course, target) || !playable.has(terrainAt(args.course, target))
    || routeObstacle(args.course, from, target)) return null;
  const intent = { ...ordinary, target, previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
  if (!improves(baseline, assess(intent, 0, 12, baseline.adverse))) return null;
  // Small shifts near a turf boundary can reverse the result in a small
  // sample. Validate the two lines on a wider, independent strike set.
  const check = assess(ordinary, 12, 128);
  if (!improves(check, assess(intent, 12, 128, check.adverse))) return null;
  return withSelectedPreview({ ...args, intent: { ...intent, facts: [...intent.facts.slice(0, 11),
    { code: "context", detail: "short-game:rough-runout; independent-strikes:140" }] } });
}

function isShortBankReturn(args: FollowUpArgs, pin: Point, yardsPerTile: number): boolean {
  const prior = args.recentOutcomes?.at(-1);
  const contact = prior?.sharedOutcome?.collision;
  if (prior?.club !== "Chip" || contact?.kind !== "terrain") return false;
  const remaining = distance(args.from, pin) * yardsPerTile;
  const previous = distance(prior.from, pin) * yardsPerTile;
  // Reconsider a green rebound or a short chip that failed to halve the distance.
  return remaining <= 10 && (contact.terrain === "green" || (previous <= 10 && remaining >= previous / 2));
}

// Verify a vulnerable run-up or a return after a missed chip against
// a separate spread before changing the plan.
function refineShortChip(args: FollowUpArgs, ordinary: ShotIntent): ShotIntent | null {
  const { snapshot, capabilities, from } = args;
  const pin = args.hole.green;
  const prior = args.recentOutcomes?.at(-1);
  const contact = prior?.sharedOutcome?.collision;
  if (!snapshot || !pin || !usesClubShotModel(snapshot.shotModel) || ordinary.club !== "Chip"
    || (args.lie !== "rough" && args.lie !== "fairway") || args.obstacleRecoveryContext
    || distance(from, pin) * snapshot.yardsPerTile > 20 || routeObstacle(args.course, from, pin)) return null;
  const remaining = distance(from, pin) * snapshot.yardsPerTile;
  const center = { x: Math.floor(pin.x) + .5, y: Math.floor(pin.y) + .5 };
  // A low first chip aimed into rough has to roll onto the green. Check
  // that crossing before a miss, using the same strikes as a return.
  const runUp = prior?.club !== "Chip" && args.lie === "rough" && remaining <= 8
    && ordinary.flightProfile === "low" && terrainAt(args.course, ordinary.target) === "rough";
  if (!runUp) {
    if (prior?.club !== "Chip" || prior.penaltyStrokes || (contact?.kind !== "none" && contact?.kind !== "terrain")
      || prior.lieAfter === "green" || distance(prior.rest, from) > .01) return null;
    if (contact.kind === "terrain" && !isShortBankReturn(args, pin, snapshot.yardsPerTile)) return null;
    // A clean flight across the green demonstrates a playable seam.
    if (remaining > 10 && distance(prior.from, pin) * snapshot.yardsPerTile < remaining + 2
      && args.recentOutcomes?.at(-2)?.club !== "Chip" && segmentDistance(center, prior.from, from).distance > .5) return null;
  }
  const holeId = args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1";
  const assess = (intent: ShotIntent, start: number, count: number) => {
    let greens = 0, adverse = 0, cost = 0;
    const mean = { x: 0, y: 0 };
    for (let i = start; i < start + count; i++) {
      const shot = resolveLivePlanningShot({ snapshot, capabilities, holeId, shotNumber: args.shotNumber,
        from, lie: args.lie, intent, seed: stableHash(`${capabilities.seed}:short-chip-return:${i}`) }, "individual");
      const green = shot.holed || shot.lieAfter === "green";
      const bad = !!shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none"
        || (!green && shot.lieAfter !== "rough" && shot.lieAfter !== "fairway");
      greens += Number(green);
      adverse += Number(bad);
      // A finish just inside the grid seam can look safe in a small sample
      // while a neighboring strike exits it. Charge its remaining margin.
      const edge = Math.min(shot.rest.x - Math.floor(pin.x), Math.floor(pin.x) + 1 - shot.rest.x,
        shot.rest.y - Math.floor(pin.y), Math.floor(pin.y) + 1 - shot.rest.y) * snapshot.yardsPerTile;
      const seamRisk = green && !shot.holed ? 3 * clamp(1 - edge / 2, 0, 1) : 0;
      cost += distance(shot.rest, pin) * snapshot.yardsPerTile + seamRisk + (green ? 0 : 12) + (bad ? 12 : 0);
      mean.x += shot.rest.x / count;
      mean.y += shot.rest.y / count;
    }
    return { greens, adverse, cost: cost / count, mean };
  };
  const baseline = assess(ordinary, 0, 8);
  // Keep reliable returns. A run-up can clear the edge on all eight
  // initial strikes and still miss it on the confirmation set.
  if (!runUp && baseline.greens >= 7 && baseline.cost <= 7) return null;
  const corrected = { x: ordinary.target.x + clamp(center.x - baseline.mean.x, -.5, .5),
    y: ordinary.target.y + clamp(center.y - baseline.mean.y, -.5, .5) };
  const targets = [.25, .5, .75, 1].map(inward => ({
    x: ordinary.target.x + (center.x - ordinary.target.x) * inward,
    y: ordinary.target.y + (center.y - ordinary.target.y) * inward,
  }));
  targets.push(corrected);
  // At minimum power a chip can carry past a corner pin. Compensate
  // on each axis separately when the sampled finish lacks two yards of
  // margin. Moving diagonally toward the center can still miss one edge.
  if (remaining <= 10 && ordinary.power === .25) {
    const margin = Math.min(.4, 2 / snapshot.yardsPerTile);
    const adjust = (axis: "x" | "y") => {
      const edge = Math.floor(pin[axis]);
      const mean = baseline.mean[axis];
      const offset = clamp(mean, edge + margin, edge + 1 - margin) - mean;
      return ordinary.target[axis] + clamp(offset, -.5, .5);
    };
    const adjusted = { x: adjust("x"), y: adjust("y") };
    if (distance(adjusted, ordinary.target) > 1e-8) targets.push(adjusted);
  }
  // Include a cup-side landing so a safer return need not aim at the
  // far half of the green and leave an unnecessarily long first putt.
  targets.push({ x: Math.floor(pin.x) + clamp(pin.x % 1, .2, .8),
    y: Math.floor(pin.y) + clamp(pin.y % 1, .2, .8) });
  const finalists: { intent: ShotIntent; cost: number }[] = [];
  const powers = new Set([1, .8, 1.2].map(factor => clamp(ordinary.power * factor, .25, 1.08)));
  for (const flightProfile of ["low", "high"] as const) for (const target of targets) for (const power of powers) {
    if (!inBounds(args.course, target) || routeObstacle(args.course, from, target)) continue;
    const candidate: ShotIntent = { ...ordinary, target, flightProfile,
      style: flightProfile === "high" ? "straight_run" : "chip", power,
      previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
    const after = assess(candidate, 0, 8);
    if (after.greens >= baseline.greens && after.adverse <= baseline.adverse && after.cost < baseline.cost - .25) {
      finalists.push({ intent: candidate, cost: after.cost });
    }
  }
  if (!finalists.length) return null;
  const before = assess(ordinary, 8, 16);
  // Keep the first reliable line. When both trajectories qualified for
  // that same aim and power, use all 24 samples to choose the flight.
  let best: { intent: ShotIntent; cost: number } | undefined;
  for (const { intent, cost } of finalists.sort((a, b) => a.cost - b.cost).slice(0, 3)) {
    if (best && (intent.power !== best.intent.power || distance(intent.target, best.intent.target) > 1e-8)) continue;
    const after = assess(intent, 8, 16);
    // A perfect confirmation set can justify a smaller gain when
    // it removes a miss on a run-up. Never relax the cost check.
    const saferRunUp = runUp && before.greens < 16;
    const reliable = after.greens >= before.greens && after.adverse <= before.adverse
      && after.cost < before.cost - .25
      && (after.greens >= before.greens + 3 || after.greens === 16 && (saferRunUp || after.cost < before.cost - 1));
    if (!reliable) continue;
    const combined = (cost + 2 * after.cost) / 3;
    if (!best || combined < best.cost) best = { intent, cost: combined };
    if (remaining > 10) break;
  }
  return best ? withSelectedPreview({ ...args, intent: { ...best.intent, facts: [...best.intent.facts.slice(0, 11),
    { code: "context", detail: runUp ? "short-game:rough-run-up; independent-strikes:24"
      : "short-game:physical-chip-return; independent-strikes:24" }] } }) : null;
}

function shortApproach(args: FollowUpArgs, target: Point): ShotIntent | null {
  const { snapshot, from } = args;
  if (!snapshot || (args.lie !== "fairway" && !recoveryLies.has(args.lie))) return null;
  // Only a known tree contact justifies trying a shot under a canopy.
  // For other blocked recoveries keep the normal escape selection.
  const last = args.recentOutcomes?.at(-1)?.sharedOutcome?.collision;
  if (args.obstacleRecoveryContext && !(last?.kind === "obstacle" && last.obstacleType === "tree")) return null;
  const open = !args.obstacleRecoveryContext && !routeObstacle(args.course, from, target);
  // Repeating the same tiny chip can send a ball back and forth across the
  // apron. After two clean misses, search for a landing inside the green.
  const recent = args.recentOutcomes;
  // Mixed wedges and chips can repeat the same bank return. A terrain
  // contact also counts as a miss; tree recoveries retain their own route.
  const sandLoop = recent?.length === 2 && recent.some(shot => shot.lieAfter === "sand")
    && recent.every(shot => !shot.penaltyStrokes && (shot.sharedOutcome?.collision.kind === "none" || shot.sharedOutcome?.collision.kind === "terrain")
      && shot.lieAfter !== "green" && distance(shot.from, target) * snapshot.yardsPerTile <= 8
      && distance(shot.from, shot.rest) * snapshot.yardsPerTile <= 12);
  const stalled = sandLoop || recent?.length === 2 && recent.every(shot =>
    shot.club === "Chip" && !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"
    && shot.aim && recent[0].aim && distance(shot.aim, recent[0].aim) < .05
    && distance(shot.from, target) * snapshot.yardsPerTile <= 30
    && distance(shot.from, shot.rest) * snapshot.yardsPerTile <= 12);
  // A clean chip that stopped just outside the boundary is evidence that
  // the next touch needs a wider seam margin, even before two chips stall.
  const prior = recent?.at(-1);
  const boundaryReturn = prior?.club === "Chip" && !prior.penaltyStrokes
    && prior.sharedOutcome?.collision.kind === "none" && prior.lieAfter === args.lie
    && distance(prior.rest, from) < .01 && distance(prior.from, target) * snapshot.yardsPerTile > 2;
  const struckTree = recent?.at(-2);
  const impact = struckTree?.sharedOutcome?.collision;
  // A chip out from under a tree can stop just across the fringe. Give
  // the next touch more room for dispersion before trying another line.
  const treeExit = boundaryReturn && impact?.kind === "obstacle" && impact.obstacleType === "tree"
    && !!struckTree && distance(prior.from, struckTree.rest) < .1;
  const chip = physicalShortGreenChip({ ...args, pin: target, snapshot, lie: args.lie as ShotLie, stalled, boundaryReturn, treeExit,
    bankReturn: isShortBankReturn(args, target, snapshot.yardsPerTile) });
  if (!chip) return null;
  const club = { name: "Chip", power: chip.power };
  const profile = profileFor(args.capabilities, args.course, snapshot);
  const kind = args.lie === "fairway" ? "approach" : "recovery";
  const intent = evaluateIntent({ ...args, kind, profile }, args.from, chip.target, club, "normal");
  intent.id = `${args.hole.id ?? "hole"}-follow-${args.shotNumber}-chip`;
  intent.flightProfile = chip.flightProfile;
  intent.style = chip.style;
  const direct = open && !routeObstacle(args.course, from, chip.target);
  const selected = withSelectedPreview({ ...args, intent });
  // A landing search does not model airborne contact with a raised face.
  // Independently verify chips climbing out of a cut bank before accepting
  // the otherwise open line; recovery selection can then use wedge loft.
  const elevation = (point: Point) => snapshot.elevations[Math.floor(point.y) * snapshot.width + Math.floor(point.x)] ?? 0;
  if (elevation(target) - elevation(from) >= 2) {
    const contacts = [0, 1, 2].map(index => resolveLivePlanningShot({ snapshot, capabilities: args.capabilities,
      holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1", shotNumber: args.shotNumber,
      from, lie: args.lie, intent: selected, seed: stableHash(`${args.capabilities.seed}:short-bank:${index}`) }));
    if (contacts.every(sample => sample.sharedOutcome?.collision.kind === "terrain" && sample.lieAfter !== "green")) return null;
  }
  if (direct) return args.lie === "deep_rough" ? selected
    : refineShortChip(args, selected) ?? refineLongGreenChip(args, selected) ?? selected;
  // A canopy near the line need not block a chip. Require clear samples;
  // beside the cup, one short fringe miss can accompany two useful returns.
  if (!snapshot.obstacles.some(o => o.type === "tree" && overlapsTreeTrunk(from, o))) {
    const samples = [0, 1, 2].map(index => resolveLivePlanningShot({ snapshot, capabilities: args.capabilities,
      holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1", shotNumber: args.shotNumber,
      from, lie: args.lie, intent: selected, seed: stableHash(`${args.capabilities.seed}:low-line:${index}`) }));
    const productive = (sample: LiveShotOutcome) => sample.holed
      || (playable.has(sample.lieAfter) && distance(sample.rest, target) < distance(from, target))
      || (sample.lieAfter === "green" && Math.floor(sample.rest.x) === Math.floor(target.x)
        && Math.floor(sample.rest.y) === Math.floor(target.y) && distance(sample.rest, target) * snapshot.yardsPerTile <= 5);
    const clear = samples.every(sample => sample.sharedOutcome?.collision.kind === "none" && sample.penaltyStrokes === 0);
    const shortMiss = distance(from, target) * snapshot.yardsPerTile <= 5
      && samples.every(sample => productive(sample)
        || (playable.has(sample.lieAfter) && distance(sample.rest, target) * snapshot.yardsPerTile <= 5))
      && samples.filter(productive).length >= 2;
    if (clear && (samples.every(productive) || shortMiss)) return selected;
  }
  return null;
}

// Two sideways exits can leave the same distance but only one can
// give the golfer a clear next shot. Test the actual rollout on both
// sides before breaking a close tie. Do not consult the next swing seed.
function clearerExit(args: FollowUpArgs, chosen: ShotIntent, candidates: ShotIntent[], pin: Point): ShotIntent {
  const { course, snapshot, capabilities, from, lie, shotNumber } = args;
  const remaining = distance(from, pin) * course.yardsPerTile;
  const projected = expectedLeaveYards(chosen);
  const sideways = (shot: ShotIntent) => shot.club === "Chip" && shot.flightProfile === "low"
    && shot.facts.some(fact => fact.code === "context" && fact.detail.includes("shape:around"));
  if (!snapshot || remaining <= 40 || lie !== "rough" || !sideways(chosen)
    || projected === null || projected < remaining || !routeObstacle(course, from, pin)) return chosen;
  const other = candidates.filter(shot => shot.id !== chosen.id && sideways(shot)
    && shot.hazardRisk <= chosen.hazardRisk && (expectedLeaveYards(shot) ?? Infinity) <= projected + 2
    && recoveryScore(shot, capabilities) <= recoveryScore(chosen, capabilities) + .1);
  if (!other.length) return chosen;
  const clearCount = (intent: ShotIntent) => {
    let clear = 0;
    for (let i = 0; i < 5; i++) {
      const shot = resolveLivePlanningShot({ snapshot, capabilities, from, lie, shotNumber, intent,
        holeId: args.hole.id ?? "hole-1", seed: stableHash(`${capabilities.seed}:sideways-exit:${i}`) });
      if (shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none"
        || !["fairway", "rough", "green"].includes(shot.lieAfter)) return -1;
      if (!routeObstacle(course, shot.rest, pin)) clear++;
    }
    return clear;
  };
  if (clearCount(chosen) > 2) return chosen;
  return other.find(shot => clearCount(shot) === 5) ?? chosen;
}

function ordinaryFollowUp(args: FollowUpArgs): ShotIntent {
  // A shot into a rising bank can stop within the launch cell. Look for
  // a lofted landing beyond the lip before repeating the same low approach.
  const last = args.recentOutcomes?.at(-1);
  const { from, lie, snapshot: frozen, course, capabilities } = args;
  const pin = args.hole.green!;
  const leave = distance(from, pin);
  if (last?.sharedOutcome?.collision.kind === "terrain" && frozen && usesClubShotModel(frozen.shotModel)
    && distance(last.rest, from) < .1 && distance(last.from, from) <= 1
    && (lie === "fairway" || recoveryLies.has(lie)) && leave * course.yardsPerTile > 15) {
    const profile = profileFor(capabilities, course, frozen);
    const reach = Math.min(1, 45 / course.yardsPerTile / leave);
    for (const offset of [0, -4, 4, -10, 10]) {
      const target = pointAt(from, pin, reach, offset);
      if (!inBounds(course, target) || !playable.has(terrainAt(course, target))) continue;
      const exit = recoveryCandidate({ ...args, snapshot: frozen, profile, lie: lie as ShotLie, sampleCount: 1,
        spec: { route: "safe", shape: "over", technique: "flop", flightProfile: "high", target, club: "Sand Wedge", key: "slope" } });
      if (exit?.previewRest && distance(exit.previewRest, from) > .5 && exit.hazardRisk < .25
        && distance(exit.previewRest, pin) < leave) return exit;
    }
  }
  const target = { ...args.hole.green! };
  const fringePutt = args.snapshot && isShortFringePutt(args.lie, leave * args.snapshot.yardsPerTile,
    terrainAt(course, pin), 0, { snapshot: args.snapshot, rest: from, pin });
  if ((args.lie === "green" || fringePutt) && usesClubShotModel(args.snapshot?.shotModel)) {
    const snapshot = args.snapshot ?? liveCourseSnapshot({ course: args.course, teeSet: "member", pinRotation: args.course.activePinRotation ?? "A" });
    const profile = profileFor(args.capabilities, args.course, snapshot);
    const club = chooseClub(args.course, "approach", args.from, target, args.capabilities, "green", snapshot);
    const intent = evaluateIntent({ ...args, kind: "approach", profile }, args.from, target, club, "normal");
    return withSelectedPreview({ ...args, snapshot, intent: { ...intent, id: `${args.hole.id ?? "hole"}-follow-${args.shotNumber}-putt` } });
  }
  const chip = shortApproach(args, target);
  if (chip) return chip;
  const ordinaryLie = args.lie === "tee" || args.lie === "fairway" || args.lie === "green";
  const modernShortObstacleRecovery = hasModernShortObstacleRecovery(args.course, args.from, target, args.snapshot);
  const modernObstacleLine = modernShortObstacleRecovery
    && routeObstacle(args.course, args.from, target) !== null;
  const recoveryCandidates = !ordinaryLie || args.obstacleRecoveryContext === true || modernObstacleLine
    ? generateRecoveryCandidates({ ...args, sampleCount: 1 })
    : [];
  if (recoveryCandidates.length > 0) {
    const latest = args.recentOutcomes?.at(-1);
    const prior = args.recentOutcomes?.at(-2);
    const stalledOpenRecovery = !!latest
      && distance(args.from, target) >= distance(prior?.rest ?? latest.from, target) - .4
      && routeObstacle(args.course, args.from, target) === null;
    let chosen = args.capabilities.riskStyle === "conservative" && !stalledOpenRecovery && !modernShortObstacleRecovery
      ? recoveryCandidates.find((candidate) => candidate.facts.some((fact) => fact.code === "context" && fact.detail.includes("recovery:safe"))) ?? recoveryCandidates[0]
      : recoveryCandidates[0];
    // A single favorable preview can conceal a dispersed trunk strike.
    // Spend the wider ranking only when independent outcomes expose it.
    // Beside the green even one contact warrants the extra check; farther
    // out require both samples so useful long escapes retain their rank.
    const snapshot = args.snapshot;
    if ((modernShortObstacleRecovery || args.obstacleRecoveryContext && usesClubShotModel(snapshot?.shotModel))
      && snapshot && [1, 2].filter(index => {
      const sample = resolveLivePlanningShot({ snapshot, capabilities: args.capabilities,
        holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1", shotNumber: args.shotNumber,
        from: args.from, lie: args.lie, intent: chosen,
        seed: stableHash(`${args.capabilities.seed}:${chosen.id}:${index}`) });
      return sample.sharedOutcome?.collision.kind === "obstacle"
        && sample.sharedOutcome.collision.obstacleType === "tree"
        || sample.sharedOutcome?.collision.kind === "terrain" && distance(sample.rest, args.from) < .5;
    }).length >= (distance(args.from, target) <= 4 ? 1 : 2)) {
      chosen = generateRecoveryCandidates({ ...args, sampleCount: 3 })[0] ?? chosen;
    }
    // A clean sideways departure can strand the next stroke deeper in the
    // wood. When a short rough recovery starts inside a trunk and projects
    // farther from the cup, compare three strikes before accepting the detour.
    const currentYards = leave * course.yardsPerTile;
    const departingTrunk = modernShortObstacleRecovery && snapshot && args.lie === "rough"
      && currentYards <= 40 && (expectedLeaveYards(chosen) ?? 0) > currentYards + 4
      && snapshot.obstacles.some(tree => tree.type === "tree" && overlapsTreeTrunk(args.from, tree));
    if (departingTrunk) {
      const reranked = generateRecoveryCandidates({ ...args, sampleCount: 3 });
      const cycleRisk = !!latest && distance(args.from, target)
        >= distance(prior?.rest ?? latest.from, target) - .4;
      const exitCost = (candidate: ShotIntent) => recoveryScore(candidate, args.capabilities)
        + recoveryProgressPenalty(candidate, currentYards, cycleRisk)
        + ((expectedLeaveYards(candidate) ?? currentYards) >= currentYards - 4 ? .5 : 0);
      chosen = reranked.sort((a, b) => exitCost(a) - exitCost(b) || a.id.localeCompare(b.id))[0] ?? chosen;
    }
    if (modernShortObstacleRecovery) chosen = clearerExit(args, chosen, recoveryCandidates, target);
    const intent: ShotIntent = {
      ...chosen,
      id: `${args.hole.id ?? "hole"}-follow-${args.shotNumber}-${chosen.id.split("-").slice(-2).join("-")}`,
      from: { ...args.from },
    };
    return usesClubShotModel(args.snapshot?.shotModel) ? withSelectedPreview({ ...args, intent }) : intent;
  }
  const snapshot = args.snapshot ?? liveCourseSnapshot({
    course: args.course,
    teeSet: "member",
    pinRotation: args.course.activePinRotation ?? "A",
  });
  const landingCandidates = greenLandingIntents({ ...args, snapshot });
  // A stroke-and-distance replay starts from the same lie. Don't keep
  // attacking a bank that just cost this player a ball. Prefer a different
  // landing with room for rollout, without looking at the next swing seed.
  const misses = args.recentOutcomes?.filter(shot =>
    shot.sharedOutcome?.ruling.penaltyKind === "out_of_bounds" && distance(shot.from, args.from) < .05);
  const safer = misses?.length ? landingCandidates.find(candidate =>
    !misses.some(miss => miss.aim && distance(miss.aim, candidate.target) < .5)
    && candidate.hazardRisk <= landingCandidates[0].hazardRisk
    && candidate.nextShotQuality > 0) : undefined;
  const landing = safer ?? landingCandidates[0];
  if (landing) return withSelectedPreview({
    course: args.course,
    hole: args.hole,
    capabilities: args.capabilities,
    intent: {
      ...landing,
      id: `${args.hole.id ?? "hole"}-follow-${args.shotNumber}-${landing.id.split("-").slice(-3).join("-")}`,
      from: { ...args.from },
    },
    from: args.from,
    lie: args.lie,
    shotNumber: args.shotNumber,
    snapshot,
  });
  const kind: StrategicIntentKind = args.lie === "rough" || args.lie === "deep_rough" || args.lie === "sand" || args.lie === "waste_area"
    ? "recovery"
    : distance(args.from, target) <= 5 ? "approach" : "positional";
  const profile = profileFor(args.capabilities, args.course, snapshot);
  const intent = buildIntent({ course: args.course, hole: { ...args.hole, tee: args.from, green: target }, kind, capabilities: args.capabilities, personality: args.personality, profile, snapshot });
  return withSelectedPreview({
    course: args.course,
    hole: args.hole,
    capabilities: args.capabilities,
    intent: { ...intent, id: `${args.hole.id ?? "hole"}-follow-${args.shotNumber}`, from: { ...args.from } },
    from: args.from,
    lie: args.lie,
    shotNumber: args.shotNumber,
    snapshot: args.snapshot,
  });
}
