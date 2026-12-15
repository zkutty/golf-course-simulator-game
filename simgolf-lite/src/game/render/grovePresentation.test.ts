import { describe, expect, it } from "vitest";
import { createNewGame } from "../gen/newGame";
import { seasonalVisualState } from "../presentation/seasonalVisualState";
import { seasonalPlantClimate } from "./seasonalPlants";
import { createParklandVisualReferenceCourse } from "../testing/referenceCourse";
import { deriveCourseSceneComposition } from "./courseSceneComposition";
import { deriveGrovePresentation, dressParklandTrees, groveBlossomTint, groveCrownTint, parklandGroveProp, woodlandSeason } from "./grovePresentation";
import { NATURAL_PROP_FRAMES, pickNaturalProp } from "./naturalProps";
import { m19SourceGeometrySignature } from "./m19AuthoredHabitatSource";

describe("source-preserving grove hierarchy", () => {
  it("retains exact authority and one presentation scale per real grove tree", () => {
    const course = createParklandVisualReferenceCourse();
    const before = JSON.stringify(course);
    const signature = m19SourceGeometrySignature(course);
    const plan = deriveCourseSceneComposition({ course, seed: 1202 });
    const result = deriveGrovePresentation(course, plan);
    const sources = new Set(plan.habitatZones.filter((zone) => zone.evidence.kind === "tree_grove")
      .flatMap((zone) => zone.evidence.sourcePoints.map((point) => `${point.x},${point.y}`)));
    expect(result.trees.size).toBeGreaterThan(0);
    expect(new Set(result.trees.keys())).toEqual(sources);
    for (const [id, scale] of result.trees) {
      expect(course.obstacles.filter((item) => item.type === "tree" && `${item.x},${item.y}` === id)).toHaveLength(1);
      expect(scale).toBeGreaterThanOrEqual(1.75);
      expect(scale).toBeLessThanOrEqual(2.05);
    }
    expect(JSON.stringify(course)).toBe(before);
    expect(m19SourceGeometrySignature(course)).toBe(signature);
  });

  it("uses only resident shrubs in source-supported occupied ground, without repeated cells", () => {
    const course = createParklandVisualReferenceCourse();
    const plan = deriveCourseSceneComposition({ course, seed: 1202 });
    const result = deriveGrovePresentation(course, plan);
    expect(result.accents.length).toBeGreaterThan(0);
    expect(result.accents.length).toBeLessThanOrEqual(result.trees.size * 2);
    expect(new Set(result.accents.map(({ tile }) => `${tile.x},${tile.y}`)).size).toBe(result.accents.length);
    for (const accent of result.accents) {
      expect(NATURAL_PROP_FRAMES).toContain(accent.frame);
      expect(accent.frame).toContain("_bush_");
      expect(result.trees.has(`${accent.source.x},${accent.source.y}`)).toBe(true);
      expect(Math.max(Math.abs(accent.tile.x - accent.source.x), Math.abs(accent.tile.y - accent.source.y))).toBeLessThanOrEqual(1);
      expect(course.obstacles.some((item) => item.x === accent.tile.x && item.y === accent.tile.y)).toBe(false);
      expect(plan.habitatZones.some((zone) => zone.evidence.kind === "tree_grove"
        && zone.occupancy.some((tile) => tile.x === accent.tile.x && tile.y === accent.tile.y))).toBe(true);
      const cell = accent.tile.y * course.width + accent.tile.x;
      expect(plan.exclusions.routedCorridor.cells).not.toContain(cell);
      expect(plan.exclusions.authoredMarkers.cells).not.toContain(cell);
    }
    expect(deriveGrovePresentation(structuredClone(course), structuredClone(plan))).toEqual(result);
    expect(deriveGrovePresentation(course, { ...plan, habitatZones: [] })).toEqual({ trees: new Map(), accents: [] });
  });
});

it("uses the native palette by the club without reinterpreting player species or other themes", () => {
  const context = {
    theme: "parkland" as const, runSeed: 424242, obstacle: { x: 105, y: 68, type: "tree" as const },
    terrain: "rough" as const, elevation: 0, nearWater: false, cultivated: true,
  };
  expect(parklandGroveProp(context)).toEqual(pickNaturalProp({ ...context, cultivated: false }));
  expect(parklandGroveProp(context).variant.frame).toBe("parkland_tree_oak");
  const planted = { ...context, obstacle: {
    ...context.obstacle, x: 106, y: 73, origin: "player" as const, plantId: "parkland-oak" as const,
  } };
  expect(parklandGroveProp(planted)).toEqual(pickNaturalProp(planted));
  const links = { ...context, theme: "links" as const };
  expect(parklandGroveProp(links)).toEqual(pickNaturalProp(links));
});

