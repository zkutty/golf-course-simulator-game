import { describe, expect, it, vi } from "vitest";
import type { Course, Terrain } from "../models/types";
import { getGolferProfile } from "../sim/golferProfiles";
import { mulberry32 } from "../../utils/rng";
import {
  capabilitiesToPlayerSkills,
  createGolferCapabilities,
  stableGolferHandedness,
} from "./capabilities";
import { followUpIntent, generateStrategicHolePlan } from "./strategicOptions";
import { buildGolferRound, entryPoint } from "./golfer";
import * as livePhysics from "./livePhysics";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { resolvePlayableShot } from "../playerPro/playerPro";
import { createControlledRoundSnapshotV2 } from "../rules/roundSnapshot";
import type { Personality } from "./personality";
import { createM47CertificationCourse } from "../testing/m47Certification";
import type { GolferCapabilities } from "./m47Types";
import { courseForRoundSetup } from "../models/courseSetup";
import { buildStrategicGolferRound, manualStrategicRoundHoleSummary } from "./m47Round";
import { createLiveState } from "./simulation";
import { DEFAULT_WORLD } from "../models/defaults";

function testPersonality(over: Partial<Personality> = {}): Personality {
  return {
    skill: 0.6,
    consistency: 0.6,
    patience: 0.5,
    spendPropensity: 0.5,
    prefs: { difficulty: 0, scenery: 0, price: 0 },
    ...over,
  };
}

function course(): Course {
  const width = 56;
  const height = 26;
  const tiles: Terrain[] = Array.from({ length: width * height }, () => "fairway");
  const tee = { x: 4, y: 13 };
  const green = { x: 48, y: 13 };
  tiles[tee.y * width + tee.x] = "tee";
  for (let y = green.y - 1; y <= green.y + 1; y++) for (let x = green.x - 1; x <= green.x + 1; x++) tiles[y * width + x] = "green";
  for (let y = 2; y < height - 2; y++) tiles[y * width + 26] = y === 5 || y === 20 ? "fairway" : "water";
  return {
    name: "M47 reference",
    width,
    height,
    tiles,
    elevations: new Array(width * height).fill(0),
    holes: [{ id: "m47-hole-1", tee, green, parMode: "MANUAL", parManual: 4, name: "The Decision" }],
    obstacles: [],
    buildings: [],
    yardsPerTile: 10,
    baseGreenFee: 65,
    condition: .8,
  };
}

function greensideRecoveryFixture() {
    const width = 30;
    const height = 20;
    const tiles: Terrain[] = Array.from({ length: width * height }, () => "rough");
    const tee = { x: 4, y: 10 };
    const green = { x: 13, y: 10 };
    tiles[tee.y * width + tee.x] = "deep_rough";
    for (let y = green.y - 1; y <= green.y + 1; y++) for (let x = green.x - 1; x <= green.x + 1; x++) tiles[y * width + x] = "green";
    const c: Course = {
      name: "Maple Commons recovery trace", width, height, tiles,
      elevations: new Array(width * height).fill(0),
      holes: [{ id: "zk-1156-hole", tee, green, parMode: "MANUAL", parManual: 4 }],
      obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 60, condition: .85,
    };
    const personality = testPersonality({ skill: .55, consistency: .5, prefs: { difficulty: -.5, scenery: 0, price: 0 } });
    const golfer = createGolferCapabilities({ personality, seed: 491648 });
  return { c, tee, green, personality, golfer };
}

