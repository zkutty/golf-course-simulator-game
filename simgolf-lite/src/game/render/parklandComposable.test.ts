import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import { Container, Mesh, RenderLayer, Texture } from "pixi.js";
import type { Terrain } from "../models/types";
import { buildLandscapeComponents } from "./landscapeGeometry";
import type { IsoRotation } from "./iso";
import { describe, expect, it, vi } from "vitest";
import {
  PARKLAND_COMPOSABLE_LOW_CONTRACT,
  PARKLAND_COMPOSABLE_SEMANTICS,
  PARKLAND_MATERIAL_FIELD_SOURCE_HASHES,
  activeParklandComposableDiagnostics,
  appendParklandComposablePresentation,
  createParklandComposableTrace,
  resolveParklandComposableSources,
  isParklandComposableSemantic,
  parklandComposableUv,
  parklandCueTint,
  parklandSemanticFieldStyle,
  resolveParklandSemanticFieldSources,
  suppressesLegacyComposableTurfContour,
  transformParklandCuePixels,
  usesParklandComposableMaterial,
} from "./parklandComposable";

const TEST_COLORS = {
  fairway: 0x4fa64f,
  rough: 0x4a8547,
  deep_rough: 0x356d37,
  green: 0x63bd5a,
  tee: 0x70b65b,
} as const;

function finalSurfaceMetrics(
  quality: "high" | "medium",
  semantic: typeof PARKLAND_COMPOSABLE_SEMANTICS[number],
  useAuthoritativeField: boolean,
) {
  const field = PNG.sync.read(readFileSync(new URL(
    `../../assets/terrain/fields/parkland/${quality}/${semantic}.png`,
    import.meta.url,
  )));
  const undercoat = PNG.sync.read(readFileSync(new URL(
    `../../assets/terrain/parkland-composable-v1/${quality}/undercoat.png`,
    import.meta.url,
  )));
  const cue = PNG.sync.read(readFileSync(new URL(
    `../../assets/terrain/parkland-composable-v1/${quality}/semantic-${semantic}.png`,
    import.meta.url,
  )));
  const transformed = transformParklandCuePixels(cue.data, cue.width, cue.height, semantic, quality);
  const tint = parklandCueTint(semantic, TEST_COLORS[semantic], true);
  const tintChannels = [(tint >> 16) & 0xff, (tint >> 8) & 0xff, tint & 0xff] as const;
  const pixels = new Uint8ClampedArray(field.width * field.height * 4);
  const source = useAuthoritativeField ? field : undercoat;
  for (let y = 0; y < field.height; y++) for (let x = 0; x < field.width; x++) {
    const offset = (y * field.width + x) * 4;
    const sourceX = Math.floor(x * source.width / field.width) % source.width;
    const sourceY = Math.floor(y * source.height / field.height) % source.height;
    const sourceOffset = (sourceY * source.width + sourceX) * 4;
    const cueX = Math.floor(x * cue.width / field.width) % cue.width;
    const cueY = Math.floor(y * cue.height / field.height) % cue.height;
    const cueOffset = (cueY * cue.width + cueX) * 4;
    const alpha = transformed.pixels[cueOffset + 3] / 255;
    for (let channel = 0; channel < 3; channel++) {
      const ink = transformed.pixels[cueOffset + channel] * tintChannels[channel] / 255;
      pixels[offset + channel] = Math.round(
        ink * alpha + source.data[sourceOffset + channel] * (1 - alpha),
      );
    }
    pixels[offset + 3] = 255;
  }
  const luminance = (x: number, y: number) => {
    const offset = (y * field.width + x) * 4;
    return pixels[offset] * 0.2126 + pixels[offset + 1] * 0.7152 + pixels[offset + 2] * 0.0722;
  };
  let total = 0;
  let squaredTotal = 0;
  let gradientTotal = 0;
  let gradientSamples = 0;
  for (let y = 0; y < field.height; y++) for (let x = 0; x < field.width; x++) {
    const value = luminance(x, y);
    total += value;
    squaredTotal += value ** 2;
    if (x + 1 < field.width) {
      gradientTotal += Math.abs(value - luminance(x + 1, y));
      gradientSamples++;
    }
    if (y + 1 < field.height) {
      gradientTotal += Math.abs(value - luminance(x, y + 1));
      gradientSamples++;
    }
  }
  const count = field.width * field.height;
  const mean = total / count;
  return {
    mean,
    rmsContrast: Math.sqrt(squaredTotal / count - mean ** 2),
    gradientEnergy: gradientTotal / gradientSamples,
  };
}

