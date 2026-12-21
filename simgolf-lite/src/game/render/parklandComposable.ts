import { bladeGeometry, buildBladeAtlas, BLADE_WIDTH, BLADE_HEIGHT } from "./parklandBlades";
import { buildGrassInks, GRASS_CUTS, GRASS_SIZE } from "./parklandGrass";
import { groundProjector, MIN_GROUND_INDICES } from "./parklandGroundGeometry";
import { buildLowTurfPixels, LOW_TURF_SIZE } from "./parklandLowTurf";
import { compactPuttingPlot, puttingPlot } from "./puttingCut";
import { fairwayUnderBank, greenApron, surroundingFairway } from "./parklandBankFinish";
import { destroySceneSubtree } from "./destroySceneSubtree";
import * as PIXI from "pixi.js";
import type { ParklandOrderedMesh } from "./parklandOrderedSelection";
import type { Building, Hole, LandTheme, Point, Terrain } from "../models/types";
export {
  buildTerrainPresentationDiagnostics,
  buildTerrainPresentationMap,
} from "./terrainPresentationPolicy";
import type { AtlasQuality } from "../../render/atlasManifest";
import { isoDepth, worldToIso, type IsoRotation } from "./iso";
import { buildingTiles } from "../models/buildings";
import {
  buildParklandPairFringePlan,
  scanParklandTurfAdjacencies,
  parklandPairFringeAssetRole,
  parklandPairFringeRotationMapping,
  type ParklandPairFringeAssetRole,
  type ParklandPairFringeCornerPatch,
  type ParklandPairFringeEdge,
} from "./parklandPairFringes";
import { PARKLAND_PAIR_FRINGE_SOURCE_HASHES } from "./parklandPairFringeHashes";
import { buildDeepWeave, DEEP_WEAVE_SIZE, DEEP_WEAVE_TILES, meadowEdgePixel, meadowEdgeWeight, buildParklandMeadowPixels, PARKLAND_MEADOW_TEXTURE_SIZE, parklandMeadowUv } from "./parklandMeadowTurf";
import { buildFairwayCurve, type FairwaySurface } from "./parklandFairwayCurve";
import { parklandGreenCollar, parklandGreenCollarPixel } from "./parklandGreenCollar";
import { parklandCollarPixel, parklandFairwayCollar, parklandMowingBandsPixel, parklandMowingFrame, parklandMowingUv } from "./parklandFairwayTurf";
import {
  pointInLandscapeRing,
  ringSignedArea,
  sampleLandscapeSurfaceHeight,
  type LandscapeComponent,
  type VisualHeightfield,
} from "./landscapeGeometry";

export const PARKLAND_COMPOSABLE_ID = "parkland-composable-material-v1";
export const PARKLAND_COMPOSABLE_PHASE = "parkland-common-phase-v1";
export const PARKLAND_COMPOSABLE_WORLD_PERIOD_TILES = 8;

export const PARKLAND_COMPOSABLE_SEMANTICS = [
  "fairway",
  "rough",
  "deep_rough",
  "green",
  "tee",
] as const satisfies readonly Terrain[];

export type ParklandComposableSemantic = typeof PARKLAND_COMPOSABLE_SEMANTICS[number];
export type ParklandComposableRole = "undercoat" | ParklandComposableSemantic | ParklandPairFringeAssetRole;

export const PARKLAND_COMPOSABLE_PATTERNS: Readonly<Record<ParklandComposableSemantic, string>> = {
  fairway: "tiered-broken-mowing-swaths",
  rough: "toroidal-irregular-blade-tufts",
  deep_rough: "toroidal-clustered-long-tufts",
  green: "toroidal-fine-care-specks",
  tee: "toroidal-short-care-stamps",
};

const MOTIF_ALPHA_CAPS: Readonly<Record<AtlasQuality, Readonly<Record<ParklandComposableSemantic, number>>>> = {
  high: { fairway: 20, rough: 64, deep_rough: 74, green: 74, tee: 76 },
  medium: { fairway: 20, rough: 58, deep_rough: 68, green: 68, tee: 72 },
  low: { fairway: 16, rough: 44, deep_rough: 56, green: 56, tee: 60 },
};

const MOTIF_SIGNAL_GAINS: Readonly<Record<ParklandComposableSemantic, number>> = {
  fairway: 1,
  rough: 1,
  deep_rough: 1,
  green: 1,
  tee: 1,
};

const SEMANTIC_FIELD_ALPHA: Readonly<Record<AtlasQuality, Readonly<Record<ParklandComposableSemantic, number>>>> = {
  high: { fairway: 0.2, rough: 0.01, deep_rough: 0.4, green: 0.38, tee: 0.34 },
  medium: { fairway: 0.23, rough: 0.012, deep_rough: 0.44, green: 0.42, tee: 0.38 },
  low: { fairway: 0.16, rough: 0.008, deep_rough: 0.31, green: 0.29, tee: 0.26 },
};

const SEMANTIC_FIELD_TINT_MIX: Readonly<Record<ParklandComposableSemantic, number>> = {
  fairway: 0.66,
  rough: 0.12,
  deep_rough: 0.84,
  green: 0.7,
  tee: 0.62,
};

export type ParklandSemanticFieldSources<T> = Readonly<Record<ParklandComposableSemantic, T>>;

export const PARKLAND_MATERIAL_FIELD_SOURCE_HASHES: Readonly<
  Record<Exclude<AtlasQuality, "low">, Readonly<Record<ParklandComposableSemantic, string>>>
> = {
  high: {
    fairway: "bb07a2ce6a5693eeb6a90792f4d2a633d0b6da5e6f8825f5610977b1a2ed0134",
    rough: "86728926b40efb2e2407227c9bd9ae877bf3b6840d23b5f0e802fcfb38c075f7",
    deep_rough: "258643c67ef7d809804677523bc1c53d8c0f61947b21d483d7ede042bf2cdc23",
    green: "0e28f0bfc4bc74618cda1cf20bbf9903105b8bff44fb62633aa5e091e708d14b",
    tee: "d9845326ced788fea37d1cdf2358d59f5794be71f0f1aa4bdd431c892ee553ea",
  },
  medium: {
    fairway: "6c1057c1ea49b3feb832852f5fa7388b02b677d70827ce4faf24703e9a8c85ab",
    rough: "b89c06a1c402ee1eea20a9ac136a386a9e0d5407efbae58c9bbcd720583baa11",
    deep_rough: "4406d7295d5645fdfdddb651822f2793a5fc0414152902a8c3b620701c746e38",
    green: "427446443998772b5f1fcfe86ff3f722ad16d6813db60c6ed4c8309f69cdf360",
    tee: "1d87e0792ecee23aec6d4f1139925ddd4592e4782463a00c0c5e21a2a1e3e382",
  },
};

/**
 * Selects the authored continuous material fields only for the presentation
 * modes whose source colors are authoritative. Accessible palettes and
 * terrain-pattern modes retain their existing deterministic recolored path.
 */
export function resolveParklandSemanticFieldSources<T extends { readonly destroyed?: boolean }>(
  quality: AtlasQuality,
  standardColorVision: boolean,
  terrainPatterns: boolean,
  lookup: (semantic: ParklandComposableSemantic) => T | null,
): ParklandSemanticFieldSources<T> | null {
  if (quality === "low" || !standardColorVision || terrainPatterns) return null;
  const fields = Object.fromEntries(PARKLAND_COMPOSABLE_SEMANTICS.map((semantic) => [
    semantic,
    lookup(semantic),
  ])) as Record<ParklandComposableSemantic, T | null>;
  if (PARKLAND_COMPOSABLE_SEMANTICS.some((semantic) => (
    !fields[semantic] || fields[semantic]?.destroyed
  ))) return null;
  return fields as Record<ParklandComposableSemantic, T>;
}

export function parklandSemanticFieldStyle(
  quality: AtlasQuality,
  semantic: ParklandComposableSemantic,
  color: number,
): Readonly<{ tint: number; alpha: number; blendMode: "normal" | "screen" }> {
  return {
    tint: mixRgb(0xffffff, color, SEMANTIC_FIELD_TINT_MIX[semantic]),
    alpha: SEMANTIC_FIELD_ALPHA[quality][semantic],
    // Multiplicative tint alone can only darken the common undercoat. Cared-for
    // turf instead uses a restrained screen blend of that same world-phase
    // texture; rough/deep rough retain the ordinary value treatment.
    blendMode: semantic === "fairway" || semantic === "green" || semantic === "tee"
      ? "screen"
      : "normal",
  };
}

export interface ParklandMotifMetrics {
  readonly semantic: ParklandComposableSemantic;
  readonly pattern: string;
  readonly sourceAlphaFloor: number;
  readonly outputAlphaFloor: 0;
  readonly maximumAlpha: number;
  readonly nonZeroAlphaFraction: number;
  readonly lowFrequencyPlateScore: number;
  readonly tileBoundaryEdgeEnergy: number;
  readonly motifExpansionPixels: 0 | 1;
}

export interface ParklandMotifTransform {
  readonly pixels: Uint8ClampedArray;
  readonly metrics: ParklandMotifMetrics;
}

function motifBoundaryEnergy(alpha: Uint8ClampedArray, width: number, height: number): number {
  let energy = 0;
  let samples = 0;
  for (let step = 1; step < PARKLAND_COMPOSABLE_WORLD_PERIOD_TILES; step++) {
    const x = Math.round(step * width / PARKLAND_COMPOSABLE_WORLD_PERIOD_TILES);
    const y = Math.round(step * height / PARKLAND_COMPOSABLE_WORLD_PERIOD_TILES);
    if (x > 0 && x < width) for (let row = 0; row < height; row++) {
      energy += Math.abs(alpha[row * width + x] - alpha[row * width + x - 1]);
      samples++;
    }
    if (y > 0 && y < height) for (let column = 0; column < width; column++) {
      energy += Math.abs(alpha[y * width + column] - alpha[(y - 1) * width + column]);
      samples++;
    }
  }
  return samples === 0 ? 0 : energy / samples / 255;
}

