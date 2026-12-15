import { decorationTiles } from "../models/decorations";
import type { Course, Point } from "../models/types";
import type { CourseSceneCompositionPlanV1 } from "./courseSceneComposition";
import type { ResolvedGraphicsQuality } from "./graphicsQuality";
import type { GroveAccent } from "./grovePresentation";

export interface MeadowAccent extends GroveAccent {
  readonly meadowHeight: number;
  readonly offset: Point;
  readonly stone: boolean;
}

interface Site extends Point {
  readonly id: number;
  readonly routes: Set<number>;
  trees: number;
  readonly hash: number;
}

/** Sample the shoulders of real routes and the open rim of mature stands.
 * A site is an entire low composition. Never spend a partial group at LOD. */
export function parklandOutcrops(
  course: Course, plan: CourseSceneCompositionPlanV1, accents: readonly GroveAccent[],
  quality: ResolvedGraphicsQuality, drafts: readonly (Point | null)[] = [],
): MeadowAccent[] {
  if (quality === "low" || course.theme !== "parkland") return [];
  const { width, height, tiles } = course;
  const { maintainedTerrain, routedCorridor, authoredMarkers, obstacles, buildings } = plan.exclusions;
  const taken = new Set([...maintainedTerrain.cells, ...routedCorridor.cells, ...authoredMarkers.cells,
    ...buildings.cells, ...obstacles.cells]);
  const reserve = (p: Point) => taken.add(p.x + p.y * width);
  for (const { tile } of accents) reserve(tile);
  for (const item of course.decorations ?? []) decorationTiles(item).forEach(reserve);
  for (const asset of course.property?.assets ?? []) {
    for (let dy = 0; dy < asset.height; dy++) for (let dx = 0; dx < asset.width; dx++) {
      reserve({ x: asset.x + dx, y: asset.y + dy });
    }
    asset.route?.points.forEach(reserve);
    asset.pedestrianRoute?.points.forEach(reserve);
  }
  for (const p of drafts) if (p) {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) reserve({ x: p.x + dx, y: p.y + dy });
  }
  const sites = new Map<number, Site>();
  const probe = (p: Point, route?: number) => {
    for (const sign of route === undefined ? [4] : [-4, 4]) for (let shift = -2; shift <= 2; shift++) {
      for (const [x, y] of [[p.x + sign, p.y + shift], [p.x + shift, p.y + sign]]) {
        const id = y * width + x;
        if (x < 1 || y < 1 || x >= width - 1 || y >= height - 1 || taken.has(id)) continue;
        let site = sites.get(id);
        if (!site) {
          let h = Math.imul(id, 0x9e3779b1) ^ plan.semanticSeed;
          h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
          site = { x, y, id, hash: (h ^ (h >>> 15)) >>> 0, routes: new Set(), trees: 0 };
          sites.set(id, site);
        }
        if (route === undefined) site.trees++;
        else site.routes.add(route);
      }
    }
  };
  routedCorridor.owners.forEach((owner, i) => owner.sourcePoints.forEach(p => probe(p, i)));
  for (const tree of course.obstacles) {
    const ground = tiles[tree.y * width + tree.x];
    if (tree.type === "tree" && tree.origin !== "player" && (ground === "rough" || ground === "deep_rough")) probe(tree);
  }
  const chosen: Site[] = [];
  const output: MeadowAccent[] = [];
  // Spend the woodland share in the central estate before decorating distant boundaries.
  const club = course.buildings.find(b => b.type === "clubhouse");
  const nearby = (p: Site) => Number(!!club && (p.x - club.x) ** 2 + (p.y - club.y) ** 2 < 32 ** 2);
  const candidates = [...sites.values()].sort((a, b) => b.routes.size - a.routes.size
    || nearby(b) - nearby(a) || b.trees - a.trees || a.hash - b.hash || a.id - b.id);
  const limit = quality === "high" ? 8 : 4;
  for (const site of candidates) {
    if (site.routes.size ? chosen.length >= limit / 2 : site.trees < 2) continue;
    if (chosen.some(p => (p.x - site.x) ** 2 + (p.y - site.y) ** 2 < (site.routes.size ? 64 : 225))) continue;
    // Require dry ground beneath the apron and clear only the cells actually occupied.
    const clear = [-width, 0, width].every(row => [-1, 0, 1].every(dx => {
      const id = site.id + row + dx;
      return tiles[id] === "rough" || tiles[id] === "deep_rough";
    }));
    if (!clear) continue;
    for (const turn of [0, 1, 2, 3]) {
      const members = dressSite(site, turn);
      if (members.some(({ tile }) => taken.has(tile.y * width + tile.x))) continue;
      chosen.push(site);
      output.push(...members);
      break;
    }
    if (chosen.length === limit) break;
  }
  return output;
}

function dressSite({ x, y, hash }: Site, turn: number): MeadowAccent[] {
  const source = { x, y };
  // Keep a broad side of the rock visible at every cardinal rotation.
  const angle = (turn + (hash & 3)) * Math.PI / 2 + ((hash >>> 2 & 63) - 31) * .008;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const size = .78 + ((hash >>> 8) & 255) / 590;
  const member = (u: number, v: number, frame: MeadowAccent["frame"], scale: number, meadowHeight: number): MeadowAccent => {
    const cx = x + .5 + u * cos - v * sin, cy = y + .5 + u * sin + v * cos;
    const tile = { x: Math.floor(cx), y: Math.floor(cy) };
    return { source, tile, frame, scale: scale * size, meadowHeight, stone: frame.includes("_rock_"),
      offset: { x: cx - tile.x - .5, y: cy - tile.y - .5 } };
  };
  // A leaning slab and a smaller shoulder, with a broken fan of foliage.
  // The longer tail alternates between a granite chip and a flowering spray.
  const slab = Boolean(hash & 0x400000);
  return [
    member(0, 0, slab ? "parkland_rock_angular" : "parkland_rock_granite", slab ? 1.02 : .96, slab ? .72 : .69),
    member(.93, -.13, slab ? "parkland_rock_granite" : "parkland_rock_angular", .71, .57),
    member(-.77, .13, "parkland_bush_wild_shrub", .91, .56),
    member(.23, .82, "parkland_bush_wildflowers", .74, .65),
    hash & 0x20000 ? member(1.24, .52, "parkland_rock_granite", .46, .62)
      : member(-1.04, -.59, "parkland_bush_wildflowers", .53, .57),
  ];
}
