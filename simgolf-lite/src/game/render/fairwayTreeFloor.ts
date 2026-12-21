import type { TreeBed, TreeGround } from "../geometry/treeFootprint";
import type { ResolvedGraphicsQuality } from "./graphicsQuality";
import type { WoodlandFloor } from "./woodlandFloor";

/** Scan-convert the actual contact polygons together before shading the edge.
 * Overlaps are solid, with no internal rims, even in a chain or a fork. */
function rasterize(beds: readonly TreeBed[], x: number, y: number, resolution: number,
  field: Float32Array, rows: number[][], margin: number) {
  const size = rows.length;
  field.fill(0);
  let top = size, bottom = 0, left = size, right = 0;
  for (const { ring } of beds) {
    // Visit just the scanlines each edge crosses. Keep the original half-open
    // test at each end, including vertices exactly on a sample coordinate.
    let a = ring[ring.length - 1];
    for (const b of ring) {
      const start = Math.max(0, margin + Math.floor((Math.min(a.y, b.y) - y) * resolution));
      const end = Math.min(size - 1, margin + Math.ceil((Math.max(a.y, b.y) - y) * resolution));
      for (let row = start; row <= end; row++) {
        const wy = y + (row - margin) / resolution;
        if ((a.y > wy) === (b.y > wy)) continue;
        const wx = a.x + (b.x - a.x) * (wy - a.y) / (b.y - a.y);
        rows[row].push(Math.ceil((wx - x) * resolution) + margin);
      }
      a = b;
    }
    for (let row = 0; row < size; row++) {
      const crossings = rows[row];
      if (!crossings.length) continue;
      crossings.sort((a, b) => a - b);
      for (let k = 0; k < crossings.length; k += 2) {
        const from = Math.max(0, crossings[k]), to = Math.min(size, crossings[k + 1]);
        if (to <= from) continue;
        field.fill(margin, row * size + from, row * size + to);
        left = Math.min(left, from);
        right = Math.max(right, to - 1);
        top = Math.min(top, row);
        bottom = Math.max(bottom, row);
      }
      crossings.length = 0;
    }
  }
  if (right < margin || bottom < margin || left > margin + resolution || top > margin + resolution) return false;
  left = Math.max(1, left);
  right = Math.min(size - 2, right);
  top = Math.max(1, top);
  bottom = Math.min(size - 2, bottom);
  // Two passes measure the inward distance to exposed turf. The margin
  // carries the same field across atlas seams and bounds the work per tile.
  for (const step of [1, -1]) {
    const up = size * step;
    for (let j = top; j <= bottom; j++) {
      const row = step === 1 ? j : top + bottom - j;
      let i = row * size + (step === 1 ? left : right);
      for (let k = left; k <= right; k++, i += step) {
        if (!field[i]) continue;
        field[i] = Math.min(field[i], 1 + Math.min(field[i - step], field[i - up]),
          Math.SQRT2 + Math.min(field[i - up - 1], field[i - up + 1]));
      }
    }
  }
  return true;
}

function noise(x: number, y: number) {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// Only the CPU buffer survives a reprojection. PIXI resources remain scene-owned.
const cache = new WeakMap<ReadonlyMap<number, TreeBed>, Partial<Record<ResolvedGraphicsQuality, WoodlandFloor>>>();

/** A sparse world-space atlas. Each common edge samples the same coordinates
 * on both sides. Quality changes detail density only, never the footprint. */
export function fairwayTreeFloor(
  ground: TreeGround, beds: ReadonlyMap<number, TreeBed>, quality: ResolvedGraphicsQuality,
): WoodlandFloor | null {
  if (!beds.size) return null;
  const variants = cache.get(beds) ?? {};
  if (variants[quality]) return variants[quality];
  const nearby = new Map<number, TreeBed[]>();
  for (const bed of beds.values()) {
    for (let y = Math.max(0, bed.y - 1); y <= Math.min(ground.height - 1, bed.y + 1); y++) {
      for (let x = Math.max(0, bed.x - 1); x <= Math.min(ground.width - 1, bed.x + 1); x++) {
        const id = y * ground.width + x;
        if (ground.tiles[id] !== "fairway" && ground.tiles[id] !== "rough") continue;
        const list = nearby.get(id);
        if (list) list.push(bed);
        else nearby.set(id, [bed]);
      }
    }
  }
  const cells = [...nearby.keys()].sort((a, b) => a - b);
  const columns = Math.ceil(Math.sqrt(cells.length));
  // Keep the entire texture within 2048² even for a densely planted course.
  const resolution = Math.min(quality === "high" ? 72 : quality === "medium" ? 44 : 16,
    Math.floor(2048 / columns) - 1);
  const stride = resolution + 1;
  const width = columns * stride, height = Math.ceil(cells.length / columns) * stride;
  const regions = cells.map((_, index) => ({
    x: index % columns * stride,
    y: Math.floor(index / columns) * stride,
    resolution,
  }));
  const pixels = new Uint8Array(width * height * 4);
  const margin = Math.ceil(.36 * resolution) + 1;
  const size = stride + 2 * margin;
  const field = new Float32Array(size * size);
  const rows = Array.from({ length: size }, (): number[] => []);
  for (const [index, cell] of cells.entries()) {
    const x = cell % ground.width, y = Math.floor(cell / ground.width);
    const { x: ox, y: oy } = regions[index];
    if (!rasterize(nearby.get(cell)!, x, y, resolution, field, rows, margin)) continue;
    for (let row = 0; row < stride; row++) for (let col = 0; col < stride; col++) {
      const depth = field[(row + margin) * size + col + margin];
      if (!depth) continue;
      const u = x * resolution + col, v = y * resolution + row;
      const fleck = noise(u, v);
      const grain = noise(u >> 1, v >> 1);
      const d = (depth - .5) / resolution + .036 * (grain - .5);
      const rim = Math.max(0, Math.min(1, (.079 - d) * 24));
      const litter = Math.max(0, Math.min(1, (d - .14) * 5));
      const tint = fleck > .94 ? 43 : fleck < .06 ? -32 : 11 * (grain - .5);
      const alpha = Math.min(1, Math.max(.17, .32 + d * 10));
      const at = ((oy + row) * width + ox + col) * 4;
      pixels[at] = (88 + 25 * litter - 34 * rim + tint) * alpha;
      pixels[at + 1] = (127 - 9 * litter - 37 * rim + tint * .84) * alpha;
      pixels[at + 2] = (54 + 4 * litter - 19 * rim + tint * .44) * alpha;
      pixels[at + 3] = Math.round(255 * alpha);
    }
  }
  variants[quality] = { cells, stride, regions, width, height, pixels };
  cache.set(beds, variants);
  return variants[quality];
}
