import { describe, expect, it } from "vitest";
import type { Course, Point } from "../models/types";
import { DEFAULT_WORLD } from "../models/defaults";
import { createRetainedShotMotion } from "../rules/shotMotion";
import { advanceGolfer } from "./golfer";
import { stageGroupTurns } from "./groupTurns";
import { createLiveState, liveRenderData } from "./simulation";
import type { Golfer } from "./types";
import { companyGround, companyPath } from "./companyGround";
import { ISO_ROTATIONS, worldToIso } from "../render/iso";
import { GOLFER_DISPLAY_W, GOLFER_FRAME_H, GOLFER_FRAME_W } from "../render/golferSprites";

const tee = { x: 12, y: 12 };
const personality = { skill: .6, consistency: .6, patience: .5, spendPropensity: .5, prefs: { difficulty: 0, scenery: 0, price: 0 } };
function course(): Course {
  return { name: "Tee company", width: 40, height: 30,
    tiles: Array.from({ length: 1200 }, () => "fairway"), elevations: Array(1200).fill(0),
    holes: [{ id: "one", tee, green: { x: 34, y: 12 }, parMode: "MANUAL", parManual: 4 }],
    obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 40, condition: .8 };
}
function golfer(id: number, origin = tee, groupId = "a", heading = { x: 1, y: 0 }): Golfer {
  const end = { x: origin.x + heading.x * 18, y: origin.y + heading.y * 18 };
  const at = (point: Point) => ({ point, heightYards: 0 });
  const motion = createRetainedShotMotion({
    identity: { shotId: `tee-${id}`, holeId: "one", shotNumber: 1, seed: id, club: "Driver", style: "standard", modelVersion: "club_styles_v1" },
    yardsPerTile: 10, from: at(origin), landing: at(origin), physicalRest: at(end),
    flight: null, rollPath: [at(origin), at(end)], holed: false,
  })!;
  const arrival = { x: origin.x - 4, y: origin.y };
  return { id, name: `Player ${id}`, archetype: "casual", personality, color: "#fff", groupId, courseId: "course-primary",
    segments: [
      { kind: "walk", from: arrival, to: origin, dur: 1, holeIndex: 0, holeId: "one" },
      { kind: "pause", from: origin, to: origin, dur: .8, holeIndex: 0, holeId: "one" },
      { kind: "flight", from: origin, to: end, dur: .7, holeIndex: 0, holeId: "one", shot: "swing", motion },
      { kind: "walk", from: origin, to: end, dur: 3, holeIndex: 0, holeId: "one" },
      { kind: "pause", from: end, to: end, dur: 1, holeIndex: 0, holeId: "one" },
    ], segIndex: 0, segElapsed: 0, pos: arrival, ball: null,
    holePar: [4], holeStrokes: [4], scoredHoles: 0, currentHole: 0, currentHoleId: "one", strokes: 0, scoreToPar: 0,
    mood: .7, thought: null, thoughtUntil: 0, finished: false, spent: 0, wallet: 0, purchasedSegmentIndexes: [] };
}
function fixture(origins: Point[] = [tee, tee, tee, tee], holeIndex = 0, heading = { x: 1, y: 0 }) {
  const ground = course();
  if (heading.x !== 1 || heading.y !== 0) ground.holes[0].green = { x: tee.x + heading.x * 18, y: tee.y + heading.y * 18 };
  const players = origins.map((p, i) => golfer(i + 1, p, "a", heading));
  for (const g of players) for (const segment of g.segments) segment.holeIndex = holeIndex;
  stageGroupTurns(players);
  const initial = structuredClone(players);
  const state = createLiveState(ground, DEFAULT_WORLD, 0);
  const sample = (minute: number) => {
    state.golfers = structuredClone(initial);
    for (const g of state.golfers) advanceGolfer(g, minute, .8);
    return liveRenderData(state, [], ground);
  };
  return { ground, players, state, sample };
}
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("render-only tee company", () => {
  it("uses the open side of a banked tee when the back and far edge are blocked", () => {
    const ground = course();
    const origin = { x: 27, y: 12 };
    ground.holes[0].tee = origin;
    ground.holes[0].green = { x: 12, y: 17 };
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1], [1, -2], [1, 2]]) {
      ground.tiles[(origin.y + dy) * ground.width + origin.x + dx] = "deep_rough";
    }
    const state = createLiveState(ground, DEFAULT_WORLD, 0);
    state.golfers = [.24, .25, .24, .46].map((slope, index) => {
      const player = golfer(index + 1, origin, "a", { x: -1, y: slope });
      player.segments[0].from = player.pos = { x: origin.x - 5, y: origin.y + 5 };
      player.segments[3].to = { x: origin.x - 13, y: origin.y };
      return player;
    });
    stageGroupTurns(state.golfers);
    for (const g of state.golfers) advanceGolfer(g, 1.5, .8);
    const rows = liveRenderData(state, [], ground);
    expect(rows.filter(r => r.teeCompany?.role === "waiting")).toHaveLength(3);
    for (const r of rows.slice(1)) {
      expect(companyPath(ground, origin, r)).toBe(true);
      expect(distance(origin, r)).toBeGreaterThan(.8);
    }
  });

  it("holds three distinct companions off the actual tee and on safe ground", () => {
    const f = fixture();
    const rows = f.sample(1.5);
    expect(rows[0]).toMatchObject({ x: tee.x, y: tee.y, shot: "swing", segKind: "pause" });
    for (const r of rows.slice(1)) {
      expect(r.teeCompany).toMatchObject({ role: "waiting", moving: false });
      expect(distance(r, tee)).toBeGreaterThan(1);
      expect(distance(r, tee)).toBeLessThan(2.5);
      expect(r.x).toBeLessThan(tee.x);
      expect(companyGround(f.ground, r)).toBe(true);
    }
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) expect(distance(rows[i], rows[j])).toBeGreaterThan(.8);
  });

  it("separates the previous hitter and new striker through every handoff without moving during a swing", () => {
    const f = fixture();
    for (let minute = 1.01; minute < 6.99; minute += .015) {
      const rows = f.sample(minute);
      const onTee = rows.filter(r => r.segKind !== "walk");
      for (let i = 0; i < onTee.length; i++) for (let j = i + 1; j < onTee.length; j++) expect(distance(onTee[i], onTee[j]), JSON.stringify({ minute, a: onTee[i], b: onTee[j] })).toBeGreaterThan(.55);
      for (const r of rows) {
        if (r.segKind !== "walk") expect(distance(r, tee)).toBeLessThan(2.5);
        if (r.segKind === "flight" || r.teeCompany?.role === "addressing") {
          expect([r.x, r.y]).toEqual([tee.x, tee.y]);
          expect(r.teeCompany?.moving).not.toBe(true);
        }
        if (r.segKind === "pause" && r.shot) expect([r.ballX, r.ballY]).toEqual([tee.x, tee.y]);
      }
    }
  });

  it("joins the incoming path, address, release and outgoing path continuously", () => {
    const f = fixture();
    const boundaries = [1, 2.5, 2.5 + .28, 4, 5.5, 7];
    for (const minute of boundaries) {
      const before = f.sample(minute - .00001), after = f.sample(minute + .00001);
      for (let i = 0; i < before.length; i++) expect(distance(before[i], after[i])).toBeLessThan(.002);
    }
  });

  it("rejoins the outgoing lanes over several strides after the last drive", () => {
    const f = fixture();
    let previous = f.sample(7.001);
    for (let tick = 701; tick < 760; tick++) {
      const rows = f.sample(tick / 100 + .001);
      for (const row of rows) {
        const before = previous.find(r => r.id === row.id);
        if (before?.segKind === "walk" && row.segKind === "walk") expect(distance(before, row), JSON.stringify({ tick, before, row })).toBeLessThan(.17);
      }
      previous = rows;
    }
  });

  it("lets the first hitter leave the backward clear slot without rushing past the group", () => {
    const f = fixture();
    let previous = f.sample(7.001)[0];
    for (let tick = 701; tick <= 800; tick++) {
      const row = f.sample(tick / 100 + .001)[0];
      expect(distance(previous, row), `departure tick ${tick}`).toBeLessThan(.125);
      expect(row.teeCompany?.moving ?? true).toBe(true);
      previous = row;
    }
  });

  it("keeps waiting and cleared silhouettes readable at all four camera rotations", () => {
    const f = fixture();
    const height = GOLFER_FRAME_H * GOLFER_DISPLAY_W / GOLFER_FRAME_W;
    for (const minute of [1.5, 6.5]) {
      const rows = f.sample(minute);
      for (const rotation of ISO_ROTATIONS) {
        const projected = rows.map(r => worldToIso(r.x, r.y, 0, rotation));
        for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
          const overlapX = Math.max(0, GOLFER_DISPLAY_W - Math.abs(projected[i].x - projected[j].x));
          const overlapY = Math.max(0, height - Math.abs(projected[i].y - projected[j].y));
          expect(overlapX * overlapY / (GOLFER_DISPLAY_W * height), `${minute}/${rotation}: ${i}/${j}`).toBeLessThan(.12);
        }
      }
    }
  });

  it("keeps diagonal departures readable without a jump or a timing change", () => {
    const f = fixture(undefined, 0, { x: .8, y: .6 });
    const height = GOLFER_FRAME_H * GOLFER_DISPLAY_W / GOLFER_FRAME_W;
    for (let minute = 1.01; minute < 6.99; minute += .025) {
      const standing = f.sample(minute).filter(r => r.segKind !== "walk");
      for (let i = 0; i < standing.length; i++) for (let j = i + 1; j < standing.length; j++) {
        expect(distance(standing[i], standing[j]), `handoff ${minute}/${i}/${j}`).toBeGreaterThan(.55);
      }
    }
    let stacked = 0, pairs = 0, previous = f.sample(7.001);
    for (let tick = 701; tick <= 760; tick++) {
      const rows = f.sample(tick / 100 + .001);
      for (let i = 0; i < rows.length; i++) {
        expect(distance(previous[i], rows[i]), `departure ${tick}/${i}`).toBeLessThan(.17);
        expect(companyPath(f.ground, f.state.golfers[i].pos, rows[i])).toBe(true);
      }
      for (const rotation of ISO_ROTATIONS) {
        const projected = rows.map(r => worldToIso(r.x, r.y, 0, rotation));
        for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
          const overlap = Math.max(0, GOLFER_DISPLAY_W - Math.abs(projected[i].x - projected[j].x))
            * Math.max(0, height - Math.abs(projected[i].y - projected[j].y));
          stacked += +(overlap > GOLFER_DISPLAY_W * height * .35); pairs++;
        }
      }
      previous = rows;
    }
    expect(stacked / pairs).toBeLessThan(.025);
    const authority = JSON.stringify(f.state);
    liveRenderData(f.state, [], f.ground);
    expect(JSON.stringify(f.state)).toBe(authority);
  });

  it("keeps split tees and their live balls at their booked origins", () => {
    const other = { x: 18, y: 14 };
    const f = fixture([tee, other, tee, other]);
    const rows = f.sample(2.9);
    const striker = rows[1];
    expect([striker.x, striker.y]).toEqual([other.x, other.y]);
    expect([striker.ballX, striker.ballY]).toEqual([other.x, other.y]);
    expect(distance(rows[3], other)).toBeLessThan(4);
    expect(distance(rows[3], tee)).toBeGreaterThan(3);
  });

  it("keeps a following foursome separate from the players already on the tee", () => {
    const f = fixture();
    f.sample(1.5);
    const following = [5, 6, 7, 8].map(id => golfer(id, tee, "b"));
    stageGroupTurns(following);
    following.forEach(g => advanceGolfer(g, 1.5, .8));
    f.state.golfers.push(...following);
    const rows = liveRenderData(f.state, [], f.ground).filter(r => r.teeCompany?.role === "waiting");
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) expect(distance(rows[i], rows[j])).toBeGreaterThan(.8);
  });

  it("keeps an unopposed later booking close and never shifts its cached slots as a partner departs", () => {
    const f = fixture();
    f.sample(1.5);
    f.state.golfers.forEach(g => { g.groupId = "third"; });
    f.state.groups = ["first", "second", "third"].map(id => ({ id, courseId: "course-primary", bookedAt: 0,
      startedAt: 0, golferIds: [], waitMinutes: 0, blocked: false, interventions: 0, pickups: 0, finishedAt: null }));
    const before = liveRenderData(f.state, [], f.ground);
    expect(before.slice(1).every(r => distance(r, tee) < 2.5)).toBe(true);
    f.state.golfers[0].segIndex = f.state.golfers[0].segments.length - 1;
    const after = liveRenderData(f.state, [], f.ground);
    for (let i = 1; i < before.length; i++) expect([after[i].x, after[i].y]).toEqual([before[i].x, before[i].y]);
  });

  it("keeps a full forward tee clear when a second tee blocks the preferred line", () => {
    const forward = { x: tee.x + 2, y: tee.y - 1 };
    const f = fixture([tee, forward, forward, forward]);
    const waiting = f.sample(1.45);
    for (const partner of waiting.slice(1)) {
      expect(distance(partner, forward)).toBeGreaterThan(.8);
      expect(distance(partner, tee)).toBeGreaterThan(.8);
    }
    expect(f.sample(2)[0].waitingAfterDrive).toBe(true);
    expect(f.sample(6.6)[3].waitingAfterDrive).toBe(false);
  });

  it("reserves split tee origins before the slower walker arrives there", () => {
    const other = { x: 10.7, y: 11.3 }; // the first hitter's preferred clear slot
    const f = fixture([tee, tee, other, other]);
    f.sample(1.5);
    // The slower split-tee members have not reached their final approach yet.
    f.state.golfers[2].segIndex = 0; f.state.golfers[2].segElapsed = 0;
    f.state.golfers[3].segIndex = 0; f.state.golfers[3].segElapsed = 0;
    const hitter = f.state.golfers[0];
    hitter.segIndex = hitter.segments.findIndex((s, i) => s.kind === "pause" && i > 2);
    hitter.segElapsed = 1;
    hitter.pos = tee;
    const row = liveRenderData(f.state, [], f.ground)[0];
    expect(distance(row, other)).toBeGreaterThan(.8);
  });

  it("keeps the on-deck route outside another booked tee and occupied partner slots", () => {
    const other = { x: tee.x - .15, y: tee.y + 1.1 }; // nominal on-deck point
    const f = fixture([tee, tee, other, other]);
    for (let minute = 2.05; minute < 2.82; minute += .01) {
      const rows = f.sample(minute), next = rows[1];
      expect(distance(next, other)).toBeGreaterThanOrEqual(.8);
      if (minute < 2.5) expect(distance(next, rows[0])).toBeGreaterThan(.65);
    }
  });

  it("starts turning into later tee slots early and finishes without rushing the final step", () => {
    const first = fixture(), next = fixture(undefined, 1);
    const mid = next.sample(.5);
    expect(mid.some(r => r.teeCompany?.role === "approaching")).toBe(true);
    expect(first.sample(.5).some(r => r.teeCompany?.role === "approaching")).toBe(false);
    let prior = mid;
    for (let tick = 51; tick <= 100; tick++) {
      const rows = next.sample(tick / 100);
      rows.forEach((r, i) => {
        expect(distance(r, prior[i]), `tick ${tick} player ${i}`).toBeLessThan(.08);
        expect(companyPath(next.ground, prior[i], r)).toBe(true);
      });
      prior = rows;
    }
  });

  it("keeps curved arrival and departure joins on safe ground beside a pond", () => {
    const f = fixture();
    f.ground.tiles[13 * f.ground.width + 10] = "water";
    f.ground.tiles[11 * f.ground.width + 12] = "water";
    for (const [start, end] of [[.65, 1.05], [7, 7.4]]) {
      for (let minute = start; minute < end; minute += .006) {
        const rows = f.sample(minute);
        for (let i = 0; i < rows.length; i++) {
          expect(companyGround(f.ground, rows[i]), JSON.stringify({ minute, row: rows[i] })).toBe(true);
          if (rows[i].segKind === "walk") expect(companyPath(f.ground, f.state.golfers[i].pos, rows[i])).toBe(true);
        }
      }
    }
    for (const boundary of [1, 7]) {
      const before = f.sample(boundary - .00001), after = f.sample(boundary + .00001);
      for (let i = 0; i < before.length; i++) expect(distance(before[i], after[i])).toBeLessThan(.002);
    }
  });

  it("leaves timing, retained shots, scores and save data untouched and resets reused slots", () => {
    const f = fixture();
    f.sample(3);
    const before = JSON.stringify(f.state);
    const out = liveRenderData(f.state, [], f.ground);
    const original = f.state.golfers.map(g => ({ shot: g.segments[g.segIndex].kind === "pause" && g.segments[g.segIndex + 1]?.kind === "flight" ? "swing" : null,
      segT: g.segElapsed / g.segments[g.segIndex].dur }));
    expect(out[1].shot).toBe(original[1].shot);
    expect(out[1].segT).toBe(original[1].segT);
    expect(JSON.stringify(f.state)).toBe(before);
    const same = liveRenderData(f.state, out, f.ground);
    expect(same).toBe(out);
    for (const g of f.state.golfers) { g.groupId = undefined; g.segIndex = g.segments.length - 1; }
    liveRenderData(f.state, out, f.ground);
    expect(out.every(r => r.teeCompany === undefined)).toBe(true);
  });

  it("rejects pond, building, tree, cliff and off-estate standing paths", () => {
    const ground = course();
    ground.tiles[12 * ground.width + 10] = "water";
    ground.obstacles.push({ x: 10, y: 11, type: "tree" });
    ground.buildings.push({ x: 10, y: 14, type: "clubhouse" });
    ground.elevations[9 * ground.width + 10] = 5;
    expect(companyPath(ground, tee, { x: 9, y: 12 })).toBe(false);
    for (const p of [{ x: 10, y: 12 }, { x: 10, y: 11 }, { x: 11, y: 14 }, { x: 10, y: 9 }, { x: -1, y: 12 }]) expect(companyGround(ground, p)).toBe(false);
    const f = fixture();
    f.ground.tiles = ground.tiles; f.ground.obstacles = ground.obstacles; f.ground.buildings = ground.buildings;
    for (const r of f.sample(1.5)) if (r.teeCompany) expect(companyGround(f.ground, r)).toBe(true);
  });
});

