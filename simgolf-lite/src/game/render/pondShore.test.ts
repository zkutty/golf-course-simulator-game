import { bankAllowances, bankPatches, shoreCanopy, shoreCover } from "./pondFringe";
import { describe, expect, it } from "vitest";
import { landingBehavior } from "./ballFlight";
import { buildHazardVisualRings } from "./bunkerShapes";
import { buildHazardBankFacePlan } from "./hazardDepth";
import { ISO_ROTATIONS, worldToIso } from "./iso";
import { buildLandscapeComponents, joinPondMargins, pointInLandscapeRing, ringSignedArea } from "./landscapeGeometry";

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

describe("wetland margins", () => {
  const options = { cornerRadius: 0.4, cornerSegments: 4 };
  const build = (rows: string[]) => {
    const width = rows[0].length;
    const height = rows.length;
    const tiles = Array.from(rows.join(""), token =>
      token === "W" ? "water" as const : token === "M" ? "wetland" as const : "rough" as const);
    const original = buildLandscapeComponents(tiles, width, height, options);
    const before = structuredClone(original);
    const joined = joinPondMargins(original, width, height, options);
    expect(original).toEqual(before);
    return { original, joined, tiles, width };
  };

  it("keeps the actual dry island and draws one bank around a lake with wetland shallows", () => {
    const { original, joined, tiles, width } = build([
      ".........",
      ".WWWWWWW.",
      ".WMW.WWW.",
      ".WWWWWWW.",
      "..MM.....",
    ]);
    expect(original.find(c => c.terrain === "water")?.rings).toHaveLength(3);
    const lake = joined.find(c => c.terrain === "water")!;
    expect(lake.rings).toHaveLength(2);
    expect(lake.bounds.maxY).toBe(5);
    expect(joined.some(c => c.terrain === "wetland")).toBe(false);
    const rings = buildHazardVisualRings("water", lake.rings, lake.topologyKey, lake.cells.length)
      .map(ring => buildHazardBankFacePlan("water", lake.cells.length, ring)!.innerRing);
    for (const rotation of ISO_ROTATIONS) {
      const project = (point: { x: number; y: number }) => worldToIso(point.x, point.y, -0.82, rotation);
      const floors = rings.map(ring => ring.map(project));
      for (const [i, terrain] of tiles.entries()) {
        const center = project({ x: i % width + 0.5, y: Math.floor(i / width) + 0.5 });
        const wet = floors.filter(ring => pointInLandscapeRing(ring, center)).length % 2 === 1;
        expect(wet, String(i)).toBe(landingBehavior(terrain).sinks);
        expect(lake.cells.includes(i)).toBe(wet);
      }
    }
  });

  it("never bridges lakes, merges across a row wrap or absorbs deep and detached wetlands", () => {
    for (const rows of [["WMW"], ["..W", "M.."], ["WMM"], ["W.M"], ["W.", ".M"]]) {
      const { joined, original } = build(rows);
      expect(joined).toEqual(original);
    }
  });
});

it("keeps the same world roots through biome and camera changes, with open gaps and bounded density", () => {
  const ring = buildHazardVisualRings("water", [[{x:2,y:2},{x:10,y:2},{x:10,y:9},{x:2,y:9}]], "pond", 56)[0];
  const plan = bankPatches(ring, "pond", "parkland", false, 100);
  expect(plan.length).toBeGreaterThan(3);
  expect(plan.length).toBeLessThan(24);
  expect(new Set(plan.map(p => p.index)).size).toBe(plan.length);
  expect(bankPatches(ring, "pond", "parkland", false, 0)).toEqual([]);
  expect(bankPatches(ring, "pond", "parkland", false, 3)).toEqual(plan.slice(0, 3));
  const marsh = bankPatches(ring, "pond", "parkland", true, 100);
  expect(new Set(marsh.map(p => p.index)).size).toBe(marsh.length);
  expect(marsh.some((p, i) => {
    const previous = marsh[i - 1];
    if (!previous || !p.tuft || previous.tuft !== p.tuft || p.scale > .75) return false;
    const a = ring[p.index], b = ring[previous.index];
    return Math.hypot(a.x - b.x, a.y - b.y) < .5;
  })).toBe(true);
  for (const [theme, plant] of [["desert", "saltgrass"], ["links", "sea-rush"], ["parkland", "broadleaf-cattail"]] as const) {
    const patches = bankPatches(ring, "pond", theme, false, 100);
    expect(patches.map(p => p.index)).toEqual(plan.map(p => p.index));
    expect(patches.filter(p => p.tuft).every(p => p.tuft === plant)).toBe(true);
    for (const rotation of ISO_ROTATIONS) for (const { index } of patches) {
      const { x, y } = ring[index];
      expect(Number.isFinite(worldToIso(x, y, 0, rotation).x)).toBe(true);
    }
  }
});

it("shares a fixed shoreline budget independently of depth order", () => {
  const keys = ["west", "north", "south"];
  const plan = bankAllowances([...keys], 8);
  expect(bankAllowances([...keys].reverse(), 8)).toEqual(plan);
  expect([...plan.values()]).toEqual([3, 3, 2]);
  expect([...bankAllowances(keys, 1).values()]).toEqual([1, 0, 0]);
});

it("places ground cover only on the rough side of a waterline and stops at a path", () => {
  const tiles = Array(16 * 14).fill("rough");
  for (let y = 3; y < 11; y++) for (let x = 3; x < 13; x++) tiles[y * 16 + x] = "water";
  for (let x = 0; x < 16; x++) tiles[2 * 16 + x] = "path";
  const ring = buildHazardVisualRings("water", [[{x:3,y:3},{x:13,y:3},{x:13,y:11},{x:3,y:11}]], "cove", 80)[0];
  const canopy = shoreCanopy(tiles, 16, [{ x: 2, y: 7, type: "tree" }]);
  const plan = shoreCover(ring, "cove", tiles, 16, canopy.cells, 180);
  expect(plan.some(p => p.wooded)).toBe(true);
  expect(plan.some(p => !p.wooded)).toBe(true);
  expect(shoreCover(ring, "cove", tiles, 16, canopy.cells, 3).length).toBeLessThanOrEqual(3);
  for (const p of plan) {
    expect(p.y).toBeGreaterThanOrEqual(3);
    expect(tiles[Math.floor(p.y) * 16 + Math.floor(p.x)]).toBe("rough");
    expect(p.wooded).toBe(canopy.cells.has(Math.floor(p.y) * 16 + Math.floor(p.x)));
  }
  expect(shoreCover(ring, "cove", tiles.map(t => t === "rough" ? "green" : t), 16, canopy.cells, 180)).toEqual([]);
});

it("invalidates cover for nearby trees and bushes independently of scenery order", () => {
  const tiles = Array(144).fill("deep_rough");
  tiles[0] = "wetland";
  const a = { x: 1, y: 1, type: "tree" as const }, b = { x: 3, y: 2, type: "bush" as const };
  const fringe = shoreCanopy(tiles, 12, [a, b]);
  expect(fringe.signature).not.toBe("");
  expect(shoreCanopy(tiles, 12, [b, a]).signature).toEqual(fringe.signature);
  expect(shoreCanopy(tiles, 12, [{ ...a, type: "rock" }, { ...b, x: 11 }]).signature).toBe("");
});
