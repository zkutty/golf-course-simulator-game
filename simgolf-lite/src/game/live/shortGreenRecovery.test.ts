import { describe, expect, it } from "vitest";
import type { Course, Point } from "../models/types";
import { createGreenProgram } from "../greens/greenSurface";
import type { ShotIntent } from "./m47Types";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent, generateRecoveryCandidates } from "./strategicOptions";

const personality = { skill: .7, consistency: .7, patience: .5, spendPropensity: .5,
  prefs: { difficulty: 0, scenery: 0, price: 0 } };
function fixture(lie: "fairway" | "rough" | "deep_rough") {
  const width = 30, height = 20, pin = { x: 16, y: 10 };
  const course: Course = { name: "Small green run-up", width, height,
    tiles: new Array(width * height).fill(lie), elevations: new Array(width * height).fill(0),
    holes: [{ id: "short", tee: { x: 1, y: 10 }, green: pin, parMode: "MANUAL", parManual: 3 }],
    obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 60, condition: .8 };
  course.tiles[pin.y * width + pin.x] = "green";
  const capabilities = createGolferCapabilities({ personality, seed: 551 });
  const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", modernShotModel: true, capabilities });
  return { course, hole: course.holes[0], capabilities, snapshot, personality, lie, shotNumber: 3 };
}
function fixedInsetIntent(args: ReturnType<typeof fixture>, from: Point, selected: ShotIntent): ShotIntent {
  const center = { x: 16.5, y: 10.5 }, length = Math.hypot(center.x - from.x, center.y - from.y);
  const allowance = Math.min(.42, 4 / args.course.yardsPerTile, length * .5);
  const target = { x: center.x - (center.x - from.x) / length * allowance,
    y: center.y - (center.y - from.y) / length * allowance };
  return { ...selected, target, power: Math.max(.25, Math.min(1.08,
    Math.hypot(target.x - from.x, target.y - from.y) * 10 / args.snapshot.distanceProfile!.clubCarryYards.chip)) };
}

