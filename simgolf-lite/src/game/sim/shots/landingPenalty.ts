import type { Course, Terrain } from "../../models/types";
import type { Point } from "../../models/types";
import { BALANCE } from "../../balance/balanceConfig";
import { getBiomeDefinition } from "../../models/biomes";
import { courseWithEffectiveSurfaces } from "../../conditions/surfaceCare";
import { scoringTerrainReader } from "./shotSearchDomain";

function clamp(x: number, a: number, b: number) {
  return Math.max(a, Math.min(b, x));
}

export interface LandingPenaltyResult {
  expectedPenalty: number;
  probs: Partial<Record<Terrain, number>>;
}

export function computeExpectedLandingPenalty(args: {
  course: Course;
  target: Point;
  dispersionTiles: number;
}): LandingPenaltyResult {
  const course = courseWithEffectiveSurfaces(args.course);
  const { width, height, tiles } = course;
  const readTerrain = scoringTerrainReader(course);
  const { target } = args;
  const r0 = Math.max(0.5, args.dispersionTiles);
  const r = Math.min(BALANCE.shots.landing.maxRadiusTiles, Math.ceil(r0));
  const radiusSquared = r0 * r0;

  // Simple Gaussian-ish weight: closer tiles more likely.
  const sigma = Math.max(0.8, r0 * 0.55);
  const twoSigma2 = 2 * sigma * sigma;

  let totalW = 0;
  const weightByTerrain: Partial<Record<Terrain, number>> = {};

  for (let dy = -r; dy <= r; dy++) {
    const y = target.y + dy;
    const outsideRow = y < 0 || y >= height;
    const rowOffset = y * width;
    for (let dx = -r; dx <= r; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 > radiusSquared) continue;
      const w = Math.exp(-d2 / twoSigma2);
      totalW += w;
      const x = target.x + dx;
      let terrain: Terrain = "rough";
      if (!(outsideRow || x < 0 || x >= width)) {
        const index = rowOffset + x;
        terrain = readTerrain ? readTerrain(index) : tiles[index];
      }
      weightByTerrain[terrain] = (weightByTerrain[terrain] ?? 0) + w;
    }
  }

  const probs: Partial<Record<Terrain, number>> = {};
  let expected = 0;
  const pen = BALANCE.shots.landing.penaltyStrokes;
  // Theme flavor (ZKU-166): links fescue punishes a little harder. Data-only
  // and neutral (×1) for parkland/desert.
  const deepRoughMult = BALANCE.themes[getBiomeDefinition(course.theme).key].deepRoughPenaltyMult;

  if (totalW <= 0) {
    return { expectedPenalty: 0, probs: {} };
  }

  for (const [k, w] of Object.entries(weightByTerrain) as Array<[Terrain, number]>) {
    const p = clamp(w / totalW, 0, 1);
    probs[k] = p;
    expected += p * (pen[k] ?? 0) * (k === "deep_rough" ? deepRoughMult : 1);
  }

  return { expectedPenalty: expected, probs };
}



