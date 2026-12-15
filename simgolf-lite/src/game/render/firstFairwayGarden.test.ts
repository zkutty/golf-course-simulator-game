import { describe, expect, it } from "vitest";
import { createNewGame } from "../gen/newGame";
import { buildingFootprintSet } from "../models/buildings";
import type { Course, Point } from "../models/types";
import { deriveCourseSceneComposition } from "./courseSceneComposition";
import { composeArrivalGarden } from "./firstFairwayGarden";
import { deriveGrovePresentation } from "./grovePresentation";
import { HABITAT_COMPOSITION_CAPS } from "./habitatComposition";
import { NATURAL_PROP_FRAMES } from "./naturalProps";

const seed = 424242;
const { course } = createNewGame({
  mode: "sandbox", theme: "parkland", seed, courseName: "First Fairway", starterWoodland: true,
  experienceProfile: "classic", economicPressure: "balanced",
});

function garden(input: Course) {
  const plan = deriveCourseSceneComposition({ course: input, seed });
  const grove = deriveGrovePresentation(input, plan);
  return { plan, grove, result: composeArrivalGarden(input, plan, grove) };
}

describe("First Fairway arrival garden", () => {
  it("frames the actual entrance, preserves every asset and uses only resident, low plantings", () => {
    const before = structuredClone(course);
    const { result } = garden(course);
    const cell = (p: Point) => p.y * course.width + p.x;
    const reserved = buildingFootprintSet(course);
    for (const asset of course.property!.assets) {
      for (let y = asset.y; y < asset.y + asset.height; y++) {
        for (let x = asset.x; x < asset.x + asset.width; x++) reserved.add(cell({ x, y }));
      }
      for (const p of [...asset.route?.points ?? [], ...asset.pedestrianRoute?.points ?? []]) reserved.add(cell(p));
    }
    for (const p of course.obstacles) reserved.add(cell(p));
    const cells = result.accents.map((a) => cell(a.tile));
    expect(new Set(cells).size).toBe(cells.length);
    expect(cells.some((id) => reserved.has(id))).toBe(false);
    expect(result.accents.every((a) => NATURAL_PROP_FRAMES.includes(a.frame) && a.frame.includes("_bush_"))).toBe(true);
    expect(result.accents.filter(a => a.cultivated).length).toBeLessThanOrEqual(26);
    expect(result.accents.length).toBeLessThanOrEqual(HABITAT_COMPOSITION_CAPS.high);
    expect(cells).toContain(cell({ x: 108, y: 71 }));
    expect(cells).toContain(cell({ x: 110, y: 71 }));
    expect(result.trees.get("105,68")).toBe(2.36);
    expect(course.obstacles).toContainEqual({ x: 105, y: 68, type: "tree" });
    expect(course).toEqual(before);
    expect(garden(before).result).toEqual(result);
  });

  it("yields to live edits and routed play without persisting a decorative obstacle", () => {
    const edited = structuredClone(course);
    edited.tiles[71 * edited.width + 108] = "fairway";
    edited.decorations = [{ kind: "bench", origin: "player", rotation: 0, x: 113, y: 75 }];
    edited.obstacles.push({ type: "tree", origin: "player", x: 113, y: 74 });
    edited.holes[0].tee = { x: 104, y: 67 };
    edited.holes[0].green = { x: 108, y: 67 };
    const { plan, result } = garden(edited);
    const blocked = new Set([...plan.exclusions.routedCorridor.cells, ...plan.exclusions.authoredMarkers.cells,
      ...plan.exclusions.maintainedTerrain.cells, 75 * edited.width + 113, 74 * edited.width + 113]);
    expect(result.accents.some(({ tile }) => blocked.has(tile.y * edited.width + tile.x))).toBe(false);
    expect(garden(course).result.accents).toContainEqual(expect.objectContaining({ tile: { x: 113, y: 75 } }));
  });

  it("retains the prior plan outside Parkland or when a starter arrival is absent", () => {
    const { plan, grove } = garden(course);
    expect(composeArrivalGarden({ ...course, theme: "links" }, plan, grove)).toBe(grove);
    expect(composeArrivalGarden({ ...course, property: undefined }, plan, grove)).toBe(grove);
    expect(composeArrivalGarden({ ...course, buildings: [] }, plan, grove)).toBe(grove);
  });
});

