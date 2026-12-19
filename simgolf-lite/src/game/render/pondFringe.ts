import { hashString, random01 } from "../geometry/bunkerContours";
import type { LandTheme, Point } from "../models/types";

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
