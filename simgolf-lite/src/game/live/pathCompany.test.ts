import { describe, expect, it } from "vitest";
import type { Course, Point } from "../models/types";
import type { Golfer, GolferRenderData, Segment } from "./types";
import { findWalkPath, walkPathAuthority } from "./walkPath";
import { ISO_ROTATIONS, worldToIso } from "../render/iso";
import { GOLFER_DISPLAY_W, GOLFER_FRAME_H, GOLFER_FRAME_W } from "../render/golferSprites";
import { needsCompanyQueue } from "./pathCompany";
import { separateSharedWalkers } from "./sharedWalkers";

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function fixture(kind: "bridge" | "winding" | "open" | "diagonal", holeIndex = 0) {
  const course: Course = { name: "Walking", width: 32, height: 24, tiles: Array(768).fill("fairway"), elevations: Array(768).fill(0),
    obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 20, condition: 1, holes: [] };
  let from = { x: 5, y: 12 }, to = { x: 24, y: 12 };
  if (kind === "bridge") {
    for (let y = 0; y < 24; y++) for (let x = 13; x <= 17; x++) course.tiles[y * 32 + x] = "water";
    course.decorations = [{ kind: "bridge", x: 12, y: 12, rotation: 0, span: 5 }];
  } else if (kind === "winding") {
    course.tiles.fill("water");
    from = { x: 5, y: 8 }; to = { x: 20, y: 14 };
    for (let x = 5; x <= 12; x++) course.tiles[8 * 32 + x] = "path";
    for (let y = 8; y <= 14; y++) course.tiles[y * 32 + 12] = "path";
    for (let x = 12; x <= 20; x++) course.tiles[14 * 32 + x] = "path";
  }
  if (kind === "diagonal") { from = { x: 5, y: 5 }; to = { x: 20, y: 20 }; }
  const waypoints = findWalkPath(course, from, to)!;
  expect(waypoints).not.toBeNull();
  let previous = from;
  const segments: Segment[] = waypoints.map(point => {
    const s: Segment = { kind: "walk", from: previous, to: point, dur: distance(previous, point), holeIndex };
    previous = point;
    return s;
  });
  segments.push({ kind: "pause", from: to, to, dur: 1, holeIndex });
  const golfers = [1, 2, 3, 4].map((id): Golfer => ({ id, name: "Walker", groupId: "party", courseId: "club", archetype: "casual", color: "#fff",
    personality: { skill: .5, consistency: .5, patience: .5, spendPropensity: .5, prefs: { difficulty: 0, scenery: 0, price: 0 } },
    segments: structuredClone(segments), segIndex: 0, segElapsed: 0, pos: from, ball: null, holePar: [3], holeStrokes: [3], scoredHoles: 0,
    currentHole: holeIndex, strokes: 0, scoreToPar: 0, mood: .5, thought: null, thoughtUntil: 0, finished: false,
    spent: 0, wallet: 0, purchasedSegmentIndexes: [] }));
  function sample(at: number, party = golfers) {
    const rows = party.map((g): GolferRenderData => {
      let rest = at, index = 0;
      while (index < g.segments.length - 1 && rest > g.segments[index].dur) { rest -= g.segments[index].dur; index++; }
      g.segIndex = index; g.segElapsed = rest;
      const s = g.segments[index], t = Math.min(1, rest / s.dur), d = distance(s.from, s.to) || 1;
      g.pos = { x: s.from.x + (s.to.x - s.from.x) * t, y: s.from.y + (s.to.y - s.from.y) * t };
      return { id: g.id, ...g.pos, ballX: null, ballY: null, ballToX: null, ballToY: null, color: g.color,
        mood: .5, thought: null, archetype: "casual", segKind: s.kind, segT: t, shot: null,
        dirX: (s.to.x - s.from.x) / d, dirY: (s.to.y - s.from.y) / d, scoredHoles: 0, lastHoleDelta: 0,
        mobilityUnitMode: g.mobilityMode };
    });
    const before = structuredClone(party);
    separateSharedWalkers(party, rows, course);
    expect(party).toEqual(before);
    return rows;
  }
  return { course, golfers, sample, segments, from, to };
}

