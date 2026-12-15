import { describe, expect, it } from "vitest";
import type { Point, Terrain } from "../models/types";
import { ISO_ROTATIONS, worldToIso } from "./iso";
import { buildLandscapeComponents } from "./landscapeGeometry";
import { buildFairwayCurve } from "./parklandFairwayCurve";
import { parklandFairwayPreview } from "./parklandFairwayPreview";
import { buildTerrainPresentationMap } from "./terrainPresentationPolicy";

const identity = (x: number, y: number) => ({ x, y });
const width = 48, height = 36;
const at = ({ x, y }: Point) => y * width + x;
const turf = () => Array<Terrain>(width * height).fill("rough");
const pairs = (points: number[]) => Array.from({ length: points.length / 2 }, (_, i) => ({
  x: points[2 * i], y: points[2 * i + 1],
}));

describe("Parkland fairway paint preview", () => {
  it("samples the finished collar at every rotation on sloping ground for a dab and bent strokes", () => {
    for (const rows of [["#"], ["###....", "..###..", "....###"], ["###....", "####...", ".#####.", "...####"]]) {
      const tiles = Object.freeze(turf());
      const brush = rows.flatMap((row, j) => [...row].flatMap((ch, i) => ch === "#" ? [{ x: i + 17, y: j + 11 }] : []));
      const after = [...tiles];
      for (const p of brush) after[at(p)] = "fairway";
      const presented = buildTerrainPresentationMap(after, width, height, "parkland").presentationTiles;
      const { runs } = buildFairwayCurve(buildLandscapeComponents(presented, width, height), after, width, height);
      for (const rotation of ISO_ROTATIONS) {
        const project = (x: number, y: number) => worldToIso(x, y, .1 * x + .4 * Math.sin(y), rotation);
        const ghost = parklandFairwayPreview(tiles, width, height, brush, brush, project);
        expect(ghost.fills).toHaveLength(brush.length);
        expect(ghost.outlines).toHaveLength(1);
        const outline = pairs(ghost.outlines[0]);
        const expected = runs[0].map(p => project(p.x, p.y));
        expect(outline).toHaveLength(expected.length);
        for (const point of outline) {
          expect(expected.some(p => Math.hypot(p.x - point.x, p.y - point.y) < 1e-8)).toBe(true);
        }
      }
    }
  });

  it("joins a long existing cut without a cap, repainting its far end, or crossing a hazard", () => {
    const tiles = turf();
    for (let x = 1; x <= 21; x++) tiles[at({ x, y: 12 })] = "fairway";
    const changes = [{ x: 22, y: 12 }, { x: 23, y: 12 }, { x: 23, y: 13 }];
    tiles[at({ x: 24, y: 12 })] = "sand";
    const { fills, outlines } = parklandFairwayPreview(Object.freeze(tiles), width, height, changes, changes, identity);
    const after = [...tiles];
    for (const p of changes) after[at(p)] = "fairway";
    const { surface } = buildFairwayCurve(buildLandscapeComponents(after, width, height), after, width, height);
    const edge = outlines.flatMap(pairs);
    expect(fills).toHaveLength(3);
    expect(Math.min(...edge.map(p => p.x))).toBeCloseTo(Math.min(surface(21, 12)!.x, surface(21, 13)!.x));
    expect(Math.max(...edge.map(p => p.x))).toBeCloseTo(24);
    expect(edge.some(p => p.x === 22 && p.y === 12.5)).toBe(false);
    for (let i = 0; i < 4; i++) {
      const sample = surface(22 + i / 4, 13)!;
      expect(edge.some(p => Math.hypot(p.x - sample.x, p.y - sample.y) < 1e-8)).toBe(true);
    }
  });

  it("keeps a mixed stroke focused on new work and shows a quiet footprint for unchanged coverage", () => {
    const tiles = turf();
    const existing = Array.from({ length: 7 }, (_, i) => ({ x: 15 + i, y: 12 }));
    for (const p of existing) tiles[at(p)] = "fairway";
    const changes = [{ x: 22, y: 12 }, { x: 23, y: 12 }];
    const mixed = parklandFairwayPreview(tiles, width, height, [...existing, ...changes], changes, identity);
    expect(mixed).toEqual(parklandFairwayPreview(tiles, width, height, changes, changes, identity));
    expect(mixed.fills).toHaveLength(2);
    expect(mixed.outlines.flatMap(pairs).every(p => p.x >= 20.5)).toBe(true);
    const unchanged = parklandFairwayPreview(tiles, width, height, existing, [], identity);
    expect(unchanged.fills).toHaveLength(7);
    expect(unchanged.outlines).toHaveLength(0);
  });

  it("keeps the outer line continuous when widening the same diagonal by one row", () => {
    const tiles = turf();
    const first = ["#######.........", "......###.......", "........########", "...........##..."]
      .flatMap((row, j) => [...row].flatMap((ch, i) => ch === "#" ? [{ x: i + 12, y: j + 11 }] : []));
    for (const p of first) tiles[at(p)] = "fairway";
    const brush = first.map(({ x, y }) => ({ x, y: y + 1 }));
    const changes = brush.filter(p => tiles[at(p)] !== "fairway");
    const ghost = parklandFairwayPreview(tiles, width, height, brush, changes, identity);
    expect(ghost.fills).toHaveLength(16);
    expect(ghost.outlines).toHaveLength(1);
    expect(ghost.outlines[0].slice(0, 2)).toEqual(ghost.outlines[0].slice(-2));
  });

  it("reads only the local crop and skips empty or excluded-only quotes", () => {
    let reads = 0;
    const tiles = new Proxy(turf(), { get(target, key, receiver) {
      reads++;
      return Reflect.get(target, key, receiver);
    } });
    expect(parklandFairwayPreview(tiles, width, height, [], [], identity)).toEqual({ fills: [], outlines: [] });
    expect(reads).toBe(0);
    const points = [{ x: 21, y: 15 }];
    parklandFairwayPreview(tiles, width, height, points, points, identity);
    expect(reads).toBeLessThanOrEqual(15 * 15);
  });
});
