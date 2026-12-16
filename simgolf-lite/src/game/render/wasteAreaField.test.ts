import { describe, expect, it } from "vitest";
import type { Terrain } from "../models/types";
import { landingBehavior } from "./ballFlight";
import { hazardChunkUnderlay } from "./hazardDepth";
import { ISO_ROTATIONS, worldToIso } from "./iso";
import { buildParklandComposableMeshGeometry } from "./parklandComposable";
import { buildWasteAreaField, createWasteAreaFieldCache } from "./wasteAreaField";

type Field = NonNullable<ReturnType<typeof buildWasteAreaField>>;

function pixel(field: Field, cell: number, u: number, v: number) {
  const entry = field.entries.find(sample => sample.cell === cell)!;
  const [tx, ty] = field.uv(entry, entry.x + u, entry.y + v);
  const index = (Math.floor(ty * field.height) * field.width + Math.floor(tx * field.width)) * 4;
  return [...field.pixels.slice(index, index + 4)];
}

describe("dry waste gravel", () => {
  const waste = "waste_area", rough = "rough";
  it("tapers the playable shore patch completely before the sand, grass and wetland boundary", () => {
    // Actual starter shoreline around (114, 35), with the marsh on its east.
    const tiles: Terrain[] = [rough, "sand", "water", rough, waste, "wetland", rough, rough, rough];
    const original = [...tiles];
    expect(hazardChunkUnderlay(waste, true)).toBe(rough);
    expect(hazardChunkUnderlay(waste, false)).toBe(waste);
    expect(landingBehavior(waste).sinks).toBe(false);
    for (const quality of ["low", "medium", "high"] as const) {
      const field = buildWasteAreaField(tiles, 3, quality, 0x9f8153, false)!;
      expect(field.entries.map(entry => entry.cell)).toEqual([4]);
      expect(pixel(field, 4, 0.5, 0.5)[3]).toBe(255);
      expect(pixel(field, 4, 0.1, 0.1)[3]).toBe(0);
      const n = field.width - 1;
      for (let i = 0; i <= n; i++) {
        for (const [u, v] of [[i / n, 0], [i / n, 1], [0, i / n], [1, i / n]]) {
          expect(pixel(field, 4, u, v)).toEqual([0, 0, 0, 0]);
        }
      }
      expect(field.pixels.some((value, i) => i % 4 === 3 && value > 0 && value < 255)).toBe(true);
    }
    expect(tiles).toEqual(original);
  });

  it("joins every edge of a narrow bend, leaves the notch dry and keeps diagonal spots separate", () => {
    const tiles: Terrain[] = [waste, waste, rough, rough, waste, rough, waste, rough, waste];
    const field = buildWasteAreaField(tiles, 3, "high", 0x9f8153, false)!;
    for (let i = 0; i <= 32; i++) {
      expect(pixel(field, 0, 1, i / 32)).toEqual(pixel(field, 1, 0, i / 32));
      expect(pixel(field, 1, i / 32, 1)).toEqual(pixel(field, 4, i / 32, 0));
    }
    expect(pixel(field, 0, 1, 0.5)[3]).toBe(255);
    expect(pixel(field, 1, 0.5, 1)[3]).toBe(255);
    expect(pixel(field, 1, 0, 1)[3]).toBe(0);
    expect(pixel(field, 4, 0, 1)[3]).toBe(0);
    expect(pixel(field, 6, 1, 0)[3]).toBe(0);
    expect(pixel(field, 6, 0, 0.5)[3]).toBe(0);
    expect(buildWasteAreaField([rough, "water"], 2, "high", 0, false)).toBeNull();
  });

  it("reuses exact pixels across unrelated edits and invalidates on every gravel input", () => {
    const read = createWasteAreaFieldCache();
    const cells: Terrain[] = [waste, waste, rough, rough, rough, rough];
    const original = read(cells, 3, "medium", 0x9f8153, false)!;
    const edited = [...cells];
    edited[4] = "sand";
    expect(read(edited, 3, "medium", 0x9f8153, false)).toBe(original);
    edited[1] = rough;
    edited[3] = waste;
    const configurations: readonly [number, "medium" | "high", number, boolean][] = [
      [3, "medium", 0x9f8153, false],
      [2, "medium", 0x9f8153, false],
      [2, "high", 0x9f8153, false],
      [2, "high", 0x9d7153, false],
      [2, "high", 0x9d7153, true],
    ] as const;
    let last = original;
    for (const args of configurations) {
      const field = read(edited, ...args)!;
      expect(field).not.toBe(last);
      expect(field.pixels).toEqual(buildWasteAreaField(edited, ...args)!.pixels);
      expect(read(edited, ...args)).toBe(field);
      last = field;
    }
    expect(read([rough], 1, "high", 0x9d7153, true)).toBeNull();
  });

  it("drapes one world-anchored texture over the sloped floor at all four bearings", () => {
    const tiles: Terrain[] = [rough, waste, waste, waste, waste, waste];
    const field = buildWasteAreaField(tiles, 3, "medium", 0x9f8153, true)!;
    const meshes = ISO_ROTATIONS.map(rotation => buildParklandComposableMeshGeometry(
      field.entries, 3, 2, entry => entry.cell,
      (_, x, y) => worldToIso(x, y, x + y / 2, rotation), "within-cell", field.uv,
    ));
    for (const mesh of meshes.slice(1)) {
      expect(mesh.positions).not.toEqual(meshes[0].positions);
      expect(mesh.uvs).toEqual(meshes[0].uvs);
      expect(mesh.indices).toEqual(meshes[0].indices);
    }
    expect(field.pixels).not.toEqual(buildWasteAreaField(tiles, 3, "medium", 0x9f8153, false)!.pixels);
  });
});
