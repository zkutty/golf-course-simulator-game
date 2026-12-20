import { describe, expect, it } from "vitest";
import { createNewGame } from "../gen/newGame";
import type { Course } from "../models/types";
import { deriveCourseSceneComposition } from "./courseSceneComposition";
import { buildWoodlandFloor, type WoodlandFloor } from "./woodlandFloor";
import { parklandMineralTrail } from "./parklandMineralTrail";

const seed = 424242;
const starter = createNewGame({
  seed, mode: "sandbox", theme: "parkland", courseName: "Woodland", starterWoodland: true,
}).course;

function stand() {
  const course = structuredClone(starter);
  course.obstacles = [{ type: "tree", x: 88, y: 57 }, { type: "tree", x: 89, y: 57 }];
  return course;
}

function floor(course: Course, quality: "high" | "medium" = "high") {
  return buildWoodlandFloor(course, deriveCourseSceneComposition({ course, seed }), quality);
}

function pixel(data: WoodlandFloor, id: number, x: number, y: number) {
  const index = data.cells.indexOf(id);
  expect(index).toBeGreaterThanOrEqual(0);
  const { x: col, y: row, resolution } = data.regions[index];
  const scale = resolution / (data.stride - 1);
  const offset = ((row + y * scale) * data.width + col + x * scale) * 4;
  return [...data.pixels.subarray(offset, offset + 4)];
}