describe("M47 live golfer contracts", () => {
  it("shares frozen penalty geometry only within the same course revision, tee and pin", () => {
    const c = course();
    const personality = testPersonality();
    const supplied = structuredClone(liveCourseSnapshot({ course: c, teeSet: "member", pinRotation: "A" }).rulesSnapshot!);
    const spy = vi.spyOn(livePhysics, "liveCourseSnapshot");
    try {
      const plan = (source: Course, options: Partial<Pick<Parameters<typeof buildStrategicGolferRound>[0],
        "rulesSnapshot" | "teeSet" | "pinRotation">> = {}) => {
        const seed = 412 + spy.mock.calls.length;
        buildStrategicGolferRound({
          course: source, entry: c.holes[0].tee!, exit: c.holes[0].tee!, personality,
          capabilities: createGolferCapabilities({ personality, seed }), rng: mulberry32(seed),
          skipPreRoundPurchases: true, ...options,
        });
        return spy.mock.results.at(-1)!.value.rulesSnapshot;
      };
      expect(plan(c, { rulesSnapshot: supplied })).toBe(supplied);
      const first = plan(c);
      expect(first).toBeDefined();
      expect(first).not.toBe(supplied);
      expect(Object.isFrozen(first)).toBe(true);
      expect(Object.isFrozen(first.holeClassifications[0].red)).toBe(true);
      expect(plan(c, { rulesSnapshot: supplied })).toBe(supplied);
      expect(Object.isFrozen(supplied)).toBe(false);
      expect(plan(c)).toBe(first);
      expect(plan(c, { pinRotation: "B" })).not.toBe(first);
      expect(plan(c, { teeSet: "forward" })).not.toBe(first);
      const dry = { ...c, tiles: c.tiles.map(t => t === "water" ? "fairway" as const : t) };
      expect(plan(dry)).not.toEqual(first);
      expect(plan(c)).toBe(first);
    } finally {
      spy.mockRestore();
    }
  });

  it("ZK-1156 targets the cup and converges instead of alternating greenside recoveries", () => {
    const { c, tee, green, personality, golfer } = greensideRecoveryFixture();
    const build = () => buildStrategicGolferRound({ course: c, entry: tee, exit: tee, rng: mulberry32(491648), personality, capabilities: golfer, skipPreRoundPurchases: true, modernShotModel: false });
    const first = build();
    const replay = build();
    const trace = first.shotOutcomes!.map((shot) => ({
      n: shot.shotNumber,
      club: shot.club,
      aim: shot.aim,
      rest: shot.rest,
      distanceToCup: Number(Math.hypot(shot.rest.x - green.x, shot.rest.y - green.y).toFixed(2)),
      intent: shot.intent,
    }));

    expect(trace.map((shot) => shot.distanceToCup)).toEqual([1.54, .59]);
    expect(trace.map((shot, index) => Number((shot.distanceToCup - (trace[index - 1]?.distanceToCup ?? 9)).toFixed(2)))).toEqual([-7.46, -.95]);
    expect(trace.every((shot) => shot.aim.x === green.x && shot.aim.y === green.y)).toBe(true);
    expect(trace.map((shot) => shot.club)).toEqual(["Pitching Wedge", "Chip"]);
    expect(first.shotOutcomes).toEqual(replay.shotOutcomes);
    expect(first.shotOutcomes!.length).toBeLessThan(9);
    expect(first.shotOutcomes![0].facts).toEqual(expect.arrayContaining([
      expect.objectContaining({ detail: expect.stringContaining("target:cup") }),
      expect.objectContaining({ detail: expect.stringContaining("expected-leave:") }),
      expect.objectContaining({ detail: expect.stringContaining("rest:") }),
    ]));
  });
  it("freezes bivariate live snapshots and supplies explicit capability consistency", () => {
    const c = course();
    const personality = testPersonality({ skill: .7, consistency: .45 });
    const capabilities = createGolferCapabilities({ personality, seed: 99 });
    const snapshot = liveCourseSnapshot({ course: c, teeSet: "member", pinRotation: "A" });
    expect(snapshot.dispersionSnapshot).toEqual({ version: 1, mode: "bivariate_v1", modelVersion: 1 });
    const intent = generateStrategicHolePlan({ course: c, hole: c.holes[0], par: 4, capabilities, personality }).chosen;
    const common = { snapshot, holeId: "m47-hole-1", shotNumber: 1, from: intent.from, lie: "tee", intent, seed: 91_337 } as const;
    const first = resolveLiveShot({ ...common, capabilities });
    const replay = resolveLiveShot({ ...common, snapshot: JSON.parse(JSON.stringify(snapshot)), capabilities });
    expect(replay).toEqual(first);
    expect(first.sharedOutcome?.appliedDispersion?.consistency).toBeCloseTo(capabilities.consistency, 9);
    const steadier = { ...capabilities, consistency: Math.min(100, capabilities.consistency + 25) };
    const changed = resolveLiveShot({ ...common, capabilities: steadier });
    expect(changed.sharedOutcome?.appliedDispersion?.consistency).toBeCloseTo(steadier.consistency, 9);
    expect(changed.sharedOutcome?.appliedDispersion?.effectiveDispersionTiles)
      .toBe(first.sharedOutcome?.appliedDispersion?.effectiveDispersionTiles);
    expect(changed.sharedOutcome?.appliedDispersion?.sample).not.toEqual(first.sharedOutcome?.appliedDispersion?.sample);
    const highBit = resolveLiveShot({ ...common, capabilities, seed: -40_555 });
    expect(highBit.seed).toBe(-40_555);
    expect(highBit.sharedOutcome?.appliedDispersion?.seed).toBe(4_294_926_741);
  });

  it("uses only explicit, unambiguous manual setup for the round-summary fast path", () => {
    const source = createM47CertificationCourse(9);
    const setup = courseForRoundSetup(source, "member", "A");
    const summary = manualStrategicRoundHoleSummary(source, setup, "member", "A");
    expect(summary?.holes).toHaveLength(9);
    expect(summary?.holes.map((hole) => hole.par)).toEqual(source.holes.map((hole) => hole.parManual));
    expect(summary?.holes.every((hole) => hole.isComplete && hole.isValid)).toBe(true);

    const auto = { ...source, holes: [{ ...source.holes[0], parMode: "AUTO" as const, parManual: undefined }] };
    expect(manualStrategicRoundHoleSummary(auto, courseForRoundSetup(auto, "member", "A"), "member", "A")).toBeNull();

    const outOfBounds = { ...source, holes: [{ ...source.holes[0], tee: { x: -1, y: source.holes[0].tee!.y } }] };
    expect(manualStrategicRoundHoleSummary(outOfBounds, courseForRoundSetup(outOfBounds, "member", "A"), "member", "A")).toBeNull();

    const fallbackSetup = {
      ...source,
      holes: [{ ...source.holes[0], tee: null, teeBoxes: { forward: source.holes[0].tee }, parByTee: undefined }],
    };
    expect(manualStrategicRoundHoleSummary(fallbackSetup, courseForRoundSetup(fallbackSetup, "member", "A"), "member", "A")).toBeNull();
  });

  it("creates deterministic bounded capabilities with recognizable dimensions", () => {
    const personality = testPersonality({ skill: .72, consistency: .64, prefs: { difficulty: .7, scenery: .2, price: 0 } });
    const a = createGolferCapabilities({ personality, seed: 42 });
    const b = createGolferCapabilities({ personality, seed: 42 });
    expect(a).toEqual(b);
    expect(a.power).toBeGreaterThan(0);
    expect(a.accuracy).toBeGreaterThan(0);
    expect(a.riskStyle).toBe("aggressive");
    for (const key of ["power", "accuracy", "irons", "shortGame", "recovery", "consistency"] as const) {
      expect(a[key]).toBeGreaterThanOrEqual(0);
      expect(a[key]).toBeLessThanOrEqual(100);
    }
    expect(stableGolferHandedness(a.seed)).toBe("right");
    expect(stableGolferHandedness(a.seed)).toBe(stableGolferHandedness(b.seed));
    expect(stableGolferHandedness(43)).toBe("left");
  });

  it("retains rejected alternatives and changes the chosen route by risk style", () => {
    const c = course();
    const hole = c.holes[0];
    const conservative = createGolferCapabilities({ personality: testPersonality({ skill: .5, consistency: .7, prefs: { difficulty: -.8, scenery: 0, price: 0 } }), seed: 3 });
    const aggressive = createGolferCapabilities({ personality: testPersonality({ skill: .9, consistency: .9, prefs: { difficulty: .9, scenery: 0, price: 0 } }), seed: 4 });
    const safePlan = generateStrategicHolePlan({ course: c, hole, par: 4, capabilities: conservative, personality: testPersonality({ prefs: { difficulty: -.8, scenery: 0, price: 0 } }) });
    const heroPlan = generateStrategicHolePlan({ course: c, hole, par: 4, capabilities: aggressive, personality: testPersonality({ prefs: { difficulty: .9, scenery: 0, price: 0 } }) });
    expect(safePlan.rejected.length).toBeGreaterThan(0);
    expect(heroPlan.rejected.length).toBeGreaterThan(0);
    expect(safePlan.chosen.kind).not.toBe(heroPlan.chosen.kind);
  });

  it("executes selected intents through shared physics and stores evidence", () => {
    const c = course();
    const personality = testPersonality({ skill: .7, consistency: .75, prefs: { difficulty: .4, scenery: .3, price: 0 } });
    const capabilities = createGolferCapabilities({ personality, seed: 99 });
    const first = buildGolferRound({
      course: c,
      profile: getGolferProfile("SCRATCH", c),
      entry: entryPoint(c),
      rng: mulberry32(123),
      personality,
      capabilities,
    });
    const second = buildGolferRound({
      course: c,
      profile: getGolferProfile("SCRATCH", c),
      entry: entryPoint(c),
      rng: mulberry32(123),
      personality,
      capabilities,
    });
    expect(first.holePlans?.[0].chosen).toBeDefined();
    expect(first.holePlans?.[0].rejected.length).toBeGreaterThan(0);
    expect(first.shotOutcomes?.length).toBeGreaterThan(0);
    expect(first.holeReactions?.[0].facts.length).toBeGreaterThan(0);
    expect(first.shotOutcomes).toEqual(second.shotOutcomes);
    expect(first.holeReactions).toEqual(second.holeReactions);
    expect(first.shotOutcomes?.every((outcome) => outcome.rest && outcome.landing)).toBe(true);
  });

  it("keeps Player Pro and live shared physical fields byte-equivalent", () => {
    const c = course();
    const personality = testPersonality({ skill: .7, consistency: .75, prefs: { difficulty: .4, scenery: .3, price: 0 } });
    const capabilities = createGolferCapabilities({ personality, seed: 99 });
    const frozen = createControlledRoundSnapshotV2({
      width: c.width,
      height: c.height,
      inBounds: Array.from({ length: c.width * c.height }, () => true),
      penaltyMask: Array.from({ length: c.width * c.height }, () => false),
      holeClassifications: [{ holeId: "m47-hole-1", red: [], yellow: [] }],
    });
    expect(frozen.ok).toBe(true);
    if (!frozen.ok) throw new Error(frozen.error.message);
    const snapshot = liveCourseSnapshot({
      course: c,
      teeSet: "member",
      pinRotation: "A",
      rulesSnapshot: frozen.value,
    });
    const intent = generateStrategicHolePlan({
      course: c,
      hole: c.holes[0],
      par: 4,
      capabilities,
      personality,
    }).chosen;
    const sharedArgs = {
      snapshot,
      capabilities,
      holeId: "m47-hole-1",
      shotNumber: 1,
      from: intent.from,
      lie: "tee",
      intent,
      seed: 4781,
    } as const;
    const live = resolveLiveShot(sharedArgs);
    const player = resolvePlayableShot({
      snapshot,
      holeId: sharedArgs.holeId,
      shotNumber: sharedArgs.shotNumber,
      from: sharedArgs.from,
      lie: sharedArgs.lie,
      skills: capabilitiesToPlayerSkills(capabilities),
      selection: {
        club: intent.club,
        aim: intent.target,
        power: intent.power,
        technique: intent.technique,
        flightProfile: intent.flightProfile,
      },
      handedness: stableGolferHandedness(capabilities.seed),
      dispersionConsistency: capabilities.consistency,
      seed: sharedArgs.seed,
    });
    expect(live.sharedOutcome).toEqual(player.sharedOutcome);
    expect(live.greenRollout).toEqual(player.greenRollout);
    expect(live.greenPutting).toEqual(player.greenPutting);
    expect(live.ruling).toEqual(player.ruling);
    expect(live.relief).toEqual(player.relief);
    expect(live.finalPosition).toEqual(player.finalPosition);
    expect(live.flightProfile).toBe(player.flightProfile);
  });

  it("carries directional applied-wind evidence through the live path", () => {
    const c = course();
    const state = createLiveState(c, DEFAULT_WORLD, 2);
    const weather = {
      kind: state.weather!.daily.kind,
      temperatureF: state.weather!.daily.temperatureF,
      windMph: state.weather!.daily.windMph,
      rainInches: state.weather!.daily.rainInches,
      carryMultiplier: state.weather!.modifiers.carryMultiplier,
      dispersionMultiplier: state.weather!.modifiers.dispersionMultiplier,
      paceMultiplier: state.weather!.modifiers.paceMultiplier,
      environment: { version: 1 as const, mode: "directional" as const, speedMph: 24, bearingDegrees: 90 },
    };
    const snapshot = liveCourseSnapshot({ course: c, teeSet: "member", pinRotation: "A", weather });
    const personality = testPersonality();
    const capabilities = createGolferCapabilities({ personality, seed: 99 });
    const intent = generateStrategicHolePlan({ course: c, hole: c.holes[0], par: 4, capabilities, personality }).chosen;
    const outcome = resolveLiveShot({ snapshot, capabilities, holeId: "m47-hole-1", shotNumber: 1, from: intent.from, lie: "tee", intent, seed: 4781 });
    const sharedOutcome = outcome.sharedOutcome;
    expect(sharedOutcome).toBeDefined();
    if (!sharedOutcome) throw new Error("live shot did not produce a shared outcome");
    expect(sharedOutcome.appliedWind).toMatchObject({ version: 1, sourceMode: "directional" });
    expect(sharedOutcome.appliedWind?.crosswindMph).toBeGreaterThan(0);
    const player = resolvePlayableShot({
      snapshot,
      holeId: "m47-hole-1",
      shotNumber: 1,
      from: intent.from,
      lie: "tee",
      skills: capabilitiesToPlayerSkills(capabilities),
      selection: {
        club: intent.club,
        aim: intent.target,
        power: intent.power,
        technique: intent.technique,
        flightProfile: intent.flightProfile,
      },
      handedness: stableGolferHandedness(capabilities.seed),
      dispersionConsistency: capabilities.consistency,
      seed: 4781,
    });
    const playerSharedOutcome = player.sharedOutcome;
    expect(playerSharedOutcome).toBeDefined();
    if (!playerSharedOutcome) throw new Error("Player Pro shot did not produce a shared outcome");
    expect(playerSharedOutcome.appliedWind).toMatchObject({ version: 1, sourceMode: "directional" });
    expect(sharedOutcome).toEqual(playerSharedOutcome);
  });

  it("derives stable live handedness from capability seed and mirrors sidehill draw flight", () => {
    const base = course();
    const rightCourse = {
      ...base,
      elevations: Array.from({ length: base.width * base.height }, (_, index) => Math.floor(index / base.width)),
    };
    const leftCourse = {
      ...base,
      elevations: rightCourse.elevations.map((elevation) => -elevation),
    };
    const personality = testPersonality({ skill: .75, consistency: .8 });
    const common = createGolferCapabilities({ personality, seed: 42 });
    const rightCapabilities = { ...common, seed: 42 };
    const leftCapabilities = { ...common, seed: 43 };
    const from = { x: 8, y: 12 };
    const target = { x: 35, y: 12 };
    const intent = {
      id: "zk-633-draw",
      kind: "approach" as const,
      from,
      target,
      club: "Driver",
      power: .9,
      technique: "draw" as const,
      expectedStrokes: 1,
      variance: 0,
      hazardRisk: 0,
      nextShotQuality: 1,
      facts: [],
    };
    const resolve = (hand: "right" | "left", technique: "normal" | "draw") => resolveLiveShot({
      snapshot: liveCourseSnapshot({
        course: hand === "right" ? rightCourse : leftCourse,
        teeSet: "member",
        pinRotation: "A",
      }),
      capabilities: hand === "right" ? rightCapabilities : leftCapabilities,
      holeId: base.holes[0].id!,
      shotNumber: 1,
      from,
      lie: "fairway",
      intent: { ...intent, technique },
      seed: 633_047,
    });
    const rightNormal = resolve("right", "normal");
    const rightDraw = resolve("right", "draw");
    const leftNormal = resolve("left", "normal");
    const leftDraw = resolve("left", "draw");

    expect(rightDraw.shotSlope).toMatchObject({ handedness: "right", sidehill: "ball_above_feet" });
    expect(leftDraw.shotSlope).toMatchObject({ handedness: "left", sidehill: "ball_above_feet" });
    expect(rightDraw.landing.y).toBeLessThan(rightNormal.landing.y - .8);
    expect(leftDraw.landing.y).toBeGreaterThan(leftNormal.landing.y + .8);
  });

  it("keeps a strategic follow-up on the rules-classified playable tile at a penalty boundary", () => {
    const c = createM47CertificationCourse(36);
    // This regression isolates floor-vs-round rules classification. Elevation
    // reach is covered separately and must not move this seed off its boundary.
    c.elevations.fill(0);
    c.obstacles = c.holes.flatMap((hole, index) => {
      if (!hole.tee || !hole.green) return [];
      return [{
        type: index % 5 === 0 ? "rock" as const : index % 3 === 0 ? "bush" as const : "tree" as const,
        x: Number(((hole.tee.x + hole.green.x) / 2).toFixed(3)),
        y: Number((((hole.tee.y + hole.green.y) / 2) + (index % 2 ? 0.65 : -0.65)).toFixed(3)),
      }];
    });
    const personality = testPersonality({ skill: .7, consistency: .72 });
    const capabilities: GolferCapabilities = {
      version: 1,
      seed: 50_553,
      power: 78,
      accuracy: 82,
      irons: 80,
      shortGame: 76,
      recovery: 88,
      consistency: 84,
      riskTolerance: .52,
      challengeSeeking: .5,
      sceneryAffinity: .5,
      valueSensitivity: .5,
      riskStyle: "balanced",
      strengths: ["recovery", "accuracy"],
      weaknesses: ["power", "shortGame"],
    };
    const snapshot = {
      ...liveCourseSnapshot({ course: c, teeSet: "member", pinRotation: "A" }),
      // This is an existing active-round boundary fixture, not a new round.
      dispersionSnapshot: { version: 1 as const, mode: "legacy_scalar" as const },
    };
    const hole = c.holes[24];
    const from = { x: 18.397, y: 76.425 };
    const intent = followUpIntent({
      course: c,
      hole: { ...hole, tee: from },
      from,
      lie: "fairway",
      capabilities,
      personality,
      shotNumber: 1,
      snapshot,
    });
    const outcome = resolveLiveShot({
      snapshot,
      capabilities,
      holeId: hole.id!,
      shotNumber: 2,
      from,
      lie: "fairway",
      intent,
      seed: 19_181_415,
    });

    const floorIndex = Math.floor(outcome.rest.y) * c.width + Math.floor(outcome.rest.x);
    const roundedIndex = Math.round(outcome.rest.y) * c.width + Math.round(outcome.rest.x);
    expect(outcome.ruling).toMatchObject({ status: "penalty", penaltyStrokes: 1 });
    expect(outcome.relief).toMatchObject({ status: "resolved", type: "lateral" });
    expect(c.tiles[floorIndex]).toBe("fairway");
    expect(c.tiles[roundedIndex]).toBe("water");
    expect(outcome.lieAfter).toBe("fairway");

    const nextIntent = followUpIntent({
      course: c,
      hole: { ...hole, tee: outcome.rest },
      from: outcome.rest,
      lie: outcome.lieAfter,
      capabilities,
      personality,
      shotNumber: 2,
      snapshot,
    });
    const nextOutcome = resolveLiveShot({
      snapshot,
      capabilities,
      holeId: hole.id!,
      shotNumber: 3,
      from: outcome.rest,
      lie: outcome.lieAfter,
      intent: nextIntent,
      seed: 1_337,
    });
    expect(nextOutcome.lieBefore).not.toMatch(/^(water|wetland|out_of_bounds)$/);
  });
});


describe("modern live recovery motion", () => {
  it("converges monotonically with bounded retained attempts while preserving replay", () => {
    const { c, tee, green, personality, golfer } = greensideRecoveryFixture();
    const build = () => buildStrategicGolferRound({ course: c, entry: tee, exit: tee, rng: mulberry32(491648), personality, capabilities: golfer, skipPreRoundPurchases: true });
    const first = build();
    const distances = first.shotOutcomes!.map((shot) => Math.hypot(shot.rest.x - green.x, shot.rest.y - green.y));
    expect(distances.length).toBeGreaterThan(0);
    expect(distances.length).toBeLessThan(9);
    distances.forEach((distance, index) => expect(distance).toBeLessThan(index === 0 ? 9 : distances[index - 1]));
    expect(first.shotOutcomes!.every((shot) => shot.sharedOutcome?.motion && shot.shotStyle)).toBe(true);
    expect(first.shotOutcomes).toEqual(build().shotOutcomes);
  });
});
