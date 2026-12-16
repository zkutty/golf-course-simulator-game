import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { buildParklandMeadowPixels, parklandMeadowField, parklandMeadowUv, PARKLAND_MEADOW_PERIOD_TILES } from "./parklandMeadowTurf";

describe("Parkland meadow finish", () => {
  it("preserves all premultiplied pixels in the production-size meadow source", () => {
    const hash = createHash("sha256").update(buildParklandMeadowPixels()).digest("hex");
    expect(hash).toBe("b5b25b525e0a8eace74485c17a0e503621f459769cfb0cec21674f7477093a8f");
  });

  it("keeps one continuous field across tile boundaries and the large texture wrap", () => {
    for (const [x, y] of [[0, 0], [3.3, 7.8], [31.4, 50.2], [-4.1, 8.3]]) {
      expect(parklandMeadowField(x + PARKLAND_MEADOW_PERIOD_TILES, y)).toBeCloseTo(parklandMeadowField(x, y), 10);
      expect(parklandMeadowField(x, y + PARKLAND_MEADOW_PERIOD_TILES)).toBeCloseTo(parklandMeadowField(x, y), 10);
      expect(Math.abs(parklandMeadowField(x - 0.001, y) - parklandMeadowField(x + 0.001, y))).toBeLessThan(0.005);
    }
    expect(parklandMeadowUv(8, 16)).toEqual([0.125, 0.25]);
    // Unlike the existing eight-tile material, large meadow patches do not
    // recur inside a normal editing viewport.
    expect(parklandMeadowField(3, 7)).not.toBeCloseTo(parklandMeadowField(11, 7), 2);
  });

  it("bakes deterministic, restrained premultiplied color with visible tonal range", () => {
    const pixels = buildParklandMeadowPixels(128);
    expect(pixels).toEqual(buildParklandMeadowPixels(128));
    let minimum = 255;
    let maximum = 0;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const alpha = pixels[offset + 3];
      minimum = Math.min(minimum, alpha);
      maximum = Math.max(maximum, alpha);
      expect(pixels[offset]).toBeLessThanOrEqual(alpha);
      expect(pixels[offset + 1]).toBeLessThanOrEqual(alpha);
      expect(pixels[offset + 2]).toBeLessThanOrEqual(alpha);
    }
    expect(minimum).toBe(0);
    expect(maximum).toBeGreaterThan(50);
    expect(maximum).toBeLessThan(210);
  });

  it("retains broad warm and cool grass variation after reduction to playing scale", () => {
    const size = 256;
    const pixels = buildParklandMeadowPixels(size);
    const patches: number[][] = [];
    // Average four-tile patches over representative rough. A few bright
    // blades or flowers cannot provide the contrast this check requires.
    for (let y = 0; y < size; y += 16) for (let x = 0; x < size; x += 16) {
      const channels = [0, 0, 0];
      for (let dy = 0; dy < 16; dy++) for (let dx = 0; dx < 16; dx++) {
        const at = ((y + dy) * size + x + dx) * 4;
        const remaining = 1 - pixels[at + 3] / 255;
        for (let c = 0; c < 3; c++) channels[c] += pixels[at + c] + [49, 117, 59][c] * remaining;
      }
      patches.push(channels.map(value => value / 256));
    }
    const reds = patches.map(([red]) => red);
    const greens = patches.map(([, green]) => green);
    expect(Math.max(...reds) - Math.min(...reds)).toBeGreaterThan(35);
    expect(Math.max(...greens) - Math.min(...greens)).toBeGreaterThan(18);
    const warm = patches.filter(([red]) => red > 62).length / patches.length;
    expect(warm).toBeGreaterThan(.25);
    expect(warm).toBeLessThan(.65);
  });
});

it("fades through the shared rough boundary without wrapping adjacent map rows", async () => {
  const { meadowEdgePixel, meadowEdgeWeight } = await import("./parklandMeadowTurf");
  const tiles = ["rough", "deep_rough", "rough", "deep_rough"];
  const sample = (x: number) => meadowEdgeWeight(tiles, 2, x, 1);
  expect([0, .5, 1, 1.5, 2].map(sample)).toEqual([0, 0, .5, 1, .5]);
  expect(sample(1 - .001)).toBeCloseTo(sample(1 + .001), 2);
  expect(meadowEdgePixel(0)[3]).toBe(0);
  expect(meadowEdgePixel(.5)[3]).toBeGreaterThan(200);
  expect(meadowEdgePixel(1)[3]).toBe(0);
});
