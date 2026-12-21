import { describe, expect, it } from "vitest";
import { greenApron, fairwayUnderBank, surroundingFairway, bankExposure, BANK_RAMP_SIZE, parklandBunkerRamp } from "./parklandBankFinish";
import { DEEP_WEAVE_SIZE, buildDeepWeave } from "./parklandMeadowTurf";

describe("connected terrain finishes", () => {
  it("keeps a grass lip, dark undercut and exposed warm sand face on the one shared skirt", () => {
    const ramp = parklandBunkerRamp();
    const pixel = (x: number, y: number) => Array.from(ramp.slice(4 * (BANK_RAMP_SIZE * y + x), 4 * (BANK_RAMP_SIZE * y + x + 1)));
    for (const x of [0, 12, 31]) {
      expect(pixel(x, 0)[1]).toBeGreaterThan(pixel(x, 0)[0]);
      expect(pixel(x, 6)[0]).toBeLessThan(pixel(x, 22)[0] / 2);
      expect(pixel(x, 22)[0]).toBeGreaterThan(pixel(x, 22)[2]);
    }
    expect(pixel(31, 22)[0]).toBeGreaterThan(pixel(0, 22)[0]);
    // The washed toe must meet the light floor, with no dark drawn inner ring.
    for (const x of [0, 12, 31]) {
      expect(pixel(x, 31)[0]).toBeGreaterThanOrEqual(pixel(x, 27)[0]);
      expect(pixel(x, 31)[2]).toBeGreaterThan(140);
    }
    expect(pixel(31, 31).slice(0, 3)).toEqual([243, 229, 189]);
    expect(bankExposure(1, 0)).toBeGreaterThan(bankExposure(-1, 0));
    expect(bankExposure(0, 0)).toBe(.5);
    expect(bankExposure(.8, -.6)).toBeCloseTo(1);
  });
  it("retains the base lie between sparse, directional stems", () => {
    const pixels = buildDeepWeave();
    expect(pixels.length).toBe(DEEP_WEAVE_SIZE ** 2 * 4);
    const alpha = pixels.filter((_, i) => i % 4 === 3);
    expect(alpha.filter(a => a === 0).length).toBeGreaterThan(alpha.length * .7);
    expect(alpha.filter(a => a > 100).length).toBeGreaterThan(500);
    expect(pixels.every((value, i) => value <= pixels[i | 3])).toBe(true);
  });
});

it("carries the surrounding cut beneath a double bank without crossing a surviving rough cell", () => {
  const tiles = Array<string>(16).fill("fairway");
  tiles[5] = tiles[6] = "sand";
  expect(fairwayUnderBank([5,6], tiles, 4)).toBe(4);
  tiles[10] = "rough";
  expect(fairwayUnderBank([5,6], tiles, 4)).toBeUndefined();
  expect(fairwayUnderBank([0], tiles, 4)).toBeUndefined();
});

it("mows to a pond rim while leaving paths and mixed banks intact", () => {
  const tiles = Array<string>(25).fill("fairway");
  tiles[6] = tiles[7] = tiles[11] = tiles[12] = "water";
  const pond = [6, 7, 11, 12];
  expect(fairwayUnderBank(pond, tiles, 5)).toBe(5);
  for (const other of ["path", "sand", "rough", "wetland"]) {
    tiles[13] = other;
    expect(fairwayUnderBank(pond, tiles, 5)).toBeUndefined();
  }
});

it("backs a compact green with its surrounding fairway only on an intact plot", () => {
  const turf = Array(25).fill("fairway"), cut = [6, 7, 11, 12];
  cut.forEach(i => turf[i] = "green");
  expect(surroundingFairway(cut, turf, 5, "green")).toBe(5);
  expect(fairwayUnderBank(cut, turf, 5)).toBeUndefined();
  for (const edge of ["water", "deep_rough", "path", "sand", "tee"]) {
    turf[13] = edge;
    expect(surroundingFairway(cut, turf, 5, "green")).toBeUndefined();
  }
  turf[13] = "fairway";
  turf[7] = "rough";
  expect(surroundingFairway(cut, turf, 5, "green")).toBeUndefined();
});

it("follows separate approach edges without carrying mower stripes across a bank or path", () => {
  const cells = [6, 7, 8, 11, 12, 13, 16, 17, 18];
  for (const border of ["rough", "deep_rough", "sand", "path", "water"]) {
    const tiles = Array(25).fill(border);
    cells.forEach(i => tiles[i] = "green");
    for (const i of [5, 10, 15, 20, 21, 22, 23]) tiles[i] = "fairway";
    const before = [...tiles];
    const apron = greenApron(cells, tiles, 5);
    expect(apron.map(a => a.anchor)).toEqual([undefined, undefined, undefined, 10, undefined, undefined, 15, 22, undefined]);
    expect(tiles).toEqual(before);
    tiles[12] = "path";
    expect(greenApron(cells, tiles, 5)).toEqual([]);
  }
  expect(greenApron([0, 1, 4, 5], ["green", "green", "rough", "fairway", "green", "green"], 4)
    .every(a => a.anchor === undefined)).toBe(true);
});
