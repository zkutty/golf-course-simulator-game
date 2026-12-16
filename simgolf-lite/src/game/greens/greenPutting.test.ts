import { describe, expect, it } from "vitest";
import type { PlayerRoundCourseSnapshot } from "../models/playerProTypes";
import { createFlatGreenSurfaceV1, createGreenProgram, createHealthyGreenLocalState } from "./greenSurface";
import { capturesPutt } from "./cup";
import { sampleRetainedShotMotion } from "../rules/shotMotion";
import { isShortFringePutt, estimateAutomaticPutts, isValidGreenPutting, isValidGreenPuttingForShot, resolveAutomaticPutts, type GreenPuttingV1 } from "./greenPutting";

function snapshot(): PlayerRoundCourseSnapshot {
  const width = 16;
  const height = 12;
  const tiles = Array.from({ length: width * height }, () => "fairway");
  for (let y = 3; y <= 8; y++) for (let x = 8; x <= 14; x++) tiles[y * width + x] = "green";
  const holes = [{ id: "putting-hole", name: "Putting Hole", par: 4, tee: { x: 1, y: 6 }, pin: { x: 12, y: 6 }, waypoints: [] }];
  const carrier = { width, height, tiles, holes };
  return {
    courseId: "putting-test",
    courseName: "Putting test",
    theme: "parkland",
    width,
    height,
    yardsPerTile: 3,
    tiles,
    elevations: new Array(width * height).fill(0),
    obstacles: [],
    holes,
    greenSnapshot: {
      version: 1,
      geometryVersion: "flat",
      surface: createFlatGreenSurfaceV1(),
      program: createGreenProgram("balanced"),
      localState: createHealthyGreenLocalState(carrier),
    },
  };
}

const skilled = { putting: 95, shortGame: 92, recovery: 90 };
const developing = { putting: 18, shortGame: 18, recovery: 18 };

describe("ZK-640 automatic putting", () => {
  it("is deterministic, bounded, and validates its persisted evidence", () => {
    const args = { snapshot: snapshot(), holeId: "putting-hole", rest: { x: 10.8, y: 6 }, skills: skilled, seed: 640 };
    const first = resolveAutomaticPutts(args);
    expect(first).toEqual(resolveAutomaticPutts(args));
    expect(first.putts).toBeGreaterThanOrEqual(1);
    expect(first.putts).toBeLessThanOrEqual(3);
    expect(isValidGreenPutting(first)).toBe(true);
  });

  it("separates short/easy, ordinary, and long/severe leaves by skill", () => {
    const value = snapshot();
    const easy = resolveAutomaticPutts({ snapshot: value, holeId: "putting-hole", rest: { x: 11.75, y: 6 }, skills: skilled, seed: 3 });
    const ordinary = resolveAutomaticPutts({ snapshot: value, holeId: "putting-hole", rest: { x: 10.2, y: 6 }, skills: { putting: 50, shortGame: 50, recovery: 50 }, seed: 3 });
    const hard = resolveAutomaticPutts({
      snapshot: value,
      holeId: "putting-hole",
      rest: { x: 8.1, y: 3.1 },
      skills: developing,
      seed: 3,
      rollout: { breakTiles: 6, evidence: { realizedSpeedFeet: 14, effectiveMoisture: .9 } } as never,
    });
    expect(easy.putts).toBe(1);
    expect(ordinary.putts).toBe(2);
    expect(hard.putts).toBe(3);
  });

  it("offers an unseeded estimate without exposing a resolved outcome", () => {
    const value = snapshot();
    const plan = estimateAutomaticPutts({ snapshot: value, holeId: "putting-hole", rest: { x: 9.5, y: 6 }, skills: skilled });
    expect(plan.expectedPutts).toBeGreaterThanOrEqual(1);
    expect(plan.expectedPutts).toBeLessThanOrEqual(3);
    expect("seed" in plan).toBe(false);
    expect("putts" in plan).toBe(false);
  });
});

