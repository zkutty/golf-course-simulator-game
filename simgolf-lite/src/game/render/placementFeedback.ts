import type { ConcessionType, Course, Decoration, Obstacle, Point } from "../models/types";
import { BUILDING_SPECS, buildingAtTile, buildingVisualFrame, quoteBuildingPlacement } from "../models/buildings";
import { canPlaceDecoration, decorationAtTile, decorationCost, decorationTiles, decorationVisual } from "../models/decorations";
import { naturalFeatureInstallationQuote } from "../models/plantRegistry";
import { nearbyPinForTree } from "../models/treeSiting";
import { isOwnedTile } from "../estate/estate";
import { isWaterHazard } from "../models/terrainRules";
import { treeBeds, type TreeBed } from "../geometry/treeFootprint";
import { isConcessionUnlocked, isObstacleUnlocked } from "../progression/progression";
import { pickNaturalProp, isCultivatedNaturalProp } from "./naturalProps";
import type { Footprint } from "./objectPlacement";
import type { AtlasFrame } from "../../render/atlas";

export type PlacementTool = { kind: "hole"; index: number; tee: Point | null }
  | { kind: "nature"; item: Omit<Obstacle,"x" | "y">; free: boolean }
  | { kind: "decor"; item: Omit<Decoration,"x" | "y">; free: boolean }
  | { kind: "building"; type: ConcessionType };
export interface PlacementContext {
  tool: PlacementTool;
  reputation: number;
  cash: number;
  multiplier: number;
  seed: number;
}
export interface PlacementFeedback {
  fp: Footprint;
  grade?: number;
  frame: AtlasFrame;
  anchor: readonly [number, number];
  width: number;
  flip: boolean;
  cost: number;
  valid: boolean;
  nearbyPin?: ReturnType<typeof nearbyPinForTree>;
  treeBed?: TreeBed;
}
export type PlacementReceipt = Point & { cost: number; at: number };

/** Read-only quote. Existing items use remove/modify semantics, never a purchase ghost. */
export function placementFeedback(course: Course, { x, y }: Point, context: PlacementContext): PlacementFeedback | null {
  const { tool, cash, reputation, multiplier } = context;
  if (x < 0 || y < 0 || x >= course.width || y >= course.height) return null;
  if (tool.kind === "hole") return null;
  if (tool.kind === "building") {
    if (buildingAtTile(course, x, y)) return null;
    const quote = quoteBuildingPlacement(course, tool.type, x, y, multiplier);
    const { w, d } = BUILDING_SPECS[tool.type];
    return { fp: { x, y, w, d }, grade: quote.grade?.supportElevation, frame: buildingVisualFrame({ type: tool.type, x, y }, course.theme),
      width: w, anchor: [.5, 1], flip: false, cost: quote.totalCost,
      valid: quote.ok && cash >= quote.totalCost && isConcessionUnlocked(tool.type, reputation) };
  }
  if (tool.kind === "decor") {
    if (decorationAtTile(course, x, y)) return null;
    const item = { ...tool.item, x, y };
    const tiles = decorationTiles(item);
    const xs = tiles.map(t => t.x), ys = tiles.map(t => t.y);
    const left = Math.min(...xs), top = Math.min(...ys);
    const visual = decorationVisual(item, course.theme ?? "parkland");
    const cost = tool.free ? 0 : decorationCost(item, course.theme, multiplier);
    return { fp: { x: left, y: top, w: Math.max(...xs) - left + 1, d: Math.max(...ys) - top + 1 },
      frame: visual.frame as AtlasFrame, anchor: visual.anchor, flip: item.rotation % 2 === 1,
      width: visual.scale,
      cost, valid: tiles.every(t => isOwnedTile(course, t.x, t.y)) && canPlaceDecoration(course, item).ok && cash >= cost };
  }
  if (course.obstacles.some(o => o.x === x && o.y === y)) return null;
  const obstacle = { ...tool.item, x, y };
  const index = y * course.width + x, terrain = course.tiles[index];
  const cost = tool.free ? 0 : naturalFeatureInstallationQuote({ theme: course.theme, obstacleType: obstacle.type, plantId: obstacle.plantId, costMult: multiplier }).net;
  let nearWater = false;
  for (let r = Math.max(0, y - 2); r <= Math.min(course.height - 1, y + 2); r++)
    for (let c = Math.max(0, x - 2); c <= Math.min(course.width - 1, x + 2); c++)
      if (isWaterHazard(course.tiles[r * course.width + c])) nearWater = true;
  const { variant, scale } = pickNaturalProp({ theme: course.theme, runSeed: context.seed, obstacle, terrain,
    elevation: course.elevations[index] ?? 0, nearWater, cultivated: isCultivatedNaturalProp(obstacle, course.buildings ?? []) });
  const valid = isOwnedTile(course, x, y) && !isWaterHazard(terrain) && isObstacleUnlocked(obstacle.type, reputation) && cash >= cost;
  const treeBed = valid && obstacle.type === "tree" && terrain === "fairway"
    ? treeBeds({ ...course, obstacles: [...course.obstacles.filter((other) => other.type === "tree"
      && Math.abs(other.x - x) <= 1 && Math.abs(other.y - y) <= 1), obstacle] }).get(index)
    : undefined;
  return { fp: { x, y, w: 1, d: 1 }, frame: variant.frame, width: .72 * scale, anchor: variant.anchor, flip: false, cost,
    valid, treeBed, nearbyPin: valid && obstacle.type === "tree" ? nearbyPinForTree(course, obstacle) : undefined };
}
