import { BALANCE } from "../balance/balanceConfig";
import type { Course, Obstacle, Terrain } from "./types";

export const WATER_HAZARD_TERRAINS = ["water", "wetland"] as const satisfies readonly Terrain[];

export function isWaterHazard(terrain: Terrain | null | undefined): boolean {
  return terrain === "water" || terrain === "wetland";
}

export function isWalkableTerrain(terrain: Terrain): boolean {
  return Number.isFinite(BALANCE.terrain.walkingCost[terrain]);
}

export function terrainWalkingCost(terrain: Terrain): number {
  return BALANCE.terrain.walkingCost[terrain];
}

/** Fairway brushes route around every placed tee and pin, including alternate
 * setups. Other terrain tools retain their explicit replacement semantics. */
export function occupiedMarkerIndices(course: Course): ReadonlySet<number> {
  const indices = new Set<number>();
  for (const hole of course.holes) {
    const points = [hole.tee, hole.green, ...Object.values(hole.teeBoxes ?? {}), ...Object.values(hole.pinPositions ?? {})];
    for (const point of points) {
      if (!point || !Number.isInteger(point.x) || !Number.isInteger(point.y)) continue;
      if (point.x < 0 || point.y < 0 || point.x >= course.width || point.y >= course.height) continue;
      indices.add(point.y * course.width + point.x);
    }
  }
  return indices;
}

/** Only newly generated native stands opt into automatic clearing. Retain
 * player plantings, legacy obstacles and all trees in protected scenarios. */
export function clearsStarterTree(course: Course, obstacle: Obstacle, finalTiles: readonly Terrain[], protectedTrees = false) {
  if (protectedTrees || course.theme !== "parkland" || obstacle.type !== "tree" || obstacle.origin !== "natural") return false;
  const id = obstacle.y * course.width + obstacle.x;
  if (course.tiles[id] !== "rough" && course.tiles[id] !== "deep_rough") return false;
  const target = finalTiles[id];
  return target === "fairway" || target === "tee" || target === "green" || target === "path" || target === "sand";
}