const owner = { shotId: "approach", shotNumber: 2 };
const modern = (value = snapshot(), seed = 640, skills = developing, rest = { x: 8.2, y: 4.5 }) =>
  resolveAutomaticPutts({ snapshot: value, holeId: "putting-hole", rest, skills, seed, owner });

describe("individual automatic putts", () => {
  it("commits each timed miss as the next origin and scores only actual attempts", () => {
    const value = snapshot();
    const result = modern(value);
    expect(result).toEqual(modern(value));
    const saved = JSON.parse(JSON.stringify(result));
    expect(isValidGreenPutting(saved)).toBe(true);
    expect(result.putts).toBeGreaterThan(1);
    expect(result.putts).toBe(result.strokes!.length);
    expect(result.fallback).toBeUndefined();
    expect(result.strokes![0]!.from.point).toEqual({ x: 8.2, y: 4.5 });
    expect(new Set(result.strokes!.map((stroke) => stroke.identity.seed)).size).toBe(result.putts);
    result.strokes!.forEach((stroke, index) => {
      expect(stroke.flight).toBeNull();
      expect(stroke.groundTiming!.steps.at(-1)).toBeLessThanOrEqual(192);
      expect(stroke.groundPath.length).toBeLessThanOrEqual(40);
      expect(stroke.groundPath.every((sample) => sample.heightYards === 0)).toBe(true);
      expect(stroke.identity.shotNumber).toBe(index + 3);
      const made = index === result.putts - 1;
      expect(stroke.events.at(-1)?.kind).toBe(made ? "hole_out" : "rest");
      expect(sampleRetainedShotMotion(saved.strokes[index], .5)).toEqual(sampleRetainedShotMotion(stroke, .5));
      if (made) expect(stroke.physicalRest.point).toEqual(value.holes[0]!.pin);
      else {
        expect(stroke.physicalRest.point).not.toEqual(result.cup);
        expect(result.strokes![index + 1]!.from).toEqual(stroke.physicalRest);
      }
    });
    value.holes[0]!.pin.x += 1;
    value.elevations.fill(1);
    expect(saved).toEqual(result);
  });

  it("keeps real misses on the putting surface at an exposed corner without guaranteeing a make", () => {
    const value = snapshot();
    value.yardsPerTile = 10;
    value.tiles.fill("rough");
    value.tiles[6 * value.width + 12] = "green";
    let makes = 0, misses = 0;
    for (const rest of [{ x: 12.05, y: 6.6 }, { x: 12.6, y: 6.05 }, { x: 12.3, y: 6.3 }]) {
      for (let seed = 0; seed < 48; seed++) {
        const result = modern(value, seed, developing, rest);
        expect(result.fallback).toBeUndefined();
        expect(isValidGreenPutting(result)).toBe(true);
        const [first, next] = result.strokes!;
        if (next) {
          misses++;
          expect(first.events.at(-1)?.kind).toBe("rest");
          expect(first.groundRestTerrain).toBe("green");
          expect(next.from).toEqual(first.physicalRest);
          expect(next.events.at(-1)?.kind).toBe("hole_out");
        } else makes++;
      }
    }
    expect(misses).toBeGreaterThan(0);
    expect(makes).toBeGreaterThan(0);
  });

  it("sweeps between samples, rejecting runs with too much speed or lateral offset", () => {
    const pin = { x: 0, y: 0 };
    const crossed = (speed: number, offset: number) =>
      capturesPutt({ x: -.08, y: offset }, { x: .08, y: offset }, pin, 1, speed, speed);
    expect(crossed(.8, 0)).toBe(true);
    expect(crossed(1.5, 0)).toBe(false);
    expect(crossed(.3, .07)).toBe(false);
    expect(crossed(.8, .055)).toBe(false);
    expect(crossed(.2, .055)).toBe(true);
    const short = modern(snapshot(), 1, skilled, { x: 11.97, y: 6 });
    expect(short.putts).toBe(1);
    expect(short.strokes![0]!.events.at(-1)?.kind).toBe("hole_out");
  });

  it("reads the local green and follows its actual contours with frozen heights", () => {
    const value = snapshot();
    const from = { x: 10.1, y: 6.5 };
    value.holes[0]!.pin.y = 6.5;
    const flat = modern(value, 55, skilled, from);
    const pinZone = value.greenSnapshot!.localState.holes[0]!.zones!.find((zone) => zone.zone === "pin")!;
    pinZone.wear = .9;
    pinZone.moisture = .9;
    const wet = modern(value, 55, skilled, from);
    expect(wet.realizedSpeedFeet).toBeLessThan(flat.realizedSpeedFeet);
    expect(wet.effectiveMoisture).toBe(.9);
    expect(wet.strokes![0]!.groundPath).not.toEqual(flat.strokes![0]!.groundPath);
    for (let x = 9; x <= 13; x++) {
      value.greenSnapshot!.surface.tiles.push({ x, y: 6, offsets: Array.from({ length: 16 }, (_, i) => Math.floor(i / 4) * 18) });
    }
    const slope = modern(value, 55, skilled, from);
    const path = slope.strokes![0]!.groundPath;
    expect(path[0]!.heightYards).toBeGreaterThan(0);
    expect(path[1]!.point.y).toBeGreaterThan(wet.strokes![0]!.groundPath[1]!.point.y);
    expect(new Set(path.map((step) => step.heightYards)).size).toBeGreaterThan(1);
    expect(isValidGreenPutting(slope)).toBe(true);
  });

  it("keeps pace and line errors skill-sensitive over the same deterministic leaves", () => {
    const value = snapshot();
    const counts = (skills: typeof skilled) => Array.from({ length: 80 }, (_, seed) =>
      modern(value, seed, skills, { x: 10.5, y: 6 }).putts);
    const advanced = counts(skilled);
    const learner = counts(developing);
    expect(advanced.filter((n) => n === 1).length).toBeGreaterThan(learner.filter((n) => n === 1).length);
    expect(advanced.reduce((a, b) => a + b)).toBeLessThan(learner.reduce((a, b) => a + b));
  });

  it("leaves a truthful rest and an explicit pickup on a hazardous or unreachable green", () => {
    const value = snapshot();
    for (let y = 0; y < value.height; y++) value.tiles[y * value.width + 10] = "water";
    const hazard = modern(value);
    expect(hazard.fallback).toBe("invalid_surface");
    expect(hazard.strokes!.at(-1)!.events.at(-1)?.kind).toBe("rest");
    expect(isValidGreenPutting(hazard)).toBe(true);
    const huge = snapshot();
    huge.yardsPerTile = 200;
    const capped = modern(huge);
    expect(capped.fallback).toBe("stroke_limit");
    expect(capped.strokes).toHaveLength(6);
    expect(JSON.stringify(capped).length).toBeLessThan(40_000);
    expect(capped.strokes!.every((stroke) => stroke.events.at(-1)?.kind === "rest")).toBe(true);
    expect(isValidGreenPutting(capped)).toBe(true);
  });

  it("rejects corrupted paths, count, seed, cup, ownership and discontinuities while accepting legacy results", () => {
    const result = modern();
    const context = { ...owner, holeId: "putting-hole", rest: { x: 8.2, y: 4.5 }, pin: { x: 12, y: 6 } };
    expect(isValidGreenPuttingForShot(result, context)).toBe(true);
    expect(isValidGreenPuttingForShot(result, { ...context, shotId: "other" })).toBe(false);
    expect(isValidGreenPuttingForShot(result, { ...context, pin: { x: 12.1, y: 6 } })).toBe(false);
    expect(isValidGreenPuttingForShot(result, { ...context, rest: { x: 8, y: 4 } })).toBe(false);
    const corruptions: Array<(copy: GreenPuttingV1) => void> = [
      (copy) => { copy.putts--; },
      (copy) => { copy.seed++; },
      (copy) => { copy.realizedSpeedFeet = -1; },
      (copy) => { copy.strokes![0]!.facts.launchAngleDegrees = 30; },
      (copy) => { copy.strokes![0]!.groundPath[1]!.point.y = Infinity; },
      (copy) => { copy.strokes![1]!.identity.shotNumber++; },
      (copy) => { copy.strokes![1]!.identity.shotId = "other-putt-2"; },
      (copy) => { copy.strokes![0]!.events.at(-1)!.kind = "hole_out"; },
      (copy) => { copy.strokes![0]!.groundTiming = undefined; },
      (copy) => { copy.strokes![1]!.units.yardsPerTile++; },
      (copy) => { copy.cup!.x++; },
      (copy) => { delete copy.strokes; },
      (copy) => { copy.fallback = "stroke_limit"; },
    ];
    for (const corrupt of corruptions) {
      const copy = structuredClone(result);
      corrupt(copy);
      expect(isValidGreenPutting(copy)).toBe(false);
    }
    const legacy = resolveAutomaticPutts({ snapshot: snapshot(), holeId: context.holeId, rest: context.rest, skills: skilled, seed: 44 });
    expect(legacy.strokes).toBeUndefined();
    expect(isValidGreenPuttingForShot(legacy, context)).toBe(true);
  });
});