it("limits flowering pockets to spring and preserves authored plants and seasonal colour", () => {
  const { course, world } = createNewGame({ seed: 424242, theme: "parkland", mode: "sandbox", courseName: "Grove" });
  const at = (week: number) => woodlandSeason(seasonalPlantClimate(
    seasonalVisualState({ course, world: { ...world, week }, day: 0 }),
  ))!;
  const spring = at(4), autumn = at(20), winter = at(28);
  expect(at(1).emerging).toBeCloseTo(4 / 7);
  expect(at(1).dormant).toBeCloseTo(3 / 7);
  expect(at(14).full).toBe(1);
  expect(at(17).turning).toBeCloseTo(4 / 7);
  expect(autumn.turning).toBe(1);
  expect(winter.dormant).toBe(1);
  const autumnCrowns = new Set<number>();
  const winterCrowns = new Set<number>();
  const pinks = new Set<number | null>();
  const crowns = new Set<number>();
  const leaf = 0xe5f3de;
  for (let x = 0; x < 50; x++) {
    const tree = { type: "tree" as const, x, y: 9 };
    const shrub = { source: tree, tile: { x, y: 10 }, scale: 1, offset: { x: 0.1, y: 0.1 },
      frame: "parkland_bush_wild_shrub" as const };
    pinks.add(groveBlossomTint(shrub, spring));
    crowns.add(groveCrownTint(tree, "parkland_tree_oak", leaf, spring));
    expect(groveBlossomTint(shrub, autumn)).toBeNull();
    expect(groveBlossomTint({ ...shrub, cultivated: true }, spring)).toBeNull();
    expect(groveBlossomTint({ ...shrub, frame: "parkland_bush_reeds" }, spring)).toBeNull();
    autumnCrowns.add(groveCrownTint(tree, "parkland_tree_oak", leaf, autumn));
    winterCrowns.add(groveCrownTint(tree, "parkland_tree_oak", leaf, winter));
    expect(groveCrownTint({ ...tree, origin: "player" }, "parkland_tree_oak", leaf, autumn)).toBe(leaf);
    expect(groveCrownTint(tree, "parkland_tree_fir", leaf, winter)).toBe(leaf);
    expect(groveCrownTint(tree, "parkland_tree_fir", leaf, { ...winter, frost: true })).not.toBe(leaf);
    expect(groveCrownTint(tree, "parkland_tree_fir", leaf, spring)).toBe(leaf);
    expect(groveCrownTint({ ...tree, origin: "player" }, "parkland_tree_oak", leaf, spring)).toBe(leaf);
  }
  expect(pinks.size).toBe(3);
  expect(pinks.has(null)).toBe(true);
  expect(crowns.size).toBe(3);
  expect(autumnCrowns.size).toBeGreaterThanOrEqual(5);
  expect(winterCrowns.size).toBe(3);
});


it("graduates understory into occasional low fringe pockets while preserving protected ground", () => {
  const { course } = createNewGame({ seed: 424242, theme: "parkland", mode: "sandbox", courseName: "Fringe" });
  course.obstacles = [{ type: "tree", x: 89, y: 57 }];
  for (let y = 54; y <= 60; y++) for (let x = 86; x <= 92; x++) course.tiles[y * course.width + x] = "rough";
  const plan = deriveCourseSceneComposition({ course, seed: 1202 });
  const grove = { trees: new Map<string, number>(), accents: [] };
  const plain = dressParklandTrees(course, { ...plan, exclusions: {
    ...plan.exclusions, routedCorridor: { ...plan.exclusions.routedCorridor, cells: [] },
    authoredMarkers: { ...plan.exclusions.authoredMarkers, cells: [] },
  } }, new Set(), grove);
  const fringe = plain.accents.find(a => Math.max(Math.abs(a.tile.x - 89), Math.abs(a.tile.y - 57)) === 2)!;
  expect(fringe).toBeDefined();
  expect(fringe.frame).toBe("parkland_bush_wildflowers");
  expect(fringe.scale).toBeLessThan(0.6);
  expect(plain.accents.length).toBeLessThanOrEqual(3);
  const blocked = fringe.tile.y * course.width + fringe.tile.x;
  const protectedPlan = { ...plan, exclusions: { ...plan.exclusions,
    routedCorridor: { ...plan.exclusions.routedCorridor, cells: [blocked] },
  } };
  const reserved = new Set([57 * course.width + 88]);
  course.tiles[56 * course.width + 89] = "path";
  course.tiles[58 * course.width + 89] = "fairway";
  const before = structuredClone(course);
  const dressed = dressParklandTrees(course, protectedPlan, reserved, grove);
  expect(dressParklandTrees(course, protectedPlan, reserved, grove)).toEqual(dressed);
  for (const accent of dressed.accents) {
    const cell = accent.tile.y * course.width + accent.tile.x;
    expect(cell).not.toBe(blocked);
    expect(reserved.has(cell)).toBe(false);
    expect(["rough", "deep_rough"]).toContain(course.tiles[cell]);
  }
  expect(course).toEqual(before);
});
