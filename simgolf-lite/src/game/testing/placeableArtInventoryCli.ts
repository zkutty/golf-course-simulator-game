import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { ATLAS_QUALITIES, normalizeAtlasManifest, type AtlasBundleFile } from "../../render/atlasManifest";
import { buildDesignCatalog } from "../../ui/designCatalog";
import { BIOME_KEYS } from "../models/biomes";
import { BUILDING_SPECS, buildingVisualFrame } from "../models/buildings";
import { DECORATION_KINDS, decorationVisual } from "../models/decorations";
import { PLANT_IDS } from "../models/plantTypes";
import type { Building, Decoration } from "../models/types";
import { NATURAL_PROP_REGISTRY, pickNaturalProp } from "../render/naturalProps";

const root = process.cwd();
const atlasRoot = join(root, "public/atlases");
const output = join(root, "art/placeables/inventory.json");
const check = process.argv.includes("--check");

type AtlasRect = { x: number; y: number; w: number; h: number };
type AtlasFrame = {
  frame: AtlasRect;
  rotated: boolean;
  trimmed: boolean;
  spriteSourceSize: AtlasRect;
  sourceSize: { w: number; h: number };
};
type AtlasJson = {
  frames: Record<string, AtlasFrame>;
  meta: { image: string; size: { w: number; h: number } };
};

const manifest = normalizeAtlasManifest(JSON.parse(readFileSync(join(atlasRoot, "biomes/manifest.json"), "utf8")), BIOME_KEYS);
const atlasCache = new Map<string, AtlasJson>();
const atlasImageCache = new Map<string, PNG>();
const atlasDigests = new Map<string, { bytes: number; sha256: string }>();

function measureAtlasAsset(file: string, bytes: Buffer) {
  atlasDigests.set(file, { bytes: bytes.length, sha256: sha256(bytes) });
}

function atlas(file: string): AtlasJson {
  const cached = atlasCache.get(file);
  if (cached) return cached;
  const bytes = readFileSync(join(atlasRoot, "biomes", file));
  const value = JSON.parse(bytes.toString("utf8")) as AtlasJson;
  measureAtlasAsset(file, bytes);
  atlasCache.set(file, value);
  return value;
}

function atlasImage(file: string): PNG {
  const cached = atlasImageCache.get(file);
  if (cached) return cached;
  const bytes = readFileSync(join(atlasRoot, "biomes", file));
  const image = PNG.sync.read(bytes);
  measureAtlasAsset(file, bytes);
  atlasImageCache.set(file, image);
  return image;
}

function framePixelsMatch(source: PNG, image: PNG, frame: AtlasFrame): boolean {
  const { x, y, w, h } = frame.frame;
  if (source.width !== w || source.height !== h) return false;
  if (frame.rotated || frame.trimmed || frame.spriteSourceSize.x !== 0 || frame.spriteSourceSize.y !== 0
    || frame.spriteSourceSize.w !== w || frame.spriteSourceSize.h !== h
    || frame.sourceSize.w !== w || frame.sourceSize.h !== h) return false;
  if (x < 0 || y < 0 || x + w > image.width || y + h > image.height) return false;
  for (let row = 0; row < h; row++) {
    const sourceStart = row * w * 4;
    const atlasStart = ((y + row) * image.width + x) * 4;
    if (!source.data.subarray(sourceStart, sourceStart + w * 4)
      .equals(image.data.subarray(atlasStart, atlasStart + w * 4))) return false;
  }
  return true;
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function imageMetrics(bytes: Buffer, image: PNG) {
  let minX = image.width; let minY = image.height; let maxX = -1; let maxY = -1;
  let partialAlphaPixels = 0;
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const alpha = image.data[(y * image.width + x) * 4 + 3];
    if (alpha > 0 && alpha < 255) partialAlphaPixels++;
    if (alpha <= 8) continue;
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  const visited = new Uint8Array(image.width * image.height);
  const components: Array<{ pixels: number; minX: number; minY: number; maxX: number; maxY: number }> = [];
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const start = y * image.width + x;
    if (visited[start] || image.data[start * 4 + 3] <= 8) continue;
    visited[start] = 1;
    const queue = [start];
    const component = { pixels: 0, minX: x, minY: y, maxX: x, maxY: y };
    for (let head = 0; head < queue.length; head++) {
      const index = queue[head];
      const cx = index % image.width; const cy = Math.floor(index / image.width);
      component.pixels++;
      component.minX = Math.min(component.minX, cx); component.maxX = Math.max(component.maxX, cx);
      component.minY = Math.min(component.minY, cy); component.maxY = Math.max(component.maxY, cy);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx; const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= image.width || ny >= image.height) continue;
        const next = ny * image.width + nx;
        if (visited[next] || image.data[next * 4 + 3] <= 8) continue;
        visited[next] = 1; queue.push(next);
      }
    }
    components.push(component);
  }
  components.sort((left, right) => right.pixels - left.pixels);
  const main = components[0];
  const detachedAbove = main
    ? components.slice(1).filter((part) => part.maxY < main.minY - 8 && part.pixels >= 2)
    : [];
  const detachedOutside = main
    ? components.slice(1).filter((part) => part.pixels >= 2 && (
      part.maxY < main.minY - 8 || part.minY > main.maxY + 8
      || part.maxX < main.minX - 8 || part.minX > main.maxX + 8))
    : [];
  return {
    width: image.width, height: image.height, bytes: bytes.length,
    sha256: sha256(bytes), partialAlphaPixels,
    alphaBounds: maxX < minX ? null : { minX, minY, maxX, maxY },
    bottomPadding: maxY < 0 ? null : image.height - 1 - maxY,
    mainComponent: main ?? null, detachedAbove, detachedOutside,
  };
}

