import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE } from "../models/defaults";
import type { Course, Terrain } from "../models/types";
import { playerWalkRoute, playerWalkSample } from "../playerPro/playerWalkRoute";
import type { PlayerRoundCourseSnapshot } from "../models/playerProTypes";
import { followInterval, publicStepMs } from "./followWalking";
import type { GolferRenderData, LiveBallMotionV1 } from "./types";
import type { VendorFrame } from "./vendorPatrol";

function ground(tile: Terrain = "fairway"): Course {
  return { ...DEFAULT_COURSE, width: 12, height: 10, tiles: Array(120).fill(tile), elevations: Array(120).fill(0), obstacles: [] };
}

function golfer(x: number, patch: Partial<GolferRenderData> = {}): GolferRenderData {
  return { id: 1, x, y: 4, segKind: "walk", segT: .35, shot: null, ...patch } as GolferRenderData;
}

function motion(terrain: string, active: boolean, event = "rest"): LiveBallMotionV1 {
  return { active, identity: { shotId: "T1", club: "Driver" }, groundRestTerrain: terrain,
    pose: { point: { x: 9, y: 4 } }, events: [{ kind: event }] } as unknown as LiveBallMotionV1;
}

const frame = (g: GolferRenderData) => ({ golfers: [g], vendors: [] });

describe("public follow at walking pace", () => {
  it("eases the real step, partner and vendor together without moving the ball or mutating the borrowed buffers", () => {
    const host = (x: number) => ({ id: "cart", x, y: 3, distance: x } as VendorFrame);
    const before = { golfers: [golfer(2), golfer(6, { id: 2 })], vendors: [host(5)] };
    const after = { golfers: [golfer(5.8, { id: 2 }), golfer(2.3, { ballX: 8, ballY: 4 })], vendors: [host(5.1)] };
    const saved = structuredClone([before, after]);
    const step = followInterval(ground(), 1, before, after)!;
    expect(step.duration).toBeGreaterThan(240);
    expect(step.duration).toBeLessThan(300);
    const half = step.sample(step.duration / 2);
    expect(half.golfers[0].x).toBeCloseTo(5.9);
    expect(half.golfers[1]).toMatchObject({ x: 2.15, ballX: 8, ballY: 4, followStep: true });
    expect(half.vendors[0]).toMatchObject({ x: 5.05, distance: 5.05 });
    expect(step.sample(step.duration).golfers[1].x).toBeCloseTo(2.3);
    expect([before, after]).toEqual(saved);
  });

  it("keeps rides, stationary waits, cuts, changed identities and swings on their existing clock", () => {
    for (const patch of [{ mobilityTravelMode: "riding_cart" }, { bridgeWaiting: true },
      { heldForGroup: true }, { segKind: "flight", shot: "swing" }] as const) {
      expect(followInterval(ground(), 1, frame(golfer(2, patch)), frame(golfer(2.3, patch)))).toBeUndefined();
    }
    for (const next of [golfer(2), golfer(8), golfer(2.3, { personId: "new" }), golfer(2.3, { id: 3 })]) {
      expect(followInterval(ground(), 1, frame(golfer(2)), frame(next))).toBeUndefined();
    }
  });

  it.each([["green", "rest", "ack"], ["sand", "rest", "miss"], ["water", "rest", "miss"],
    ["deep_rough", "rest", "miss"], ["green", "hole_out", "cheer"]])("acknowledges physical %s / %s once before walking", (tile, end, kind) => {
    const hit = frame(golfer(2, { segKind: "flight", shot: "swing", ballMotion: motion(tile, true, end) }));
    const rest = frame(golfer(2.3, { ballMotion: motion(tile, false, end) }));
    const beat = followInterval(ground(), 1, hit, rest)!;
    expect(beat.sample(325).golfers[0]).toMatchObject({ x: 2, followReaction: { kind } });
    expect(beat.sample(beat.duration - 100).golfers[0].x).toBeGreaterThan(2);
    expect(beat.sample(beat.duration).golfers[0].followReaction).toBeUndefined();
    expect(followInterval(ground(), 1, rest, rest)).toBeUndefined();
    expect(followInterval(ground(), 1, hit, hit)).toBeUndefined();
  });

  it("never stages a cheer from an inferred finish or before an active pickup", () => {
    const cup = frame(golfer(2, { segKind: "pause", scoredHoles: 1 }));
    expect(followInterval(ground(), 1, frame(golfer(2)), cup)).toBeUndefined();
    const hit = frame(golfer(2, { segKind: "flight", ballMotion: motion("green", true, "hole_out") }));
    const bend = frame(golfer(2, { greenAction: { kind: "pickup", target: { x: 2, y: 4 }, progress: .1 } }));
    expect(followInterval(ground(), 1, hit, bend)).toBeUndefined();
  });

  it("slows on loose ground and spreads an uphill step across the whole slope", () => {
    const a = { x: 4, y: 4 }, b = { x: 5, y: 4 }, mid = { x: 4.5, y: 4 };
    const timings = (["path", "fairway", "rough", "deep_rough", "sand"] as const).map(t => publicStepMs(ground(t), a, b));
    for (let i = 1; i < timings.length; i++) expect(timings[i]).toBeGreaterThan(timings[i - 1]);
    const slope = ground();
    slope.elevations[53] = 1;
    expect(publicStepMs(slope, a, b)).toBeGreaterThan(publicStepMs(slope, b, a));
    expect(publicStepMs(slope, a, mid)).toBeCloseTo(publicStepMs(slope, mid, b));
  });

  it("keeps true arc length and endpoints when a single Pro leg crosses sand onto a path", () => {
    const course = { ...ground("path"), yardsPerTile: 5 } as unknown as PlayerRoundCourseSnapshot;
    course.tiles.fill("sand", 0, course.tiles.length);
    for (let i = 0; i < course.tiles.length; i++) if (i % 12 >= 6) course.tiles[i] = "path";
    const from = { x: 2, y: 4.5 }, to = { x: 10, y: 4.5 };
    const route = playerWalkRoute(course, from, to, 50, "fairway")!;
    expect(route.distance).toBe(8);
    expect(route.profile!.effort).toBeGreaterThan(8);
    const half = playerWalkSample(route, .5)!;
    expect(half.point.x).toBeLessThan(6);
    expect(half.distance).toBeCloseTo(half.point.x - 2);
    expect(playerWalkSample(route, 1)).toMatchObject({ point: to, distance: 8 });
  });
});

