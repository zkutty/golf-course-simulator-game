import type { WoodlandSeason } from "./grovePresentation";
import { edgeTreeScale } from "./parklandSightlines";
import { buildingFootprintSet } from "../models/buildings";
import { decorationTiles } from "../models/decorations";
import type { Course, Point } from "../models/types";
import type { CourseSceneCompositionPlanV1 } from "./courseSceneComposition";

export interface WoodlandFloor {
  readonly cells: readonly number[];
  readonly stride: number;
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
}

function hash(x: number, y: number) {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return (h ^ (h >>> 15)) >>> 0;
}

interface Crown extends Point {
  readonly radius: number;
}

/** Build a sparse, shared ground texture. Adjacent tiles sample the same
 * world coordinates at their edges, including after a camera rotation. */
export function buildWoodlandFloor(
  course: Course, plan: CourseSceneCompositionPlanV1, quality: "high" | "medium", season?: WoodlandSeason,
): WoodlandFloor | null {
  if (course.theme !== "parkland") return null;
  const { width, height, tiles } = course;
  const excluded = buildingFootprintSet(course);
  const reserve = (p: Point) => excluded.add(p.y * width + p.x);
  for (const item of course.obstacles) if (item.origin === "player" || item.type === "rock") reserve(item);
  for (const decoration of course.decorations ?? []) decorationTiles(decoration).forEach(reserve);
  for (const asset of course.property?.assets ?? []) {
    for (let y = asset.y; y < asset.y + asset.height; y++) {
      for (let x = asset.x; x < asset.x + asset.width; x++) excluded.add(y * width + x);
    }
    asset.route?.points.forEach(reserve);
    asset.pedestrianRoute?.points.forEach(reserve);
  }
  // Unlike an upright plant, litter can reach the rough edge of a fairway.
  // Preserve the actual shot line even when it crosses unmown ground.
  for (const owner of plan.exclusions.routedCorridor.owners) owner.sourcePoints.forEach(reserve);
  for (const id of plan.exclusions.authoredMarkers.cells) excluded.add(id);
  const open = (x: number, y: number) => {
    const id = y * width + x;
    return x >= 0 && x < width && y >= 0 && y < height && !excluded.has(id)
      && (tiles[id] === "rough" || tiles[id] === "deep_rough");
  };
  const trees = course.obstacles.filter(o => o.type === "tree" && o.origin !== "player" && open(o.x, o.y));
  const roots = new Set(trees.map(t => t.y * width + t.x));
  const nearby = new Map<number, Crown[]>();
  for (const obstacle of trees) {
    const { x, y } = obstacle;
    let grouped = false;
    for (let dy = -3; dy <= 3 && !grouped; dy++) for (let dx = -3; dx <= 3; dx++) {
      if ((!dx && !dy) || dx * dx + dy * dy > 10 || !open(x + dx, y + dy)) continue;
      if (roots.has((y + dy) * width + x + dx)) { grouped = true; break; }
    }
    if (!grouped) continue;
    const reach = edgeTreeScale(obstacle, 2, tiles, width);
    const radius = (1.45 + (hash(x, y) & 255) / 650) * (.4 + .3 * reach);
    const tree = { x: x + 0.5, y: y + 0.5, radius };
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (!open(x + dx, y + dy)) continue;
      if (!open(x + Math.trunc(dx / 2), y + Math.trunc(dy / 2))) continue;
      const id = (y + dy) * width + x + dx;
      const group = nearby.get(id);
      if (group) group.push(tree);
      else nearby.set(id, [tree]);
    }
  }
  if (!nearby.size) return null;

  // Summer moss, copper litter and cool dormant humus occupy the same
  // ground. Only frost weather brings a pale dusting to the exposed edge.
  const { full = 0, turning = 0, dormant = 0, frost = false } = season ?? {};
  const red = 121 - 25 * full + 36 * turning - 19 * dormant;
  const green = 79 + 13 * full + 3 * turning + 9 * dormant;
  const blue = 40 - 6 * turning + 38 * dormant;
  const cells = [...nearby.keys()].sort((a, b) => a - b);
  const resolution = quality === "high" ? 12 : 8;
  const stride = resolution + 1;
  const columns = Math.ceil(Math.sqrt(cells.length));
  const w = stride * columns, h = stride * Math.ceil(cells.length / columns);
  const pixels = new Uint8Array(w * h * 4);
  for (const [index, id] of cells.entries()) {
    const x = id % width, y = Math.floor(id / width);
    const ox = (index % columns) * stride, oy = Math.floor(index / columns) * stride;
    const crowns = nearby.get(id)!;
    const west = open(x - 1, y), east = open(x + 1, y);
    const north = open(x, y - 1), south = open(x, y + 1);
    for (let row = 0; row <= resolution; row++) for (let col = 0; col <= resolution; col++) {
      const u = col / resolution, v = row / resolution;
      const wx = x + u, wy = y + v;
      let strongest = 0, second = 0;
      for (const tree of crowns) {
        const power = tree.radius * tree.radius - (wx - tree.x) ** 2 - (wy - tree.y) ** 2;
        if (power > strongest) { second = strongest; strongest = power; }
        else if (power > second) second = power;
      }
      if (strongest <= 0) continue;
      const grain = hash(x * resolution + col, y * resolution + row) / 0x100000000;
      const drift = Math.sin(wx * 3.8 + wy * 2.1) * Math.sin(wy * 5.2 - wx * 1.4);
      const density = Math.min(1, Math.max(0, (strongest + 0.32 * second + drift * 0.5 + grain * 0.6 - 0.4) * 0.72));
      const edge = Math.min(1, west ? 1 : 4 * u, east ? 1 : 4 * (1 - u),
        north ? 1 : 4 * v, south ? 1 : 4 * (1 - v));
      const alpha = Math.round(222 * edge * density * density * (3 - 2 * density));
      const light = drift * 13 + (grain - 0.5) * 43 + (grain > 0.94 ? 47 : 0);
      const leaves = grain > 0.76 && grain <= 0.94 ? turning * (0.72 + drift * 0.28) : 0;
      const rime = frost ? Math.max(0, 1 - density * 0.72 + drift * 0.42) : 0;
      const at = ((oy + row) * w + ox + col) * 4;
      pixels[at] = Math.round(Math.min(255, red + light + 53 * leaves + 74 * rime) * alpha / 255);
      pixels[at + 1] = Math.round(Math.min(255, green + light * 0.8 + 39 * leaves + 92 * rime) * alpha / 255);
      pixels[at + 2] = Math.round(Math.min(255, blue + light * 0.45 + 121 * rime) * alpha / 255);
      pixels[at + 3] = alpha;
    }
  }
  return { cells, width: w, height: h, stride, pixels };
}
