import { expect, it } from "vitest";
import type { Terrain } from "../models/types";
import { worldToIso, type IsoRotation } from "./iso";
import { sampleVisualHeight, type VisualHeightfield } from "./landscapeGeometry";
import { buildParklandComposableMeshGeometry } from "./parklandComposable";
import { groundProjector } from "./parklandGroundGeometry";

const width = 33, height = 32;
const tiles: Terrain[] = Array(width * height).fill("rough");
const cells = tiles.map((_, i) => i);
const field = { width, height, vertices: Float32Array.from({ length: (width + 1) * (height + 1) }, (_, i) => Math.sin(i)) };
const padded = { ...field, vertices: field.vertices.slice() };
for (const i of [0, 5, 6, 39, 40, padded.vertices.length - 1]) padded.vertices[i] = 2;
const surface = Object.assign((x: number, y: number) => x === 4 && y < 2 ? { x: x + .25, y: y + .125 } : undefined,
  { cells: new Uint8Array(tiles.length).fill(1) });

it("matches a fresh terrain build through placement and removal, including shared and curved edges", () => {
  for (const reuse of [true, false, "within-cell"] as const) for (const rotation of [0, 90, 180, 270] as IsoRotation[]) {
    const layer = {};
    const build = (f: VisualHeightfield) => buildParklandComposableMeshGeometry(
      cells, width, 4, cell => cell, (_, x, y) => worldToIso(x, y, sampleVisualHeight(f, x, y), rotation),
      reuse, undefined, surface,
    );
    const project = (f: VisualHeightfield) => groundProjector(layer, tiles, tiles, f, rotation, 4, surface)!;
    const initial = project(field)("rough", cells, () => build(field));
    const snapshot = initial.positions.slice();
    for (const f of [padded, field]) {
      const updated = project(f)("rough", cells, () => { throw Error("unnecessary rebuild"); });
      const expected = build(f);
      expect(updated.positions.every((value, i) => value === expected.positions[i])).toBe(true);
      expect(updated.uvs).toBe(initial.uvs);
      expect(updated.indices).toBe(initial.indices);
      expect(initial.positions.every((value, i) => value === snapshot[i])).toBe(true);
    }
  }
});

it("rebuilds for different cells, material inputs, camera orientation and broad grading", () => {
  const layer = {};
  let builds = 0;
  function read(order: number[], presentation = tiles, rotation: IsoRotation = 0, f = field) {
    const project = groundProjector(layer, tiles, presentation, f, rotation, 4);
    const build = () => {
      builds++;
      return { positions: new Float32Array(), uvs: new Float32Array(), indices: new Uint32Array() };
    };
    if (project) project("rough", order, build);
    else build();
  }
  read(cells);
  read(cells);
  expect(builds).toBe(1);
  read([...cells].reverse());
  read(cells, [...tiles]);
  read(cells);
  read(cells, tiles, 90);
  read(cells, tiles, 90, { ...field, vertices: new Float32Array(field.vertices.length) });
  expect(builds).toBe(6);
});

it("keeps hazard backing on the original grid beside a displaced fairway", () => {
  const layer = {};
  const build = (f: VisualHeightfield) => buildParklandComposableMeshGeometry(
    cells, width, 4, cell => cell, (_, x, y) => worldToIso(x, y, sampleVisualHeight(f, x, y), 0), false,
  );
  const project = (f: VisualHeightfield) => groundProjector(layer, tiles, tiles, f, 0, 4, surface)!;
  const initial = project(field)("hazard", cells, () => build(field), false);
  for (const f of [padded, field]) {
    const patched = project(f)("hazard", cells, () => { throw Error("unexpected rebuild"); }, false);
    const fresh = build(f);
    expect(patched.indices).toBe(initial.indices);
    expect(patched.positions.every((value, i) => value === fresh.positions[i])).toBe(true);
  }
});
