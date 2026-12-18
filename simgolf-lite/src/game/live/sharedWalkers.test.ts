import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import type { Course } from "../models/types";
import { createRetainedShotMotion } from "../rules/shotMotion";
import { createLiveState, liveRenderData } from "./simulation";
import { companyGround } from "./companyGround";
import { cupReturnTime, cupWaitingSlot } from "./cupSpacing";
import type { Golfer, Segment } from "./types";

const origin = { x: 10, y: 10 };
const walk: Segment = { kind: "walk", holeIndex: 0, from: { x: 4, y: 10 }, to: { x: 16, y: 10 }, dur: 2 };
function party() {
  const course: Course = { name: "Park", width: 24, height: 24, tiles: Array(576).fill("fairway"),
    elevations: Array(576).fill(0), obstacles: [], buildings: [], baseGreenFee: 25, condition: 1, yardsPerTile: 10,
    holes: [{ tee: walk.from, green: origin, parMode: "MANUAL", parManual: 3 }] };
  const state = createLiveState(course, DEFAULT_WORLD, 0);
  state.golfers = [1, 2, 3, 4].map((id): Golfer => ({
    id, name: "Walker", groupId: "booked", courseId: "club", archetype: "casual", color: "#445511",
    personality: { skill: .5, consistency: .5, patience: .5, spendPropensity: .5, prefs: { difficulty: 0, scenery: 0, price: 0 } },
    segments: [walk], segIndex: 0, segElapsed: 1, pos: { ...origin }, ball: null,
    holePar: [3], holeStrokes: [3], scoredHoles: 0, currentHole: 0, strokes: 0, scoreToPar: 0,
    mood: .7, thought: null, thoughtUntil: 0, finished: false, spent: 0, wallet: 40, purchasedSegmentIndexes: [],
  }));
  return { state, course, players: state.golfers };
}

function shortPutt(id: number): Segment[] {
  const at = (x: number) => ({ point: { x, y: 10 }, heightYards: 0 });
  const from = at(10), to = at(10.1);
  const motion = createRetainedShotMotion({
    identity: { shotId: String(id), holeId: "one", shotNumber: 3, seed: id, club: "Putter", style: "stock", modelVersion: "test" },
    yardsPerTile: 10, from, landing: from, physicalRest: to, flight: null, rollPath: [from, to], holed: true,
  })!;
  const wait: Segment = { kind: "pause", from: origin, to: origin, dur: 2, holeIndex: 0 };
  return [wait, { ...wait, dur: .3 }, { kind: "flight", from: origin, to: to.point, motion, shot: "putt", dur: .3, holeIndex: 0 }];
}

