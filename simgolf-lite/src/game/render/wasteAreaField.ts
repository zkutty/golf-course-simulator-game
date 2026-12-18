import type { Terrain } from "../models/types";

export interface WasteAreaSample {
  cell: number;
  x: number;
  y: number;
  ox: number;
  oy: number;
}

function grain(x: number, y: number) {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// Interpolate seeded anchors in world coordinates. Neighboring atlas cells
// meet at identical samples and the gravel has no regularly spaced bands.
function scree(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y);
  const u = x - i, v = y - j;
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  const top = grain(i, j) * (1 - a) + grain(i + 1, j) * a;
  const bottom = grain(i, j + 1) * (1 - a) + grain(i + 1, j + 1) * a;
  return 2 * (top * (1 - b) + bottom * b) - 1;
}

function wasteAtlasUv(resolution: number, width: number, height: number) {
  return ({ x: sx, y: sy, ox, oy }: WasteAreaSample, x: number, y: number): readonly [number, number] => [
    (ox + 0.5 + (x - sx) * resolution) / width, (oy + 0.5 + (y - sy) * resolution) / height,
  ];
}

function wasteCells(tiles: readonly Terrain[]): number[] {
  const cells: number[] = [];
  for (let i = 0; i < tiles.length; i++) if (tiles[i] === "waste_area") cells.push(i);
  return cells;
}

/** The gravel pixels are independent of grade and other terrain. Retain one
 * immutable field per renderer so unrelated edits never regenerate its art. */
export function createWasteAreaFieldCache() {
  let previous: {
    cells: readonly number[];
    width: number;
    quality: WasteQuality;
    color: number;
    stripes: boolean;
    natural: boolean;
    field: NonNullable<ReturnType<typeof buildWasteField>>;
  } | null = null;
  return (tiles: readonly Terrain[], width: number, quality: WasteQuality, color: number, stripes: boolean, natural = true) => {
    const cells = wasteCells(tiles);
    const prior = previous;
    if (prior && prior.natural === natural && width === prior.width && quality === prior.quality
      && color === prior.color && stripes === prior.stripes && cells.length === prior.cells.length
      && cells.every((cell, index) => cell === prior.cells[index])) return prior.field;
    const field = buildWasteField(cells, tiles, width, quality, color, stripes, natural);
    previous = field ? { cells, width, quality, color, stripes, natural, field } : null;
    return field;
  };
}

type WasteQuality = "low" | "medium" | "high";

export function buildWasteAreaField(
  tiles: readonly Terrain[],
  width: number,
  quality: WasteQuality,
  color: number,
  stripes: boolean,
  natural = true,
) {
  return buildWasteField(wasteCells(tiles), tiles, width, quality, color, stripes, natural);
}

/**
 * Sparse, premultiplied gravel field. Measure to the exposed sides and
 * corners of the tile union, never to an interior seam. Shared endpoints
 * sample identical world coordinates even when the atlas packs cells apart.
 */
function buildWasteField(
  cells: readonly number[],
  tiles: readonly Terrain[],
  width: number,
  quality: WasteQuality,
  color: number,
  stripes: boolean,
  natural = true,
) {
  if (!cells.length) return null;
  const columns = Math.ceil(Math.sqrt(cells.length));
  const density = quality === "high" ? 32 : quality === "medium" ? 22 : 12;
  const resolution = Math.min(density, Math.max(2, Math.floor(2048 / columns) - 1));
  const stride = resolution + 1;
  const w = stride * columns;
  const h = stride * Math.ceil(cells.length / columns);
  const pixels = new Uint8Array(w * h * 4);
  const owned = (x: number, y: number) => x >= 0 && x < width && tiles[y * width + x] === "waste_area";
  const clustered = natural && !stripes && quality !== "low";
  const entries = cells.map((cell, index) => ({
    cell, x: cell % width, y: Math.floor(cell / width),
    ox: (index % columns) * stride, oy: Math.floor(index / columns) * stride,
  }));
  for (const { x, y, ox, oy } of entries) {
    for (let row = 0; row <= resolution; row++) for (let col = 0; col <= resolution; col++) {
      const u = col / resolution, v = row / resolution;
      const dx = u < 0.5 ? -1 : 1, dy = v < 0.5 ? -1 : 1;
      const a = Math.min(u, 1 - u), b = Math.min(v, 1 - v);
      const side = owned(x + dx, y), end = owned(x, y + dy);
      // Round exposed corners and preserve a grass notch at re-entrant bends.
      const distance = !side && !end
        ? 0.43 - Math.hypot(Math.max(0, 0.43 - a), Math.max(0, 0.43 - b))
        : !side ? a : !end ? b : !owned(x + dx, y + dy) ? Math.hypot(a, b) : 1;
      if (distance <= 0) continue;
      const px = x * resolution + col, py = y * resolution + row;
      const wx = px / resolution, wy = py / resolution;
      const fleck = grain(px, py);
      const ripple = Math.sin(wx * 10 + wy * 4) * Math.sin(wy * 12 - wx * 3);
      const density = Math.min(1, Math.max(0, (distance + 0.072 * ripple + 0.085 * (fleck - 0.5) - 0.025) / 0.21));
      const alpha = Math.round(255 * density * density * (3 - 2 * density));
      // Wind-scoured bands of open grit alternate with pockets of scree.
      const pockets = clustered
        ? scree(wx * 1.6 + .43 * wy, wy * 1.7 - .37 * wx) : 0;
      const threshold = .975 - .024 * pockets;
      const pebble = fleck > threshold ? 55 : grain(px - 1, py) > threshold ? -46 : 0;
      const stripe = stripes && Math.cos((wx + wy) * Math.PI * 6) > 0.6 ? 47 : 0;
      const light = 9 - pockets * 21 + (clustered ? 6 : 12) * ripple + (fleck - 0.5) * (44 + 22 * pockets) + pebble + stripe;
      const offset = ((oy + row) * w + ox + col) * 4;
      for (let c = 0; c < 3; c++) {
        const base = (color >>> (16 - 8 * c)) & 255;
        pixels[offset + c] = Math.round(Math.min(255, Math.max(0, base + light)) * alpha / 255);
      }
      pixels[offset + 3] = alpha;
    }
  }
  return { entries, pixels, width: w, height: h, uv: wasteAtlasUv(resolution, w, h) };
}
