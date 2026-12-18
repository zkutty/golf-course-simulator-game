import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { Mesh, MeshGeometry, Texture } from "pixi.js";
import type { Point } from "../models/types";
import { createM27ReleaseReferenceCourse, createRenderPerfCourse } from "../testing/referenceCourse";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { ISO_ROTATIONS, worldToIso } from "./iso";
import { buildVisualHeightfield, sampleVisualHeight } from "./landscapeGeometry";
import { buildMacroLandformMeshData, createMacroLandformMeshCache } from "./macroLandformMesh";

// Exact original growable-array algorithm from PixiStage at3e6d805.
function original(width: number, height: number, project: (point: Point) => Point) {
  const macroPositions: number[] = [];
  const macroUvs: number[] = [];
  const macroIndices: number[] = [];
  const macroSubdivisions = 2;
  const macroColumns = width * macroSubdivisions + 1;
  for (let sy = 0; sy <= height * macroSubdivisions; sy++) {
    for (let sx = 0; sx <= width * macroSubdivisions; sx++) {
      const x = sx / macroSubdivisions;
      const y = sy / macroSubdivisions;
      const point = project({ x, y });
      macroPositions.push(point.x, point.y);
      macroUvs.push(x / width, y / height);
    }
  }
  for (let sy = 0; sy < height * macroSubdivisions; sy++) {
    for (let sx = 0; sx < width * macroSubdivisions; sx++) {
      const topLeft = sy * macroColumns + sx;
      const topRight = topLeft + 1;
      const bottomLeft = topLeft + macroColumns;
      const bottomRight = bottomLeft + 1;
      macroIndices.push(topLeft, topRight, bottomRight, topLeft, bottomRight, bottomLeft);
    }
  }
  return { positions: new Float32Array(macroPositions), uvs: new Float32Array(macroUvs), indices: new Uint32Array(macroIndices) };
}
type MeshData = { positions: Float32Array; uvs: Float32Array; indices: Uint32Array };
function exact(actual: MeshData, expected: MeshData) {
  for (const key of ["positions", "uvs", "indices"] as const) {
    const a = actual[key], b = expected[key];
    expect(a.constructor).toBe(b.constructor);
    expect(a.length).toBe(b.length);
    expect(Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength))).toBe(true);
  }
}

it.each([[1, 1], [3, 5], [7, 2], [1.25, 2.75], [0, 2], [-1, 2]])("keeps exact original topology/UV bytes for%s×%s", (width, height) => {
  const calls: Point[] = [], legacyCalls: Point[] = [];
  const project = (p: Point) => worldToIso(p.x, p.y, Math.sin(p.x * .7) + p.y * .25, 90);
  const actual = buildMacroLandformMeshData(width, height, p => { calls.push(p); return project(p); });
  const expected = original(width, height, p => { legacyCalls.push(p); return project(p); });
  exact(actual, expected);
  expect(calls).toEqual(legacyCalls);
});

it("keeps signed zero and Float32 rounding endpoint bytes", () => {
  const project = ({ x, y }: Point) => ({ x: x === 0 ? -0 : 1.0000000596046448, y: y === 0 ? -0 : -1.0000001788139343 });
  exact(buildMacroLandformMeshData(3, 5, project), original(3, 5, project));
});

for (const [name, factory, expectedBytes] of [
  ["110x70 render fixture", createRenderPerfCourse, 1_237_776],
  ["220x140 M27 estate", createM27ReleaseReferenceCourse, 4_939_536],
] as const) {
  describe(name, () => {
    const course = normalizeCourseLayouts(factory());
    // Same exact inputs as visualHeightfieldForRenderer; no simplification.
    const field = buildVisualHeightfield({ ...course });
    it.each(ISO_ROTATIONS)("matches original full geometry byte-for-byte at rotation%s", rotation => {
      const project = (p: Point) => worldToIso(p.x, p.y, sampleVisualHeight(field, p.x, p.y), rotation);
      const actual = buildMacroLandformMeshData(course.width, course.height, project);
      exact(actual, original(course.width, course.height, project));
      expect(actual.positions.byteLength + actual.uvs.byteLength + actual.indices.byteLength).toBe(expectedBytes);
      expect(actual.indices.length).toBe(course.width * course.height * 24);
      let maximum = 0;
      for (const index of actual.indices) maximum = Math.max(maximum, index);
      expect(maximum).toBeLessThan(actual.positions.length / 2);
    });
  });
}

it("shares data through distinct stock Buffer wrappers without mutation/detachment when one geometry is retired", () => {
  const data = buildMacroLandformMeshData(3, 5, p => worldToIso(p.x, p.y, p.x / 3));
  const before = { positions: data.positions.slice(), uvs: data.uvs.slice(), indices: data.indices.slice() };
  const first = new MeshGeometry(data), second = new MeshGeometry(data);
  const legacy = new MeshGeometry(original(3, 5, p => worldToIso(p.x, p.y, p.x / 3)));
  const mesh = new Mesh({ geometry: second, texture: Texture.WHITE });
  try {
    expect(first).not.toBe(second);
    expect(first.getBuffer("aPosition")).not.toBe(second.getBuffer("aPosition"));
    expect(first.getBuffer("aUV")).not.toBe(second.getBuffer("aUV"));
    expect(first.indexBuffer).not.toBe(second.indexBuffer);
    expect(second.positions).toBe(data.positions);
    expect(second.uvs).toBe(data.uvs);
    expect(second.indices).toBe(data.indices);
    expect([second.bounds.minX, second.bounds.minY, second.bounds.maxX, second.bounds.maxY])
      .toEqual([legacy.bounds.minX, legacy.bounds.minY, legacy.bounds.maxX, legacy.bounds.maxY]);
    expect(mesh.batched).toBe(data.positions.length / 2 <= 100);
    first.destroy(true);
    expect(second.getBuffer("aPosition").destroyed).toBe(false);
    expect(second.indexBuffer.destroyed).toBe(false);
    exact(data, before);
    exact({ positions: second.positions, uvs: second.uvs, indices: second.indices }, before);
  } finally {
    mesh.destroy(); second.destroy(true); legacy.destroy(true);
  }
});

it("keeps relief topology and previous projections intact across local pads, removal, rotation and resizing", () => {
  const read = createMacroLandformMeshCache();
  for (const width of [13, 14]) {
    const height = 9;
    const field = { width, height, vertices: Float32Array.from(
      { length: (width + 1) * (height + 1) }, (_, i) => Math.sin(i * .34),
    ) };
    for (const rotation of ISO_ROTATIONS) {
      const fresh = () => buildMacroLandformMeshData(width, height, p =>
        worldToIso(p.x, p.y, sampleVisualHeight(field, p.x, p.y), rotation));
      const base = read(field, rotation);
      const original = fresh();
      exact(base, original);
      expect(read(field, rotation)).toBe(base);
      const saved = field.vertices.slice();
      for (const i of [0, 1, width, width + 2, 53, 54, saved.length - 1]) field.vertices[i] = 1.75;
      const pad = read(field, rotation);
      exact(pad, fresh());
      expect(pad.indices).toBe(base.indices);
      expect(pad.uvs).toBe(base.uvs);
      expect(pad.positions).not.toBe(base.positions);
      exact(base, original);
      field.vertices.set(saved);
      exact(read(field, rotation), original);
      field.vertices.fill(3);
      exact(read(field, rotation), fresh());
      field.vertices.set(saved);
    }
  }
});
