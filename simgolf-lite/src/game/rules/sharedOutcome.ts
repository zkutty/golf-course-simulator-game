import { ballTerrainAt } from "../geometry/bunkerContact";
import { isPlayableShotLie } from "./shotEffects";
import type { ClubImpactV1 } from "./shotStyles";
import type { Point } from "../models/types";
import type { PlayerShotTrace } from "../models/playerProTypes";
import type { CalculatedShotEffects } from "./shotEffects";
import type { AppliedShotWindV1 } from "./shotEnvironment";
import {
  deriveShotRuling,
  distanceBetween,
  type PenaltyRulesSnapshot,
} from "./penaltyAreas";
import {
  decodeControlledRoundSnapshotV2,
  type ControlledRoundSnapshotV2,
  type HolePenaltyClassification,
} from "./roundSnapshot";
import type {
  ReliefResolution,
  ShotRuling,
  SharedShotOutcome,
  AppliedDispersionV1,
} from "./contracts";
import {
  resolveObstacleCollision,
  sampleAuthoritativeFlightGeometry,
  flightPeakProgress,
  type ObstacleCollisionInput,
} from "./obstacleCollision";
import {
  freeDrop, resolveRelief,
  type ReliefCandidateSeed,
} from "./relief";

function rounded(value: number): number {
  return Number(value.toFixed(6));
}

function midpoint(from: Point, to: Point): Point {
  return {
    x: rounded(from.x + (to.x - from.x) * 0.5),
    y: rounded(from.y + (to.y - from.y) * 0.5),
  };
}

function fallbackRuling(args: {
  holed: boolean;
  legacyPenaltyStrokes: number;
}): ShotRuling {
  const penalty = args.legacyPenaltyStrokes > 0;
  return {
    status: args.holed ? "holed" : penalty ? "penalty" : "in_play",
    penaltyKind: penalty ? "penalty_area" : "none",
    penaltyStrokes: penalty ? 1 : 0,
    penaltyComponentId: null,
    penaltyAreaClassification: null,
    referencePoint: null,
    crossingPoint: null,
  };
}

function fallbackRelief(args: {
  ruling: ShotRuling;
  physicalRest: Point;
}): ReliefResolution {
  if (args.ruling.status !== "penalty") {
    return {
      status: "not_required",
      type: "none",
      candidates: [],
      selectedCandidateId: null,
      finalPosition: args.physicalRest,
    };
  }
  return {
    status: "unavailable",
    type: "none",
    candidates: [],
    selectedCandidateId: null,
    finalPosition: null,
  };
}

function holeClassification(
  snapshot: ControlledRoundSnapshotV2,
  holeId: string,
): HolePenaltyClassification | null {
  return snapshot.holeClassifications.find((candidate) => candidate.holeId === holeId) ?? null;
}

function unitDirection(from: Point, to: Point): Point | null {
  const length = distanceBetween(from, to);
  if (!Number.isFinite(length) || length <= 1e-9) return null;
  return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}

function candidatePoint(base: Point, direction: Point, distance: number): Point {
  return {
    x: rounded(base.x + direction.x * distance),
    y: rounded(base.y + direction.y * distance),
  };
}

/**
 * Produce a small, stable candidate set. `resolveRelief` remains the sole
 * owner of legality and selection; this function only supplies geometry seeds.
 */
export function generateReliefCandidateSeeds(args: {
  ruling: ShotRuling;
  hole: Point;
  physicalRest: Point;
  previousPosition: Point | null;
  clubLengthTiles: number;
}): readonly ReliefCandidateSeed[] {
  const candidates: ReliefCandidateSeed[] = [];
  if (args.previousPosition !== null) {
    candidates.push({
      id: "stroke-and-distance",
      type: "stroke_and_distance",
      position: { ...args.previousPosition },
      expectedNextShotCost: 100 + distanceBetween(args.previousPosition, args.hole),
    });
  }

  const reference = args.ruling.referencePoint ?? args.ruling.crossingPoint;
  const direction = reference ? unitDirection(args.hole, reference) : null;
  if (reference && direction) {
    const scale = Math.max(0.25, Math.min(1, args.clubLengthTiles));
    for (const [index, multiplier] of [0, 0.5, 1, 2].entries()) {
      const position = candidatePoint(reference, direction, scale * multiplier);
      candidates.push({
        id: `back-on-line-${index}`,
        type: "back_on_line",
        position,
        expectedNextShotCost: 2 + distanceBetween(position, args.hole) / 100,
      });
    }

    const perpendicular = { x: -direction.y, y: direction.x };
    const lateralDistance = Math.max(0.25, Math.min(args.clubLengthTiles, 4));
    for (const [index, sign] of [-1, 1, -2, 2].entries()) {
      const position = candidatePoint(reference, perpendicular, lateralDistance * sign / Math.abs(sign));
      candidates.push({
        id: `lateral-${index}`,
        type: "lateral",
        position,
        expectedNextShotCost: 1 + distanceBetween(position, args.hole) / 100,
      });
    }
  }
  return candidates;
}

