import type { RetainedShotMotionV1 } from "../rules/shotMotion";
import { resolvePuttSequence, validPuttSequence, type Gimme, type PuttFallback, type PuttOwner } from "./puttSequence";
import type { Point } from "../models/types";
import type { PlayerRoundCourseSnapshot, PlayerProSkills } from "../models/playerProTypes";
import { mulberry32 } from "../../utils/rng";
import { createGreenRolloutSurfaceSampler, sampleGreenRolloutSurface, type GreenRolloutV1 } from "./greenRollout";
import { overlapsGroundObstacle, ELEVATION_STEP_YARDS } from "../rules/obstacleCollision";

/** Immutable automatic-putting result retained with the shot that reached green. */
export interface GreenPuttingV1 {
  version: 1;
  seed: number;
  putts: number;
  /** Absent on legacy count-only results. Each new stroke owns its actual rest and timing. */
  strokes?: RetainedShotMotionV1[];
  cup?: Point;
  /** Counts as one putt in addition to the retained, physically played strokes. */
  gimme?: Gimme;
  /** Pickups retain all attempts and never claim a cup event. */
  fallback?: PuttFallback;
  leaveDistanceYards: number;
  breakTiles: number;
  pinDifficulty: number;
  realizedSpeedFeet: number;
  effectiveMoisture: number;
  wear: number;
  puttingSkill: number;
  consistency: number;
}

export interface GreenPuttingEstimate {
  expectedPutts: number;
  leaveDistanceYards: number;
  breakTiles: number;
  pinDifficulty: number;
  realizedSpeedFeet: number;
  effectiveMoisture: number;
  wear: number;
}

const clamp = (value: number, minimum = 0, maximum = 1) => Math.max(minimum, Math.min(maximum, value));
const round = (value: number, places = 3) => Number(value.toFixed(places));

function surfaceFacts(args: {
  snapshot: PlayerRoundCourseSnapshot;
  holeId: string;
  rest: Point;
  rollout?: GreenRolloutV1;
}, pinGradient?: Point) {
  const hole = args.snapshot.holes.find((candidate) => candidate.id === args.holeId) ?? args.snapshot.holes[0];
  const pin = hole?.pin ?? args.rest;
  const leaveDistanceYards = Math.hypot(args.rest.x - pin.x, args.rest.y - pin.y) * Math.max(1, args.snapshot.yardsPerTile);
  const gradient = pinGradient ?? sampleGreenRolloutSurface({
    width: args.snapshot.width,
    height: args.snapshot.height,
    tiles: args.snapshot.tiles,
    elevations: args.snapshot.elevations,
    holes: args.snapshot.holes.map((item) => ({ id: item.id, green: item.pin })),
    greenSurface: args.snapshot.greenSnapshot?.surface,
    greenProgram: args.snapshot.greenSnapshot?.program,
    greenLocalState: args.snapshot.greenSnapshot?.localState,
  }, args.snapshot.greenSnapshot?.surface, pin).gradient;
  const pinDifficulty = clamp(Math.hypot(gradient.x, gradient.y) * .78 + Math.abs(args.rollout?.breakTiles ?? 0) * .018, 0, 1);
  const effectiveMoisture = args.rollout?.evidence.effectiveMoisture ?? .5;
  const wear = args.snapshot.greenSnapshot?.localState?.holes?.find((item) => item.holeId === args.holeId)?.wear ?? 0;
  return {
    leaveDistanceYards: round(leaveDistanceYards, 2),
    breakTiles: round(Math.abs(args.rollout?.breakTiles ?? 0), 3),
    pinDifficulty: round(pinDifficulty, 3),
    realizedSpeedFeet: round(args.rollout?.evidence.realizedSpeedFeet ?? 9, 2),
    effectiveMoisture: round(effectiveMoisture, 3),
    wear: round(wear, 3),
  };
}

