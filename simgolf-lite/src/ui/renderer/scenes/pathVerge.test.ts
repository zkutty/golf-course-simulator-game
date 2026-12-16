import { describe, expect, it } from "vitest";
import { buildContinuousPathPlan } from "../../../game/paths/continuousPathPlan";
import type { Terrain } from "../../../game/models/types";
import { DEFAULT_COURSE } from "../../../game/models/defaults";
import { pathPlanting, visitPathVerge } from "./pathVerge";

function fixture(base: Terrain) {
  const width = 30, height = 7, tiles = Array<Terrain>(width * height).fill(base);
  tiles.fill("path", width * 3 + 1, width * 4 - 1);
  const course = { width, height, tiles };
  const plan = buildContinuousPathPlan(course);
  const patches = () => {
    const rows: Parameters<Parameters<typeof visitPathVerge>[2]>[0][] = [];
    visitPathVerge(course, plan, p => rows.push(p));
    return rows;
  };
  return { course, plan, patches };
}

describe("path verge", () => {
  it("places the same irregular patches on each camera rebuild without changing purchased ground", () => {
    const f = fixture("rough"), before = structuredClone({ course: f.course, plan: f.plan });
    const rows = f.patches();
    expect(rows.length).toBeGreaterThan(50);
    expect(rows).toEqual(f.patches());
    expect(f.course).toEqual(before.course);
    expect(f.plan).toEqual(before.plan);
    expect(new Set(rows.map(r => Math.round(r.tip.y * 100))).size).toBeGreaterThan(10);
    expect(rows.every(r => Math.abs(r.tip.y - 3.5) > .3)).toBe(true);
  });
  it("tapers to shorter and sparser ground cover on maintained grass", () => {
    const rough = fixture("rough").patches(), fairway = fixture("fairway").patches();
    expect(fairway.length).toBeGreaterThan(0);
    expect(fairway.length).toBeLessThan(rough.length);
    expect(fairway.every(r => r.mown && Math.abs(r.tip.y - 3.5) < .5)).toBe(true);
    expect(rough.some(r => !r.mown && Math.abs(r.tip.y - 3.5) > .5)).toBe(true);
  });
  it.each(["green", "tee", "sand", "water", "wetland"] as const)("keeps ground accents off %s", terrain => {
    const f = fixture(terrain);
    for (const row of f.patches()) for (const p of [row.tip, row.root, row.left, row.right]) {
      expect(f.course.tiles[Math.floor(p.y) * f.course.width + Math.floor(p.x)]).toBe("path");
    }
    f.course.tiles.fill(terrain);
    expect(f.patches()).toEqual([]);
  });
});

describe("parkland path planting", () => {
  function border(base: Terrain = "rough") {
    const f = fixture(base);
    return { plan: f.plan, course: { ...DEFAULT_COURSE, ...f.course, obstacles: [], decorations: [], buildings: [], estate: undefined } };
  }
  it("keeps seeded drifts in the same places when the season turns", () => {
    const { course, plan } = border();
    const summer = pathPlanting(course, plan, 424242);
    const fall = pathPlanting(course, plan, 424242, "autumn");
    const winter = pathPlanting(course, plan, 424242, "winter");
    expect(summer).toEqual(pathPlanting(course, plan, 424242));
    expect(summer).not.toEqual(pathPlanting(course, plan, 42));
    expect(summer.some(p => p.kind === "flowers")).toBe(true);
    expect(fall.map(p => p.kind)).toEqual(summer.map(p => p.kind === "flowers" ? "leaf_litter" : p.kind));
    expect(winter.some(p => p.kind === "flowers")).toBe(false);
    expect(winter.map(p => [p.x, p.y])).toEqual(summer.map(p => [p.x, p.y]));
    const keys = summer.map(p => Math.floor(p.x * 2) + 2 * course.width * Math.floor(p.y * 2));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("reserves occupied cells and uses bank stones only beside water", () => {
    const { course, plan } = border();
    const row = (y: number) => Math.floor(y) * course.width;
    const plants = pathPlanting(course, plan, 424242);
    expect(plants.some(p => p.kind === "shore_stones")).toBe(false);
    const first = plants[0], x = Math.floor(first.x), y = Math.floor(first.y);
    const covered = { ...course, obstacles: [{ type: "tree" as const, x, y }] };
    expect(pathPlanting(covered, plan, 424242).some(p => Math.floor(p.x) === x && Math.floor(p.y) === y)).toBe(false);
    for (const k of [1, 5]) course.tiles.fill("water", row(k), row(k + 1));
    const bank = pathPlanting(course, buildContinuousPathPlan(course), 424242);
    expect(bank.some(p => p.kind === "shore_stones")).toBe(true);
    expect(bank.every(p => course.tiles[row(p.y) + Math.floor(p.x)] === "rough")).toBe(true);
  });
  it.each(["water", "green", "tee", "fairway", "sand", "wetland"] as const)("does not plant %s", t => {
    const { course, plan } = border(t);
    expect(pathPlanting(course, plan, 424242)).toEqual([]);
  });
});
