import { expect, it, vi } from "vitest";
import * as physics from "./livePhysics";
import type { Course } from "../models/types";
import { createGolferCapabilities } from "./capabilities";
import type { LiveShotOutcome, ShotIntent } from "./m47Types";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import * as landing from "../sim/shots/landingPenalty";
import * as water from "../sim/shots/waterCarry";
import { followUpIntent, generateRecoveryCandidates } from "./strategicOptions";

const cases = [
  { name: "casual", seed: 3561289931,
    personality: { skill: .45577884693630044, consistency: .414180131200701, patience: .4547076437063515,
      spendPropensity: .6101429141033441, prefs: { difficulty: -.3011961836367846, scenery: .3714965326804668,
        price: -.20089114787988366 }, pacePreference: .4858147544972599 },
    from: { x: 91.892101, y: 42.913193 }, lie: "rough",
    target: { x: 86.83304592140522, y: 46.27845900100579 } },
  { name: "senior", seed: 754906331,
    personality: { skill: .523171788873151, consistency: .6007018040399998, patience: .8025223194155842,
      spendPropensity: .49712171142455197, prefs: { difficulty: -.20910575708840043, scenery: .6427943101152778,
        price: -.0658703468972817 }, pacePreference: .47615903858095415 },
    from: { x: 91.827784, y: 43.235397 }, lie: "deep_rough",
    target: { x: 86.8410636868641, y: 46.29101301116418 } },
];
const personality = cases[0].personality;
const capabilities = createGolferCapabilities({ personality, seed: cases[0].seed });
function fixture(offset = { x: 0, y: 0 }) {
  const course: Course = { name: "Wooded hole-nine return", width: 220, height: 140, yardsPerTile: 10,
    tiles: new Array(220 * 140).fill("rough"), elevations: new Array(220 * 140).fill(1),
    holes: [{ id: "wooded-return", tee: { x: 108, y: 46 }, green: { x: 86, y: 46 }, parMode: "MANUAL", parManual: 3 }],
    obstacles: [
      { x: 94, y: 50, type: "bush" }, { x: 82, y: 48, type: "bush" }, { x: 92, y: 36, type: "bush" },
      { x: 89, y: 43, type: "tree", origin: "natural" }, { x: 88, y: 42, type: "tree", origin: "natural" },
      { x: 91, y: 43, type: "tree", origin: "natural" }, { x: 88, y: 44, type: "tree", origin: "natural" },
    ],
    buildings: [], baseGreenFee: 60, condition: .75 };
  for (const [x, y] of [[88, 41], [87, 42], [88, 42], [89, 42], [88, 43], [89, 43], [90, 43],
    [91, 43], [92, 43], [88, 44], [89, 44], [90, 44], [88, 45]]) course.tiles[y * course.width + x] = "deep_rough";
  for (let x = 88; x <= 106; x++) course.tiles[46 * course.width + x] = "fairway";
  course.tiles[46 * course.width + 108] = "tee";
  course.tiles[46 * course.width + 86] = "green";
  const elevations = [
    "221111122222222222211",
    "211111111112222222111",
    "211111111111111222111",
    "111111111111111122111",
    "111000001111111111111",
    "111000000111111111111",
    "111000000111111111111",
    "111100001111111111111",
    "111111111111111111111",
    "111111111111111111112",
    "111111111111111111112",
    "111111111111111111112",
    "111111111111111111112"
  ];
  elevations.forEach((row, j) => [...row].forEach((height, i) => {
    course.elevations[(37 + j) * course.width + 80 + i] = Number(height);
  }));
  if (offset.x || offset.y) {
    const tiles = [...course.tiles], elevations = [...course.elevations];
    course.tiles.fill("rough"); course.elevations.fill(1);
    for (let y = 0; y < course.height - offset.y; y++) for (let x = 0; x < course.width - offset.x; x++) {
      course.tiles[(y + offset.y) * course.width + x + offset.x] = tiles[y * course.width + x];
      course.elevations[(y + offset.y) * course.width + x + offset.x] = elevations[y * course.width + x];
    }
    for (const obstacle of course.obstacles) { obstacle.x += offset.x; obstacle.y += offset.y; }
    const hole = course.holes[0];
    hole.tee = { x: hole.tee!.x + offset.x, y: hole.tee!.y + offset.y };
    hole.green = { x: hole.green!.x + offset.x, y: hole.green!.y + offset.y };
  }
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
  return { course, hole: course.holes[0], snapshot, personality, capabilities };
}