export interface SharedRulesResolution {
  ruling: ShotRuling;
  relief: ReliefResolution;
  finalPosition: Point;
  usedFrozenSnapshot: boolean;
}

// A disconnected patch is only a wrong green if it contains another pin.
// A shared putting surface remains playable from either end.
function wrongGreen(tiles: readonly string[], width: number, rest: Point, pin: Point, holes: readonly { pin: Point }[]): boolean {
  const cell = (p: Point) => Math.floor(p.y) * width + Math.floor(p.x);
  const target = cell(pin);
  if (holes.length < 2 || tiles[target] !== "green" || cell(rest) === target) return false;
  const cells = new Set([cell(rest)]);
  for (const i of cells) {
    if (i === target) return false;
    const x = i % width;
    for (const j of [i - width, i + width, x ? i - 1 : i, x + 1 < width ? i + 1 : i]) {
      if (tiles[j] === "green") cells.add(j);
    }
  }
  return holes.some(h => cells.has(cell(h.pin)));
}

// Candidate shots share the same immutable round map. Keep derived data
// out of the save and let it expire with the round. A shallow freeze is
// insufficient because a changed classification can change the ruling.
type ShotRules = { snapshot: ControlledRoundSnapshotV2; geometry: PenaltyRulesSnapshot };
const roundMaps = new WeakMap<object, ShotRules>();

function rulesForShot(value: unknown): ShotRules | null {
  if (!value || typeof value !== "object") return null;
  const cached = roundMaps.get(value);
  if (cached) return cached;
  const decoded = decodeControlledRoundSnapshotV2(value);
  if (!decoded.ok) return null;
  const { snapshot, inBounds, penaltyComponents, components } = decoded.value;
  const geometry = { width: snapshot.width, height: snapshot.height, inBounds, penaltyComponents, components };
  const rules = { snapshot, geometry };
  const holes = (value as ControlledRoundSnapshotV2).holeClassifications;
  if (Object.isFrozen(value) && Object.isFrozen(holes)
    && holes.every(h => Object.isFrozen(h) && Object.isFrozen(h.red) && Object.isFrozen(h.yellow))) {
    Object.freeze(inBounds);
    Object.freeze(penaltyComponents);
    for (const component of components) Object.freeze(component);
    Object.freeze(components);
    Object.freeze(geometry);
    roundMaps.set(value, rules);
  }
  return rules;
}

/** Resolve the frozen map and relief contract without throwing on old saves. */
export function resolveSharedRules(args: {
  rulesSnapshot?: unknown;
  /** Frozen effective surfaces, using the same cell convention as the next shot. */
  tiles?: readonly string[];
  holes?: readonly { pin: Point }[];
  yardsPerTile?: number;
  holeId: string;
  hole: Point;
  previousPosition: Point | null;
  physicalRest: Point;
  rollPath: readonly Point[];
  clubLengthTiles: number;
  holed: boolean;
  legacyPenaltyStrokes?: number;
}): SharedRulesResolution {
  const fallback = (): SharedRulesResolution => {
    const ruling = fallbackRuling({
      holed: args.holed,
      legacyPenaltyStrokes: args.legacyPenaltyStrokes ?? 0,
    });
    const relief = fallbackRelief({ ruling, physicalRest: args.physicalRest });
    return {
      ruling,
      relief,
      finalPosition: args.physicalRest,
      usedFrozenSnapshot: false,
    };
  };

  const map = rulesForShot(args.rulesSnapshot);
  if (!map) return fallback();
  const classification = holeClassification(map.snapshot, args.holeId);
  if (!classification) return fallback();
  const rulesSnapshot = map.geometry;
  const derived = deriveShotRuling({
    snapshot: rulesSnapshot,
    holeClassification: classification,
    rollPath: args.rollPath,
  });
  if (!derived.ok) return fallback();
  const ruling: ShotRuling = args.holed && derived.value.status === "in_play"
    ? { ...derived.value, status: "holed" }
    : derived.value;
  const candidates = ruling.status === "penalty"
    ? generateReliefCandidateSeeds({ ...args, ruling })
    : [];
  const tileAt = (p: Point) => args.tiles?.[Math.floor(p.y) * rulesSnapshot.width + Math.floor(p.x)];
  const surface = tileAt(args.physicalRest);
  // A ball beyond the curved lip can sit on the adjoining green while its
  // rules cell still says sand. Use the same surface as the next shot, and
  // only project the cell for the connectivity check. Relief starts at rest.
  const greenLip = surface === "sand" && args.tiles && args.holes
    && args.holes.length > 1 && ballTerrainAt({ tiles: args.tiles, width: rulesSnapshot.width,
      height: rulesSnapshot.height }, args.physicalRest) === "green";
  const otherGreen = (surface === "green" || greenLip) && args.tiles && args.holes && wrongGreen(args.tiles, rulesSnapshot.width,
    greenLip ? { x: args.physicalRest.x + .5, y: args.physicalRest.y + .5 } : args.physicalRest,
    args.hole, args.holes);
  const relief = ruling.status === "in_play" && args.tiles && (surface === "path" || otherGreen)
    ? freeDrop(otherGreen ? "wrong_green_drop" : "path_drop", rulesSnapshot, args.tiles,
      args.physicalRest, args.hole, args.yardsPerTile ?? 1)
    : resolveRelief({
      canPlay: point => !args.tiles || isPlayableShotLie(tileAt(point) ?? ""),
      snapshot: rulesSnapshot,
      ruling,
      hole: args.hole,
      physicalRest: args.physicalRest,
      previousPosition: args.previousPosition,
      clubLengthYards: Math.max(0.25, args.clubLengthTiles),
      candidates,
    });
  return {
    ruling,
    relief,
    finalPosition: relief.status === "resolved" && relief.finalPosition
      ? relief.finalPosition
      : args.physicalRest,
    usedFrozenSnapshot: true,
  };
}

