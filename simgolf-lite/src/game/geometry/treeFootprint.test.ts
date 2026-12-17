import { describe, expect, it } from "vitest";
import { onTreeRough, treeBeds, treeCareTiles, treeFloorBeds } from "./treeFootprint";

const tree = { x: 2, y: 2, type: "tree" };
const make = () => ({ width: 5, height: 5, tiles: Array<string>(25).fill("fairway"), obstacles: [tree] });

describe("fairway tree ground", () => {
  it("shares the contour with ball contact and accounts for only one tile", () => {
    const c = make();
    expect(treeCareTiles(c).filter(t => t === "rough")).toHaveLength(1);
    expect(c.tiles[12]).toBe("fairway");
    expect(onTreeRough(c, tree)).toBe(true);
    for (const { x, y } of treeBeds(c).get(12)!.ring) {
      const at = (s: number) => onTreeRough(c, { x: 2+(x-2.5)*s, y: 2+(y-2.5)*s });
      expect(at(.999)).toBe(true);
      expect(at(1.001)).toBe(false);
    }
    expect(onTreeRough(c, { x: 3, y: 2 })).toBe(false);
    expect(treeBeds(c)).toBe(treeBeds({ ...c }));
    expect(treeCareTiles(c)).toBe(treeCareTiles({ ...c }));
    expect(treeCareTiles({ ...c, obstacles: [] })).toBe(c.tiles);
    expect(treeBeds({ ...c, tiles: c.tiles.map(() => "path") }).size).toBe(0);
  });
  it("joins adjacent trunks and preserves the gap between separated trees", () => {
    for (const dy of [0, 1]) {
      const c = make();
      c.obstacles.push({ ...tree, x: 3, y: 2 + dy });
      for (let i=0; i<=40; i++) expect(onTreeRough(c, { x: 2+i/40, y: 2+dy*i/40 })).toBe(true);
      expect(treeBeds(c).get(12)).toEqual(treeBeds({ ...c, obstacles: [...c.obstacles].reverse() }).get(12));
    }
    const c = make();
    c.obstacles.push({ ...tree, x: 4 });
    expect(onTreeRough(c, { x: 3, y: 2 })).toBe(false);
  });
  it("keeps a grass bridge across diagonal pairs without taking the next playable center", () => {
    const c = make();
    c.obstacles.push({ ...tree, x: 3, y: 3 });
    for (const offset of [-.26, 0, .26]) {
      expect(onTreeRough(c, { x: 2.5 + offset, y: 2.5 - offset })).toBe(true);
    }
    expect(onTreeRough(c, { x: 3, y: 2 })).toBe(false);
    expect(onTreeRough(c, { x: 2, y: 3 })).toBe(false);
    const tiles = [...c.tiles];
    tiles[13] = "water";
    const bank = { ...c, tiles };
    expect(onTreeRough(bank, { x: 2.6, y: 2.4 })).toBe(false);
    expect(treeBeds(bank).get(12)!.ring.every(p => p.x <= 3)).toBe(true);
  });
  it("joins the first trunk on rough without treating an entire forest as fairway beds", () => {
    const c = make();
    c.tiles[13] = c.tiles[14] = "rough";
    c.obstacles.push({ ...tree, x: 3 }, { ...tree, x: 4 });
    expect([...treeBeds(c).keys()]).toEqual([12]);
    expect([...treeFloorBeds(c).keys()]).toEqual([12, 13]);
    expect(treeCareTiles(c).filter(t => t === "rough")).toHaveLength(3);
    expect(treeFloorBeds({ ...c, obstacles: c.obstacles.slice(1) }).size).toBe(0);
  });
  it("clips the whole contour to playable ground and ignores other props", () => {
    for (const t of ["path","sand","green","tee","water","wetland","deep_rough","waste_area"]) {
      const c = make();
      c.tiles[13] = t;
      expect(treeBeds(c).get(12)!.ring.every(p => p.x <= 3)).toBe(true);
      expect(onTreeRough(c, { x: 2.55, y: 2 })).toBe(false);
      expect(treeCareTiles(c)[13]).toBe(t);
    }
    const c = make();
    expect(treeCareTiles({ ...c, obstacles: [{ ...tree, type: "rock" }] })).toBe(c.tiles);
  });
  it("joins smaller shrub beds and restores a surviving neighbor after removal", () => {
    const c = make();
    const shrub = { ...tree, type: "bush" };
    const single = { ...c, obstacles: [shrub] };
    expect(treeBeds(single).get(12)?.shrub).toBe(true);
    expect(treeCareTiles(single)[12]).toBe("rough");
    expect(onTreeRough(single, shrub)).toBe(true);
    expect(onTreeRough(single, { x: 2.56, y: 2 })).toBe(false);
    const joined = { ...c, obstacles: [shrub, { ...tree, x: 3 }] };
    expect(onTreeRough(joined, { x: 2.56, y: 2 })).toBe(true);
    expect(treeCareTiles(joined)[13]).toBe("rough");
    expect(treeCareTiles(single)[13]).toBe("fairway");
  });
});
