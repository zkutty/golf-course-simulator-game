import type { Course, Decoration, DecorationRotation, Point, Terrain } from "./types";
import { isWaterHazard } from "./terrainRules";

export function markerAt(course: Course, x: number, y: number): boolean {
  return course.holes.some(h => [h.tee, h.green, ...Object.values(h.teeBoxes ?? {}), ...Object.values(h.pinPositions ?? {})]
    .some(p => p?.x === x && p.y === y));
}

export function propertyAt(course: Course, x: number, y: number): boolean {
  return !!course.property?.assets.some(a =>
    (x >= a.x && y >= a.y && x < a.x + a.width && y < a.y + a.height)
    || a.route?.points.some(p => p.x === x && p.y === y)
    || a.pedestrianRoute?.points.some(p => p.x === x && p.y === y));
}

export const DEFAULT_CROSSING_SPAN = 3;
export function rotationVector(rotation: DecorationRotation): Point {
  return rotation === 0 ? { x: 1, y: 0 } : rotation === 1 ? { x: 0, y: 1 } : rotation === 2 ? { x: -1, y: 0 } : { x: 0, y: -1 };
}

/** Every occupied/path-connected tile, including both dry approaches for spans. */
export function decorationTiles(decoration: Decoration): Point[] {
  if (decoration.kind !== "bridge" && decoration.kind !== "boardwalk") return [{ x: decoration.x, y: decoration.y }];
  const span = Math.max(1, Math.floor(decoration.span ?? DEFAULT_CROSSING_SPAN));
  const vector = rotationVector(decoration.rotation);
  return Array.from({ length: span + 2 }, (_, i) => ({ x: decoration.x + vector.x * i, y: decoration.y + vector.y * i }));
}

export function decorAt(course: Course, x: number, y: number): boolean {
  return (course.decorations ?? []).some(d => decorationTiles(d).some(p => p.x === x && p.y === y));
}

/** A deck needs its original bed. Dry land under movable objects may be
 * repainted, but flooding one requires moving or removing it first. */
export function terrainConflict(course: Course, x: number, y: number, terrain: Terrain): boolean {
  if (course.tiles[y * course.width + x] === terrain) return false;
  const wet = isWaterHazard(terrain);
  if (wet && (propertyAt(course, x, y) || markerAt(course, x, y))) return true;
  return (course.decorations ?? []).some(d => {
    if (d.kind !== "boardwalk" && d.kind !== "bridge") return wet && d.x === x && d.y === y;
    const tiles = decorationTiles(d);
    const i = tiles.findIndex(p => p.x === x && p.y === y);
    if (i < 0) return false;
    if (i === 0 || i === tiles.length - 1) return wet;
    return terrain !== (d.kind === "bridge" ? "water" : "wetland");
  });
}
