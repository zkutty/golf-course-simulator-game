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
  const slots = Math.min(budget, Math.floor(perimeter / (wetland ? .94 : 1.2)), 48);
  const plant = biome === "links" ? "sea-rush" : biome === "desert" ? "saltgrass" : "broadleaf-cattail";
  for (let j = 0; j < slots; j++) {
    const noise = (n: number) => random01(seed, j * 8 + n);
    if (j && noise(0) < (wetland ? .15 : .38)) continue;
    const index = Math.floor(((j + .15 + .7 * noise(1) + slots * random01(seed, -2)) % slots) * ring.length / slots);
    const tuft = noise(2) < (biome === "desert" ? .25 : wetland ? .92 : .36 + .36 * random01(seed, -3)) ? plant : undefined;
    patches.push({ index, tuft, rock: !tuft || noise(3) < .53, seed: Math.floor(noise(4) * 0xffffffff),
      scale: (.74 + .55 * noise(5)) * Math.min(1, .45 + perimeter / 13) });
  }
  return patches;
}
