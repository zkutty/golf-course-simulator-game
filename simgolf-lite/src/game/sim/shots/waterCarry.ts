import type { Course, Point, Terrain } from "../../models/types";
import type { ClubSpec, GolferProfile } from "../golferProfiles";
import { BALANCE } from "../../balance/balanceConfig";
import { evalShotBase } from "./shotEval";
import { isWaterHazard } from "../../models/terrainRules";
import { courseWithEffectiveSurfaces } from "../../conditions/surfaceCare";
import { scoringTerrainReader } from "./shotSearchDomain";
import type { ShotHandedness, ShotSlopeContext } from "../../models/shotSlope";

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}

function longestWaterRun(course: Course, from: Point, to: Point): number {
  const { width, height, tiles } = course;
  const readTerrain = scoringTerrainReader(course);
  let x = from.x | 0;
  let y = from.y | 0;
  const targetX = to.x | 0;
  const targetY = to.y | 0;
  const dx = Math.abs(targetX - x);
  const dy = -Math.abs(targetY - y);
  const sx = x < targetX ? 1 : -1;
  const sy = y < targetY ? 1 : -1;
  let err = dx + dy;
  let run = 0;
  let best = 0;
  // Walk the Bresenham line after the start tile.
  while (x !== targetX || y !== targetY) {
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
    let terrain: Terrain = "rough";
    if (!(x < 0 || y < 0 || x >= width || y >= height)) {
      const index = y * width + x;
      terrain = readTerrain ? readTerrain(index) : tiles[index];
    }
    if (isWaterHazard(terrain)) {
      run++;
      best = Math.max(best, run);
    } else {
      run = 0;
    }
  }
  return best;
}

export function evalShotWithWaterCarry(args: {
  course: Course;
  from: Point;
  to: Point;
  golfer: GolferProfile;
  club: ClubSpec;
  /** Planning requires reaching the target. Play may aim past the landing point. */
  requireReach?: boolean;
  /** Optional frozen evaluation facts for retained/replayed shots. */
  shotSlope?: ShotSlopeContext;
  /** Temporary compatibility spelling for integrations using `slopeContext`. */
  slopeContext?: ShotSlopeContext;
  handedness?: ShotHandedness;
}) {
  const course = courseWithEffectiveSurfaces(args.course);
  const { from, to, golfer, club } = args;
  const base = evalShotBase({
    from,
    to,
    golfer,
    club,
    course,
    shotSlope: args.shotSlope,
    slopeContext: args.slopeContext,
    handedness: args.handedness,
  });

  // A low expected penalty cannot make an unreachable target a one-shot route.
  // Match the search envelope using the actual slope-adjusted length, including diagonals.
  if (args.requireReach && !(base.utilization <= 1.05)) {
    return { ...base, isValid: false, expectedShotCost: Infinity,
      debug: [...base.debug, "invalid: target beyond carry allowance"] };
  }
  const waterCarryYards = longestWaterRun(course, from, to) * golfer.yardsPerTile;

  if (waterCarryYards > 0) {
    const required = waterCarryYards + BALANCE.shots.water.carryBufferYards;
    if (club.carryYards < required) {
      return {
        ...base,
        isValid: false,
        expectedCarryPenalty: Infinity,
        expectedShotCost: Infinity,
        debug: [...base.debug, `waterCarry=${waterCarryYards.toFixed(0)}y`, `invalid: carry<${required.toFixed(0)}y`],
      };
    }

    // Short miss probability rises when utilization is high. Short miss lands along shot line,
    // and for water carries we approximate that it often splashes.
    const u0 = BALANCE.shots.water.shortMissUtilStart;
    const p = clamp01((base.utilization - u0) / Math.max(1e-6, 1 - u0)) * BALANCE.shots.water.shortMissMaxProb;
    const expectedCarryPenalty = p * BALANCE.shots.water.waterPenaltyStrokes;
    return {
      ...base,
      expectedCarryPenalty,
      expectedShotCost: base.baseStrokeCost + base.expectedLandingPenalty + expectedCarryPenalty,
      debug: [
        ...base.debug,
        `waterCarry=${waterCarryYards.toFixed(0)}y`,
        `shortMissP=${(p * 100).toFixed(0)}%`,
        `carryPen=+${expectedCarryPenalty.toFixed(2)}`,
      ],
    };
  }

  return base;
}