describe("Relaxed tee order after the opening hole", () => {
  function turns(profile: "relaxed" | "classic", holes = 18, hole = 1, tournament = false) {
    const players = [1, 1.1, 7].map((walk, index) => {
      const player = golfer(index + 1);
      player.holePar = Array(holes).fill(4);
      if (tournament) player.tournamentId = "event";
      player.segments[0].dur = walk;
      for (const segment of player.segments) segment.holeIndex = hole;
      return player;
    });
    stageGroupTurns(players, profile);
    return players.map(player => {
      const at = (i: number) => player.segments.slice(0, i).reduce((n, s) => n + s.dur, 0);
      const drive = player.segments.findIndex(s => s.kind === "flight");
      const depart = player.segments.findIndex((s, i) => i > drive && s.kind === "walk");
      return { address: at(drive - 1), landed: at(drive + 1), departure: at(depart) };
    });
  }

  it("uses the spare time before driving without changing departure, order or shot duration", () => {
    const early = turns("classic"), grouped = turns("relaxed");
    expect(grouped[0].address).toBeCloseTo(4);
    for (const [i, turn] of grouped.entries()) {
      if (i > 0) expect(turn.address).toBeCloseTo(grouped[i - 1].landed);
      expect(turn.landed - turn.address).toBeCloseTo(1.5);
      expect(turn.departure).toBeCloseTo(early[i].departure);
      expect(turn.departure).toBeCloseTo(8.5);
    }
  });

  it("keeps immediate turns for the opener, short layouts, Classic and tournaments", () => {
    const original = turns("classic");
    expect(original[0].address).toBeCloseTo(1);
    expect(turns("relaxed", 9)).toEqual(original);
    expect(turns("relaxed", 18, 0)).toEqual(original);
    expect(turns("relaxed", 18, 1, true)).toEqual(original);
  });
});
