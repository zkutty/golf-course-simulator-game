import { describe, expect, it, vi } from "vitest";
import * as cupSpacing from "./cupSpacing";
import { createRetainedShotMotion } from "../rules/shotMotion";
import { walkingCompany } from "./walkingCompany";
import { DEFAULT_WORLD } from "../models/defaults";
import type { Course, Point } from "../models/types";
import { companyGround, companyPath } from "./companyGround";
import { applyGreenExit } from "./greenExit";
import { createLiveState } from "./simulation";
import type { Golfer, GolferRenderData, Segment } from "./types";

function fixture(duration = 3.45, gate = true) {
  const from = { x: 24, y: 24 }, to = { x: gate ? 1 : 24, y: gate ? 24 : 35 };
  const course: Course = { name: "Club", width: 40, height: 40, tiles: Array(1600).fill("fairway"),
    elevations: Array(1600).fill(0), obstacles: [], buildings: [], baseGreenFee: 25, condition: 1, yardsPerTile: 10,
    holes: [{ tee: { x: 3, y: 3 }, green: from, parMode: "MANUAL", parManual: 3 }] };
  const state = createLiveState(course, DEFAULT_WORLD, 0);
  const order = [1, 3, 4, 2];
  state.golfers = order.map((id, rank): Golfer => {
    const segments: Segment[] = [
      { kind: "pause", from, to: from, holeIndex: 0, dur: rank * .616 + .3 },
      { kind: "flight", shot: "putt", from: { x: 24.1, y: 24 }, to: from, holeIndex: 0, dur: .2 },
      { kind: "walk", from, to, holeIndex: gate ? -1 : 1, dur: duration },
    ];
    if (!gate) segments.push({ kind: "pause", from: to, to, holeIndex: 1, dur: .3 },
      { kind: "flight", shot: "swing", from: to, to: { x: 30, y: 35 }, holeIndex: 1, dur: .5 });
    return { id, name: "Partner", groupId: "party", courseId: "club", archetype: "casual", color: "#445511",
      personality: { skill: .5, consistency: .5, patience: .5, spendPropensity: .5, prefs: { difficulty: 0, scenery: 0, price: 0 } },
      segments, segIndex: 0, segElapsed: 0, pos: { ...from }, ball: null, holePar: [3], holeStrokes: [3],
      scoredHoles: 0, currentHole: 0, strokes: 0, scoreToPar: 0, mood: .7, thought: null, thoughtUntil: 0,
      finished: false, spent: 0, wallet: 40, purchasedSegmentIndexes: [] };
  });
  function sample(minute: number, itineraryMinute = minute, heldForGroup = false) {
    state.dayMinute = minute;
    const rows = state.golfers.map((g): GolferRenderData => {
      let rest = itineraryMinute, index = 0;
      while (index < g.segments.length - 1 && rest > g.segments[index].dur) { rest -= g.segments[index].dur; index++; }
      g.segIndex = index; g.segElapsed = Math.min(rest, g.segments[index].dur);
      const s = g.segments[index], t = g.segElapsed / s.dur;
      g.pos = s.kind === "walk" ? { x: s.from.x + (s.to.x - s.from.x) * t, y: s.from.y + (s.to.y - s.from.y) * t } : s.from;
      return { id: g.id, ...g.pos, ballX: null, ballY: null, ballToX: null, ballToY: null, color: g.color,
        mood: .7, thought: null, archetype: "casual", segKind: s.kind, segT: t, shot: s.kind === "flight" ? s.shot! : null,
        dirX: 1, dirY: 0, scoredHoles: 1, lastHoleDelta: 0,
        heldForGroup: heldForGroup && s.kind === "walk" };
    });
    const before = structuredClone(state);
    applyGreenExit(state, rows, course);
    expect(state).toEqual(before);
    return rows;
  }
  return { state, course, sample, from, to };
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

describe("party company after the green", () => {
  it("clears the cup with the first stride and settles smoothly at the fringe", () => {
    const f = fixture();
    const start = f.sample(.5)[0], first = f.sample(.55)[0], end = f.sample(.8)[0];
    expect(distance(start, first)).toBeGreaterThan(.28);
    expect(distance(f.sample(.79)[0], end)).toBeLessThan(.012);
    expect(distance(end, f.sample(.82)[0])).toBeLessThan(.001);
  });

  it("keeps clubhouse conversation with the real exit partner even in a reordered foursome", () => {
    const f = fixture();
    const phrases = new Set<string>();
    for (let tick = 0; tick < 78; tick++) {
      const rows = f.sample(tick * .05);
      walkingCompany(f.state.golfers, rows);
      for (const r of rows) if (r.walkTalk) {
        expect(r.greenExit?.phase).toBe("leaving");
        expect(r.walkPartnerId).toBe(r.greenExit?.partnerId);
        phrases.add(r.courseRemark!);
      }
    }
    expect(phrases).toEqual(new Set(["againSoon", "rematch"]));
  });

  it("waits for an actual partner and visibly leaves the final gate walk as pairs", () => {
    const f = fixture();
    expect(f.sample(.6)[0].greenExit?.phase).toBe("clearing");
    const early = f.sample(1);
    expect(early[0].greenExit?.phase).toBe("waiting");
    expect(early[1].greenExit).toBeUndefined();
    const waiting = f.sample(1.45);
    expect(waiting.slice(0, 2).every(r => r.greenExit?.phase === "waiting")).toBe(true);
    expect(waiting[0].greenExit?.partnerId).toBe(3);
    expect(waiting[0].greenExit?.waitElapsed).toBeCloseTo(waiting[1].greenExit!.waitElapsed!);
    const a = f.sample(2.3), b = f.sample(2.5);
    expect(a.slice(0, 2).every(r => r.greenExit?.phase === "leaving")).toBe(true);
    expect(distance(a[0], a[1])).toBeGreaterThan(.7);
    expect(Math.abs(a[0].x - a[1].x)).toBeLessThan(1.5);
    expect(a.slice(0, 2).every((r, i) => distance(r, b[i]) > .3)).toBe(true);
    expect(a.every(r => companyGround(f.course, r, true))).toBe(true);
  });
  it("leaves room for a putter when an early finisher has no matching exit partner", () => {
    const f = fixture(1.782, false), putter = { x: 24.038747, y: 24.98627 };
    for (const g of f.state.golfers.slice(1)) {
      g.segments[1].from = putter;
      g.segments[2].to = { x: 25, y: 35 };
    }
    const row = f.sample(.66)[0];
    expect(row.greenExit).toBeUndefined();
    for (const sign of [-1, 1]) {
      const x = Math.abs(row.x - putter.x + sign * (row.y - putter.y));
      const y = Math.abs(row.x - putter.x - sign * (row.y - putter.y));
      expect(Math.max(0, 26 - x * 32) * Math.max(0, 39 - y * 16)).toBeLessThan(26 * 39 * .35);
    }
    let previous = f.sample(.5)[0];
    for (let minute = .525; minute < 1.35; minute += .025) {
      const current = f.sample(minute)[0];
      expect(distance(current, previous)).toBeLessThan(.5);
      expect(companyGround(f.course, current, true)).toBe(true);
      previous = current;
    }
    const retained = f.sample(.66)[0];
    f.state.golfers = f.state.golfers.slice(0, 1);
    expect(distance(retained, f.sample(.685)[0])).toBeLessThan(.5);
    // The detour must rejoin an existing fairway lane, rather than vanish
    // back to the centreline when its five-tile envelope ends.
    const handoff = f.sample(.5 + 4.95 / 11 * 1.782);
    const normal = f.state.golfers[0].pos.x + .85;
    handoff[0].x = normal;
    applyGreenExit(f.state, handoff, f.course);
    expect(Math.abs(handoff[0].x - normal)).toBeLessThan(.01);
    f.course.tiles.fill("water");
    expect(f.sample(.66)[0]).toMatchObject({ x: 24, y: 24 + .16 / 1.782 * 11 });
  });

  it("clears a reserved spectator on the held-out 27001 westbound departure", () => {
    // Layout 506, frame 334: the waiting partner is west of the cup, while
    // the first finisher's booked route also leaves west toward the gate.
    const f = fixture(), ball = { x: 24.287182, y: 24.056309 };
    const spectator = { x: 22.472711069672307, y: 24.117612097674403 };
    const motion = createRetainedShotMotion({
      identity: { shotId: "held-out", holeId: "one", shotNumber: 5, seed: 27001, club: "Putter", style: "stock", modelVersion: "test" },
      yardsPerTile: 10, from: { point: ball, heightYards: 0 }, landing: { point: ball, heightYards: 0 },
      physicalRest: { point: f.from, heightYards: 0 }, flight: null,
      rollPath: [{ point: ball, heightYards: 0 }, { point: f.from, heightYards: 0 }], holed: true,
    })!;
    for (const g of f.state.golfers.slice(1)) {
      const wait: Segment = { kind: "pause", from: ball, to: ball, holeIndex: 0, dur: 2.5 };
      g.segments = [wait, { ...wait, dur: .3 },
        { kind: "flight", from: ball, to: f.from, holeIndex: 0, dur: .3, shot: "putt", motion }];
    }
    const reservation = vi.spyOn(cupSpacing, "cupWaitingSlot").mockReturnValue(spectator);
    try {
      const row = f.sample(.6518783088422724)[0];
      for (const sign of [-1, 1]) {
        const x = Math.abs(row.x - spectator.x + sign * (row.y - spectator.y));
        const y = Math.abs(row.x - spectator.x - sign * (row.y - spectator.y));
        expect(Math.max(0, 26 - x * 32) * Math.max(0, 39 - y * 16)).toBeLessThan(26 * 39 * .35);
      }
      expect(reservation).toHaveBeenCalled();
    } finally {
      reservation.mockRestore();
    }
  });

  it("opens a safe slower lane past a current putter beside a blocked cup shoulder", () => {
    // Layout 506, seed 27005: a fast northward opening would clip deep
    // rough, while the old southward alternative crosses the next address.
    const f = fixture(), ball = { x: 23.074679, y: 24.657335 };
    const later = { x: 23.98112308845912, y: 24.021855340887086 };
    f.course.tiles[23 * f.course.width + 24] = "deep_rough";
    f.state.golfers = f.state.golfers.slice(0, 2);
    const peer = f.state.golfers[1];
    const stroke = (from: Point, to: Point): Segment => {
      const endpoint = (point: Point) => ({ point, heightYards: 0 });
      const motion = createRetainedShotMotion({
        identity: { shotId: String(from.x), holeId: "one", shotNumber: 3, seed: 27005,
          club: "Putter", style: "stock", modelVersion: "test" },
        yardsPerTile: 10, from: endpoint(from), landing: endpoint(from), physicalRest: endpoint(to),
        flight: null, rollPath: [endpoint(from), endpoint(to)], holed: true,
      })!;
      return { kind: "flight", shot: "putt", from, to, holeIndex: 0, dur: .3, motion };
    };
    const pause = (from: Point, dur: number): Segment => ({ kind: "pause", from, to: from, holeIndex: 0, dur });
    peer.segments = [pause(ball, .46), pause(ball, .3), stroke(ball, later),
      { kind: "walk", from: ball, to: later, holeIndex: 0, dur: .17 },
      pause(later, .3), pause(later, .3), stroke(later, f.from)];
    const row = f.sample(.5 + .039098431899040484)[0];
    expect(row.y).toBeLessThan(f.from.y);
    for (const sign of [-1, 1]) {
      const x = Math.abs(row.x - ball.x + sign * (row.y - ball.y));
      const y = Math.abs(row.x - ball.x - sign * (row.y - ball.y));
      expect(Math.max(0, 26 - x * 32) * Math.max(0, 39 - y * 16)).toBeLessThan(26 * 39 * .35);
    }
    let previous = f.sample(.5)[0];
    for (let tick = 1; tick <= 30; tick++) {
      const current = f.sample(.5 + tick * .025)[0];
      expect(companyGround(f.course, current, true)).toBe(true);
      expect(companyPath(f.course, previous, current, true)).toBe(true);
      expect(distance(previous, current)).toBeLessThan(.5);
      previous = current;
    }
  });

  it("uses a wider safe shoulder when retained balls occupy both sides of departure", () => {
    const f = fixture(), putters = [{ x: 22.85, y: 23 }, { x: 22.85, y: 25 }, { x: 24, y: 24 }];
    for (const [i, g] of f.state.golfers.slice(1).entries()) {
      g.segments[1].from = putters[i];
      g.segments[2].to = { x: 1, y: 23 };
    }
    const row = f.sample(.74)[0];
    for (const putter of putters) for (const sign of [-1, 1]) {
      const x = Math.abs(row.x - putter.x + sign * (row.y - putter.y));
      const y = Math.abs(row.x - putter.x - sign * (row.y - putter.y));
      expect(Math.max(0, 26 - x * 32) * Math.max(0, 39 - y * 16)).toBeLessThan(26 * 39 * .12);
    }
  });

  it("walks a longer transfer as a full four, then rejoins each real next action continuously", () => {
    const f = fixture(5, false);
    expect(f.sample(2.8).every(r => r.greenExit?.phase === "waiting")).toBe(true);
    const rows = f.sample(3.6);
    expect(rows.every(r => r.greenExit?.phase === "leaving")).toBe(true);
    expect(new Set(rows.map(r => r.x)).size).toBe(4);
    expect(Math.max(...rows.map(r => r.y)) - Math.min(...rows.map(r => r.y))).toBeLessThan(1.5);
    const near = f.sample(5.499)[0], end = f.sample(5.5)[0], address = f.sample(5.501)[0];
    expect(distance(near, end)).toBeLessThan(.02);
    expect(distance(end, address)).toBeLessThan(.02);
    expect(address.greenExit).toBeUndefined();
    expect(address).toMatchObject(f.to);
  });
  it("lets short transfers trade pace gradually while partners walk together", () => {
    // The real two-hole fixture has an 11-tile, 1.782-minute transfer
    // with partners holing out about .62 minutes apart.
    const f = fixture(1.782, false), step = .005, speed = 11 / 1.782;
    let previous = f.sample(.5);
    for (let minute = .5 + step; minute < 4.2; minute += step) {
      const rows = f.sample(minute);
      for (const [i, row] of rows.entries()) {
        if (previous[i].segKind === "walk" && (row.greenExit || previous[i].greenExit)) {
          expect(distance(row, previous[i]), `minute ${minute}, id ${row.id}`).toBeLessThan(speed * step * 1.8);
          expect(row.greenExit?.phase).not.toBe("waiting");
        }
      }
      previous = rows;
    }
    const together = f.sample(1.7);
    expect(together.slice(0, 2).every(r => r.greenExit?.phase === "leaving")).toBe(true);
    expect(distance(together[0], together[1])).toBeLessThan(1.6);
    for (const at of [.5, .5 + 1.782]) {
      const a = f.sample(at + (at === .5 ? .001 : -.002))[0];
      const b = f.sample(at + (at === .5 ? .002 : -.001))[0];
      expect(distance(a, b) / .001).toBeCloseTo(speed, 0);
    }
    const near = f.sample(2.281)[0], arrived = f.sample(2.283)[0];
    expect(distance(near, arrived)).toBeLessThan(.02);
    expect(arrived.greenExit).toBeUndefined();
  });
  it("is deterministic across reversed display order and a paused clock", () => {
    const f = fixture(), rows = f.sample(2.3), expected = structuredClone(rows);
    rows.reverse();
    applyGreenExit(f.state, rows, f.course);
    expect(rows.reverse()).toEqual(expected);
  });
  it("holds an exiting pair in place through congestion and resumes on itinerary time", () => {
    for (const at of [1.45, 2.3]) for (const delay of [.4, 5]) {
      const f = fixture(), control = fixture();
      const before = f.sample(at);
      const held = f.sample(at + delay, at, true);
      for (let i = 0; i < 2; i++) {
        expect(held[i].greenExit?.phase).toBe(before[i].greenExit?.phase);
        expect(held[i].greenExit?.partnerId).toBe(before[i].greenExit?.partnerId);
        if (before[i].greenExit?.phase === "waiting") {
          expect(held[i].greenExit?.waitElapsed).toBeCloseTo(before[i].greenExit!.waitElapsed!);
          expect(held[i].greenExit?.waitRemaining).toBeCloseTo(before[i].greenExit!.waitRemaining!);
        }
        expect(distance(held[i], before[i])).toBeLessThan(.000001);
      }
      control.sample(at);
      const resumed = f.sample(at + delay + .1, at + .1), expected = control.sample(at + .1);
      for (let i = 0; i < 2; i++) {
        expect(resumed[i].greenExit?.phase).toBe(expected[i].greenExit?.phase);
        expect(distance(resumed[i], expected[i])).toBeLessThan(.000001);
      }
    }
  });
  it("does not invent companions from other bookings, courses, or carts", () => {
    for (const change of ["party", "course", "cart"] as const) {
      const f = fixture();
      for (const [i, g] of f.state.golfers.entries()) {
        if (change === "party") g.groupId = String(i);
        if (change === "course") g.courseId = String(i);
        if (change === "cart") g.mobilityMode = "riding_cart";
      }
      const rows = f.sample(2.3);
      if (change === "cart") for (const row of rows) row.mobilityUnitMode = "riding_cart";
      applyGreenExit(f.state, rows, f.course);
      expect(rows.every(r => !r.greenExit)).toBe(true);
    }
  });
  it("keeps both pairs' waiting spots apart while their pauses overlap", () => {
    const f = fixture(), rows = f.sample(2.07).filter(r => r.greenExit?.phase === "waiting");
    expect(rows).toHaveLength(3);
    for (let a = 0; a < rows.length; a++) for (let b = a + 1; b < rows.length; b++)
      expect(distance(rows[a], rows[b])).toBeGreaterThan(.7);
  });
  it("does not pull an unpaired walker back when the earlier pair retires", () => {
    const f = fixture();
    const [, , solo, late] = f.state.golfers;
    solo.segments[0].dur = 2.8;
    late.segments[0].dur = 3.5;
    // The last player is unavailable when the first pair takes its lanes.
    f.state.golfers.pop();
    expect(f.sample(.6)[0].greenExit).toBeDefined();
    f.state.golfers.push(late);
    const before = f.sample(4.55).find(row => row.id === solo.id)!;
    expect(before.greenExit).toBeUndefined();
    f.state.golfers.splice(0, 2);
    const after = f.sample(4.6)[0];
    expect(distance(before, after)).toBeLessThan(.5);
    expect(after.x).toBeLessThan(before.x);
  });

  it("keeps walking smooth when an earlier partner retires or render objects are replaced", () => {
    for (const [duration, gate] of [[3.45, true], [1.8, false]] as const) {
      const f = fixture(duration, gate);
      let previous = new Map<number, GolferRenderData>();
      for (let minute = .5; minute < 6; minute += .05) {
        if (minute > duration + .5) f.state.golfers = f.state.golfers.filter(g => g.id !== 1);
        if (minute > 2.5 && minute < 2.55) f.state.golfers = structuredClone(f.state.golfers);
        const rows = f.sample(minute);
        for (const row of rows) {
          const prior = previous.get(row.id);
          if (prior && (prior.greenExit || row.greenExit)) expect(distance(prior, row), `duration ${duration}, minute ${minute}, id ${row.id}`).toBeLessThan(.8);
        }
        previous = new Map(rows.map(row => [row.id, structuredClone(row)]));
      }
    }
  });
  it("uses the fringe when a safe clearing spot is available off the putting surface", () => {
    const f = fixture();
    for (let y = 0; y < 40; y++) for (let x = 23; x <= 25; x++) f.course.tiles[y * 40 + x] = "green";
    const row = f.sample(1)[0];
    expect(row.greenExit?.phase).toBe("waiting");
    expect(companyGround(f.course, row)).toBe(true);
  });
  it("coordinates a short final gate route across multiple itinerary legs", () => {
    const f = fixture(1.8);
    for (const g of f.state.golfers) {
      const first = g.segments[2];
      g.segments.splice(2, 1, { ...first, to: { x: 20, y: 24 }, dur: .65 },
        { ...first, from: { x: 20, y: 24 }, to: { x: 13, y: 24 }, dur: 1.15 });
    }
    const rows = f.sample(1.7);
    expect(rows.slice(0, 2).every(r => r.greenExit?.phase === "leaving")).toBe(true);
    expect(distance(rows[0], rows[1])).toBeGreaterThan(.64);
    const end = f.sample(2.3)[0];
    expect(end.x).toBeCloseTo(13);
    expect(end.y).toBeCloseTo(24);
  });
  it("rejects unsafe lanes and mismatched routes", () => {
    const f = fixture();
    f.course.tiles.fill("water");
    expect(f.sample(2.3).every(r => !r.greenExit)).toBe(true);
    const other = fixture();
    other.state.golfers.forEach((g, i) => g.segments[2].to = { x: 1, y: 20 + i * 2 });
    expect(other.sample(2.3).every(r => !r.greenExit)).toBe(true);
  });
});