const entries: Array<Record<string, unknown>> = [];
const failures: string[] = [];
const frameNames = new Set<string>();
const checkedBundles = new Set<string>();

function checkBundle(bundle: AtlasBundleFile, expected: string[], label: string) {
  const json = atlas(bundle.json);
  const image = atlasImage(bundle.image);
  if (!checkedBundles.has(bundle.json)) {
    checkedBundles.add(bundle.json);
    const jsonDigest = atlasDigests.get(bundle.json)!;
    const imageDigest = atlasDigests.get(bundle.image)!;
    if (!bundle.json.endsWith(`.${jsonDigest.sha256.slice(0, 12)}.json`)
      || !bundle.image.endsWith(`.${imageDigest.sha256.slice(0, 12)}.png`)
      || bundle.jsonBytes !== jsonDigest.bytes || bundle.imageBytes !== imageDigest.bytes) {
      failures.push(`${label}: atlas bytes disagree with its manifest`);
    }
    if (json.meta.image !== bundle.image || json.meta.size.w !== image.width || json.meta.size.h !== image.height
      || bundle.width !== image.width || bundle.height !== image.height) {
      failures.push(`${label}: atlas image metadata disagrees with its manifest`);
    }
  }
  const actual = Object.keys(json.frames).sort();
  if (bundle.frames !== actual.length || JSON.stringify(actual) !== JSON.stringify([...expected].sort())) {
    failures.push(`${label}: atlas inventory disagrees with its registry`);
  }
}

// Keep this independent of the renderer. Named specimens use resident
// tree art where available. Imported cacti have a painted illustration
// over the ordinary ornament fallback on courses without cactus art.
const specimens = {
  "parkland-specimen-tree": { parkland: "parkland_tree_dogwood", links: "links_tree_hawthorn", desert: "desert_tree_palo_verde" },
  "links-windbreak": { parkland: "parkland_tree_pine", links: "links_tree_wind_pine", desert: "desert_tree_mesquite" },
  "desert-sculptural-cactus": { parkland: "parkland_ornamental_feature", links: "links_ornamental_feature", desert: "desert_tree_saguaro" },
} as const;
const nativeSpecimen = { parkland: "parkland-specimen-tree", links: "links-windbreak", desert: "desert-sculptural-cactus" } as const;