/** Planning-only information. It intentionally consumes no seed and exposes no outcome. */
export function estimateAutomaticPutts(args: {
  snapshot: PlayerRoundCourseSnapshot;
  holeId: string;
  rest: Point;
  rollout?: GreenRolloutV1;
  skills: Pick<PlayerProSkills, "putting" | "shortGame"> & Partial<Pick<PlayerProSkills, "recovery">>;
}): GreenPuttingEstimate {
  const facts = surfaceFacts(args);
  const puttingSkill = clamp((args.skills.putting + args.skills.shortGame * .2) / 120, 0, 1);
  const difficulty = clamp(
    facts.leaveDistanceYards / 35
    + facts.breakTiles / 8
    + facts.pinDifficulty * .55
    + Math.abs(facts.realizedSpeedFeet - 10.5) * .045
    + facts.effectiveMoisture * .08
    + facts.wear * .14
    - puttingSkill * .52,
    0,
    1.8,
  );
  return { ...facts, expectedPutts: round(clamp(1.45 + difficulty, 1, 2.95), 2) };
}

/**
 * The only outcome resolver for automatic putting. It receives only frozen
 * shot/round facts and a supplied seed, making resolved sequences save-safe.
 */
export function resolveAutomaticPutts(args: {
  snapshot: PlayerRoundCourseSnapshot;
  holeId: string;
  rest: Point;
  rollout?: GreenRolloutV1;
  skills: Pick<PlayerProSkills, "putting" | "shortGame" | "recovery">;
  seed: number;
  /** Pass the committed approach identity to simulate individual attempts. */
  owner?: PuttOwner;
  allowPublicGimme?: boolean;
}): GreenPuttingV1 {
  const puttingSkill = clamp((args.skills.putting + args.skills.shortGame * .2) / 120, 0, 1);
  const consistency = clamp((args.skills.putting * .6 + args.skills.recovery * .4) / 100, 0, 1);
  const base = {
    version: 1 as const,
    seed: args.seed >>> 0,
    puttingSkill: round(puttingSkill, 3),
    consistency: round(consistency, 3),
  };
  if (args.owner) {
    const { pinGradient, ...sequence } = resolvePuttSequence({ ...args, owner: args.owner, puttingSkill, consistency });
    return { ...base, ...surfaceFacts(args, pinGradient), ...sequence };
  }
  // Preserve historical count resolution for older shot models only.
  const estimate = estimateAutomaticPutts(args);
  const rng = mulberry32(args.seed >>> 0);
  const variance = (rng() - .5) * (1.15 - consistency * .72);
  const pressure = estimate.expectedPutts - 2 + variance - puttingSkill * .12;
  const putts: 1 | 2 | 3 = pressure <= -.45 ? 1 : pressure >= .52 ? 3 : 2;
  return {
    version: 1,
    seed: args.seed >>> 0,
    putts,
    leaveDistanceYards: estimate.leaveDistanceYards,
    breakTiles: estimate.breakTiles,
    pinDifficulty: estimate.pinDifficulty,
    realizedSpeedFeet: estimate.realizedSpeedFeet,
    effectiveMoisture: estimate.effectiveMoisture,
    wear: estimate.wear,
    puttingSkill: base.puttingSkill,
    consistency: base.consistency,
  };
}

export function isValidGreenPutting(value: unknown): value is GreenPuttingV1 {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as GreenPuttingV1;
  if (candidate.version !== 1 || !Number.isSafeInteger(candidate.seed)
    || !["leaveDistanceYards", "breakTiles", "pinDifficulty", "realizedSpeedFeet", "effectiveMoisture", "wear", "puttingSkill", "consistency"]
      .every((key) => Number.isFinite(candidate[key as keyof GreenPuttingV1]))) return false;
  if (candidate.strokes === undefined) {
    return candidate.gimme === undefined && candidate.cup === undefined && candidate.fallback === undefined && [1, 2, 3].includes(candidate.putts);
  }
  if (candidate.seed < 0 || candidate.seed > 0xffffffff || candidate.breakTiles < 0
    || candidate.realizedSpeedFeet < 5.5 || candidate.realizedSpeedFeet > 15.5
    || [candidate.pinDifficulty, candidate.effectiveMoisture, candidate.wear, candidate.puttingSkill, candidate.consistency]
      .some((v) => v < 0 || v > 1)
    || !validPuttSequence(candidate.strokes, candidate.cup, candidate.seed, candidate.putts, candidate.fallback, candidate.gimme)) return false;
  const first = candidate.strokes[0];
  const from = first?.from.point ?? candidate.gimme!.from;
  const cup = candidate.cup!;
  return candidate.leaveDistanceYards === round(Math.hypot(from.x - cup.x, from.y - cup.y)
    * Math.max(1, first?.units.yardsPerTile ?? candidate.gimme!.yardsPerTile), 2);
}

