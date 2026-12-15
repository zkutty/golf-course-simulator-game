import type { Course, Obstacle, Point } from "../models/types";
import type { SeasonalPlantClimate } from "./seasonalPlants";
import type { CourseSceneCompositionPlanV1 } from "./courseSceneComposition";
import { pickNaturalProp, type NaturalPropContext, type NaturalPropFrame } from "./naturalProps";

export interface GroveAccent {
  readonly source: Point;
  readonly tile: Point;
  readonly frame: NaturalPropFrame;
  readonly scale: number;
  readonly cultivated?: boolean;
  /** Offset of the shrub centre inside its accepted rough tile. */
  readonly offset?: Point;
}

/** Presentation only: real trees retain their one-to-one identity and anchor.
 * The smaller existing shrub vocabulary fills local gaps, never a grove pad.
 */
export function deriveGrovePresentation(course: Course, plan: CourseSceneCompositionPlanV1) {
  const key = (point: Point) => `${point.x},${point.y}`;
  const sourceTrees = new Set(course.obstacles.filter((item) => item.type === "tree").map(key));
  const occupied = new Set(course.obstacles.map(key));
  const trees = new Map<string, number>();
  const accents: GroveAccent[] = [];
  const used = new Set<string>();
  for (const zone of plan.habitatZones) {
    if (zone.evidence.kind !== "tree_grove") continue;
    for (const source of zone.evidence.sourcePoints) {
      if (!sourceTrees.has(key(source)) || trees.has(key(source))) continue;
      // Stable variation belongs to source identity, not camera or LOD.
      const variation = ((source.x * 17 + source.y * 29) % 7) / 6;
      trees.set(key(source), 1.75 + variation * 0.3);
      const candidates = zone.occupancy.filter((tile) => !occupied.has(key(tile))
        && !used.has(key(tile))
        && Math.max(Math.abs(tile.x - source.x), Math.abs(tile.y - source.y)) <= 1)
        .sort((a, b) => (a.x - source.x) ** 2 + (a.y - source.y) ** 2
          - (b.x - source.x) ** 2 - (b.y - source.y) ** 2
          || ((a.x * 31 + a.y * 17 + source.x * 7) % 11) - ((b.x * 31 + b.y * 17 + source.x * 7) % 11)
          || a.y - b.y || a.x - b.x);
      for (const [index, tile] of candidates.slice(0, variation > 0.5 ? 2 : 1).entries()) {
        used.add(key(tile));
        accents.push({ source, tile, frame: index === 0 ? "parkland_bush_wild_shrub" : "parkland_bush_wildflowers",
          scale: index === 0 ? 0.84 + variation * 0.12 : 0.48 + variation * 0.1 });
      }
    }
  }
  return { trees, accents };
}

/** A generated stand stays wild even beside a new clubhouse. The garden
 * provides its own clipped hedges, and planted species keep their preview. */
export function parklandGroveProp(context: NaturalPropContext) {
  if (context.theme !== "parkland" || context.obstacle.origin === "player"
    || context.obstacle.type === "rock") return pickNaturalProp(context);
  return pickNaturalProp({ ...context, cultivated: false });
}

const RIM = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;

/** Keep a varied roof over dense stands. At the rim, a large shrub with
 * smaller neighbours follows a short arc, leaving most of the trunk open.
 * This is also useful at isolated trees with too little evidence to own a
 * woodland floor. No new tree, obstacle or terrain is created. */
