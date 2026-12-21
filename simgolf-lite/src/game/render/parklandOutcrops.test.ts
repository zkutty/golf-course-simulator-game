import { describe, expect, it } from "vitest";
import { createNewGame } from "../gen/newGame";
import type { Course } from "../models/types";
import { deriveCourseSceneComposition } from "./courseSceneComposition";
import { composeArrivalGarden } from "./firstFairwayGarden";
import { deriveGrovePresentation } from "./grovePresentation";
import { parklandOutcrops } from "./parklandOutcrops";

function threeHoles(seed = 424242) {
  const { course } = createNewGame({ mode: "sandbox", theme: "parkland", seed, courseName: "Three", starterWoodland: true });
  for (const [i, y] of [44, 52, 60].entries()) {
    const hole = course.holes[i];
    hole.tee = { x: i === 1 ? 96 : 81, y };
    hole.green = { x: i === 1 ? 81 : 96, y };
    for (let x = 81; x <= 96; x++) course.tiles[y * course.width + x] = "fairway";
  }
  return course;
}

function study(course: Course, seed = 424242) {
  const plan = deriveCourseSceneComposition({ course, seed });
  const { accents } = composeArrivalGarden(course, plan, deriveGrovePresentation(course, plan), 42);
  const groups = parklandOutcrops(course, plan, accents, "high");
  return { plan, accents, groups };
}

function excludedCells(width: number, plan: ReturnType<typeof study>["plan"], accents: ReturnType<typeof study>["accents"]) {
  const { maintainedTerrain, routedCorridor, authoredMarkers, obstacles, buildings } = plan.exclusions;
  const cells = new Set([maintainedTerrain, routedCorridor, authoredMarkers, obstacles, buildings].flatMap(e => e.cells));
  for (const { tile } of accents) cells.add(tile.x + tile.y * width);
  return cells;
}