describe("small-green physical landing selection", () => {
  it.each(["fairway", "rough"] as const)("changes line after two stalled %s chips on a broad green", (lie) => {
    const args = fixture(lie);
    const { course, hole, capabilities } = args;
    for (let y = 9; y <= 11; y++) for (let x = 16; x <= 18; x++) {
      course.tiles[y * course.width + x] = "green";
    }
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", modernShotModel: true, capabilities });
    const from = { x: 15.89, y: 9.72 };
    const input = { ...args, snapshot, from, holeId: hole.id! };
    const normal = followUpIntent(input);
    const shot = resolveLiveShot({ ...input, intent: normal, seed: 70603 });
    const aim = { x: 16, y: 10 };
    const other = { x: 15.8, y: 10.34 };
    const first = { ...shot, from, rest: other, aim, club: "Chip", penaltyStrokes: 0 };
    const second = { ...first, from: other, rest: from };
    const retry = followUpIntent({ ...input, recentOutcomes: [first, second] });
    expect(retry.club).toBe("Chip");
    expect(retry.target).not.toEqual(normal.target);
    expect(followUpIntent({ ...input, recentOutcomes: [second] })).toEqual(normal);
    expect(followUpIntent({ ...input, recentOutcomes: [{ ...first, penaltyStrokes: 1 }, second] })).toEqual(normal);
    expect(followUpIntent({ ...input, recentOutcomes: [{ ...first, aim: other }, second] })).toEqual(normal);
    const played = resolveLiveShot({ ...input, intent: retry, seed: retry.previewSeed! });
    expect(played.rest).toEqual(retry.previewRest);
    expect(played.lieAfter).toBe("green");
  });

  it.each([
    { approach: "side", from: { x: 14.8, y: 10.5 } },
    { approach: "corner", from: { x: 15.35, y: 9.35 } },
  ])("holds the active one-tile green from the $approach under independent dispersion", ({ from }) => {
    const args = fixture("rough");
    const selected = followUpIntent({ ...args, from });
    const input = { ...args, from, holeId: args.hole.id!, intent: selected };
    expect(selected.club).toBe("Chip");
    const committed = resolveLiveShot({ ...input, seed: selected.previewSeed! });
    expect(committed.rest).toEqual(selected.previewRest);
    expect(committed.lieAfter).toBe("green");

    let arrivals = 0;
    for (let seed = 1300; seed < 1340; seed++) {
      const outcome = resolveLiveShot({ ...input, seed });
      expect(outcome.penaltyStrokes).toBe(0);
      if (outcome.lieAfter === "green" || outcome.holed) arrivals++;
    }
    expect(arrivals).toBeGreaterThanOrEqual(30);
    const otherIdentity = followUpIntent({ ...args, from, capabilities: { ...args.capabilities, seed: 552 } });
    expect(otherIdentity.target).toEqual(selected.target);
    expect(otherIdentity.power).toBe(selected.power);
  });

  it.each(["mixed turf", "elevation", "obstacle"] as const)("keeps the established corner landing beside %s", (feature) => {
    const args = fixture("rough");
    const fringe = 9 * args.course.width + 17;
    if (feature === "mixed turf") args.course.tiles[fringe] = "fairway";
    if (feature === "elevation") args.course.elevations[fringe] = 1;
    if (feature === "obstacle") args.course.obstacles.push({ type: "tree", x: 17.5, y: 9.3 });
    const snapshot = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    const selected = followUpIntent({ ...args, snapshot, from: { x: 15.35, y: 9.35 } });
    expect(selected.club).toBe("Chip");
    expect(selected.flightProfile).toBe("low");
    expect(Math.floor(selected.target.x)).toBe(16);
    expect(Math.floor(selected.target.y)).toBe(10);
  });

  it.each(["fairway", "rough", "deep_rough"] as const)("improves independent-seed green arrivals from %s without changing physical outcomes", (lie) => {
    const args = fixture(lie);
    let arrivals = 0, priorArrivals = 0;
    for (const from of [{ x: 14.3, y: 10 }, { x: 17.5, y: 10.2 }, { x: 16, y: 8.5 }, { x: 16.1, y: 11.6 }]) {
      const selected = followUpIntent({ ...args, from });
      expect(selected.club).toBe("Chip");
      expect(selected.power).toBeGreaterThanOrEqual(.25);
      expect(selected.power).toBeLessThanOrEqual(1.15);
      const fixed = fixedInsetIntent(args, from, selected);
      for (let seed = 1300; seed < 1340; seed++) {
        const input = { ...args, from, holeId: args.hole.id!, seed };
        const current = resolveLiveShot({ ...input, intent: selected });
        const prior = resolveLiveShot({ ...input, intent: fixed });
        arrivals += Number(current.lieAfter === "green" || current.holed);
        priorArrivals += Number(prior.lieAfter === "green" || prior.holed);
        expect(current.penaltyStrokes).toBe(0);
      }
      const input = { ...args, from, holeId: args.hole.id!, seed: selected.previewSeed!, intent: selected };
      expect(resolveLiveShot(input).rest).toEqual(selected.previewRest);
      expect(followUpIntent({ ...args, from }).target).toEqual(selected.target);
      // Change only the stochastic identity: geometry cannot chase a lucky preview.
      const otherIdentity = followUpIntent({ ...args, from,
        capabilities: { ...args.capabilities, seed: args.capabilities.seed + 1 } });
      expect(otherIdentity.target).toEqual(selected.target);
      expect(otherIdentity.power).toBe(selected.power);
    }
    expect(arrivals).toBeGreaterThan(priorArrivals);
    expect(arrivals).toBeGreaterThan(80);
  });

  it("reduces short rough-chip leave distance while retaining independent-seed green arrivals", () => {
    const args = fixture("rough");
    let arrivals = 0, farther = 0, lowFarther = 0, leave = 0, lowLeave = 0;
    const starts = [{ x: 15.8, y: 10.2 }, { x: 15.6, y: 10.1 },
      { x: 16.1, y: 9.6 }, { x: 15.95, y: 10.65 }, { x: 16.65, y: 9.95 }];
    for (const from of starts) {
      const selected = followUpIntent({ ...args, from });
      expect(selected.club).toBe("Chip");
      expect(selected.power).toBeGreaterThanOrEqual(.25);
      const initial = Math.hypot(from.x - args.hole.green!.x, from.y - args.hole.green!.y);
      expect(initial * args.course.yardsPerTile).toBeLessThanOrEqual(8);
      const otherIdentity = followUpIntent({ ...args, from,
        capabilities: { ...args.capabilities, seed: args.capabilities.seed + 73 } });
      expect(otherIdentity.target).toEqual(selected.target);
      expect(otherIdentity.power).toBe(selected.power);
      expect(otherIdentity.flightProfile).toBe(selected.flightProfile);
      for (let seed = 6100; seed < 6180; seed++) {
        const input = { ...args, from, holeId: args.hole.id!, seed };
        const outcome = resolveLiveShot({ ...input, intent: selected });
        const low = resolveLiveShot({ ...input,
          intent: { ...selected, style: "chip", flightProfile: "low" } });
        const distanceToCup = (point: Point) => Math.hypot(point.x - args.hole.green!.x, point.y - args.hole.green!.y);
        arrivals += Number(outcome.lieAfter === "green" || outcome.holed);
        farther += Number(distanceToCup(outcome.rest) > initial);
        lowFarther += Number(distanceToCup(low.rest) > initial);
        leave += distanceToCup(outcome.rest);
        lowLeave += distanceToCup(low.rest);
        expect(outcome.penaltyStrokes).toBe(0);
        expect(outcome.sharedOutcome?.impact?.power).toBe(selected.power);
      }
      expect(resolveLiveShot({ ...args, from, holeId: args.hole.id!, seed: selected.previewSeed!, intent: selected }).rest)
        .toEqual(selected.previewRest);
    }
    expect(arrivals).toBeGreaterThanOrEqual(320);
    expect(farther).toBeLessThan(lowFarther * .8);
    expect(leave).toBeLessThan(lowLeave * .85);
  });

  it.each(["rough", "deep_rough"] as const)("plays to an exposed corner of a larger green from %s", (lie) => {
    const args = fixture(lie);
    for (let x = 16; x <= 18; x++) for (let y = 10; y <= 12; y++) {
      args.course.tiles[y * args.course.width + x] = "green";
    }
    const snapshot = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    let held = 0;
    for (const from of [{ x: 15.2, y: 10 }, { x: 16, y: 9.2 }, { x: 15.6, y: 9.8 }, { x: 14.8, y: 10 }]) {
      const intent = followUpIntent({ ...args, snapshot, from });
      expect(intent.club).toBe("Chip");
      for (let seed = 70; seed < 110; seed++) {
        const shot = resolveLiveShot({ ...args, snapshot, from, intent, seed, holeId: args.hole.id! });
        if (shot.lieAfter === "green" || shot.holed) held++;
        expect(shot.penaltyStrokes).toBe(0);
      }
    }
    expect(held).toBeGreaterThanOrEqual(130);
  });

  it("uses a legal higher stopping shot only when the low centerline cannot hold the green", () => {
    const args = fixture("rough");
    args.course.yardsPerTile = 3;
    args.course.greenProgram = createGreenProgram("championship");
    args.course.greenProgram.targetSpeedFeet = 15;
    args.snapshot = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    const from = { x: 15.95, y: 10.2 };
    const selected = followUpIntent({ ...args, from });
    expect(selected.club).toBe("Chip");
    expect(selected.style).toBe("straight_run");
    expect(selected.flightProfile).toBe("high");
    const outcome = resolveLiveShot({ ...args, from, holeId: args.hole.id!, seed: selected.previewSeed!, intent: selected });
    expect(outcome.shotStyle).toBe("straight_run");
    expect(outcome.flightProfile).toBe("high");
    expect(outcome.sharedOutcome?.impact?.style).toBe("straight_run");
    expect(outcome.rest).toEqual(selected.previewRest);
    let highArrivals = 0, lowArrivals = 0;
    for (let seed = 2900; seed < 2980; seed++) {
      const input = { ...args, from, holeId: args.hole.id!, seed };
      const high = resolveLiveShot({ ...input, intent: selected });
      const low = resolveLiveShot({ ...input, intent: { ...selected, style: "chip", flightProfile: "low" } });
      highArrivals += Number(high.lieAfter === "green");
      lowArrivals += Number(low.lieAfter === "green");
    }
    expect(highArrivals).toBeGreaterThan(lowArrivals);
    args.course.obstacles.push({ type: "tree", ...selected.target });
    const obstructed = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    const candidates = generateRecoveryCandidates({ ...args, snapshot: obstructed, from, sampleCount: 1 });
    const cupChip = candidates.find((candidate) => candidate.id.endsWith("cup-chip"));
    expect(cupChip).toBeDefined();
    expect(cupChip?.style).toBe("chip");
    expect(cupChip?.flightProfile).toBe("low");
    const ordinary = followUpIntent({ ...fixture("rough"), from: { x: 14.3, y: 10 } });
    expect(ordinary.style).toBe("chip");
    expect(ordinary.flightProfile).toBe("low");
  });

  it("keeps landing selection on playable ground beside water", () => {
    const args = fixture("fairway");
    for (let y = 9; y <= 11; y++) args.course.tiles[y * args.course.width + 15] = "water";
    const snapshot = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    const from = { x: 14.3, y: 10 };
    const selected = followUpIntent({ ...args, snapshot, from });
    expect(selected.club).toBe("Chip");
    expect(snapshot.tiles[Math.floor(selected.target.y) * snapshot.width + Math.floor(selected.target.x)]).toBe("green");
    const committed = resolveLiveShot({ ...args, snapshot, from, holeId: args.hole.id!, seed: selected.previewSeed!, intent: selected });
    expect(committed.sharedOutcome?.collision.kind).toBe("none");
    expect(committed.rest).toEqual(selected.previewRest);
  });

  it("finishes on the requested green when another hole is nearer the ball", () => {
    const args = fixture("rough");
    const adjacentPin = { x: 14, y: 9 };
    args.course.holes.unshift({ id: "adjacent", tee: { x: 1, y: 9 }, green: adjacentPin,
      parMode: "MANUAL", parManual: 3 });
    args.course.tiles[adjacentPin.y * args.course.width + adjacentPin.x] = "green";
    const snapshot = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    const from = { x: 14.3, y: 10 };
    const selected = followUpIntent({ ...args, snapshot, from });
    const outcome = resolveLiveShot({ ...args, snapshot, from, holeId: args.hole.id!, seed: selected.previewSeed!, intent: selected });
    expect(outcome.holeId).toBe("short");
    expect(outcome.lieAfter).toBe("green");
    expect([Math.floor(outcome.rest.x), Math.floor(outcome.rest.y)]).toEqual([16, 10]);
    expect(snapshot.holes.find((hole) => hole.id === "adjacent")?.pin).toEqual(adjacentPin);
  });

  it("retains the existing recovery option count and preview seeds", () => {
    const args = fixture("rough");
    args.course.obstacles.push({ type: "tree", x: 15, y: 11 });
    const snapshot = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    const candidates = generateRecoveryCandidates({ ...args, snapshot, from: { x: 14.3, y: 10 }, sampleCount: 1 });
    expect(candidates.length).toBeGreaterThan(1);
    expect(candidates).toHaveLength(14);
    for (const candidate of candidates) {
      let hash = 2166136261;
      const input = `${args.capabilities.seed}:${candidate.id}:0`;
      for (let index = 0; index < input.length; index++) {
        hash ^= input.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
      }
      expect(candidate.previewSeed).toBe(hash >>> 0);
    }
  });
});