export function dressParklandTrees(
  course: Course,
  plan: CourseSceneCompositionPlanV1,
  reserved: ReadonlySet<number>,
  grove: ReturnType<typeof deriveGrovePresentation>,
) {
  const { width, height } = course;
  const key = (p: Point) => `${p.x},${p.y}`;
  const trees = new Map(grove.trees);
  const layers: GroveAccent[][] = [];
  const regionCounts = new Map<number, number>();
  const occupied = new Set(reserved);
  const blocked = new Set([...plan.exclusions.routedCorridor.cells, ...plan.exclusions.authoredMarkers.cells]);
  const sources = course.obstacles.filter((o) => o.type === "tree" && o.origin !== "player");
  const canopy = new Set(sources.map(key));
  const stands = sources.map((source) => {
    const { x, y } = source;
    const neighbours = RIM.filter(([dx, dy]) => canopy.has(`${x + dx},${y + dy}`)).length;
    const rank = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
    return { source, neighbours, rank };
  });
  // Prefer open rims within each stand, with a stable world-space tie break.
  stands.sort((a, b) => a.neighbours - b.neighbours || a.rank - b.rank
    || a.source.y - b.source.y || a.source.x - b.source.x);
  for (const { source, neighbours, rank } of stands) {
    const { x, y } = source;
    const id = y * width + x;
    if (blocked.has(id) || (course.tiles[id] !== "rough" && course.tiles[id] !== "deep_rough")) continue;
    const sparse = neighbours < 2;
    const variation = ((rank >>> 8) & 255) / 255;
    trees.set(key(source), sparse ? 2.02 + variation * 0.33 : 1.57 + variation * 0.86);
    if (neighbours === RIM.length) continue;
    const count = sparse ? 3 : neighbours < 5 && (rank & 16) ? 2 : 1;
    const start = rank % RIM.length;
    let planted = 0;
    for (let step = 0; step < RIM.length && planted < count; step++) {
      const [dx, dy] = RIM[(start + step) % RIM.length];
      const tile = { x: x + dx, y: y + dy };
      if (tile.x < 0 || tile.x >= width || tile.y < 0 || tile.y >= height) continue;
      const cell = tile.y * width + tile.x;
      if (occupied.has(cell) || (course.tiles[cell] !== "rough" && course.tiles[cell] !== "deep_rough")) continue;
      occupied.add(cell);
      const flower = planted === 2 || (planted === 1 && (rank & 64) !== 0)
        || (planted === 0 && neighbours > 0 && (rank & 96) === 32);
      // Pull diagonals inward and break straight rows at the forest edge.
      const jitter = Math.imul(cell, 0x9e3779b1) >>> 0;
      const offset = {
        x: -dx * 0.08 + ((jitter & 255) / 255 - 0.5) * 0.2,
        y: -dy * 0.08 + (((jitter >>> 16) & 255) / 255 - 0.5) * 0.2,
      };
      // Give each occupied region one plant before drawing a second there.
      // This keeps both graphics tiers from spending the budget in one wood.
      const region = Math.floor(y / 10) * Math.ceil(width / 10) + Math.floor(x / 10);
      const layer = regionCounts.get(region) ?? 0;
      regionCounts.set(region, layer + 1);
      (layers[layer] ??= []).push({
        source, tile, offset,
        frame: flower ? "parkland_bush_wildflowers" : "parkland_bush_wild_shrub",
        scale: flower ? (planted === 0 ? 0.65 : 0.48) + variation * 0.2 : (planted ? 0.74 : 1.05) + variation * 0.33,
      });
      planted++;
    }
  }
  return { trees, accents: layers.flat() };
}

type BloomClimate = Pick<SeasonalPlantClimate, "season" | "flowering">;

/** A few broadleaf trees have bronze tips or blue-green leaves. Keep the
 * climate's tint underneath, including the stronger autumn and winter look. */
export function groveCrownTint(tree: Obstacle, frame: NaturalPropFrame, tint: number, climate?: BloomClimate) {
  if (tree.type !== "tree" || tree.origin === "player" || !climate
    || (climate.season !== "spring" && climate.season !== "summer")) return tint;
  const rank = (Math.imul(tree.x, 73856093) ^ Math.imul(tree.y, 19349663)) >>> 0;
  const red = tint >> 16, green = (tint >> 8) & 255, blue = tint & 255;
  if (frame === "parkland_tree_dogwood" && climate.season === "spring" && rank % 3 !== 0) {
    return (255 << 16) | (Math.round(green * (1 - climate.flowering * 0.32)) << 8) | Math.max(blue, 202);
  }
  if (frame !== "parkland_tree_oak" && frame !== "parkland_tree_birch") return tint;
  if (rank % 5 === 0) return (Math.min(255, red + 32) << 16) | (Math.round(green * 0.68) << 8) | blue;
  if (rank % 5 === 1) return (Math.round(red * 0.73) << 16) | (Math.round(green * 0.86) << 8) | blue;
  return tint;
}

/** Blossom pockets share a colour locally. They open at staggered spring
 * flowering thresholds and leave clipped beds, reeds and player plants alone. */
export function groveBlossomTint(accent: GroveAccent, climate?: BloomClimate) {
  if (climate?.season !== "spring" || !accent.offset || accent.cultivated
    || (accent.frame !== "parkland_bush_wild_shrub" && accent.frame !== "parkland_bush_wildflowers")) return null;
  const { x, y } = accent.source;
  const rank = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) >>> 0;
  if (rank % 5 >= 2 || climate.flowering < 0.24 + ((rank >>> 16) & 255) / 510) return null;
  return ((Math.floor(x / 5) + Math.floor(y / 5)) & 1) ? 0xffa9cd : 0xffedbf;
}
