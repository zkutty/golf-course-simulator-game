import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE } from "../models/defaults";
import type { Terrain } from "../models/types";
import { buildLandscapeComponents, buildVisualHeightfield } from "./landscapeGeometry";
import { buildMacroLandformRaster } from "./macroLandform";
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
      const parts = buildLandscapeComponents(tiles, 2, 2).filter(part => part.terrain === "fairway");
      const { positions, uvs } = parklandFairwayCollar(parts, tiles, 2, 2, point => point);
      const patch = [];
      for (let i = 0; i < positions.length; i += 2) {
        if (uvs[i + 1] <= 0.55) continue;
        patch.push({ x: positions[i], y: positions[i + 1], cut: uvs[i], fade: uvs[i + 1] });
      }
      return patch;
    }
    for (const odd of ["rough", "fairway"] as const) for (let quadrant = 0; quadrant < 4; quadrant++) {
      const tiles = Array<Terrain>(4).fill(odd === "rough" ? "fairway" : "rough");
      tiles[quadrant] = odd;
      const patch = cornerAt(tiles);
      const tip = patch.find(({ x, y }) => x === 1 && y === 1);
      expect(tip?.cut).toBe(odd === "fairway" ? 0 : 1);
      const arc = patch.find(({ x, y }) =>
        x === (quadrant % 2 ? 1.25 : 0.75) && y === (quadrant >= 2 ? 1.25 : 0.75));
      expect(arc?.cut).toBeGreaterThan(0);
      expect(arc?.cut).toBeLessThan(1);
      expect(patch.some(({ fade }) => fade === 1)).toBe(true);
      const outside = patch.find(({ x, y }) =>
        x === (quadrant % 2 ? 0.75 : 1.25) && y === (quadrant >= 2 ? 0.75 : 1.25));
      expect(outside?.fade).toBe(1);
      tiles[3 - quadrant] = "path";
      expect(cornerAt(tiles)).toHaveLength(0);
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
