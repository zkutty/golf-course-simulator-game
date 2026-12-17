import { isOwnedTile } from "../estate/estate";
import { getTeeBox, samePoint } from "../models/courseSetup";
import { computeTerrainChangeCost } from "../models/terrainEconomics";
import type { Course, Hole, Point, TeeSet, Terrain } from "../models/types";
import { markerObstruction } from "./objectSite";

const RESTORABLE = ["fairway", "deep_rough", "sand", "waste_area", "path", "green", "tee"] as const;
export type TeeSurface = typeof RESTORABLE[number];

function restorable(terrain: Terrain): terrain is TeeSurface {
  return RESTORABLE.some((candidate) => terrain === candidate);
}

/** A tee only owns the paint it replaced. Rough already has the default removal behavior. */
export function recordTeeGround(course: Course, hole: Hole, set: TeeSet, point: Point | null): Hole {
  const terrain = point && course.tiles[point.y * course.width + point.x];
  if (!hole.teeGround && (!terrain || !restorable(terrain))) return hole;
  const teeGround = { ...hole.teeGround };
  delete teeGround[set];
  if (point && terrain && restorable(terrain)) teeGround[set] = { x: point.x, y: point.y, terrain };
  const result: Hole = { ...hole, teeGround };
  if (!Object.keys(teeGround).length) delete result.teeGround;
  return result;
}

export interface TeeGroundQuote {
  net: number;
  retired?: number;
  restore?: { terrain: TeeSurface; net: number };
}

/** Shared by marker drag, tee setup and the reducer. Null destination means retirement. */
export function quoteTeeGround(course: Course, index: number, set: TeeSet, destination: Point | null, mult: number): TeeGroundQuote {
  const hole = course.holes[index];
  const old = hole && getTeeBox(hole, set);
  const place = destination ? computeTerrainChangeCost(course.tiles[destination.y * course.width + destination.x], "tee", mult, course.theme).net : 0;
  if (!old || samePoint(old, destination)) return { net: place };
  const retired = old.y * course.width + old.x;
  if (course.tiles[retired] !== "tee" || !isOwnedTile(course, old.x, old.y)) return { net: place };
  // A second marker (including a legacy shared tee) or newer work owns the tile now.
  const holes = course.holes.slice();
  holes[index] = { ...hole, teeBoxes: { ...hole.teeBoxes, [set]: null }, ...(set === "member" ? { tee: null } : {}) };
  if (markerObstruction({ ...course, holes }, old)) return { net: place };
  const net = place + computeTerrainChangeCost("tee", "rough", mult, course.theme).net;
  const prior = hole.teeGround?.[set];
  const restore = prior && samePoint(prior, old) && restorable(prior.terrain)
    ? { terrain: prior.terrain, net: place + computeTerrainChangeCost("tee", prior.terrain, mult, course.theme).net }
    : undefined;
  return { net, retired, restore };
}