export function isValidGreenPuttingForShot(
  value: unknown, owner: PuttOwner & { holeId: string; rest: Point; pin?: Point; seed?: number; yardsPerTile?: number; publicLieAfter?: string },
): value is GreenPuttingV1 {
  if (!isValidGreenPutting(value)) return false;
  if (!value.strokes) return true; // Historical aggregate.
  const first = value.strokes[0];
  if (value.gimme && (!owner.publicLieAfter || owner.seed === undefined || owner.yardsPerTile === undefined
    || (!first && owner.publicLieAfter !== "green"))) return false;
  const from = first?.from.point ?? value.gimme!.from;
  return !!owner.rest && from.x === owner.rest.x && from.y === owner.rest.y
    && (!first || (first.identity.shotId === `${owner.shotId}-putt-1` && first.identity.shotNumber === owner.shotNumber + 1
      && first.identity.holeId === owner.holeId))
    && (owner.seed === undefined || value.seed === ((owner.seed ^ 0x640a77) >>> 0))
    && (owner.yardsPerTile === undefined || (first?.units.yardsPerTile ?? value.gimme!.yardsPerTile) === owner.yardsPerTile)
    && (!owner.pin || (value.cup!.x === owner.pin.x && value.cup!.y === owner.pin.y));
}


/** A cup on the edge of its tile can have a short, playable fringe leave. */
export function isShortFringePutt(
  lie: string, distanceYards: number, pinLie: string, penaltyStrokes: number,
  line?: { snapshot: PlayerRoundCourseSnapshot; rest: Point; pin: Point },
): boolean {
  if (lie !== "fairway" || pinLie !== "green" || penaltyStrokes !== 0 || !Number.isFinite(distanceYards) || distanceYards < 0 || !line) return false;
  // A longer putt needs an unobstructed, level apron sharing a full edge
  // with the cup tile. Never cut diagonally over an uninspected third lie.
  if (distanceYards > Math.min(5, line.snapshot.yardsPerTile / 2)) return false;
  const { pin, rest, snapshot } = line;
  const x = Math.floor(rest.x), y = Math.floor(rest.y);
  const px = Math.floor(pin.x), py = Math.floor(pin.y);
  if (distanceYards > 1 && Math.abs(px - x) + Math.abs(py - y) !== 1) return false;
  // Do not start along a second seam where even a small miss hits rough.
  const across = x === px ? rest.x - x : rest.y - y;
  if (distanceYards > 1 && Math.min(across, 1 - across) * snapshot.yardsPerTile < .5) return false;
  if (snapshot.elevations[y * snapshot.width + x] !== snapshot.elevations[py * snapshot.width + px]) return false;
  const sample = createGreenRolloutSurfaceSampler({ ...snapshot, holes: [{ id: "fringe", green: pin }] }, snapshot.greenSnapshot?.surface);
  // Even a tap-in must inspect the actual ground. A short diagonal may cross
  // a third tile, and fine green sculpting can hide a lip on otherwise level tiles.
  const count = Math.max(2, Math.ceil(distanceYards / .1));
  for (let index = 0; index <= count; index++) {
    const point = { x: rest.x + (pin.x - rest.x) * index / count, y: rest.y + (pin.y - rest.y) * index / count };
    if (point.x < 0 || point.y < 0 || point.x >= snapshot.width || point.y >= snapshot.height) return false;
    const tile = snapshot.tiles[Math.floor(point.y) * snapshot.width + Math.floor(point.x)];
    const surface = sample(point);
    if (tile !== "fairway" && tile !== "green"
      || surface.terrain !== "fairway" && surface.terrain !== "green"
      || Math.hypot(surface.gradient.x, surface.gradient.y) * ELEVATION_STEP_YARDS / snapshot.yardsPerTile > .08
      || snapshot.obstacles.some(obstacle => obstacle.type === "tree" || obstacle.type === "bush" || obstacle.type === "rock"
        ? overlapsGroundObstacle(point, obstacle, obstacle.type)
        : Math.hypot(point.x - obstacle.x, point.y - obstacle.y) <= .75)) return false;
  }
  return true;
}
