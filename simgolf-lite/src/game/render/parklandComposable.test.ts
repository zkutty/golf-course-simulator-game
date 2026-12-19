import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import { Container, Mesh, MeshGeometry, RenderLayer, Texture } from "pixi.js";
import type { Terrain } from "../models/types";
import { courseWithEffectiveSurfaces } from "../conditions/surfaceCare";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { buildContinuousPathPlan } from "../paths/continuousPathPlan";
import { createM27ReleaseReferenceCourse } from "../testing/referenceCourse";
import { buildPathMaterialScenePlan, pathUnderlayForRenderer } from "../../ui/renderer/scenes/pathMaterialScene";
import { buildLandscapeComponents, buildVisualHeightfield, sampleLandscapeSurfaceHeight } from "./landscapeGeometry";
import { type IsoRotation, worldToIso } from "./iso";
import { buildFairwayCurve } from "./parklandFairwayCurve";
import type { ParklandOrderedMesh } from "./parklandOrderedSelection";
import { describe, expect, it, vi } from "vitest";
import {
  PARKLAND_COMPOSABLE_LOW_CONTRACT,
  PARKLAND_COMPOSABLE_SEMANTICS,
  PARKLAND_MATERIAL_FIELD_SOURCE_HASHES,
  activeParklandComposableDiagnostics,
  appendParklandComposablePresentation,
  appendParklandPairFringes,
  buildParklandComposableMeshGeometry,
  buildTerrainPresentationMap,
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
  assignedRenderLayer = false, failBacking = false, width = 8, teeCells = tiny ? 1 : width, registerOrdered,
  pathOverRough = false, absent = [],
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
  registerOrdered?: (meshes: readonly ParklandOrderedMesh[], subdivisions: number) => void;
  width?: number;
  teeCells?: number;
  pathOverRough?: boolean;
  absent?: readonly Terrain[];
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
  const height = 5;
  const tiles: Terrain[] = PARKLAND_COMPOSABLE_SEMANTICS.flatMap((terrain) => (
    Array.from({ length: width }, (_, index) => absent.includes(terrain) ? "rough"
      : terrain === "tee" && index >= teeCells ? "sand" : terrain)
  ));
  const authority = pathOverRough ? tiles.map(terrain => terrain === "rough" ? "path" : terrain) : tiles;
  const elevations = tiles.map((_, index) => index % 3);
  const heightfield = { width, height, vertices: Float32Array.from(
    { length: (width + 1) * (height + 1) }, (_, index) => (index % 7) / 4,
  ) };
  const sources = resolveParklandComposableSources("parkland", quality, () => Texture.WHITE)!;
  const fields = resolveParklandSemanticFieldSources(quality, standard, false, () => fieldsAvailable ? Texture.WHITE : null);
  const trace = createParklandComposableTrace("parkland", quality);
  const presentation = appendParklandComposablePresentation(
    layer, sources, fields, buildLandscapeComponents(tiles, width, height),
    { width, height, elevations, buildings: [] }, tiles, authority, quality === "high" ? 4 : quality === "medium" ? 2 : 1,
    heightfield, rotation, standard, TEST_COLORS, trace, proof, registerOrdered,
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
  it("keeps textured meadow and maintained contrast when Auto rebuilds at Low without adding ground passes", () => {
    presentationMeshes({ quality: "medium" });
    const low = presentationMeshes({ quality: "low" }).meshes;
    const repeat = presentationMeshes({ quality: "low", rotation: 90 }).meshes;
    const accessible = presentationMeshes({ quality: "low", standard: false }).meshes;
    expect(low).toHaveLength(accessible.length);
    const fields = low.filter(mesh => mesh.label.startsWith("parkland-common-phase:field:"));
    expect(fields).toHaveLength(5);
    const brightness = new Map<string, number>();
    for (const mesh of fields) {
      expect(mesh.alpha).toBe(1);
      expect(mesh.geometry.indices).toHaveLength(8 * 6);
      expect(mesh.texture.source.width).toBe(128);
      expect(mesh.texture.source.style.addressMode).toBe("repeat");
      expect(repeat.find(other => other.label === mesh.label)?.texture).toBe(mesh.texture);
      const pixels = mesh.texture.source.resource as Uint8Array;
      const tones = new Set<number>();
      let sum = 0;
      for (let offset = 0; offset < pixels.length; offset += 4) {
        expect(pixels[offset + 3]).toBe(255);
        tones.add(pixels[offset]);
        sum += pixels[offset] * ((mesh.tint >> 8) & 255) / 255;
      }
      expect(tones.size).toBeGreaterThan(12);
      brightness.set(mesh.label.split(":").at(-1)!, sum / (pixels.length / 4));
    }
    expect(brightness.get("fairway")! - brightness.get("rough")!).toBeGreaterThan(25);
    expect(brightness.get("rough")! - brightness.get("deep_rough")!).toBeGreaterThan(10);
    expect(low.filter(mesh => mesh.label === "parkland-standing-grass")).toHaveLength(0);
    expect(low.filter(mesh => mesh.label.startsWith("parkland-fairway-finish:"))).toHaveLength(2);
    expect(accessible.filter(mesh => mesh.label.startsWith("parkland-common-phase:field:"))
      .every(mesh => mesh.texture === Texture.WHITE && mesh.alpha < 1)).toBe(true);
  });

  it("batches the two rough cuts and skips path backing, Low and alternative palettes", () => {
    const grass = (args: Parameters<typeof presentationMeshes>[0]) =>
      presentationMeshes(args).meshes.filter(mesh => mesh.label === "parkland-standing-grass");
    const high = grass({ width: 4 });
    expect(high).toHaveLength(1);
    expect(high[0].geometry.indices.length).toBe(8 * 6);
    const medium = grass({ quality: "medium", width: 4, pathOverRough: true });
    expect(medium[0].geometry.indices.length).toBe(4 * 6);
    expect(medium[0].texture).toBe(high[0].texture);
    expect(grass({ quality: "low" })).toHaveLength(0);
    expect(grass({ standard: false })).toHaveLength(0);
    expect(grass({ fieldsAvailable: false })).toHaveLength(0);
  });

  it("attaches one shared green collar mesh for small greens at every quality and rotation without changing turf ownership", () => {
    const width = 7, height = 7;
    const tiles: Terrain[] = Array<Terrain>(width * height).fill("fairway");
    tiles[3 * width + 3] = "green";
    tiles[3 * width + 4] = "green";
    const components = buildLandscapeComponents(tiles, width, height);
    const before = JSON.stringify(components);
    const heightfield = { width, height, vertices: Float32Array.from(
      { length: (width + 1) * (height + 1) }, (_, i) => i % (width + 1) * 0.2,
    ) };
    let texture: Texture | undefined;
    let uvs: Float32Array | undefined;
    for (const quality of ["low", "medium", "high"] as const) {
      for (const rotation of [0, 90, 180, 270] as const) {
        const presentation = appendParklandComposablePresentation(new Container(),
          resolveParklandComposableSources("parkland", quality, () => Texture.WHITE)!, null, components,
          { width, height, elevations: tiles.map(() => 0), buildings: [] }, tiles, tiles,
          quality === "high" ? 4 : quality === "medium" ? 2 : 1, heightfield, rotation, true,
          TEST_COLORS, createParklandComposableTrace("parkland", quality));
        const collars = presentation.children.filter(child => child.label === "parkland-green-finish:collar") as Mesh[];
        expect(collars).toHaveLength(1);
        const collar = collars[0];
        expect(collar.eventMode).toBe("none");
        expect(collar.texture.source.style.addressModeU).toBe("clamp-to-edge");
        expect(collar.texture.source.style.addressModeV).toBe("repeat");
        expect(collar.geometry.indices.length).toBeGreaterThan(0);
        if (texture) expect(collar.texture).toBe(texture);
        if (uvs) expect(collar.geometry.uvs).toEqual(uvs);
        texture = collar.texture;
        uvs = collar.geometry.uvs;
      }
    }
    expect(JSON.stringify(components)).toBe(before);
  });

  it("attaches the mowing bands and one collar alongside the certified connected surface", () => {
    for (const quality of ["low", "medium", "high"] as const) {
      const active = presentationMeshes({ quality, proof: () => true });
      const finish = active.meshes.filter((mesh) => mesh.label?.startsWith("parkland-fairway-finish:"));
      expect(finish.map((mesh) => mesh.label)).toEqual(["parkland-fairway-finish:mowing", "parkland-fairway-finish:collar"]);
      expect(finish.every((mesh) => mesh.geometry.indices.length > 0 && mesh.eventMode === "none")).toBe(true);
      const mowing = finish[0];
      expect(mowing.texture.source.height).toBe(32);
      expect(mowing.texture.source.style.addressModeU).toBe("repeat");
      expect(mowing.texture.source.style.addressModeV).toBe("clamp-to-edge");
      for (const rotation of [90, 180, 270] as const) {
        const rotated = presentationMeshes({ quality, rotation, proof: () => true });
        for (const mesh of finish) {
          const peer = rotated.meshes.find(candidate => candidate.label === mesh.label)!;
          expect(peer.geometry.uvs).toEqual(mesh.geometry.uvs);
          expect(peer.geometry.indices).toEqual(mesh.geometry.indices);
          expect(peer.geometry.positions).not.toEqual(mesh.geometry.positions);
        }
      }
    }
  });

  it("projects the curved cut and both adjacent fields at the same world elevation in every rotation", () => {
    const width = 6, height = 4;
    const tiles: Terrain[] = [..."......###...######......"].map(c => c === "#" ? "fairway" : "rough");
    const components = buildLandscapeComponents(tiles, width, height);
    const heightfield = { width, height, vertices: Float32Array.from(
      { length: (width + 1) * (height + 1) }, (_, i) => (i % (width + 1)) * 0.4 + Math.floor(i / (width + 1)) * 0.6,
    ) };
    const { x, y } = buildFairwayCurve(components, tiles, width, height).surface(3, 1)!;
    expect(x).toBeLessThan(3);
    expect(y).toBeGreaterThan(1);
    const z = sampleLandscapeSurfaceHeight(heightfield, null, x, y);
    expect(z).not.toBeCloseTo(sampleLandscapeSurfaceHeight(heightfield, null, 3, 1));
    for (const rotation of [0, 90, 180, 270] as const) {
      const source = resolveParklandComposableSources("parkland", "high", () => Texture.WHITE)!;
      const layer = appendParklandComposablePresentation(new Container(), source,
        resolveParklandSemanticFieldSources("high", true, false, () => Texture.WHITE), components,
        { width, height, elevations: tiles.map(() => 0), buildings: [] }, tiles, tiles, 4,
        heightfield, rotation, true, TEST_COLORS, createParklandComposableTrace("parkland", "high"));
      const expected = worldToIso(x, y, z, rotation);
      for (const label of ["parkland-authoritative-material-field:fairway", "parkland-authoritative-material-field:rough",
        "parkland-common-phase:semantic:fairway", "parkland-fairway-finish:mowing"]) {
        const mesh = layer.children.find(child => child.label === label) as Mesh;
        const { positions, uvs } = mesh.geometry;
        const i = positions.findIndex((u, j) =>
          j % 2 === 0 && u === Math.fround(expected.x) && positions[j + 1] === Math.fround(expected.y));
        expect(i).toBeGreaterThanOrEqual(0);
        if (!label.endsWith("mowing")) {
          expect(uvs[i]).toBeCloseTo(x / 8);
          expect(uvs[i + 1]).toBeCloseTo(y / 8);
        }
      }
    }
  });

  it("omits the shoulder where the only rough neighbor is a continuous path underlay", () => {
    const { meshes } = presentationMeshes({ pathOverRough: true, proof: () => true });
    expect(meshes.some(mesh => mesh.label === "parkland-fairway-finish:mowing")).toBe(true);
    expect(meshes.some(mesh => mesh.label === "parkland-fairway-finish:collar")).toBe(false);
  });

  it("registers the actual attached compact field/cue peers and leaves fallback unregistered", () => {
    const registerOrdered = vi.fn<(meshes: readonly ParklandOrderedMesh[], subdivisions: number) => void>();
    const active = presentationMeshes({ width: 13, teeCells: 9, proof: () => true, registerOrdered });
    expect(registerOrdered).toHaveBeenCalledTimes(1);
    const [family, subdivisions] = registerOrdered.mock.calls[0];
    expect(subdivisions).toBe(4);
    expect(family).toHaveLength(10);
    for (let role = 0; role < 5; role++) {
      const field = family[2 * role], cue = family[2 * role + 1];
      expect(field.mesh).toBe(active.meshes[role]);
      expect(cue.mesh).toBe(active.meshes[role + 5]);
      expect(field.componentCells).toEqual([role === 4 ? 9 : 13]);
      expect(cue.componentCells).toEqual(field.componentCells);
      expect(cue.mesh.geometry.indices.length).toBe(field.componentCells[0] * 96);
      const fieldGeometry = field.mesh.geometry;
      const cueGeometry = cue.mesh.geometry;
      expect(cueGeometry.positions).toBe(fieldGeometry.positions);
      expect(cueGeometry.uvs).toBe(fieldGeometry.uvs);
      const fullIndices = fieldGeometry.indices;
      expect(cueGeometry.indices).toBe(fullIndices);
      expect(cueGeometry.indexBuffer).not.toBe(fieldGeometry.indexBuffer);
      expect(cueGeometry.getBuffer("aPosition")).not.toBe(fieldGeometry.getBuffer("aPosition"));
      expect(cueGeometry.getBuffer("aUV")).not.toBe(fieldGeometry.getBuffer("aUV"));
      fieldGeometry.indices = fullIndices.slice(0, 6);
      expect(cueGeometry.indices).toBe(fullIndices);
      cueGeometry.destroy(true);
      expect(fieldGeometry.indexBuffer.destroyed).toBe(false);
      expect(fieldGeometry.getBuffer("aPosition").destroyed).toBe(false);
    }
    const fallback = presentationMeshes({ proof: (role) => role !== "rough", registerOrdered });
    expect(fallback.meshes[0].label).toBe(backingLabel);
    expect(registerOrdered).toHaveBeenCalledTimes(1);
  });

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

type IndexedAttributes = Pick<ReturnType<typeof buildParklandComposableMeshGeometry>, "positions" | "uvs"> & {
  indices: Uint16Array | Uint32Array;
};

function expectOrderedGeometry(old: IndexedAttributes, local: IndexedAttributes) {
  expect(old.indices).toBeInstanceOf(Uint32Array);
  expect(local.indices).toBeInstanceOf(Uint32Array);
  expect(local.indices.length).toBe(old.indices.length);
  expect(local.indices.length % 3).toBe(0);
  const words = (f: Float32Array) => new Uint32Array(f.buffer, f.byteOffset, f.length);
  const oldPositions = words(old.positions);
  const newPositions = words(local.positions);
  const oldUvs = words(old.uvs);
  const newUvs = words(local.uvs);
  for (let i = 0; i < old.indices.length; i++) {
    const a = old.indices[i] * 2;
    const b = local.indices[i] * 2;
    if (a + 1 >= oldPositions.length || b + 1 >= newPositions.length
      || a + 1 >= oldUvs.length || b + 1 >= newUvs.length) {
      throw new Error("Invalid index at ordered element " + i);
    }
    if (oldPositions[a] !== newPositions[b] || oldPositions[a + 1] !== newPositions[b + 1]
      || oldUvs[a] !== newUvs[b] || oldUvs[a + 1] !== newUvs[b + 1]) {
      throw new Error("Float32 stream changed at ordered element " + i);
    }
  }
}

function materialPeers(meshes: readonly Mesh[]) {
  return meshes.filter((mesh) => mesh.label?.startsWith("parkland-authoritative-material-field:")
    || mesh.label?.startsWith("parkland-common-phase:semantic:"));
}

describe("cell-local Parkland mesh vertices", () => {
  it("preserves ordered position and UV bytes across entry heights and signed zero", () => {
    const cells = [{ cell: 0, height: 0 }, { cell: 1, height: 2.75 }];
    const project = (entry: typeof cells[number], x: number, y: number) => ({
      x: x === 0 ? -0 : x + entry.height,
      y: x * y + entry.height,
    });
    const old = buildParklandComposableMeshGeometry(cells, 2, 4, (entry) => entry.cell, project, false);
    const local = buildParklandComposableMeshGeometry(cells, 2, 4, (entry) => entry.cell, project, "within-cell");
    expect(Object.is(old.positions[0], -0)).toBe(true);
    expect(Object.is(local.positions[0], -0)).toBe(true);
    expect(local.positions.length / 2).toBe(2 * 25);
    expectOrderedGeometry(old, local);
    const global = buildParklandComposableMeshGeometry(cells, 2, 4, (entry) => entry.cell, project, true);
    expect(() => expectOrderedGeometry(old, global)).toThrow(/Float32 stream changed/);
  });

  it("compacts the complete field/cue family in both tiers and all rotations without changing peer order or triangles", () => {
    for (const quality of ["high", "medium"] as const) for (const rotation of [0, 90, 180, 270] as const) {
      const old = materialPeers(presentationMeshes({ quality, rotation, width: 12 }).meshes);
      const result = presentationMeshes({ quality, rotation, width: 12, proof: () => true });
      const local = materialPeers(result.meshes);
      expect(result.diagnostics.undercoatDraws).toBe(0);
      expect(local.map((mesh) => mesh.label)).toEqual(old.map((mesh) => mesh.label));
      expect(local).toHaveLength(10);
      for (const [i, mesh] of local.entries()) {
        expect(old[i].batched).toBe(false);
        expect(mesh.batched).toBe(false);
        expect(mesh.texture).toBe(old[i].texture);
        expect(mesh.tint).toBe(old[i].tint);
        expect(mesh.alpha).toBe(old[i].alpha);
        expect(mesh.blendMode).toBe(old[i].blendMode);
        expect(mesh.geometry.positions.length / 2).toBe(12 * (quality === "high" ? 25 : 9));
        expectOrderedGeometry(old[i].geometry, mesh.geometry);
      }
    }
  });

  it("compacts only occupied roles on an unfinished course without shifting later cue geometry", () => {
    for (const quality of ["high", "medium"] as const) {
      for (const absent of [["green", "tee"], ["fairway", "deep_rough"], ["fairway", "green", "tee"]] as const) {
        const options = { quality, width: 12, absent };
        const fallback = presentationMeshes(options);
        const registerOrdered = vi.fn();
        const active = presentationMeshes({ ...options, proof: () => true, registerOrdered });
        const roles = PARKLAND_COMPOSABLE_SEMANTICS.filter(role => !(absent as readonly Terrain[]).includes(role));
        expect(active.diagnostics.undercoatDraws).toBe(0);
        expect(active.diagnostics.semantics).toEqual(roles);
        // The separate ordered selection contract still requires all ten meshes.
        expect(registerOrdered).not.toHaveBeenCalled();
        const peers = materialPeers(active.meshes);
        const originals = materialPeers(fallback.meshes);
        expect(peers.map(mesh => mesh.label)).toEqual(originals.map(mesh => mesh.label));
        expect(triangleBytes(peers.slice(0, roles.length))).toEqual(triangleBytes([fallback.meshes[0]]));
        for (const [i, role] of roles.entries()) {
          const field = peers[i].geometry, cue = peers[i + roles.length].geometry;
          const cells = options.width * (role === "rough" ? absent.length + 1 : 1);
          expect(field.positions.length).toBe(2 * cells * (quality === "high" ? 25 : 9));
          expectOrderedGeometry(originals[i].geometry, field);
          expectOrderedGeometry(originals[i + roles.length].geometry, cue);
          expect(cue.positions).toBe(field.positions);
          expect(cue.uvs).toBe(field.uvs);
          expect(cue.indices).toBe(field.indices);
          expect(cue.indexBuffer).not.toBe(field.indexBuffer);
        }
      }
    }
  });

  it("keeps the backing for missing atlas proof or a batched role even on a partial course", () => {
    for (const options of [
      { proof: (role: Terrain) => role !== "green", absent: ["green"] as const },
      { proof: () => true, absent: ["green"] as const, teeCells: 1 },
    ]) {
      const result = presentationMeshes({ ...options, width: 12 });
      expect(result.diagnostics.undercoatDraws).toBe(1);
      const peers = materialPeers(result.meshes);
      expect(peers).toHaveLength(8);
      expect(peers[0].geometry.positions.length).toBe(12 * 64 * 2);
      for (let i = 0; i < 4; i++) {
        expect(peers[i + 4].geometry.positions).toBe(peers[i].geometry.positions);
        expect(peers[i + 4].geometry.indexBuffer).not.toBe(peers[i].geometry.indexBuffer);
      }
    }
  });

  it("retains every original peer at the SDK cutoff and across an unqualified presentation", () => {
    for (const [quality, limit, oldVertices, compactVertices] of [
      ["high", 4, 64, 25], ["medium", 11, 16, 9],
    ] as const) {
      for (const teeCells of [limit, limit + 1]) {
        const subdivisions = quality === "high" ? 4 : 2;
        const prospective = buildParklandComposableMeshGeometry(
          Array.from({ length: teeCells }, (_, cell) => cell), 12, subdivisions,
          (cell) => cell, (_cell, x, y) => ({ x, y }), "within-cell",
        );
        const meshAtCutoff = new Mesh({ geometry: new MeshGeometry(prospective), texture: Texture.WHITE });
        expect(meshAtCutoff.batched).toBe(teeCells === limit);
        const options = { quality, width: 12, teeCells };
        const old = materialPeers(presentationMeshes(options).meshes);
        const result = presentationMeshes({ ...options, proof: () => true });
        const peers = materialPeers(result.meshes);
        expect(result.diagnostics.undercoatDraws).toBe(0);
        expect(peers).toHaveLength(10);
        for (const [index, mesh] of peers.entries()) {
          const cells = mesh.label?.endsWith(":tee") ? teeCells : 12;
          expect(mesh.batched).toBe(false);
          expect(mesh.geometry.positions.length / 2).toBe(cells * (teeCells === limit ? oldVertices : compactVertices));
          expectOrderedGeometry(old[index].geometry, mesh.geometry);
        }
      }
    }
    for (const options of [
      { quality: "low" as const }, { alpha: 0.75 }, { assignedRenderLayer: true }, { fieldsAvailable: false },
      { standard: false }, { tiny: true },
    ]) {
      const normal = presentationMeshes({ width: 12, ...options });
      const rejected = presentationMeshes({ width: 12, ...options, proof: () => true });
      expect(rejected.diagnostics.undercoatDraws).toBe(1);
      expect(rejected.meshes.map((mesh) => mesh.label)).toEqual(normal.meshes.map((mesh) => mesh.label));
      for (const [i, mesh] of rejected.meshes.entries()) {
        expect(mesh.geometry.positions.length).toBe(normal.meshes[i].geometry.positions.length);
        expectOrderedGeometry(normal.meshes[i].geometry, mesh.geometry);
      }
    }
  });

  it("discards a compact family when actual mesh eligibility disagrees and reinstates the original streams", () => {
    const expected = materialPeers(presentationMeshes({ width: 12 }).meshes);
    const getBatched = Object.getOwnPropertyDescriptor(Mesh.prototype, "batched")!.get!;
    const check = vi.spyOn(Mesh.prototype, "batched", "get").mockImplementation(function (this: Mesh) {
      return this.geometry.positions.length / 2 === 12 * 25 || getBatched.call(this);
    });
    try {
      const result = presentationMeshes({ width: 12, proof: () => true });
      expect(result.diagnostics.undercoatDraws).toBe(0);
      const peers = materialPeers(result.meshes);
      expect(peers.map((mesh) => mesh.label)).toEqual(expected.map((mesh) => mesh.label));
      for (const [i, mesh] of peers.entries()) {
        expect(mesh.geometry.positions.length).toBe(expected[i].geometry.positions.length);
        expectOrderedGeometry(expected[i].geometry, mesh.geometry);
      }
      expect(Texture.WHITE.destroyed).toBe(false);
    } finally {
      check.mockRestore();
    }
  });

  it("uses the real normalized M27 cells for ordered parity and exact High/Medium lattice sizes", () => {
    const course = normalizeCourseLayouts(createM27ReleaseReferenceCourse("parkland"));
    const { tiles, width, height, surfaceCare, surfaceIntent, estate } = course;
    const effective = courseWithEffectiveSurfaces({ tiles, width, height, surfaceCare, surfaceIntent, estate } as typeof course).tiles;
    const continuous = buildContinuousPathPlan({ tiles, width, height, surfaceIntent });
    const heightfield = buildVisualHeightfield(course);
    for (const quality of ["high", "medium"] as const) {
      const high = quality === "high";
      const subdivisions = high ? 4 : 2;
      const path = buildPathMaterialScenePlan(continuous, quality);
      const presentation = buildTerrainPresentationMap(pathUnderlayForRenderer(effective, path), width, height, course.theme);
      const components = buildLandscapeComponents(presentation.presentationTiles, width, height, {
        cornerRadius: high ? 0.4 : 0.32, cornerSegments: high ? 4 : 2,
      });
      let total = 0;
      for (const role of PARKLAND_COMPOSABLE_SEMANTICS) {
        const entries = components.filter((component) => component.terrain === role).flatMap(
          (component) => component.cells.map((cell) => ({ cell, component })),
        );
        const build = (reuse: false | "within-cell") => buildParklandComposableMeshGeometry(
          entries, width, subdivisions, (entry) => entry.cell, (entry, x, y) => worldToIso(
            x, y, sampleLandscapeSurfaceHeight(heightfield, entry.component, x, y), 270,
          ), reuse,
        );
        const original = build(false);
        const local = build("within-cell");
        expect(local.indices.length).toBe(entries.length * subdivisions ** 2 * 6);
        expect(local.positions.length / 2).toBe(entries.length * (subdivisions + 1) ** 2);
        expect(local.positions.length / 2).toBeGreaterThan(100);
        expectOrderedGeometry(original, local);
        total += local.positions.length / 2;
      }
      expect(total).toBe(high ? 740_525 : 266_589);
    }
  }, 15_000);
});

describe("direct terrain buffers", () => {
  it.each([1, 2, 4])("preserves ordered triangles and custom UVs on dense and distant cells at %sx", subdivisions => {
    const entries = [...Array.from({ length: 1100 }, (_, i) => i), 30000, 30001, 30000, 0];
    const build = (reuse: boolean | "within-cell") => buildParklandComposableMeshGeometry(
      entries, 220, subdivisions, cell => cell,
      (_, x, y) => ({ x: x === 0 ? -0 : x - y, y: y + x * .375 }),
      reuse, (_, x, y) => [y / 64, x / 64],
    );
    const old = build(false);
    const shared = build(true);
    expectOrderedGeometry(old, shared);
    expectOrderedGeometry(old, build("within-cell"));
    expect(shared.positions.length).toBeLessThan(old.positions.length);
    expect(shared.indices[0]).toBe(0);
    expect(shared.indices[shared.indices.length - subdivisions ** 2 * 6]).toBe(0);
  });
});

it("reuses retired ground buffers through grading and removal without mutating selected views", () => {
  const width = 33, height = 32;
  const tiles: Terrain[] = Array(width * height).fill("rough");
  const components = buildLandscapeComponents(tiles, width, height);
  const layer = new Container();
  const vertices = new Float32Array((width + 1) * (height + 1));
  const pad = vertices.slice();
  pad[50] = 2;
  function render(values: Float32Array) {
    appendParklandComposablePresentation(
      layer, resolveParklandComposableSources("parkland", "high", () => Texture.WHITE)!,
      resolveParklandSemanticFieldSources("high", true, false, () => Texture.WHITE), components,
      { width, height, elevations: tiles.map(() => 0), buildings: [] }, tiles, tiles, 4,
      { width, height, vertices: values }, 0, true, TEST_COLORS, createParklandComposableTrace("parkland", "high"), () => true,
    );
    const geometry = (label: string) => (layer.children.find(child => child.label === label) as Mesh).geometry;
    return {
      field: geometry("parkland-authoritative-material-field:rough"),
      cue: geometry("parkland-common-phase:semantic:rough"),
      meadow: geometry("parkland-meadow-finish:patches-and-blades"),
    };
  }
  const clear = () => layer.removeChildren().forEach(child => child.destroy());
  const first = render(vertices);
  const original = first.field.positions.slice();
  expect(first.field.indexBuffer).not.toBe(first.cue.indexBuffer);
  clear();
  const placed = render(pad);
  expect(placed.field).toBe(first.field);
  expect(placed.cue).toBe(first.cue);
  expect(placed.meadow).toBe(first.meadow);
  expect(placed.field.positions.some((v, i) => v !== original[i])).toBe(true);
  const selection = placed.cue.indices.slice(0, 6);
  placed.cue.indices = selection;
  clear();
  const restored = render(vertices);
  expect(restored.field).toBe(first.field);
  expect(restored.field.positions.every((v, i) => v === original[i])).toBe(true);
  expect(restored.cue).not.toBe(first.cue);
  expect(first.cue.indices).toBe(selection);
  expect(restored.cue.indices.length).toBe(restored.field.indices.length);
  clear();
});

it("tracks fringe authority mutations before and during draw without trusting array identity", () => {
  const layer = new Container();
  const tiles: Terrain[] = ["rough", "fairway", "rough", "fairway"];
  const authoritativeTiles = tiles.slice();
  const elevations = [0, 0, 0, 0];
  const course = { width: 2, height: 2, tiles, authoritativeTiles, elevations, buildings: [] };
  const field = { width: 2, height: 2, vertices: new Float32Array(9) };
  function read(change?: () => void) {
    const result = appendParklandPairFringes(layer, "high", () => {
      change?.();
      return Texture.WHITE;
    }, course, field, 0);
    layer.removeChildren().forEach(node => node.destroy());
    return result.authorityHashes;
  }
  const original = read();
  expect(read()).toEqual(original);
  authoritativeTiles[0] = "deep_rough";
  const changed = read(() => { tiles[3] = "tee"; elevations[3] = 2; });
  expect(changed.tilesBefore).not.toBe(original.tilesAfter);
  expect(changed.tilesBefore).toBe(changed.tilesAfter);
  expect(changed.presentationTilesBefore).toBe(original.presentationTilesAfter);
  expect(changed.presentationTilesAfter).not.toBe(changed.presentationTilesBefore);
  expect(changed.elevationsAfter).not.toBe(changed.elevationsBefore);
  const next = read();
  expect(next.presentationTilesBefore).toBe(changed.presentationTilesAfter);
  expect(next.elevationsBefore).toBe(changed.elevationsAfter);
  course.authoritativeTiles = tiles;
  const shared = read(() => { tiles[0] = "green"; });
  expect(shared.tilesBefore).toBe(shared.presentationTilesBefore);
  expect(shared.tilesAfter).toBe(shared.presentationTilesAfter);
  expect(shared.tilesBefore).not.toBe(shared.tilesAfter);
});
