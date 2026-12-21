import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE } from "../models/defaults";
import type { Point, Terrain } from "../models/types";
import { buildLandscapeComponents, buildVisualHeightfield, pointInLandscapeRing } from "./landscapeGeometry";
import { buildMacroLandformRaster } from "./macroLandform";
import { buildFairwayCurve } from "./parklandFairwayCurve";
import {
  approachShoulders, parklandCollarPixel, parklandFairwayCollar, parklandMowingBandsPixel, parklandMowingFrame, parklandMowingUv,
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
    expect(light[1] - dark[1]).toBeGreaterThan(50);
    expect(light[3]).toBe(dark[3]);
  });

  it("keeps broad fairway mowing and accessibility pixels while softening only narrow cuts", () => {
    const { components, width, height } = rectangularFairway();
    const frame = parklandMowingFrame(components[0], width, height, []);
    expect(frame.narrowness).toBe(0);
    expect(parklandMowingUv(frame, 3, 4)[1]).toBe(0);
    expect(parklandMowingBandsPixel(.20, true, frame.narrowness)).toEqual(parklandMowingBandsPixel(0, true));
    expect(parklandMowingBandsPixel(.30, true, frame.narrowness)).toEqual(parklandMowingBandsPixel(.5, true));
    for (let i = 0; i <= 64; i++) {
      const phase = i / 64;
      expect(parklandMowingBandsPixel(phase, false, 1)).toEqual(parklandMowingBandsPixel(phase, false, 0));
      expect(parklandMowingBandsPixel(phase, true, 1)).toEqual(parklandMowingBandsPixel(phase + 1, true, 1));
    }
    const narrowAlpha = parklandMowingBandsPixel(0, true, 1)[3];
    const wideAlpha = parklandMowingBandsPixel(0, true, 0)[3];
    expect(narrowAlpha / wideAlpha).toBeGreaterThan(.8);
    expect(narrowAlpha / wideAlpha).toBeLessThan(.9);
  });

  it("keeps a continuous short-cut body above meadow at overview in both nap directions", () => {
    // Representative meadow values include the brighter open-ground patches.
    // At a narrow route's dark nap the cut must still lift, not disappear.
    for (const narrowness of [0, .5, 1]) {
      for (const meadow of [85, 105, 120]) {
        const dark = parklandMowingBandsPixel(.5, true, narrowness);
        const composite = meadow + (dark[1] - meadow) * dark[3] / 255;
        expect(composite - meadow).toBeGreaterThan(10);
      }
    }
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
    const outer = [...collar.positions].filter((_, index) => index % 6 === 1);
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
    expect(frame.narrowness).toBe(1);
    expect(parklandMowingUv(frame, 2, 1)[1]).toBe(1);
    const light = parklandMowingBandsPixel(0, true, frame.narrowness);
    const dark = parklandMowingBandsPixel(0.5, true, frame.narrowness);
    const contrast = (light[1] - dark[1]) * light[3] / 255;
    expect(contrast).toBeGreaterThan(18);
    expect(contrast).toBeLessThan(21);
    // The striped nap stays legible, but the transition now begins before
    // the old plateau ends, so narrow approaches don't become hard blocks.
    expect(parklandMowingBandsPixel(.20, true, 1)[1]).toBeLessThan(light[1]);
    expect(parklandMowingBandsPixel(.30, true, 1)[1]).toBeGreaterThan(dark[1]);
    expect(parklandMowingBandsPixel(.25, true, 1)[1]).toBe(Math.round((light[1] + dark[1]) / 2));
    const collar = parklandFairwayCollar(components, Object.freeze(tiles), width, height, point => point);
    const depths: number[] = [];
    for (let i = 0; i < collar.positions.length; i += 6) {
      const [x, outer, , seam, , inner] = collar.positions.subarray(i, i + 6);
      expect(seam).toBe(1);
      expect(outer).toBeGreaterThan(0.5);
      expect(outer).toBeLessThan(1);
      expect(inner).toBeGreaterThan(1);
      expect(inner).toBeLessThan(1.33);
      if (x > 0 && x < width) expect(collar.uvs[i + 1]).toBe(0.5);
      if (depths.length) expect(Math.abs(outer - depths.at(-1)!)).toBeLessThan(0.04);
      depths.push(outer);
    }
    expect(Math.max(...depths) - Math.min(...depths)).toBeGreaterThan(0.17);
    expect(parklandFairwayCollar(components, tiles, width, height, point => point)).toEqual(collar);
  });

  it("anchors the shoulder midtone to grade and gradually opens the approach to a finishing green", () => {
    const width = 15, height = 7;
    const tiles = Array<Terrain>(width * height).fill("rough");
    for (let x = 2; x < 10; x++) tiles[3 * width + x] = "fairway";
    tiles[3 * width + 10] = "green";
    const original = [...tiles];
    // Hold the authoritative contour fixed so the extra width is measured
    // independently of material rounding at the green junction.
    const run = Array.from({ length: 25 }, (_, i) => ({ x: 3 + i / 4, y: 3 }));
    const components = buildLandscapeComponents(tiles, width, height);
    const project = ({ x, y }: Point) => ({ x: x * 2 - y, y: y + x * x * 0.02 });
    const collar = parklandFairwayCollar(components, Object.freeze(tiles), width, height, project, [run]);
    expect(collar.positions.length).toBe(run.length * 6);
    expect(collar.indices.length).toBe((run.length - 1) * 12);
    expect(Math.max(...collar.indices)).toBe(run.length * 3 - 1);
    for (let i = 0; i < run.length; i++) {
      const seam = project(run[i]);
      expect(collar.positions[i * 6 + 2]).toBeCloseTo(seam.x, 5);
      expect(collar.positions[i * 6 + 3]).toBeCloseTo(seam.y, 5);
      expect(collar.uvs[i * 6 + 2]).toBeCloseTo(0.6);
    }
    const baselineTiles = [...tiles];
    baselineTiles[3 * width + 10] = "rough";
    const baseline = parklandFairwayCollar(components, baselineTiles, width, height, point => point, [run]);
    const flared = parklandFairwayCollar(components, tiles, width, height, point => point, [run]);
    const extraWidth = run.map((_, i) => baseline.positions[i * 6 + 1] - flared.positions[i * 6 + 1]);
    expect(extraWidth[0]).toBe(0);
    expect(extraWidth.at(-1)).toBeGreaterThan(0.04);
    for (let i = 1; i < extraWidth.length; i++) {
      expect(extraWidth[i]).toBeGreaterThanOrEqual(extraWidth[i - 1] - 1e-6);
      expect(extraWidth[i] - extraWidth[i - 1]).toBeLessThan(0.012);
    }
    // A larger authored green retains its existing surround treatment.
    const broadGreen = [...tiles];
    broadGreen[3 * width + 11] = "green";
    const broad = parklandFairwayCollar(components, broadGreen, width, height, point => point, [run]);
    expect(broad.positions).toEqual(baseline.positions);
    expect(tiles).toEqual(original);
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

it("feathers the approach into a mixed corner, staying clear of adjacent sand and paths", () => {
  const tiles = Array<Terrain>(25).fill("rough");
  tiles[12] = "green";
  tiles[11] = "fairway";
  tiles[7] = "sand";
  tiles[17] = "path";
  const before = [...tiles];
  const runs = approachShoulders([12], tiles, 5);
  expect(runs).toHaveLength(1);
  expect(runs[0][6].x).toBeGreaterThan(2);
  const ribbon = parklandFairwayCollar([], tiles, 5, 5, p => p, [], [12]);
  expect(ribbon.indices.length).toBeGreaterThan(0);
  expect(ribbon.positions.some((x, i) => i % 2 === 0 && x < 2)).toBe(true);
  expect(ribbon.positions.some((x, i) => i % 2 === 0 && x > 2.15)).toBe(true);
  expect(ribbon.positions.every((y, i) => i % 2 === 0 || y >= 2 && y <= 3)).toBe(true);
  expect(tiles).toEqual(before);
  expect(approachShoulders([10], tiles.map((t, i) => i === 9 ? "fairway" : i === 11 ? "rough" : t), 5)).toEqual([]);
});