it.each(cases.flatMap(entry => [
  { ...entry, offset: { x: 0, y: 0 } },
  { ...entry, name: `${entry.name} on translated terrain`, offset: { x: 17, y: 9 } },
]))("uses nearby turf for a clear low $name departure before repeating heavy-rough chips", entry => {
  const args = fixture(entry.offset);
  const shift = (point: { x: number; y: number }) => ({ x: point.x + entry.offset.x, y: point.y + entry.offset.y });
  const from = shift(entry.from);
  const capabilities = createGolferCapabilities({ personality: entry.personality, seed: entry.seed });
  const snapshot = liveCourseSnapshot({ course: args.course, capabilities, teeSet: "member", pinRotation: "A",
    modernShotModel: true, weather: args.snapshot.weather });
  const previous = { from: { x: 95, y: 42 }, rest: from, lieAfter: entry.lie,
    club: "Pitching Wedge", penaltyStrokes: 0, sharedOutcome: { collision: { kind: "obstacle", obstacleType: "tree" } } } as LiveShotOutcome;
  const input = { ...args, personality: entry.personality, capabilities, snapshot, from,
    lie: entry.lie, shotNumber: 2, recentOutcomes: [previous] };
  const selected = followUpIntent(input);
  expect(selected.facts).toContainEqual({ code: "context", detail: "escape:tree-exit-lie; independent-strikes:80" });
  expect(followUpIntent(input)).toEqual(selected);
  const changedHistoricalSeed = { ...previous, seed: 123 };
  expect(followUpIntent({ ...input, recentOutcomes: [changedHistoricalSeed] })).toEqual(selected);
  // The former full low punch already escaped the wood, but repeatedly
  // stopped on the inside of the heavy-grass boundary.
  const former: ShotIntent = { ...selected, target: shift(entry.target), power: 1.15,
    flightProfile: "low", technique: "punch", style: "punch" };
  const trials = (intent: ShotIntent) => Array.from({ length: 256 }, (_, index) => resolveLiveShot({
    ...input, intent, holeId: args.hole.id!, shotNumber: 3,
    seed: (0x17aa01ff + Math.imul(index, 0x9e3779b9)) >>> 0,
  }));
  const before = trials(former), after = trials(selected);
  const heavy = (shots: LiveShotOutcome[]) => shots.filter(shot => shot.lieAfter === "deep_rough").length;
  const leave = (shots: LiveShotOutcome[]) => shots.reduce((sum, shot) =>
    sum + Math.hypot(shot.rest.x - args.hole.green!.x, shot.rest.y - args.hole.green!.y), 0) / shots.length;
  expect(heavy(after)).toBeLessThan(heavy(before) / 3);
  expect(leave(after)).toBeLessThan(leave(before) + .3);
  for (const shot of after) {
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
  }
  // A separate pair of strike streams checks whether the better lie also
  // helps the following approach rather than just changing the terrain label.
  const pairs = (intent: ShotIntent) => Array.from({ length: 64 }, (_, index) => {
    const first = resolveLiveShot({ ...input, holeId: args.hole.id!, intent, shotNumber: 3,
      seed: (0x897be312 + Math.imul(index, 0x9e3779b9)) >>> 0 });
    const next = { ...input, from: first.rest, lie: first.lieAfter, shotNumber: 3,
      recentOutcomes: [previous, first], obstacleRecoveryContext: false };
    return resolveLiveShot({ ...next, holeId: args.hole.id!, intent: followUpIntent(next), shotNumber: 4,
      seed: (0x42593dce + Math.imul(index, 0x73f2ad23)) >>> 0 });
  });
  const beforePair = pairs(former), afterPair = pairs(selected);
  const greens = (shots: LiveShotOutcome[]) => shots.filter(shot => shot.holed || shot.lieAfter === "green").length;
  expect(greens(afterPair)).toBeGreaterThanOrEqual(greens(beforePair));
  expect(leave(afterPair)).toBeLessThanOrEqual(leave(beforePair) + .05);
});