describe("independent short-green decision trials", () => {
  it("compares identical lies across skills without using future swing seeds", () => {
    let held = 0, trials = 0;
    for (const cross of [false, true]) for (const skill of [.25, .55, .85]) for (const lie of ["fairway", "rough"] as const) {
      const args = fixture(lie);
      if (cross) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        args.course.tiles[(10 + dy) * args.course.width + 16 + dx] = "green";
      }
      const capabilities = createGolferCapabilities({ personality: { ...personality, skill, consistency: skill }, seed: 551 });
      const snapshot = liveCourseSnapshot({ ...args, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true });
      const starts = cross
        ? [{ x: 16.44, y: 8.8 }, { x: 18.2, y: 10.4 }, { x: 14.8, y: 10.3 }, { x: 16.3, y: 12.4 }, { x: 15.95, y: 9.8 }]
        : [{ x: 16.44, y: 8.8 }, { x: 17.2, y: 10.4 }, { x: 14.8, y: 10.3 }, { x: 16.3, y: 11.4 }, { x: 16.356852, y: 9.940326 }];
      for (const from of starts) {
        expect(args.course.tiles[Math.floor(from.y) * args.course.width + Math.floor(from.x)]).toBe(lie);
        const input = { ...args, capabilities, snapshot, from };
        const selected = followUpIntent(input);
        expect(selected.club).toBe("Chip");
        const identity = followUpIntent({ ...input, capabilities: { ...capabilities, seed: 733 } });
        expect(identity.target).toEqual(selected.target);
        expect(identity.power).toBe(selected.power);
        for (let seed = 8100; seed < 8140; seed++) {
          const shotArgs = { ...input, holeId: args.hole.id!, seed };
          const current = resolveLiveShot({ ...shotArgs, intent: selected });
          held += Number(current.lieAfter === "green" || current.holed);
          trials++;
          expect(current.penaltyStrokes).toBe(0);
        }
      }
    }
    expect(trials).toBe(2400);
    expect(held).toBeGreaterThanOrEqual(trials * .94);
  });
});


it.each([100, 120])("uses a proportionate club for an open modern %i-yard rough approach", (yards) => {
  const args = fixture("rough");
  const from = { x: 16 - yards / 10, y: 10 };
  const candidates = generateRecoveryCandidates({ ...args, from, sampleCount: 1 });
  const direct = candidates.filter(candidate => Math.hypot(candidate.target.x - args.hole.green!.x, candidate.target.y - args.hole.green!.y) < .01);
  expect(direct.length).toBeGreaterThan(0);
  expect(direct.every(candidate => !["Driver", "3 Wood"].includes(candidate.club))).toBe(true);
});
