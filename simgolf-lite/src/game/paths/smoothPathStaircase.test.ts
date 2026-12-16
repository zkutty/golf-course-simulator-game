import { describe, expect, it } from "vitest";
import { authoredPathFixture, continuousPathFixture } from "../testing/continuousPathFixtures";
import { buildContinuousPathPlan, classifyContinuousPathPoint, DEFAULT_TILE_PATH_WIDTH, PATH_RIBBON_WIDTH_FACTOR } from "./continuousPathPlan";
import { buildPathChains } from "./continuousPathTopology";
import { smoothPathStaircases } from "./smoothPathStaircase";

const turns = (points: readonly { x: number; y: number }[]) => {
  let previous: number | undefined, total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-7) continue;
    const heading = Math.atan2(b.y - a.y, b.x - a.x);
    if (previous !== undefined) total += Math.abs(Math.atan2(Math.sin(heading - previous), Math.cos(heading - previous)));
    previous = heading;
  }
  return total;
};
describe("owned legacy staircase smoothing", () => {
  it("straightens repeated staircase wiggles while preserving paid coverage and exact endpoints", () => {
    const course = continuousPathFixture("diagonal"), original = structuredClone(course);
    const coverage = course.tiles.flatMap((t, i) => t === "path" ? [i] : []);
    const old = buildPathChains(course, coverage, PATH_RIBBON_WIDTH_FACTOR, DEFAULT_TILE_PATH_WIDTH);
    expect(turns(old.chains[0].points)).toBeGreaterThan(4);
    const plan = buildContinuousPathPlan(course), points = plan.edges[0].points;
    expect(turns(points)).toBeLessThan(turns(old.chains[0].points) / 2);
    expect(points[0]).toEqual(old.chains[0].points[0]); expect(points.at(-1)).toEqual(old.chains[0].points.at(-1));
    expect(plan.coverage).toEqual(coverage); expect(course).toEqual(original);
    for (const p of points) expect(classifyContinuousPathPoint(plan, p)).toBe("core");
    for (let y = 1.1; y < 8; y += .2) for (let x = 1.1; x < 8; x += .2) {
      if (course.tiles[Math.floor(y) * course.width + Math.floor(x)] !== "path") expect(classifyContinuousPathPoint(plan, { x, y })).toBeNull();
    }
  });
  it.each(["bend", "T", "cross", "corner", "loop"] as const)("retains intentional %s topology and geometry", kind => {
    const course = continuousPathFixture(kind), coverage = course.tiles.flatMap((t, i) => t === "path" ? [i] : []);
    const { chains } = buildPathChains(course, coverage, PATH_RIBBON_WIDTH_FACTOR, DEFAULT_TILE_PATH_WIDTH);
    expect(smoothPathStaircases(chains, course.width, course.height)).toEqual(chains);
  });
  it("preserves authored S-curves and refuses a diagonal shortcut through a missing side cell", () => {
    const course = authoredPathFixture(), coverage = course.tiles.flatMap((t, i) => t === "path" ? [i] : []);
    const { chains } = buildPathChains(course, coverage, PATH_RIBBON_WIDTH_FACTOR, DEFAULT_TILE_PATH_WIDTH);
    expect(smoothPathStaircases(chains, course.width, course.height)).toEqual(chains);
    const corner = continuousPathFixture("empty");
    for (let i = 2; i <= 7; i++) corner.tiles[i * 16 + i] = "path";
    const plan = buildContinuousPathPlan(corner);
    expect(plan.edges).toHaveLength(0); expect(plan.nodes).toHaveLength(6);
    for (let i = 3; i <= 7; i++) expect(classifyContinuousPathPoint(plan, { x: i, y: i })).toBeNull();
  });
});