describe("room for playing partners", () => {
  it("keeps a stable order along a shared leg without moving the route or the balls", () => {
    const { state, course, players } = party();
    players[0].mobilityMode = "pushcart";
    const before = structuredClone(players);
    const rows = liveRenderData(state, [], course);
    expect(new Set(rows.map(r => r.y)).size).toBe(4);
    expect(rows.every(r => r.ballX == null && r.ballY == null && companyGround(course, r))).toBe(true);
    expect(players).toEqual(before);
    players.reverse();
    expect(liveRenderData(state, [], course).reverse()).toEqual(rows);
    for (const g of players) { g.segElapsed = walk.dur; g.pos = walk.to; }
    for (const r of liveRenderData(state, rows, course)) expect(r).toMatchObject(walk.to);
  });
  it.each([10, 16])("opens an outside lane gradually past a bunker with the cup at x=%i", cupX => {
    const { state, course, players } = party();
    course.holes[0].green = { x: cupX, y: 10 };
    course.tiles[11 * course.width + 7] = "sand";
    // Four different ball endpoints keep the approach on proximity lanes.
    for (const g of players) g.segments = [{ ...walk, to: { x: 12 + g.id, y: 10 } }];
    const samples = [7.24, 7.57, 7.9].map(x => {
      for (const g of players) {
        g.pos = { x, y: 10 };
        g.segElapsed = walk.dur * (x - walk.from.x) / (g.segments[0].to.x - walk.from.x);
      }
      const row = liveRenderData(state, [], course)[3];
      expect(companyGround(course, row, true)).toBe(true);
      return row;
    });
    expect(samples[0].y).toBeLessThan(10.5);
    expect(samples[2].y).toBeGreaterThan(11.3);
    for (let i = 1; i < samples.length; i++) {
      expect(Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y)).toBeLessThan(.8);
    }
  });

  it("lets the outside lane reopen gradually when a walk leaves deep rough", () => {
    const { state, course, players } = party();
    course.tiles[10 * course.width + 7] = "deep_rough";
    for (const g of players) g.segments = [{ ...walk, to: { x: 12 + g.id, y: 10 } }];
    const samples = [7.4, 7.73, 8.06].map(x => {
      for (const g of players) {
        g.pos = { x, y: 10 };
        g.segElapsed = walk.dur * (x - walk.from.x) / (g.segments[0].to.x - walk.from.x);
      }
      return liveRenderData(state, [], course)[3];
    });
    expect(samples[0].y).toBe(10);
    expect(samples[2].y).toBeGreaterThan(11);
    for (const [i, row] of samples.slice(1).entries()) {
      expect(companyGround(course, row, true)).toBe(true);
      expect(Math.hypot(row.x - samples[i].x, row.y - samples[i].y)).toBeLessThan(1);
    }
  });

  it("keeps a clear side step when a bunker still blocks the trailing foot", () => {
    const { state, course, players } = party();
    course.tiles[9 * course.width + 7] = "sand";
    for (const g of players) g.segments = [{ ...walk, to: { x: 12 + g.id, y: 10 } }];
    const [leaving, clear] = [7.67, 8].map(x => {
      for (const g of players) {
        g.pos = { x, y: 10 };
        g.segElapsed = walk.dur * (x - walk.from.x) / (g.segments[0].to.x - walk.from.x);
      }
      const row = liveRenderData(state, [], course)[0];
      expect(companyGround(course, row, true)).toBe(true);
      return row;
    });
    expect(Math.hypot(clear.x - leaving.x, clear.y - leaving.y)).toBeLessThan(.8);
  });

  it("keeps folded outside walkers readable beside partners on clear turf", () => {
    const { state, course, players } = party();
    course.obstacles.push({ x: 10, y: 11.3, type: "tree" });
    for (const g of players) {
      g.segments = [{ ...walk, to: { x: 12 + g.id, y: 10 } }];
      g.segElapsed = walk.dur * (origin.x - walk.from.x) / (g.segments[0].to.x - walk.from.x);
    }
    const before = structuredClone(players), rows = liveRenderData(state, [], course);
    const inside = rows[2], outside = rows[3];
    expect(rows.every(r => companyGround(course, r, true))).toBe(true);
    expect(Math.hypot(inside.x - outside.x, inside.y - outside.y)).toBeGreaterThan(.45);
    // Check the normal-zoom isometric silhouettes, not just ground distance.
    const dx = Math.abs(outside.x - inside.x + outside.y - inside.y);
    const dy = Math.abs(outside.x - inside.x - (outside.y - inside.y));
    const overlap = Math.max(0, 26 - dx * 32) * Math.max(0, 39 - dy * 16);
    expect(overlap).toBeLessThan(26 * 39 * .35);
    expect(players).toEqual(before);
  });

  it("keeps a partially folded lane readable from both isometric sides", () => {
    const { state, course, players } = party();
    course.obstacles.push({ x: 10, y: 11.9, type: "tree" });
    for (const g of players) {
      g.segments = [{ ...walk, to: { x: 12 + g.id, y: 10 } }];
      g.segElapsed = walk.dur * (origin.x - walk.from.x) / (g.segments[0].to.x - walk.from.x);
    }
    const before = structuredClone(players), rows = liveRenderData(state, [], course);
    const inside = rows[2], outside = rows[3];
    const a = Math.abs(outside.x - inside.x + outside.y - inside.y);
    const b = Math.abs(outside.x - inside.x - (outside.y - inside.y));
    for (const [dx, dy] of [[a, b], [b, a]]) {
      expect(Math.max(0, 26 - dx * 32) * Math.max(0, 39 - dy * 16)).toBeLessThan(26 * 39 * .35);
    }
    expect(rows.every(r => companyGround(course, r, true))).toBe(true);
    expect(players).toEqual(before);
  });

  it("keeps a nearby follower in their lane as partners fork toward their balls", () => {
    const { state, course, players } = party();
    const follower = players[3];
    const before = liveRenderData(state, [], course)[3];
    for (const g of players.slice(0, 3)) {
      g.segments = [{ ...walk, from: origin, to: { x: 10 + g.id, y: 10 + g.id } }];
      g.pos = { x: 10.2, y: 10.2 };
      g.segElapsed = .2 * walk.dur / g.id;
    }
    follower.pos = { x: 10.3, y: 10 };
    follower.segElapsed += .05;
    const next = liveRenderData(state, [], course)[3];
    expect(Math.hypot(next.x - before.x, next.y - before.y)).toBeLessThan(.6);
    expect(next.y).toBeGreaterThan(11);
    expect(next.y).toBeLessThan(before.y);
  });

  it.each([0, 1, 2, 3])("keeps booked sides when only two partners share a diagonal bend (%i)", turn => {
    const { state, course, players } = party();
    const angle = Math.PI / 4 + turn * Math.PI / 2, dx = Math.cos(angle), dy = Math.sin(angle);
    const rotate = (x: number, y: number) => ({ x: 10 + dx * x - dy * y, y: 10 + dy * x + dx * y });
    for (const g of players) {
      g.segments = [
        { ...walk, from: rotate(-6, 0), to: rotate(6, 0) },
        { ...walk, from: rotate(6, 0), to: rotate(6, g.id < 3 ? 5 : 5 + g.id) },
      ];
    }
    const before = structuredClone(players), rows = liveRenderData(state, [], course);
    const side = (row: typeof rows[number]) => (row.y - 10) * dx - (row.x - 10) * dy;
    expect(side(rows[1])).toBeLessThan(-.3);
    expect(side(rows[2])).toBeGreaterThan(.3);
    expect(rows.every(r => companyGround(course, r, true))).toBe(true);
    expect(players).toEqual(before);
    players.reverse();
    expect(liveRenderData(state, [], course).reverse()).toEqual(rows);
  });

  it("keeps diagonal partners readable as different walking speeds bring them alongside", () => {
    const { state, course, players } = party();
    course.holes[0].green = { x: 22, y: 22 };
    for (const g of players) {
      const delta = g.id === 3 ? .76 / Math.SQRT2 : 0;
      g.pos = { x: 10 + delta, y: 10 + delta };
      g.segments = [{ ...walk, from: { x: 2, y: 2 }, to: { x: 20 + g.id, y: 20 + g.id } }];
      g.segElapsed = walk.dur * (g.pos.x - 2) / (18 + g.id);
    }
    const before = structuredClone(players), rows = liveRenderData(state, [], course);
    const a = rows[1], b = rows[2];
    const x = Math.abs(a.x - b.x + a.y - b.y), y = Math.abs(a.x - b.x - a.y + b.y);
    for (const [dx, dy] of [[x, y], [y, x]]) {
      expect(Math.max(0, 26 - dx * 32) * Math.max(0, 39 - dy * 16)).toBeLessThan(26 * 39 * .35);
    }
    expect(rows.every(r => companyGround(course, r, true))).toBe(true);
    expect(players).toEqual(before);
  });
  it.each([0, 1, 2, 3])("opens readable diagonal lanes after the tee release (%i)", turn => {
    const { state, course, players } = party();
    const angle = Math.PI / 4 + turn * Math.PI / 2, dx = Math.cos(angle), dy = Math.sin(angle);
    const point = (along: number) => ({ x: 10 + dx * along, y: 10 + dy * along });
    course.holes[0].green = point(12);
    for (const g of players) {
      // Let a faster partner nearly cancel the original alternating stride.
      const delta = g.id === 3 ? .99 : 0;
      const from = point(-8), to = point(8 + g.id);
      g.pos = point(delta);
      g.segments = [{ ...walk, from, to }];
      g.segElapsed = walk.dur * (8 + delta) / (16 + g.id);
    }
    const before = structuredClone(players), rows = liveRenderData(state, [], course);
    const a = rows[1], b = rows[2];
    const x = Math.abs(a.x - b.x + a.y - b.y), y = Math.abs(a.x - b.x - a.y + b.y);
    for (const [dx, dy] of [[x, y], [y, x]]) {
      expect(Math.max(0, 26 - dx * 32) * Math.max(0, 39 - dy * 16)).toBeLessThan(26 * 39 * .35);
    }
    expect(rows.every(r => companyGround(course, r, true))).toBe(true);
    expect(players).toEqual(before);
    players.reverse();
    expect(liveRenderData(state, [], course).reverse()).toEqual(rows);
  });

  it("opens stride separation after departure before diagonal partners catch up", () => {
    const { state, course, players } = party();
    course.holes[0].green = { x: 22, y: 22 };
    for (const g of players) {
      const delta = g.id === 3 ? .5 / Math.SQRT2 : 0;
      g.pos = { x: 2 + 2.5 / Math.SQRT2 + delta, y: 2 + 2.5 / Math.SQRT2 + delta };
      g.segments = [{ ...walk, from: { x: 2, y: 2 }, to: { x: 20 + g.id, y: 20 + g.id } }];
      g.segments.unshift({ kind: "pause", from: { x: 2, y: 2 }, to: { x: 2, y: 2 }, dur: 1, holeIndex: 0 });
      g.segIndex = 1;
      g.segElapsed = walk.dur * (g.pos.x - 2) / (18 + g.id);
    }
    const before = structuredClone(players), rows = liveRenderData(state, [], course);
    const a = rows[1], b = rows[2];
    const x = Math.abs(a.x - b.x + a.y - b.y), y = Math.abs(a.x - b.x - a.y + b.y);
    for (const [dx, dy] of [[x, y], [y, x]]) {
      expect(Math.max(0, 26 - dx * 32) * Math.max(0, 39 - dy * 16)).toBeLessThan(26 * 39 * .35);
    }
    expect(rows.every(r => companyGround(course, r, true))).toBe(true);
    expect(players).toEqual(before);
  });

  it.each([0, 1, 2, 3])("keeps straight departures readable while the tee stagger releases (%i)", turn => {
    const { state, course, players } = party();
    const dx = [1, 0, -1, 0][turn], dy = [0, 1, 0, -1][turn];
    const point = (along: number) => ({ x: 10 + dx * along, y: 10 + dy * along });
    for (const g of players) {
      const from = point(-6);
      g.segments = [{ kind: "pause", from, to: from, dur: 1, holeIndex: 0 },
        { ...walk, from, to: point(3 + g.id) }];
      g.segIndex = 1;
      g.pos = point(-2.6);
      g.segElapsed = walk.dur * 3.4 / (9 + g.id);
    }
    const before = structuredClone(players), rows = liveRenderData(state, [], course);
    const a = rows[0], b = rows[1];
    expect(Math.abs((a.x - b.x) * dx + (a.y - b.y) * dy)).toBeLessThan(.4);
    const x = Math.abs(a.x - b.x + a.y - b.y), y = Math.abs(a.x - b.x - a.y + b.y);
    for (const [dx, dy] of [[x, y], [y, x]]) {
      expect(Math.max(0, 26 - dx * 32) * Math.max(0, 39 - dy * 16)).toBeLessThan(26 * 39 * .35);
    }
    expect(rows.every(r => companyGround(course, r, true))).toBe(true);
    expect(players).toEqual(before);
    players.reverse();
    expect(liveRenderData(state, [], course).reverse()).toEqual(rows);
  });

  it("gives a blocked arrival room to wait without a jump when play resumes", () => {
    const { state, course, players } = party();
    state.groups = [{ id: "booked", courseId: "club", bookedAt: 0, startedAt: 0, golferIds: [1, 2, 3, 4],
      waitMinutes: 1, blocked: true, interventions: 0, pickups: 0, finishedAt: null }];
    for (const g of players) { g.segElapsed = .05; g.pos = { x: 4.3, y: 10 }; }
    const rows = liveRenderData(state, [], course);
    const positions = rows.map(r => r.y);
    expect(new Set(positions).size).toBe(4);
    expect(rows.every(r => r.heldForGroup)).toBe(true);
    state.groups[0].blocked = false;
    expect(liveRenderData(state, rows, course).map(r => r.y)).toEqual(positions);
    expect(rows.every(r => !r.heldForGroup)).toBe(true);
  });
  it("never fans out across water, under trees, into another party or alongside a riding cart", () => {
    const { state, course, players } = party();
    course.tiles.fill("water");
    for (const r of liveRenderData(state, [], course)) expect(r).toMatchObject(origin);
    course.tiles.fill("rough");
    course.obstacles.push({ ...origin, type: "tree" });
    for (const r of liveRenderData(state, [], course)) expect(r).toMatchObject(origin);
    course.obstacles = [];
    players[0].mobilityMode = "riding_cart";
    players[0].segments = [{ ...walk, mobility: { requestedMode: "riding_cart", resolvedMode: "riding_cart", minutesSaved: 1, offPathTiles: 0 } }];
    players[1].groupId = "other";
    players[2].segments = [{ ...walk, from: walk.to, to: walk.from }];
    for (const r of liveRenderData(state, [], course)) expect(r).toMatchObject(origin);
    players[0].segments = [{ ...walk, mobility: { requestedMode: "riding_cart", resolvedMode: "walk", minutesSaved: 0, offPathTiles: 0 } }];
    const fallback = liveRenderData(state, [], course);
    expect(fallback[0].mobilityTravelMode).toBe("walk");
    expect(fallback[0].y).not.toBe(origin.y);
  });
  it("steps back only during staged tap-in waits, and returns before the player's address", () => {
    const { state, course, players } = party();
    course.tiles.fill("green");
    for (const g of players) g.segments = shortPutt(g.id);
    const rows = liveRenderData(state, [], course);
    expect(new Set(rows.map(r => r.y)).size).toBe(4);
    expect(rows.every(r => Math.hypot(r.x - 10, r.y - 10) > 1 && !r.steppingAside)).toBe(true);
    for (const g of players) g.segElapsed = 1.9;
    expect(liveRenderData(state, rows, course).every(r => r.steppingAside)).toBe(true);
    for (const g of players) { g.segIndex = 1; g.segElapsed = .1; }
    for (const r of liveRenderData(state, rows, course)) expect(r).toMatchObject({
      ...origin, ballX: 10, ballY: 10, shot: "putt", steppingAside: false,
    });
  });
  it("refines a clear cup shoulder to reduce crossings while returning for address", () => {
    const { state, course, players } = party();
    course.tiles.fill("green");
    const ball = { x: 9.691052272984901, y: 8.840452113118133 };
    const active = { x: 10.74140067192347, y: 9.187396133610338 };
    const waiting = players[1], putter = players[0];
    state.golfers = [waiting, putter];
    const staged = shortPutt(waiting.id);
    staged[0] = { ...staged[0], from: ball, to: ball, dur: 1 };
    staged[1] = { ...staged[1], from: ball, to: ball };
    staged[2] = { ...staged[2], from: ball, to: origin };
    waiting.segments = [{ kind: "walk", from: { x: 11.662621488115905, y: 9.176480132705365 },
      to: ball, dur: .4, holeIndex: 0 }, ...staged];
    waiting.segIndex = 1; waiting.pos = ball;
    const stroke = shortPutt(putter.id)[2];
    putter.segments = [{ kind: "pause", from: active, to: active, dur: 2, holeIndex: 0 },
      { ...stroke, from: active, to: origin }];
    putter.segIndex = 0; putter.pos = active;
    const booked = structuredClone(state.golfers);
    const slot = cupWaitingSlot(state.golfers, waiting, course)!;
    const step = cupReturnTime(Math.hypot(slot.x - ball.x, slot.y - ball.y));
    let blocked = 0;
    for (let sample = 0; sample <= 40; sample++) {
      // Inspect the whole final step, including the retained address endpoint.
      waiting.segElapsed = 1 - step * sample / 40;
      putter.segElapsed = .4 + waiting.segElapsed;
      const [a, b] = liveRenderData(state, [], course);
      const dx = a.x - b.x, dy = a.y - b.y;
      for (const sign of [-1, 1]) {
        const overlap = Math.max(0, 26 - Math.abs(dx + sign * dy) * 32)
          * Math.max(0, 39 - Math.abs(dx - sign * dy) * 16);
        blocked += Number(overlap > 26 * 39 * .35);
      }
    }
    expect(blocked).toBeLessThanOrEqual(2);
    expect(state.golfers.map(g => g.segments)).toEqual(booked.map(g => g.segments));
  });
  it("does not stage concessions, a one-tick delay or a long putt", () => {
    const { state, course, players } = party();
    for (const g of players) g.segments = shortPutt(g.id);
    players[0].segments[0].dur = .05;
    players[0].segElapsed = .025;
    players[3].segments[0].concession = { buildingType: "snack_bar", buildingX: 10, buildingY: 9, item: "Drink", amount: 2 };
    players[1].segments[2].to = { x: 13, y: 10 };
    players[2].groupId = undefined;

    for (const r of liveRenderData(state, [], course)) expect(r).toMatchObject(origin);
  });
});
