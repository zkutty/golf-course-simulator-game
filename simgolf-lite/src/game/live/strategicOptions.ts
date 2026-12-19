import { isOwnedTile } from "../estate/estate";
import { usesClubShotModel } from "../rules/shotModelSnapshot";
import { calculateShotStyleEffects, shotStyleForTechnique, type ShotStyleId } from "../rules/shotStyles";
import { createGreenRolloutContext } from "../greens/greenRollout";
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
import { overlapsTreeTrunk, resolveObstacleCollision, type FlightObstacle } from "../rules/obstacleCollision";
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
    const routeBias = args.route === "safe"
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
    // Keep useful full recovery routes when the ball has room to launch.
    // Trade four local bearings for four existing around/under/over routes;
    // the evaluation budget remains fourteen candidates.
    specs.push(...recoverySpecs(course, hole, from).slice(0, 4)
      .map((spec, index) => ({ ...spec, key: `long-${index}` })));
  }
  // Include both sides and outward departures from a prior trunk contact.
  // Fractional targets preserve a short lane on a ten-yard cell grid.
  const forward = unit(from, pin);
  const step = Math.min(2, Math.max(.8, distance(from, pin) * .5));
  for (let index = 0; index < 8; index++) {
    if (longerRecovery && ![2, 3, 5, 6].includes(index)) continue;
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
      apexHeightYards: selection.effects.flight.apexHeightYards,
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
  const expectedStrokes = 1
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
  const names = lie === "green" ? ["Putter", "Chip"] : kind === "hero" ? ["Driver", "3 Wood", "5 Iron"] : kind === "safe" ? ["3 Wood", "5 Iron", "Driver"] : ["Driver", "3 Wood", "5 Iron", "7 Iron", "Pitching Wedge"];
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

function withSelectedPreview(args: {
  course: Course;
  hole: Hole;
  capabilities: GolferCapabilities;
  intent: ShotIntent;
  from: Point;
  lie: string;
  shotNumber: number;
  snapshot?: PlayerRoundCourseSnapshot;
}): ShotIntent {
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
  });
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
  const chosen = args.includeSelectedPreview === false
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
      });
  const rejected: RejectedAlternative[] = ordered.slice(1, 6).map((alternative) => ({
    intentId: alternative.id,
    kind: alternative.kind,
    target: { ...alternative.target },
    score: Number(score(alternative).toFixed(3)),
    expectedStrokes: Number(alternative.expectedStrokes.toFixed(3)),
    reason: landingCandidates.length > 0
      ? score(alternative) > score(chosenCandidate) + .25
        ? "higher expected putts, miss risk, or rollout exposure"
        : "viable green zone, but less aligned with this golfer's capability and risk profile"
      : score(alternative) > score(chosenCandidate) + .25 ? "higher modeled risk or lower next-shot quality" : "slightly less fit for this golfer",
    facts: alternative.facts,
  }));
  return {
    version: 1,
    holeId: args.hole.id ?? `hole-${args.course.holes.indexOf(args.hole) + 1}`,
    par: args.par,
    expectedScore: Number((args.par + score(chosenCandidate) - 1).toFixed(3)),
    chosen,
    rejected,
  };
}

