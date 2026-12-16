import { describe, expect, it } from "vitest";
import type { Course, Point } from "../models/types";
import type { Golfer, GolferRenderData, Segment } from "./types";
import { findWalkPath, walkPathAuthority } from "./walkPath";
import { separateSharedWalkers } from "./sharedWalkers";
import { applyBridgeYield } from "./bridgeYield";

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function fixture(departure = 0, kind: "bridge" | "boardwalk" = "bridge", cart = false, partySize = 2, double = false) {
  const width = double ? 60 : 36;
  const course: Course = { name: "Crossing", width, height: 32, tiles: Array(width * 32).fill("fairway"),
    elevations: Array(width * 32).fill(0), obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 20, condition: 1, holes: [] };
  const banks = double ? [13, 37] : [13];
  for (let y = 0; y < 32; y++) for (const x of banks) {
    course.tiles.fill(kind === "bridge" ? "water" : "wetland", y * width + x + 1, y * width + x + 6);
  }
  course.decorations = banks.map(x => ({ kind, x, y: 24, rotation: 0, span: 5 }));
  const golfers: Golfer[] = [];
  for (let group = 0; group < 2; group++) for (let rank = 0; rank < partySize; rank++) {
    const from = { x: group ? 29 : 5, y: 24 }, to = { x: group ? 5 : 29, y: 24 };
    let previous = from;
    const segments: Segment[] = findWalkPath(course, from, to)!.map(point => {
      const s: Segment = { kind: "walk", from: previous, to: point, dur: distance(previous, point) * (cart ? .056 : .15), holeIndex: 0,
        mobility: cart ? { requestedMode: "riding_cart", resolvedMode: "riding_cart", minutesSaved: 0, offPathTiles: 0 } : undefined };
      previous = point; return s;
    });
    segments.push({ kind: "pause", from: to, to, dur: 1, holeIndex: 0 });
    golfers.push({ id: group * partySize + rank + 1, groupId: `party${group}`, groupStartedAt: group ? departure : 0,
      courseId: "club", name: "Walker", archetype: "casual", color: "#fff", mobilityMode: cart ? "riding_cart" : "walk",
      personality: { skill: .5, consistency: .5, patience: .5, spendPropensity: .5, prefs: { difficulty: 0, scenery: 0, price: 0 } },
      segments, segIndex: 0, segElapsed: 0, pos: from, ball: null, holePar: [3], holeStrokes: [3], scoredHoles: 0,
      currentHole: 0, strokes: 0, scoreToPar: 0, mood: .5, thought: null, thoughtUntil: 0, finished: false,
      spent: 0, wallet: 0, purchasedSegmentIndexes: [] });
  }
  function sample(at: number, yieldCrossing = true, party = golfers) {
    const rows = party.map((g): GolferRenderData => {
      let rest = Math.max(0, at - (g.groupStartedAt ?? 0)), index = 0;
      while (index < g.segments.length - 1 && rest > g.segments[index].dur) { rest -= g.segments[index].dur; index++; }
      g.segIndex = index; g.segElapsed = rest;
      const s = g.segments[index], t = Math.min(1, rest / s.dur), d = distance(s.from, s.to) || 1;
      g.pos = { x: s.from.x + (s.to.x - s.from.x) * t, y: s.from.y + (s.to.y - s.from.y) * t };
      return { id: g.id, ...g.pos, ballX: null, ballY: null, ballToX: null, ballToY: null, color: g.color,
        mood: .5, thought: null, archetype: "casual", segKind: s.kind, segT: t, shot: null,
        dirX: (s.to.x - s.from.x) / d, dirY: (s.to.y - s.from.y) / d, scoredHoles: 0, lastHoleDelta: 0,
        mobilityUnitMode: g.mobilityMode, mobilityTravelMode: g.mobilityMode, bridgeWaiting: false };
    });
    const before = structuredClone(party);
    separateSharedWalkers(party, rows, course);
    if (yieldCrossing) applyBridgeYield({ golfers: party, dayMinute: at }, rows, course);
    expect(party).toEqual(before);
    return rows;
  }
  return { course, golfers, sample };
}