/** Removes broad role-colored films while retaining source-authored motif ink. */
export function transformParklandCuePixels(
  source: ArrayLike<number>,
  width: number,
  height: number,
  semantic: ParklandComposableSemantic,
  quality: AtlasQuality,
): ParklandMotifTransform {
  if (source.length !== width * height * 4) throw new Error("invalid Parkland cue dimensions");
  let alphaFloor = 255;
  for (let offset = 3; offset < source.length; offset += 4) alphaFloor = Math.min(alphaFloor, source[offset]);
  const output = new Uint8ClampedArray(source.length);
  const alpha = new Uint8ClampedArray(width * height);
  const cap = MOTIF_ALPHA_CAPS[quality][semantic];
  let nonZero = 0;
  let alphaTotal = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const pixel = y * width + x;
    const offset = pixel * 4;
    const sourceAlpha = source[offset + 3];
    let colorOffset = offset;
    let motifAlpha = sourceAlpha;
    if (semantic === "green") for (const [sampleX, sampleY] of [
      [x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1],
    ] as const) {
      const sampleOffset = ((sampleY + height) % height * width + (sampleX + width) % width) * 4;
      if (source[sampleOffset + 3] <= motifAlpha) continue;
      motifAlpha = source[sampleOffset + 3];
      colorOffset = sampleOffset;
    }
    const residual = motifAlpha - alphaFloor;
    const signal = residual <= (quality === "low" ? 3 : 2)
      ? 0
      : Math.min(cap, Math.round(residual * MOTIF_SIGNAL_GAINS[semantic]));
    output[offset] = source[colorOffset];
    output[offset + 1] = source[colorOffset + 1];
    output[offset + 2] = source[colorOffset + 2];
    output[offset + 3] = signal;
    alpha[pixel] = signal;
    if (signal > 0) nonZero++;
    alphaTotal += signal;
  }
  return {
    pixels: output,
    metrics: {
      semantic,
      pattern: PARKLAND_COMPOSABLE_PATTERNS[semantic],
      sourceAlphaFloor: alphaFloor,
      outputAlphaFloor: 0,
      maximumAlpha: cap,
      nonZeroAlphaFraction: nonZero / Math.max(1, width * height),
      lowFrequencyPlateScore: alphaTotal / Math.max(1, width * height) / 255,
      tileBoundaryEdgeEnergy: motifBoundaryEnergy(alpha, width, height),
      motifExpansionPixels: semantic === "green" ? 1 : 0,
    },
  };
}

const motifMetricsByTexture = new WeakMap<PIXI.Texture, ParklandMotifMetrics>();

export function createParklandMotifTexture(
  source: PIXI.Texture,
  semantic: ParklandComposableSemantic,
  quality: AtlasQuality,
): PIXI.Texture {
  const resource = source.source.resource as CanvasImageSource | undefined;
  if (typeof document === "undefined" || !resource) return source;
  const width = source.source.pixelWidth;
  const height = source.source.pixelHeight;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return source;
  context.drawImage(resource, 0, 0, width, height);
  const image = context.getImageData(0, 0, width, height);
  const transformed = transformParklandCuePixels(image.data, width, height, semantic, quality);
  image.data.set(transformed.pixels);
  context.putImageData(image, 0, 0);
  const texture = PIXI.Texture.from(canvas);
  texture.source.style.addressMode = "repeat";
  texture.source.style.scaleMode = "nearest";
  motifMetricsByTexture.set(texture, transformed.metrics);
  return texture;
}

export function parklandMotifMetrics(texture: PIXI.Texture): ParklandMotifMetrics | null {
  return motifMetricsByTexture.get(texture) ?? null;
}

/** Content addresses frozen by the approved ZK-463 material manifest. */
export const PARKLAND_COMPOSABLE_SOURCE_HASHES: Readonly<Record<AtlasQuality, readonly string[]>> = {
  high: [
    "d1b90d65e64a1090f6f50b06a632886f733ddd2fb6b7b39684fb3d86b7bc0a02",
    "e7a101412e88aed1120ba7b1b18dd1845c62f24010f95d2eaf01375b636195d8",
    "f0110ba54505b7a0d6b3f4a2aa73475d0f17d9a4fe13292e3ab206c5bcf72be2",
    "34c7b0e227ff04873172813592a0aa3ec66684dcc94ff55a49d4c30008b40800",
    "5b4bdf8849fced4282014831a1cba4a3bca882ef14e3c4a1e2886ae43c88a587",
    "c69a7576b23e10358cc3a3084739dcb9945f09768e57cf5869035298bbf585ee",
  ],
  medium: [
    "cdaceb837b36eb5b643342b2c4bdb315bbb269a1869b6d20ad8d77a935c6f0c7",
    "f9987db5806476a3adeb2792991bece0bbb243322a173f68d1dfab68b217ff1f",
    "1010aa1226f3dd9b5a85425cc8a5bbeece99db8deab9928467bcea561ed93eb5",
    "57984617a03d21805d83cce12c04936b57d19457e3e842d4f823696082388bb2",
    "9c4b9a27ab03b1cbaf92f00e341a149e6da97a129c5a4982f64456e03a0051c0",
    "6a5bc92300eed04562ed4613187d6c442b13ab6d26e6c84604541c6926e28bb5",
  ],
  low: [
    "7c98fa66c3a38814a65d4a5d8c3a0daaf0feddc6db339baa74034748dbb4a418",
    "22244bcba9590a62b9982c585a3a0fe5bd010f85db37456f073cdadedbf3f311",
    "83143fba45fe68d09a76cfeeed27b57c23bf65499cb8d1c0e49d797a2ffd28ff",
    "0b9f972a3de0a8e8fcecf328332858099580848f083b3a76ea71076d13b0b013",
    "1da66ca8754614928af44fa2dda01b6199edb5fea513f9bef78ed0f85fd9d8e9",
    "006382bdc922cb5bb94fca5ae01a1236e9a154c8869105fc2fc101e00efcdce2",
  ],
};

export const PARKLAND_COMPOSABLE_LOW_CONTRACT = {
  subdivisions: 1,
  cornerRadius: 0,
  cornerSegments: 1,
  fullCellOutlines: false,
  legacyDiamondTopPlane: false,
  checkerboard: false,
  hazardPathElevationMode: "existing-render-paths",
} as const;

export function isParklandComposableSemantic(terrain: Terrain): terrain is ParklandComposableSemantic {
  return PARKLAND_COMPOSABLE_SEMANTICS.some((semantic) => semantic === terrain);
}

export function isParklandComposableTransition(owner: Terrain, outside: Terrain): boolean {
  return isParklandComposableSemantic(owner) && isParklandComposableSemantic(outside);
}

export function destroyParklandPresentationLayer(layer: PIXI.Container | null): null {
  layer?.removeFromParent();
  destroySceneSubtree(layer);
  return null;
}

export function usesParklandComposableMaterial(
  theme: LandTheme | undefined,
  quality: AtlasQuality,
): boolean {
  return (theme ?? "parkland") === "parkland"
    && (quality === "high" || quality === "medium" || quality === "low");
}

export function suppressesLegacyComposableTurfContour(
  theme: LandTheme | undefined,
  quality: AtlasQuality,
  owner: Terrain,
  outside: Terrain | null,
): boolean {
  return usesParklandComposableMaterial(theme, quality)
    && isParklandComposableSemantic(owner)
    && outside !== null
    && isParklandComposableSemantic(outside);
}

const HAZARD_PATH_TERRAINS: ReadonlySet<Terrain> = new Set([
  "water", "wetland", "sand", "waste_area", "path",
]);

export function parklandComposableContourDisposition(
  theme: LandTheme | undefined,
  quality: AtlasQuality,
  owner: Terrain,
  outside: Terrain | null,
): "suppress-turf" | "preserve-hazard-path" | "preserve-other" {
  if (suppressesLegacyComposableTurfContour(theme, quality, owner, outside)) return "suppress-turf";
  return HAZARD_PATH_TERRAINS.has(owner)
    || (outside !== null && HAZARD_PATH_TERRAINS.has(outside))
    ? "preserve-hazard-path"
    : "preserve-other";
}

export function resolveParklandComposableSources<T extends { readonly destroyed?: boolean }>(
  theme: LandTheme | undefined,
  quality: AtlasQuality,
  lookup: (role: ParklandComposableRole) => T | null,
): {
  readonly undercoat: T;
  readonly cues: Readonly<Record<ParklandComposableSemantic, T>>;
  readonly quality: AtlasQuality;
  readonly pair: (role: ParklandPairFringeAssetRole) => T | null;
} | null {
  if (!usesParklandComposableMaterial(theme, quality)) return null;
  const undercoat = lookup("undercoat");
  const cues = Object.fromEntries(PARKLAND_COMPOSABLE_SEMANTICS.map((semantic) => [
    semantic,
    lookup(semantic),
  ])) as Record<ParklandComposableSemantic, T | null>;
  if (!undercoat || undercoat.destroyed || PARKLAND_COMPOSABLE_SEMANTICS.some((semantic) => (
    !cues[semantic] || cues[semantic]?.destroyed
  ))) return null;
  return { undercoat, cues: cues as Record<ParklandComposableSemantic, T>, quality, pair: lookup };
}

/**
 * The source field is sampled only in canonical, unrotated world space.
 * Rotation changes projection positions, never material phase.
 */
export function parklandComposableUv(x: number, y: number): readonly [number, number] {
  return [
    x / PARKLAND_COMPOSABLE_WORLD_PERIOD_TILES,
    y / PARKLAND_COMPOSABLE_WORLD_PERIOD_TILES,
  ];
}

export interface ParklandComposableMeshGeometry {
  readonly positions: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}

/** The mesh borrows its texture and exclusively owns these vertex and index buffers. */
export function createOwnedTerrainMesh(data: ParklandComposableMeshGeometry, texture: PIXI.Texture) {
  const geometry = new PIXI.MeshGeometry(data);
  const mesh = new PIXI.Mesh({ geometry, texture });
  mesh.once("destroyed", () => geometry.destroy(true));
  return mesh;
}

type ParklandVertexReuse = boolean | "within-cell";

export { observeParklandOrderedSelection } from "./parklandOrderedSelection";


