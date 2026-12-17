import type { TreeBed, TreeGround } from "../geometry/treeFootprint";
import type { ResolvedGraphicsQuality } from "./graphicsQuality";
import type { WoodlandFloor } from "./woodlandFloor";

/** Scan-convert the actual contact polygons together before shading the edge.
 * Overlaps are solid, with no internal rims, even in a chain or a fork. */
function rasterize(beds: readonly TreeBed[], x: number, y: number, resolution: number,
  field: Float32Array, size: number, margin: number) {
  field.fill(0);
  const crossings: number[] = [];
  for (const { ring } of beds) {
    for (let row = 0; row < size; row++) {
      const wy = y + (row - margin) / resolution;
      crossings.length = 0;
      let a = ring[ring.length - 1];
      for (const b of ring) {
        if ((a.y > wy) !== (b.y > wy)) {
          const wx = a.x + (b.x - a.x) * (wy - a.y) / (b.y - a.y);
          crossings.push(Math.ceil((wx - x) * resolution) + margin);
        }
        a = b;
      }
      crossings.sort((a, b) => a - b);
      for (let k = 0; k < crossings.length; k += 2) {
        const from = Math.max(0, crossings[k]), to = Math.min(size, crossings[k + 1]);
        if (to > from) field.fill(margin, row * size + from, row * size + to);
      }
    }
  }
  // Two passes measure the inward distance to exposed turf. The margin
  // carries the same field across atlas seams and bounds the work per tile.
  for (const step of [1, -1]) {
    const up = size * step;
    for (let j = 1; j < size - 1; j++) {
      const row = step === 1 ? j : size - j - 1;
      let i = row * size + (step === 1 ? 1 : size - 2);
      for (let k = 1; k < size - 1; k++, i += step) {
        if (!field[i]) continue;
        field[i] = Math.min(field[i], 1 + Math.min(field[i - step], field[i - up]),
          Math.SQRT2 + Math.min(field[i - up - 1], field[i - up + 1]));
      }
    }
  }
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
  const pixels = new Uint8Array(width * height * 4);
  const margin = Math.ceil(.36 * resolution) + 1;
  const size = stride + 2 * margin;
  const field = new Float32Array(size * size);
  for (const [index, cell] of cells.entries()) {
    const x = cell % ground.width, y = Math.floor(cell / ground.width);
    const ox = index % columns * stride, oy = Math.floor(index / columns) * stride;
    rasterize(nearby.get(cell)!, x, y, resolution, field, size, margin);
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
  variants[quality] = { cells, stride, width, height, pixels };
  cache.set(beds, variants);
  return variants[quality];
}