it("opens a return line for a partial escape instead of chipping twice under the same trees", () => {
  const { course, hole, snapshot } = fixture();
  const personality = { skill: .8031251667812467, consistency: .7822951108776033, patience: .520588299818337,
    spendPropensity: .5378147784806788, prefs: { difficulty: .34197679605334996, scenery: .3120511176437139,
      price: .10135813003405929 }, pacePreference: .6769473272562027 };
  const capabilities = createGolferCapabilities({ personality, seed: 2580811643 });
  const from = { x: 91.700086, y: 42.478711 };
  const previous = { from: hole.tee, rest: from, lieAfter: "rough", club: "Driver", penaltyStrokes: 0,
    sharedOutcome: { collision: { kind: "obstacle", obstacleType: "tree" } } } as LiveShotOutcome;
  const input = { course, hole: { ...hole, tee: from }, from, lie: "rough", snapshot, personality, capabilities,
    shotNumber: 1, obstacleRecoveryContext: true, recentOutcomes: [previous] };
  const selected = followUpIntent(input);
  expect(selected.facts.at(-1)?.detail).toContain("tree-exit-lie");
  expect(selected.power).toBeLessThan(1.08);
  expect(selected.club).toBe("Chip");
  const changedHistoricalSeed = { ...previous, seed: 123 };
  expect(followUpIntent({ ...input, recentOutcomes: [changedHistoricalSeed] })).toEqual(selected);
  const oldLine = { ...selected, target: { x: 89.72584775759307, y: 42.798685002409606 },
    previewSeed: undefined, previewLanding: undefined, previewRest: undefined };
  const play = (intent: ShotIntent) => Array.from({ length: 24 }, (_, i) => {
    const exit = resolveLiveShot({ ...input, intent, holeId: hole.id!, shotNumber: 2,
      seed: (0x81629743 + Math.imul(i, 0x9e3779b9)) >>> 0 });
    const next = { ...input, from: exit.rest, hole: { ...hole, tee: exit.rest }, lie: exit.lieAfter, shotNumber: 2,
      recentOutcomes: [previous, exit], obstacleRecoveryContext: exit.sharedOutcome?.collision.kind === "obstacle" };
    const approach = resolveLiveShot({ ...next, intent: followUpIntent(next), holeId: hole.id!, shotNumber: 3,
      seed: (0x96124712 + Math.imul(i, 0x73f2ad23)) >>> 0 });
    return { exit, approach, leave: Math.hypot(approach.rest.x - hole.green!.x, approach.rest.y - hole.green!.y) };
  });
  const before = play(oldLine), after = play(selected);
  for (const { exit, approach } of after) {
    expect(exit.lieAfter).not.toBe("deep_rough");
    for (const shot of [exit, approach]) {
      expect(shot.penaltyStrokes).toBe(0);
      expect(shot.sharedOutcome?.collision.kind).toBe("none");
    }
  }
  expect(after.filter(r => r.approach.club === "Chip").length).toBeLessThan(before.filter(r => r.approach.club === "Chip").length);
  expect(after.reduce((sum, r) => sum + r.leave, 0)).toBeLessThan(before.reduce((sum, r) => sum + r.leave, 0));
});

function driveBehindTrees(from: { x: number; y: number }) {
  const { course, hole, snapshot: weatherSource } = fixture();
  hole.id = "hole-9";
  const personality = { skill: .4439960242947564, consistency: .5124118132749572, patience: .7195661497302354,
    spendPropensity: .5677574951201678, prefs: { difficulty: -.2093871546909213, scenery: .6896255945321172,
      price: -.012860868987627321 }, pacePreference: .5840207861270756 };
  const capabilities = createGolferCapabilities({ personality, seed: 3031573886 });
  const previous = { from: hole.tee, rest: from, lieBefore: "tee", lieAfter: "rough", club: "5 Iron", penaltyStrokes: 0,
    sharedOutcome: { collision: { kind: "none" }, ruling: { penaltyKind: "none" } } } as LiveShotOutcome;
  const setup = (layout: Course) => ({
    course: layout, hole: { ...hole, tee: from }, from, lie: "rough", personality, capabilities, shotNumber: 1,
    recentOutcomes: [previous], obstacleRecoveryContext: false,
    snapshot: liveCourseSnapshot({ course: layout, capabilities, teeSet: "member", pinRotation: "A",
      modernShotModel: true, weather: { ...weatherSource.weather!, carryMultiplier: .9602999999999999 } }),
  });
  const wide = { ...course, tiles: [...course.tiles] };
  for (const y of [45, 47]) for (let x = 88; x <= 106; x++) wide.tiles[y * course.width + x] = "fairway";
  return { narrow: setup(course), wide: setup(wide), hole, previous };
}