/** Shared exact-cell tessellator; callers supply only the world-height projection. */
export function buildParklandComposableMeshGeometry<T>(
  entries: readonly T[],
  courseWidth: number,
  subdivisions: number,
  cellIndex: (entry: T) => number,
  project: (entry: T, x: number, y: number) => Readonly<{ x: number; y: number }>,
  reuseVertices: ParklandVertexReuse,
  uvAt?: (entry: T, x: number, y: number) => readonly [number, number],
  surface?: FairwaySurface,
): ParklandComposableMeshGeometry {
  // A 220×140 High meadow has nearly half a million shared vertices.
  // Write directly into the typed buffers Pixi consumes, keeping the original
  // triangle order and first-owner rule for projected vertices at shared edges.
  const stride = subdivisions + 1;
  const subWidth = courseWidth * subdivisions + 1;
  const quads = entries.length * subdivisions * subdivisions;
  const capacity = reuseVertices ? entries.length * stride * stride : 4 * quads;
  const positions = new Float32Array(capacity * 2);
  const uvs = new Float32Array(capacity * 2);
  const indices = new Uint32Array(quads * 6);
  // Dense fields use a direct lookup. Sparse or far-away pieces stay bounded
  // by their own entry count instead of allocating a full course grid.
  const dense = reuseVertices === true && entries.length >= 1024
    ? new Uint32Array(capacity) : null;
  const sparse = reuseVertices === true ? new Map<number, number>() : null;
  let vertexCount = 0, next = 0;
  let curved = false;
  const vertexAt = (entry: T, sx: number, sy: number) => {
    const key = sy * subWidth + sx;
    const inGrid = dense && key >= 0 && key < dense.length;
    const cached = inGrid ? dense[key] : sparse?.get(key);
    if (cached) return cached - 1;
    let x = sx / subdivisions, y = sy / subdivisions;
    if (curved) {
      const displaced = surface!(x, y);
      if (displaced) { x = displaced.x; y = displaced.y; }
    }
    const point = project(entry, x, y);
    const index = vertexCount++;
    positions[index * 2] = point.x;
    positions[index * 2 + 1] = point.y;
    const uv = uvAt?.(entry, x, y);
    uvs[index * 2] = uv ? uv[0] : x / PARKLAND_COMPOSABLE_WORLD_PERIOD_TILES;
    uvs[index * 2 + 1] = uv ? uv[1] : y / PARKLAND_COMPOSABLE_WORLD_PERIOD_TILES;
    if (inGrid) dense[key] = index + 1;
    else sparse?.set(key, index + 1);
    return index;
  };
  const quad = (topLeft: number, topRight: number, bottomRight: number, bottomLeft: number) => {
    indices[next++] = topLeft;
    indices[next++] = topRight;
    indices[next++] = bottomRight;
    indices[next++] = topLeft;
    indices[next++] = bottomRight;
    indices[next++] = bottomLeft;
  };
  for (const entry of entries) {
    const cell = cellIndex(entry);
    curved = surface?.cells[cell] === 1;
    const x = cell % courseWidth;
    const y = Math.floor(cell / courseWidth);
    if (reuseVertices === "within-cell") {
      const first = vertexCount;
      for (let dy = 0; dy < stride; dy++) for (let dx = 0; dx < stride; dx++) {
        vertexAt(entry, x * subdivisions + dx, y * subdivisions + dy);
      }
      for (let dy = 0; dy < subdivisions; dy++) for (let dx = 0; dx < subdivisions; dx++) {
        const tl = first + dy * stride + dx;
        quad(tl, tl + 1, tl + stride + 1, tl + stride);
      }
      continue;
    }
    for (let dy = 0; dy < subdivisions; dy++) for (let dx = 0; dx < subdivisions; dx++) {
      const sx = x * subdivisions + dx;
      const sy = y * subdivisions + dy;
      quad(vertexAt(entry, sx, sy), vertexAt(entry, sx + 1, sy),
        vertexAt(entry, sx + 1, sy + 1), vertexAt(entry, sx, sy + 1));
    }
  }
  return {
    positions: positions.subarray(0, vertexCount * 2),
    uvs: uvs.subarray(0, vertexCount * 2),
    indices,
  };
}

export function createParklandComposableMesh<T>(
  texture: PIXI.Texture,
  entries: readonly T[],
  courseWidth: number,
  subdivisions: number,
  cellIndex: (entry: T) => number,
  project: (entry: T, x: number, y: number) => Readonly<{ x: number; y: number }>,
  reuseVertices: ParklandVertexReuse,
  surface?: FairwaySurface,
): PIXI.Mesh | null {
  const data = buildParklandComposableMeshGeometry(
    entries, courseWidth, subdivisions, cellIndex, project, reuseVertices, undefined, surface,
  );
  return data.indices.length === 0 ? null : new PIXI.Mesh({
    geometry: new PIXI.MeshGeometry(data),
    texture,
  });
}

export function createLandscapeRingMask(
  rings: readonly (readonly Point[])[],
  project: (point: Point) => Point,
): PIXI.Graphics {
  const mask = new PIXI.Graphics();
  mask.eventMode = "none";
  const nodes = rings
    .filter((ring) => ring.length >= 3)
    .map((ring) => ({ ring, area: Math.abs(ringSignedArea(ring)), parent: -1, depth: 0 }))
    .sort((a, b) => b.area - a.area);
  for (let index = 0; index < nodes.length; index++) {
    const point = nodes[index].ring[0];
    for (let parent = index - 1; parent >= 0; parent--) {
      if (!pointInLandscapeRing(nodes[parent].ring, point)) continue;
      nodes[index].parent = parent;
      nodes[index].depth = nodes[parent].depth + 1;
      break;
    }
  }
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    if (node.depth % 2 !== 0) continue;
    const outer = node.ring.map(project);
    mask.poly(outer.flatMap((point) => [point.x, point.y]));
    mask.fill(0xffffff);
    for (let holeIndex = 0; holeIndex < nodes.length; holeIndex++) {
      const hole = nodes[holeIndex];
      if (hole.parent !== index || hole.depth % 2 !== 1) continue;
      const points = hole.ring.map(project);
      mask.poly(points.flatMap((point) => [point.x, point.y]));
      mask.cut();
    }
  }
  return mask;
}

export function appendParklandComposableUndercoat(
  layer: PIXI.Container,
  texture: PIXI.Texture,
  components: readonly LandscapeComponent[],
  courseWidth: number,
  subdivisions: number,
  heightfield: VisualHeightfield,
  rotation: IsoRotation,
  tint: number,
  surface?: FairwaySurface,
): boolean {
  const turfCells = components
    .filter((component) => isParklandComposableSemantic(component.terrain))
    .flatMap((component) => component.cells.map((cell) => {
      const x = cell % courseWidth + 0.5;
      const y = Math.floor(cell / courseWidth) + 0.5;
      const depth = isoDepth(x, y, sampleLandscapeSurfaceHeight(heightfield, component, x, y), rotation);
      return { cell, component, depth };
    }))
    .sort((a, b) => a.depth - b.depth);
  const mesh = createParklandComposableMesh(
    texture,
    turfCells,
    courseWidth,
    subdivisions,
    (entry) => entry.cell,
    (entry, x, y) => worldToIso(
      x, y, sampleLandscapeSurfaceHeight(heightfield, entry.component, x, y), rotation,
    ),
    false, surface,
  );
  if (!mesh) return false;
  mesh.eventMode = "none";
  mesh.label = "parkland-common-phase:undercoat";
  mesh.tint = tint;
  layer.addChild(mesh);
  return true;
}

// The turf and relief projectors keep the index and UV arrays only for
// unchanged topology. Reuse GPU buffers after teardown. Every pass needs
// its own independently selectable index.
const groundBuffers = new WeakMap<Uint32Array, Map<string, {
  mesh: PIXI.Mesh; geometry: PIXI.MeshGeometry; positions: Float32Array;
}>>();

export function groundMesh(data: ParklandComposableMeshGeometry, texture: PIXI.Texture, pass: string) {
  if (data.indices.length < MIN_GROUND_INDICES) return new PIXI.Mesh({ geometry: new PIXI.MeshGeometry(data), texture });
  let passes = groundBuffers.get(data.indices);
  if (!passes) groundBuffers.set(data.indices, passes = new Map());
  const prior = passes.get(pass);
  const cached = prior?.geometry;
  // A live sibling, a retained selection, or a replaced buffer must be left alone.
  let geometry: PIXI.MeshGeometry;
  if (prior?.mesh.destroyed && cached?.indexBuffer && !cached.indexBuffer.destroyed
    && cached.indices === data.indices && cached.uvs === data.uvs && cached.positions === prior.positions
    && !cached.attributes.aPosition.buffer.destroyed && !cached.attributes.aUV.buffer.destroyed
    && !cached.listenerCount("update")) {
    geometry = cached;
    if (geometry.positions !== data.positions) geometry.positions = data.positions;
  } else {
    geometry = new PIXI.MeshGeometry(data);
  }
  const mesh = new PIXI.Mesh({ geometry, texture });
  passes.set(pass, { mesh, geometry, positions: data.positions });
  return mesh;
}

export function appendParklandComposableCues(
  layer: PIXI.Container,
  cues: Readonly<Record<ParklandComposableSemantic, PIXI.Texture>>,
  components: readonly LandscapeComponent[],
  courseWidth: number,
  subdivisions: number,
  heightfield: VisualHeightfield,
  rotation: IsoRotation,
  tintFor: (semantic: ParklandComposableSemantic) => number,
  reuseVertices: false | "within-cell" = false,
  registerCue?: (mesh: PIXI.Mesh) => void,
  fieldGeometries?: readonly (PIXI.MeshGeometry | undefined)[],
  surface?: FairwaySurface,
): readonly ParklandComposableSemantic[] {
  const drawn: ParklandComposableSemantic[] = [];
  for (const [index, semantic] of PARKLAND_COMPOSABLE_SEMANTICS.entries()) {
    const field = fieldGeometries?.[index];
    let mesh: PIXI.Mesh | null;
    if (field) {
      // The field and cue use the same cells, projection and world UVs. Share
      // the source arrays while each mesh owns its buffers and selected view.
      const { positions, uvs, indices } = field;
      mesh = groundMesh({ positions, uvs, indices }, cues[semantic], "cue");
    } else {
      const entries = components
        .filter((component) => component.terrain === semantic)
        .flatMap((component) => component.cells.map((cell) => ({ cell, component })));
      mesh = createParklandComposableMesh(
        cues[semantic],
        entries,
        courseWidth,
        subdivisions,
        (entry) => entry.cell,
        (entry, x, y) => worldToIso(
          x, y, sampleLandscapeSurfaceHeight(heightfield, entry.component, x, y), rotation,
        ),
        reuseVertices, surface,
      );
    }
    if (!mesh) continue;
    mesh.eventMode = "none";
    mesh.label = `parkland-common-phase:semantic:${semantic}`;
    mesh.tint = tintFor(semantic);
    layer.addChild(mesh);
    registerCue?.(mesh);
    drawn.push(semantic);
  }
  return drawn;
}