/**
 * Adapts physical shot effects and the resolved M50 rules result into the
 * shared payload consumed by Player Pro, live rounds, previews, and replays.
 */
export function createSharedShotOutcome(args: {
  trace: PlayerShotTrace;
  effects: CalculatedShotEffects;
  requestedCarryYards: number;
  requestedDispersionTiles: number;
  physicalRest?: Point;
  ruling?: ShotRuling;
  relief?: ReliefResolution;
  finalPosition?: Point;
  /** Optional frozen physical context for authoritative terrain/obstacle checks. */
  obstacleCollision?: Omit<ObstacleCollisionInput, "from" | "to" | "flight">;
  appliedWind?: AppliedShotWindV1;
  appliedDispersion?: AppliedDispersionV1;
  resolvedObstacle?: import("./obstacleCollision").ObstacleCollisionResolution;
  impact?: ClubImpactV1;
}): SharedShotOutcome {
  const { trace, effects } = args;
  const ruling = args.ruling ?? fallbackRuling({ holed: trace.holed, legacyPenaltyStrokes: trace.penaltyStrokes });
  const relief = args.relief ?? fallbackRelief({ ruling, physicalRest: trace.rest });
  const finalPosition = args.finalPosition ?? trace.rest;
  const obstacleResolution = args.resolvedObstacle ?? (args.obstacleCollision
    ? resolveObstacleCollision({
      ...args.obstacleCollision,
      from: trace.from,
      to: trace.landing,
      flight: {
        profile: effects.flight.profile,
        apexHeightYards: effects.flight.apexHeightYards,
        apexFraction: effects.flight.apexFraction,
      },
    })
    : null);
  const retained = obstacleResolution?.retained;
  const geometry = retained?.geometry;
  const apexTime = geometry && geometry.apexHeightYards > 0
    ? Math.max(0, Math.min(retained!.endSampleIndex / retained!.sampleDivisions, flightPeakProgress(geometry))) : 0;
  return {
    rulesVersion: 1,
    lieEffect: effects.lieEffect,
    requestedCarryYards: rounded(args.requestedCarryYards),
    effectiveCarryYards: rounded(trace.carryYards),
    requestedDispersionTiles: rounded(args.requestedDispersionTiles),
    effectiveDispersionTiles: rounded(effects.dispersionTiles),
    flight: {
      profile: effects.flight.profile,
      launchAngleDegrees: effects.flight.launchAngleDegrees,
      apexHeightYards: effects.flight.apexHeightYards,
      apexPosition: geometry ? sampleAuthoritativeFlightGeometry(geometry, apexTime).point : midpoint(trace.from, trace.landing),
      carryEnd: { ...trace.landing },
      clearance: obstacleResolution?.clearance ?? [],
    },
    collision: obstacleResolution?.collision ?? { kind: "none" },
    physicalRest: { ...(args.physicalRest ?? trace.rest) },
    ruling,
    relief,
    finalPosition: { ...finalPosition },
    ...(args.impact ? { impact: args.impact } : {}),
    ...(args.appliedWind ? { appliedWind: args.appliedWind } : {}),
    ...(args.appliedDispersion ? { appliedDispersion: args.appliedDispersion } : {}),
  };
}
