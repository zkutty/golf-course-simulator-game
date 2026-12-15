import { describe, expect, it } from "vitest";
import type { Obstacle, Terrain } from "../models/types";
import { edgeTreeScale, indexPaintPreview } from "./parklandSightlines";

describe("woodland sight lines", () => {
  const tree: Obstacle = { type: "tree", origin: "natural", x: 4, y: 4 };
  it.each(["green", "fairway", "tee"] as const)("grades native crowns along a %s without changing player plantings", surface => {
    const tiles = Array<Terrain>(81).fill("rough");
    expect(edgeTreeScale(tree, 2, tiles, 9)).toBe(2);
    tiles[4 * 9 + 6] = surface;
    const outer = edgeTreeScale(tree, 2, tiles, 9);
    expect(outer).toBeLessThan(2);
    tiles[3 * 9 + 3] = surface;
    expect(edgeTreeScale(tree, 2, tiles, 9)).toBeLessThan(outer);
    expect(edgeTreeScale({ ...tree, origin: "player" }, 2, tiles, 9)).toBe(2);
    expect(edgeTreeScale({ ...tree, origin: undefined }, 2, tiles, 9)).toBe(2);
    expect(edgeTreeScale({ ...tree, type: "bush" }, 2, tiles, 9)).toBe(2);
  });

  it("keeps gaps between disjoint edits clear and releases the mask on cancellation", () => {
    const points = [{x: 30, y: 7}, {x: 0, y: 4}];
    const project = (p: typeof points[number]) => ({ x: p.x * 10, y: p.y * 10 });
    const covers = indexPaintPreview(points, project)!;
    expect(covers(4, 70, 48, 50)).toBe(true);
    expect(covers(297, 105, 48, 50)).toBe(true);
    expect(covers(160, 85, 48, 50)).toBe(false);
    expect(covers(4, 12, 48, 50)).toBe(false);
    expect(covers(4, 132, 48, 50)).toBe(false);
    expect(points[0].x).toBe(30);
    expect(indexPaintPreview([], project)).toBeUndefined();
  });
});