describe("ZK-461 Parkland common-phase material contract", () => {
  it("activates only for Parkland while covering every approved quality", () => {
    for (const quality of ["high", "medium", "low"] as const) {
      expect(usesParklandComposableMaterial("parkland", quality)).toBe(true);
      expect(usesParklandComposableMaterial("links", quality)).toBe(false);
      expect(usesParklandComposableMaterial("desert", quality)).toBe(false);
    }
  });

  it("keeps source phase in unrotated world coordinates", () => {
    expect(parklandComposableUv(0, 0)).toEqual([0, 0]);
    expect(parklandComposableUv(8, 8)).toEqual([1, 1]);
    expect(parklandComposableUv(2.5, 6)).toEqual([0.3125, 0.75]);
  });

  it("limits compositing to the five approved turf semantics", () => {
    expect(PARKLAND_COMPOSABLE_SEMANTICS).toEqual(["fairway", "rough", "deep_rough", "green", "tee"]);
    expect(isParklandComposableSemantic("deep_rough")).toBe(true);
    expect(isParklandComposableSemantic("sand")).toBe(false);
    expect(isParklandComposableSemantic("path")).toBe(false);
  });

  it("selects complete authoritative fields only for Standard High/Medium", () => {
    const fields = Object.fromEntries(PARKLAND_COMPOSABLE_SEMANTICS.map((semantic) => [
      semantic,
      { semantic, destroyed: false },
    ]));
    const lookup = (semantic: typeof PARKLAND_COMPOSABLE_SEMANTICS[number]) => fields[semantic];
    const selected = resolveParklandSemanticFieldSources("medium", true, false, lookup);
    expect(selected).not.toBeNull();
    for (const semantic of PARKLAND_COMPOSABLE_SEMANTICS) {
      expect(selected?.[semantic]).toBe(fields[semantic]);
    }
    expect(resolveParklandSemanticFieldSources("low", true, false, lookup)).toBeNull();
    expect(resolveParklandSemanticFieldSources("high", false, false, lookup)).toBeNull();
    expect(resolveParklandSemanticFieldSources("high", true, true, lookup)).toBeNull();
    expect(resolveParklandSemanticFieldSources("high", true, false, (semantic) => (
      semantic === "rough" ? { semantic, destroyed: true } : fields[semantic]
    ))).toBeNull();
  });

  it("composites deterministic ZK-1203 material energy and rejects the undercoat negative", () => {
    for (const quality of ["high", "medium"] as const) {
      const final = Object.fromEntries(PARKLAND_COMPOSABLE_SEMANTICS.map((semantic) => [
        semantic,
        finalSurfaceMetrics(quality, semantic, true),
      ]));
      const negative = Object.fromEntries(PARKLAND_COMPOSABLE_SEMANTICS.map((semantic) => [
        semantic,
        finalSurfaceMetrics(quality, semantic, false),
      ]));
      const finalMeans = PARKLAND_COMPOSABLE_SEMANTICS.map((semantic) => final[semantic].mean);
      const negativeMeans = PARKLAND_COMPOSABLE_SEMANTICS.map((semantic) => negative[semantic].mean);
      expect(Math.max(...finalMeans) - Math.min(...finalMeans), `${quality}:field family separation`)
        .toBeGreaterThan(65);
      expect(Math.max(...negativeMeans) - Math.min(...negativeMeans), `${quality}:negative separation`)
        .toBeLessThan(3);
      for (const semantic of PARKLAND_COMPOSABLE_SEMANTICS) {
        expect(final[semantic].rmsContrast, `${quality}:${semantic}:final contrast`).toBeGreaterThan(4);
        expect(final[semantic].gradientEnergy, `${quality}:${semantic}:final detail`).toBeGreaterThan(0.2);
      }
    }
  });

  it("pins the exact authoritative material-field source bytes in diagnostics", () => {
    for (const quality of ["high", "medium"] as const) for (const semantic of PARKLAND_COMPOSABLE_SEMANTICS) {
      const bytes = readFileSync(new URL(
        `../../assets/terrain/fields/parkland/${quality}/${semantic}.png`,
        import.meta.url,
      ));
      expect(createHash("sha256").update(bytes).digest("hex"))
        .toBe(PARKLAND_MATERIAL_FIELD_SOURCE_HASHES[quality][semantic]);
      expect(PNG.sync.read(bytes).data.every((value, index) => index % 4 !== 3 || value === 255)).toBe(true);
    }
    const diagnostics = activeParklandComposableDiagnostics(
      "medium",
      PARKLAND_COMPOSABLE_SEMANTICS,
      1,
      5,
      [],
      undefined,
      null,
      PARKLAND_COMPOSABLE_SEMANTICS,
    );
    expect(diagnostics).toMatchObject({
      semanticFieldDraws: 5,
      semanticComposition: "zk1203-material-fields-with-motif-detail",
      motifOnly: false,
    });
    expect(diagnostics.materialFieldSourceIds).toHaveLength(5);
    expect(diagnostics.materialFieldSourceHashes).toHaveLength(5);
    expect(new Set(diagnostics.materialFieldSourceHashes).size).toBe(5);
  });

  it("reports one undercoat, bounded semantic cues, and an outline-free Low path", () => {
    const diagnostics = activeParklandComposableDiagnostics("low", ["tee", "rough", "fairway", "rough"], 1);
    expect(diagnostics).toMatchObject({
      active: true,
      source: "approved-zk463-assets",
      undercoatDraws: 1,
      semanticFieldDraws: 0,
      semanticCueDraws: 3,
      semantics: ["fairway", "rough", "tee"],
      independentPerCellPhase: false,
      samePresentationEmitters: 0,
      emittedLegacyTurfContourRuns: 0,
      fullCellOutlines: false,
      legacyDiamondTopPlane: false,
      lowContract: PARKLAND_COMPOSABLE_LOW_CONTRACT,
    });
    expect(new Set(diagnostics.sourceIds).size).toBe(diagnostics.sourceIds.length);
    expect(diagnostics.sourceHashes).toHaveLength(diagnostics.sourceIds.length);
    expect(diagnostics.sourceHashes.every((hash) => /^[a-f0-9]{64}$/u.test(hash))).toBe(true);
  });

  it("suppresses only obsolete composable-turf ribbons", () => {
    expect(suppressesLegacyComposableTurfContour("parkland", "medium", "deep_rough", "rough")).toBe(true);
    expect(suppressesLegacyComposableTurfContour("parkland", "low", "green", "fairway")).toBe(true);
    expect(suppressesLegacyComposableTurfContour("parkland", "medium", "water", "rough")).toBe(false);
    expect(suppressesLegacyComposableTurfContour("parkland", "medium", "path", "rough")).toBe(false);
    expect(suppressesLegacyComposableTurfContour("links", "medium", "green", "rough")).toBe(false);
  });

  it("removes every semantic alpha floor while keeping fairway mowing broad and subordinate", () => {
    const signatures = new Set<string>();
    for (const quality of ["high", "medium", "low"] as const) {
      for (const semantic of PARKLAND_COMPOSABLE_SEMANTICS) {
        const source = PNG.sync.read(readFileSync(new URL(
          `../../assets/terrain/parkland-composable-v1/${quality}/semantic-${semantic}.png`,
          import.meta.url,
        )));
        const transformed = transformParklandCuePixels(
          source.data,
          source.width,
          source.height,
          semantic,
          quality,
        );
        expect(transformed.metrics.sourceAlphaFloor).toBeGreaterThan(0);
        expect(transformed.metrics.outputAlphaFloor).toBe(0);
        expect(transformed.metrics.maximumAlpha).toBeLessThanOrEqual(76);
        if (semantic === "fairway") {
          expect(transformed.metrics.nonZeroAlphaFraction).toBeGreaterThan(0.35);
          expect(transformed.metrics.nonZeroAlphaFraction).toBeLessThan(0.45);
          expect(transformed.metrics.maximumAlpha).toBe({ high: 20, medium: 20, low: 16 }[quality]);
          let interiorPixels = 0;
          const alphaAt = (x: number, y: number) => transformed.pixels[(y * source.width + x) * 4 + 3];
          for (let y = 1; y < source.height - 1; y++) for (let x = 1; x < source.width - 1; x++) {
            if (alphaAt(x, y) > 0 && alphaAt(x - 1, y) > 0 && alphaAt(x + 1, y) > 0
              && alphaAt(x, y - 1) > 0 && alphaAt(x, y + 1) > 0) interiorPixels++;
          }
          expect(interiorPixels / (source.width * source.height)).toBeGreaterThan(0.28);
        } else {
          expect(transformed.metrics.nonZeroAlphaFraction).toBeLessThan(0.23);
        }
        expect(
          transformed.metrics.lowFrequencyPlateScore,
          `${quality}:${semantic}`,
        ).toBeLessThan(0.04);
        expect(transformed.metrics.tileBoundaryEdgeEnergy).toBeLessThan(0.025);
        expect(transformed.metrics.motifExpansionPixels).toBe(semantic === "green" ? 1 : 0);
        expect(Math.min(...transformed.pixels.filter((_, offset) => offset % 4 === 3))).toBe(0);
        signatures.add(transformed.metrics.pattern);
      }
    }
    expect(signatures.size).toBe(PARKLAND_COMPOSABLE_SEMANTICS.length);
  });

  it("keeps Low as the same motif language at a reduced alpha budget", () => {
    const source = new Uint8ClampedArray(8 * 8 * 4);
    for (let offset = 0; offset < source.length; offset += 4) {
      source[offset] = 120;
      source[offset + 1] = 150;
      source[offset + 2] = 90;
      source[offset + 3] = offset % 16 === 0 ? 150 : 50;
    }
    const high = transformParklandCuePixels(source, 8, 8, "tee", "high");
    const low = transformParklandCuePixels(source, 8, 8, "tee", "low");
    expect(low.metrics.pattern).toBe(high.metrics.pattern);
    expect(low.metrics.maximumAlpha).toBeLessThan(high.metrics.maximumAlpha);
    expect(low.metrics.lowFrequencyPlateScore).toBeLessThan(high.metrics.lowFrequencyPlateScore);
  });

  it("keeps connected maintained fields legible at Medium without outlining cells", () => {
    const colors = {
      fairway: 0x4fa64f,
      rough: 0x4a8547,
      deep_rough: 0x356d37,
      green: 0x63bd5a,
      tee: 0x70b65b,
    } as const;
    const field = Object.fromEntries(PARKLAND_COMPOSABLE_SEMANTICS.map((semantic) => [
      semantic,
      parklandSemanticFieldStyle("medium", semantic, colors[semantic]),
    ]));
    expect(field.rough.alpha).toBeLessThan(0.02);
    expect(field.fairway.alpha).toBeGreaterThanOrEqual(0.2);
    expect(field.green.alpha).toBeGreaterThan(field.fairway.alpha);
    expect(field.tee.alpha).toBeGreaterThan(field.fairway.alpha);
    expect(field.deep_rough.alpha).toBeGreaterThanOrEqual(0.4);
    expect(field.fairway.blendMode).toBe("screen");
    expect(field.green.blendMode).toBe("screen");
    expect(field.tee.blendMode).toBe("screen");
    expect(field.rough.blendMode).toBe("normal");
    expect(field.deep_rough.blendMode).toBe("normal");
    expect(new Set(Object.values(field).map(({ tint }) => tint)).size).toBe(5);
    expect(PARKLAND_COMPOSABLE_LOW_CONTRACT.fullCellOutlines).toBe(false);
  });
});

