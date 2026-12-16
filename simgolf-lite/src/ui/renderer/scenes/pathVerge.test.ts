import { describe, expect, it } from "vitest";
import { buildContinuousPathPlan } from "../../../game/paths/continuousPathPlan";
import type { Terrain } from "../../../game/models/types";
import { visitPathVerge } from "./pathVerge";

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