describe("continuous walking company", () => {
  it("rechecks a shared opening walk when the party size or the bank changes", () => {
    const { course, golfers } = fixture("open");
    expect(needsCompanyQueue(course, golfers[0], 4)).toBe(false);
    expect(needsCompanyQueue(course, golfers[1], 4)).toBe(false);
    course.tiles = course.tiles.map((tile, i) => i === 13 * course.width + 13 ? "water" : tile);
    expect(needsCompanyQueue(course, golfers[2], 4)).toBe(true);
    expect(needsCompanyQueue(course, golfers[3], 2)).toBe(false);
    expect(needsCompanyQueue(course, golfers[0], 4)).toBe(true);
  });
  it.each([0, -1])("crosses an actual routed bridge single file, including gate walks (%s)", hole => {
    const f = fixture("bridge", hole);
    const rows = f.sample(10);
    expect(rows.every(r => Math.abs(r.y - 12) < .00001)).toBe(true);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1].x - rows[i].x).toBeCloseTo(1.2);
    let previous = f.sample(4);
    const authority = walkPathAuthority(f.course);
    for (let at = 4.025; at < 16; at += .025) {
      const next = f.sample(at);
      for (const [i, r] of next.entries()) {
        expect(authority.isWalkable(Math.round(r.x), Math.round(r.y))).toBe(true);
        expect(distance(previous[i], r)).toBeLessThan(.055);
      }
      previous = next;
    }
  });
  it("follows real winding waypoints continuously without cutting across the pond", () => {
    const f = fixture("winding"), authority = walkPathAuthority(f.course);
    expect(f.segments.slice(0, -1).map(s => s.to)).toEqual([{ x: 12, y: 8 }, { x: 12, y: 14 }, { x: 20, y: 14 }]);
    let previous = f.sample(2.5);
    for (let at = 2.525; at < 18; at += .025) {
      const rows = f.sample(at);
      for (const [i, row] of rows.entries()) {
        expect(authority.isWalkable(Math.round(row.x), Math.round(row.y))).toBe(true);
        expect(distance(previous[i], row)).toBeLessThan(.055);
        expect(Math.hypot(row.dirX, row.dirY)).toBeCloseTo(1);
      }
      previous = rows;
    }
  });
  it.each(["open", "diagonal"] as const)("keeps open %s companions readable at all camera rotations", kind => {
    const f = fixture(kind), rows = f.sample(9);
    const height = GOLFER_DISPLAY_W * GOLFER_FRAME_H / GOLFER_FRAME_W;
    for (const rotation of ISO_ROTATIONS) {
      const projected = rows.map(r => worldToIso(r.x, r.y, 0, rotation));
      for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
        const overlapX = Math.max(0, GOLFER_DISPLAY_W - Math.abs(projected[i].x - projected[j].x));
        const overlapY = Math.max(0, height - Math.abs(projected[i].y - projected[j].y));
        expect(overlapX * overlapY / (GOLFER_DISPLAY_W * height)).toBeLessThan(.45);
      }
    }
  });
  it("keeps staged departure order and lanes when a partner arrives first", () => {
    const f = fixture("bridge");
    for (const [rank, g] of f.golfers.entries()) g.segments.unshift({ kind: "pause", from: f.from, to: f.from, dur: rank * .65 + .1, holeIndex: 0 });
    const rows = f.sample(12);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1].x - rows[i].x).toBeGreaterThan(1.4);
    const open = fixture("open");
    open.golfers[0].segments.unshift({ kind: "pause", from: open.from, to: open.from, dur: 1, holeIndex: 0 });
    const before = open.sample(19 - .00001), after = open.sample(19 + .00001);
    expect(distance(before[0], after[0])).toBeLessThan(.0001);
  });
  it("folds the whole shared queue continuously where its authoritative route brushes a tree", () => {
    const f = fixture("open");
    f.course.obstacles = [{ type: "tree", x: 14, y: 12.4 }];
    let previous = f.sample(5);
    for (let at = 5.025; at < 13; at += .025) {
      const rows = f.sample(at);
      for (const [i, row] of rows.entries()) expect(distance(previous[i], row)).toBeLessThan(.08);
      previous = rows;
    }
  });
  it("restores deterministically and preserves the real shot endpoint and riding bodies", () => {
    const f = fixture("open");
    const a = f.sample(8), restored = structuredClone(f.golfers);
    expect(f.sample(8, restored)).toEqual(a);
    for (const r of f.sample(19)) expect(r).toMatchObject(f.to);
    f.golfers[0].mobilityMode = "riding_cart";
    expect(f.sample(8)[0]).toMatchObject(f.golfers[0].pos);
  });
});

it("keeps an overtaking three-ball apart in both diagonal projections without changing their booked pace", () => {
  const f = fixture("open");
  const party = f.golfers.slice(0, 3);
  for (const [i, golfer] of party.entries()) golfer.segments[0].dur *= 1 + i * .035;
  for (const t of [7, 8, 9, 10, 11]) {
    const rows = f.sample(t, party);
    const reversed = f.sample(t, [...party].reverse()).reverse();
    expect(reversed).toEqual(rows);
    for (const rotation of ISO_ROTATIONS) {
      const points = rows.map(r => worldToIso(r.x, r.y, 0, rotation));
      for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
        const dx = Math.abs(points[i].x - points[j].x), dy = Math.abs(points[i].y - points[j].y);
        expect(Math.max(0, 26 - dx) * Math.max(0, 39 - dy)).toBeLessThan(122);
      }
    }
  }
});

it.each([["bridge", 3], ["winding", 3], ["diagonal", 8], ["open", 18]] as const)(
  "keeps all four walkers legible on the %s approach in every view", (kind, at) => {
    const f = fixture(kind);
    const rows = f.sample(at);
    if (kind === "winding") expect(rows.every(r => r.y === 8)).toBe(true);
    for (const rotation of ISO_ROTATIONS) {
      const points = rows.map(r => worldToIso(r.x, r.y, 0, rotation));
      for (const [i, a] of points.entries()) for (const b of points.slice(i + 1)) {
        const width = Math.max(0, 26 - Math.abs(a.x - b.x));
        const height = Math.max(0, 39 - Math.abs(a.y - b.y));
        expect(width * height / (26 * 39)).toBeLessThan(.12);
      }
    }
  },
);
