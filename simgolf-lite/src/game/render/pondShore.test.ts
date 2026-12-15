import { describe, expect, it } from "vitest";
import { buildHazardVisualRings } from "./bunkerShapes";
import { buildHazardBankFacePlan } from "./hazardDepth";
import { ISO_ROTATIONS, worldToIso } from "./iso";
import { buildLandscapeComponents, pointInLandscapeRing, ringSignedArea } from "./landscapeGeometry";

const ponds = [
  ["W"],
  ["WWWWWWWW"],
  ["WWW", "WWW"],
  ["WWWWWW", "W.....", "W.....", "WWW..."],
  ["WWWWW", "WWWWW", "WW.WW", "WWWWW", "WWWWW"],
  ["WWW", "W.W", "WWW"],
  ["W....", "WW...", ".WW..", "..WW.", "...WW"],
];

describe("pond shoreline", () => {
  for (const rows of ponds) it("retains water and dry centers for " + rows.join("/"), () => {
    const width = rows[0].length + 2;
    const height = rows.length + 2;
    const tiles = Array.from({ length: width * height }, (_, index) =>
      rows[Math.floor(index / width) - 1]?.[index % width - 1] === "W" ? "water" as const : "rough" as const);
    const snapshot = [...tiles];
    for (const options of [{ cornerRadius: .32, cornerSegments: 2 }, { cornerRadius: .4, cornerSegments: 4 }]) {
      const water = buildLandscapeComponents(tiles, width, height, options).find(c => c.terrain === "water")!;
      const rings = buildHazardVisualRings("water", water.rings, water.topologyKey, water.cells.length);
      const floor = rings.map(ring => buildHazardBankFacePlan("water", water.cells.length, ring)!.innerRing);
      const area = floor.reduce((sum, ring) => sum + ringSignedArea(ring), 0);
      const turns = rings.flatMap(ring => ring.map((point, i) => {
        const a = ring[(i + ring.length - 1) % ring.length];
        const b = ring[(i + 1) % ring.length];
        const incoming = Math.atan2(point.y - a.y, point.x - a.x);
        const outgoing = Math.atan2(b.y - point.y, b.x - point.x);
        return Math.acos(Math.cos(outgoing - incoming)) * 180 / Math.PI;
      }));
      // Even a single tile retains open water. At a stepped or concave
      // corner the tangent turns gradually through multiple samples.
      expect(area / water.cells.length).toBeGreaterThan(water.cells.length === 1 ? .29 : .49);
      expect(Math.max(...turns)).toBeLessThan(35);
      expect(floor).toHaveLength(water.rings.length);
      for (const rotation of ISO_ROTATIONS) {
        const project = (p: { x: number; y: number }) => worldToIso(p.x, p.y, -0.82, rotation);
        const projected = floor.map(ring => ring.map(project));
        for (const [index, tile] of tiles.entries()) {
          const center = project({ x: index % width + 0.5, y: Math.floor(index / width) + 0.5 });
          const wet = projected.filter(ring => pointInLandscapeRing(ring, center)).length % 2 === 1;
          expect(wet, String(index)).toBe(tile === "water");
        }
      }
    }
    expect(tiles).toEqual(snapshot);
  });
});
