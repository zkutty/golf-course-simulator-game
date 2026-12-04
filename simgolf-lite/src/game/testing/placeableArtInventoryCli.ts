import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { BIOME_KEYS } from "../models/biomes";
import { BUILDING_SPECS, buildingVisualFrame } from "../models/buildings";
import { DECORATION_KINDS, decorationVisual } from "../models/decorations";
import type { Building, Decoration } from "../models/types";
import { NATURAL_PROP_REGISTRY } from "../render/naturalProps";
import { buildDesignCatalog } from "../../ui/designCatalog";

const root = process.cwd();
const atlasRoot = join(root, "public/atlases");
const output = join(root, "art/placeables/inventory.json");
const check = process.argv.includes("--check");

type AtlasFrame = { frame: { x: number; y: number; w: number; h: number }; sourceSize: { w: number; h: number } };
type AtlasJson = { frames: Record<string, AtlasFrame> };
type Manifest = { biomes: Record<string, Record<string, { base: {
  props: { json: string; image: string } | null; buildings: { json: string; image: string } | null;
} }>> };

const manifest = JSON.parse(readFileSync(join(atlasRoot, "biomes/manifest.json"), "utf8")) as Manifest;
const atlasCache = new Map<string, AtlasJson>();
const atlasImageCache = new Map<string, PNG>();
function atlas(file: string): AtlasJson {
  const cached = atlasCache.get(file);
  if (cached) return cached;
  const value = JSON.parse(readFileSync(join(atlasRoot, "biomes", file), "utf8")) as AtlasJson;
  atlasCache.set(file, value);
  return value;
}

function atlasImage(file: string): PNG {
  const cached = atlasImageCache.get(file);
  if (cached) return cached;
  const image = PNG.sync.read(readFileSync(join(atlasRoot, "biomes", file)));
  atlasImageCache.set(file, image);
  return image;
}

function framePixelsMatch(sourceFile: string, imageFile: string, frame: AtlasFrame): boolean {
  const source = PNG.sync.read(readFileSync(join(root, sourceFile)));
  if (source.width !== frame.frame.w || source.height !== frame.frame.h) return false;
  const image = atlasImage(imageFile);
  const { x, y, w, h } = frame.frame;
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

function imageMetrics(file: string) {
  const bytes = readFileSync(join(root, file));
  const image = PNG.sync.read(bytes);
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
  for (const item of requested) {
    if (frameNames.has(item.frame)) failures.push(`duplicate frame ${item.frame}`);
    frameNames.add(item.frame);
    const sourceExists = existsSync(join(root, item.source));
    const source = sourceExists ? imageMetrics(item.source) : null;
    if (source && !source.alphaBounds) failures.push(`empty source ${item.source}`);
    if (source && source.alphaBounds
      && source.alphaBounds.minX === 0 && source.alphaBounds.minY === 0
      && source.alphaBounds.maxX === source.width - 1
      && source.alphaBounds.maxY === source.height - 1) {
      failures.push(`no transparent margin ${item.source}`);
    }
    const frames: Record<string, { atlas: string | null; present: boolean; dimensionsMatch: boolean;
      pixelMatch: boolean | null; fallback: boolean }> = {};
    for (const quality of ["high", "medium", "low"]) {
      const bundle = item.family === "natural"
        ? manifest.biomes[theme][quality].base.props
        : manifest.biomes[theme][quality].base.buildings;
      const frame = bundle ? atlas(bundle.json).frames[item.frame] : undefined;
      frames[quality] = {
        atlas: bundle?.json ?? null,
        present: Boolean(frame),
        fallback: !bundle,
        // Low/medium tiers may deliberately use smaller mip dimensions.
        dimensionsMatch: Boolean(frame && source && quality === "high"
          ? frame.sourceSize.w === source.width && frame.sourceSize.h === source.height
          : frame),
        pixelMatch: frame && source && sourceExists && bundle
          && frame.sourceSize.w === source.width && frame.sourceSize.h === source.height
          ? framePixelsMatch(item.source, bundle.image, frame) : null,
      };
    }
    if (!sourceExists) failures.push(`missing source ${item.source}`);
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
const approvedFrames = new Set<string>();
for (const filename of ["approval-port.json", "approval-decor.json"]) {
  const file = join(root, "art/placeables", filename);
  if (!existsSync(file)) continue;
  const approval = JSON.parse(readFileSync(file, "utf8")) as {
    cleanups: Array<{ frame: string; approvedSha256: string }>;
  };
  for (const approved of approval.cleanups) {
    const entry = entries.find((item) => item.frame === approved.frame);
    if (!entry) failures.push(`unknown approved frame ${approved.frame}`);
    else if (approvedFrames.has(approved.frame)) failures.push(`duplicate approved frame ${approved.frame}`);
    else if ((entry.sourceMetrics as { sha256: string } | null)?.sha256 !== approved.approvedSha256) {
      failures.push(`approved source hash mismatch ${approved.frame}`);
    }
    approvedFrames.add(approved.frame);
  }
}
const serialized = `${JSON.stringify(inventory, null, 2)}\n`;
if (check) {
  if (!existsSync(output) || readFileSync(output, "utf8") !== serialized) {
    console.error("placeable art inventory is stale; run npm run art:placeables:inventory");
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
