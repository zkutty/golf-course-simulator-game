import { describe, expect, it } from "vitest";
import { puttingDirection, puttingPixel, puttingPlot, puttingUv } from "./puttingCut";

describe("putting passes", () => {
  const axis = puttingDirection("north");
  it("keeps one phase across the seam and rims only the outside and the notch", () => {
    const tiles = ["green", "green", "green", "fairway"] as const;
    const uv = (x: number, y: number) => puttingUv(axis, x, y, tiles, 2);
    expect(uv(1, .5)[1]).toBe(1);
    expect(uv(.5, 1)[1]).toBe(1);
    expect(uv(1, 1)[1]).toBe(0);
    expect(uv(0, .5)[1]).toBe(0);
    expect(uv(2, .5)[1]).toBe(0);
    expect(uv(1 - 1e-8, .5)[0]).toBeCloseTo(uv(1 + 1e-8, .5)[0]);
  });

  it("rounds a convex corner with room for the cup on a single tile", () => {
    const edge = (x: number, y: number) => puttingUv(axis, x, y, ["green"], 1)[1];
    expect(edge(.125, .125)).toBeLessThan(edge(.125, .5));
    expect(edge(.5, .5)).toBe(1);
    expect(edge(.125, .125)).toBeCloseTo(edge(.875, .875));
  });

  it("repeats narrow mower passes with a continuous first cut", () => {
    expect(puttingDirection("north")).toEqual(axis);
    expect(Math.hypot(axis.x, axis.y)).toBeCloseTo(1);
    expect(puttingPixel(.25, 1)).toEqual(puttingPixel(1.25, 1));
    expect(puttingPixel(.25, 1)[3]).toBeGreaterThanOrEqual(245);
    expect(puttingPixel(.25, 0)[3]).toBe(0);
    expect(puttingPixel(.25, 1)).not.toEqual(puttingPixel(.75, 1));
    expect(puttingPixel(.25, 0)).toEqual(puttingPixel(.75, 0));
    expect(puttingPixel(.25, 0)[1]).toBeLessThan(puttingPixel(.25, 1)[1]);
  });
});

it("shapes equal plots differently without cutting out playable centres or filling an island", () => {
  const bounds = { minX: 0, minY: 0, maxX: 5, maxY: 5 };
  const tiles = Array(25).fill("green");
  tiles[12] = "rough";
  const outlines = new Set<string>();
  for (let k = 0; k < 32; k++) {
    const axis = puttingDirection("plot-" + k, bounds);
    const height = (x: number, y: number) => puttingUv(axis, x, y, tiles, 5)[1];
    for (let i = 0; i < tiles.length; i++) {
      const cut = height(i % 5 + .5, Math.floor(i / 5) + .5);
      if (i === 12) expect(cut).toBe(0);
      else expect(cut).toBeGreaterThan(.65);
    }
    expect(height(2, 2.5)).toBe(0);
    expect(height(1 - 1e-8, .22)).toBeCloseTo(height(1 + 1e-8, .22));
    outlines.add(Array.from({ length: 39 }, (_, i) => height((i + 1) / 8, .24).toFixed(1)).join());
  }
  expect(outlines.size).toBeGreaterThanOrEqual(4);
});

it("keeps compact profiles continuous with a bright interior at every alternate pin", () => {
  for (const width of [2, 3]) for (const height of [2, 3]) {
    const tiles = Array(width * height).fill("green");
    const shapes = new Set<number>();
    for (let k = 0; k < 64; k++) {
      const axis = puttingDirection("green" + k, { minX: 0, minY: 0, maxX: width, maxY: height }, tiles.length);
      shapes.add(axis.shape);
      const cut = (x: number, y: number) => puttingUv(axis, x, y, tiles, width)[1];
      for (let y = .5; y < height; y++) for (let x = .5; x < width; x++) expect(cut(x, y)).toBeGreaterThan(.68);
      expect(cut(0, 0)).toBe(0);
      expect(cut(1 - 1e-7, .18)).toBeCloseTo(cut(1 + 1e-7, .18));
    }
    expect(shapes.size).toBe(4);
  }
});

it("measures the cut independently of a bordering path and preserves an interior gap", () => {
  const component = { cells: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], bounds: { minX: 0, maxX: 3, minY: 0, maxY: 4 } };
  const tiles = component.cells.map(i => i < 3 ? "path" as const : "green" as const);
  const { cells, bounds } = puttingPlot(component, tiles, 3);
  expect(bounds).toEqual({ minX: 0, maxX: 3, minY: 1, maxY: 4 });
  expect(puttingDirection("bank", bounds, cells.length)).toMatchObject({ compact: true, cy: 2.5 });
  tiles[7] = "path";
  const split = puttingPlot(component, tiles, 3);
  expect(puttingDirection("bank", split.bounds, split.cells.length).compact).toBe(false);
});