it("plays the short fairway leave at either pin seam without gifting a make or putting through hazards", () => {
  const yards = Math.hypot(69 - 68.992761, 40 - 40.004202) * 10;
  expect(isShortFringePutt("fairway", yards, "green", 0)).toBe(true);
  expect(isShortFringePutt("fairway", 1.01, "green", 0)).toBe(false);
  expect(isShortFringePutt("fairway", .2, "green", 1)).toBe(false);
  for (const lie of ["water", "wetland", "sand", "rough", "out_of_bounds"]) {
    expect(isShortFringePutt(lie, .1, "green", 0)).toBe(false);
  }
  for (const rest of [{ x: 7.98, y: 3 }, { x: 8, y: 2.98 }]) {
    const value = snapshot();
    value.holes[0].pin = { x: 8, y: 3 };
    const sequence = resolveAutomaticPutts({ snapshot: value, holeId: "putting-hole", rest, skills: skilled, seed: 640,
      owner: { shotId: "short", shotNumber: 2 } });
    expect(sequence.strokes![0].from.point).toEqual(rest);
    expect(sequence.strokes!.at(-1)!.events.at(-1)!.kind).toBe("hole_out");
  }
});

it("uses a longer fringe putt only across a clear, level shared edge", () => {
  const value = snapshot();
  const pin = { x: 8, y: 3 };
  value.yardsPerTile = 10;
  value.holes[0].pin = pin;
  const canPutt = (rest: { x: number; y: number }) => isShortFringePutt("fairway",
    Math.hypot(rest.x - pin.x, rest.y - pin.y) * value.yardsPerTile, "green", 0, { snapshot: value, rest, pin });
  const rest = { x: 7.9, y: 3.3 };
  expect(canPutt(rest)).toBe(true);
  expect(canPutt({ x: 8.3, y: 2.9 })).toBe(true);
  expect(canPutt({ x: 7.7, y: 2.8 })).toBe(false);
  expect(canPutt({ x: 7.7, y: 3.01 })).toBe(false);
  expect(canPutt({ x: 7.7, y: 3.45 })).toBe(false);
  value.obstacles.push({ type: "tree", x: 7.98, y: 3.2 });
  expect(canPutt(rest)).toBe(false);
  value.obstacles = [];
  value.elevations[3 * value.width + 7] = 1;
  expect(canPutt(rest)).toBe(false);
});
