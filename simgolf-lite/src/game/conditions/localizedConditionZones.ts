import type { Course, Terrain } from "../models/types";
import { terrainMaintenanceWeight } from "../models/terrainEconomics";
import { treeCareTiles } from "../geometry/treeFootprint";

export type LocalizedConditionZoneId = "NW" | "NE" | "SW" | "SE";

export interface LocalizedConditionZone {
  readonly zoneId: LocalizedConditionZoneId;
  readonly terrain: Terrain;
  readonly tiles: number;
  readonly burden: number;
}

const zoneCache = new WeakMap<
  readonly Terrain[],
  Map<string, ReadonlyMap<LocalizedConditionZoneId, LocalizedConditionZone>>
>();

export function localizedConditionZoneId(
  width: number,
  height: number,
  x: number,
  y: number,
): LocalizedConditionZoneId {
  return `${y < Math.max(1, height / 2) ? "N" : "S"}${x < Math.max(1, width / 2) ? "W" : "E"}`;
}

/**
 * M49's localized maintenance projection, shared by reports and presentation.
 * Only four aggregates are retained; no condition data is copied onto tiles.
 */
export function localizedConditionZones(
  course: Pick<Course, "width" | "height" | "tiles" | "theme"> & Partial<Pick<Course, "obstacles">>,
): ReadonlyMap<LocalizedConditionZoneId, LocalizedConditionZone> {
  const tiles = treeCareTiles(course);
  const dimensions = `${course.width}x${course.height}:${course.theme ?? "parkland"}`;
  const variants = zoneCache.get(tiles);
  const cached = variants?.get(dimensions);
  if (cached) return cached;

  const mutable = new Map<LocalizedConditionZoneId, { terrain: Terrain; tiles: number; burden: number }>();
  tiles.forEach((terrain, index) => {
    const x = index % Math.max(1, course.width);
    const y = Math.floor(index / Math.max(1, course.width));
    const zoneId = localizedConditionZoneId(course.width, course.height, x, y);
    const burden = terrainMaintenanceWeight(terrain, course.theme);
    const current = mutable.get(zoneId) ?? { terrain, tiles: 0, burden: 0 };
    current.tiles++;
    current.burden += burden;
    if (burden > terrainMaintenanceWeight(current.terrain, course.theme)) current.terrain = terrain;
    mutable.set(zoneId, current);
  });

  const zones = new Map<LocalizedConditionZoneId, LocalizedConditionZone>();
  for (const [zoneId, zone] of mutable) {
    zones.set(zoneId, Object.freeze({
      zoneId,
      terrain: zone.terrain,
      tiles: zone.tiles,
      burden: Number((zone.burden / Math.max(1, zone.tiles)).toFixed(3)),
    }));
  }
  const nextVariants = variants ?? new Map();
  nextVariants.set(dimensions, zones);
  zoneCache.set(tiles, nextVariants);
  return zones;
}