// A one-tile green is only one chip rollout wide. The cup sits at its
// corner under the floor-based rules. Aim inside it and leave room to roll.
function shortGreenTarget(course: Course, pin: Point, from: Point, snapshot: PlayerRoundCourseSnapshot, lie?: ShotLie, insetInterior = false): Point | null {
  if (!usesClubShotModel(snapshot.shotModel) || distance(from, pin) * course.yardsPerTile > 30) return null;
  const x = Math.floor(pin.x), y = Math.floor(pin.y);
  const green = (i: number, j: number) => i >= 0 && i < snapshot.width && j >= 0 && j < snapshot.height
    && snapshot.tiles[j * snapshot.width + i] === "green";
  if (!green(x, y)) return null;
  // The same exposed corner occurs on a larger green when the apron
  // meets both sides of the cup. Keep normal approaches to interior pins.
  const exposed = (lie === "rough" || lie === "deep_rough") && distance(from, pin) * course.yardsPerTile <= 15
    && !green(x - 1, y) && !green(x, y - 1);
  if (!insetInterior && !exposed && (green(x - 1, y) || green(x + 1, y) || green(x, y - 1) || green(x, y + 1))) return null;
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

/** Centerline landing search; no preview or committed outcome RNG is consulted. */
function physicalShortGreenChip(args: {
  course: Course; pin: Point; from: Point; snapshot: PlayerRoundCourseSnapshot;
  lie: ShotLie; capabilities: GolferCapabilities; insetInterior?: boolean;
}): ShortGreenChip | null {
  const inset = shortGreenTarget(args.course, args.pin, args.from, args.snapshot, args.lie, args.insetInterior);
  if (!inset) return null;
  // From just off the surface, the center of a single tile can be
  // farther away than the original lie. Keep room on both sides of the cup.
  // Equivalent eight-yard lies can differ by a few floating-point bits
  // after course rotation. Use the same touch shot in either direction.
  const close = distance(args.from, args.pin) * args.snapshot.yardsPerTile <= 8 + 1e-8;
  const touch = close && (args.lie === "rough" || args.lie === "deep_rough" || args.lie === "fairway");
  const inside = (axis: number) => Math.floor(axis) + (close ? clamp(axis - Math.floor(axis), .32, .68) : .5);
  const center = { x: inside(args.pin.x), y: inside(args.pin.y) };
  const direction = unit(args.from, center);
  const holeId = args.snapshot.holes.find(({ pin }) => pin.x === args.pin.x && pin.y === args.pin.y)?.id;
  if (holeId == null) return null;
  const context = createGreenRolloutContext({
    width: args.snapshot.width, height: args.snapshot.height, tiles: args.snapshot.tiles,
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
  const search = (flightProfile: ShortGreenChip["flightProfile"], style: ShortGreenChip["style"], incumbent?: Point) => {
    const best: { value: (ShortGreenChip & { rest: Point; cost: number; onGreen: boolean; dispersionTiles: number; greenSamples: number }) | null } = { value: null };
    let spread: ReturnType<typeof landingSpread>;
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
        && Math.floor(rollout.rest.x) === Math.floor(center.x)
        && Math.floor(rollout.rest.y) === Math.floor(center.y);
      const rollout = settle(target);
      const onGreen = holdsGreen(rollout);
      let greenSamples = Number(onGreen);
      const finishTarget = touch ? args.pin : center;
      let cost = distance(rollout.rest, finishTarget) + (onGreen ? 0 : 1);
      if (incumbent || touch) {
        spread ??= landingSpread(styled.value.effects.dispersionTiles);
        if (spread) {
          const { along, across } = spread;
          // Probe the expected landing spread, independently of the shot seed.
          // Landing on a fringe next to the green changes the bounce and roll.
          for (const forward of [-along, 0, along]) for (const side of [-across, 0, across]) {
            if (forward === 0 && side === 0) continue;
            const sample = settle({ x: target.x + line.x * forward - line.y * side,
              y: target.y + line.y * forward + line.x * side });
            const sampleOnGreen = holdsGreen(sample);
            greenSamples += Number(sampleOnGreen);
            cost += distance(sample.rest, finishTarget) + (sampleOnGreen ? 0 : 1);
          }
          cost /= 9;
        }
      }
      // A centered rollout can still require landing inches past water.
      // Price that carry using the expected spread of this club and lie.
      if (args.insetInterior) {
        const x = Math.floor(target.x), y = Math.floor(target.y);
        const wet = (tx: number, ty: number) => {
          if (tx < 0 || tx >= args.snapshot.width || ty < 0 || ty >= args.snapshot.height) return false;
          const tile = args.snapshot.tiles[ty * args.snapshot.width + tx];
          return tile === "water" || tile === "wetland";
        };
        const margin = Math.min(wet(x - 1, y) ? target.x - x : 1, wet(x + 1, y) ? x + 1 - target.x : 1,
          wet(x, y - 1) ? target.y - y : 1, wet(x, y + 1) ? y + 1 - target.y : 1);
        if (margin < .5) {
          const scatter = landingSpread(styled.value.effects.dispersionTiles);
          if (scatter) cost += 3 * Math.max(0, Math.min(.5, 1.5 * Math.max(scatter.along, scatter.across)) - margin);
        }
      }
      if (!best.value || (spread && best.value.greenSamples !== greenSamples
        ? greenSamples > best.value.greenSamples : cost < best.value.cost)) {
        best.value = { target, power: selection.power, rest: rollout.rest, cost, onGreen, flightProfile, style,
          dispersionTiles: styled.value.effects.dispersionTiles, greenSamples };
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
      if (!incumbent && best.value?.onGreen && best.value.cost <= .25) return best.value;
    }
    // A partial chip still rolls forward. Permit fringe run-up landings.
    const retreat = Math.min(1.6, distance(args.from, center) * .8);
    for (let index = 0; index <= 6; index++) evaluate({ x: center.x - direction.x * retreat * index / 6,
      y: center.y - direction.y * retreat * index / 6 });
    // Search off the centerline toward the pin. Leave some margin
    // even on the closest row, where landing scatter can cross the edge.
    if (touch) for (const dx of [.75, .375, 0]) for (const dy of [.75, .375, 0]) {
      if (dx === 0 && dy === 0) continue; // Center already sampled above.
      evaluate({ x: center.x + (args.pin.x - center.x) * dx, y: center.y + (args.pin.y - center.y) * dy });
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
    // Keep the nominal plan when only one edge sample favors the adjustment.
    return incumbentSamples !== undefined && (best.value?.greenSamples ?? 0) < incumbentSamples + 2 ? null : best.value;
  };
  const low = search("low", "chip");
  if (!close && low?.onGreen && Math.floor(args.from.x) !== Math.floor(center.x) && Math.floor(args.from.y) !== Math.floor(center.y)
    && hasFlatChipCorridor(args.snapshot, args.from, center, args.lie)) {
    const spread = landingSpread(low.dispersionTiles);
    if (spread) {
      const line = unit(args.from, low.target);
      const cornerX = center.x - Math.sign(direction.x) * .5 - low.target.x;
      const cornerY = center.y - Math.sign(direction.y) * .5 - low.target.y;
      const cornerOffset = Math.hypot((cornerX * line.x + cornerY * line.y) / spread.along,
        (-cornerX * line.y + cornerY * line.x) / spread.across);
      if (cornerOffset <= 1) return search("low", "chip", low.target) ?? low;
    }
  }
  if (!low || (low.onGreen && (!close || low.cost <= .08))) return low;
  // Compare a softer landing if the bump runs through or leaves
  // a long return putt from beside the cup.
  const high = search("high", "straight_run");
  if (!high || high.cost >= low.cost) return low;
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
  preservePreviewStrategy?: boolean;
  recentOutcomes?: readonly (Pick<LiveShotOutcome, "from" | "rest" | "sharedOutcome"> & Partial<Pick<LiveShotOutcome, "aim" | "club" | "penaltyStrokes">>)[];
}

// A ball can stop inside the trunk volume. The physical resolver permits
// departure away from the wood, but an inward swing can stop at the origin.
function pinnedTreeEscape(ordinary: ShotIntent, args: FollowUpArgs): ShotIntent | null {
  const { snapshot, from, capabilities, lie, shotNumber } = args;
  const latest = args.recentOutcomes?.at(-1);
  const pin = args.hole.green;
  if (!snapshot || !pin || !usesClubShotModel(snapshot.shotModel) || !latest
    || distance(latest.rest, from) >= .1 || (lie !== "fairway" && !recoveryLies.has(lie))) return null;
  const blocker = snapshot.obstacles.find(o => o.type === "tree" && overlapsTreeTrunk(from, o));
  if (!blocker) return null;
  const stalled = args.obstacleRecoveryContext && distance(latest.from, latest.rest) < .05;
  const radial = { x: from.x - blocker.x, y: from.y - blocker.y };
  const inward = radial.x * (ordinary.target.x - from.x) + radial.y * (ordinary.target.y - from.y) < 0;
  // Keep a useful outward line until actual contact proves it can stall.
  // A single favorable preview must not override that evidence.
  if (!inward && !stalled) return null;
  const holeId = args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1";
  const simulate = (intent: ShotIntent, seed: number) => resolveLivePlanningShot({
    snapshot, capabilities, holeId, shotNumber, from, lie, intent, seed,
  });
  // A glancing line may already play cleanly. Only intervene on a realized
  // stall or a stationary collision in the independent planning samples.
  if (!stalled && ![0, 1, 2].some(index => {
    const projected = simulate(ordinary, stableHash(`${capabilities.seed}:pin-check:${index}`));
    return projected.sharedOutcome?.collision.kind === "obstacle" && distance(projected.rest, from) < .05;
  })) return null;
  const outward = distance(blocker, from) > .001 ? unit(blocker, from) : unit(pin, from);
  const obstacles = snapshot.obstacles.filter(o => o.type === "tree" || o.type === "bush" || o.type === "rock");
  const profile = profileFor(capabilities, args.course, snapshot);
  let best: { intent: ShotIntent; cost: number } | null = null;
  // After a stall, trade the two grazing lines for angles farther
  // from the trunk. Keep the same number of independent checks.
  const bearings = stalled ? [-22.5, 22.5, -45, 45, 0] : [-67.5, 67.5, -45, 45, 0];
  for (const [index, degrees] of bearings.entries()) {
    const angle = degrees * Math.PI / 180;
    const direction = { x: outward.x * Math.cos(angle) - outward.y * Math.sin(angle),
      y: outward.y * Math.cos(angle) + outward.x * Math.sin(angle) };
    // A short lateral chip leaves room for rollout while opening the next line.
    const target = { x: from.x + direction.x * .8, y: from.y + direction.y * .8 };
    if (!inBounds(args.course, target) || !playable.has(terrainAt(args.course, target))) continue;
    const intent = recoveryCandidate({ ...args, snapshot, profile, lie: lie as ShotLie,
      spec: { route: "safe", shape: "around", target, technique: "normal", flightProfile: "low",
        club: "Chip", style: "chip", key: `escape-${index}` }, sampleCount: 1 });
    if (intent?.previewSeed == null) continue;
    const samples = [simulate(intent, intent.previewSeed),
      ...[1, 2].map(sample => simulate(intent, stableHash(`${capabilities.seed}:escape-check:${index}:${sample}`)))];
    if (samples.some((outcome) => outcome.sharedOutcome?.collision.kind !== "none"
      || outcome.penaltyStrokes > 0 || (!playable.has(outcome.lieAfter) && !outcome.holed)
      || distance(outcome.rest, from) < .4
      || distance(outcome.rest, blocker) < distance(from, blocker) + .6)) continue;
    const clearance = Math.min(...samples.map((outcome) =>
      obstacles.reduce((nearest, obstacle) => Math.min(nearest, distance(outcome.rest, obstacle)), Infinity)));
    const remaining = samples.reduce((sum, outcome) => sum + distance(outcome.rest, pin), 0) / samples.length;
    const cost = remaining + Math.max(0, 1.2 - clearance) * 4;
    if (!best || cost < best.cost) best = { intent: { ...intent,
      id: `${args.hole.id ?? "hole"}-follow-${shotNumber}-escape-${index}`,
      facts: [...intent.facts.slice(0, 11), { code: "context", detail: "escape:tree-clearance" }] }, cost };
  }
  return best?.intent ?? null;
}

export function followUpIntent(args: FollowUpArgs): ShotIntent {
  const ordinary = ordinaryFollowUp(args);
  return pinnedTreeEscape(ordinary, args) ?? ordinary;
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
  const stalled = recent?.length === 2 && recent.every(shot =>
    shot.club === "Chip" && !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"
    && shot.aim && recent[0].aim && distance(shot.aim, recent[0].aim) < .05
    && distance(shot.from, target) * snapshot.yardsPerTile <= 30
    && distance(shot.from, shot.rest) * snapshot.yardsPerTile <= 12);
  // A clean approach that stops on the apron gives us a known lie.
  // Run the landing and rollout search on the first chip, before a
  // generic recovery can bounce back and forth along the fringe.
  const approach = recent?.at(-1);
  const apron = !args.preservePreviewStrategy && open && (args.lie === "rough" || args.lie === "fairway")
    && approach?.club != null && approach.club !== "Putter"
    && (approach.club !== "Chip" || distance(from, target) * snapshot.yardsPerTile > 8)
    && approach.penaltyStrokes === 0 && last?.kind === "none" && distance(approach.rest, from) < .01;
  const chip = physicalShortGreenChip({ ...args, pin: target, snapshot, lie: args.lie as ShotLie,
    insetInterior: stalled || apron });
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
  if (direct) return selected;
  // A canopy near the line need not block a chip. Require three clear
  // samples that gain ground or leave a short putt on the target green.
  if (!snapshot.obstacles.some(o => o.type === "tree" && overlapsTreeTrunk(from, o))
    && [0, 1, 2].every(index => {
      const sample = resolveLivePlanningShot({ snapshot, capabilities: args.capabilities,
        holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1", shotNumber: args.shotNumber,
        from, lie: args.lie, intent: selected, seed: stableHash(`${args.capabilities.seed}:low-line:${index}`) });
      return sample.sharedOutcome?.collision.kind === "none" && sample.penaltyStrokes === 0
        && (sample.holed || (playable.has(sample.lieAfter) && distance(sample.rest, target) < distance(from, target))
          || (sample.lieAfter === "green" && Math.floor(sample.rest.x) === Math.floor(target.x)
            && Math.floor(sample.rest.y) === Math.floor(target.y) && distance(sample.rest, target) * snapshot.yardsPerTile <= 5));
    })) return selected;
  return null;
}

function ordinaryFollowUp(args: FollowUpArgs): ShotIntent {
  const target = { ...args.hole.green! };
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
    if (modernShortObstacleRecovery && snapshot && [1, 2].filter(index => {
      const sample = resolveLivePlanningShot({ snapshot, capabilities: args.capabilities,
        holeId: args.hole.id ?? snapshot.holes[0]?.id ?? "hole-1", shotNumber: args.shotNumber,
        from: args.from, lie: args.lie, intent: chosen,
        seed: stableHash(`${args.capabilities.seed}:${chosen.id}:${index}`) });
      return sample.sharedOutcome?.collision.kind === "obstacle"
        && sample.sharedOutcome.collision.obstacleType === "tree";
    }).length >= (distance(args.from, target) <= 4 ? 1 : 2)) {
      chosen = generateRecoveryCandidates({ ...args, sampleCount: 3 })[0] ?? chosen;
    }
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
  // A routing waypoint is a layup on the way to the green. Never turn
  // back to it or hit a minimum-power wood at it from the same landing area.
  const remaining = distance(args.from, target);
  const waypoints = args.hole.waypoints?.filter(point =>
    distance(point, target) < remaining - 1 && distance(args.from, point) * snapshot.yardsPerTile > 35);
  const intent = buildIntent({ course: args.course, hole: { ...args.hole, tee: args.from, green: target, waypoints },
    kind, capabilities: args.capabilities, personality: args.personality, profile, snapshot });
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
