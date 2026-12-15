import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE } from "../models/defaults";
import type { Point, Terrain } from "../models/types";
import { buildLandscapeComponents, buildVisualHeightfield, pointInLandscapeRing } from "./landscapeGeometry";
import { buildMacroLandformRaster } from "./macroLandform";
import { buildFairwayCurve } from "./parklandFairwayCurve";
import {
  parklandCollarPixel, parklandFairwayCollar, parklandMowingBandsPixel, parklandMowingFrame, parklandMowingUv,
} from "./parklandFairwayTurf";

function rectangularFairway() {
  const width = 15;
  const height = 9;
  const tiles = Array.from({ length: width * height }, (_, index): Terrain => {
    const x = index % width;
    const y = Math.floor(index / width);
    return x > 1 && x < 13 && y > 2 && y < 6 ? "fairway" : "rough";
  });
  const components = buildLandscapeComponents(tiles, width, height).filter(({ terrain }) => terrain === "fairway");
  return { width, height, tiles, components };
}

describe("Parkland fairway finish", () => {
  it("lays alternating bands across the dominant direction or a nearby routed hole", () => {
    const { width, height, components } = rectangularFairway();
    const [component] = components;
    const unrouted = parklandMowingFrame(component, width, height, []);
    expect(unrouted.acrossBands).toEqual({ x: 1, y: 0 });
    expect(parklandMowingUv(unrouted, 3.125, 3)).toEqual(parklandMowingUv(unrouted, 3.125, 5));

    const routed = parklandMowingFrame(component, width, height, [{ tee: { x: 7, y: 1 }, green: { x: 7, y: 7 } }]);
    expect(routed.acrossBands.x).toBeCloseTo(0);
    expect(routed.acrossBands.y).toBeCloseTo(1);
    expect(parklandMowingUv(routed, 2, 4)[0]).toBeCloseTo(parklandMowingUv(routed, 12, 4)[0]);
    // One phase per connected surface, steady across neighboring geometry
    // and repeated at an integral period without any tile-origin reset.
    const light = parklandMowingBandsPixel(0, true);
    const dark = parklandMowingBandsPixel(0.5, true);
    expect(parklandMowingBandsPixel(100, true)).toEqual(light);
    expect(light[1] - dark[1]).toBeGreaterThan(70);
    expect(light[3]).toBe(dark[3]);
  });

  it("builds one tightly sampled, softly feathered collar on the natural exterior", () => {
    const { width, height, tiles, components } = rectangularFairway();
    // One side runs next to sand, which owns its own presentation.
    for (let x = 2; x < 13; x++) tiles[2 * width + x] = "sand";
    const collar = parklandFairwayCollar(components, tiles, width, height, ({ x, y }) => ({ x, y: y + 0.05 * x * x }));
    expect(collar.indices.length).toBeGreaterThan(100);
    expect(collar.positions.length).toBe(collar.uvs.length);
    expect(collar.uvs).toContain(0);
    expect(collar.uvs).toContain(0.5);
    expect(collar.uvs).toContain(1);
    const outer = [...collar.positions].filter((_, index) => index % 4 === 1);
    expect(outer.some((y) => y > 7)).toBe(true);
    expect(parklandCollarPixel(0, 0.5, true)[3]).toBe(0);
    expect(parklandCollarPixel(0.28, 0.5, true)[3]).toBeGreaterThan(100);
    // The outer edge should blend into grass without a dark pinstripe.
    const shoulder = [0.28, 0.48, 0.68, 0.88].map(x => parklandCollarPixel(x, 0.5, true)[1]);
    expect(shoulder[0]).toBeGreaterThanOrEqual(125);
    expect(shoulder).toEqual([...shoulder].sort((a, b) => a - b));
    expect(parklandCollarPixel(1, 0.5, true)[3]).toBe(0);
    expect(parklandCollarPixel(0.28, 0, true)[3]).toBe(0);
    expect(parklandCollarPixel(0.28, 1, true)[3]).toBe(0);
  });

  it("keeps one diagonal mowing phase and a continuous cut through changes of rough", () => {
    const width = 18, height = 3;
    const tiles = Array.from({ length: width * height }, (_, index): Terrain =>
      index < width ? (index % 3 === 0 ? "deep_rough" : "rough") : index < 2 * width ? "fairway" : "water");
    const components = buildLandscapeComponents(tiles, width, height).filter(part => part.terrain === "fairway");
    const frame = parklandMowingFrame(components[0], width, height, []);
    const u = (x: number, y: number) => parklandMowingUv(frame, x, y)[0];
    expect(u(0, 2) - u(0, 1)).toBeGreaterThan(0.05);
    expect(u(1, 1) - u(0, 1)).toBeLessThan(0.3);
    for (let x = 1; x < width; x++) {
      expect(u(x, 1) - u(x - 0.25, 1)).toBeCloseTo(u(x + 0.25, 1) - u(x, 1));
    }
    const light = parklandMowingBandsPixel(0, true);
    const dark = parklandMowingBandsPixel(0.5, true);
    const contrast = (light[1] - dark[1]) * light[3] / 255;
    expect(contrast).toBeGreaterThan(18);
    expect(contrast).toBeLessThan(22);
    // A defined central cut stays legible on single-cell approaches.
    expect(parklandMowingBandsPixel(.20, true)).toEqual(light);
    expect(parklandMowingBandsPixel(.30, true)).toEqual(dark);
    const collar = parklandFairwayCollar(components, Object.freeze(tiles), width, height, point => point);
    const depths: number[] = [];
    for (let i = 0; i < collar.positions.length; i += 4) {
      const [x, outer, , inner] = collar.positions.subarray(i, i + 4);
      expect(outer).toBeGreaterThan(0.5);
      expect(outer).toBeLessThan(1);
      expect(inner).toBeGreaterThan(1);
      expect(inner).toBeLessThan(1.33);
      if (x > 0 && x < width) expect(collar.uvs[i + 1]).toBe(0.5);
      if (depths.length) expect(Math.abs(outer - depths.at(-1)!)).toBeLessThan(0.04);
      depths.push(outer);
    }
    expect(Math.max(...depths) - Math.min(...depths)).toBeGreaterThan(0.2);
    expect(parklandFairwayCollar(components, tiles, width, height, point => point)).toEqual(collar);
  });

  it("rounds both directions of a right-angle cut unless a protected cell touches it", () => {
    function cornerAt(tiles: Terrain[]) {
      const parts = buildLandscapeComponents(tiles, 2, 2);
      const { surface } = buildFairwayCurve(parts, tiles, 2, 2);
      return surface(1, 1) ?? { x: 1, y: 1 };
    }
    for (const odd of ["rough", "fairway"] as const) for (let quadrant = 0; quadrant < 4; quadrant++) {
      const tiles = Array<Terrain>(4).fill(odd === "rough" ? "fairway" : "rough");
      tiles[quadrant] = odd;
      // The actual material corner moves into the minority quadrant.
      const { x, y } = cornerAt(tiles);
      expect((x - 1) * (quadrant % 2 ? 1 : -1)).toBeGreaterThan(0.2);
      expect((y - 1) * (quadrant >= 2 ? 1 : -1)).toBeGreaterThan(0.2);
      for (const terrain of ["path", "tee", "green", "sand", "water", "wetland", "waste_area"] as const) {
        tiles[3 - quadrant] = terrain;
        expect(cornerAt(tiles)).toEqual({ x: 1, y: 1 });
      }
    }
  });

  it("sweeps across consecutive steps and keeps the painted tooth and all lie centers at every tier", () => {
    // The dogleg and one-cell projection made by the curve brush.
    for (const thin of [false, true]) {
      const rows = [
        "................", "................", "...#............", "#######.........",
        thin ? "......###......." : "#########.......",
        thin ? "........########" : "################",
        thin ? "...........##..." : "......##########",
        thin ? "................" : "........########",
        "................",
      ];
      const width = rows[0].length, height = rows.length;
      const tiles = Object.freeze([...rows.join("")].map((value, i): Terrain =>
        value === "#" ? "fairway" : i % 3 ? "rough" : "deep_rough"));
      const components = buildLandscapeComponents(tiles, width, height);
      const { runs, surface } = buildFairwayCurve(components, tiles, width, height);
      const at = (x: number, y: number) => surface(x, y) ?? { x, y };
      const bend = runs.find(run => run[0].x === 0)!;
      const section = bend.filter(({ x }) => x > 5.5 && x < 10.5);
      expect(section.length).toBeGreaterThan(20);
      for (let i = 1; i < section.length; i++) {
        expect(section[i].x).toBeGreaterThan(section[i - 1].x);
        expect(section[i].y).toBeGreaterThan(section[i - 1].y);
      }
      // The arc starts ahead of the turn and continues past the second riser.
      expect(at(6, 3).y).toBeGreaterThan(3.05);
      expect(at(7, 3).x).toBeLessThan(6.75);
      expect(at(9, 5).x).toBeGreaterThan(9.25);
      expect(at(10, 5).y).toBeLessThan(4.95);
      expect(at(3.5, 2).y).toBeGreaterThan(2.2);
      expect(buildFairwayCurve(components, tiles, width, height).runs).toEqual(runs);

      const area = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      for (const step of [1, 0.5, 0.25]) {
        let minimum = Infinity;
        for (let x = 0; x < width; x++) for (let y = 0; y < height; y++) {
          const ring: Point[] = [];
          for (let t = 0; t < 1; t += step) ring.push(at(x + t, y));
          for (let t = 0; t < 1; t += step) ring.push(at(x + 1, y + t));
          for (let t = 0; t < 1; t += step) ring.push(at(x + 1 - t, y + 1));
          for (let t = 0; t < 1; t += step) ring.push(at(x, y + 1 - t));
          expect(pointInLandscapeRing(ring, { x: x + 0.5, y: y + 0.5 })).toBe(true);
          for (let u = x; u < x + 1; u += step) for (let v = y; v < y + 1; v += step) {
            const a = at(u, v), b = at(u + step, v), c = at(u + step, v + step), d = at(u, v + step);
            minimum = Math.min(minimum, area(a, b, c), area(a, c, d));
          }
        }
        expect(minimum).toBeGreaterThan(0);
      }
    }
  });

  it("marks every owner of a displaced mesh vertex and skips open meadow", () => {
    const width = 18, height = 12;
    const tiles = Array<Terrain>(width * height).fill("rough");
    tiles.fill("fairway", 58, 66);
    tiles.fill("fairway", 82, 86);
    const { surface } = buildFairwayCurve(buildLandscapeComponents(tiles, width, height), tiles, width, height);
    expect(surface.cells[0]).toBe(0);
    expect(surface.cells.filter(Boolean).length).toBeLessThan(tiles.length / 2);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (surface.cells[y * width + x]) continue;
      for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
        const u = x + i / 4, v = y + j / 4;
        const moved = surface(u, v);
        if (moved) expect(moved).toEqual({ x: u, y: v });
      }
    }
  });

  it("keeps a rounded, broad cap on the end of a single brush pass", () => {
    const width = 10, height = 5;
    const tiles = Array<Terrain>(width * height).fill("rough");
    tiles.fill("fairway", 22, 28);
    const parts = buildLandscapeComponents(tiles, width, height);
    const { surface } = buildFairwayCurve(parts, tiles, width, height);
    for (const x of [2, 8]) {
      const left = surface(x, 2)!, right = surface(x, 3)!;
      expect(right.y - left.y).toBeGreaterThan(0.5);
      expect(right.y - left.y).toBeLessThan(0.8);
      expect(Math.abs(surface(x, 2.5)!.x - x)).toBeLessThan(Math.abs(left.x - x));
    }
  });

  it("tapers at the sand, water and path corners of a mixed dogleg", () => {
    const rows = [
      "................", "...#sssss.......", "#######.s..www..", "#########.www...",
      "################", "......#######p##", "..ppppp.#####p##", "......pp...##p..", ".......ppppppp..",
    ];
    const key: Record<string, Terrain> = { ".": "rough", "#": "fairway", s: "sand", w: "water", p: "path" };
    const tiles = [...rows.join("")].map(value => key[value]);
    const width = rows[0].length, height = rows.length;
    const components = buildLandscapeComponents(tiles, width, height);
    const { surface } = buildFairwayCurve(components, tiles, width, height);
    const { positions } = parklandFairwayCollar(components, tiles, width, height, point => point);
    for (let cell = 0; cell < tiles.length; cell++) {
      if (tiles[cell] === "fairway" || tiles[cell] === "rough") continue;
      const x = cell % width, y = Math.floor(cell / width);
      for (let i = 0; i < positions.length; i += 2) {
        const u = positions[i], v = positions[i + 1];
        if (u > x && u < x + 1 && v > y && v < y + 1) throw new Error("Collar inside " + tiles[cell]);
      }
      for (let u = x; u <= x + 1; u += 0.25) for (let v = y; v <= y + 1; v += 0.25) {
        expect(surface(u, v) ?? { x: u, y: v }).toEqual({ x: u, y: v });
      }
    }
  });

  it("stops at maintained surfaces, paths and every hazard, even midway along a straight cut", () => {
    const row: Terrain[] = ["rough", "tee", "green", "sand", "water", "wetland", "waste_area", "path", "rough"];
    const width = row.length;
    const tiles = [...row, ...Array<Terrain>(width).fill("fairway")];
    const components = buildLandscapeComponents(tiles, width, 2).filter(part => part.terrain === "fairway");
    const { positions } = parklandFairwayCollar(components, tiles, width, 2, point => point);
    expect(positions.length).toBeGreaterThan(0);
    for (let i = 0; i < positions.length; i += 2) {
      expect(positions[i] <= 1 || positions[i] >= width - 1).toBe(true);
    }
  });

  it("softens Parkland shade while preserving continuous grade and the other biome treatments", () => {
    const { width, height, tiles } = rectangularFairway();
    const course = { ...DEFAULT_COURSE, width, height, tiles, holes: [], elevations: tiles.map((_, index) => index % width > 7 ? 4 : 0) };
    const field = buildVisualHeightfield(course);
    const current = buildMacroLandformRaster(field, tiles, "parkland", 4);
    const daylight = buildMacroLandformRaster(field, tiles, "parkland", 4, "parkland-daylight");
    expect(daylight.maximumGrade).toBe(current.maximumGrade);
    expect(daylight.highlight).toEqual(current.highlight);
    const oldShadowMaximum = current.shadow.reduce((max, sample) => Math.max(max, sample), 0);
    const newShadowMaximum = daylight.shadow.reduce((max, sample) => Math.max(max, sample), 0);
    expect(newShadowMaximum).toBeGreaterThan(20);
    expect(newShadowMaximum).toBeLessThanOrEqual(Math.ceil(oldShadowMaximum / 2));
    expect(buildMacroLandformRaster(field, tiles, "links", 4, "parkland-daylight"))
      .toEqual(buildMacroLandformRaster(field, tiles, "links", 4));
  });
});
