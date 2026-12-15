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
