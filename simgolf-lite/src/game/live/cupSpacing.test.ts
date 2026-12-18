import transition from "./cupTransition.fixture.json";
import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import type { Course, Point } from "../models/types";
import { createRetainedShotMotion } from "../rules/shotMotion";
import { ISO_ROTATIONS, worldToIso } from "../render/iso";
import { companyPath } from "./companyGround";
import { spacePuttingPartners } from "./sharedWalkers";
import { cupApproach, cupApproachBlend, cupReturnBlend, cupReturnTime, cupTurnBlend, cupWaitingSlot, stagedCupPutt } from "./cupSpacing";
import { createLiveState, liveRenderData } from "./simulation";
import type { Golfer, Segment } from "./types";

const cup = { x: 10, y: 10 };
function fixture() {
  const course: Course = { name: "Green", width: 24, height: 24, tiles: Array(576).fill("green"),
    elevations: Array(576).fill(0), obstacles: [], buildings: [], baseGreenFee: 25, condition: 1, yardsPerTile: 10,
    holes: [{ tee: { x: 2, y: 10 }, green: cup, parMode: "MANUAL", parManual: 3 }] };
  const players = [1, 2, 3, 4].map((id): Golfer => {
    const origin = { x: 10 + (id - 2.5) * .16, y: 10 + (id % 2 ? .13 : -.13) };
    const from = { point: origin, heightYards: 0 }, to = { point: cup, heightYards: 0 };
    const motion = createRetainedShotMotion({
      identity: { shotId: String(id), holeId: "one", shotNumber: 3, seed: id, club: "Putter", style: "stock", modelVersion: "test" },
      yardsPerTile: 10, from, landing: from, physicalRest: to, flight: null, rollPath: [from, to], holed: true,
    })!;
    const wait: Segment = { kind: "pause", from: origin, to: origin, dur: 2, holeIndex: 0 };
    return { id, name: "Partner", groupId: "booked", courseId: "club", archetype: "casual", color: "#445511",
      personality: { skill: .5, consistency: .5, patience: .5, spendPropensity: .5, prefs: { difficulty: 0, scenery: 0, price: 0 } },
      segments: [wait, { ...wait, dur: .3 }, { kind: "flight", from: origin, to: cup, motion, shot: "putt", dur: .3, holeIndex: 0 }],
      segIndex: 0, segElapsed: 1, pos: origin, ball: { ...origin },
      holePar: [3], holeStrokes: [3], scoredHoles: 0, currentHole: 0, strokes: 0, scoreToPar: 0,
      mood: .7, thought: null, thoughtUntil: 0, finished: false, spent: 0, wallet: 40, purchasedSegmentIndexes: [] };
  });
  const state = createLiveState(course, DEFAULT_WORLD, 0);
  state.golfers = players;
  return { course, players, state, sample: () => liveRenderData(state, [], course) };
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function readable(a: Point, b: Point) {
  for (const rotation of ISO_ROTATIONS) {
    const p = worldToIso(a.x, a.y, 0, rotation), q = worldToIso(b.x, b.y, 0, rotation);
    expect(Math.max(0, 26 - Math.abs(p.x - q.x)) * Math.max(0, 39 - Math.abs(p.y - q.y)) / (26 * 39)).toBeLessThan(.12);
  }
}

describe("cup companions", () => {
  it("keeps a carried retrieval clear of a partner returning to address", () => {
    // Layout 250, seed 4751, tick 253: the .041-minute retrieval
    // continues into the wait while an earlier partner steps back to the ball.
    const f = fixture(), baseRow = f.sample()[0];
    f.course.width = f.course.height = 48;
    f.course.tiles = Array(48 * 48).fill("rough");
    f.course.elevations = Array(48 * 48).fill(0);
    f.course.holes[0].green = { x: 24, y: 24 };
    for (const [x, y, type] of transition.tiles) f.course.tiles[Number(y) * 48 + Number(x)] = type as Course["tiles"][number];
    f.state.golfers = transition.golfers.map((g, i) => ({ ...f.players[i], ...g } as unknown as Golfer));
    const before = JSON.stringify(f.state);
    const rows = f.state.golfers.map(g => ({ ...baseRow, id: g.id, x: g.pos.x, y: g.pos.y,
      shot: null, segKind: g.segments[g.segIndex].kind, segT: g.segElapsed / g.segments[g.segIndex].dur }));
    spacePuttingPartners(f.state.golfers, rows, f.course);
    const a = rows[1], b = rows[3];
    for (const rotation of ISO_ROTATIONS) {
      const p = worldToIso(a.x, a.y, 0, rotation), q = worldToIso(b.x, b.y, 0, rotation);
      expect(Math.max(0, 26 - Math.abs(p.x - q.x)) * Math.max(0, 39 - Math.abs(p.y - q.y)) / (26 * 39)).toBeLessThan(.35);
    }
    expect(JSON.stringify(f.state)).toBe(before);
  });

  it("keeps a local return clear while the preceding partner finishes putting", () => {
    // Layout 506, seed 27019, tick 333: golfer 1 returns during golfer 4's roll.
    const address = { x: 24.534567, y: 24.648646 };
    const slot = { x: 23.48946266524818, y: 26.350244694853373 };
    const putter = { x: 24.223589, y: 24.152702 };
    const span = distance(address, slot), remaining = 4.428406507475929 - 4.412733983258629;
    const amount = cupReturnBlend(remaining / cupReturnTime(span), span);
    const body = { x: address.x + (slot.x - address.x) * amount,
      y: address.y + (slot.y - address.y) * amount };
    for (const rotation of ISO_ROTATIONS) {
      const p = worldToIso(body.x, body.y, 0, rotation), q = worldToIso(putter.x, putter.y, 0, rotation);
      expect(Math.max(0, 26 - Math.abs(p.x - q.x)) * Math.max(0, 39 - Math.abs(p.y - q.y)) / (26 * 39)).toBeLessThan(.35);
    }
    expect(cupReturnBlend(0, span)).toBe(0);
    expect(cupReturnBlend(1, span)).toBe(1);
    let previous = slot;
    for (let tick = 1; tick <= 100; tick++) {
      const amount = cupReturnBlend(1 - tick / 100, span);
      const body = { x: address.x + (slot.x - address.x) * amount,
        y: address.y + (slot.y - address.y) * amount };
      expect(distance(previous, body)).toBeLessThan(.04);
      expect(distance(body, address)).toBeLessThanOrEqual(distance(previous, address));
      previous = body;
    }
  });

  it("keeps the rounded handoff clear of the next putter at address", () => {
    // Layout 3158, seed 424242, second green, tick 480: the incoming
    // company lane used to turn early across golfer 3's retained address.
    const incoming = { x: 10.75178318163086, y: 34.04960840416977 };
    const slot = { x: 8.565958394291847, y: 38.426819788082476 };
    const putter = { x: 10.817022, y: 35.459 };
    const weight = .333801989688881 * cupTurnBlend(2.268 - 2.1305184467793836);
    const body = { x: incoming.x + (slot.x - incoming.x) * weight,
      y: incoming.y + (slot.y - incoming.y) * weight };
    for (const rotation of ISO_ROTATIONS) {
      const p = worldToIso(body.x, body.y, 0, rotation), q = worldToIso(putter.x, putter.y, 0, rotation);
      expect(Math.max(0, 26 - Math.abs(p.x - q.x)) * Math.max(0, 39 - Math.abs(p.y - q.y)) / (26 * 39)).toBeLessThan(.35);
    }
    expect(cupTurnBlend(.4)).toBe(0);
    expect(cupTurnBlend(0)).toBe(1);
  });

  it("opens a long approach shoulder before passing a partner's address", () => {
    const walk: Segment = { kind: "walk", from: { x: 24, y: 10 }, to: { x: 8, y: 10 }, dur: 2.6, holeIndex: 0 };
    const slot = { x: 6.6, y: 9.47 }, putter = { x: 10.82, y: 10.46 };
    const t = (16 - 2.85) / 16, blend = cupApproachBlend(walk, t);
    const body = cupApproach(walk, slot, t);
    // The walking lane folds into the planned shoulder on the same curve.
    body.x -= .44 * (1 - blend); body.y += .46 * (1 - blend);
    for (const rotation of ISO_ROTATIONS) {
      const p = worldToIso(body.x, body.y, 0, rotation), q = worldToIso(putter.x, putter.y, 0, rotation);
      expect(Math.max(0, 26 - Math.abs(p.x - q.x)) * Math.max(0, 39 - Math.abs(p.y - q.y)) / (26 * 39)).toBeLessThan(.35);
    }
    expect(cupApproach(walk, slot, 0)).toEqual(walk.from);
    expect(cupApproach(walk, slot, 1)).toEqual(slot);
    let previous = walk.from;
    for (let tick = 1; tick <= 260; tick++) {
      const body = cupApproach(walk, slot, tick / 260);
      expect(distance(body, previous)).toBeLessThan(.1);
      previous = body;
    }
  });

  it("keeps a waiting golfer off a partner's passing route only while they share the green", () => {
    const plan = (start: number, via?: Point) => {
      const { players, course } = fixture();
      const [waiting, walker] = players;
      if (!via) return cupWaitingSlot([waiting], waiting, course)!;
      walker.groupStartedAt = start;
      walker.segments = [{ kind: "walk", holeIndex: 0, dur: 1,
        from: { x: via.x - 1, y: via.y }, to: { x: via.x + 1, y: via.y } }];
      return cupWaitingSlot([waiting, walker], waiting, course)!;
    };
    const original = plan(0);
    expect(plan(3, original)).toEqual(original);
    const alternate = plan(.25, original);
    expect(Math.abs(alternate.y - original.y)).toBeGreaterThanOrEqual(.7);
  });

  it("separates waiting silhouettes, the cup and every real putter at all four rotations", () => {
    const f = fixture(), rows = f.sample();
    for (let i = 0; i < rows.length; i++) {
      expect(distance(rows[i], cup)).toBeLessThanOrEqual(2.401);
      expect(companyPath(f.course, f.players[i].pos, rows[i], true)).toBe(true);
      readable(rows[i], cup);
      for (const g of f.players) readable(rows[i], g.pos);
      for (let j = i + 1; j < rows.length; j++) readable(rows[i], rows[j]);
    }
  });

  it("keeps a short chip's staged wait clear and preserves its real address and stroke", () => {
    const f = fixture();
    for (const g of f.players) {
      g.segments[0].dur = .4;
      g.segElapsed = .2;
      const stroke = g.segments[2], motion = stroke.motion!;
      stroke.motion = { ...motion, identity: { ...motion.identity, club: "Chip" } };
      stroke.shot = "swing";
    }
    const before = JSON.stringify(f.state), rows = f.sample();
    for (const row of rows) for (const g of f.players) readable(row, g.pos);
    expect(JSON.stringify(f.state)).toBe(before);
    for (const g of f.players) { g.segIndex = 1; g.segElapsed = 0; }
    for (const [i, row] of f.sample().entries()) expect(row).toMatchObject({ ...f.players[i].pos, shot: "swing" });
    for (const g of f.players) { g.segIndex = 2; g.segElapsed = 0; }
    for (const [i, row] of f.sample().entries()) expect(row).toMatchObject({ ...f.players[i].pos, shot: "swing" });
  });

  it("stages a fringe chip beyond tap-in distance and returns to its retained address", () => {
    const f = fixture(), g = f.players[0], origin = { x: 13.2, y: 10 };
    f.players.splice(1);
    g.pos = origin; g.ball = { ...origin };
    g.segments = g.segments.map(s => ({ ...s, from: origin, to: s.kind === "flight" ? cup : origin }));
    const stroke = g.segments[2], from = { point: origin, heightYards: 0 }, to = { point: cup, heightYards: 0 };
    stroke.shot = "swing";
    stroke.motion = createRetainedShotMotion({
      identity: { ...stroke.motion!.identity, club: "Chip" }, yardsPerTile: 10,
      from, landing: from, physicalRest: to, flight: null, rollPath: [from, to], holed: true,
    })!;
    const before = JSON.stringify(f.state);
    expect(stagedCupPutt(g, 0)).toBe(stroke);
    const row = f.sample()[0];
    expect(distance(row, origin)).toBeGreaterThan(.5);
    expect(companyPath(f.course, origin, row, true)).toBe(true);
    readable(row, origin);
    expect(JSON.stringify(f.state)).toBe(before);
    g.segIndex = 1; g.segElapsed = 0;
    expect(f.sample()[0]).toMatchObject({ ...origin, shot: "swing" });
    stroke.motion = { ...stroke.motion, identity: { ...stroke.motion.identity, club: "Putter" } };
    expect(stagedCupPutt(g, 0)).toBeUndefined();
    stroke.motion = { ...stroke.motion, identity: { ...stroke.motion.identity, club: "Chip" } };
    stroke.to = { x: 8, y: 10 };
    expect(stagedCupPutt(g, 0)).toBeUndefined();
  });

  it("shares waiting space across two adjacent cups without moving either pair's balls", () => {
    const f = fixture();
    const pin = { x: cup.x + 3, y: cup.y };
    f.course.holes.push({ ...f.course.holes[0], green: pin });
    for (const g of f.players.slice(2)) {
      g.groupId = "neighbors";
      g.currentHole = 1;
      g.pos = { ...g.pos, x: g.pos.x + 3 };
      g.ball = { ...g.pos };
      for (const s of g.segments) {
        s.holeIndex = 1;
        s.from = g.pos;
        s.to = s.kind === "flight" ? pin : g.pos;
        if (s.motion) {
          const from = { point: g.pos, heightYards: 0 }, to = { point: pin, heightYards: 0 };
          s.motion = createRetainedShotMotion({ identity: { ...s.motion.identity, holeId: "two" }, yardsPerTile: 10,
            from, landing: from, physicalRest: to, flight: null, rollPath: [from, to], holed: true })!;
        }
      }
    }
    const rows = f.sample();
    for (const [i, row] of rows.entries()) {
      const origin = f.players[i].pos;
      expect([row.ballX, row.ballY]).toEqual([origin.x, origin.y]);
      expect(companyPath(f.course, origin, row, true)).toBe(true);
      for (const p of [cup, pin, ...rows.slice(0, i), ...f.players.map(g => g.pos)]) readable(row, p);
    }
  });

  it("plans the same positions in any order and keeps them when partners finish or leave", () => {
    const a = fixture(), b = fixture();
    b.players.reverse();
    const expected = a.sample();
    expect(b.sample().reverse()).toEqual(expected);
    a.players[0].finished = true;
    a.players.splice(0, 1);
    expect(a.sample().map(r => [r.x, r.y])).toEqual(expected.slice(1).map(r => [r.x, r.y]));
  });

  it("reserves space across nearby booked parties and avoids a real long-putt corridor", () => {
    const f = fixture();
    f.players[2].groupId = "next";
    f.players[3].groupId = "next";
    const longOrigin = { x: 12, y: 10.2 };
    const long = { ...f.players[0], id: 5, segments: f.players[0].segments.map(s => ({ ...s, from: longOrigin })), pos: longOrigin };
    f.players.push(long);
    const rows = f.sample();
    for (const r of rows.slice(0, 4)) {
      readable(r, longOrigin);
      // Waiting bodies must leave at least .7 tiles around the actual line.
      const dx = cup.x - longOrigin.x, dy = cup.y - longOrigin.y;
      const t = Math.max(0, Math.min(1, ((r.x - longOrigin.x) * dx + (r.y - longOrigin.y) * dy) / (dx * dx + dy * dy)));
      expect(distance(r, { x: longOrigin.x + t * dx, y: longOrigin.y + t * dy })).toBeGreaterThanOrEqual(.7);
    }
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) readable(rows[i], rows[j]);
  });

  it("keeps concurrent full-swing addresses clear without reserving distant future shots", () => {
    const baseline = fixture().sample();
    const sample = (startedAt: number) => {
      const f = fixture(), origin = { x: baseline[0].x, y: baseline[0].y };
      const shot = { ...f.players[0].segments[2], from: origin, dur: 3 };
      shot.motion = { ...shot.motion!, identity: { ...shot.motion!.identity, club: "Sand Wedge" } };
      f.players.push({ ...f.players[0], id: 5, groupStartedAt: startedAt,
        pos: origin, segments: [shot], segIndex: 0, segElapsed: 0 });
      return { rows: f.sample().slice(0, 4), origin };
    };
    const current = sample(0);
    for (const row of current.rows) readable(row, current.origin);
    expect(sample(100).rows.map(r => [r.x, r.y])).toEqual(baseline.map(r => [r.x, r.y]));
  });

  it("uses a safe alternate beside water or a tree and stays on the validated straight join", () => {
    const f = fixture();
    f.course.tiles[12 * 24 + 10] = "water";
    f.course.obstacles.push({ x: 8, y: 10, type: "tree" });
    const before = JSON.stringify(f.state);
    for (let tick = 0; tick <= 200; tick++) {
      f.players.forEach(g => { g.segElapsed = tick / 100; });
      f.sample().forEach((r, i) => expect(companyPath(f.course, f.players[i].pos, r, true)).toBe(true));
    }
    f.players.forEach(g => { g.segElapsed = 1; });
    expect(JSON.stringify(f.state)).toBe(before);
    f.course.tiles.fill("water");
    f.sample().forEach((r, i) => expect(r).toMatchObject(f.players[i].pos));
  });

  it("joins and leaves continuously, preserving ball, contact, clock, and serialized state", () => {
    const f = fixture(), before = JSON.stringify(f.state);
    let prior = f.sample();
    for (let tick = 0; tick <= 200; tick++) {
      f.players.forEach(g => { g.segElapsed = tick / 100; });
      const rows = f.sample();
      rows.forEach((r, i) => {
        if (tick > 0) expect(distance(r, prior[i])).toBeLessThan(.16);
        expect([r.ballX, r.ballY]).toEqual([f.players[i].pos.x, f.players[i].pos.y]);
        expect(r.segT).toBeCloseTo(tick / 200);
      });
      prior = rows;
    }
    f.players.forEach(g => { g.segIndex = 1; g.segElapsed = 0; });
    f.sample().forEach((r, i) => {
      expect(distance(r, prior[i])).toBeLessThan(.001);
      expect(r).toMatchObject({ ...f.players[i].pos, shot: "putt", steppingAside: false });
    });
    f.players.forEach(g => { g.segIndex = 0; g.segElapsed = 1; });
    expect(JSON.stringify(f.state)).toBe(before);
    const reused = f.sample();
    f.players.forEach(g => { g.groupId = undefined; });
    liveRenderData(f.state, reused, f.course).forEach((r, i) => expect(r).toMatchObject({ ...f.players[i].pos, steppingAside: false }));
  });
});