for (const theme of BIOME_KEYS) {
  const catalog = buildDesignCatalog({ theme, season: "summer", weatherKind: "clear" });
  const previews = [...catalog.nature, ...catalog.decor];
  const requested: Array<{ family: string; kind: string; frame: string; source: string; footprint: string }> = [];
  for (const [kind, variants] of Object.entries(NATURAL_PROP_REGISTRY[theme])) {
    for (const variant of variants) requested.push({
      family: "natural", kind, frame: variant.frame,
      source: `src/assets/props/natural/${variant.frame}.png`, footprint: "1x1",
    });
  }
  for (const kind of DECORATION_KINDS) {
    const decoration: Decoration = { kind, x: 0, y: 0, rotation: 0 };
    requested.push({ family: "decor", kind, frame: decorationVisual(decoration, theme).frame,
      source: `src/assets/sprites/${decorationVisual(decoration, theme).frame}.png`,
      footprint: kind === "bridge" || kind === "boardwalk" ? "span" : "1x1" });
  }
  for (const [kind, spec] of Object.entries(BUILDING_SPECS)) {
    for (const tier of kind === "clubhouse" ? [1] : [1, 2, 3]) {
      const building = { type: kind, tier } as Building;
      const frame = buildingVisualFrame(building, theme);
      requested.push({ family: "building", kind, frame,
        source: `src/assets/sprites/${frame}.png`, footprint: `${spec.w}x${spec.d}` });
    }
  }

  const previewIds = previews.map((preview) => preview.id);
  const expectedPreviewIds = ["nature:rock", ...PLANT_IDS.map((id) => `plant:${id}`),
    ...DECORATION_KINDS.map((kind) => `decor:${kind}`)];
  if (JSON.stringify(previewIds.sort()) !== JSON.stringify(expectedPreviewIds.sort())) {
    failures.push(`${theme}: Design dock inventory disagrees with the semantic catalog`);
  }
  for (const preview of previews) {
    if (preview.decorationKind === "ornamental_feature") {
      const id = preview.id === "decor:ornamental_feature" ? nativeSpecimen[theme] : preview.id.slice("plant:".length);
      if (preview.plantId !== id || !Object.hasOwn(specimens, id)) {
        failures.push(`${theme}: wrong specimen identity for ${preview.id}`);
        continue;
      }
      const frames = specimens[id as keyof typeof specimens];
      const expected = frames[theme];
      const home = BIOME_KEYS.find((key) => nativeSpecimen[key] === id)!;
      const illustration = home === theme ? undefined : frames[home];
      const tree = expected.includes("_tree_");
      if (preview.atlasFrame !== expected || preview.illustrationFrame !== illustration
        || !requested.some((item) => item.family === (tree ? "natural" : "decor")
          && item.kind === (tree ? "tree" : "ornamental_feature") && item.frame === expected)) {
        failures.push(`${theme}: wrong Design dock specimen frame for ${preview.id}`);
      }
      continue;
    }
    const kind = preview.decorationKind ?? preview.obstacleType;
    const family = preview.decorationKind ? "decor" : "natural";
    const matchingFrame = requested.some((item) => item.family === family && item.kind === kind && item.frame === preview.atlasFrame);
    if (!matchingFrame) failures.push(`${theme}: wrong Design dock frame for ${preview.id}`);
    if (preview.obstacleType && preview.plantId && !preview.fallbackReason) {
      const { variant } = pickNaturalProp({ theme, runSeed: 210225, terrain: "rough", elevation: 0,
        nearWater: false, cultivated: true, obstacle: { x: 0, y: 0, type: preview.obstacleType,
          plantId: preview.plantId, origin: "player" } });
      if (variant.frame !== preview.atlasFrame) failures.push(`${theme}: wrong placed frame for ${preview.id}`);
    }
  }

  const naturalFrames = requested.filter(({ family }) => family === "natural").map(({ frame }) => frame);
  const structureFrames = requested.filter(({ family }) => family !== "natural").map(({ frame }) => frame);
  // The loader still exposes the legacy clubhouse fallback and authored approach art.
  structureFrames.push("clubhouse", `${theme}_bridge_approach`);
  for (const quality of ATLAS_QUALITIES) {
    const { buildings, props } = manifest.biomes[theme][quality].base;
    checkBundle(buildings, structureFrames, `${theme}/${quality}/buildings`);
    if (props) checkBundle(props, naturalFrames, `${theme}/${quality}/natural`);
    else if (quality !== "low") failures.push(`${theme}/${quality}: missing natural atlas`);
  }

  for (const item of requested) {
    if (frameNames.has(item.frame)) failures.push(`duplicate frame ${item.frame}`);
    frameNames.add(item.frame);
    const sourcePath = join(root, item.source);
    const sourceBytes = existsSync(sourcePath) ? readFileSync(sourcePath) : null;
    const image = sourceBytes && PNG.sync.read(sourceBytes);
    const source = sourceBytes && image && imageMetrics(sourceBytes, image);
    if (source && !source.alphaBounds) failures.push(`empty source ${item.source}`);
    if (source && source.alphaBounds
      && source.alphaBounds.minX === 0 && source.alphaBounds.minY === 0
      && source.alphaBounds.maxX === source.width - 1
      && source.alphaBounds.maxY === source.height - 1) {
      failures.push(`no transparent margin ${item.source}`);
    }
    const frames: Record<string, { atlas: string | null; present: boolean; dimensionsMatch: boolean;
      pixelMatch: boolean | null; fallback: boolean }> = {};
    for (const quality of ATLAS_QUALITIES) {
      const bundle = item.family === "natural"
        ? manifest.biomes[theme][quality].base.props
        : manifest.biomes[theme][quality].base.buildings;
      const frame = bundle ? atlas(bundle.json).frames[item.frame] : undefined;
      frames[quality] = {
        atlas: bundle?.json ?? null,
        present: Boolean(frame),
        fallback: !bundle,
        dimensionsMatch: Boolean(frame && source
          && frame.sourceSize.w === source.width && frame.sourceSize.h === source.height),
        pixelMatch: frame && image && bundle ? framePixelsMatch(image, atlasImage(bundle.image), frame) : null,
      };
    }
    if (!source) failures.push(`missing source ${item.source}`);
    for (const [quality, frame] of Object.entries(frames)) {
      if (!frame.present && !frame.fallback) failures.push(`missing ${quality} frame ${item.frame}`);
      if (!frame.dimensionsMatch && !frame.fallback) failures.push(`dimension mismatch ${quality} ${item.frame}`);
      if (frame.pixelMatch === false) failures.push(`pixel mismatch ${quality} ${item.frame}`);
    }
    const previewIds = previews.filter((preview) => preview.atlasFrame === item.frame).map((preview) => preview.id);
    const sourceSheet = item.family === "natural"
      ? `src/assets/props/source/${theme}-sheet-magenta.png`
      : "src/assets/props/source/m22-structures-decor-magenta.png";
    if (!existsSync(join(root, sourceSheet))) failures.push(`missing provenance sheet ${sourceSheet}`);
    entries.push({ ...item, theme, sourceMetrics: source, sourceSheet,
      previewIds,
      previewRoute: item.family === "building"
        ? "facility-controls"
        : previewIds.length ? "design-dock" : "world-only-variant",
      frames });
  }
}

