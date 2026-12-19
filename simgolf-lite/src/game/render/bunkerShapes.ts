import type { SurfacePoint, Terrain } from "../models/types";
import {
  buildBunkerVisualRings, type BunkerVisualType, hashString, random01, sampleClosedRing,
} from "../geometry/bunkerContours";

export { buildBunkerVisualRings, type BunkerVisualType, classifyBunkerVisualType } from "../geometry/bunkerContours";

/**
 * Filter by distance around the closed shore, including through the seam at
 * sample zero. The footprint of the filter scales down for tiny ponds and
 * islands. Limit movement at the tips of one-cell channels before applying
 * the gentle, periodic bank variation.
 */
function pondRing(
  ring: readonly SurfacePoint[],
  seed: number,
  wetland: boolean,
): SurfacePoint[] {
  const samples = sampleClosedRing(ring, 0.17);
  const count = samples.length;
  const spacing = samples[1].distance;
  const perimeter = spacing * count;
  const sigma = Math.min(0.62, perimeter * 0.062);
  const radius = Math.ceil(3 * sigma / spacing);
  const weights = Array.from({ length: radius + 1 }, (_, i) =>
    Math.exp(-0.5 * (i * spacing / sigma) ** 2));
  const total = 2 * weights.reduce((sum, weight) => sum + weight, 0) - 1;
  const smooth = samples.map((point, i) => {
    let dx = 0;
    let dy = 0;
    for (let k = 1; k <= radius; k++) {
      const before = samples[(i - k + count) % count];
      const after = samples[(i + k) % count];
      dx += weights[k] * (before.x + after.x - 2 * point.x);
      dy += weights[k] * (before.y + after.y - 2 * point.y);
    }
    const divisor = Math.max(total, Math.hypot(dx, dy) / 0.3);
    return { x: point.x + dx / divisor, y: point.y + dy / divisor };
  });
  const phase = random01(seed, 0) * Math.PI * 2;
  const secondary = random01(seed, 1) * Math.PI * 2;
  const bays = Math.max(2, Math.round(perimeter / (wetland ? 3.1 : 4.2)));
  const amplitude = Math.min(1, perimeter / 9) ** 2;
  // Broad coves on long shores, with the short ripples damped on narrow
  // turns. Preserve the existing one-cell pond and dry island footprint.
  const variation = Math.min(1, Math.max(0, (perimeter - 5) / 6));
  const scalloped = smooth.map((point, i) => {
    const previous = smooth[(i + count - 1) % count];
    const next = smooth[(i + 1) % count];
    const dx = next.x - previous.x;
    const dy = next.y - previous.y;
    const angle = i / count * Math.PI * 2;
    const inset = (wetland ? 0.085 : 0.067) + amplitude * (
      (.077 + .044 * variation) * Math.sin(bays * angle + phase) +
      .066 * variation * Math.sin((bays + 1) * angle + secondary) +
      0.026 * Math.sin((2 * bays + 1) * angle + secondary) +
      0.006 * Math.sin((5 * bays + 2) * angle + phase + secondary)
    );
    // Filled terrain is on the right, even for a counter-wound island.
    const offset = Math.max(-.11, Math.min(.205, inset)) / Math.max(1e-6, Math.hypot(dx, dy));
    return { x: point.x - dy * offset, y: point.y + dx * offset };
  });
  if (!variation) return scalloped;
  return scalloped.map((p, i) => {
    const a = scalloped[(i + count - 1) % count], b = scalloped[(i + 1) % count];
    return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
  });
}

/**
 * Returns the sole presentation contour for every recessed natural hazard.
 * The authoritative cells continue to own editing and picking, while this
 * dense deterministic ring is shared by the floor mask, bank, lip, and
 * shoreline details. Water and wetland use slower asymmetrical bays than a
 * bunker, avoiding both raw tile staircases and a generic rounded plate.
 */
export function buildHazardVisualRings(
  terrain: Terrain,
  rings: readonly (readonly SurfacePoint[])[],
  topologyKey: string,
  cellCount: number,
  visualType: BunkerVisualType = cellCount === 1 ? "pot" : "greenside",
): SurfacePoint[][] {
  if (terrain === "sand") {
    return buildBunkerVisualRings(rings, topologyKey, cellCount, visualType);
  }
  if (terrain !== "water" && terrain !== "wetland") {
    return rings.map((ring) => ring.map((point) => ({ ...point })));
  }
  return rings
    .filter((ring) => ring.length >= 3)
    .map((ring, index) => pondRing(ring, hashString(`${terrain}:${topologyKey}:${index}`), terrain === "wetland"));
}
