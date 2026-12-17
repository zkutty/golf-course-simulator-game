import { describe, expect, it } from "vitest";
import type { Course, Point, Terrain } from "../models/types";
import { mulberry32 } from "../../utils/rng";
import { ARCHETYPES } from "./archetypes";
import { createGolferCapabilities } from "./capabilities";
import { buildStrategicGolferRound } from "./m47Round";
import type { ShotIntent } from "./m47Types";
import { rollPersonality } from "./personality";
import { liveCourseSnapshot, resolveLivePlanningShot, resolveLiveShot } from "./livePhysics";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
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
    expect(outcomes).toHaveLength(3);
    expect(outcomes[0].sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
    expect(outcomes[1].sharedOutcome?.collision.kind).toBe("none");
    expect(outcomes[1].lieAfter).toBe("fairway");
    const approach = outcomes[2];
    expect(approach.from).toEqual(outcomes[1].rest);
    expect(approach).toMatchObject({ club: "Chip", lieAfter: "green", penaltyStrokes: 0 });
    expect(approach.sharedOutcome?.collision.kind).toBe("none");
    expect(approach.sharedOutcome?.physicalRest).toEqual(approach.rest);
    expect(approach.greenPutting?.strokes?.at(-1)?.events.at(-1)?.kind).toBe("hole_out");
  });

  it.each([
    { index: 290, from: { x: 25.23363, y: 25.035872 } },
    { index: 417, from: { x: 25.082904, y: 24.996648 } },
  ])("still plays out of the former North $index trunk lie if a ball stops there", ({ index, from }) => {
    const course = northCourse();
    const rng = mulberry32(424242 + index * 131);
    const personality = rollPersonality(Object.values(ARCHETYPES)[index % Object.values(ARCHETYPES).length].personality, rng);
    const capabilities = createGolferCapabilities({ personality, seed: 424242 + index });
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities, modernShotModel: true });
    const args = { course, hole: course.holes[0], snapshot, from, lie: "deep_rough", personality, capabilities, shotNumber: 6 };
    const intent = followUpIntent({ ...args, obstacleRecoveryContext: true, recentOutcomes: [{ from, rest: from }] });
    const escape = resolveLiveShot({ ...args, holeId: "h-2", intent, seed: 731345 });
    expect(movement({ x: 25, y: 25 }, escape.rest)).toBeGreaterThan(.84);
    expect(escape.sharedOutcome?.collision.kind).toBe("none");
    expect(escape.penaltyStrokes).toBe(0);
    expect(escape.rest).toEqual(escape.sharedOutcome?.physicalRest);
  });

  it("uses a legal escape when contact leaves the ball pinned on tee grass", () => {
    const course = northCourse();
    course.yardsPerTile = 3;
    course.tiles.fill("rough");
    course.elevations.fill(0);
    course.holes[0].tee = { x: 6, y: 5 };
    course.holes[0].green = { x: 42, y: 5 };
    course.tiles[5 * course.width + 6] = "tee";
    course.tiles[5 * course.width + 7] = "tee";
    course.obstacles = [{ x: 7, y: 5, type: "tree" }];
    const personality = rollPersonality(ARCHETYPES.casual.personality, mulberry32(6060));
    const capabilities = createGolferCapabilities({ personality, seed: 6060 });
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities, modernShotModel: true });
    const from = { x: 6.795212, y: 5.084273 };
    const args = { course, hole: course.holes[0], snapshot, from, lie: "tee", personality, capabilities, shotNumber: 2 };
    const intent = followUpIntent({ ...args, obstacleRecoveryContext: true, recentOutcomes: [{ from, rest: from }] });
    const escape = resolveLiveShot({ ...args, holeId: course.holes[0].id!, intent, seed: 6060 });
    expect(intent.club).not.toBe("Chip");
    expect(escape.sharedOutcome?.collision.kind).toBe("none");
    expect(escape.penaltyStrokes).toBe(0);
    expect(movement(from, escape.rest)).toBeGreaterThan(.4);
    expect(escape.rest).toEqual(escape.sharedOutcome?.physicalRest);
  });

  it("makes outward physical progress when an interpolated lie starts below the trunk base", () => {
    const course = northCourse();
    course.yardsPerTile = 3;
    course.tiles.fill("rough");
    course.elevations.fill(5);
    course.holes[0].tee = { x: 6, y: 11 };
    course.holes[0].green = { x: 42, y: 11 };
    course.tiles[11 * course.width + 6] = "tee";
    for (let x = 7; x <= 9; x++) course.tiles[11 * course.width + x] = "water";
    for (let y = 0; y < course.height; y++) for (let x = 0; x < course.width; x++) {
      if (x <= 5 || y >= 12) course.elevations[y * course.width + x] = 4;
    }
    course.obstacles = [{ x: 7, y: 11, type: "tree" }];
    const personality = rollPersonality(ARCHETYPES.casual.personality, mulberry32(1251430426));
    const capabilities = createGolferCapabilities({ personality, seed: 1251430426 });
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities, modernShotModel: true });
    const from = { x: 6.966578, y: 11.04106 };
    const args = { course, hole: course.holes[0], snapshot, from, lie: "tee", personality, capabilities, shotNumber: 4 };
    const intent = followUpIntent({ ...args, obstacleRecoveryContext: true, recentOutcomes: [{ from, rest: from }] });
    for (const seed of [731345, 6060, 1251430426]) {
      const escape = resolveLiveShot({ ...args, holeId: "h-2", intent, seed });
      expect(escape.penaltyStrokes).toBe(0);
      expect(movement(course.obstacles[0], escape.rest)).toBeGreaterThan(movement(course.obstacles[0], from) + .025);
      expect(escape.rest).toEqual(escape.sharedOutcome?.physicalRest);
    }
  });

  it("leaves the trunk and finishes without a stationary retry (North 417)", () => {
    const outcomes = publicRound(417).shotOutcomes!;
    const tree = { x: 25, y: 25 };
    // A landing adjustment changes the contact point within the same trunk.
    const at = outcomes.findIndex((shot) => movement(shot.from, tree) < .25);
    expect(at).toBeGreaterThan(0);
    const escape = outcomes[at];
    expect(escape.from).toEqual(outcomes[at - 1].rest);
    expect(outcomes[at - 1].sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
    expect(movement(tree, escape.rest)).toBeGreaterThan(movement(tree, escape.from) + .6);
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

  it("uses a gap between the coarse escape bearings instead of crossing the next trunk", () => {
    const course = westCourse();
    const personality = { skill: .46702675207518046, consistency: .4026383095420897,
      patience: .3719838609173894, spendPropensity: .7289497935492545,
      prefs: { difficulty: -.3494294975325465, scenery: .4336523174121976, price: -.13756456203758716 } };
    const capabilities = createGolferCapabilities({ personality, seed: 3069360231 });
    const weather = { kind: "rain" as const, temperatureF: 54, windMph: 11, rainInches: .11,
      carryMultiplier: .9603, dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1 as const, mode: "directional" as const, speedMph: 11, bearingDegrees: 156 } };
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities, modernShotModel: true, weather });
    let from = { x: 29.886313, y: 25.080582 }, lie = "deep_rough";
    const outcomes: ReturnType<typeof resolveLiveShot>[] = [];
    for (const [index, seed] of [565132004, 1460230260, 696427229].entries()) {
      const args = { course, hole: { ...course.holes[0], tee: from }, snapshot, personality, capabilities,
        from, lie, shotNumber: index + 1, recentOutcomes: outcomes,
        obstacleRecoveryContext: outcomes.at(-1)?.sharedOutcome?.collision.kind === "obstacle" };
      const intent = followUpIntent(args);
      const outcome = resolveLiveShot({ ...args, holeId: "h-2", shotNumber: index + 2, intent, seed });
      expect(outcome.sharedOutcome?.collision.kind).toBe("none");
      expect(outcome.penaltyStrokes).toBe(0);
      expect(movement(outcome.rest, course.holes[0].green!)).toBeLessThan(movement(from, course.holes[0].green!));
      outcomes.push(outcome);
      from = outcome.rest;
      lie = outcome.lieAfter;
      // Recovery is complete on the first putting arrival.
      if (lie === "green") break;
    }
    expect(lie).toBe("green");
    expect(Math.floor(from.x)).toBe(Math.floor(course.holes[0].green!.x));
    expect(Math.floor(from.y)).toBe(Math.floor(course.holes[0].green!.y));
    // A third recovery must still leave the established short putt.
    if (outcomes.length === 3) expect(movement(from, course.holes[0].green!) * course.yardsPerTile).toBeLessThan(5);
  });

  it("chooses a clear return after a blocked drive in deep rough (West 146)", () => {
    const course = westCourse();
    const personality = { skill: .4176650439109654, consistency: .4706601857766509, patience: .437873198511079,
      spendPropensity: .637706989236176, pacePreference: .5896953237242997,
      prefs: { difficulty: -.3356191209610552, scenery: .4695359070878476, price: -.2002810724824667 } };
    const capabilities = createGolferCapabilities({ personality, seed: 861852268 });
    const weather = { kind: "rain" as const, temperatureF: 52, windMph: 11, rainInches: .12,
      carryMultiplier: .9602999999999999, dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1 as const, mode: "directional" as const, speedMph: 11, bearingDegrees: 34 } };
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities, modernShotModel: true, weather });
    // Physical contact at the end of the drive, then the retained shot seeds.
    let from = { x: 29.844756, y: 22.837143 }, lie = "deep_rough";
    const recentOutcomes: ReturnType<typeof resolveLiveShot>[] = [];
    for (const [index, seed] of [3622128920, 1857131156].entries()) {
      const args = { course, hole: { ...course.holes[0], tee: from }, snapshot, capabilities, personality,
        from, lie, recentOutcomes, obstacleRecoveryContext: index === 0, shotNumber: index + 1 };
      const intent = followUpIntent(args);
      const shot = resolveLiveShot({ ...args, intent, seed, holeId: "h-2", shotNumber: index + 2, individualPlayback: true });
      expect(shot.sharedOutcome?.collision.kind).toBe("none");
      expect(shot.penaltyStrokes).toBe(0);
      expect(movement(shot.rest, args.hole.green!)).toBeLessThan(movement(from, args.hole.green!));
      recentOutcomes.push(shot);
      from = shot.rest;
      lie = shot.lieAfter;
    }
    expect(lie).toBe("green");
    expect(recentOutcomes[1].greenPutting?.strokes?.at(-1)?.events.at(-1)?.kind).toBe("hole_out");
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

  it("leaves a playable follow-up lane when the nearest tree exit faces an uphill stall", () => {
    const course = northCourse();
    course.width = 110;
    course.height = 70;
    course.yardsPerTile = 3;
    course.tiles = new Array<Terrain>(course.width * course.height).fill("fairway");
    course.elevations = new Array<number>(course.width * course.height).fill(5);
    course.holes = [{ id: "hole-1", tee: { x: 6, y: 5 }, green: { x: 99, y: 5 }, parMode: "MANUAL", parManual: 5 }];
    // Preserve only the affected bank and grove; the return beyond it is open.
    const rows = [
      ["................", "5556666667777777"],
      ["................", "5556666667777777"],
      ["................", "5556666667777777"],
      ["................", "5555666666777777"],
      ["..........ffffff", "5555666666555555"],
      ["......twwwtffftf", "5555566666555555"],
      ["..........ffffff", "4555556666555555"],
      [".........sssffff", "4455555666555555"],
      [".........sggffff", "4445555566555555"],
      [".........sgsffff", "4444555555555555"],
      ["..........ffffff", "4444455555555555"],
      ["......twwwtffftf", "3444445555555555"],
      ["..........ffffff", "3344444455555555"],
      [".........sssffff", "3333444444544444"],
      [".....w...sggffff", "3333344444544444"],
      [".........sgsffff", "2333334444544444"],
    ];
    const surface: Record<string, Terrain> = { ".": "rough", f: "fairway", t: "tee", w: "water", g: "green", s: "sand" };
    rows.forEach(([terrain, heights], y) => {
      for (let x = 0; x < terrain.length; x++) {
        course.tiles[y * course.width + x] = surface[terrain[x]];
        course.elevations[y * course.width + x] = Number(heights[x]);
      }
    });
    const grove = [
      "..b..t..t..t..t.", ".t..t..t..t..b..", "...t..t..t..t..t",
      "..t..t..t.......", ".t..t..t........", "...t..b..t......",
      "..t..t..t.......", ".t..t..t........", "...t..t.........",
      "..t..t..t.......", ".t..t..t........", "...t..t..t......",
      "..t..b..t.......", ".t..t..t........", "...t..t.........",
    ];
    course.obstacles = [];
    grove.forEach((row, index) => [...row].forEach((cell, x) => {
      if (cell !== ".") course.obstacles.push({ x, y: index + 1, type: cell === "b" ? "bush" : "tree" });
    }));
    const personality = {
      skill: 0.6227877616882325,
      consistency: 0.753556676376611,
      patience: 0.6022410110011697,
      spendPropensity: 0.5384862340241671,
      prefs: {"difficulty": 0.3701377283781767, "scenery": 0.3253069089539349, "price": 0.0407568184286356},
      pacePreference: 0.741039490737021,
    };
    const capabilities = createGolferCapabilities({ personality, seed: 1234652807 });
    const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities, modernShotModel: true });
    let from = { x: 5.767298, y: 2.974114 }, lie = "rough";
    const recentOutcomes: ReturnType<typeof resolveLiveShot>[] = [];
    for (const [index, seed] of [4108451898, 1355827010].entries()) {
      const args = { course, hole: course.holes[0], snapshot, capabilities, personality, from, lie,
        shotNumber: index + 3, obstacleRecoveryContext: index === 0, recentOutcomes: index === 0 ? [{ from, rest: from }] : recentOutcomes };
      const intent = followUpIntent(args);
      const shot = resolveLiveShot({ ...args, holeId: "hole-1", intent, seed });
      expect(shot.penaltyStrokes).toBe(0);
      expect(shot.sharedOutcome?.collision.kind).toBe("none");
      expect(movement(from, shot.rest)).toBeGreaterThan(.4);
      expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
      recentOutcomes.push(shot);
      from = shot.rest;
      lie = shot.lieAfter;
    }
    expect(from.x).toBeGreaterThan(15);
  });

  it("takes a clear return lane after a rough wedge is replayed by a canopy strike", () => {
    const course = normalizeCourseLayouts(createTournamentStandardsCourse());
    course.activePinRotation = "A";
    const personality = { skill: .7070000059530139, consistency: .7300164893642068,
      patience: .5687612158991396, spendPropensity: .5281105272099376,
      prefs: { difficulty: .4562985758855939, scenery: .2555579308234155, price: .014573669191449895 },
      pacePreference: .7573004032298922 };
    const capabilities = createGolferCapabilities({ personality, seed: 2536715185 });
    const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities,
      modernShotModel: true, weather: { kind: "cloudy", temperatureF: 57, windMph: 14, rainInches: 0,
        carryMultiplier: .9825, dispersionMultiplier: 1.084, paceMultiplier: 1,
        environment: { version: 1, mode: "directional", speedMph: 14, bearingDegrees: 223 } } });
    const hole = { ...course.holes[8] };
    const from = { x: 3.486325, y: 29.61021 };
    const args = { course, hole, snapshot, capabilities, personality, from, lie: "rough", shotNumber: 2 };
    const first = resolveLiveShot({ ...args, holeId: hole.id!, shotNumber: 3, seed: 311445969,
      intent: followUpIntent({ ...args, recentOutcomes: [{ from: { x: 6.049786, y: 29.003388 }, rest: from }] }) });
    expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
    expect(first.rest).toEqual(from);
    const retry = { ...args, shotNumber: 3, obstacleRecoveryContext: true, recentOutcomes: [first] };
    const escape = resolveLiveShot({ ...retry, holeId: hole.id!, shotNumber: 4, seed: 805443282,
      intent: followUpIntent(retry) });
    expect(escape.penaltyStrokes).toBe(0);
    expect(escape.sharedOutcome?.collision.kind).toBe("none");
    expect(movement(from, escape.rest)).toBeGreaterThan(.4);
    const returned = { ...args, from: escape.rest, lie: escape.lieAfter, shotNumber: 4,
      recentOutcomes: [first, escape] };
    const next = resolveLiveShot({ ...returned, holeId: hole.id!, shotNumber: 5, seed: 3065084049,
      intent: followUpIntent(returned) });
    expect(next.penaltyStrokes).toBe(0);
    expect(next.sharedOutcome?.collision.kind).toBe("none");
    expect(next.lieAfter).toBe("fairway");
    expect(next.rest).toEqual(next.sharedOutcome?.physicalRest);
  });

  it("finds a clear route after two tee shots strike neighboring trees", () => {
    const course = normalizeCourseLayouts(createTournamentStandardsCourse());
    course.activePinRotation = "A";
    const hole = { ...course.holes[6], tee: { x: 6, y: 23 } };
    const personality = { skill: .8450572847900912, consistency: .62, patience: .48955740765668454,
      spendPropensity: .7191582737863064,
      prefs: { difficulty: -.2976771833561361, scenery: .3594728532899171, price: -.18673190786503258 },
      pacePreference: .6309446228574962 };
    const capabilities = createGolferCapabilities({ personality, seed: 2486382328 });
    const weather = { kind: "clear" as const, temperatureF: 60, windMph: 19, rainInches: 0,
      carryMultiplier: .97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
      environment: { version: 1 as const, mode: "directional" as const, speedMph: 19, bearingDegrees: 273 } };
    const snapshot = liveCourseSnapshot({ course, teeSet: "championship", pinRotation: "A", capabilities, modernShotModel: true, weather });
    const args = { course, hole, holeId: hole.id!, snapshot, capabilities, personality, lie: "tee" };
    const first = resolveLiveShot({ ...args, from: hole.tee!, shotNumber: 1, seed: 2354047458,
      intent: { id: "drive", from: hole.tee!, target: { x: 60, y: 27 }, kind: "positional", club: "5 Iron",
        power: .98, technique: "normal", flightProfile: "standard", style: "straight_run",
        expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [] } });
    expect(first.sharedOutcome?.collision.kind).toBe("obstacle");
    const next = { ...args, from: first.rest, obstacleRecoveryContext: true, recentOutcomes: [first], shotNumber: 1 };
    // Replay the original failed escape so this case continues to exercise
    // the retry even when the first escape planner finds a cleaner lane.
    const failedEscape: ShotIntent = { id: "failed-escape", kind: "recovery", from: first.rest,
      target: { x: 6.785038871015279, y: 23.88166012641021 }, club: "Pitching Wedge", power: .25,
      technique: "normal", flightProfile: "low", style: "straight_run",
      expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [] };
    const second = resolveLiveShot({ ...next, intent: failedEscape, shotNumber: 2, seed: 706282453 });
    expect(second.sharedOutcome?.collision.kind).toBe("obstacle");
    expect(second.rest).toEqual({ x: 6.215004, y: 23.893641 });
    const retry = { ...next, from: second.rest, recentOutcomes: [first, second], shotNumber: 2 };
    const shot = resolveLiveShot({ ...retry, intent: followUpIntent(retry), shotNumber: 3, seed: 741951452 });
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.lieAfter).toBe("fairway");
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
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