const backingLabel = "parkland-common-phase:undercoat";
function presentationMeshes({
  quality = "high", rotation = 0, proof, alpha = 1, tiny = false, standard = true, fieldsAvailable = true,
  assignedRenderLayer = false, failBacking = false,
}: {
  quality?: "high" | "medium" | "low";
  rotation?: IsoRotation;
  proof?: (terrain: typeof PARKLAND_COMPOSABLE_SEMANTICS[number], texture: Texture) => boolean;
  alpha?: number;
  tiny?: boolean;
  standard?: boolean;
  fieldsAvailable?: boolean;
  assignedRenderLayer?: boolean;
  failBacking?: boolean;
} = {}) {
  const stage = new Container();
  const world = stage.addChild(new Container({ alpha }));
  const layer = world.addChild(new Container());
  if (assignedRenderLayer) stage.addChild(new RenderLayer()).attach(layer);
  if (failBacking) {
    const publish = layer.addChild.bind(layer);
    vi.spyOn(layer, "addChild").mockImplementation((...children) => {
      if (children.some((child) => child.label === backingLabel)) throw new Error("cannot publish backing");
      return publish(...children);
    });
  }
  const width = 8;
  const height = 5;
  const tiles: Terrain[] = PARKLAND_COMPOSABLE_SEMANTICS.flatMap((terrain) => (
    Array.from({ length: width }, (_, index) => tiny && terrain === "tee" && index > 0 ? "sand" : terrain)
  ));
  const elevations = tiles.map((_, index) => index % 3);
  const heightfield = { width, height, vertices: Float32Array.from(
    { length: (width + 1) * (height + 1) }, (_, index) => (index % 7) / 4,
  ) };
  const sources = resolveParklandComposableSources("parkland", quality, () => Texture.WHITE)!;
  const fields = resolveParklandSemanticFieldSources(quality, standard, false, () => fieldsAvailable ? Texture.WHITE : null);
  const trace = createParklandComposableTrace("parkland", quality);
  const presentation = appendParklandComposablePresentation(
    layer, sources, fields, buildLandscapeComponents(tiles, width, height),
    { width, height, elevations, buildings: [] }, tiles, tiles, quality === "high" ? 4 : quality === "medium" ? 2 : 1,
    heightfield, rotation, standard, TEST_COLORS, trace, proof,
  );
  return { meshes: presentation.children.filter((child): child is Mesh => child instanceof Mesh), diagnostics: trace.diagnostics(0) };
}

