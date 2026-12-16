import { describe, expect, it } from "vitest";
import type { Course, Point, Terrain } from "../models/types";
import { mulberry32 } from "../../utils/rng";
import { ARCHETYPES } from "./archetypes";
import { createGolferCapabilities } from "./capabilities";
import { buildStrategicGolferRound } from "./m47Round";
import type { ShotIntent } from "./m47Types";
import { rollPersonality } from "./personality";
import { liveCourseSnapshot, resolveLivePlanningShot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// North-facing crop of Parkland 424242. Preserve the original coordinates
// and the heights and ground cover along the approach and escape lanes.
function northCourse(): Course {
  const width = 48, height = 48;
  const tiles = new Array<Terrain>(width * height).fill("rough");
  const elevations = new Array<number>(width * height).fill(0);
  const surface: Record<string, Terrain> = {
    ".": "rough", d: "deep_rough", f: "fairway", t: "tee", g: "green", w: "water", l: "wetland", s: "sand", a: "waste_area",
  };
  const rows = [
    ["................", "3332111112333333"],
    ["................", "2222111112333333"],
    ["................", "1111111112233333"],
    ["................", "1111111111233333"],
    ["................", "1111111111223333"],
    [".......gd.......", "1111111111122333"],
    [".......fd.d.....", "1111111111112333"],
    [".......fdd......", "1111111111112233"],
    [".....d.fd.d.....", "1111111111111223"],
    ["..dd.ddfd.......", "1111111111111122"],
    ["..dddddfdd......", "1111111111111112"],
    [".dddd.dfd.......", "1111111111111111"],
    ["...dd..f........", "1111111111111111"],
    ["....dd.f........", "1111111111111111"],
    [".......f........", "1111111111111111"],
    [".......f........", "1111111111111122"],
    [".......f........", "1111111111112222"],
    [".......f........", "1111111111112222"],
    [".......f........", "1111111111112222"],
    [".......f........", "1111111111112222"],
    [".......t...d....", "1111111111112222"],
    ["..........ddddd.", "1111111111111222"],
    ["...........d.ddd", "1111111111111222"],
    [".............ddd", "1101111111111222"],
  ];
  rows.forEach(([terrain, heights], y) => {
    for (let x = 0; x < terrain.length; x++) {
      const index = (y + 19) * width + x + 17;
      tiles[index] = surface[terrain[x]];
      elevations[index] = Number(heights[x]);
    }
  });
  return {
    name: "North approach", width, height, tiles, elevations,
    holes: [{ id: "h-2", tee: { x: 24, y: 39 }, green: { x: 24, y: 24 }, parMode: "MANUAL", parManual: 3 }],
    obstacles: [
      { x: 25, y: 42, type: "bush" },
      { x: 19, y: 42, type: "bush" },
      { x: 21, y: 30, type: "tree" },
      { x: 22, y: 28, type: "tree" },
      { x: 20, y: 29, type: "tree" },
      { x: 19, y: 30, type: "tree" },
      { x: 21, y: 31, type: "tree" },
      { x: 23, y: 29, type: "tree" },
      { x: 25, y: 29, type: "tree" },
      { x: 25, y: 27, type: "tree" },
      { x: 25, y: 25, type: "tree" },
      { x: 30, y: 41, type: "tree" },
      { x: 32, y: 41, type: "tree" },
      { x: 28, y: 40, type: "tree" },
    ],
    buildings: [], yardsPerTile: 10, baseGreenFee: 60, condition: .8,
  };
}

function eastCourse(): Course {
  const course = northCourse();
  const east = ({ x, y }: Point) => ({ x: course.width - y, y: x });
  const rotate = <T,>(grid: T[]) => grid.map((_, i) => {
    const x = i % course.width, y = Math.floor(i / course.width);
    return grid[((course.width - x) % course.width) * course.width + y];
  });
  course.tiles = rotate(course.tiles);
  course.elevations = rotate(course.elevations);
  course.obstacles = course.obstacles.map(tree => ({ ...tree, ...east(tree) }));
  course.holes[0].tee = east(course.holes[0].tee!);
  return course;
}

function westCourse(): Course {
  const course = northCourse();
  const west = ({ x, y }: Point) => ({ x: y, y: course.width - x });
  const rotate = <T,>(grid: T[]) => grid.map((_, i) => {
    const x = i % course.width, y = Math.floor(i / course.width);
    return grid[x * course.width + (course.width - y) % course.width];
  });
  course.tiles = rotate(course.tiles);
  course.elevations = rotate(course.elevations);
  course.obstacles = course.obstacles.map(tree => ({ ...tree, ...west(tree) }));
  course.holes[0].tee = west(course.holes[0].tee!);
  return course;
}

const movement = (from: Point, rest: Point) => Math.hypot(rest.x - from.x, rest.y - from.y);

function publicRound(index: number, course = northCourse()) {
  const rng = mulberry32(424242 + index * 131);
  const archetype = Object.values(ARCHETYPES)[index % Object.values(ARCHETYPES).length];
  const personality = rollPersonality(archetype.personality, rng);
  const capabilities = createGolferCapabilities({ personality, seed: 424242 + index });
  return buildStrategicGolferRound({
    course, entry: course.holes[0].tee!, rng, personality, capabilities,
    skipPreRoundPurchases: true,
  });
}

describe("tree escape in public rounds", () => {
  it.each([
    { route: "inward", modernShotModel: true, target: { x: 24.2, y: 25 }, collision: "obstacle" },
    { route: "outward", modernShotModel: true, target: { x: 26.6, y: 25 }, collision: "none" },
    { route: "historical", modernShotModel: false, target: { x: 24.2, y: 25 }, collision: "obstacle" },
  ] as const)("keeps the $route shot outcome when discarding unused planning evidence", ({ modernShotModel, target, collision }) => {
    const course = northCourse();
    const personality = rollPersonality(ARCHETYPES.casual.personality, mulberry32(424242));
    const capabilities = createGolferCapabilities({ seed: 424242, personality });
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities, modernShotModel });
    const from = { x: 25.08, y: 25 };
    const intent: ShotIntent = { id: "tree-probe", kind: "recovery", from, target, club: "Chip", power: .25,
      technique: "normal", flightProfile: "low", expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [] };
    const input = { snapshot, capabilities, holeId: "h-2", shotNumber: 4, from, lie: "deep_rough", seed: 731345, intent };
    const full = resolveLiveShot({ ...input, individualPlayback: false });
    const sample = resolveLivePlanningShot(input);
    expect(full.sharedOutcome?.collision.kind).toBe(collision);
    expect(sample).toMatchObject({ landing: full.landing, rest: full.rest, finalPosition: full.finalPosition,
      lieAfter: full.lieAfter, holed: full.holed, penaltyStrokes: full.penaltyStrokes, seed: full.seed,
      shotSlope: full.shotSlope, ruling: full.ruling, relief: full.relief });
    expect(sample.sharedOutcome?.collision).toEqual(full.sharedOutcome?.collision);
    expect(sample.sharedOutcome!.flight.clearance.length).toBeLessThan(full.sharedOutcome!.flight.clearance.length);
    expect(sample.sharedOutcome?.motion).toBeUndefined();
    if (modernShotModel) expect(full.sharedOutcome?.motion).toBeDefined();
  });

  it("holds the green after the first escape instead of running back into the trunk (North 290)", () => {
    const outcomes = publicRound(290).shotOutcomes!;
    expect(outcomes).toHaveLength(4);
    const approach = outcomes[3];
    expect(approach.from).toEqual(outcomes[2].rest);
    expect(approach).toMatchObject({ club: "Chip", lieAfter: "green", penaltyStrokes: 0 });
    expect(approach.sharedOutcome?.collision.kind).toBe("none");
    expect(approach.sharedOutcome?.physicalRest).toEqual(approach.rest);
    expect(approach.greenPutting?.strokes?.at(-1)?.events.at(-1)?.kind).toBe("hole_out");
  });

  it("still plays out of the former North 290 trunk lie if a ball stops there", () => {
    const course = northCourse();
    const rng = mulberry32(424242 + 290 * 131);
    const personality = rollPersonality(Object.values(ARCHETYPES)[290 % Object.values(ARCHETYPES).length].personality, rng);
    const capabilities = createGolferCapabilities({ personality, seed: 424242 + 290 });
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities, modernShotModel: true });
    const from = { x: 25.23363, y: 25.035872 };
    const args = { course, hole: course.holes[0], snapshot, from, lie: "deep_rough", personality, capabilities, shotNumber: 6 };
    const intent = followUpIntent({ ...args, obstacleRecoveryContext: true, recentOutcomes: [{ from, rest: from }] });
    const escape = resolveLiveShot({ ...args, holeId: "h-2", intent, seed: 731345 });
    expect(movement({ x: 25, y: 25 }, escape.rest)).toBeGreaterThan(.84);
    expect(escape.sharedOutcome?.collision.kind).toBe("none");
    expect(escape.penaltyStrokes).toBe(0);
    expect(escape.rest).toEqual(escape.sharedOutcome?.physicalRest);
  });

  it("leaves the trunk and finishes without a stationary retry (North 417)", () => {
    const from = { x: 25.082904, y: 24.996648 };
    const outcomes = publicRound(417).shotOutcomes!;
    const at = outcomes.findIndex((shot) => movement(shot.from, from) < .00001);
    expect(at).toBeGreaterThan(0);
    const escape = outcomes[at];
    expect(escape.from).toEqual(outcomes[at - 1].rest);
    const tree = { x: 25, y: 25 };
    expect(movement(tree, escape.rest)).toBeGreaterThan(movement(tree, from) + .6);
    expect(outcomes.at(-1)?.greenPutting || outcomes.at(-1)?.holed).toBeTruthy();
    expect(escape.penaltyStrokes).toBe(0);
    expect(escape.ruling).toMatchObject({ status: "in_play", penaltyKind: "none" });
    expect(escape.relief).toMatchObject({ status: "not_required", type: "none" });
    expect(escape.sharedOutcome?.collision.kind).toBe("none");
    expect(escape.rest).toEqual(escape.sharedOutcome?.finalPosition);
    expect(escape.rest).toEqual(escape.sharedOutcome?.physicalRest);
  });

  it("checks dispersed recovery flights before repeating a trunk strike (East 1883)", () => {
    const shots = publicRound(1883, eastCourse()).shotOutcomes!;
    expect(shots[0].sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
    expect(shots.slice(1).every(shot => shot.sharedOutcome?.collision.kind === "none")).toBe(true);
    expect(shots.slice(1).every(shot => movement(shot.from, shot.rest) > .4)).toBe(true);
    expect(shots).toHaveLength(3);
    expect(shots.at(-1)?.greenPutting?.strokes?.at(-1)?.events.at(-1)?.kind).toBe("hole_out");
  });

  it("takes a clear lateral recovery instead of retrying through trunks (West 250)", () => {
    const round = publicRound(250, westCourse());
    const shots = round.shotOutcomes!;
    expect(shots.every(shot => shot.sharedOutcome?.collision.kind === "none")).toBe(true);
    expect(shots.every(shot => shot.penaltyStrokes === 0)).toBe(true);
    expect(round.holeReactions![0].actualScore).toBeLessThanOrEqual(7);
    expect(shots.at(-1)?.greenPutting?.strokes?.at(-1)?.events.at(-1)?.kind).toBe("hole_out");
  });

  it("stays below the branches on the return shot instead of repeating a blocked wedge", () => {
    const course = eastCourse();
    const shots = publicRound(563, course).shotOutcomes!;
    expect(shots[1].sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
    expect(shots[2].lieAfter).toBe("rough");
    expect(shots[3]).toMatchObject({ club: "Chip", lieAfter: "green", penaltyStrokes: 0 });
    expect(shots[3].sharedOutcome?.collision.kind).toBe("none");
    expect(shots[3].greenPutting).toBeDefined();
  });

  it.each(["legacy", "open"] as const)("preserves %s follow-up selection when the prior shot stalls", (mode) => {
    const course = northCourse();
    if (mode === "open") course.obstacles = [];
    const rng = mulberry32(424242 + 290 * 131);
    const personality = rollPersonality(ARCHETYPES.casual.personality, rng);
    const capabilities = createGolferCapabilities({ personality, seed: 424242 + 290 });
    const snapshot = liveCourseSnapshot({
      course, teeSet: "member", pinRotation: "A", capabilities,
      modernShotModel: mode === "open",
    });
    const from = mode === "legacy" ? { x: 25.23363, y: 25.035872 } : { x: 24, y: 35 };
    const args = {
      course, hole: course.holes[0], from, capabilities, personality, snapshot,
      lie: mode === "legacy" ? "deep_rough" : "fairway", shotNumber: 6, obstacleRecoveryContext: true,
    };
    // Both histories have the same strategic progress context; only the
    // realized travel differs enough to qualify as a physical stall.
    const moving = followUpIntent({ ...args, recentOutcomes: [{ from: { x: from.x + .31, y: from.y }, rest: from }] });
    const stalled = followUpIntent({ ...args, recentOutcomes: [{ from, rest: from }] });
    expect(stalled).toEqual(moving);
  });
});
