import { isWaterHazard } from "../models/terrainRules";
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

/** Sample the same patch for the canopy and its litter. A three-tile
 * neighbourhood includes loose pairs and the long arms of a wood. The
 * seed shifts broad bands of growth, so adjacent trunks share a character
 * even when they straddle a budget region or a distant wood is cleared. */
export function sampleWoodlandStand(
  course: Course, seed: number, roots: ReadonlySet<number>, { x, y }: Point,
) {
  const { width, height, tiles } = course;
  let nearby = 0, neighbours = 0, deep = 0, shore = false;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const distance = dx * dx + dy * dy;
    if (!distance || distance > 10 || x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
    const id = (y + dy) * width + x + dx;
    const tree = roots.has(id);
    if (tree) nearby++;
    if (distance > 2) continue;
    if (tree) neighbours++;
    if (tiles[id] === "deep_rough") deep++;
    if (isWaterHazard(tiles[id])) shore = true;
  }
  const phase = Math.imul(seed, 0x9e3779b1) * (Math.PI / 0x80000000);
  const growth = .5 + .3 * Math.sin(x * .21 + y * .16 + phase)
    + .2 * Math.cos(y * .34 - x * .12 - phase);
  const density = Math.min(1, .12 * Math.max(0, nearby - 1) + .035 * deep + .36 * growth);
  return { nearby, neighbours, density, shore };
}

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
  const canopy = new Set(sources.map(p => p.y * width + p.x));
  const stands = sources.map((source) => {
    const { x, y } = source;
    const rank = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
    return { source, rank, ...sampleWoodlandStand(course, plan.semanticSeed, canopy, source) };
  });
  // Prefer open rims within each stand, with a stable world-space tie break.
  stands.sort((a, b) => a.neighbours - b.neighbours || a.rank - b.rank
    || a.source.y - b.source.y || a.source.x - b.source.x);
  for (const { source, neighbours, nearby, density, shore, rank } of stands) {
    const { x, y } = source;
    const id = y * width + x;
    if (blocked.has(id) || (course.tiles[id] !== "rough" && course.tiles[id] !== "deep_rough")) continue;
    const sparse = neighbours < 2;
    const variation = ((rank >>> 8) & 255) / 255;
    // Mature crowns sit over sheltered ground. Tips of a branch step down
    // towards the meadow. Keep legacy trees around the club at their old size.
    const native = source.origin === "natural";
    const scale = native ? 1.32 + density * .93 + Math.min(neighbours, 3) * .06
      : sparse ? 2.02 + variation * .33 : 1.57 + variation * .86;
    trees.set(key(source), native && shore ? Math.min(1.55, scale) : scale);
    if (neighbours === RIM.length) continue;
    const light = native && density < .42;
    const pocket = native && nearby > 1 && density > .64 && neighbours < 4;
    const count = light ? 1 : pocket ? 3
      : sparse ? ((rank & 8) ? 3 : 2) : neighbours < 5 && (rank & 16) ? 2 : 1;
    const start = rank % RIM.length;
    let planted = 0;
    for (let step = 0; step < RIM.length && planted < count; step++) {
      const [dx, dy] = RIM[(start + step) % RIM.length];
      // A few low fringe plants sit beyond the main shrub pocket, leaving
      // open bays instead of putting an equally thick collar on every tree.
      const reach = planted === count - 1 && count > 1 && (rank & 32) ? 2 : 1;
      const tile = { x: x + dx * reach, y: y + dy * reach };
      if (reach === 2) {
        const between = (y + dy) * width + x + dx;
        if (blocked.has(between) || occupied.has(between) || (course.tiles[between] !== "rough" && course.tiles[between] !== "deep_rough")) continue;
      }
      if (tile.x < 0 || tile.x >= width || tile.y < 0 || tile.y >= height) continue;
      const cell = tile.y * width + tile.x;
      if (occupied.has(cell) || blocked.has(cell) || (course.tiles[cell] !== "rough" && course.tiles[cell] !== "deep_rough")) continue;
      occupied.add(cell);
      const flower = light || reach === 2 || planted === 2 || (planted === 1 && (rank & 64) !== 0)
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
        scale: flower ? (reach === 2 ? 0.38 : planted === 0 ? 0.65 : 0.48) + variation * 0.2 : (planted ? 0.74 : 1.05) + variation * 0.33,
      });
      planted++;
    }
  }
  return { trees, accents: layers.flat() };
}