function triangleBytes(meshes: readonly Mesh[]): string[] {
  const triangles: string[] = [];
  for (const mesh of meshes) {
    const { indices, positions, uvs } = mesh.geometry;
    for (let i = 0; i < indices.length; i += 3) {
      const values = new Float32Array(12);
      for (let k = 0; k < 3; k++) {
        const vertex = indices[i + k] * 2;
        values.set([positions[vertex], positions[vertex + 1], uvs[vertex], uvs[vertex + 1]], k * 4);
      }
      triangles.push(Buffer.from(values.buffer).toString("hex"));
    }
  }
  return triangles.sort();
}

describe("certified opaque base fields", () => {
  it("omits the backing, preserves exact projected triangle/winding/UV coverage and keeps remaining meshes ordered", () => {
    for (const quality of ["high", "medium"] as const) for (const rotation of [0, 90, 180, 270] as const) {
      const original = presentationMeshes({ quality, rotation });
      const opaque = presentationMeshes({ quality, rotation, proof: () => true });
      expect(original.meshes[0].label).toBe(backingLabel);
      expect(opaque.meshes.map((mesh) => mesh.label)).toEqual(original.meshes.slice(1).map((mesh) => mesh.label));
      const fieldMeshes = opaque.meshes.filter((mesh) => mesh.label?.startsWith("parkland-authoritative-material-field:"));
      expect(fieldMeshes).toHaveLength(5);
      expect(fieldMeshes.every((mesh) => !mesh.batched && mesh.alpha === 1 && mesh.blendMode === "normal")).toBe(true);
      expect(triangleBytes(fieldMeshes)).toEqual(triangleBytes([original.meshes[0]]));
      expect(opaque.diagnostics.undercoatDraws).toBe(0);
      expect(opaque.diagnostics.sourceIds.some((id) => id.endsWith("/undercoat.png"))).toBe(false);
      expect(opaque.diagnostics.sourceHashes).toHaveLength(opaque.diagnostics.sourceIds.length);
    }
  });

  it("keeps the backing first for incomplete proof, missing fields, batch mixing, parent alpha, Low and accessible modes", () => {
    for (const input of [
      { proof: (terrain: typeof PARKLAND_COMPOSABLE_SEMANTICS[number]) => terrain !== "rough" },
      { proof: () => true, fieldsAvailable: false },
      { proof: () => true, tiny: true },
      { proof: () => true, alpha: 0.5 },
      { proof: () => true, assignedRenderLayer: true },
      { proof: () => true, quality: "low" as const },
      { proof: () => true, standard: false },
    ]) {
      const result = presentationMeshes(input);
      expect(result.meshes[0].label).toBe(backingLabel);
      expect(result.diagnostics.undercoatDraws).toBe(1);
      expect(result.diagnostics.sourceIds.some((id) => id.endsWith("/undercoat.png"))).toBe(true);
    }
  });

  it("releases staged fields but preserves their borrowed texture if the fallback cannot attach", () => {
    const destroy = vi.spyOn(Mesh.prototype, "destroy");
    try {
      expect(() => presentationMeshes({ proof: () => true, tiny: true, failBacking: true }))
        .toThrow("cannot publish backing");
      expect(destroy.mock.instances).toHaveLength(5);
      expect(destroy.mock.instances.every((mesh) => mesh instanceof Mesh && mesh.destroyed)).toBe(true);
      expect(Texture.WHITE.destroyed).toBe(false);
    } finally {
      destroy.mockRestore();
    }
  });
});
