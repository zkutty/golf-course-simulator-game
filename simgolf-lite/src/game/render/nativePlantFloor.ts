import type { Course, Obstacle, Point, Terrain } from "../models/types";
import { buildingFootprintSet } from "../models/buildings";
import { decorationTiles } from "../models/decorations";
import type { WoodlandFloor } from "./woodlandFloor";

function noise(x: number, y: number) {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return (h ^ (h >>> 15)) >>> 0;
}

// Sparse, feathered ground cover. The same world sample belongs to both sides
// of a seam. A field of overlapping shrubs shares one floor and one draw call.
export function nativePlantFloor(course: Course, tiles: readonly Terrain[], plants: readonly Obstacle[],
  quality: "high" | "medium"): WoodlandFloor | null {
  if (course.theme !== "links" && course.theme !== "desert") return null;
  const arid = course.theme === "desert";
  const { width, height } = course;
  const blocked = buildingFootprintSet(course);
  const reserve = (p: Point) => blocked.add(p.y * width + p.x);
  for (const item of course.decorations ?? []) decorationTiles(item).forEach(reserve);
  for (const asset of course.property?.assets ?? []) {
    for (let y = asset.y; y < asset.y + asset.height; y++)
      for (let x = asset.x; x < asset.x + asset.width; x++) blocked.add(y * width + x);
    asset.route?.points.forEach(reserve);
    asset.pedestrianRoute?.points.forEach(reserve);
  }
  const rough = (i: number) => !blocked.has(i) && (tiles[i] === "rough" || tiles[i] === "deep_rough");
  const near = new Map<number, Obstacle[]>();
  for (const plant of plants) {
    if (plant.type === "rock" || !rough(plant.y * width + plant.x)) continue;
    for (let y = Math.max(0, plant.y - 1); y <= Math.min(height - 1, plant.y + 1); y++)
      for (let x = Math.max(0, plant.x - 1); x <= Math.min(width - 1, plant.x + 1); x++) {
        const id = y * width + x;
        if (!rough(id)) continue;
        const row = near.get(id);
        if (row) row.push(plant);
        else near.set(id, [plant]);
      }
  }
  if (!near.size) return null;
  const cells = [...near.keys()].sort((a,b) => a-b);
  const res = quality === "high" ? 21 : 12;
  const stride = res + 1, columns = Math.ceil(Math.sqrt(cells.length));
  const w = columns * stride, h = Math.ceil(cells.length / columns) * stride;
  const regions = cells.map((_, index) => ({
    x: index % columns * stride,
    y: Math.floor(index / columns) * stride,
    resolution: res,
  }));
  const pixels = new Uint8Array(w * h * 4);
  for (const [slot, id] of cells.entries()) {
    const x = id % width, y = Math.floor(id / width);
    const { x: ox, y: oy } = regions[slot];
    const sources = near.get(id)!;
    const westRough = x > 0 && rough(id - 1);
    const eastRough = x + 1 < width && rough(id + 1);
    const northRough = rough(id - width);
    const southRough = rough(id + width);
    for (let v = 0; v < stride; v++) for (let u = 0; u < stride; u++) {
      const a = x * res + u, b = y * res + v;
      const grain = noise(a,b), patch = noise(a >> 2,b >> 2);
      const px = a / res - .5, py = b / res - .5;
      let cover = 0;
      for (const root of sources) {
        const dx = px - root.x, dy = py - root.y;
        const d = (dx * dx + dy * dy) * (root.type === "tree" ? .48 : .82);
        cover = Math.max(cover, 1 - d);
      }
      cover += ((grain & 255) - 145) / 700 + ((patch & 255) - 145) / 880;
      if (cover <= 0) continue;
      // Taper into a path, a fairway or a foundation without a straight cut.
      if (u < 4 && !westRough) cover *= u / 4;
      if (res - u < 4 && !eastRough) cover *= (res - u) / 4;
      if (v < 4 && !northRough) cover *= v / 4;
      if (res - v < 4 && !southRough) cover *= (res - v) / 4;
      const fleck = grain >>> 24;
      const pale = fleck > 245, dark = fleck < 35;
      const color = arid ? pale ? 0xe1bb80 : dark ? 0x7f5334 : patch & 256 ? 0xae7343 : 0xc3975e
        : pale ? 0xb19e57 : dark ? 0x383d24 : patch & 256 ? 0x676733 : 0x53602a;
      const alpha = Math.min(1,cover) * (pale || dark ? .66 : .56);
      const i = ((oy+v)*w + ox+u) * 4;
      pixels[i] = (color >> 16) * alpha;
      pixels[i+1] = ((color >> 8) & 255) * alpha;
      pixels[i+2] = (color & 255) * alpha;
      pixels[i+3] = 255 * alpha;
    }
  }
  return { cells, stride, regions, width: w, height: h, pixels };
}