/**
 * Gives every turf role a continuous world-periodic surface. Standard
 * High/Medium consume the opaque ZK-1203 material fields; Standard Low uses
 * compact baked grass grain, and accessible modes retain the recolored
 * undercoat. All paths share canonical UVs across cells and components.
 */
export function appendParklandSemanticFields(
  layer: PIXI.Container,
  undercoat: PIXI.Texture,
  semanticFields: ParklandSemanticFieldSources<PIXI.Texture> | null,
  quality: AtlasQuality,
  components: readonly LandscapeComponent[],
  courseWidth: number,
  subdivisions: number,
  heightfield: VisualHeightfield,
  rotation: IsoRotation,
  colors: Readonly<Record<ParklandComposableSemantic, number>>,
  stageMesh?: (mesh: PIXI.Mesh) => void,
  reuseVertices: false | "within-cell" = false,
  surface?: FairwaySurface,
  projectGround?: ReturnType<typeof groundProjector>,
  lowTurf = false,
): readonly ParklandComposableSemantic[] {
  const drawn: ParklandComposableSemantic[] = [];
  for (const semantic of PARKLAND_COMPOSABLE_SEMANTICS) {
    const entries = components
      .filter((component) => component.terrain === semantic)
      .flatMap((component) => component.cells.map((cell) => ({ cell, component })));
    if (!entries.length) continue;
    const build = () => buildParklandComposableMeshGeometry(
      entries, courseWidth, subdivisions, entry => entry.cell,
      (entry, x, y) => worldToIso(
        x, y, sampleLandscapeSurfaceHeight(heightfield, entry.component, x, y), rotation,
      ),
      reuseVertices, undefined, surface,
    );
    const data = projectGround
      ? projectGround(semantic + ":" + reuseVertices, entries.map(entry => entry.cell), build) : build();
    const mesh = groundMesh(data, semanticFields?.[semantic] ?? (lowTurf ? lowTurfTexture(semantic) : undercoat), "field");
    mesh.eventMode = "none";
    mesh.label = semanticFields
      ? `parkland-authoritative-material-field:${semantic}`
      : `parkland-common-phase:field:${semantic}`;
    if (semanticFields) {
      // The ZK-1203 fields are opaque full-color sources. They are the primary
      // semantic identity in Standard High/Medium and borrow their atlas
      // texture lifetime from the loader. The common undercoat beneath them is
      // retained solely as an atomic/fallback backing surface.
      mesh.tint = 0xffffff;
      mesh.alpha = 1;
      mesh.blendMode = "normal";
    } else if (lowTurf) {
      // Replace the existing translucent fallback field, retaining its exact
      // Low geometry and draw count. The original motif and mowing passes
      // continue above this opaque grain.
      // Meadow grain multiplies the tint. Compensate for the missing warm
      // undercoat so an Auto transition keeps the same daylight on the rough.
      mesh.tint = semantic === "rough" || semantic === "deep_rough"
        ? mixRgb(colors[semantic], 0xd3c891, semantic === "rough" ? .16 : .20)
        : colors[semantic];
      mesh.alpha = 1;
      mesh.blendMode = "normal";
    } else {
      const style = parklandSemanticFieldStyle(quality, semantic, colors[semantic]);
      mesh.tint = style.tint;
      mesh.alpha = style.alpha;
      mesh.blendMode = style.blendMode;
    }
    if (stageMesh) stageMesh(mesh);
    else layer.addChild(mesh);
    drawn.push(semantic);
  }
  return drawn;
}

function plainOpaqueLayerAncestry(layer: PIXI.Container): boolean {
  const world = layer.parent;
  const root = world?.parent;
  return !!world && !!root && !root.parent && !layer.renderGroup && !world.renderGroup
    && [layer, world, root].every((node) => !node.destroyed && node.alpha === 1 && node.effects?.length === 0
      && (node.blendMode === "normal" || node.blendMode === "inherit")
      && node.visible && node.renderable && !node.cullable && !node.parentRenderLayer);
}

function mixRgb(color: number, target: number, amount: number): number {
  const channel = (shift: number) => Math.round(
    ((color >> shift) & 0xff) * (1 - amount) + ((target >> shift) & 0xff) * amount,
  );
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

export function parklandCueTint(
  semantic: ParklandComposableSemantic,
  color: number,
  standardColorVision: boolean,
): number {
  return mixRgb(0xffffff, color, standardColorVision
    ? ({ fairway: 0.5, rough: 0.24, deep_rough: 0.52, green: 0.52, tee: 0.46 } as const)[semantic]
    : 0.48);
}

// Tiny immutable, renderer-shared textures. Each is reused through all
// terrain invalidations and atlas changes, just like the static asset sources.
const fairwayFinishTextures = new Map<string, PIXI.Texture>();
const lowTurfTextures = new Map<ParklandComposableSemantic, PIXI.Texture>();

function lowTurfTexture(semantic: ParklandComposableSemantic): PIXI.Texture {
  const cached = lowTurfTextures.get(semantic);
  if (cached && !cached.destroyed) return cached;
  const source = new PIXI.BufferImageSource({
    resource: buildLowTurfPixels(semantic), width: LOW_TURF_SIZE, height: LOW_TURF_SIZE,
    format: "rgba8unorm", alphaMode: "premultiplied-alpha", autoGenerateMipmaps: true,
  });
  source.style.addressMode = "repeat";
  source.style.scaleMode = "linear";
  source.style.mipmapFilter = "linear";
  const texture = new PIXI.Texture({ source });
  lowTurfTextures.set(semantic, texture);
  return texture;
}

function fairwayFinishTexture(role: "mowing" | "collar" | "meadow" | "green-collar", standardColorVision: boolean): PIXI.Texture {
  const key = `${role}:${standardColorVision}`;
  const cached = fairwayFinishTextures.get(key);
  if (cached && !cached.destroyed) return cached;
  const width = 64;
  const height = 32;
  const resource = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [red, green, blue, alpha] = role === "mowing"
      ? parklandMowingBandsPixel((x + 0.5) / width, standardColorVision, y / (height - 1))
      : role === "green-collar" ? parklandGreenCollarPixel(x / (width - 1), standardColorVision, y / (height - 1))
      : role === "meadow" ? meadowEdgePixel(x / (width - 1))
        : parklandCollarPixel(x / (width - 1), y / (height - 1), standardColorVision);
    resource.set([Math.round(red * alpha / 255), Math.round(green * alpha / 255), Math.round(blue * alpha / 255), alpha], (y * width + x) * 4);
  }
  const source = new PIXI.BufferImageSource({ resource, width, height, format: "rgba8unorm", alphaMode: "premultiplied-alpha" });
  source.style.scaleMode = "linear";
  if (role === "green-collar") {
    source.style.addressModeU = "clamp-to-edge";
    source.style.addressModeV = "repeat";
  }
  if (role === "mowing") {
    source.style.addressModeU = "repeat";
    // Width selects the vertical profile; it must never wrap to broad-cut
    // contrast when a one-cell approach samples the final texture row.
    source.style.addressModeV = "clamp-to-edge";
  }
  const texture = new PIXI.Texture({ source });
  fairwayFinishTextures.set(key, texture);
  return texture;
}

let meadowFinishTexture: PIXI.Texture | null = null;
let meadowPreparation: Promise<void> | null = null;
type MeadowPixels = { pixels: Uint8Array; blades: Uint8Array; inks: ReturnType<typeof buildGrassInks> };
let grassInks: MeadowPixels["inks"] | undefined;
const texturedCuts = new WeakMap<PIXI.Texture, PIXI.Texture>();

/** Composite the fine grain once on atlas load. Reuse the exact existing mesh,
 * including the backing revealed on either side of a curved path. */
export function prepareGrassCue(source: PIXI.Texture, role: ParklandComposableSemantic, quality: AtlasQuality) {
  if (!grassInks || role === "green" || quality === "low" || typeof document === "undefined"
    || !motifMetricsByTexture.has(source)) return;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = GRASS_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const image = ctx.createImageData(GRASS_SIZE, GRASS_SIZE);
  image.data.set(grassInks[role]);
  ctx.putImageData(image, 0, 0);
  ctx.drawImage(source.source.resource as CanvasImageSource, 0, 0, GRASS_SIZE, GRASS_SIZE);
  const texture = new PIXI.Texture({ source: new PIXI.CanvasSource({
    resource: canvas, addressMode: "repeat", scaleMode: "linear", autoGenerateMipmaps: true,
  }) });
  texture.source.style.mipmapFilter = "linear";
  texturedCuts.set(source, texture);
  source.once("destroy", () => texture.destroy(true));
}

function grassCues(cues: Record<ParklandComposableSemantic, PIXI.Texture>) {
  const result = { ...cues };
  for (const cut of GRASS_CUTS) result[cut] = texturedCuts.get(cues[cut]) ?? cues[cut];
  return result;
}

function createMeadowFinishTexture(resource: Uint8Array, size = PARKLAND_MEADOW_TEXTURE_SIZE): PIXI.Texture {
  const source = new PIXI.BufferImageSource({
    resource,
    width: size,
    height: size,
    format: "rgba8unorm",
    alphaMode: "premultiplied-alpha",
  });
  source.style.addressMode = "repeat";
  source.style.scaleMode = "linear";
  return new PIXI.Texture({ source });
}