it("turns out after a clean drive only when the next club can hold the green more often", () => {
  const { narrow: input, wide, hole, previous } = driveBehindTrees({ x: 92.225071, y: 41.826247 });
  const selected = followUpIntent(input);
  expect(selected.facts.at(-1)?.detail).toContain("tree-exit-lie");
  const direct = followUpIntent({ ...input, recentOutcomes: [] });
  expect(direct.club).toBe("Chip");
  const play = (intent: ShotIntent) => Array.from({ length: 32 }, (_, i) => {
    const exit = resolveLiveShot({ ...input, intent, holeId: hole.id!, shotNumber: 2,
      seed: (0x376fec57 + Math.imul(i, 0x9e3779b9)) >>> 0 });
    const next = { ...input, from: exit.rest, hole: { ...hole, tee: exit.rest }, lie: exit.lieAfter, shotNumber: 2,
      recentOutcomes: [previous, exit], obstacleRecoveryContext: exit.sharedOutcome?.collision.kind === "obstacle" };
    const approach = resolveLiveShot({ ...next, intent: followUpIntent(next), holeId: hole.id!, shotNumber: 3,
      seed: (0xd2349ecf + Math.imul(i, 0x9e3779bb)) >>> 0 });
    return { exit, approach };
  });
  const before = play(direct), after = play(selected);
  expect(before.some(r => r.exit.sharedOutcome?.collision.kind === "obstacle")).toBe(true);
  expect(after.every(r => [r.exit, r.approach].every(shot =>
    !shot.penaltyStrokes && shot.sharedOutcome?.collision.kind === "none"))).toBe(true);
  const holds = (rows: typeof after) => rows.filter(r => r.approach.holed || r.approach.lieAfter === "green").length;
  expect(holds(after)).toBeGreaterThan(holds(before));
  expect(followUpIntent(wide).facts.at(-1)?.detail).not.toContain("tree-exit-lie");
});

it("takes an open fairway exit and plays the actual wedge from the mown strip", () => {
  const { wide, hole, previous } = driveBehindTrees({ x: 92.700071, y: 41.810247 });
  const direct = followUpIntent({ ...wide, recentOutcomes: [] });
  const exit = followUpIntent(wide);
  expect(exit.facts.at(-1)?.detail).toContain("tree-exit-lie");
  const play = (intent: ShotIntent, seed: number) => resolveLiveShot({ ...wide, holeId: hole.id!, shotNumber: 2,
    intent, seed, individualPlayback: true });
  const escape = play(exit, 1157211238);
  expect(play(direct, 1157211238).sharedOutcome?.collision.kind).toBe("obstacle");
  expect(escape).toMatchObject({ lieAfter: "fairway", penaltyStrokes: 0, sharedOutcome: { collision: { kind: "none" } } });
  const next = { ...wide, from: escape.rest, hole: { ...hole, tee: escape.rest }, lie: escape.lieAfter,
    shotNumber: 2, recentOutcomes: [previous, escape] };
  const wedge = followUpIntent(next);
  expect(wedge).toMatchObject({ target: { x: 86.5, y: 46.5 }, club: "Sand Wedge", flightProfile: "standard" });
  expect(wedge.facts.some(f => f.detail.includes("target:85.00,45.00"))).toBe(false);
  const trials = Array.from({ length: 32 }, (_, i) => resolveLiveShot({ ...next, holeId: hole.id!, shotNumber: 3,
    intent: wedge, seed: (2185961123 + Math.imul(i, 0x9e3779bb)) >>> 0, individualPlayback: true }));
  expect(trials.every(s => !s.penaltyStrokes && s.sharedOutcome?.collision.kind === "none")).toBe(true);
  expect(trials.filter(s => s.holed || s.lieAfter === "green").length).toBeGreaterThan(16);
  expect(trials.some(s => s.lieAfter !== "green" && !s.holed)).toBe(true);
});

