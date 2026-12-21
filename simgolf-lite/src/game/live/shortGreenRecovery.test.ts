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

  it("plays the next approach from relief instead of putting across another hole", () => {
    const args = fixture("rough");
    const from = { x: 15.96, y: 9.98 };
    const intent = followUpIntent({ ...args, from });
    // The exact same chip lands on the same small surface. This time
    // the active pin is a hundred yards beyond it.
    const { course, hole, capabilities } = args;
    course.holes.push({ ...hole, id: "neighbor" });
    hole.green = { x: 26, y: 10 };
    course.tiles[10 * course.width + 26] = "green";
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", modernShotModel: true, capabilities });
    const shot = resolveLiveShot({ ...args, snapshot, from, intent, seed: 6100, holeId: hole.id! });
    expect(shot.greenPutting).toBeUndefined();
    expect(shot.relief?.type).toBe("wrong_green_drop");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.lieAfter).toBe("rough");
    expect(shot.sharedOutcome?.physicalRest).not.toEqual(shot.rest);
    expect(shot.sharedOutcome?.finalPosition).toEqual(shot.rest);
    expect(followUpIntent({ ...args, snapshot, from: shot.rest, shotNumber: 4 }).club).not.toBe("Putter");
  });

  it.each([["rough", 6.5], ["fairway", 6.1]] as const)(
    "plays a legal short stroke from inside three feet in %s without choosing a lucky seed", (lie, maxMeanFeet) => {
      const args = fixture(lie);
      const pin = args.hole.green!;
      let arrivals = 0, leaveFeet = 0;
      const finishes = new Set<string>();
      for (const from of [{ x: 15.96, y: 9.98 }, { x: 16.06, y: 9.94 }, { x: 15.95, y: 10.06 }]) {
        expect(Math.hypot(from.x - pin.x, from.y - pin.y) * args.course.yardsPerTile * 3).toBeLessThan(3);
        const intent = followUpIntent({ ...args, from });
        expect(intent.club).toBe(lie === "fairway" ? "Putter" : "Chip");
        expect(intent.power).toBeGreaterThanOrEqual(.25);
        const other = followUpIntent({ ...args, from,
          capabilities: { ...args.capabilities, seed: args.capabilities.seed + 73 } });
        expect(other.target).toEqual(intent.target);
        expect(other.power).toBe(intent.power);
        for (let seed = 6100; seed < 6180; seed++) {
          const shot = resolveLiveShot({ ...args, from, intent, seed, holeId: args.hole.id! });
          arrivals += Number(shot.lieAfter === "green" || shot.holed || !!shot.greenPutting?.strokes?.at(-1)?.events.some(event => event.kind === "hole_out"));
          leaveFeet += Math.hypot(shot.rest.x - pin.x, shot.rest.y - pin.y) * args.course.yardsPerTile * 3;
          finishes.add(`${shot.rest.x},${shot.rest.y}`);
          expect(shot.penaltyStrokes).toBe(0);
          expect(shot.sharedOutcome?.impact?.power).toBe(intent.power);
        }
        expect(resolveLiveShot({ ...args, from, intent, seed: intent.previewSeed!, holeId: args.hole.id! }).rest)
          .toEqual(intent.previewRest);
      }
      expect(arrivals).toBeGreaterThanOrEqual(225);
      expect(leaveFeet / 240).toBeLessThan(maxMeanFeet);
      expect(finishes.size).toBeGreaterThan(lie === "fairway" ? 20 : 200);
    },
  );

  it("keeps longer recovery landings inside an isolated green without a short-chip search", () => {
    const args = fixture("deep_rough");
    args.course.obstacles.push({ type: "tree", x: 18, y: 12 });
    const snapshot = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    const from = { x: 20.2, y: 10.5 };
    const candidates = generateRecoveryCandidates({ ...args, snapshot, from, sampleCount: 1 });
    const selected = candidates.find((candidate) => candidate.id.endsWith("cup-chip"))!;
    expect(selected.club).toBe("Chip");
    expect(selected.target).toEqual({ x: 16.9, y: 10.5 });
    expect(selected.flightProfile).toBe("low");
    let arrivals = 0, cornerArrivals = 0;
    for (let seed = 6100; seed < 6180; seed++) {
      const input = { ...args, snapshot, from, holeId: args.hole.id!, seed };
      const outcome = resolveLiveShot({ ...input, intent: selected });
      arrivals += Number(outcome.lieAfter === "green" || outcome.holed);
      const corner = resolveLiveShot({ ...input, intent: { ...selected, target: args.hole.green! } });
      cornerArrivals += Number(corner.lieAfter === "green" || corner.holed);
      expect(outcome.penaltyStrokes).toBe(0);
    }
    expect(arrivals).toBeGreaterThanOrEqual(30);
    expect(arrivals).toBeGreaterThan(cornerArrivals);
    const ordinary = followUpIntent({ ...args, snapshot, from });
    expect(ordinary.id).not.toMatch(/follow-3-chip$/);
    const other = generateRecoveryCandidates({ ...args, snapshot, from, sampleCount: 1,
      capabilities: { ...args.capabilities, seed: 552 } }).find((candidate) => candidate.id.endsWith("cup-chip"))!;
    expect(other.target).toEqual(selected.target);
    expect(other.power).toBe(selected.power);
  });

  it.each([{ x: 16.8, y: 10.8 }, { x: 22.8, y: 10.5 }])("putts from a playable green rather than ranking another landing shot at %j", (from) => {
    const args = fixture("rough");
    for (let x = 16; x <= 23; x++) args.course.tiles[10 * args.course.width + x] = "green";
    const snapshot = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    const selected = followUpIntent({ ...args, snapshot, from, lie: "green" });
    expect(selected.club).toBe("Putter");
    expect(selected.target).toEqual(args.hole.green);
    expect(selected.style).toBe("putt");
    const committed = resolveLiveShot({ ...args, snapshot, from, lie: "green", holeId: args.hole.id!,
      seed: selected.previewSeed!, intent: selected });
    expect(committed.rest).toEqual(selected.previewRest);
    expect(committed.club).toBe("Putter");
    expect(committed.penaltyStrokes).toBe(0);
  });

  it.each([["rough", 4.5], ["fairway", 3.6]] as const)(
    "holds the small green without leaving a long first putt from %s", (lie, maxMeanYards) => {
      const args = fixture(lie);
      let arrivals = 0, leaveYards = 0;
      // Cover both sides of the corner and a range of realistic touch distances.
      for (const dx of [-.35, -.5, -.65]) for (const dy of [-.2, 0, .2, .4]) {
        const pin = args.hole.green!;
        const from = { x: pin.x + dx, y: pin.y + dy };
        const intent = followUpIntent({ ...args, from });
        for (let seed = 5500; seed < 5532; seed++) {
          const shot = resolveLiveShot({ ...args, from, intent, seed, holeId: args.hole.id! });
          expect(shot.penaltyStrokes).toBe(0);
          if (shot.lieAfter !== "green" && !shot.holed
            && !shot.greenPutting?.strokes?.at(-1)?.events.some(event => event.kind === "hole_out")) continue;
          arrivals++;
          leaveYards += Math.hypot(shot.rest.x - pin.x, shot.rest.y - pin.y) * args.course.yardsPerTile;
        }
      }
      expect(arrivals).toBeGreaterThanOrEqual(380);
      expect(leaveYards / arrivals).toBeLessThan(maxMeanYards);
    },
  );

  it("accounts for landing spread when a deep-rough side approach has a safe centerline", () => {
    const args = fixture("deep_rough");
    const from = { x: 17.890216, y: 9.747675 };
    const selected = followUpIntent({ ...args, from });
    let arrivals = 0;
    for (let seed = 6100; seed < 6180; seed++) {
      const outcome = resolveLiveShot({ ...args, from, intent: selected, seed, holeId: args.hole.id! });
      arrivals += Number(outcome.lieAfter === "green" || outcome.holed);
      expect(outcome.penaltyStrokes).toBe(0);
    }
    // The centerline-only choice held 47/80 of these independent samples.
    expect(arrivals).toBeGreaterThanOrEqual(65);
    const other = followUpIntent({ ...args, from, capabilities: { ...args.capabilities, seed: 552 } });
    expect(other.target).toEqual(selected.target);
    expect(other.power).toBe(selected.power);
  });

  it.each(["rough", "deep_rough"] as const)("leaves a playable putting arrival from very short %s beside the pin seam", (lie) => {
    const args = fixture(lie);
    let arrivals = 0;
    const starts = [{ x: 15.806526, y: 10.390461 }, { x: 16.700152, y: 9.968555 },
      { x: 15.980322, y: 9.983775 }, { x: 16.322213, y: 9.993135 }];
    for (const from of starts) {
      const selected = followUpIntent({ ...args, from });
      for (let seed = 6100; seed < 6180; seed++) {
        const outcome = resolveLiveShot({ ...args, from, intent: selected, seed, holeId: args.hole.id! });
        arrivals += Number(outcome.lieAfter === "green" || outcome.holed);
        expect(outcome.penaltyStrokes).toBe(0);
      }
      const other = followUpIntent({ ...args, from, capabilities: { ...args.capabilities, seed: 552 } });
      expect(other.target).toEqual(selected.target);
      expect(other.power).toBe(selected.power);
    }
    // Nine fixed probes include wider edge misses rather than a lucky shot seed.
    expect(arrivals).toBeGreaterThanOrEqual(310);
  });

  it.each(["north", "west"] as const)("chips onto an exposed %s edge even when the green extends on both other axes", (edge) => {
    const args = fixture("rough");
    const pin = args.hole.green!;
    const neighbor = edge === "north" ? [{ x: -1, y: 0 }, { x: 0, y: 1 }]
      : [{ x: 0, y: -1 }, { x: 1, y: 0 }];
    for (const delta of neighbor) args.course.tiles[(pin.y + delta.y) * args.course.width + pin.x + delta.x] = "green";
    // A casual golfer's 2.55-foot rough leave used to bypass the touch
    // search and chip across the seam three times before reaching green.
    const capabilities = { ...args.capabilities, seed: 2607113976, power: 28.07106931579014,
      accuracy: 30.210298072624916, irons: 38.63194715325576, shortGame: 38.85107321070158,
      recovery: 47.07003712528238, consistency: 45.6759498142565 };
    const snapshot = liveCourseSnapshot({ ...args, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true });
    const from = edge === "north" ? { x: pin.x + .059129, y: pin.y - .061218 }
      : { x: pin.x - .061218, y: pin.y + .059129 };
    const input = { ...args, capabilities, snapshot, from, shotNumber: 4, holeId: args.hole.id! };
    const selected = followUpIntent(input);
    expect(selected.id).toMatch(/follow-4-chip$/);
    expect(selected.club).toBe("Chip");
    expect(selected.power).toBeGreaterThanOrEqual(.25);
    expect(selected.flightProfile).toBe("high");
    expect(selected.style).toBe("straight_run");
    let arrivals = 0, leaveFeet = 0;
    for (let seed = 6100; seed < 6180; seed++) {
      const shot = resolveLiveShot({ ...input, intent: selected, seed });
      arrivals += Number(shot.lieAfter === "green" || shot.holed);
      leaveFeet += Math.hypot(shot.rest.x - pin.x, shot.rest.y - pin.y) * args.course.yardsPerTile * 3;
      expect(shot.penaltyStrokes).toBe(0);
      expect(shot.sharedOutcome?.impact?.power).toBe(selected.power);
    }
    expect(arrivals).toBeGreaterThanOrEqual(75);
    expect(leaveFeet / 80).toBeLessThan(10);
    const committed = resolveLiveShot({ ...input, intent: selected, seed: selected.previewSeed! });
    expect(committed.rest).toEqual(selected.previewRest);
    expect(committed.lieAfter).toBe("green");
    expect(committed.holed).toBe(false);
    const other = followUpIntent({ ...input, capabilities: { ...capabilities, seed: capabilities.seed + 1 } });
    expect(other.target).toEqual(selected.target);
    expect(other.power).toBe(selected.power);
    expect(other.flightProfile).toBe(selected.flightProfile);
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

  it("returns along the end of a short green strip without aiming at its corner", () => {
    const args = fixture("rough");
    args.course.tiles[10 * args.course.width + 15] = "green";
    const snapshot = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    const from = { x: 17.38, y: 10.97 };
    const intent = followUpIntent({ ...args, snapshot, from });
    expect(intent.id).toMatch(/follow-3-chip$/);
    let held = 0;
    for (let seed = 70; seed < 150; seed++) {
      const shot = resolveLiveShot({ ...args, snapshot, from, intent, seed, holeId: args.hole.id! });
      held += Number(shot.lieAfter === "green" || shot.holed);
      expect(shot.penaltyStrokes).toBe(0);
    }
    expect(held).toBeGreaterThanOrEqual(50);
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

  it("preserves the original 14 recovery options and preview seeds alongside two narrow exits", () => {
    const args = fixture("rough");
    args.course.obstacles.push({ type: "tree", x: 15, y: 11 });
    const snapshot = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    const candidates = generateRecoveryCandidates({ ...args, snapshot, from: { x: 14.3, y: 10 }, sampleCount: 1 });
    expect(candidates.filter(candidate => !/lane-\d+\.5$/.test(candidate.id))).toHaveLength(14);
    expect(candidates).toHaveLength(16);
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
      const collar = { x: 16.356852, y: 9.940326 };
      const starts = cross
        ? [{ x: 16.44, y: 8.8 }, { x: 18.2, y: 10.4 }, { x: 14.8, y: 10.3 }, { x: 16.3, y: 12.4 }, { x: 15.95, y: 9.8 }]
        : [{ x: 16.44, y: 8.8 }, { x: 17.2, y: 10.4 }, { x: 14.8, y: 10.3 }, { x: 16.3, y: 11.4 }, collar];
      for (const from of starts) {
        expect(args.course.tiles[Math.floor(from.y) * args.course.width + Math.floor(from.x)]).toBe(lie);
        const input = { ...args, capabilities, snapshot, from };
        const selected = followUpIntent(input);
        expect(selected.club).toBe(lie === "fairway" && from === collar ? "Putter" : "Chip");
        const identity = followUpIntent({ ...input, capabilities: { ...capabilities, seed: 733 } });
        expect(identity.target).toEqual(selected.target);
        expect(identity.power).toBe(selected.power);
        for (let seed = 8100; seed < 8140; seed++) {
          const shotArgs = { ...input, holeId: args.hole.id!, seed };
          const current = resolveLiveShot({ ...shotArgs, intent: selected });
          held += Number(current.lieAfter === "green" || current.holed || !!current.greenPutting?.strokes?.at(-1)?.events.some(event => event.kind === "hole_out"));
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

it("holds a small green from 30–35 yards under independent landing dispersion", () => {
  const args = fixture("rough");
  let arrivals = 0, fixedArrivals = 0;
  // Cover both side approaches and a diagonal return after a lateral escape.
  for (const from of [{ x: 19.2, y: 10.5 }, { x: 13, y: 10.5 }, { x: 18.3, y: 7.9 }]) {
    const selected = followUpIntent({ ...args, from });
    const fixed = fixedInsetIntent(args, from, selected);
    for (let seed = 6100; seed < 6180; seed++) {
      const input = { ...args, from, holeId: args.hole.id!, seed };
      const shot = resolveLiveShot({ ...input, intent: selected });
      const original = resolveLiveShot({ ...input, intent: fixed });
      expect(shot.penaltyStrokes).toBe(0);
      arrivals += Number(shot.lieAfter === "green" || shot.holed);
      fixedArrivals += Number(original.lieAfter === "green" || original.holed);
    }
    const other = followUpIntent({ ...args, from, capabilities: { ...args.capabilities, seed: 552 } });
    expect(other.target).toEqual(selected.target);
    expect(other.power).toBe(selected.power);
  }
  expect(arrivals).toBeGreaterThanOrEqual(180);
  expect(arrivals).toBeGreaterThan(fixedArrivals + 120);
});

it("compares softer deep-rough landings when nominal low chips hold but their spread misses", () => {
  const args = fixture("deep_rough");
  let arrivals = 0, lowArrivals = 0;
  for (const from of [{ x: 16, y: 8.5 }, { x: 14.3, y: 10 }]) {
    const selected = followUpIntent({ ...args, from });
    expect(selected.flightProfile).toBe("high");
    expect(selected.style).toBe("straight_run");
    const other = followUpIntent({ ...args, from, capabilities: { ...args.capabilities, seed: 552 } });
    expect(other.target).toEqual(selected.target);
    expect(other.power).toBe(selected.power);
    for (let seed = 6100; seed < 6180; seed++) {
      const input = { ...args, from, holeId: args.hole.id!, seed };
      const shot = resolveLiveShot({ ...input, intent: selected });
      const low = resolveLiveShot({ ...input, intent: { ...selected, style: "chip", flightProfile: "low" } });
      arrivals += Number(shot.lieAfter === "green" || shot.holed);
      lowArrivals += Number(low.lieAfter === "green" || low.holed);
      expect(shot.penaltyStrokes).toBe(0);
    }
    expect(resolveLiveShot({ ...args, from, holeId: args.hole.id!, seed: selected.previewSeed!, intent: selected }).rest)
      .toEqual(selected.previewRest);
  }
  expect(arrivals).toBeGreaterThanOrEqual(130);
  expect(arrivals).toBeGreaterThan(lowArrivals + 100);
});

it("leaves a carry margin on a wet apron while preserving real short misses", () => {
  const args = fixture("rough");
  const { course, capabilities } = args;
  for (let y = 9; y <= 11; y++) {
    for (let x = 16; x <= 18; x++) course.tiles[y * course.width + x] = "green";
    course.tiles[y * course.width + 15] = "water";
  }
  const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", modernShotModel: true, capabilities });
  let wet = 0, onGreen = 0;
  for (const from of [{ x: 14.3, y: 10.2 }, { x: 13.8, y: 9.4 }, { x: 14.6, y: 11.35 }]) {
    const input = { ...args, from, snapshot, holeId: "short" };
    const last = resolveLiveShot({ ...input, seed: 1300, intent: followUpIntent(input) });
    const intent = followUpIntent({ ...input, recentOutcomes: [{ ...last, from: { x: 3, y: 9 }, rest: from,
      club: "7 Iron", penaltyStrokes: 0 }] });
    expect(intent.target.x).toBeGreaterThan(16.1);
    for (let seed = 1300; seed < 1332; seed++) {
      const result = resolveLiveShot({ ...input, seed, intent });
      wet += Number(result.penaltyStrokes > 0);
      onGreen += Number(result.lieAfter === "green");
    }
  }
  expect(wet).toBeLessThan(16);
  expect(wet).toBeGreaterThan(0);
  expect(onGreen).toBeGreaterThan(80);
});
