import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { onTreeRough, treeFloorBeds, type TreeGround } from "../geometry/treeFootprint";
import { fairwayTreeFloor } from "./fairwayTreeFloor";
import type { WoodlandFloor } from "./woodlandFloor";

function ground() {
  return { width: 7, height: 6, tiles: Array<string>(42).fill("fairway"), obstacles: [
    { x: 2, y: 3, type: "tree" }, { x: 3, y: 2, type: "tree" }, { x: 4, y: 2, type: "tree" },
  ] };
}
function pixel(floor: WoodlandFloor, id: number, u: number, v: number) {
  const index = floor.cells.indexOf(id);
  const columns = floor.width / floor.stride;
  const col = index % columns * floor.stride + u, row = Math.floor(index / columns) * floor.stride + v;
  const i = (row * floor.width + col) * 4;
  return floor.pixels.subarray(i, i + 4);
}
function render(input: TreeGround, quality: "high" | "medium" | "low" = "high") {
  return fairwayTreeFloor(input, treeFloorBeds(input), quality);
}

describe("fairway tree floor", () => {
  it.each(["high", "medium", "low"] as const)("covers the shared lie and joins through the diagonal and side at %s", quality => {
    const input = ground();
    const floor = render(input, quality)!;
    // Pixel-for-pixel reference from the original full-grid distance pass.
    const original = {
      high: "29f7558731c3959dda32b757014cff07e7321571ffbe48d1bc78ce6f3766d689",
      medium: "37883fcf1522ffe61ea3e3e2a0f9abf5a83d5beab70fb1c5161227d5fee5f3a1",
      low: "2b6adf50576c109bb5552673a16df741ed0924d2e83e3dd529ffd2307391c5e0",
    };
    expect(createHash("sha256").update(floor.pixels).digest("hex")).toBe(original[quality]);
    const n = floor.stride - 1;
    let mismatches = 0;
    for (const cell of floor.cells) {
      for (let u = 0; u < n; u += 3) for (let v = 0; v < n; v += 3) {
        const x = cell % input.width + u / n, y = Math.floor(cell / input.width) + v / n;
        const rough = onTreeRough(input, { x: x - .5, y: y - .5 });
        if ((pixel(floor, cell, u, v)[3] > 0) !== rough) mismatches++;
      }
    }
    expect(mismatches).toBe(0);
    for (const [cell, u, v] of [[23, n, 0], [17, 0, n], [17, n, n / 2], [18, 0, n / 2]]) {
      expect(pixel(floor, cell, u, v)[3]).toBe(255);
    }
    for (let v = 0; v <= n; v++) expect(pixel(floor, 17, n, v)).toEqual(pixel(floor, 18, 0, v));
  });

  it("stops at protected terrain, includes adjoining rough and caches by terrain, trees and quality", () => {
    const input = ground();
    input.tiles[18] = "rough";
    input.tiles[19] = "path";
    const floor = render(input)!;
    expect(floor.cells).not.toContain(19);
    expect(pixel(floor, 18, 36, 36)[3]).toBe(255);
    expect(render(input)).toBe(floor);
    expect(render(input, "low")!.stride).toBeLessThan(floor.stride);
    const other = render({ ...input, obstacles: [...input.obstacles].reverse() })!;
    expect(other).not.toBe(floor);
    expect(other.cells).toEqual(floor.cells);
    expect(other.pixels.every((value, i) => value === floor.pixels[i])).toBe(true);
    expect(render({ ...input, tiles: input.tiles.map(() => "rough") })).toBeNull();
    expect(render({ ...input, obstacles: [] })).toBeNull();
  });
});