function wetNinth(edge?: "rough" | "fairway", mownLanding?: { x: number; y: number }) {
  const { course, hole, snapshot: conditions } = fixture();
  hole.id = "hole-9";
  if (mownLanding) course.tiles[mownLanding.y * course.width + mownLanding.x] = "fairway";
  if (edge) course.tiles[45 * course.width + 86] = edge;
  const personality = { skill: .5199092927388846, consistency: .5625099346973002, patience: .7429882862605155,
    spendPropensity: .5454916061600671, prefs: { difficulty: -.185332519793883, scenery: .5772439605323597,
      price: -.053529110038653016 }, pacePreference: .6458213374717162 };
  const capabilities = createGolferCapabilities({ personality, seed: 2398997127 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { ...conditions.weather!, carryMultiplier: .9602999999999999 } });
  return { course, hole, personality, capabilities, snapshot };
}

function afterCleanDrive(from: { x: number; y: number }, mownLanding?: { x: number; y: number }) {
  const { course, hole, personality, capabilities, snapshot } = wetNinth(undefined, mownLanding);
  const previous = { from: hole.tee, rest: from, lieBefore: "tee", lieAfter: "rough", club: "5 Iron", penaltyStrokes: 0,
    sharedOutcome: { collision: { kind: "none" }, ruling: { penaltyKind: "none" } } } as LiveShotOutcome;
  const input = { course, hole: { ...hole, tee: from }, from, lie: "rough", personality, capabilities,
    shotNumber: 1, snapshot, obstacleRecoveryContext: false };
  return { input, previous };
}

it.each([
  { x: 92.664006, y: 42.047001 },
  { x: 92.525006, y: 41.418001 },
])("values a reachable wedge after a clear escape from $x, $y using one return per sample", from => {
  const { input, previous } = afterCleanDrive(from);
  const direct = followUpIntent(input);
  const probe = vi.spyOn(physics, "resolveLivePlanningShot");
  try {
    const chosen = followUpIntent({ ...input, recentOutcomes: [previous] });
    expect(chosen.facts.at(-1)?.detail).toContain("tree-exit-lie");
    expect(chosen.target).not.toEqual(direct.target);
    const returns = probe.mock.calls.filter(([shot, mode]) => mode === "individual" && shot.shotNumber === 2);
    expect(returns).toHaveLength(64);
    const exit = returns.slice(0, 32).map(([shot]) => shot);
    const estimates = exit.filter(shot => shot.intent.club === "Sand Wedge");
    expect(estimates.length).toBeGreaterThan(16);
    expect(estimates.every(shot => shot.intent.power <= 1)).toBe(true);
    expect(new Set(returns.map(([shot]) => shot.seed)).size).toBe(32);
  } finally {
    probe.mockRestore();
  }
});

it("replans from the actual escape lie instead of committing a forecast wedge", () => {
  const { input, previous } = afterCleanDrive({ x: 92.664006, y: 42.047001 });
  const intent = followUpIntent({ ...input, recentOutcomes: [previous] });
  const play = (seed: number) => {
    const exit = resolveLiveShot({ ...input, intent, holeId: input.hole.id!, shotNumber: 2, seed });
    expect(exit.sharedOutcome?.collision.kind).toBe("none");
    expect(exit.lieAfter).toBe("rough");
    return followUpIntent({ ...input, from: exit.rest, lie: exit.lieAfter, shotNumber: 2,
      hole: { ...input.hole, tee: exit.rest }, recentOutcomes: [previous, exit] });
  };
  expect(play(2057885228)).toMatchObject({ club: "Sand Wedge", flightProfile: "standard" });
  expect(play(804630658).club).toBe("Pitching Wedge");
  expect(play(3001947932).club).toBe("Chip");
});