describe("narrow crossing right of way", () => {
  it.each(["bridge", "boardwalk"] as const)("takes turns on a real %s without opposing deck traffic or frame jumps", kind => {
    const f = fixture(0, kind), authority = walkPathAuthority(f.course);
    let previous = f.sample(0), waiting = 0, firstDeck = 0, secondDeck = 0;
    for (let at = .005; at <= 3.61; at += .005) {
      const rows = f.sample(at);
      const onDeck = rows.map(row => authority.bridges.has(Math.round(row.y) * f.course.width + Math.round(row.x)));
      expect(onDeck.slice(0, 2).some(Boolean) && onDeck.slice(2).some(Boolean)).toBe(false);
      if (onDeck[0]) firstDeck++;
      if (onDeck[2]) secondDeck++;
      if (distance(rows[2], previous[2]) < .0001 && at > .5 && at < 3) waiting++;
      for (const [i, row] of rows.entries()) {
        expect(authority.isWalkable(Math.round(row.x), Math.round(row.y))).toBe(true);
        expect(distance(row, previous[i])).toBeLessThan(.09);
        expect((row.x - previous[i].x) * (i < 2 ? 1 : -1)).toBeGreaterThan(-.00001);
      }
      for (const a of rows.slice(0, 2)) for (const b of rows.slice(2)) expect(distance(a, b), JSON.stringify({ at, a, b })).toBeGreaterThan(.9);
      previous = rows;
    }
    expect(waiting).toBeGreaterThan(10);
    expect(firstDeck).toBeGreaterThan(10); expect(secondDeck).toBeGreaterThan(10);
    expect(f.sample(3.6).map(row => row.x)).toEqual([29, 29, 5, 5]);
  });

  it.each([.25, .7, 1.5])("gives an earlier booking priority with a staggered opposite booking (%s minutes)", departure => {
    const f = fixture(departure), authority = walkPathAuthority(f.course);
    let previous = f.sample(0);
    for (let at = .01; at < 3.6 + departure; at += .01) {
      const rows = f.sample(at), deck = rows.map(row => authority.bridges.has(Math.round(row.y) * f.course.width + Math.round(row.x)));
      expect(deck.slice(0, 2).some(Boolean) && deck.slice(2).some(Boolean)).toBe(false);
      for (const [i, row] of rows.entries()) expect(distance(row, previous[i])).toBeLessThan(.18);
      previous = rows;
    }
  });

  it("preserves established single direction travel and restores deterministically", () => {
    const f = fixture();
    f.golfers.splice(2);
    expect(f.sample(1.6)).toEqual(f.sample(1.6, false));
    const both = fixture();
    const rendered = both.sample(1.6);
    expect(both.sample(1.6, true, structuredClone(both.golfers))).toEqual(rendered);
    expect(both.sample(1.6)).toEqual(rendered);
  });

  it("keeps two foursomes clear on the banks and continuous through a yield", () => {
    const f = fixture(0, "bridge", false, 4);
    let previous = f.sample(0);
    for (let at = .005; at < 3.61; at += .005) {
      const rows = f.sample(at);
      for (const [i, row] of rows.entries()) expect(distance(row, previous[i]), JSON.stringify({ at, i, row, previous: previous[i] })).toBeLessThan(.079);
      for (const a of rows.slice(0, 4)) for (const b of rows.slice(4)) expect(distance(a, b), JSON.stringify({ at, a, b })).toBeGreaterThan(.9);
      previous = rows;
    }
  });

  it.each([
    { side: 0, delay: .45 }, { side: 1, delay: .4 }, { side: 0, delay: 0 }, { side: 1, delay: 0 },
    { side: 0, delay: .65 }, { side: 1, delay: .65 },
  ])("keeps three bookings clear when the third follows side $side at +$delay", ({ side, delay }) => {
    const f = fixture();
    for (const g of structuredClone(f.golfers.slice(2 * side, 2 * side + 2))) {
      g.id = f.golfers.length + 1;
      g.groupId = "third";
      g.groupStartedAt = delay;
      f.golfers.push(g);
    }
    let previous = f.sample(0);
    const crossed = new Set<number>();
    for (let i = 1; i <= Math.ceil((3.6 + delay) * 100); i++) {
      const rows = f.sample(i / 100);
      const onDeck = rows.filter(row => row.x >= 13 && row.x <= 19);
      for (const a of onDeck) {
        crossed.add(a.id);
        expect(Math.abs(a.y - 24)).toBeLessThan(.3);
        for (const b of onDeck) if (a.id !== b.id) {
          expect(a.dirX * b.dirX).toBeGreaterThan(0);
          expect(distance(a, b)).toBeGreaterThan(.75);
        }
      }
      for (const [j, row] of rows.entries()) {
        expect(distance(row, previous[j])).toBeLessThan(.2);
        for (const other of rows.slice(0, j)) {
          if (row.dirX * other.dirX < 0) expect(distance(row, other)).toBeGreaterThan(.85);
        }
      }
      previous = rows;
    }
    expect(crossed.size).toBe(6);
    expect(previous.map(r => r.x)).toEqual([29, 29, 5, 5, side ? 5 : 29, side ? 5 : 29]);
  });

  it("makes room on a three-tile approach without teleporting to the shoulder", () => {
    const f = fixture();
    for (const g of f.golfers) {
      const from = { x: g.id < 3 ? 10 : 22, y: 24 }, to = { x: g.id < 3 ? 26 : 6, y: 24 };
      g.segments = [{ kind: "walk", from, to, dur: 2.4, holeIndex: 0 },
        { kind: "pause", from: to, to, dur: 1, holeIndex: 0 }];
    }
    let previous = f.sample(0), waiting = 0;
    for (let i = 1; i <= 240; i++) {
      const rows = f.sample(i / 100);
      for (const [j, row] of rows.entries()) {
        if (row.bridgeWaiting) waiting++;
        expect(distance(row, previous[j])).toBeLessThan(.2);
        if (row.x >= 13 && row.x <= 19) expect(Math.abs(row.y - 24)).toBeLessThan(.3);
      }
      for (const a of rows.slice(0, 2)) for (const b of rows.slice(2)) {
        expect(distance(a, b)).toBeGreaterThan(.9);
        expect([a, b].every(row => row.x >= 13 && row.x <= 19)).toBe(false);
      }
      previous = rows;
    }
    expect(waiting).toBeGreaterThan(0);
    expect(previous.map(r => r.x)).toEqual([26, 26, 6, 6]);
  });

  it("uses both dry approaches on one long walk meeting two separate parties", () => {
    const f = fixture(0, "bridge", false, 2, true);
    const start = { x: 5, y: 24 }, finish = { x: 53, y: 24 };
    for (const g of f.golfers.slice(0, 2)) {
      g.groupStartedAt = .5;
      g.segments = [{ kind: "walk", from: start, to: finish, dur: 7.2, holeIndex: 0 },
        { kind: "pause", from: finish, to: finish, dur: 1, holeIndex: 0 }];
    }
    for (const g of structuredClone(f.golfers.slice(2))) {
      g.id += 2; g.groupId = "third"; g.groupStartedAt = 3.6;
      g.segments = g.segments.map(s => ({ ...s, from: { ...s.from, x: s.from.x + 24 }, to: { ...s.to, x: s.to.x + 24 } }));
      f.golfers.push(g);
    }
    const waits = new Set<number>();
    let previous = f.sample(0);
    for (let i = 1; i <= 775; i++) {
      const rows = f.sample(i / 100);
      for (const x of [13, 37]) {
        const onDeck = (row: Point) => row.x >= x && row.x <= x + 6;
        expect(rows.slice(0, 2).some(onDeck) && rows.slice(2).some(onDeck)).toBe(false);
      }
      for (const [j, row] of rows.slice(0, 2).entries()) {
        if (row.bridgeWaiting) waits.add(row.x < 28 ? 1 : 2);
        expect(distance(row, previous[j])).toBeLessThan(.18);
      }
      previous = rows;
    }
    expect([...waits]).toEqual([1, 2]);
    expect(previous[0].x).toBe(53);
  });

  it("keeps the cart party together across a crossing before different walking connections", () => {
    const f = fixture();
    for (const g of f.golfers.slice(0, 2)) {
      g.mobilityMode = "riding_cart"; g.groupStartedAt = .8;
      const from = { x: 4, y: 24 }, park = { x: 29, y: 24 }, to = { x: 33, y: g.id === 1 ? 23 : 25 };
      g.segments = [
        { kind: "walk", from, to: park, dur: 1.5, holeIndex: 0,
          mobility: { requestedMode: "riding_cart", resolvedMode: "riding_cart", minutesSaved: 1, offPathTiles: 0 } },
        { kind: "walk", from: park, to, dur: .62, holeIndex: 0,
          mobility: { requestedMode: "riding_cart", resolvedMode: "walk", minutesSaved: 0, offPathTiles: 0 } },
        { kind: "pause", from: to, to, dur: 1, holeIndex: 0 },
      ];
    }
    let held = 0;
    for (let i = 80; i <= 230; i++) {
      const [driver, rider, ...walkers] = f.sample(i / 100);
      expect(distance(driver, rider)).toBeLessThan(.001);
      for (const w of walkers) {
        if (w.bridgeWaiting) held++;
        expect(distance(driver, w)).toBeGreaterThan(1);
      }
    }
    expect(held).toBeGreaterThan(0);
  });

  it("marks only the stationary bank wait and clears reused rows without a crossing", () => {
    const f = fixture(), rows = f.sample(1.5);
    expect(rows.slice(0, 2).every(row => !row.bridgeWaiting)).toBe(true);
    expect(rows.slice(2).every(row => row.bridgeWaiting)).toBe(true);
    f.sample(2.5, false);
    applyBridgeYield({ golfers: f.golfers, dayMinute: 2.5 }, rows, f.course);
    expect(rows.every(row => !row.bridgeWaiting)).toBe(true);
    rows[2].bridgeWaiting = true;
    applyBridgeYield({ golfers: f.golfers, dayMinute: 2.5 }, rows, { ...f.course, decorations: [] });
    expect(rows.every(row => !row.bridgeWaiting)).toBe(true);
    rows[2].bridgeWaiting = true;
    applyBridgeYield({ golfers: f.golfers, dayMinute: 2.5 }, rows);
    expect(rows.every(row => !row.bridgeWaiting)).toBe(true);
  });

  it("uses the same yielding rule when the eastern party arrives first", () => {
    const f = fixture();
    for (const golfer of f.golfers.slice(0, 2)) golfer.groupStartedAt = .5;
    const authority = walkPathAuthority(f.course);
    let firstOnDeck = 0;
    for (let at = 0; at < 4.1; at += .01) {
      const rows = f.sample(at), deck = rows.map(row => authority.bridges.has(Math.round(row.y) * f.course.width + Math.round(row.x)));
      if (!firstOnDeck) firstOnDeck = rows.find((_, i) => deck[i])?.id ?? 0;
      expect(deck.slice(0, 2).some(Boolean) && deck.slice(2).some(Boolean)).toBe(false);
    }
    expect(firstOnDeck).toBe(3);
  });

  it("keeps repeated identical itinerary visits separate from the current party", () => {
    const f = fixture(), current = f.sample(1.6);
    for (const g of f.golfers) {
      const walk = structuredClone(g.segments[0]);
      g.segments = [...g.segments,
        { kind: "flight", from: walk.to, to: walk.from, dur: 1, holeIndex: 0 },
        walk, { kind: "pause", from: walk.to, to: walk.to, dur: 1, holeIndex: 0 }];
    }
    expect(f.sample(1.6)).toEqual(current);
  });

  it("uses resolved cart itinerary time and keeps passengers together", () => {
    const f = fixture(0, "bridge", true), authority = walkPathAuthority(f.course);
    let previous = f.sample(0);
    for (let at = .002; at < 1.35; at += .002) {
      const rows = f.sample(at), deck = rows.map(row => authority.bridges.has(Math.round(row.y) * f.course.width + Math.round(row.x)));
      expect(deck[0] && deck[2]).toBe(false);
      expect(rows[0].x).toEqual(rows[1].x); expect(rows[2].x).toEqual(rows[3].x);
      for (const [i, row] of rows.entries()) expect(distance(row, previous[i])).toBeLessThan(.11);
      previous = rows;
    }
  });
});