describe("Parkland meadow outcrops", () => {
  it("keeps complete, spaced groups between routes and at woodland edges within each tier", () => {
    const course = threeHoles();
    const before = structuredClone(course);
    const { plan, accents, groups } = study(course);
    const centers = groups.filter((_, i) => i % 5 === 0).map(a => a.source);
    const glade = (p: { x: number; y: number }) => Math.hypot(p.x - 126, p.y - 58) < 10;
    expect(centers.some(glade)).toBe(true);
    expect(centers.some(p => p.x > 81 && p.x < 96 && (p.y === 48 || p.y === 56))).toBe(true);
    expect(centers.length).toBeGreaterThan(4);
    for (const [i, p] of centers.entries()) {
      expect(centers.slice(i + 1).every(q => Math.hypot(q.x - p.x, q.y - p.y) >= 8)).toBe(true);
    }
    expect(groups.length).toBeLessThanOrEqual(40);
    const medium = parklandOutcrops(course, plan, accents, "medium");
    expect(medium.length).toBeLessThanOrEqual(20);
    expect(medium.length % 5).toBe(0);
    expect(parklandOutcrops(course, plan, accents, "low")).toEqual([]);
    expect(course).toEqual(before);
    before.obstacles.reverse();
    expect(study(before).groups).toEqual(groups);
    const taken = excludedCells(course.width, plan, accents);
    for (const { tile, offset } of groups) {
      expect(taken.has(tile.x + tile.y * course.width)).toBe(false);
      expect(Math.max(Math.abs(offset.x), Math.abs(offset.y))).toBeLessThanOrEqual(.5);
    }
    for (let i = 0; i < groups.length; i += 5) {
      const members = groups.slice(i, i + 5);
      expect(members.filter(a => a.stone).length).toBeGreaterThanOrEqual(1);
      expect(members.filter(a => !a.stone).length).toBeGreaterThanOrEqual(2);
    }
  });

  it("varies silhouettes, planting and spread across seeds while preserving dry, spaced footprints", () => {
    const signatures = new Set<string>();
    const layouts = new Set<string>();
    for (const seed of [7, 42, 1337, 8191, 8675309, 424242, 998877, 123456789]) {
      const course = threeHoles(seed);
      const { groups, plan, accents } = study(course, seed);
      expect(parklandOutcrops(course, plan, accents, "high")).toEqual(groups);
      expect(groups.length % 5).toBe(0);
      expect(groups.length).toBeGreaterThan(0);
      expect(groups.length).toBeLessThanOrEqual(40);
      layouts.add(JSON.stringify(groups));
      const blocked = excludedCells(course.width, plan, accents);
      const centers = groups.filter((_, i) => i % 5 === 0).map(a => a.source);
      for (const [i, center] of centers.entries()) {
        expect(centers.slice(i + 1).every(p => Math.hypot(p.x - center.x, p.y - center.y) >= 8)).toBe(true);
        const members = groups.slice(i * 5, i * 5 + 5);
        signatures.add(members.map(a => `${a.frame}:${(a.scale / members[0].scale).toFixed(2)}`).join("|"));
        for (const { tile, offset, source } of members) {
          const dx = tile.x + offset.x - source.x, dy = tile.y + offset.y - source.y;
          // Every cardinal turn of the composition remains within its checked apron.
          for (const [rx, ry] of [[dx, dy], [-dy, dx], [-dx, -dy], [dy, -dx]]) {
            expect(Math.max(Math.abs(rx), Math.abs(ry))).toBeLessThan(1.5);
            expect(["rough", "deep_rough"]).toContain(course.tiles[(source.y + Math.floor(ry + .5)) * course.width + source.x + Math.floor(rx + .5)]);
          }
          expect(blocked.has(tile.y * course.width + tile.x)).toBe(false);
        }
      }
    }
    expect(layouts.size).toBe(8);
    expect(signatures.size).toBe(5);
  });

  it("mixes solitary granite features with smaller companion stones in sheltered pockets", () => {
    const seed = 99001;
    const { course } = createNewGame({ mode: "sandbox", theme: "parkland", seed, courseName: "Grove", starterWoodland: true });
    const { groups } = study(course, seed);
    const features = groups.filter((_, i) => i % 5 === 0).map((_, i) => groups.slice(i * 5, i * 5 + 5))
      .filter(group => group[0].frame === "parkland_rock_granite" && !group[1].stone);
    expect(features.some(group => group[3].stone && group[3].scale < group[0].scale * .4)).toBe(true);
    expect(features.some(group => group.filter(a => a.stone).length === 1)).toBe(true);
  });

  it("gives up an entire site to a preview, new water or placed decoration", () => {
    const course = threeHoles();
    const { groups, plan, accents } = study(course);
    const { x, y } = groups[0].source;
    expect(parklandOutcrops(course, plan, accents, "high", [{ x, y }]).map(a => a.source)).not.toContainEqual({ x, y });
    course.tiles[y * course.width + x] = "water";
    expect(study(course).groups.map(a => a.tile)).not.toContainEqual({ x, y });
    course.tiles[y * course.width + x] = "rough";
    course.decorations = [{ x, y, kind: "bench", origin: "player", rotation: 0 }];
    expect(study(course).groups.map(a => a.tile)).not.toContainEqual({ x, y });
  });

  it("trails mineral pockets beyond selected groups without spending more sprites or entering protected ground", () => {
    const course = threeHoles(99001);
    const { groups, plan, accents } = study(course, 99001);
    const blocked = excludedCells(course.width, plan, accents);
    const trails = groups.filter(a => a.mineralTrail?.length);
    expect(trails.length).toBeGreaterThan(0);
    expect(trails.some(a => a.mineralTrail!.some(p => Math.hypot(p.x - a.source.x - .5, p.y - a.source.y - .5) > 4))).toBe(true);
    expect(groups.length).toBeLessThanOrEqual(40);
    for (const a of trails) for (const p of a.mineralTrail!) {
      expect(a.mineralTrail!.length).toBeLessThanOrEqual(20);
      for (let y = Math.floor(p.y - p.radius); y <= Math.floor(p.y + p.radius); y++) {
        for (let x = Math.floor(p.x - p.radius); x <= Math.floor(p.x + p.radius); x++) {
          expect(blocked.has(y * course.width + x)).toBe(false);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            expect(["rough", "deep_rough"]).toContain(course.tiles[(y + dy) * course.width + x + dx]);
          }
        }
      }
    }
    const draft = trails[0].mineralTrail!.at(-1)!;
    const preview = { x: Math.floor(draft.x), y: Math.floor(draft.y) };
    const editing = parklandOutcrops(course, plan, accents, "high", [preview]);
    for (const a of editing) for (const p of a.mineralTrail ?? []) {
      expect(Math.abs(Math.floor(p.x) - preview.x) > 2 || Math.abs(Math.floor(p.y) - preview.y) > 2).toBe(true);
    }
  });
});

it("can dress a planted grove while leaving the planted trees and shot routes untouched", () => {
  const course = threeHoles();
  course.obstacles = [{ x: 125, y: 56 }, { x: 125, y: 57 }, { x: 125, y: 58 }]
    .map(point => ({ ...point, type: "tree" as const, origin: "player" as const }));
  const before = structuredClone(course);
  const { groups, plan, accents } = study(course);
  expect(groups.some(a => a.stone && Math.hypot(a.source.x - 125, a.source.y - 57) < 6)).toBe(true);
  const blocked = excludedCells(course.width, plan, accents);
  for (const { tile } of groups) expect(blocked.has(tile.y * course.width + tile.x)).toBe(false);
  expect(course).toEqual(before);
});
