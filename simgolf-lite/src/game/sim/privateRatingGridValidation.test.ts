import { afterEach, expect, it, vi } from "vitest";
import { courseForCourseSetup } from "../models/courseSetup";
import type { Course, Terrain } from "../models/types";
import { createReferenceCourse } from "../testing/referenceCourse";
import { normalizeSurfaceCareState } from "../conditions/surfaceCare";
import { __resetHoleScoreCacheForTests, scoreCourseHoles } from "./holes";
import { __privateRatingScoringStateForTests, __resetPrivateRatingScoringForTests, scorePrivateRatingSetup } from "./privateRatingScoring";

afterEach(() => {
  vi.restoreAllMocks();
  __resetHoleScoreCacheForTests();
  __resetPrivateRatingScoringForTests();
});

function fixture(): Course {
  const base = createReferenceCourse();
  return {
    ...base, width: 16, height: 9, yardsPerTile: 10, buildings: [], obstacles: [],
    tiles: new Array<Terrain>(144).fill("fairway"), elevations: new Array<number>(144).fill(0),
    holes: [{ ...base.holes[0], tee: { x: 2, y: 4 }, green: { x: 13, y: 4 }, parMode: "MANUAL", parManual: 4 }],
  };
}

function projected(course: Course): Course {
  return courseForCourseSetup(course, "member", "A");
}

it("validates each grid descriptor exactly once in the built-in rating path", () => {
  const source = fixture();
  source.obstacles = [{ type: "tree", x: 5, y: 4 }];
  const setup = projected(source);
  const expected = scoreCourseHoles(structuredClone(setup), "rating");
  __resetHoleScoreCacheForTests();
  const getDescriptor = Object.getOwnPropertyDescriptor;
  const counts = { terrain: 0, elevation: 0 };
  vi.spyOn(Object, "getOwnPropertyDescriptor").mockImplementation((target, key) => {
    if (target === source.tiles) counts.terrain++;
    if (target === source.elevations) counts.elevation++;
    return getDescriptor(target, key);
  });
  const actual = scorePrivateRatingSetup(source, setup, "rating");
  expect(actual).toStrictEqual(expected);
  expect(counts).toEqual({ terrain: source.tiles.length, elevation: source.elevations.length });
});

it("revalidates mutable arrays and consumes a newly installed accessor with the original receiver", () => {
  const source = fixture();
  scorePrivateRatingSetup(source, projected(source), "rating");
  const consumed = 4 * source.width + 2;
  source.tiles[consumed] = "water";
  source.elevations[consumed] = 2;
  const actual = scorePrivateRatingSetup(source, projected(source), "rating");
  expect(actual).toStrictEqual(scoreCourseHoles(structuredClone(projected(source)), "rating"));
  expect(actual.holes[0].isValid).toBe(false);

  const reads: string[] = [];
  Object.defineProperty(source.tiles, String(consumed), {
    configurable: true, enumerable: true,
    get() { reads.push(this === source.tiles ? "target" : "receiver"); return "sand"; },
  });
  __resetHoleScoreCacheForTests();
  const expected = scoreCourseHoles(projected(source));
  const expectedReads = reads.splice(0);
  __resetHoleScoreCacheForTests();
  const result = scorePrivateRatingSetup(source, projected(source), "rating");
  expect(result).toStrictEqual(expected);
  expect(reads).toStrictEqual(expectedReads);
  expect(__privateRatingScoringStateForTests().owners).toBe(0);
});

for (const [name, edit] of [
  ["negative zero", (course: Course) => { course.elevations[0] = -0; }],
  ["nonfinite elevation", (course: Course) => { course.elevations[0] = Infinity; }],
  ["extra terrain key", (course: Course) => { Object.defineProperty(course.tiles, "extra", { value: "fairway" }); }],
  ["custom array prototype", (course: Course) => { Object.setPrototypeOf(course.tiles, Object.create(Array.prototype)); }],
  ["sparse terrain", (course: Course) => { delete course.tiles[0]; }],
] as const) it(`retains the owner rejection and full result for ${name}`, () => {
  const source = fixture();
  scorePrivateRatingSetup(source, projected(source), "rating");
  edit(source);
  __resetHoleScoreCacheForTests();
  const expected = scoreCourseHoles(projected(source));
  __resetHoleScoreCacheForTests();
  const actual = scorePrivateRatingSetup(source, projected(source), "rating");
  expect(actual).toStrictEqual(expected);
  expect(__privateRatingScoringStateForTests().owners).toBe(0);
});

it("validates separate source and projection grids independently", () => {
  const source = fixture();
  const setup = projected(source);
  setup.tiles = setup.tiles.slice();
  setup.elevations = setup.elevations.slice();
  source.elevations[0] = -0;
  const expected = scoreCourseHoles(structuredClone(setup));
  __resetHoleScoreCacheForTests();
  const actual = scorePrivateRatingSetup(source, setup, "rating");
  expect(actual).toStrictEqual(expected);
  expect(__privateRatingScoringStateForTests().owners).toBe(0);
});

it("does not carry validation across arbitrary scorer callbacks", () => {
  const source = fixture();
  scorePrivateRatingSetup(source, projected(source), "rating");
  const actual = scorePrivateRatingSetup(source, projected(source), (course) => {
    course.tiles[4 * source.width + 2] = "water";
    return scoreCourseHoles(course);
  });
  expect(actual).toStrictEqual(scoreCourseHoles(structuredClone(projected(source))));
  expect(actual.holes[0].isValid).toBe(false);
});

it("revalidates the effective surface projection with tree rough present", () => {
  const course = fixture();
  course.obstacles = [{ type: "tree", x: 5, y: 4 }];
  course.surfaceCare = normalizeSurfaceCareState({ version: 1, cellSize: 8, records: {} }, course);
  const setup = projected(course);
  const expected = scoreCourseHoles(structuredClone(setup), "rating");
  __resetHoleScoreCacheForTests();
  const actual = scorePrivateRatingSetup(course, setup, "rating");
  expect(actual).toStrictEqual(expected);
  expect(actual.holes[0]).not.toHaveProperty("bogeyShotsToGreen");
});
