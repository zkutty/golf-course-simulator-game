import { describe, expect, it } from "vitest";
import type { Terrain } from "../models/types";
import { buildLandscapeComponents } from "./landscapeGeometry";
import { parklandGreenCollar, parklandGreenCollarPixel } from "./parklandGreenCollar";

const width = 7, height = 7, cell = 3 * width + 3;
const fixture = () => {
  const tiles = Array<Terrain>(width * height).fill("fairway");
  tiles[cell] = "green";
  return tiles;
};
const meshFor = (tiles: readonly Terrain[]) => parklandGreenCollar(
  buildLandscapeComponents(tiles, width, height), tiles, width, height, point => point,
);

describe("small green collar", () => {
  it("follows the accepted contour with a visible soft apron while keeping the putting center clear", () => {
    const tiles = Object.freeze(fixture());
    const components = buildLandscapeComponents(tiles, width, height);
    const before = JSON.stringify(components);
    const mesh = parklandGreenCollar(components, tiles, width, height, point => point);
    expect(mesh.indices.length).toBeGreaterThan(200);
    expect(mesh.positions.length / 2).toBeLessThan(500);
    expect(mesh.positions.length).toBe(mesh.uvs.length);
    expect(Math.min(...mesh.positions)).toBeLessThan(2.9);
    expect(Math.max(...mesh.positions)).toBeGreaterThan(4.1);
    for (let i = 0; i < mesh.positions.length; i += 2) {
      expect(Math.hypot(mesh.positions[i] - 3.5, mesh.positions[i + 1] - 3.5)).toBeGreaterThan(0.3);
    }
    expect(JSON.stringify(components)).toBe(before);
    expect(meshFor(tiles)).toEqual(mesh);
  });

  it("rounds the inner transition more deeply at corners while retaining narrow straight-side margins", () => {
    const { positions } = meshFor(fixture());
    const cornerRadii: number[] = [], sideRadii: number[] = [];
    for (let i = 0; i < positions.length; i += 4) {
      const x = positions[i + 2] - 3.5, y = positions[i + 3] - 3.5;
      const radius = Math.hypot(x, y);
      if (Math.abs(Math.abs(x) - Math.abs(y)) < 0.015) cornerRadii.push(radius);
      if (Math.min(Math.abs(x), Math.abs(y)) < 0.025) sideRadii.push(radius);
    }
    expect(cornerRadii.length).toBeGreaterThan(0);
    expect(Math.max(...cornerRadii)).toBeLessThan(0.49);
    expect(Math.min(...cornerRadii)).toBeGreaterThan(0.3);
    expect(Math.min(...sideRadii)).toBeGreaterThan(0.4);
  });

  it("keeps whole triangles clear of sand, water, paths and diagonal third-material junctions", () => {
    const tiles = fixture();
    tiles[cell - width] = "sand";
    tiles[cell + 1] = "water";
    tiles[cell + width + 1] = "path";
    const mesh = meshFor(tiles);
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const vertices = [...mesh.indices.subarray(i, i + 3)].map(index => [mesh.positions[index * 2], mesh.positions[index * 2 + 1]]);
      for (let a = 0; a <= 8; a++) for (let b = 0; b <= 8 - a; b++) {
        const c = 8 - a - b;
        const x = (vertices[0][0] * a + vertices[1][0] * b + vertices[2][0] * c) / 8;
        const y = (vertices[0][1] * a + vertices[1][1] * b + vertices[2][1] * c) / 8;
        // Collapsed strip vertices can lie on the exact authoritative seam.
        const area = Math.abs((vertices[1][0] - vertices[0][0]) * (vertices[2][1] - vertices[0][1])
          - (vertices[2][0] - vertices[0][0]) * (vertices[1][1] - vertices[0][1]));
        if (area < 1e-8) continue;
        expect(["fairway", "green"]).toContain(tiles[Math.floor(y - 1e-7) * width + Math.floor(x - 1e-7)]);
      }
    }
  });

  it("consults actual path ownership and leaves diagonal green centers clear", () => {
    const tiles = fixture();
    const components = buildLandscapeComponents(tiles, width, height);
    const authority = tiles.map(terrain => terrain === "fairway" ? "path" : terrain);
    const blocked = parklandGreenCollar(components, authority, width, height, point => point);
    expect(blocked.indices.length).toBe(0);
    tiles[cell + width + 1] = "green";
    const diagonal = meshFor(tiles);
    expect(diagonal.indices.length).toBeGreaterThan(0);
    for (let i = 0; i < diagonal.positions.length; i += 2) {
      const x = diagonal.positions[i], y = diagonal.positions[i + 1];
      expect(x < 4 || y < 4 || x >= 5 || y >= 5 || Math.hypot(x - 4.5, y - 4.5) > 0.3).toBe(true);
    }
    tiles[cell + width + 1] = "fairway";
    tiles[cell + 1] = "green";
    expect(meshFor(tiles).indices.length).toBeGreaterThan(0);
  });

  it("keeps a soft cut visible against either rough cut for single and small joined greens", () => {
    for (const rough of ["rough", "deep_rough"] as const) {
      for (const size of [1, 2, 3]) {
        const tiles = Array<Terrain>(width * height).fill(rough);
        for (let y = 2; y < 2 + size; y++) for (let x = 2; x < 2 + size; x++) tiles[y * width + x] = "green";
        const mesh = meshFor(tiles);
        expect(mesh.indices.length).toBeGreaterThan(200);
        expect(mesh.positions.length / 2).toBeLessThan(1000);
        for (let i = 0; i < mesh.positions.length; i += 4) {
          // Only the connected perimeter gets a finish; internal cell seams
          // stay clear even when the caller uses the Low/fallback path.
          const x = mesh.positions[i + 2], y = mesh.positions[i + 3];
          expect(Math.min(x - 2, y - 2, 2 + size - x, 2 + size - y)).toBeLessThan(0.35);
          expect(mesh.uvs[i + 1]).toBe(mesh.uvs[i + 3]);
        }
      }
    }
    const tiles = Array<Terrain>(width * height).fill("rough");
    for (let y = 1; y < 5; y++) for (let x = 1; x < 5; x++) tiles[y * width + x] = "green";
    expect(meshFor(tiles).indices.length).toBe(0);
    expect(parklandGreenCollar(buildLandscapeComponents(tiles, width, height), tiles, width, height, p => p, true).indices.length).toBeGreaterThan(0);
  });

  it("projects each margin at its own grade and stays on the estate at map corners", () => {
    const tiles = fixture();
    const components = buildLandscapeComponents(tiles, width, height);
    const flat = parklandGreenCollar(components, tiles, width, height, point => point);
    const sloped = parklandGreenCollar(components, tiles, width, height, ({ x, y }) => ({ x, y: y + x * x * 0.2 }));
    expect(sloped.uvs).toEqual(flat.uvs);
    expect(sloped.indices).toEqual(flat.indices);
    for (let i = 0; i < flat.positions.length; i += 2) {
      expect(sloped.positions[i + 1]).toBeCloseTo(flat.positions[i + 1] + flat.positions[i] ** 2 * 0.2, 5);
    }
    tiles[cell] = "fairway";
    tiles[0] = "green";
    const edge = meshFor(tiles);
    expect([...edge.positions].every(value => value >= 0 && value <= width)).toBe(true);
  });

  it("wraps fine cut variation without adding opaque outline pixels or recoloring accessible modes", () => {
    const samples = Array.from({ length: 32 }, (_, i) => parklandGreenCollarPixel(0.5, true, i / 31));
    expect(new Set(samples.map(sample => sample.join(","))).size).toBeGreaterThan(12);
    expect(Math.max(...samples.map(sample => sample[3]))).toBeLessThan(150);
    for (const across of [0, .2, .5, .8, 1]) {
      expect(parklandGreenCollarPixel(across, true, 0)).toEqual(parklandGreenCollarPixel(across, true, 1));
      expect(parklandGreenCollarPixel(across, false, .1)).toEqual(parklandGreenCollarPixel(across, false, .8));
    }
  });

  it("feathers both margins to transparent and retains a restrained accessible cue", () => {
    for (const standard of [true, false]) {
      expect(parklandGreenCollarPixel(0, standard)[3]).toBe(0);
      expect(parklandGreenCollarPixel(1, standard)[3]).toBe(0);
      expect(parklandGreenCollarPixel(0.5, standard)[3]).toBeGreaterThan(60);
    }
    expect(parklandGreenCollarPixel(0.5, false)[3]).toBeLessThan(parklandGreenCollarPixel(0.5, true)[3]);
  });
});
