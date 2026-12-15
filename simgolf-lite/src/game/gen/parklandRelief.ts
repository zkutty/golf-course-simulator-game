import type { Point, Terrain } from "../models/types";
import { STARTER_PARCEL_HEIGHT, STARTER_PARCEL_WIDTH } from "../models/constants";

function hash(seed: number, salt: number): number {
  let n = (seed ^ salt) >>> 0;
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}

/**
 * Give quieter openings a few broad, low ridges and dry swales. This is an
 * opt-in new-game pass, not a replacement for the estate's existing hills.
 * The caller owns theme/setup gating; saved and scenario terrain never enters
 * here. Heights are copied, and terrain, water and obstacle authority stay put.
 */
export function applyParklandRelief(
  width: number,
  height: number,
  seed: number,
  tiles: readonly Terrain[],
  elevations: readonly number[],
  reservedZones: readonly Point[] = [],
): number[] {
  const result = [...elevations];
  if (width < STARTER_PARCEL_WIDTH || height < STARTER_PARCEL_HEIGHT
    || tiles.length !== width * height || elevations.length !== tiles.length) return result;
  const left = (width - STARTER_PARCEL_WIDTH) >> 1;
  const top = (height - STARTER_PARCEL_HEIGHT) >> 1;
  const eligible = new Uint8Array(tiles.length);
  const neighbors = (index: number, visit: (neighbor: number) => void) => {
    const x = index % width, y = Math.floor(index / width);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
      visit(index + dy * width + dx);
    }
  };
  for (let y = top + 5; y < top + STARTER_PARCEL_HEIGHT - 5; y++) {
    for (let x = left + 5; x < left + STARTER_PARCEL_WIDTH - 5; x++) {
      // Keep the arrival survey/apron and authored marker sites exactly as
      // generated. A four-tile shoreline buffer preserves banks and wetlands.
      if (Math.hypot(x - width / 2, y - height / 2) <= 12
        || reservedZones.some(p => Math.hypot(x - p.x, y - p.y) <= 5)) continue;
      let natural = true;
      for (let dy = -4; dy <= 4 && natural; dy++) for (let dx = -4; dx <= 4; dx++) {
        const terrain = tiles[(y + dy) * width + x + dx];
        if (terrain !== "rough" && terrain !== "deep_rough") { natural = false; break; }
      }
      if (natural && elevations[y * width + x] === 2) eligible[y * width + x] = 1;
    }
  }

  const centers: Point[] = [];
  let remainingTiles = Math.floor(STARTER_PARCEL_WIDTH * STARTER_PARCEL_HEIGHT * 0.10);
  for (let attempt = 0; attempt < 180 && centers.length < 5; attempt++) {
    const salt = attempt * 19;
    const x = left + 13 + hash(seed, salt + 1) % (STARTER_PARCEL_WIDTH - 26);
    const y = top + 11 + hash(seed, salt + 2) % (STARTER_PARCEL_HEIGHT - 22);
    if (!eligible[y * width + x]
      || centers.some(p => Math.hypot(p.x - x, p.y - y) < 20)) continue;
    const angle = hash(seed, salt + 3) / 0x100000000 * Math.PI;
    const along = 11 + hash(seed, salt + 4) % 7;
    const across = 6 + hash(seed, salt + 5) % 4;
    const direction = hash(seed, salt + 6) % 2 ? 1 : -1;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const proposed = new Set<number>();
    for (let dy = -along; dy <= along; dy++) for (let dx = -along; dx <= along; dx++) {
      const u = (dx * cos + dy * sin) / along;
      const v = (dy * cos - dx * sin) / across;
      const index = (y + dy) * width + x + dx;
      if (u * u + v * v <= 1 && eligible[index] && result[index] === 2) proposed.add(index);
    }
    // Stay one step from neighboring contours, including diagonal slopes.
    // Original dry cliffs are untouched, and this pass never creates one.
    for (const index of proposed) {
      let safe = true;
      neighbors(index, neighbor => {
        const value = proposed.has(neighbor) ? 2 + direction : result[neighbor];
        if (Math.abs(2 + direction - value) > 1) safe = false;
      });
      if (!safe) proposed.delete(index);
    }
    // Keep one substantial connected landform, rather than isolated tile
    // bumps where a historical contour or protected bank crosses the oval.
    let largest: number[] = [];
    while (proposed.size) {
      const component = [proposed.values().next().value!];
      proposed.delete(component[0]);
      for (let cursor = 0; cursor < component.length; cursor++) {
        const index = component[cursor];
        for (const neighbor of [index - width, index + width, index - 1, index + 1]) {
          if (proposed.delete(neighbor)) component.push(neighbor);
        }
      }
      if (component.length > largest.length) largest = component;
    }
    if (largest.length < 35 || largest.length > remainingTiles) continue;
    for (const index of largest) result[index] = 2 + direction;
    remainingTiles -= largest.length;
    centers.push({ x, y });
  }
  return result;
}