/** Prepare the same static motif as atlas assets, off the interactive renderer. */
export function prepareParklandMeadowTexture(): Promise<void> {
  if (grassInks && meadowFinishTexture && !meadowFinishTexture.destroyed) return Promise.resolve();
  meadowPreparation ??= new Promise<MeadowPixels>((resolve, reject) => {
    const worker = new Worker(new URL("./parklandMeadow.worker.ts", import.meta.url), {
      type: "module", name: "coursecraft-parkland-meadow",
    });
    const timeout = setTimeout(() => {
      release();
      reject(new Error("Parkland meadow worker timed out"));
    }, 4000);
    function release() {
      clearTimeout(timeout);
      worker.terminate();
    }
    worker.onmessage = ({ data }) => {
      release();
      if (data?.pixels instanceof Uint8Array && data.pixels.length === PARKLAND_MEADOW_TEXTURE_SIZE ** 2 * 4
        && data.blades instanceof Uint8Array && data.blades.length === BLADE_WIDTH * BLADE_HEIGHT * 4
        && GRASS_CUTS.every(cut => data.inks?.[cut] instanceof Uint8ClampedArray
          && data.inks[cut].length === GRASS_SIZE ** 2 * 4)) resolve(data);
      else reject(new Error("Parkland meadow worker returned invalid pixels"));
    };
    const fail = (error: Event) => {
      error.preventDefault();
      release();
      reject(error);
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.postMessage({ kind: "meadow" });
  }).catch(() => ({
    pixels: buildParklandMeadowPixels(), inks: buildGrassInks(), blades: buildBladeAtlas(0),
  })).then(({ pixels, inks, blades }) => {
    grassInks = inks;
    bladeTexture(0, blades);
    if (!meadowFinishTexture || meadowFinishTexture.destroyed) {
      meadowFinishTexture = createMeadowFinishTexture(pixels);
    }
  }).finally(() => { meadowPreparation = null; });
  return meadowPreparation;
}

// Keep the worker-prepared default. Rotations own 4.3 MB of pixels each.
// Share them while in use, but let them go after the last renderer leaves.
let defaultBlades: PIXI.Texture | undefined;
const rotatedBlades = new Map<IsoRotation, WeakRef<PIXI.Texture>>();

function bladeTexture(rotation: IsoRotation, prepared?: Uint8Array) {
  const cached = rotation === 0 ? defaultBlades : rotatedBlades.get(rotation)?.deref();
  if (cached && !cached.destroyed) return cached;
  const texture = createBladeTexture(rotation, "parkland", prepared);
  if (rotation === 0) defaultBlades = texture;
  else rotatedBlades.set(rotation, new WeakRef(texture));
  return texture;
}

export function createBladeTexture(rotation: IsoRotation, theme: LandTheme, prepared?: Uint8Array) {
  const source = new PIXI.BufferImageSource({
    resource: prepared ?? buildBladeAtlas(rotation, theme), width: BLADE_WIDTH, height: BLADE_HEIGHT,
    format: "rgba8unorm", alphaMode: "premultiplied-alpha", autoGenerateMipmaps: true,
  });
  source.style.scaleMode = "linear";
  source.style.mipmapFilter = "linear";
  return new PIXI.Texture({ source });
}

export function standingGrass(
  tiles: readonly Terrain[], width: number, heightfield: VisualHeightfield, rotation: IsoRotation,
  theme: LandTheme, texture: () => PIXI.Texture,
) {
  const blades = bladeGeometry(tiles, width,
    (x, y) => worldToIso(x, y, sampleLandscapeSurfaceHeight(heightfield, null, x, y), rotation));
  if (!blades.indices.length) return null;
  const grass = createOwnedTerrainMesh(blades, texture());
  grass.eventMode = "none";
  grass.label = `${theme}-standing-grass`;
  return grass;
}

function appendParklandMeadowFinish(
  layer: PIXI.Container,
  components: readonly LandscapeComponent[],
  width: number,
  subdivisions: number,
  heightfield: VisualHeightfield,
  rotation: IsoRotation,
  surface: FairwaySurface | undefined,
  roughApron: readonly number[],
  projectGround?: ReturnType<typeof groundProjector>,
) {
  const cells = components.filter(({ terrain }) =>
    terrain === "rough" || terrain === "deep_rough" || terrain === "water" || terrain === "wetland" || terrain === "sand" || terrain === "waste_area"
  ).flatMap(({ cells }) => cells);
  cells.push(...roughApron);
  if (!cells.length) return;
  if (!meadowFinishTexture || meadowFinishTexture.destroyed) {
    meadowFinishTexture = createMeadowFinishTexture(buildParklandMeadowPixels());
  }
  const build = () => buildParklandComposableMeshGeometry(cells, width, subdivisions, (cell) => cell,
    (_cell, x, y) => worldToIso(x, y, sampleLandscapeSurfaceHeight(heightfield, null, x, y), rotation),
    true, (_cell, x, y) => parklandMeadowUv(x, y), surface);
  const geometry = projectGround ? projectGround("meadow", cells, build) : build();
  const mesh = groundMesh(geometry, meadowFinishTexture, "meadow");
  mesh.label = "parkland-meadow-finish:patches-and-blades";
  mesh.eventMode = "none";
  layer.addChild(mesh);
}

function appendParklandFairwayFinish(
  layer: PIXI.Container,
  components: readonly LandscapeComponent[],
  course: { readonly width: number; readonly height: number; readonly holes?: readonly Hole[] },
  authoritativeTiles: readonly Terrain[],
  subdivisions: number,
  heightfield: VisualHeightfield,
  rotation: IsoRotation,
  standardColorVision: boolean,
  curve: ReturnType<typeof buildFairwayCurve>,
  inset: ReadonlyMap<number, number[]>,
  roughApron: readonly number[],
) {
  const fairways = components.filter(({ terrain }) => terrain === "fairway");
  if (!fairways.length) return;
  const coordinates = fairways.flatMap((component) => {
    const frame = parklandMowingFrame(component, course.width, course.height, course.holes ?? []);
    const stripe = component.cells.map((cell) => ({ cell, frame }));
    if (inset.size) for (const anchor of component.cells) {
      const bank = inset.get(anchor);
      if (bank) for (const cell of bank) stripe.push({ cell, frame });
    }
    return stripe;
  });
  const project = (x: number, y: number) => worldToIso(
    x, y, sampleLandscapeSurfaceHeight(heightfield, null, x, y), rotation,
  );
  const mowing = buildParklandComposableMeshGeometry(coordinates, course.width, subdivisions, ({ cell }) => cell,
    (_entry, x, y) => project(x, y), false, ({ frame }, x, y) => parklandMowingUv(frame, x, y), curve.surface);
  // Continuous paths can have a grass underlay in the presentation map.
  // Only extend the cut where the actual neighbor is natural turf.
  const collar = parklandFairwayCollar(fairways, authoritativeTiles, course.width, course.height, ({ x, y }) => project(x, y), curve.runs, roughApron);
  for (const [role, data] of [["mowing", mowing], ["collar", collar]] as const) {
    if (!data.indices.length) continue;
    const mesh = new PIXI.Mesh({ geometry: new PIXI.MeshGeometry(data), texture: fairwayFinishTexture(role, standardColorVision) });
    mesh.eventMode = "none";
    mesh.label = `parkland-fairway-finish:${role}`;
    layer.addChild(mesh);
  }
}

export function appendParklandComposablePresentation(
  layer: PIXI.Container,
  sources: ReturnType<typeof resolveParklandComposableSources<PIXI.Texture>> & {},
  semanticFields: ParklandSemanticFieldSources<PIXI.Texture> | null,
  components: readonly LandscapeComponent[],
  course: {
    readonly width: number;
    readonly height: number;
    readonly elevations: readonly number[];
    readonly buildings: readonly Building[];
    readonly holes?: readonly Hole[];
  },
  presentationTiles: readonly Terrain[],
  authoritativeTiles: readonly Terrain[],
  subdivisions: number,
  heightfield: VisualHeightfield,
  rotation: IsoRotation,
  standardColorVision: boolean,
  colors: Readonly<Record<ParklandComposableSemantic, number>>,
  trace: Pick<
    ReturnType<typeof createParklandComposableTrace>,
    "recordUndercoat" | "recordSemantic" | "recordMaterialField" | "recordPairFringes"
  >,
  verifyOpaqueField?: (semantic: ParklandComposableSemantic, texture: PIXI.Texture) => boolean,
  registerOrdered?: (meshes: readonly ParklandOrderedMesh[], subdivisions: number) => void,
): PIXI.Container {
  const presentationLayer = sources.quality === "low" ? new PIXI.Container() : layer;
  if (presentationLayer !== layer) {
    presentationLayer.eventMode = "none";
    presentationLayer.label = "parkland-common-phase:low";
    layer.addChild(presentationLayer);
  }
  // Reuse the same world-space boundary across all material passes. Paths
  // may have a grass backing, so consult the actual lie at every junction.
  const curve = components.some(component => component.terrain === "fairway")
    ? buildFairwayCurve(components, authoritativeTiles, course.width, course.height) : undefined;
  const projectGround = sources.quality === "low" ? undefined : groundProjector(
    layer, authoritativeTiles, presentationTiles, heightfield, rotation, subdivisions, curve?.surface,
  );
  const appendUndercoat = () => {
    if (appendParklandComposableUndercoat(
      presentationLayer,
      sources.undercoat,
      components,
      course.width,
      subdivisions,
      heightfield,
      rotation,
      standardColorVision ? 0xffffff : mixRgb(0xffffff, colors.rough, 0.35),
      curve?.surface,
    )) trace.recordUndercoat();
  };
  const canStageOpaqueFields = !!semanticFields && !!verifyOpaqueField && sources.quality !== "low"
    && standardColorVision && plainOpaqueLayerAncestry(presentationLayer)
    && PARKLAND_COMPOSABLE_SEMANTICS.every((semantic) => {
      const texture = semanticFields[semantic];
      return !!texture && !texture.destroyed && verifyOpaqueField(semantic, texture);
    });
  if (!canStageOpaqueFields) appendUndercoat();

  // A new parcel can have no tees or greens yet. Only occupied roles
  // produce geometry. Still require all five verified atlas sources above.
  const occupied = PARKLAND_COMPOSABLE_SEMANTICS.map(semantic => ({
    semantic,
    cells: components.reduce((count, component) => (
      component.terrain === semantic ? count + component.cells.length : count
    ), 0),
  })).filter(role => role.cells > 0);
  const verticesPerCell = (subdivisions + 1) ** 2;
  // Pixi 8.14.3 Mesh.batched auto-selects the batch path at 100 vertices or
  // fewer. Preserve the original streams if any draw would cross that cutoff.
  let reuseWithinCell = canStageOpaqueFields && subdivisions === (sources.quality === "high" ? 4 : 2)
    && occupied.every(role => role.cells * verticesPerCell > 100);

  const stagedFields: PIXI.Mesh[] = [];
  const publishStagedFields = (includeUndercoat: boolean) => {
    try {
      if (includeUndercoat) appendUndercoat();
      for (const mesh of stagedFields) presentationLayer.addChild(mesh);
    } catch (error) {
      for (const mesh of stagedFields) if (!mesh.parent) destroySceneSubtree(mesh);
      throw error;
    }
  };
  const discardStagedFields = () => {
    for (const mesh of stagedFields) destroySceneSubtree(mesh);
    stagedFields.length = 0;
  };
  const buildFields = () => {
    try {
      return appendParklandSemanticFields(
        presentationLayer,
        sources.undercoat,
        semanticFields,
        sources.quality,
        components,
        course.width,
        subdivisions,
        heightfield,
        rotation,
        colors,
        (mesh) => {
          stagedFields.push(mesh);
          if (!canStageOpaqueFields) presentationLayer.addChild(mesh);
        },
        reuseWithinCell ? "within-cell" : false,
        curve?.surface,
        projectGround,
        sources.quality === "low" && standardColorVision,
      );
    } catch (error) {
      if (reuseWithinCell) {
        discardStagedFields();
        appendUndercoat();
      } else if (canStageOpaqueFields) {
        // Preserve the original undercoat and already constructed field prefix.
        publishStagedFields(true);
      }
      throw error;
    }
  };
  let semanticFieldDraws = buildFields();
  if (canStageOpaqueFields) {
    const needsUndercoat = () => (
      stagedFields.length !== occupied.length
      || occupied.some(({ semantic, cells }, index) => (
        semanticFieldDraws[index] !== semantic || stagedFields[index].batched
        || stagedFields[index].geometry.indices.length !== cells * subdivisions * subdivisions * 6
      ))
    );
    let includeUndercoat = needsUndercoat();
    if (reuseWithinCell && includeUndercoat) {
      // A disagreement with actual mesh eligibility keeps the original family.
      discardStagedFields();
      reuseWithinCell = false;
      semanticFieldDraws = buildFields();
      includeUndercoat = needsUndercoat();
    }
    publishStagedFields(includeUndercoat);
  }
  if (semanticFields) for (const semantic of semanticFieldDraws) trace.recordMaterialField(semantic);
  const orderedCues: PIXI.Mesh[] | null = reuseWithinCell && registerOrdered ? [] : null;
  for (const semantic of appendParklandComposableCues(
    presentationLayer,
    standardColorVision && semanticFields ? grassCues(sources.cues) : sources.cues,
    components,
    course.width,
    subdivisions,
    heightfield,
    rotation,
    // The cue remains motif-only, but its ink now carries a restrained role
    // tint even in the standard mode. This restores a readable maintained /
    // natural hierarchy without adding a broad role-colored mask or changing
    // the shared x/8,y/8 material phase.
    (role) => parklandCueTint(role, colors[role], standardColorVision),
    reuseWithinCell ? "within-cell" : false,
    orderedCues ? (mesh) => { orderedCues.push(mesh); } : undefined,
    // Match by role even when the middle of the family is absent. Fallback
    // fields and cues also have identical geometry and independent Pixi buffers.
    PARKLAND_COMPOSABLE_SEMANTICS.map(role => stagedFields[semanticFieldDraws.indexOf(role)]?.geometry),
    curve?.surface,
  )) trace.recordSemantic(semantic);
  trace.recordPairFringes(appendParklandPairFringes(
    presentationLayer,
    sources.quality,
    sources.pair,
    { ...course, tiles: presentationTiles, authoritativeTiles },
    heightfield,
    rotation,
    standardColorVision,
    curve?.surface,
  ));
  // Draw the backing before the continuous meadow finish at grade.
  // The recessed floor is narrower than the authoritative cell footprint.
  // Leaving the legacy chunk exposed there reveals square backing corners.
  const inset = new Map<number, number[]>();
  const fairwayCuts = new Set<LandscapeComponent>();
  const roughApron: number[] = [];
  if (semanticFields || sources.quality === "low") {
    const backing: number[] = [];
    const cut: number[] = [];
    for (const part of components) {
      // Carry the surrounding mower pass beneath a compact putting cut.
      // A mixed edge (path, bunker, rough) must keep its own material.
      if (part.terrain === "green" && semanticFields && standardColorVision) {
        const { cells, bounds } = puttingPlot(part, authoritativeTiles, course.width);
        if (!compactPuttingPlot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, cells.length)) continue;
        // The path surface is a narrow ribbon painted later. Exposed
        // shoulders borrowing the green material should read as rough.
        for (const cell of part.cells) if (authoritativeTiles[cell] === "path") {
          backing.push(cell);
          roughApron.push(cell);
        }
        const anchor = surroundingFairway(cells, authoritativeTiles, course.width, "green");
        if (anchor !== undefined) {
          inset.set(anchor, [...(inset.get(anchor) ?? []), ...cells]);
          cut.push(...cells);
        } else {
          for (const edge of greenApron(cells, authoritativeTiles, course.width)) {
            if (edge.anchor === undefined) {
              backing.push(edge.cell);
              roughApron.push(edge.cell);
            } else {
              inset.set(edge.anchor, [...(inset.get(edge.anchor) ?? []), edge.cell]);
              cut.push(edge.cell);
            }
          }
        }
        continue;
      }
      if (part.terrain === "sand" || part.terrain === "water" || part.terrain === "wetland") {
        const anchor = fairwayUnderBank(part.cells, authoritativeTiles, course.width);
        if (anchor !== undefined) {
          inset.set(anchor, [...(inset.get(anchor) ?? []), ...part.cells]);
          fairwayCuts.add(part);
          for (const cell of part.cells) cut.push(cell);
          continue;
        }
      } else if (part.terrain !== "waste_area") continue;
      for (const cell of part.cells) backing.push(cell);
    }
    for (const [role, cells] of [["rough", backing], ["fairway", cut]] as const) {
      if (!cells.length) continue;
      // Hazard backing follows the original grid beneath the curved turf.
      const build = () => buildParklandComposableMeshGeometry(
        cells, course.width, subdivisions, cell => cell,
        (_, x, y) => worldToIso(x, y, sampleLandscapeSurfaceHeight(heightfield, null, x, y), rotation), false,
      );
      const data = projectGround ? projectGround("hazard:" + role, cells, build, false) : build();
      const turf = groundMesh(data, semanticFields?.[role] ?? sources.undercoat, "hazard");
      turf.eventMode = "none";
      turf.label = "parkland-hazard-grass";
      presentationLayer.addChild(turf);
    }
  }
  if (standardColorVision && sources.quality !== "low") {
    // Bridge just the deep-rough boundary. Keep this below the shared grain
    // and strictly off the fairway, hazards and playable route surfaces.
    const fringe = new Set<number>();
    const unmown: number[] = [];
    for (const part of components) {
      if (part.terrain !== "deep_rough") continue;
      for (const i of part.cells) {
        unmown.push(i);
        const col = i % course.width;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const neighbor = i + dy * course.width + dx;
          if (col + dx < 0 || col + dx >= course.width || presentationTiles[neighbor] !== "rough") continue;
          fringe.add(i);
          fringe.add(neighbor);
        }
      }
    }
    if (unmown.length) {
      // One mesh below the existing feathered edge. Its coverage comes from
      // actual lie cells, never from the meadow noise or the mowing stripes.
      let texture = fairwayFinishTextures.get("deep-weave");
      if (!texture || texture.destroyed) {
        texture = createMeadowFinishTexture(buildDeepWeave(), DEEP_WEAVE_SIZE);
        fairwayFinishTextures.set("deep-weave", texture);
      }
      const build = () => buildParklandComposableMeshGeometry(unmown, course.width, subdivisions, i => i,
        (_, x, y) => worldToIso(x, y, sampleLandscapeSurfaceHeight(heightfield, null, x, y), rotation),
        true, (_, x, y) => [x / DEEP_WEAVE_TILES, y / DEEP_WEAVE_TILES], curve?.surface);
      const data = projectGround ? projectGround("stems", unmown, build) : build();
      const stems = groundMesh(data, texture, "stems");
      stems.eventMode = "none";
      stems.label = "parkland-unmown-stems";
      presentationLayer.addChild(stems);
    }
    if (fringe.size) {
      const cells = [...fringe];
      const build = () => buildParklandComposableMeshGeometry(cells, course.width, subdivisions, i => i,
        (_, x, y) => worldToIso(x, y, sampleLandscapeSurfaceHeight(heightfield, null, x, y), rotation),
        true, (_, x, y) => [meadowEdgeWeight(presentationTiles, course.width, x, y), .5], curve?.surface);
      const data = projectGround ? projectGround("fringe", cells, build) : build();
      const edge = groundMesh(data, fairwayFinishTexture("meadow", true), "fringe");
      edge.eventMode = "none";
      // Leave individual stems visible through the change in cut.
      if (semanticFields) edge.alpha = .46;
      edge.label = "parkland-rough-transition";
      presentationLayer.addChild(edge);
    }
    appendParklandMeadowFinish(presentationLayer, components.filter(c => !fairwayCuts.has(c)), course.width, subdivisions, heightfield, rotation, curve?.surface, roughApron, projectGround);
  }
  if (curve) appendParklandFairwayFinish(presentationLayer, components, course, authoritativeTiles, subdivisions, heightfield, rotation, standardColorVision, curve, inset, roughApron);
  const greenCollar = parklandGreenCollar(components, authoritativeTiles, course.width, course.height,
    ({ x, y }) => worldToIso(x, y, sampleLandscapeSurfaceHeight(heightfield, null, x, y), rotation),
    standardColorVision && !!semanticFields);
  if (greenCollar.indices.length) {
    const finish = new PIXI.Mesh({ geometry: new PIXI.MeshGeometry(greenCollar), texture: fairwayFinishTexture("green-collar", standardColorVision) });
    finish.eventMode = "none";
    finish.label = "parkland-green-finish:collar";
    presentationLayer.addChild(finish);
  }
  if (standardColorVision && semanticFields && sources.quality !== "low") {
    const grass = standingGrass(authoritativeTiles, course.width, heightfield, rotation, "parkland", () => bladeTexture(rotation));
    if (grass) presentationLayer.addChild(grass);
  }
  if (orderedCues?.length === PARKLAND_COMPOSABLE_SEMANTICS.length) {
    const meshes: ParklandOrderedMesh[] = [];
    for (const [index, semantic] of PARKLAND_COMPOSABLE_SEMANTICS.entries()) {
      const componentCells = components
        .filter((component) => component.terrain === semantic)
        .map((component) => component.cells.length);
      meshes.push({ mesh: stagedFields[index], componentCells }, { mesh: orderedCues[index], componentCells });
    }
    registerOrdered?.(meshes, subdivisions);
  }
  return presentationLayer;
}