describe("Parkland woodland floor", () => {
  it("joins crowns in world space with warm, feathered litter and identical sample edges", () => {
    const course = stand();
    const before = structuredClone(course);
    const id = 57 * course.width + 88;
    for (const quality of ["high", "medium"] as const) {
      const data = floor(course, quality)!;
      const n = data.stride - 1;
      for (let y = 0; y <= n; y++) expect(pixel(data, id, n, y)).toEqual(pixel(data, id + 1, 0, y));
      const [r, g, b, alpha] = pixel(data, id, n / 2, n / 2);
      expect(r).toBeGreaterThan(g);
      expect(g).toBeGreaterThan(b);
      expect(alpha).toBeGreaterThan(195);
      expect(data.pixels.some((v, i) => i % 4 === 3 && v > 0 && v < 120)).toBe(true);
      expect(data.pixels.length).toBe(data.width * data.height * 4);
      expect(floor({ ...course, obstacles: [...course.obstacles].reverse() }, quality)).toEqual(data);
    }
    expect(course).toEqual(before);
  });

  it("feathers a continuous moss fringe into meadow at both quality tiers", () => {
    const course = stand();
    const plan = deriveCourseSceneComposition({ course, seed });
    for (const quality of ["high", "medium"] as const) {
      const data = buildWoodlandFloor(course, plan, quality, {
        emerging: 0, full: 1, turning: 0, dormant: 0, bloom: 0, frost: false,
      })!;
      const n = data.stride - 1;
      let greenFringe = 0, warmInterior = 0;
      for (const id of data.cells) {
        for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
          const [r, g, b, a] = pixel(data, id, x, y);
          if (a > 12 && a < 100 && g > r && g > b) greenFringe++;
          if (a > 200 && r > g && g > b) warmInterior++;
        }
        if (data.cells.includes(id + 1) && id % course.width < course.width - 1) {
          for (let y = 0; y <= n; y++) expect(pixel(data, id, n, y)).toEqual(pixel(data, id + 1, 0, y));
        }
        if (data.cells.includes(id + course.width)) {
          for (let x = 0; x <= n; x++) expect(pixel(data, id, x, n)).toEqual(pixel(data, id + course.width, x, 0));
        }
      }
      expect(greenFringe).toBeGreaterThan(20);
      expect(warmInterior).toBeGreaterThan(20);
    }
  });

  it("leaves more visible grass under open native crowns, with unchanged atlas bounds", () => {
    const course = stand();
    for (const tree of course.obstacles) tree.origin = "natural";
    const cover = (data: WoodlandFloor) => data.pixels.reduce((sum, v, i) => sum + (i % 4 === 3 ? v : 0), 0);
    for (const quality of ["high", "medium"] as const) {
      const surface = (ground: "rough" | "deep_rough", seed: number) => {
        for (let y = 54; y <= 60; y++) for (let x = 85; x <= 92; x++) course.tiles[y * course.width + x] = ground;
        return buildWoodlandFloor(course, deriveCourseSceneComposition({ course, seed }), quality)!;
      };
      const meadow = surface("rough", 7);
      const sheltered = surface("deep_rough", 7);
      expect(sheltered.cells).toEqual(meadow.cells);
      expect(sheltered.pixels.length).toBe(meadow.pixels.length);
      expect(cover(sheltered)).toBeGreaterThan(cover(meadow) * 1.25);
      expect(cover(surface("rough", 42))).not.toBe(cover(meadow));
    }
  });

  it("grounds an outcrop once and removes the entire apron when its root is painted", () => {
    const course = stand();
    course.obstacles = [];
    const source = { x: 88, y: 57 };
    const id = source.y * course.width + source.x;
    course.tiles[id - 1] = "path";
    const plan = deriveCourseSceneComposition({ course, seed });
    for (const tier of ["high", "medium"] as const) {
      const read = (count: number) =>
        buildWoodlandFloor(course, plan, tier, undefined, Array(count).fill({ source }));
      const data = read(1)!;
      expect(read(5)).toEqual(data);
      expect(data.cells).not.toContain(id - 1);
      const n = data.stride - 1;
      expect(pixel(data, id, n / 2, n / 2)[3]).toBeGreaterThan(80);
      for (let y = 0; y <= n; y++) {
        expect(pixel(data, id, 0, y)[3]).toBe(0);
        expect(pixel(data, id, n, y)).toEqual(pixel(data, id + 1, 0, y));
      }
      expect(data.pixels.every((v, i, bytes) => v <= bytes[i - i % 4 + 3])).toBe(true);
      course.tiles[id] = "fairway";
      expect(read(5)).toBeNull();
      course.tiles[id] = "rough";
    }
  });

  it("keeps property, play, hazards, player objects and painting out of the floor", () => {
    const course = stand();
    const id = 57 * course.width + 88;
    course.tiles[id - 1] = "path";
    course.tiles[id + 2] = "water";
    course.tiles[id + course.width - 1] = "sand";
    course.tiles[id - course.width - 1] = "fairway";
    course.holes[0].tee = { x: 82, y: 58 };
    course.holes[0].green = { x: 94, y: 58 };
    course.decorations = [{ kind: "bench", x: 88, y: 56, rotation: 0, origin: "player" }];
    course.obstacles.push({ x: 89, y: 56, type: "bush", origin: "player" });
    const data = floor(course)!;
    for (const cell of [id - 1, id + 2, id + course.width - 1, id - course.width - 1,
      id + course.width, id - course.width, id - course.width + 1]) {
      expect(data.cells).not.toContain(cell);
    }
    expect(pixel(data, id, 0, 4)[3]).toBe(0);
    const estate = floor(starter)!;
    for (const asset of starter.property!.assets) {
      for (let y = asset.y; y < asset.y + asset.height; y++) {
        for (let x = asset.x; x < asset.x + asset.width; x++) expect(estate.cells).not.toContain(y * starter.width + x);
      }
    }
  });

  it("drapes sparse mineral faces beyond the apron, joins tile edges, and clears edits", () => {
    const course = stand();
    course.obstacles = [];
    const source = { x: 88, y: 57 };
    for (let y = 50; y <= 64; y++) for (let x = 81; x <= 95; x++) course.tiles[y * course.width + x] = "rough";
    const mineralTrail = parklandMineralTrail(source, 424243, () => true);
    const root = source.y * course.width + source.x;
    for (const tier of ["high", "medium"] as const) {
      const read = () => buildWoodlandFloor(course, deriveCourseSceneComposition({ course, seed }), tier,
        undefined, [{ source, mineralTrail }])!;
      const data = read();
      const distant = data.cells.filter(id => Math.hypot(id % course.width - source.x,
        Math.floor(id / course.width) - source.y) > 3);
      expect(distant.length).toBeGreaterThan(0);
      expect(data.cells.length).toBeLessThan(65);
      const n = data.stride - 1;
      const fine = data.regions.filter(r => r.resolution > n);
      expect(fine.length).toBeGreaterThan(0);
      expect(fine.length).toBeLessThan(data.cells.length);
      const used = new Set<number>();
      for (const region of data.regions) {
        expect(region.x + region.resolution).toBeLessThan(data.width);
        expect(region.y + region.resolution).toBeLessThan(data.height);
        for (let y = 0; y <= region.resolution; y++) for (let x = 0; x <= region.resolution; x++) {
          used.add((region.y + y) * data.width + region.x + x);
        }
      }
      expect(used.size).toBe(data.regions.reduce((sum, r) => sum + (r.resolution + 1) ** 2, 0));
      let visible = 0, grass = 0;
      for (const id of distant) {
        for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
          const [r, g, b, a] = pixel(data, id, x, y);
          if (a > 80 && r > b && g > b) visible++;
          if (!a) grass++;
        }
        if (data.cells.includes(id + 1)) {
          for (let y = 0; y <= n; y++) expect(pixel(data, id, n, y)).toEqual(pixel(data, id + 1, 0, y));
        }
      }
      expect(visible).toBeGreaterThan(4);
      expect(grass).toBeGreaterThan(visible * 5);
      expect(data.pixels.every((v, i, bytes) => v <= bytes[i - i % 4 + 3])).toBe(true);
      const edited = distant[0];
      course.tiles[edited] = "water";
      expect(read().cells).not.toContain(edited);
      course.tiles[edited] = "rough";
      course.tiles[root] = "fairway";
      expect(read()).toBeNull();
      course.tiles[root] = "rough";
    }
  });

  it("changes colour with the canopy and actual frost without changing the covered area", () => {
    const course = stand();
    const plan = deriveCourseSceneComposition({ course, seed });
    const base = { emerging: 0, full: 0, turning: 0, dormant: 0, bloom: 0, frost: false };
    const surface = (change: Partial<typeof base>) => buildWoodlandFloor(course, plan, "high", { ...base, ...change })!;
    const summer = surface({ full: 1 });
    const autumn = surface({ turning: 1 });
    const winter = surface({ dormant: 1 });
    const frost = surface({ dormant: 1, frost: true });
    const channels = (data: WoodlandFloor) => {
      const rgb = [0, 0, 0];
      for (let i = 0; i < data.pixels.length; i += 4) {
        for (let channel = 0; channel < 3; channel++) {
          const value = data.pixels[i + channel];
          if (value > data.pixels[i + 3]) throw new Error("unpremultiplied woodland texel");
          rgb[channel] += value;
        }
      }
      return rgb;
    };
    for (const data of [autumn, winter, frost]) {
      expect(data.cells).toEqual(summer.cells);
      expect(data.pixels.filter((_, i) => i % 4 === 3)).toEqual(summer.pixels.filter((_, i) => i % 4 === 3));
    }
    expect(channels(autumn)[0]).toBeGreaterThan(channels(summer)[0] * 1.5);
    expect(channels(winter)[2]).toBeGreaterThan(channels(autumn)[2] * 1.6);
    expect(channels(frost)[2]).toBeGreaterThan(channels(winter)[2]);
  });

  it("releases the floor on clearing, never creating a pad for a lone or player tree", () => {
    const course = stand();
    expect(floor({ ...course, theme: "links" })).toBeNull();
    course.obstacles[0].origin = "player";
    expect(floor(course)).toBeNull();
    course.obstacles.shift();
    expect(floor(course)).toBeNull();
    course.obstacles = [];
    expect(floor(course)).toBeNull();
  });
});

it("joins an authored stand while keeping conifer litter cooler than turning broadleaf litter", () => {
  const course = stand();
  for (const tree of course.obstacles) tree.origin = "player";
  const plan = deriveCourseSceneComposition({ course, seed });
  const autumn = { emerging: 0, full: 0, turning: 1, dormant: 0, bloom: 0, frost: false };
  const profiles = (pine: boolean) => new Map(course.obstacles.map(o => [o.y * course.width + o.x, pine]));
  const surface = (pine: boolean) => buildWoodlandFloor(course, plan, "high", autumn, [], profiles(pine))!;
  const oak = surface(false), conifer = surface(true);
  expect(oak.cells).toEqual(conifer.cells);
  expect(oak.pixels.filter((_, i) => i % 4 === 3)).toEqual(conifer.pixels.filter((_, i) => i % 4 === 3));
  const reds = (data: WoodlandFloor) => data.pixels.reduce((total, c, i) => total + (i % 4 === 0 ? c : 0), 0);
  expect(reds(oak)).toBeGreaterThan(reds(conifer) * 1.15);
  course.obstacles.pop();
  expect(surface(true)).toBeNull();
});