describe("continuous cup traffic", () => {
  it("returns a tree-side lie through its booked endpoint without snapping or widening the unsafe gap", () => {
    const f = fixture(), g = f.players[0], ball = g.pos;
    const join = { x: ball.x, y: ball.y + .5 };
    f.course.obstacles.push({ x: ball.x, y: ball.y - .32, type: "tree" });
    g.segments.unshift({ kind: "walk", from: { x: join.x + 3, y: join.y }, to: join, dur: 1, holeIndex: 0 });
    g.segIndex = 1; g.segElapsed = 0;
    const before = JSON.stringify(g.segments);
    let previous = join, moved = false;
    for (let tick = 0; tick <= 400; tick++) {
      g.segElapsed = tick / 200;
      const row = f.sample()[0];
      expect(distance(row, previous)).toBeLessThan(.12);
      if (g.segElapsed <= 1.88) expect(companyPath(f.course, join, row, true)).toBe(true);
      else {
        expect(row.x).toBeCloseTo(ball.x);
        expect(row.y).toBeGreaterThanOrEqual(ball.y);
        expect(row.y).toBeLessThanOrEqual(join.y);
      }
      if (tick === 200) { readable(row, cup); moved = distance(row, join) > .5; }
      expect([row.ballX, row.ballY]).toEqual([ball.x, ball.y]);
      previous = row;
    }
    expect(moved).toBe(true);
    expect(previous).toMatchObject(ball);
    expect(JSON.stringify(g.segments)).toBe(before);
    g.segIndex = 2; g.segElapsed = 0;
    expect(f.sample()[0]).toMatchObject({ ...ball, shot: "putt", steppingAside: false });
  });
  it("keeps an incoming partner off the active putter through the last stride", () => {
    const f = fixture();
    f.players.splice(2);
    const [putter, partner] = f.players;
    const address = { x: 8.980359, y: 8.838667 };
    const ball = { x: 9.887323, y: 8.91364 };
    for (const [g, from] of [[putter, address], [partner, ball]] as const) {
      g.ball = { ...from };
      g.pos = { ...from };
      g.segments = g.segments.map(s => ({ ...s, from, to: s.kind === "flight" ? cup : from }));
    }
    putter.segments.shift();
    putter.groupStartedAt = 2;
    partner.groupStartedAt = .2;
    partner.segments[0].dur = 3.03;
    partner.segments.unshift({ kind: "walk", from: { x: 1, y: 9 }, to: { x: 10, y: 9 }, dur: 1.95, holeIndex: 0 });
    partner.segIndex = 1;
    for (let step = 0; step <= 14; step++) {
      partner.segElapsed = step / 100;
      putter.segElapsed = .15 + partner.segElapsed;
      const [active, waiting] = f.sample();
      expect(active).toMatchObject({ ...address, shot: "putt" });
      readable(active, waiting);
      expect([waiting.ballX, waiting.ballY]).toEqual([ball.x, ball.y]);
    }
  });

  it("rounds a short corner before the partner's address and rejoins the booked stroke", () => {
    const f = fixture(), [g, partner] = f.players, ball = g.pos;
    f.players.length = 2;
    const turn = partner.pos, from = { x: turn.x - 3, y: turn.y };
    partner.segments[0].dur = .85;
    g.segments.unshift({ kind: "walk", from, to: turn, dur: 1, holeIndex: 0 },
      { kind: "walk", from: turn, to: ball, dur: .1, holeIndex: 0 });
    let previous: Point = from;
    for (let tick = 0; tick <= 110; tick++) {
      g.segIndex = tick < 100 ? 0 : 1;
      g.segElapsed = tick / 100 - g.segIndex;
      const leg = g.segments[g.segIndex], t = g.segElapsed / leg.dur;
      g.pos = { x: leg.from.x + (leg.to.x - leg.from.x) * t, y: leg.from.y + (leg.to.y - leg.from.y) * t };
      const row = f.sample()[0];
      expect(distance(row, previous)).toBeLessThan(.15);
      if (tick < 65) expect(distance(row, g.pos)).toBeLessThan(.001);
      if (tick === 100) expect(distance(row, turn)).toBeGreaterThan(.85);
      expect(companyPath(f.course, g.pos, row, true)).toBe(true);
      previous = row;
    }
    g.pos = ball; g.segIndex = 3; g.segElapsed = 0;
    expect(f.sample()[0]).toMatchObject({ ...ball, shot: "putt", steppingAside: false });
  });

  it("rounds a longer safe shoulder before a short retrieval crosses the active putter", () => {
    const f = fixture(), [active, g] = f.players;
    f.players.length = 2;
    const address = { x: 11.067831, y: 9.889 }, ball = { x: 9.393238, y: 11.837697 };
    for (const [player, origin] of [[active, address], [g, ball]] as const) {
      player.pos = origin; player.ball = { ...origin };
      player.segments = player.segments.map(s => ({ ...s, from: origin, to: s.kind === "flight" ? cup : origin }));
    }
    active.segments.shift(); active.groupStartedAt = 2.268;
    const turn = { x: 11, y: 10 }, from = { x: 25, y: 10 };
    g.segments[0].dur = 3.34360455365;
    g.segments.unshift({ kind: "walk", from, to: turn, dur: 2.268, holeIndex: 0 },
      { kind: "walk", from: turn, to: { x: 9, y: 12 }, dur: .4582051942, holeIndex: 0 });
    let previous: Point | undefined;
    for (let tick = 0; tick <= 100; tick++) {
      const time = 1.918 + tick * .005;
      g.segIndex = time < 2.268 ? 0 : 1;
      g.segElapsed = time - (g.segIndex ? 2.268 : 0);
      const leg = g.segments[g.segIndex], t = g.segElapsed / leg.dur;
      g.pos = { x: leg.from.x + (leg.to.x - leg.from.x) * t, y: leg.from.y + (leg.to.y - leg.from.y) * t };
      active.segElapsed = Math.max(0, time - 2.268);
      const before = JSON.stringify(f.state), rows = f.sample(), row = rows[1];
      if (previous) expect(distance(row, previous)).toBeLessThan(.15);
      if (time >= 2.268) readable(row, rows[0]);
      expect(companyPath(f.course, g.pos, row, true)).toBe(true);
      expect([row.ballX, row.ballY]).toEqual([ball.x, ball.y]);
      expect(JSON.stringify(f.state)).toBe(before);
      previous = row;
    }
  });

  it("carries a tiny retrieval into the wait without a jump or a late address", () => {
    const f = fixture(), g = f.players[0], origin = g.pos;
    const from = { x: origin.x - .16, y: origin.y };
    g.segments[0].dur = .45;
    g.segments.unshift({ kind: "walk", from, to: origin, dur: .025, holeIndex: 0 });
    let previous: Point = from;
    for (let tick = 0; tick <= 95; tick++) {
      const time = tick * .005;
      g.segIndex = tick < 5 ? 0 : 1;
      g.segElapsed = tick < 5 ? time : time - .025;
      g.pos = tick < 5 ? { x: from.x + .16 * tick / 5, y: from.y } : origin;
      const row = f.sample()[0];
      expect(distance(row, previous)).toBeLessThan(.11);
      // A retrieval is already a walking action. Carry its first stride
      // toward the reserved shoulder while the partner starts address.
      if (tick === 1) expect(distance(row, from)).toBeGreaterThan(.015);
      if (tick === 5) expect(row.steppingAside).toBe(true);
      if (tick === 48) readable(row, cup);
      expect([row.ballX, row.ballY]).toEqual([origin.x, origin.y]);
      previous = row;
    }
    g.segIndex = 2; g.segElapsed = 0;
    const address = f.sample()[0];
    expect(distance(address, previous)).toBeLessThan(.001);
    expect(address).toMatchObject({ ...origin, shot: "putt", steppingAside: false });
  });

  it("keeps its first stride on a short direct walk into the waiting shoulder", () => {
    const f = fixture(), g = f.players[0], origin = g.pos;
    const from = { ...cup }, dur = .4;
    g.segments.unshift({ kind: "walk", from, to: origin, dur, holeIndex: 0 });
    let previous = from;
    for (let tick = 0; tick <= 80; tick++) {
      const t = tick / 80;
      g.segElapsed = t * dur;
      g.pos = { x: from.x + (origin.x - from.x) * t, y: from.y + (origin.y - from.y) * t };
      const row = f.sample()[0];
      if (tick === 1) expect(distance(row, from)).toBeGreaterThan(.015);
      expect(distance(previous, row)).toBeLessThan(.13);
      expect(companyPath(f.course, previous, row, true)).toBe(true);
      previous = row;
    }
    g.segIndex = 1; g.segElapsed = 0; g.pos = origin;
    expect(distance(f.sample()[0], previous)).toBeLessThan(.001);
  });

  it("keeps a near-side detour continuous when three earlier arrivals reserve slots", () => {
    const f = fixture(), g = f.players[3], origin = g.pos;
    const from = { x: 8.8, y: 10.47 };
    g.segments.unshift({ kind: "walk", from, to: origin, dur: .24, holeIndex: 0 });
    let previous = from;
    for (let i = 0; i <= 7; i++) {
      const minute = i * .05, t = Math.min(1, minute / .24);
      g.segIndex = minute < .24 ? 0 : 1;
      g.segElapsed = minute < .24 ? minute : minute - .24;
      g.pos = { x: from.x + (origin.x - from.x) * t, y: from.y + (origin.y - from.y) * t };
      const row = f.sample()[3];
      expect(distance(row, previous)).toBeLessThan(.8);
      expect([row.ballX, row.ballY]).toEqual([origin.x, origin.y]);
      if (i === 5) readable(row, cup);
      previous = row;
    }
    readable(previous, cup);
    expect(companyPath(f.course, from, previous, true)).toBe(true);
    g.segIndex = 2; g.segElapsed = 0;
    expect(f.sample()[3]).toMatchObject({ ...origin, shot: "putt", steppingAside: false });
  });

  it("approaches on the near side and leaves a short wait clear for a partner's putt", () => {
    const f = fixture(), g = f.players[0], origin = g.pos;
    const walk: Segment = { kind: "walk", from: { x: 3, y: 10 }, to: origin, dur: 1, holeIndex: 0 };
    g.segments[0].dur = .32;
    g.segments.unshift(walk);
    g.segIndex = 1; g.segElapsed = .01;
    const partner = f.players[1];
    partner.segIndex = 2; partner.segElapsed = .01;
    const rows = f.sample();
    expect(rows[1]).toMatchObject({ ...partner.pos, shot: "putt" });
    expect(rows[0].x).toBeLessThan(cup.x - 1);
    readable(rows[0], rows[1]);
    g.segElapsed = .32;
    expect(f.sample()[0]).toMatchObject({ ...origin, steppingAside: false });
  });

  it("arrives directly in its waiting slot and keeps the actual address and contact", () => {
    const f = fixture(), g = f.players[1], origin = g.pos;
    const walk: Segment = { kind: "walk", from: { x: 4, y: 10 }, to: origin, dur: 2, holeIndex: 0 };
    g.segments.unshift(walk);
    let prior: Point | undefined;
    for (let tick = 0; tick <= 200; tick++) {
      const t = tick / 200;
      g.pos = { x: walk.from.x + (origin.x - walk.from.x) * t, y: walk.from.y + (origin.y - walk.from.y) * t };
      g.segElapsed = t * 2;
      const row = f.sample()[1];
      if (prior) expect(distance(row, prior)).toBeLessThan(.09);
      expect(companyPath(f.course, g.pos, row, true)).toBe(true);
      prior = row;
    }
    g.segIndex = 1; g.segElapsed = 0; g.pos = origin;
    expect(distance(f.sample()[1], prior!)).toBeLessThan(.0001);
    g.segElapsed = 1;
    expect(distance(f.sample()[1], prior!)).toBeLessThan(.0001);
    g.segIndex = 2; g.segElapsed = 0;
    expect(f.sample()[1]).toMatchObject({ ...origin, shot: "putt" });
    g.segIndex = 3;
    expect(f.sample()[1]).toMatchObject({ ...origin, shot: "putt" });
  });

  it("keeps a waiting first putter clear even when its retained ball is beyond tap-in range", () => {
    const f = fixture(), g = f.players[0];
    const origin = { x: 12, y: 10 };
    g.pos = origin;
    g.segments = g.segments.map(s => ({ ...s, from: origin, ...(s.kind === "pause" ? { to: origin } : {}) }));
    const row = f.sample()[0];
    expect(distance(row, origin)).toBeGreaterThan(.5);
    for (const other of f.players.slice(1)) readable(row, other.pos);
  });

  it("waits until reaching the ball to step aside when the incoming shortcut is blocked", () => {
    const f = fixture(), g = f.players[0], ball = g.pos;
    const from = { x: 7, y: 10 };
    f.course.tiles[10 * f.course.width + 7] = "deep_rough";
    g.segments.unshift({ kind: "walk", from, to: ball, holeIndex: 0, dur: .6 });
    g.segElapsed = .6;
    expect(f.sample()[0]).toMatchObject({ ...ball, steppingAside: false });
    g.segIndex = 1;
    let prior = ball;
    for (let i = 0; i <= 40; i++) {
      g.segElapsed = i / 20;
      const r = f.sample()[0];
      expect(distance(prior, r)).toBeLessThan(.6);
      expect(companyPath(f.course, ball, r, true)).toBe(true);
      expect([r.ballX, r.ballY]).toEqual([ball.x, ball.y]);
      if (i === 20) {
        expect(distance(r, ball)).toBeGreaterThan(1);
        for (const other of f.players) readable(r, other.pos);
      }
      prior = r;
    }
    expect(prior).toMatchObject(ball);
    g.segIndex = 2;
    g.segElapsed = 0;
    expect(f.sample()[0]).toMatchObject({ ...ball, shot: "putt", steppingAside: false });
  });

  it("narrows a crowded approach lane when the full shoulder would enter a tree", () => {
    const f = fixture(), g = f.players[0], origin = g.pos;
    const from = { x: 2, y: 10 };
    g.segments.unshift({ kind: "walk", from, to: origin, dur: 2, holeIndex: 0 });
    g.pos = { x: (from.x + origin.x) / 2, y: (from.y + origin.y) / 2 };
    g.segElapsed = 1;
    f.course.obstacles.push({ x: g.pos.x, y: g.pos.y - 1.6, type: "tree" });
    const rows = liveRenderData(f.state, []);
    rows[0].y -= 1.2;
    expect(companyPath(f.course, g.pos, rows[0], true)).toBe(false);
    spacePuttingPartners(f.players, rows, f.course);
    expect(companyPath(f.course, g.pos, rows[0], true)).toBe(true);
    // Keep the widest safe eighth of the original lane while the
    // approach starts curving toward its waiting spot.
    const slot = cupWaitingSlot(f.players, g, f.course, 1)!;
    const curve = cupApproach(g.segments[0], slot, .5);
    const offset = 1.2 * (1 - cupApproachBlend(g.segments[0], .5));
    expect(rows[0].y).toBeCloseTo(curve.y - offset * .625);
    expect(companyPath(f.course, g.pos, { x: curve.x, y: curve.y - offset * .75 }, true)).toBe(false);
    expect(rows[0].steppingAside).toBe(true);
  });

  it("keeps the original heading before merging and faces along the lane-to-slot curve", () => {
    const f = fixture(), g = f.players[0], origin = g.pos;
    const walk: Segment = { kind: "walk", from: { x: 2, y: 10 }, to: origin, dur: 3, holeIndex: 0 };
    g.segments.unshift(walk);
    for (const t of [.2, .5, .75, .85, .95]) {
      const sample = (progress: number) => {
        g.segElapsed = progress * 3;
        g.pos = { x: walk.from.x + (origin.x - walk.from.x) * progress, y: walk.from.y + (origin.y - walk.from.y) * progress };
        const rows = liveRenderData(f.state, []);
        const length = distance(walk.from, walk.to);
        rows[0].x += .1; rows[0].y += .7;
        rows[0].dirX = (walk.to.x - walk.from.x) / length;
        rows[0].dirY = (walk.to.y - walk.from.y) / length;
        spacePuttingPartners(f.players, rows, f.course);
        return rows[0];
      };
      const row = sample(t), ahead = sample(t + .00001);
      const moved = distance(row, ahead);
      expect((row.dirX * (ahead.x - row.x) + row.dirY * (ahead.y - row.y)) / moved).toBeGreaterThan(.995);
      if (t < .5) expect(row.dirX).toBeGreaterThan(.99);
    }
  });
});
