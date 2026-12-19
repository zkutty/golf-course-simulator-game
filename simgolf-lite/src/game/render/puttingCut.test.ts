import { describe, expect, it } from "vitest";
import { puttingDirection, puttingPixel, puttingUv } from "./puttingCut";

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
    expect(puttingPixel(.25, 1)).not.toEqual(puttingPixel(.75, 1));
    expect(puttingPixel(.25, 0)).toEqual(puttingPixel(.75, 0));
    expect(puttingPixel(.25, 0)[1]).toBeLessThan(puttingPixel(.25, 1)[1]);
  });
});