// A mown landing changes the first line. Its nine holds lose when the
// direct line gets six on 18. Ten holds lose to the seventh on 23.
it("resumes the direct comparison for a better second exit without replaying the prefix", () => {
  const { input, previous } = afterCleanDrive({ x: 92.450006, y: 41.458001 }, { x: 90, y: 45 });
  const direct = followUpIntent(input);
  const probe = vi.spyOn(physics, "resolveLivePlanningShot");
  try {
    const chosen = followUpIntent({ ...input, recentOutcomes: [previous] });
    expect(chosen).toEqual(direct);
    const returns = probe.mock.calls.filter(([shot, mode]) => mode === "individual" && shot.shotNumber === 2);
    expect(returns).toHaveLength(32 + 32 + 23);
    expect(new Set(returns.map(([shot]) => shot.seed)).size).toBe(32);
    expect(new Set(returns.map(([shot]) => shot.from)).size).toBe(returns.length);
  } finally {
    probe.mockRestore();
  }
});

it("allows a wedge to finish a long chip escape while preserving real fringe misses", () => {
  const { course, hole, personality, capabilities, snapshot } = wetNinth();
  const drive = { x: 92.555006, y: 41.968001 };
  const previous = { from: hole.tee, rest: drive, lieBefore: "tee", lieAfter: "rough", club: "5 Iron", penaltyStrokes: 0,
    sharedOutcome: { collision: { kind: "none" }, ruling: { penaltyKind: "none" } } } as LiveShotOutcome;
  const start = { course, hole: { ...hole, tee: drive }, from: drive, lie: "rough", personality, capabilities,
    shotNumber: 1, snapshot, recentOutcomes: [previous], obstacleRecoveryContext: false };
  const escape = followUpIntent(start);
  expect(escape.facts.at(-1)?.detail).toContain("tree-exit-lie");
  const play = (i: number) => {
    const exit = resolveLiveShot({ ...start, holeId: hole.id!, shotNumber: 2, intent: escape,
      seed: (0x376fec57 + Math.imul(i, 0x9e3779b9)) >>> 0 });
    const next = { ...start, hole: { ...hole, tee: exit.rest }, from: exit.rest, lie: exit.lieAfter,
      shotNumber: 2, recentOutcomes: [previous, exit] };
    const intent = followUpIntent(next);
    return resolveLiveShot({ ...next, holeId: hole.id!, shotNumber: 3, intent,
      seed: (0xd2349ecf + Math.imul(i, 0x9e3779bb)) >>> 0 });
  };
  const held = play(21);
  expect(held).toMatchObject({ club: "Sand Wedge", flightProfile: "standard", lieAfter: "green", penaltyStrokes: 0 });
  expect(held.sharedOutcome?.collision.kind).toBe("none");
  // A low wedge already cleared the original check on this return.
  expect(play(0)).toMatchObject({ club: "Sand Wedge", flightProfile: "low", lieAfter: "green" });
  // Extra carry can still finish short. No lie or score correction.
  const short = play(39);
  expect(short).toMatchObject({ club: "Sand Wedge", flightProfile: "standard", lieAfter: "rough", holed: false, penaltyStrokes: 0 });
  expect(short.sharedOutcome?.physicalRest).toEqual(short.rest);
});