const inventory = { version: 1, source: "typed registries and checked-in biome atlases",
  themes: [...BIOME_KEYS], count: entries.length, entries, failures };
const reviewPath = join(root, "art/placeables/review.json");
if (existsSync(reviewPath)) {
  const review = JSON.parse(readFileSync(reviewPath, "utf8")) as {
    targets?: Array<{ frame: string; sourceSha256: string; productionSha256?: string }>;
  };
  for (const target of review.targets ?? []) {
    const entry = entries.find((item) => item.frame === target.frame);
    if (!entry) failures.push(`unknown review target ${target.frame}`);
    else if ((entry.sourceMetrics as { sha256: string } | null)?.sha256
      !== (target.productionSha256 ?? target.sourceSha256)) {
      failures.push(`stale review source hash ${target.frame}`);
    }
  }
}
const approvedFrames = new Map<string, string>();
for (const filename of ["approval-port.json", "approval-decor.json", "approval-facilities.json"]) {
  const file = join(root, "art/placeables", filename);
  const approval = JSON.parse(readFileSync(file, "utf8")) as {
    cleanups: Array<{ frame: string; sourceSha256: string; approvedSha256: string }>;
  };
  const seen = new Set<string>();
  for (const { frame, sourceSha256, approvedSha256 } of approval.cleanups) {
    if (seen.has(frame)) failures.push(`duplicate approved frame ${frame}`);
    seen.add(frame);
    if (approvedFrames.has(frame) &&
        (filename !== "approval-facilities.json" || approvedFrames.get(frame) !== sourceSha256)) {
      failures.push(`broken approval chain ${frame}`);
    }
    approvedFrames.set(frame, approvedSha256);
  }
}
for (const [frame, digest] of approvedFrames) {
  const entry = entries.find((item) => item.frame === frame);
  if (!entry) failures.push(`unknown approved frame ${frame}`);
  else if ((entry.sourceMetrics as { sha256: string } | null)?.sha256 !== digest) {
    failures.push(`approved source hash mismatch ${frame}`);
  }
}
const serialized = `${JSON.stringify(inventory, null, 2)}\n`;
if (check) {
  if (!existsSync(output) || readFileSync(output, "utf8") !== serialized) {
    console.error("placeable art inventory is stale; run node scripts/placeable-art-inventory.mjs");
    process.exitCode = 1;
  }
} else {
  mkdirSync(join(root, "art/placeables"), { recursive: true });
  writeFileSync(output, serialized);
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
}
console.log(JSON.stringify({ count: entries.length, themes: BIOME_KEYS, failures: failures.length,
  output: "art/placeables/inventory.json", check }));
