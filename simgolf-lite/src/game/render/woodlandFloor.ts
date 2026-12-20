import { sampleWoodlandStand, type WoodlandSeason } from "./grovePresentation";
import { edgeTreeScale } from "./parklandSightlines";
import { buildingFootprintSet } from "../models/buildings";
import { decorationTiles } from "../models/decorations";
import type { Course, Point } from "../models/types";
import type { CourseSceneCompositionPlanV1 } from "./courseSceneComposition";
import { sampleMineralFleck, type MineralFleck } from "./parklandMineralTrail";

export interface WoodlandFloor {
  readonly cells: readonly number[];
  readonly stride: number;
  readonly regions: readonly { x: number; y: number; resolution: number }[];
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
  readonly stone?: boolean;
  readonly evergreen?: boolean;
}

/** Build a sparse, shared ground texture. Adjacent tiles sample the same
 * world coordinates at their edges, including after a camera rotation. */
export function buildWoodlandFloor(
  course: Course, plan: CourseSceneCompositionPlanV1, quality: "high" | "medium", season?: WoodlandSeason,
  meadow: readonly { readonly source: Point; readonly mineralTrail?: readonly MineralFleck[] }[] = [],
  evergreenByCell?: ReadonlyMap<number, boolean>,
): WoodlandFloor | null {
  if (course.theme !== "parkland") return null;
  const { width, height, tiles } = course;
  const excluded = buildingFootprintSet(course);
  const reserve = (p: Point) => excluded.add(p.y * width + p.x);
  const managedTree = (item: Course["obstacles"][number]) =>
    item.type === "tree" && evergreenByCell?.has(item.y * width + item.x);
  for (const item of course.obstacles) {
    if ((item.origin === "player" && !managedTree(item)) || item.type === "rock") reserve(item);
  }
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
  const trees = course.obstacles.filter(o => o.type === "tree" && (o.origin !== "player" || managedTree(o)) && open(o.x, o.y));
  const roots = new Set(trees.map(t => t.y * width + t.x));
  const nearby = new Map<number, Crown[]>();
  const minerals = new Map<number, MineralFleck[]>();
  const mineralBlocked = new Set([
    ...plan.exclusions.routedCorridor.cells, ...plan.exclusions.obstacles.cells,
    ...plan.exclusions.maintainedTerrain.cells, ...plan.exclusions.buildings.cells,
  ]);
  const spread = (x: number, y: number, tree: Crown) => {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (!open(x + dx, y + dy)) continue;
      if (!open(x + Math.trunc(dx / 2), y + Math.trunc(dy / 2))) continue;
      const id = (y + dy) * width + x + dx;
      const group = nearby.get(id);
      if (group) group.push(tree);
      else nearby.set(id, [tree]);
    }
  };
  for (const obstacle of trees) {
    const { x, y } = obstacle;
    const { nearby, density } = sampleWoodlandStand(course, plan.semanticSeed, roots, obstacle);
    if (!nearby) continue;
    const reach = edgeTreeScale(obstacle, 2, tiles, width);
    // Let grass show between open crowns. In closed woods the wider
    // footprints meet, without extending the texture's two-tile support.
    const spreadRadius = obstacle.origin === "natural" ? 1.08 + density * .88 : 1.45 + (hash(x, y) & 255) / 650;
    // Mature crowns share a broader bed of exposed soil. Keep the
    // existing atlas extent even in an especially dense stand.
    const radius = Math.min(2.12, spreadRadius * (.44 + .32 * reach));
    const tree = { x: x + 0.5, y: y + 0.5, radius, evergreen: evergreenByCell?.get(y * width + x) };
    spread(x, y, tree);
  }
  // Each cluster shares one broken apron of moss, grit and chips, draped
  // onto the same ground as the leaf litter. Only the root owns the apron.
  const aprons = new Set<number>();
  for (const { source: { x, y }, mineralTrail } of meadow) {
    const root = y * width + x;
    if (aprons.has(root) || !open(x, y)) continue;
    aprons.add(root);
    const patch = { x: x + .5, y: y + .5, radius: 1.22 + (hash(x, y) & 255) / 1220, stone: true };
    spread(x, y, patch);
    for (const fleck of mineralTrail ?? []) {
      // Check the current surface again: an edit can invalidate a tail while
      // leaving its distant outcrop root intact. No new mesh or sprite.
      for (let ty = Math.floor(fleck.y - fleck.radius); ty <= Math.floor(fleck.y + fleck.radius); ty++) {
        for (let tx = Math.floor(fleck.x - fleck.radius); tx <= Math.floor(fleck.x + fleck.radius); tx++) {
          const id = ty * width + tx;
          if (!open(tx, ty) || mineralBlocked.has(id)) continue;
          const group = minerals.get(id);
          if (group) group.push(fleck);
          else minerals.set(id, [fleck]);
        }
      }
    }
  }
  if (!nearby.size) return null;

  // Summer moss, copper litter and cool dormant humus occupy the same
  // ground. Only frost weather brings a pale dusting to the exposed edge.
  const { full = 0, turning = 0, dormant = 0, frost = false } = season ?? {};
  const red = 126 - 19 * full + 36 * turning - 19 * dormant;
  const green = 79 + 13 * full + 3 * turning + 9 * dormant;
  const blue = 40 - 6 * turning + 38 * dormant;
  const cells = [...new Set([...nearby.keys(), ...minerals.keys()])].sort((a, b) => a - b);
  // Keep one mesh and one atlas. Only cells containing the stone seam get
  // extra texels, packed in their own rows below the ordinary forest floor.
  const base = quality === "high" ? 12 : 8, stride = base + 1;
  const detail = base * (quality === "high" ? 3 : 2) + 1;
  const plain = cells.length - minerals.size;
  const w = stride * Math.ceil(Math.sqrt(plain + minerals.size * (detail / stride) ** 2));
  const columns = Math.floor(w / stride), detailColumns = Math.max(1, Math.floor(w / detail));
  const split = stride * Math.ceil(plain / columns);
  const h = split + detail * Math.ceil(minerals.size / detailColumns);
  let ordinaryIndex = 0, detailIndex = 0;
  const regions = cells.map(id => {
    const fine = minerals.has(id), size = fine ? detail : stride;
    const i = fine ? detailIndex++ : ordinaryIndex++, count = fine ? detailColumns : columns;
    return { x: i % count * size, y: (fine ? split : 0) + Math.floor(i / count) * size, resolution: size - 1 };
  });
  const pixels = new Uint8Array(w * h * 4);
  for (const [index, id] of cells.entries()) {
    const x = id % width, y = Math.floor(id / width);
    const { x: ox, y: oy, resolution } = regions[index];
    const crowns = nearby.get(id) ?? [];
    const flecks = minerals.get(id) ?? [];
    const west = open(x - 1, y), east = open(x + 1, y);
    const north = open(x, y - 1), south = open(x, y + 1);
    for (let row = 0; row <= resolution; row++) for (let col = 0; col <= resolution; col++) {
      const u = col / resolution, v = row / resolution;
      const wx = x + u, wy = y + v;
      // A shared, slow contour folds the crown footprints into shallow bays
      // and tongues. World coordinates keep the fringe joined across tiles.
      const groundX = wx + Math.sin(wx * 1.7 + wy * 0.8) * 0.23
        + Math.sin(wy * 3.1 - wx * 0.6) * 0.1;
      const groundY = wy + Math.sin(wy * 1.9 - wx * 0.9) * 0.22
        + Math.sin(wx * 2.8 + wy * 0.7) * 0.1;
      let strongest = 0, second = 0, gravel = 0, needles = 0, broadleaf = 0;
      for (const tree of crowns) {
        const power = tree.radius * tree.radius - (groundX - tree.x) ** 2 - (groundY - tree.y) ** 2;
        if (tree.stone) { gravel = Math.max(gravel, power); continue; }
        if (power > 0) {
          if (tree.evergreen) needles += power;
          else broadleaf += power;
        }
        if (power > strongest) { second = strongest; strongest = power; }
        else if (power > second) second = power;
      }
      let mineral = 0, mineralShade = 0, mineralTop = 0, moss = 0;
      for (const fleck of flecks) {
        // Let rough grass and warm soil show at the base. A small part
        // of the original footprint catches light, with larger, worn
        // fragments beside darker chips almost buried in the meadow.
        const relief = sampleMineralFleck(fleck, wx, wy);
        const chip = hash(x * resolution + col, y * resolution + row) / 0x100000000;
        const face = relief - (fleck.radius < .16 ? .07 : .13 + .17 * fleck.shade) - chip * .09;
        moss = Math.max(moss, Math.min(.6, relief * 2.3));
        if (face > mineral) {
          mineral = face;
          mineralShade = fleck.shade;
          // One world-space light direction gives each chip an upper face
          // and a dark lower side, rather than a pale translucent stain.
          const a = (wx - fleck.x) / fleck.radius, b = (wy - fleck.y) / fleck.radius;
          const ridge = a * (.6 + fleck.shade) + b * (1.55 - fleck.shade)
            + .55 * Math.abs(a - b + fleck.shade - .5) - .2;
          mineralTop = Math.max(0, Math.min(1, .65 - ridge * 1.6 + (chip - .5) * .44));
        }
      }
      if (strongest <= 0 && gravel <= 0 && moss <= 0) continue;
      const grain = hash(x * base + Math.round(u * base), y * base + Math.round(v * base)) / 0x100000000;
      const drift = Math.sin(wx * 3.8 + wy * 2.1) * Math.sin(wy * 5.2 - wx * 1.4);
      // Open irregular grassy bays at exposed margins. Shared coordinates
      // carry them across tile boundaries while overlapping roots stay dark.
      const opening = Math.max(0, Math.sin(wx * 2.7 - wy * 1.8) + .65 * Math.cos(wy * 3.4 + wx * 1.3) - .22);
      // Broken pockets of moss enter the bed from its exposed side.
      // A dense stand keeps a continuous dark floor around the trunks.
      const patch = Math.sin(wx * 5.4 + wy * 1.2 + drift) * Math.cos(wy * 4.7 - wx * 1.8);
      const wood = Math.max(0, strongest + .58 * second - opening * Math.max(0, 1.16 - second)
        + patch * Math.min(.36, strongest * .48));
      const stony = gravel > wood;
      const density = Math.min(1, Math.max(0, (Math.max(wood, gravel) + drift * .42 + grain * .37 - .25) * .72));
      const edge = Math.min(1, west ? 1 : 4 * u, east ? 1 : 4 * (1 - u),
        north ? 1 : 4 * v, south ? 1 : 4 * (1 - v));
      const alpha = Math.round(222 * edge * density * density * (3 - 2 * density));
      // Scatter grit across the foot of the outcrop and splinters of
      // bark on the forest floor. Sampling world texels keeps seams joined.
      const gritBand = Math.sin(7.8 * wx + 4.6 * wy + drift) + Math.sin(6.1 * wy - 1.4 * wx);
      const humus = Math.min(1, second * .82);
      const light = drift * 14 + (grain - 0.5) * 42 + (grain > .93 ? 34 : 0) - humus * 9
        + gritBand * 6 + (grain < .09 ? -17 : 0);
      const at = ((oy + row) * w + ox + col) * 4;
      if (mineral > 0) {
        // A warm fractured top catches light above a much darker contact
        // edge. Keep the silhouettes solid: extra translucency reads as
        // fuzzy footprints at close camera scales.
        const opacity = Math.round(255 * edge * Math.min(1, mineral * 22));
        const contact = Math.min(1, mineral * 4.8);
        const top = mineralTop > .8 ? 1 : mineralTop > .43 ? .7 : mineralTop > .2 ? .38 : .13;
        const face = (48 + 12 * mineralShade + (122 - 48 * mineralShade) * top) * (.66 + .34 * contact);
        const grainLight = (hash(x * resolution + col, y * resolution + row) / 0x100000000 - .5) * 48;
        pixels[at] = Math.round((face + 15 * top + grainLight) * opacity / 255);
        pixels[at + 1] = Math.round((face + 7 + 8 * top + grainLight) * opacity / 255);
        pixels[at + 2] = Math.round((face - 10 - 9 * top + grainLight) * opacity / 255);
        pixels[at + 3] = opacity;
        continue;
      }
      if (moss > 0 && !stony && !wood) {
        const opacity = Math.round(245 * edge * moss);
        pixels[at] = Math.round((51 + 27 * grain) * opacity / 255);
        pixels[at + 1] = Math.round((61 + 24 * grain) * opacity / 255);
        pixels[at + 2] = Math.round(32 * opacity / 255);
        pixels[at + 3] = opacity;
        continue;
      }
      if (stony) {
        // Warmer grit next to the slab, cool green at the fringes. Scatter
        // occasional pale mineral faces in little pockets of bare ground.
        const grit = grain > .81 && gritBand > -.25 ? 1 : 0;
        const opacity = Math.round(alpha * (.55 + .35 * density + grit * .1));
        pixels[at] = Math.round((76 + 26 * density + light + 33 * grit) * opacity / 255);
        pixels[at + 1] = Math.round((110 - 17 * density + light * .8 + 24 * grit) * opacity / 255);
        pixels[at + 2] = Math.round((53 + light * .55 + 37 * grit) * opacity / 255);
        pixels[at + 3] = opacity;
        continue;
      }
      // Moss and fine meadow growth soften the last litter into green rather
      // than outlining each group with a uniform copper capsule.
      const mossPatch = Math.min(1, Math.max(0, patch * 1.5 - second * .42 - .28));
      const fringe = Math.max(0, 1 - density * 2.2, mossPatch * (1 - dormant * .7));
      const pine = needles / (needles + broadleaf || 1);
      // Needles and cool duff persist through autumn. Let only the nearby
      // broadleaf share of a mixed canopy contribute fresh copper litter.
      const leaves = grain > 0.76 && grain <= 0.94 ? turning * (0.72 + drift * 0.28) * (1 - pine) : 0;
      const duff = pine * (grain > .89 ? 16 : -5) + (grain > .92 && patch < 0 ? 12 : 0);
      const rime = frost ? Math.max(0, 1 - density * 0.72 + drift * 0.42) : 0;
      pixels[at] = Math.round(Math.min(255, red - fringe * 26 + light + duff - pine * turning * 35 + 53 * leaves + 74 * rime) * alpha / 255);
      pixels[at + 1] = Math.round(Math.min(255, green + fringe * 24 + light * 0.8 + duff * .65 + 39 * leaves + 92 * rime) * alpha / 255);
      pixels[at + 2] = Math.round(Math.min(255, blue + light * 0.45 + 121 * rime) * alpha / 255);
      pixels[at + 3] = alpha;
    }
  }
  return { cells, regions, width: w, height: h, stride, pixels };
}