it("keeps the bag down through a sigh and lets the more patient golfer move on first", () => {
  const bag = { x: 1, y: 4 };
  const hit = frame(golfer(2, { segKind: "flight", shot: "swing", ballMotion: motion("sand", true), standingBag: bag }));
  const rest = (patience: number) => frame(golfer(2.3, { patience, ballMotion: motion("sand", false) }));
  const quick = followInterval(ground(), 1, hit, rest(.9))!;
  const long = followInterval(ground(), 1, hit, rest(.1))!;
  expect(quick.duration).toBeLessThan(long.duration);
  expect(long.sample(670).golfers[0].standingBag).toEqual(bag);
  expect(long.sample(670).golfers[0].followReaction?.kind).toBe("miss");
  const first = quick.sample(670).golfers[0];
  expect(first.followReaction).toBeUndefined();
  expect(first.x).toBeLessThan(2);
  expect(first.standingBag).toEqual(bag);
  expect(quick.sample(quick.duration).golfers[0].standingBag).toBeUndefined();
});

it("reserves a composed cap tip for a routine finish", () => {
  const ball = motion("green", true, "hole_out");
  const finished = { ...ball, active: false, identity: { ...ball.identity, club: "Putter" } } as LiveBallMotionV1;
  const hit = frame(golfer(2, { segKind: "pause", scoredHoles: 0, ballMotion: finished,
    greenAction: { kind: "pickup", target: { x: 2, y: 4 }, progress: .98 } }));
  for (const [patience, lastHoleDelta, kind] of [[.9, 0, "ack"], [.9, -1, "cheer"], [.2, 0, "cheer"], [.2, 2, "ack"]] as const) {
    const rest = frame(golfer(2.1, { patience, lastHoleDelta, scoredHoles: 1 }));
    expect(followInterval(ground(), 1, hit, rest)!.sample(250).golfers[0].followReaction?.kind).toBe(kind);
  }
});

it("walks to a dry fringe bag before lifting it, then resumes the untouched route", () => {
  const base = { x: 3.2, y: 4 };
  const before = frame(golfer(2, { segKind: "pause", standingBag: base }));
  const after = frame(golfer(2.24, { dirX: 1, dirY: 0 }));
  const saved = structuredClone([before, after]);
  const step = followInterval(ground(), 1, before, after)!;
  const approach = step.sample(230).golfers[0];
  expect(approach.shortWalk).toBe(true);
  expect(approach.standingBag).toEqual(base);
  const lift = step.sample(1150).golfers[0];
  expect(lift.bagPickup?.base).toEqual(base);
  expect(lift.standingBag).toBeUndefined();
  expect(lift.x).toBeCloseTo(2.84);
  expect(step.sample(1900).golfers[0].bagPickup).toBeUndefined();
  expect(step.sample(step.duration).golfers[0].x).toBeCloseTo(2.24);
  expect([before, after]).toEqual(saved);
  for (const blocked of [ground("water"), ground("sand")]) {
    expect(followInterval(blocked, 1, before, after)!.duration).toBeLessThan(500);
  }
  for (const patch of [{ shortWalk: true }, { mobilityUnitMode: "pushcart" }, { detour: "service" }] as const) {
    expect(followInterval(ground(), 1, before, frame(golfer(2.24, patch)))!.duration).toBeLessThan(500);
  }
});

it("paces the observed partner's hands without slowing unrelated groups or changing the saved pose", () => {
  const response = { partnerId: 1, target: { x: 2, y: 4 }, shotId: "birdie", progress: .4, kind: "clap" as const };
  const pair = (progress: number) => ({ golfers: [golfer(2, { segKind: "pause" }),
    golfer(4, { id: 2, segKind: "pause", greenResponse: { ...response, progress } }),
    golfer(6, { id: 3, segKind: "pause" })], vendors: [] });
  const start = pair(.2), end = pair(.4);
  for (const id of [1, 2]) {
    const step = followInterval(ground(), id, start, end)!;
    expect(step.sample(step.duration / 2).golfers[1].greenResponse?.progress).toBeCloseTo(.3);
    expect(end.golfers[1].greenResponse).toEqual(response);
  }
  expect(followInterval(ground(), 3, start, end)).toBeUndefined();
});
