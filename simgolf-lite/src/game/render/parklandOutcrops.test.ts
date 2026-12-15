import { describe, expect, it } from "vitest";
import { createNewGame } from "../gen/newGame";
import type { Course } from "../models/types";
import { deriveCourseSceneComposition } from "./courseSceneComposition";
import { composeArrivalGarden } from "./firstFairwayGarden";
import { deriveGrovePresentation } from "./grovePresentation";
import { parklandOutcrops } from "./parklandOutcrops";

const seed = 424242;
function threeHoles() {
  const { course } = createNewGame({ mode: "sandbox", theme: "parkland", seed, courseName: "Three", starterWoodland: true });
  for (const [i, y] of [44, 52, 60].entries()) {
    const hole = course.holes[i];
    hole.tee = { x: i === 1 ? 96 : 81, y };
    hole.green = { x: i === 1 ? 81 : 96, y };
    for (let x = 81; x <= 96; x++) course.tiles[y * course.width + x] = "fairway";
  }
  return course;
}

function study(course: Course) {
  const plan = deriveCourseSceneComposition({ course, seed });
  const { accents } = composeArrivalGarden(course, plan, deriveGrovePresentation(course, plan), 42);
  const groups = parklandOutcrops(course, plan, accents, "high");
  return { plan, accents, groups };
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
    const exclusions = plan.exclusions;
    const taken = new Set([exclusions.maintainedTerrain, exclusions.routedCorridor, exclusions.authoredMarkers,
      exclusions.obstacles, exclusions.buildings].flatMap(e => e.cells));
    for (const { tile } of accents) taken.add(tile.x + tile.y * course.width);
    for (const { tile, offset } of groups) {
      expect(taken.has(tile.x + tile.y * course.width)).toBe(false);
      expect(Math.max(Math.abs(offset.x), Math.abs(offset.y))).toBeLessThanOrEqual(.5);
    }
    for (let i = 0; i < groups.length; i += 5) {
      const members = groups.slice(i, i + 5);
      expect(members.filter(a => a.stone).length).toBeGreaterThanOrEqual(2);
      expect(members.filter(a => !a.stone).length).toBeGreaterThanOrEqual(2);
    }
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
});
