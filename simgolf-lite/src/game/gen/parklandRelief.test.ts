import { describe, expect, it } from "vitest";
import type { Terrain } from "../models/types";
import { COURSE_WIDTH as W, COURSE_HEIGHT as H, STARTER_PARCEL_WIDTH as SW, STARTER_PARCEL_HEIGHT as SH } from "../models/constants";
import { generateNewGameLandscape } from "./generateWildLand";
import { applyParklandRelief } from "./parklandRelief";

function changedComponents(before: readonly number[], after: readonly number[]): number[] {
  const pending = new Set(before.flatMap((v, i) => v === after[i] ? [] : [i]));
  const sizes: number[] = [];
  while (pending.size) {
    const queue = [pending.values().next().value!];
    pending.delete(queue[0]);
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const i = queue[cursor];
      for (const n of [i - W, i + W, i - 1, i + 1]) if (pending.delete(n)) queue.push(n);
    }
    sizes.push(queue.length);
  }
  return sizes;
}

function countAbruptDryEdges(tiles: readonly Terrain[], heights: readonly number[]): number {
  let count = 0;
  for (let y = 0; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (tiles[i] !== "rough" && tiles[i] !== "deep_rough") continue;
    for (const n of [i + 1, i + W - 1, i + W, i + W + 1]) {
      if ((tiles[n] === "rough" || tiles[n] === "deep_rough") && Math.abs(heights[i] - heights[n]) > 1) count++;
    }
  }
  return count;
}

describe("restrained Parkland opening relief", () => {
  it.each([7, 42, 424242, 99001, 111, 8675309])("adds connected contours without new dry cliffs for seed %s", seed => {
    const zones = [{ x: 90, y: 57 }, { x: 141, y: 52 }];
    const land = generateNewGameLandscape(W, H, seed, zones, "parkland", false);
    const before = [...land.elevations];
    const heights = applyParklandRelief(W, H, seed, Object.freeze(land.tiles), Object.freeze(land.elevations), zones);
    const components = changedComponents(before, heights);
    const changed = components.reduce((a, b) => a + b, 0);
    expect(heights).toEqual(applyParklandRelief(W, H, seed, land.tiles, before, zones));
    expect(land.elevations).toEqual(before);
    // More than scattered single-tile bumps, less than a wholesale resculpt.
    expect(changed).toBeGreaterThan(SW * SH * .025);
    expect(changed).toBeLessThanOrEqual(SW * SH * .10);
    expect(components.length).toBeGreaterThanOrEqual(2);
    expect(components.every(size => size >= 35)).toBe(true);
    expect(countAbruptDryEdges(land.tiles, heights)).toBe(countAbruptDryEdges(land.tiles, before));
    for (let i = 0; i < heights.length; i++) {
      if (heights[i] === before[i]) continue;
      const x = i % W, y = Math.floor(i / W);
      expect(before[i]).toBe(2);
      expect(Math.abs(heights[i] - before[i])).toBe(1);
      expect(heights[i]).toBeGreaterThanOrEqual(1);
      expect(heights[i]).toBeLessThanOrEqual(3);
      expect(x).toBeGreaterThanOrEqual((W - SW) / 2 + 5);
      expect(x).toBeLessThan((W + SW) / 2 - 5);
      expect(y).toBeGreaterThanOrEqual((H - SH) / 2 + 5);
      expect(y).toBeLessThan((H + SH) / 2 - 5);
      expect(Math.hypot(x - W / 2, y - H / 2)).toBeGreaterThan(12);
      expect(zones.every(p => Math.hypot(x - p.x, y - p.y) > 5)).toBe(true);
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        expect(["rough", "deep_rough"]).toContain(land.tiles[(y + dy) * W + x + dx]);
      }
    }
  });

  it("preserves authored surfaces, banks and dry routes on an otherwise flat property", () => {
    const tiles = Array<Terrain>(W * H).fill("rough");
    const before = Array<number>(W * H).fill(2);
    for (let y = 40; y < 100; y++) {
      tiles[y * W + 75] = "water";
      before[y * W + 75] = 0;
      tiles[y * W + 145] = "fairway";
    }
    tiles[60 * W + 100] = "green";
    tiles[90 * W + 120] = "tee";
    const heights = applyParklandRelief(W, H, 424242, tiles, before);
    expect(changedComponents(before, heights).reduce((a, b) => a + b, 0)).toBeGreaterThan(300);
    for (let y = 36; y < 104; y++) for (const x of [71, 72, 73, 74, 75, 76, 77, 78, 79, 141, 142, 143, 144, 145, 146, 147, 148, 149]) {
      expect(heights[y * W + x]).toBe(before[y * W + x]);
    }
    expect(heights[60 * W + 100]).toBe(2);
    expect(heights[90 * W + 120]).toBe(2);
    expect(countAbruptDryEdges(tiles, heights)).toBe(0);
  });

  it("does not amplify existing hills or excavate valleys", () => {
    const tiles = Array<Terrain>(W * H).fill("rough");
    for (const height of [0, 1, 3, 4]) {
      const original = Array<number>(W * H).fill(height);
      expect(applyParklandRelief(W, H, 42, tiles, original)).toEqual(original);
    }
    expect(applyParklandRelief(4, 4, 42, tiles.slice(0, 16), beforeFlat(16))).toEqual(beforeFlat(16));
  });
});

function beforeFlat(length: number) { return Array<number>(length).fill(2); }
