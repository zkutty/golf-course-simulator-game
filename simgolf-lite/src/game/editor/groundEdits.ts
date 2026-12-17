import { isOwnedTile } from "../estate/estate";
import { buildingAtTile } from "../models/buildings";
import { canPlaceDecoration, decorationAtTile, decorationTiles } from "../models/decorations";
import { terrainConflict } from "../models/siteOccupancy";
import { isWaterHazard } from "../models/terrainRules";
import type { Course, Decoration, Point, Terrain } from "../models/types";
import { findWalkPathCells } from "../live/walkPath";
import { markerObstruction } from "./objectSite";

export function conflictsWithGroundEdit(course: Course, x: number, y: number, terrain: Terrain) {
  return terrainConflict(course, x, y, terrain)
    || (isWaterHazard(terrain) && !!buildingAtTile(course, x, y));
}

/** Run only on explicit removal or relocation, never during pointer hover. */
export function crossingDetour(course: Course, target: Decoration, replacement?: Decoration) {
  if (target.kind !== "bridge" && target.kind !== "boardwalk") return undefined;
  const tiles = decorationTiles(target);
  const remaining = (course.decorations ?? []).filter(entry => entry !== target);
  if (replacement) remaining.push(replacement);
  // Count the same eight-way steps that live golfers take. The simulator's
  // weighted four-way route can detour deliberately around a water edge.
  const route = findWalkPathCells({ ...course, decorations: remaining }, tiles[0], tiles[tiles.length - 1], course.width * course.height);
  return { oldSteps: tiles.length - 1, newSteps: route ? route.length - 1 : null };
}

export type GroundMove = { type: "MOVE_GROUND_OBJECT"; kind: "nature" | "decor"; from: Point; to: Point };

/** Relocation preserves plant identity, paid rewards and original paint.
 * Move only player installations. Native obstacles still require clearing. */
export function planGroundMove(course: Course, move: GroundMove) {
  const { from, to } = move;
  const owned = (p: Point) => Number.isInteger(p.x) && Number.isInteger(p.y)
    && p.x >= 0 && p.y >= 0 && p.x < course.width && p.y < course.height && isOwnedTile(course, p.x, p.y);
  if (!owned(from) || !owned(to) || (from.x === to.x && from.y === to.y)) return null;
  if (move.kind === "nature") {
    const source = course.obstacles.find(o => o.x === from.x && o.y === from.y);
    if (source?.origin !== "player" || markerObstruction(course, to) || isWaterHazard(course.tiles[to.y * course.width + to.x])) return null;
    return { ...course, obstacles: course.obstacles.map(o => o === source ? { ...o, x: to.x, y: to.y } : o) };
  }
  const source = decorationAtTile(course, from.x, from.y);
  if (!source || (source.x === to.x && source.y === to.y) || !decorationTiles(source).every(owned)) return null;
  const items = course.decorations ?? [];
  const candidate = { ...source, x: to.x, y: to.y };
  if (!canPlaceDecoration({ ...course, decorations: items.filter(o => o !== source) }, candidate).ok) return null;
  return { ...course, decorations: items.map(o => o === source ? candidate : o) };
}