/** Share the simulation's continuous two-week handoff across crowns and ground. */
export function woodlandSeason(climate?: SeasonalPlantClimate) {
  if (!climate) return undefined;
  const weight = (phase: SeasonalPlantClimate["foliage"]) =>
    (climate.foliageFrom === phase ? 1 - climate.transitionBlend : 0)
    + (climate.foliageTo === phase ? climate.transitionBlend : 0);
  return {
    emerging: weight("emerging"), full: weight("full"),
    turning: weight("turning"), dormant: weight("dormant"),
    bloom: climate.season === "spring" ? climate.flowering : 0,
    frost: climate.weatherKind === "frost",
  };
}

export type WoodlandSeason = NonNullable<ReturnType<typeof woodlandSeason>>;

const autumnLeaves = [0xff713c, 0xffb75f, 0xf54a3b, 0xe0915a, 0xffcf68] as const;
const winterLeaves = [0xb18e96, 0xc4a49c, 0xb3917b] as const;

function blendTint(base: number, target: number, weight: number) {
  const channel = (shift: number) => Math.round(((base >> shift) & 255) * (1 - weight)
    + ((target >> shift) & 255) * weight);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

/** Broadleaf stands turn at slightly different rates. Evergreen needles
 * keep their colour except for a cool cast in actual frost. */
export function groveCrownTint(tree: Obstacle, frame: NaturalPropFrame, tint: number, season?: WoodlandSeason) {
  if (tree.type !== "tree" || !season) return tint;
  // Never infer a planted species from another biome’s fallback art.
  if (tree.origin === "player") {
    if (tree.plantId === "parkland-white-pine" && frame === "parkland_tree_pine") {
      return blendTint(tint, season.frost ? 0xd0edff : 0x9dd4c5, season.frost ? .59 : .32);
    }
    if (tree.plantId !== "parkland-oak" || frame !== "parkland_tree_oak") return tint;
  }
  const rank = (Math.imul(tree.x, 73856093) ^ Math.imul(tree.y, 19349663)) >>> 0;
  if (frame === "parkland_tree_fir" || frame === "parkland_tree_pine") {
    return season.frost ? blendTint(tint, 0xc0eaff, 0.64) : tint;
  }
  const dogwood = frame === "parkland_tree_dogwood";
  if (!dogwood && frame !== "parkland_tree_oak" && frame !== "parkland_tree_birch") return tint;
  let result = tint;
  if (dogwood && season.bloom > 0) {
    result = blendTint(tint, rank % 3 === 0 ? 0xffedc7 : 0xff87c4, Math.min(1, season.bloom * 1.42));
  } else if (!dogwood) {
    const bronze = rank % 5 === 0;
    if (bronze || rank % 5 === 1) {
      const spring = bronze ? 0xff995f : 0xb6e5e4;
      const summer = bronze ? 0xd4e3a9 : 0x9cc7c7;
      result = blendTint(tint, spring, season.emerging * 0.85);
      result = blendTint(result, summer, season.full * 0.8);
    }
  }
  if (season.turning) {
    const change = Math.min(1, season.turning * (0.84 + ((rank >> 12) & 15) / 50));
    result = blendTint(result, autumnLeaves[rank % autumnLeaves.length], change);
  }
  if (season.dormant) {
    result = blendTint(result, winterLeaves[rank % winterLeaves.length], season.dormant ** 2 * 0.87);
  }
  return result;
}

/** Nearby shrubs share one bloom threshold and colour. Early pockets
 * open during spring's first week. Later groups follow the flowering peak. */
export function groveBlossomTint(accent: GroveAccent, season?: WoodlandSeason) {
  if (!season?.bloom || !accent.offset || accent.cultivated
    || (accent.frame !== "parkland_bush_wild_shrub" && accent.frame !== "parkland_bush_wildflowers")) return null;
  const { x, y } = accent.source;
  const rank = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) >>> 0;
  const threshold = 0.12 + ((rank >>> 16) & 255) / 570;
  if (rank % 5 >= 2 || season.bloom < threshold) return null;
  return ((Math.floor(x / 5) + Math.floor(y / 5)) & 1) ? 0xff9bc9 : 0xffedbf;
}