it("places low accents beyond a painted fairway and yields when the path extends", () => {
  const edited = structuredClone(course);
  for (let x=82; x<=94; x++) for (let y=56; y<=58; y++) edited.tiles[y*edited.width+x] = "fairway";
  const { plan, result } = garden(edited);
  const drift = result.accents.find(a => a.source.x >= 82 && a.source.x <= 94 && a.source.y >= 56 && a.source.y <= 58);
  expect(drift).toBeDefined();
  const at = drift!.tile.y * edited.width + drift!.tile.x;
  expect(plan.exclusions.maintainedTerrain.cells).not.toContain(at);
  edited.tiles[at] = "path";
  expect(garden(edited).result.accents.some(a => a.tile.y * edited.width + a.tile.x === at)).toBe(false);
});

describe("Parkland woodland in the ordinary starter estate", () => {
  it("varies mature canopies while limiting all extra foliage to real tree edges", () => {
    const { result, plan } = garden(course);
    const native = course.obstacles.filter(o => o.type === "tree");
    const cell = (p: Point) => p.y * course.width + p.x;
    const trees = new Set(native.map(cell));
    const rim = result.accents.filter(a => !a.cultivated);
    expect(result.trees.size).toBe(native.length);
    expect(Math.max(...result.trees.values()) - Math.min(...result.trees.values())).toBeGreaterThan(0.65);
    expect(rim.some(a => a.scale > 1.2)).toBe(true);
    expect(rim.some(a => a.scale < 0.65)).toBe(true);
    const blocked = new Set([...plan.exclusions.routedCorridor.cells, ...plan.exclusions.authoredMarkers.cells,
      ...plan.exclusions.maintainedTerrain.cells, ...course.obstacles.map(cell)]);
    for (const { source, tile, offset, frame, scale } of rim) {
      expect(Math.max(Math.abs(offset!.x), Math.abs(offset!.y))).toBeLessThan(0.2);
      expect(trees.has(cell(source))).toBe(true);
      const reach = Math.max(Math.abs(source.x - tile.x), Math.abs(source.y - tile.y));
      if (reach === 2) {
        // Only the small, outer flowering sprays can cross a second tile.
        // The full stretch from trunk to spray must be open meadow.
        expect(frame).toBe("parkland_bush_wildflowers");
        expect(scale).toBeLessThanOrEqual(.58 + Number.EPSILON);
        const between = { x: (source.x + tile.x) / 2, y: (source.y + tile.y) / 2 };
        expect(Number.isInteger(between.x) && Number.isInteger(between.y)).toBe(true);
        expect(blocked.has(cell(between))).toBe(false);
        expect(["rough", "deep_rough"]).toContain(course.tiles[cell(between)]);
      } else expect(reach).toBe(1);
      expect(blocked.has(cell(tile))).toBe(false);
      expect(["rough", "deep_rough"]).toContain(course.tiles[cell(tile)]);
    }
    // On the medium prefix the clubhouse and distant native stands should
    // all retain edges even as new starter stands compete for the budget.
    const medium = result.accents.slice(0, HABITAT_COMPOSITION_CAPS.medium).filter(a => !a.cultivated);
    for (const [x, y] of [[105, 68], [54, 26], [165, 104], [112, 26]]) {
      expect(medium.some(({ source }) => Math.hypot(source.x - x, source.y - y) < 5)).toBe(true);
    }
    const reversed = structuredClone(course);
    reversed.obstacles.reverse();
    expect(garden(reversed).result).toEqual(result);
  });

  it("grounds an isolated tree, yields to a new path and clears its whole understory on removal", () => {
    const edited = structuredClone(course);
    const anchor = { x: 88, y: 57 };
    edited.obstacles = [{ ...anchor, type: "tree" }];
    const { grove, result } = garden(edited);
    expect(grove.trees.size).toBe(0);
    expect(result.trees.get("88,57")).toBeGreaterThan(2);
    const rim = result.accents.filter(a => !a.cultivated);
    expect(rim).toHaveLength(3);
    const tile = rim[0].tile;
    edited.tiles[tile.y * edited.width + tile.x] = "path";
    expect(garden(edited).result.accents.map(a => a.tile)).not.toContainEqual(tile);
    edited.obstacles = [];
    const cleared = garden(edited).result;
    expect(cleared.trees.size).toBe(0);
    expect(cleared.accents.some(a => !a.cultivated)).toBe(false);
  });
});