// The two approaches use the same club in rain. One can run in across
// the front edge. The shorter strike still has to recover from rough.
it.each([
  { drive: { x: 92.592006, y: 41.900001 }, exitSeed: 4103164281, shotSeed: 836936022, lie: "green" },
  { drive: { x: 92.664006, y: 42.047001 }, exitSeed: 3841361539, shotSeed: 1110351194, lie: "rough" },
])("leaves room for a low return and scores the real $lie finish", ({ drive, exitSeed, shotSeed, lie }) => {
  const { input, previous } = afterCleanDrive(drive);
  const escape = followUpIntent({ ...input, recentOutcomes: [previous] });
  expect(escape.facts.at(-1)?.detail).toContain("tree-exit-lie");
  const exit = resolveLiveShot({ ...input, intent: escape, holeId: input.hole.id!, shotNumber: 2,
    seed: exitSeed, individualPlayback: true });
  expect(exit.sharedOutcome?.collision.kind).toBe("none");
  expect(exit.lieAfter).toBe("rough");
  const next = { ...input, hole: { ...input.hole, tee: exit.rest }, from: exit.rest, lie: exit.lieAfter,
    shotNumber: 2, recentOutcomes: [previous, exit] };
  const intent = followUpIntent(next);
  expect(intent).toMatchObject({ club: "Sand Wedge", flightProfile: "low" });
  const center = { x: 86.5, y: 46.5 };
  expect(Math.hypot(intent.target.x - center.x, intent.target.y - center.y)).toBeLessThan(.4);
  const play = (seed: number) => resolveLiveShot({ ...next, intent, holeId: input.hole.id!,
    shotNumber: 3, seed, individualPlayback: true });
  const shot = play(shotSeed);
  expect(shot.landing.x).toBeGreaterThan(87);
  expect(shot.lieAfter).toBe(lie);
  expect(shot.sharedOutcome?.physicalRest).toEqual(shot.rest);
  expect(shot.relief?.status).toBe("not_required");
  const spread = Array.from({ length: 96 }, (_, i) => play((0x67cd7813 + Math.imul(i, 0x9e3779b9)) >>> 0));
  expect(spread.every(s => !s.penaltyStrokes && s.sharedOutcome?.collision.kind === "none")).toBe(true);
  expect(spread.filter(s => s.holed || s.lieAfter === "green").length).toBeGreaterThan(42);
  expect(spread.some(s => s.lieAfter === "rough")).toBe(true);
});

// The wedge rolled through the green, so the golfer now has to chip.
// The next ball lands on the putting surface but finishes over the seam.
it("allows the next putt from a mown apron without turning the same rough miss into a putt", () => {
  const play = (edge: "rough" | "fairway") => {
    const { course, hole, snapshot, personality, capabilities } = wetNinth(edge);
    const from = { x: 85.964031, y: 46.735263 };
    const args = { course, hole: { ...hole, tee: from }, snapshot, personality, capabilities,
      from, lie: "rough", shotNumber: 3, obstacleRecoveryContext: false };
    const intent = followUpIntent(args);
    const chip = resolveLiveShot({ ...args, holeId: hole.id!, intent, shotNumber: 4, seed: 3405086343, individualPlayback: true });
    const next = followUpIntent({ ...args, hole: { ...hole, tee: chip.rest }, from: chip.rest,
      lie: chip.lieAfter, shotNumber: 4, recentOutcomes: [chip] });
    return { chip, next };
  };
  const rough = play("rough");
  const apron = play("fairway");
  expect(rough.chip).toMatchObject({ club: "Chip", lieAfter: "rough", penaltyStrokes: 0, holed: false });
  expect(apron.chip).toMatchObject({ club: "Chip", lieAfter: "fairway", penaltyStrokes: 0, holed: false });
  expect(rough.chip.landing).toEqual(apron.chip.landing);
  expect(Math.floor(rough.chip.landing.x)).toBe(86);
  expect(Math.floor(rough.chip.landing.y)).toBe(46);
  expect(Math.floor(rough.chip.rest.y)).toBe(45);
  expect(Math.floor(apron.chip.rest.y)).toBe(45);
  expect(rough.chip.aim).toEqual(apron.chip.aim);
  expect(rough.next.club).toBe("Chip");
  expect(apron.next.club).toBe("Putter");
});

it("prices the carry on a sideways chip but leaves the landing to the actual strike samples", () => {
  const { narrow } = driveBehindTrees({ x: 92.225071, y: 41.826247 });
  const grid = vi.spyOn(landing, "computeExpectedLandingPenalty");
  const carry = vi.spyOn(water, "evalShotWithWaterCarry");
  const physical = vi.spyOn(physics, "resolveLivePlanningShot");
  try {
    const routes = generateRecoveryCandidates({ ...narrow, sampleCount: 3 });
    const lanes = routes.filter(route => route.id.includes("-lane-"));
    expect(lanes.length).toBeGreaterThan(1);
    expect(grid.mock.calls.length).toBeGreaterThan(0);
    for (const lane of lanes) {
      expect(carry.mock.calls.some(([shot]) => shot.to.x === lane.target.x && shot.to.y === lane.target.y)).toBe(true);
      expect(grid.mock.calls.some(([shot]) => shot.target.x === lane.target.x && shot.target.y === lane.target.y)).toBe(false);
      const strikes = physical.mock.calls.filter(([shot]) => shot.intent.id === lane.id);
      expect(strikes).toHaveLength(3);
      expect(lane.previewSeed).toBe(strikes[0][0].seed);
      expect(lane.hazardRisk).toBeGreaterThan(0);
    }
  } finally {
    physical.mockRestore();
    carry.mockRestore();
    grid.mockRestore();
  }
});

