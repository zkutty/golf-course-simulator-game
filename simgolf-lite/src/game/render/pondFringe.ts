import { hashString, random01 } from "../geometry/bunkerContours";
import type { LandTheme, Obstacle, Point, Terrain } from "../models/types";

export type BankTuft = "broadleaf-cattail" | "sea-rush" | "saltgrass";
export type BankPatch = { index: number; tuft?: BankTuft; rock: boolean; scale: number; seed: number };

// Hazard contours are sampled at equal arc lengths. Leave stretches open,
// including across the seam, instead of placing a plant at every wet cell.
export function bankPatches(ring: readonly Point[], key: string, biome: LandTheme, wetland: boolean, budget: number) {
  const patches: BankPatch[] = [];
  if (ring.length < 3 || budget <= 0) return patches;
  const seed = hashString(key);
  let perimeter = 0;
  for (const [i, p] of ring.entries()) {
    const next = ring[(i + 1) % ring.length];
    perimeter += Math.hypot(next.x - p.x, next.y - p.y);
  }
  const slots = Math.min(Math.floor(perimeter / (wetland ? 1.16 : 1.65)), 36);
  const plant = biome === "links" ? "sea-rush" : biome === "desert" ? "saltgrass" : "broadleaf-cattail";
  for (let j = 0; j < slots && patches.length < budget; j++) {
    const noise = (n: number) => random01(seed, j * 8 + n);
    if (j && noise(0) < (wetland ? .13 : .26)) continue;
    const index = Math.floor(((j + .15 + .7 * noise(1) + slots * random01(seed, -2)) % slots) * ring.length / slots);
    if (patches.some(p => p.index === index)) continue;
    const tuft = noise(2) < (biome === "desert" ? .25 : wetland ? .92 : .36 + .36 * random01(seed, -3)) ? plant : undefined;
    patches.push({ index, tuft, rock: !tuft || noise(3) < .53, seed: Math.floor(noise(4) * 0xffffffff),
      scale: (.68 + .65 * noise(5)) * Math.min(1, .45 + perimeter / 13) });
    // Let a few beds spread along the edge. Offsets are in the contour,
    // so the little clumps keep their positions through a camera turn.
    const count = Math.floor(noise(6) * (wetland ? 4 : 3));
    for (let k = 1; k <= count && patches.length < budget; k++) {
      const neighbor = (index + Math.round(k * .32 * ring.length / perimeter)) % ring.length;
      if (patches.some(p => p.index === neighbor)) continue;
      patches.push({ index: neighbor, tuft, rock: !tuft || noise(7) < .25,
        seed: hashString(key + "/" + j + "/" + k), scale: .4 + .35 * noise(7) });
    }
  }
  return patches;
}

// Share the detail budget across ponds in world order. Otherwise a camera
// turn changes the draw order and can strip the far bank of every plant.
export function bankAllowances(keys: string[], limit: number) {
  const shares = new Map<string, number>();
  keys.sort().forEach((key, i) => shares.set(key, Math.floor(limit / keys.length) + Number(i < limit % keys.length)));
  return shares;
}

// Track only rough within reach of the water. Tree edits elsewhere
// must not invalidate the connected terrain and water meshes.
export function shoreCanopy(tiles: readonly Terrain[], width: number, obstacles: readonly Obstacle[]) {
  const cells = new Set<number>();
  for (const tree of obstacles) {
    if (tree.type === "rock") continue;
    for (let y = tree.y - 1; y <= tree.y + 1; y++) for (let x = tree.x - 1; x <= tree.x + 1; x++) {
      const cell = y * width + x;
      if (x < 0 || x >= width || cells.has(cell) || (tiles[cell] !== "rough" && tiles[cell] !== "deep_rough")) continue;
      search: for (let j = y - 2; j <= y + 2; j++) for (let i = Math.max(0, x - 2); i <= Math.min(width - 1, x + 2); i++) {
        const terrain = tiles[j * width + i];
        if (terrain === "water" || terrain === "wetland") {
          cells.add(cell);
          break search;
        }
      }
    }
  }
  return { cells, signature: [...cells].sort((a, b) => a - b).join(",") };
}

export type ShoreCover = Point & { seed: number; wooded: boolean; deep: boolean; scale: number };

/** Sample from the waterline out into unmaintained ground. Stop at paths,
 * maintained turf, beaches or another pond. Ring winding also handles islands. */
export function shoreCover(ring: readonly Point[], key: string, tiles: readonly Terrain[],
  width: number, canopy: ReadonlySet<number>, limit: number): ShoreCover[] {
  const cover: ShoreCover[] = [];
  if (!limit || ring.length < 3) return cover;
  const seed = hashString(key + "/verge");
  const count = Math.min(ring.length, limit);
  const start = Math.floor(random01(seed, 0) * ring.length);
  for (let n = 0; n < count && cover.length < limit; n++) {
    const i = (start + Math.floor(n * ring.length / count)) % ring.length;
    const p = ring[i], a = ring[(i + ring.length - 1) % ring.length], b = ring[(i + 1) % ring.length];
    const dx = b.y - a.y, dy = a.x - b.x, length = Math.hypot(dx, dy);
    if (length < 1e-6) continue;
    const noise = (j: number) => random01(seed, 1 + i * 9 + j);
    // Correlated spacing creates beds and open ground between them.
    const bed = Math.sin(3 * p.x + 1.7 * p.y + seed % 23) + Math.cos(2.2 * p.y - p.x);
    const reach = .47 + noise(0) * .4 + .18 * bed;
    let dry = false;
    for (let d = .14 + .1 * noise(1); d < 1.72; d += .23) {
      const x = p.x + dx * d / length, y = p.y + dy * d / length;
      if (x < 0 || x >= width || y < 0 || y * width >= tiles.length) break;
      const cell = Math.floor(x) + Math.floor(y) * width;
      const terrain = tiles[cell];
      if (!dry && (terrain === "water" || terrain === "wetland")) continue;
      if (terrain !== "rough" && terrain !== "deep_rough") break;
      dry = true;
      const wooded = canopy.has(cell), deep = terrain === "deep_rough";
      if (d > reach + (wooded ? .56 : deep ? .28 : 0)) break;
      if (noise(2 + Math.floor(d * 4)) > (wooded ? .66 : deep ? .5 : .24) + .17 * bed) continue;
      cover.push({ x, y, deep, wooded, seed: hashString(key + "/" + i + "/" + Math.floor(d * 5)),
        scale: (.5 + noise(8) * .52) * (wooded || deep ? 1 : .76) });
      if (cover.length >= limit) break;
    }
  }
  return cover;
}