function fnv1aAuthority(values: readonly (string | number)[]): string {
  let hash = 0x811c9dc5;
  for (const value of values) {
    const text = String(value);
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    hash ^= 124;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

// Keep one snapshot per input on the mounted layer. A building often
// changes neither cut nor grade. Compare actual elements on both sides of
// the draw so a mutable input or a lookup that edits it is still detected.
type FringeAuthority = { values: readonly (string | number)[]; hash: string };
const fringeAuthorities = new WeakMap<PIXI.Container, {
  tiles?: FringeAuthority; presentation?: FringeAuthority; elevations?: FringeAuthority;
}>();

function readFringeAuthority(values: readonly (string | number)[], prior?: FringeAuthority): FringeAuthority {
  if (prior && prior.values.length === values.length) {
    let i = 0;
    while (i < values.length && prior.values[i] === values[i]) i++;
    if (i === values.length) return prior;
  }
  const copy = values.slice();
  return { values: copy, hash: fnv1aAuthority(copy) };
}

function parklandPairAssetSource(
  quality: AtlasQuality,
  item: ParklandPairFringeEdge | ParklandPairFringeCornerPatch,
) {
  const role = parklandPairFringeAssetRole(item);
  const id = "direction" in item
    ? `${quality}/edge-${item.pair}-${item.direction}.png`
    : `${quality}/corner-${item.pair}-${item.corner}.png`;
  return { id, hash: PARKLAND_PAIR_FRINGE_SOURCE_HASHES[quality][role] };
}

const PAIR_TILE_UVS = new Float32Array([0.5, 0.5, 0.5, 0, 1, 0.5, 0.5, 1, 0, 0.5]);
const PAIR_TILE_INDICES = new Uint32Array([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
const PAIR_TILE_VERTICES = [[0.5, 0.5], [0, 0], [1, 0], [1, 1], [0, 1]] as const;

function parklandPairTilePositions(
  x: number,
  y: number,
  heightfield: VisualHeightfield,
  rotation: IsoRotation,
  surface?: FairwaySurface,
): Float32Array {
  const positions = new Float32Array(PAIR_TILE_VERTICES.length * 2);
  for (const [index, [dx, dy]] of PAIR_TILE_VERTICES.entries()) {
    const u = x + dx, v = y + dy;
    const moved = surface?.(u, v);
    const worldX = moved?.x ?? u, worldY = moved?.y ?? v;
    const projected = worldToIso(
      worldX,
      worldY,
      sampleLandscapeSurfaceHeight(heightfield, null, worldX, worldY),
      rotation,
    );
    positions[index * 2] = projected.x;
    positions[index * 2 + 1] = projected.y;
  }
  return positions;
}

export interface ParklandPairFringeRenderDiagnostics {
  readonly active: true;
  readonly quality: AtlasQuality;
  readonly rotation: IsoRotation;
  readonly authoritativeDifferingTurfAdjacencies: number;
  readonly sameElevationDifferingTurfAdjacencies: number;
  readonly presentationDifferingTurfAdjacencies: number;
  readonly presentationSameElevationDifferingTurfAdjacencies: number;
  readonly presentationOmittedDifferentElevation: number;
  readonly omittedDifferentElevation: number;
  readonly omittedSamePresentation: number;
  readonly omittedBlocked: number;
  readonly plannedStrips: number;
  readonly emittedStrips: number;
  readonly cornerCandidates: number;
  readonly plannedCorners: number;
  readonly emittedCorners: number;
  readonly pairCounts: Readonly<Record<string, number>>;
  readonly directionCounts: Readonly<Record<string, number>>;
  readonly exactlyOnceOwnerKeys: boolean;
  readonly missingOwners: number;
  readonly mixedPairMasks: 0;
  readonly samePresentationEmitters: 0;
  readonly fullCellSprites: 0;
  readonly ownershipOverlaps: 0;
  readonly doubleOwners: 0;
  readonly missingAssetSourceIds: readonly string[];
  readonly assetSourceIds: readonly string[];
  readonly assetSourceHashes: readonly string[];
  readonly opacity: number;
  readonly rotationMapping: ReturnType<typeof parklandPairFringeRotationMapping>;
  readonly authorityHashes: {
    readonly tilesBefore: string;
    readonly tilesAfter: string;
    readonly presentationTilesBefore: string;
    readonly presentationTilesAfter: string;
    readonly elevationsBefore: string;
    readonly elevationsAfter: string;
  };
}

export function appendParklandPairFringes(
  layer: PIXI.Container,
  quality: AtlasQuality,
  lookup: (role: ParklandPairFringeAssetRole) => PIXI.Texture | null,
  course: {
    readonly tiles: readonly Terrain[];
    readonly authoritativeTiles?: readonly Terrain[];
    readonly elevations: readonly number[];
    readonly width: number;
    readonly height: number;
    readonly buildings: readonly Building[];
  },
  heightfield: VisualHeightfield,
  rotation: IsoRotation,
  standardColorVision = true,
  surface?: FairwaySurface,
): ParklandPairFringeRenderDiagnostics {
  const authoritativeTiles = course.authoritativeTiles ?? course.tiles;
  const previous = fringeAuthorities.get(layer);
  const tiles = readFringeAuthority(authoritativeTiles, previous?.tiles);
  const presentation = course.tiles === authoritativeTiles ? tiles : readFringeAuthority(course.tiles, previous?.presentation);
  const elevations = readFringeAuthority(course.elevations, previous?.elevations);
  const blockedCells = new Set<number>();
  for (const building of course.buildings) for (const tile of buildingTiles(building)) {
    if (tile.x >= 0 && tile.y >= 0 && tile.x < course.width && tile.y < course.height) {
      blockedCells.add(tile.y * course.width + tile.x);
    }
  }
  const plan = buildParklandPairFringePlan({
    tiles: course.tiles,
    pairIdentityTiles: authoritativeTiles,
    elevations: course.elevations,
    width: course.width,
    height: course.height,
    blockedCells,
    includeDensityCrossovers: quality !== "low",
  });
  const authoritativeAdjacencies = authoritativeTiles === course.tiles ? plan.diagnostics : scanParklandTurfAdjacencies({
    tiles: authoritativeTiles,
    elevations: course.elevations,
    width: course.width,
    height: course.height,
    includeDensityCrossovers: quality !== "low",
  });
  // The derived high/medium frames already contain bounded owner/neighbor
  // material energy. CVD modes keep the former restrained strength so their
  // palette/pattern authority remains dominant; Low is byte-for-byte stable.
  const opacity = quality === "low" ? 0.3 : standardColorVision ? 0.82 : quality === "high" ? 0.38 : 0.34;
  const emittedOwnerKeys = new Set<string>();
  const source = new Map<string, string>();
  const missingAssetSourceIds = new Set<string>();
  let emittedStrips = 0;
  let emittedCorners = 0;
  // Multiple edges and corners of an owner cell have the same projected
  // diamond. Share only the immutable streams, keeping a draw per owner.
  const positionsByCell = new Map<number, Float32Array>();
  const append = (item: ParklandPairFringeEdge | ParklandPairFringeCornerPatch) => {
    const role = parklandPairFringeAssetRole(item);
    const asset = parklandPairAssetSource(quality, item);
    const texture = lookup(role);
    if (!texture || texture.destroyed || !asset.hash) {
      missingAssetSourceIds.add(asset.id);
      return;
    }
    let positions = positionsByCell.get(item.ownerCell);
    if (!positions) {
      positions = parklandPairTilePositions(item.x, item.y, heightfield, rotation, surface);
      positionsByCell.set(item.ownerCell, positions);
    }
    const geometry = new PIXI.MeshGeometry({ positions, uvs: PAIR_TILE_UVS, indices: PAIR_TILE_INDICES });
    const mesh = new PIXI.Mesh({ geometry, texture });
    mesh.eventMode = "none";
    mesh.alpha = opacity;
    mesh.label = `parkland-pair-fringe:${role}:${item.ownerKey}`;
    layer.addChild(mesh);
    emittedOwnerKeys.add(`${"direction" in item ? "edge" : "corner"}:${item.ownerKey}`);
    source.set(asset.id, asset.hash);
    if ("direction" in item) emittedStrips++;
    else emittedCorners++;
  };
  for (const edge of plan.edges) append(edge);
  for (const corner of plan.corners) append(corner);
  const tilesAfter = readFringeAuthority(authoritativeTiles, tiles);
  const presentationAfter = course.tiles === authoritativeTiles ? tilesAfter : readFringeAuthority(course.tiles, presentation);
  const elevationsAfter = readFringeAuthority(course.elevations, elevations);
  fringeAuthorities.set(layer, { tiles: tilesAfter, presentation: presentationAfter, elevations: elevationsAfter });
  const entries = [...source.entries()].sort(([a], [b]) => a.localeCompare(b));
  return {
    active: true,
    quality,
    rotation,
    ...plan.diagnostics,
    authoritativeDifferingTurfAdjacencies:
      authoritativeAdjacencies.authoritativeDifferingTurfAdjacencies,
    sameElevationDifferingTurfAdjacencies:
      authoritativeAdjacencies.sameElevationDifferingTurfAdjacencies,
    omittedDifferentElevation: authoritativeAdjacencies.omittedDifferentElevation,
    omittedSamePresentation: authoritativeAdjacencies.omittedSamePresentation,
    presentationDifferingTurfAdjacencies: plan.diagnostics.authoritativeDifferingTurfAdjacencies,
    presentationSameElevationDifferingTurfAdjacencies:
      plan.diagnostics.sameElevationDifferingTurfAdjacencies,
    presentationOmittedDifferentElevation: plan.diagnostics.omittedDifferentElevation,
    emittedStrips,
    emittedCorners,
    exactlyOnceOwnerKeys: emittedOwnerKeys.size === emittedStrips + emittedCorners
      && emittedStrips === plan.diagnostics.plannedStrips
      && emittedCorners === plan.diagnostics.plannedCorners,
    missingOwners: plan.diagnostics.plannedStrips + plan.diagnostics.plannedCorners
      - emittedStrips - emittedCorners,
    samePresentationEmitters: 0,
    missingAssetSourceIds: [...missingAssetSourceIds].sort(),
    assetSourceIds: entries.map(([id]) => id),
    assetSourceHashes: entries.map(([, hash]) => hash),
    opacity,
    rotationMapping: parklandPairFringeRotationMapping(rotation),
    authorityHashes: {
      tilesBefore: tiles.hash,
      tilesAfter: tilesAfter.hash,
      presentationTilesBefore: presentation.hash,
      presentationTilesAfter: presentationAfter.hash,
      elevationsBefore: elevations.hash,
      elevationsAfter: elevationsAfter.hash,
    },
  };
}

export interface ParklandComposableDiagnostics {
  readonly active: boolean;
  readonly contract: typeof PARKLAND_COMPOSABLE_ID;
  readonly phase: typeof PARKLAND_COMPOSABLE_PHASE;
  readonly source: "approved-zk463-assets" | "legacy";
  readonly quality: AtlasQuality;
  readonly worldPeriodTiles: typeof PARKLAND_COMPOSABLE_WORLD_PERIOD_TILES;
  readonly undercoatDraws: number;
  readonly semanticFieldDraws: number;
  readonly semanticCueDraws: number;
  readonly semantics: readonly ParklandComposableSemantic[];
  readonly sourceIds: readonly string[];
  readonly sourceHashes: readonly string[];
  readonly materialFieldSourceIds: readonly string[];
  readonly materialFieldSourceHashes: readonly string[];
  readonly semanticComposition:
    | "legacy"
    | "motif-ink-over-common-undercoat"
    | "zk1203-material-fields-with-motif-detail";
  readonly motifOnly: boolean;
  readonly motifMetrics: readonly ParklandMotifMetrics[];
  readonly patterns: Readonly<Record<ParklandComposableSemantic, string>>;
  readonly independentPerCellPhase: false;
  readonly samePresentationEmitters: 0;
  readonly suppressedLegacyTurfContourRuns: number;
  readonly emittedLegacyTurfContourRuns: number;
  readonly preservedNonTurfContourRuns: number;
  readonly preservedHazardPathContourRuns: number;
  readonly preservedLandformShoulders: number;
  readonly elevationShoulderOwner: "landform-presentation-plan";
  readonly fullCellOutlines: false;
  readonly legacyDiamondTopPlane: boolean;
  readonly lowContract: typeof PARKLAND_COMPOSABLE_LOW_CONTRACT | null;
  readonly pairFringes: ParklandPairFringeRenderDiagnostics | null;
}

export function inactiveParklandComposableDiagnostics(quality: AtlasQuality): ParklandComposableDiagnostics {
  return {
    active: false,
    contract: PARKLAND_COMPOSABLE_ID,
    phase: PARKLAND_COMPOSABLE_PHASE,
    source: "legacy",
    quality,
    worldPeriodTiles: PARKLAND_COMPOSABLE_WORLD_PERIOD_TILES,
    undercoatDraws: 0,
    semanticFieldDraws: 0,
    semanticCueDraws: 0,
    semantics: [],
    sourceIds: [],
    sourceHashes: [],
    materialFieldSourceIds: [],
    materialFieldSourceHashes: [],
    semanticComposition: "legacy",
    motifOnly: false,
    motifMetrics: [],
    patterns: PARKLAND_COMPOSABLE_PATTERNS,
    independentPerCellPhase: false,
    samePresentationEmitters: 0,
    suppressedLegacyTurfContourRuns: 0,
    emittedLegacyTurfContourRuns: 0,
    preservedNonTurfContourRuns: 0,
    preservedHazardPathContourRuns: 0,
    preservedLandformShoulders: 0,
    elevationShoulderOwner: "landform-presentation-plan",
    fullCellOutlines: false,
    legacyDiamondTopPlane: true,
    lowContract: quality === "low" ? PARKLAND_COMPOSABLE_LOW_CONTRACT : null,
    pairFringes: null,
  };
}

export function activeParklandComposableDiagnostics(
  quality: AtlasQuality,
  semantics: readonly ParklandComposableSemantic[],
  undercoatDraws: number,
  semanticCueDraws = new Set(semantics).size,
  motifMetrics: readonly ParklandMotifMetrics[] = [],
  contourRuns: {
    suppressedLegacyTurf: number;
    emittedLegacyTurf: number;
    preservedNonTurf: number;
    preservedHazardPath: number;
    preservedLandformShoulders: number;
  } = {
    suppressedLegacyTurf: 0,
    emittedLegacyTurf: 0,
    preservedNonTurf: 0,
    preservedHazardPath: 0,
    preservedLandformShoulders: 0,
  },
  pairFringes: ParklandPairFringeRenderDiagnostics | null = null,
  materialFieldSemantics: readonly ParklandComposableSemantic[] = [],
): ParklandComposableDiagnostics {
  const ordered = PARKLAND_COMPOSABLE_SEMANTICS.filter((semantic) => semantics.includes(semantic));
  const materialFields = quality === "low" ? [] : PARKLAND_COMPOSABLE_SEMANTICS.filter((semantic) => (
    materialFieldSemantics.includes(semantic)
  ));
  return {
    active: true,
    contract: PARKLAND_COMPOSABLE_ID,
    phase: PARKLAND_COMPOSABLE_PHASE,
    source: "approved-zk463-assets",
    quality,
    worldPeriodTiles: PARKLAND_COMPOSABLE_WORLD_PERIOD_TILES,
    undercoatDraws,
    semanticFieldDraws: materialFields.length,
    semanticCueDraws,
    semantics: ordered,
    sourceIds: [
      ...(undercoatDraws ? [`${quality}/undercoat.png`] : []),
      ...ordered.map((semantic) => `${quality}/semantic-${semantic}.png`),
    ],
    sourceHashes: [
      ...(undercoatDraws ? [PARKLAND_COMPOSABLE_SOURCE_HASHES[quality][0]] : []),
      ...ordered.map((semantic) => (
        PARKLAND_COMPOSABLE_SOURCE_HASHES[quality][PARKLAND_COMPOSABLE_SEMANTICS.indexOf(semantic) + 1]
      )),
    ],
    materialFieldSourceIds: materialFields.map((semantic) => (
      `fields/parkland/${quality}/${semantic}.png`
    )),
    materialFieldSourceHashes: materialFields.map((semantic) => (
      PARKLAND_MATERIAL_FIELD_SOURCE_HASHES[quality as Exclude<AtlasQuality, "low">][semantic]
    )),
    semanticComposition: materialFields.length === ordered.length && ordered.length > 0
      ? "zk1203-material-fields-with-motif-detail"
      : "motif-ink-over-common-undercoat",
    motifOnly: materialFields.length === 0 && motifMetrics.length === ordered.length,
    motifMetrics: ordered.flatMap((semantic) => (
      motifMetrics.find((metrics) => metrics.semantic === semantic) ?? []
    )),
    patterns: PARKLAND_COMPOSABLE_PATTERNS,
    independentPerCellPhase: false,
    samePresentationEmitters: 0,
    suppressedLegacyTurfContourRuns: contourRuns.suppressedLegacyTurf,
    emittedLegacyTurfContourRuns: contourRuns.emittedLegacyTurf,
    preservedNonTurfContourRuns: contourRuns.preservedNonTurf,
    preservedHazardPathContourRuns: contourRuns.preservedHazardPath,
    preservedLandformShoulders: contourRuns.preservedLandformShoulders,
    elevationShoulderOwner: "landform-presentation-plan",
    fullCellOutlines: false,
    legacyDiamondTopPlane: false,
    lowContract: quality === "low" ? PARKLAND_COMPOSABLE_LOW_CONTRACT : null,
    pairFringes,
  };
}

export function createParklandComposableTrace(
  theme: LandTheme | undefined,
  quality: AtlasQuality,
  cues?: Readonly<Record<ParklandComposableSemantic, PIXI.Texture>>,
) {
  const semantics = new Set<ParklandComposableSemantic>();
  const materialFields = new Set<ParklandComposableSemantic>();
  let undercoatDraws = 0;
  let semanticCueDraws = 0;
  let suppressedLegacyTurf = 0;
  let preservedNonTurf = 0;
  let preservedHazardPath = 0;
  let pairFringes: ParklandPairFringeRenderDiagnostics | null = null;
  return {
    recordUndercoat() {
      undercoatDraws++;
    },
    recordSemantic(terrain: Terrain) {
      if (!isParklandComposableSemantic(terrain)) return;
      semantics.add(terrain);
      semanticCueDraws++;
    },
    recordMaterialField(terrain: Terrain) {
      if (isParklandComposableSemantic(terrain)) materialFields.add(terrain);
    },
    suppressLegacyContour(owner: Terrain, outside: Terrain | null) {
      const disposition = parklandComposableContourDisposition(theme, quality, owner, outside);
      if (disposition === "suppress-turf") {
        suppressedLegacyTurf++;
        return true;
      }
      preservedNonTurf++;
      if (disposition === "preserve-hazard-path") preservedHazardPath++;
      return false;
    },
    recordPairFringes(diagnostics: ParklandPairFringeRenderDiagnostics) {
      pairFringes = diagnostics;
    },
    diagnostics(preservedLandformShoulders: number) {
      return activeParklandComposableDiagnostics(
        quality,
        [...semantics],
        undercoatDraws,
        semanticCueDraws,
        cues ? PARKLAND_COMPOSABLE_SEMANTICS.flatMap((semantic) => (
          parklandMotifMetrics(cues[semantic]) ?? []
        )) : [],
        {
        suppressedLegacyTurf,
        emittedLegacyTurf: 0,
        preservedNonTurf,
          preservedHazardPath,
          preservedLandformShoulders,
        },
        pairFringes,
        [...materialFields],
      );
    },
  };
}

export function lowParklandPresentationDiagnostics(
  trace: Pick<ReturnType<typeof createParklandComposableTrace>, "diagnostics">,
  components: readonly LandscapeComponent[],
) {
  return {
    composable: trace.diagnostics(0),
    sharedContours: {
      authoritativeSingletonDeepRough: components.filter((component) => (
        component.terrain === "deep_rough" && component.cells.length === 1
      )).length,
      distinctSingletonDeepRoughFields: 0,
      distinctSingletonDeepRoughBands: 0,
      coalescedSingletonDeepRough: 0,
    },
    pathMaterial: {
      active: false,
      mode: "legacy",
      quality: "low",
      componentCount: 0,
      stripCount: 0,
      roles: ["core"],
      textureIds: ["legacy:path"],
      widths: { shoulder: 0, edge: 0 },
      ownership: [],
    },
  } as const;
}