it.each([
  { golfer: "senior", seed: 3211241492, from: { x: 92.844734, y: 42.048323 },
    contact: 138107540, nextSeed: 1166857459, hitX: 91.197, hitY: 42.869,
    personality: { skill: .4615650560939685, consistency: .5884307130239904, patience: .7461210871115327,
      spendPropensity: .5507505169371143, prefs: { difficulty: -.30042876680381597, scenery: .5456575888907537,
        price: .07674288426060229 }, pacePreference: .5974768239073456 } },
  { golfer: "casual", seed: 3841860828, from: { x: 92.437234, y: 42.2459 },
    contact: 1264902391, nextSeed: 2293658708, hitX: 91.176, hitY: 42.904,
    personality: { skill: .43964147771708667, consistency: .3818024870753288, patience: .35631773134693506,
      spendPropensity: .7531961976364254, prefs: { difficulty: -.25283087354153394, scenery: .3561114536877722,
        price: -.21972049206495287 }, pacePreference: .6079634039942176 } },
])("keeps the $golfer golfer's chosen side while clearing the trunk after a glancing chip", entry => {
  const { from, seed, personality } = entry;
  const { narrow, hole, previous } = driveBehindTrees(from);
  const capabilities = createGolferCapabilities({ personality, seed });
  const snapshot = liveCourseSnapshot({ course: narrow.course, capabilities, teeSet: "member", pinRotation: "A",
    modernShotModel: true, weather: narrow.snapshot.weather });
  const input = { ...narrow, capabilities, snapshot, personality };
  const hit = resolveLiveShot({ ...input, holeId: hole.id!, shotNumber: 2, intent: followUpIntent(input),
    seed: entry.contact, individualPlayback: true });
  expect(hit.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  expect(hit.rest.x).toBeCloseTo(entry.hitX, 2);
  expect(hit.rest.y).toBeCloseTo(entry.hitY, 2);
  const next = { ...input, from: hit.rest, hole: { ...hole, tee: hit.rest }, lie: hit.lieAfter,
    shotNumber: 2, recentOutcomes: [previous, hit], obstacleRecoveryContext: true };
  const ordinary = followUpIntent({ ...next, recentOutcomes: [] });
  const selected = followUpIntent(next);
  const play = (intent: ShotIntent, seed: number) => resolveLiveShot({ ...next, holeId: hole.id!,
    shotNumber: 3, intent, seed, individualPlayback: true });
  const grazing = play(ordinary, entry.nextSeed);
  if (entry.golfer === "senior") {
    expect(grazing.sharedOutcome?.collision.kind).toBe("obstacle");
    expect(grazing.rest).toEqual(hit.rest);
  } else {
    expect(grazing.sharedOutcome?.collision.kind).toBe("none");
  }
  expect(selected.target.y).toBeGreaterThan(hit.rest.y);
  expect(selected.target.x).toBeGreaterThan(ordinary.target.x);
  const preview = play(selected, selected.previewSeed!);
  expect(preview.rest).toEqual(selected.previewRest);
  expect(selected.club).toBe(ordinary.club);
  expect(selected.power).toBeCloseTo(ordinary.power, 12);
  const exit = play(selected, entry.nextSeed);
  expect(exit.sharedOutcome?.collision.kind).toBe("none");
  expect(exit.penaltyStrokes).toBe(0);
  expect(exit.lieAfter).toBe("rough");
  expect(exit.carryYards).toBeGreaterThan(10);
  const returnShot = followUpIntent({ ...next, from: exit.rest, hole: { ...hole, tee: exit.rest },
    lie: exit.lieAfter, shotNumber: 3, recentOutcomes: [previous, hit, exit], obstacleRecoveryContext: false });
  expect(returnShot.club).toBe("Sand Wedge");
});
