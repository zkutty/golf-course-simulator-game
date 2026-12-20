import { describe, expect, it } from "vitest";
import type { Course, Point } from "../models/types";
import { createRetainedShotMotion } from "../rules/shotMotion";
import { companyGround } from "./companyGround";
import { LIVE } from "./liveConfig";
import { spaceFairwayPartners } from "./fairwayWait";
import { applyPreShotPoses } from "./preShotPose";
import type { Golfer, GolferRenderData } from "./types";

const origin = { x: 10, y: 10 };
function player(id: number, club = "Driver", length = 12, duration = 3, from = origin, shotNumber = club === "Putter" ? 3 : 1): Golfer {
  const to = { x: from.x + length, y: from.y }, at = (point: Point) => ({ point, heightYards: 0 });
  const motion = createRetainedShotMotion({ identity: { shotId: `shot-${id}`, holeId: "one", shotNumber,
    seed: id, club, style: club === "Putter" ? "putt" : "standard", modelVersion: "club_styles_v1" },
    yardsPerTile: 10, from: at(from), landing: at(from), physicalRest: at(to), flight: null, rollPath: [at(from), at(to)], holed: false })!;
  return { id, name: `Player ${id}`, archetype: "casual", color: "#fff", groupId: "a", courseId: "course", personality: {
    skill: .5, consistency: .5, patience: .5, spendPropensity: .5, prefs: { difficulty: 0, scenery: 0, price: 0 } },
    segments: [{ kind: "pause", from, to: from, dur: duration, holeIndex: 0, holeId: "one" },
      { kind: "pause", from, to: from, dur: .9, holeIndex: 0, holeId: "one" },
      { kind: "flight", from, to, dur: .95, holeIndex: 0, holeId: "one", shot: club === "Putter" ? "putt" : "swing", motion }],
    segIndex: 0, segElapsed: 1, pos: from, ball: null, holePar: [4], holeStrokes: [4], scoredHoles: 0, currentHole: 0, currentHoleId: "one",
    strokes: 0, scoreToPar: 0, mood: .7, thought: null, thoughtUntil: 0, finished: false, spent: 0, wallet: 0, purchasedSegmentIndexes: [] };
}
function row(g: Golfer, extra: Partial<GolferRenderData> = {}): GolferRenderData {
  return { id: g.id, x: g.pos.x, y: g.pos.y, ballX: null, ballY: null, ballToX: null, ballToY: null,
    color: g.color, mood: g.mood, thought: null, archetype: g.archetype, segKind: "pause", segT: .3, shot: null,
    dirX: 0, dirY: 0, scoredHoles: 0, lastHoleDelta: 0, ...extra };
}
function ground(): Course {
  return { name: "Preparation", width: 40, height: 25, tiles: Array(1000).fill("green"), elevations: Array(1000).fill(0),
    holes: [], buildings: [], obstacles: [], yardsPerTile: 10, condition: .8, baseGreenFee: 30 };
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

describe("preparation uses the existing staged wait", () => {
  it("relaxes one stationary watcher per group without synchronizing every partner", () => {
    const golfers = [player(1), player(2), player(3), player(4)];
    const display = golfers.map(g => row(g, { x: 8 - g.id * .3, y: 12,
      groupAttention: { kind: "striker", partnerId: 9, targetX: 10, targetY: 10 } }));
    const before = structuredClone(golfers), positions = display.map(r => [r.x, r.y]);
    applyPreShotPoses(golfers, display);
    expect(display.filter(r => r.preShotPose === "lean").map(r => r.id)).toEqual([4]);
    expect(display.map(r => [r.x, r.y])).toEqual(positions);
    applyPreShotPoses(golfers, display);
    expect(display.filter(r => r.preShotPose === "lean")).toHaveLength(1);
    expect(golfers).toEqual(before);
  });

  it.each(["address", "flight", "walk", "moving", "concession", "finished", "too soon", "stand up"])("never relaxes during %s", reason => {
    const g = player(1), r = row(g, { preShotPose: "lean", groupAttention: { kind: "striker", partnerId: 2, targetX: 10, targetY: 10 } });
    if (reason === "address") { g.segIndex = 1; r.shot = "swing"; }
    if (reason === "flight") r.segKind = "flight";
    if (reason === "walk") r.segKind = "walk";
    if (reason === "moving") r.teeCompany = { role: "approaching", moving: true };
    if (reason === "concession") g.segments[0].concession = { buildingType: "snack_bar", buildingX: 0, buildingY: 0, item: "water", amount: 1 };
    if (reason === "finished") g.finished = true;
    if (reason === "too soon") g.segElapsed = .1;
    if (reason === "stand up") g.segElapsed = 2.7;
    applyPreShotPoses([g], [r]);
    expect(r.preShotPose).toBeUndefined();
  });

  it("reads only a retained putt longer than .65 tiles during a sufficiently long real wait", () => {
    for (const [length, duration, expected] of [[.65, 3, undefined], [.66, 3, "read"], [4, 1.7, undefined]] as const) {
      const g = player(1, "Putter", length, duration), r = row(g, { x: 9.2 });
      applyPreShotPoses([g], [r], ground());
      expect(r.preShotPose).toBe(expected);
      expect([r.x, r.y]).toEqual([9.2, 10]); // reuse a safe off-ball sideline
    }
  });

  it("uses a 1.35-minute free wait for a .7-minute read, retaining the longer existing-sideline gate", () => {
    const g = player(1, "Putter", 3, 1.35), course = ground();
    const sample = (t: number) => { g.segElapsed = t; const r = row(g); applyPreShotPoses([g], [r], course); return r; };
    expect(sample(.23).steppingAside).toBe(true);
    expect(sample(.24).preShotPose).toBe("read");
    expect(sample(.939).preShotPose).toBe("read");
    expect(sample(1.112).preShotPose).toBeUndefined();
    expect([sample(1.112).x, sample(1.112).y]).toEqual([10, 10]);
    const sideline = player(2, "Putter", .8, 1.35), r = row(sideline, { x: 9.2 });
    applyPreShotPoses([sideline], [r], course);
    expect(r.preShotPose).toBeUndefined(); expect(r.x).toBe(9.2);
  });

  it("does not transfer a lean to a partner for a short flash as its observer prepares", () => {
    const golfers = [player(1), player(2), player(3)];
    const display = golfers.map(g => row(g, { groupAttention: { kind: "striker", partnerId: 9, targetX: 10, targetY: 10 } }));
    applyPreShotPoses(golfers, display);
    expect(display[2].preShotPose).toBe("lean");
    display[2].teeCompany = { role: "approaching", moving: true };
    applyPreShotPoses(golfers, display);
    expect(display.every(r => r.preShotPose === undefined)).toBe(true);
  });

  it("steps off the ball smoothly, holds a readable crouch and stands before address", () => {
    const g = player(1, "Putter", 4, 2.4), course = ground(), before = JSON.stringify(g);
    const sample = (minute: number) => { g.segElapsed = minute; const r = row(g); applyPreShotPoses([g], [r], course); return r; };
    let hold = 0;
    for (let t = 0; t < 2.4; t += .005) {
      const r = sample(t);
      expect(companyGround(course, r, true)).toBe(true);
      if (r.preShotPose === "read") { hold += .005; expect(distance(r, origin)).toBeGreaterThan(.6); }
      expect(r.shot).toBeNull(); expect(r.segT).toBe(.3); expect(r.ballX).toBeNull();
    }
    expect(hold / LIVE.speed["1x"]).toBeGreaterThanOrEqual(.25);
    for (const t of [.07, .24, 1.99, 2.16]) expect(distance(sample(t - .00001), sample(t + .00001))).toBeLessThan(.001);
    expect(sample(2.2).preShotPose).toBeUndefined();
    expect([sample(2.2).x, sample(2.2).y]).toEqual([10, 10]);
    g.segElapsed = 1;
    expect(JSON.stringify(g)).toBe(before);
    const r = row(g, { shot: "putt", preShotPose: "read" }); g.segIndex = 1;
    applyPreShotPoses([g], [r], course);
    expect(r.preShotPose).toBeUndefined(); expect([r.x, r.y]).toEqual([10, 10]);
  });

  it.each(["water", "partner"])("does not step across %s to read a putt", reason => {
    const g = player(1, "Putter", 4), course = ground(), golfers = [g], display = [row(g)];
    if (reason === "water") course.tiles[10 * course.width + 9] = "water";
    else { const peer = player(2, "Putter", 2, 3, { x: 14, y: 10 }); golfers.push(peer); display.push(row(peer, { x: 9.5, y: 10 })); }
    applyPreShotPoses(golfers, display, course);
    expect(display[0].preShotPose).toBeUndefined(); expect([display[0].x, display[0].y]).toEqual([10, 10]);
  });

  it("gives only the next tee player a down-line sight from their existing safe spot", () => {
    const golfers = [player(1), player(2), player(3)];
    golfers[0].segIndex = 1;
    golfers[1].segElapsed = 2; golfers[2].segElapsed = .5;
    const display = [row(golfers[0], { shot: "swing" }),
      row(golfers[1], { x: 7.8, y: 10.3, teeCompany: { role: "waiting", moving: false } }),
      row(golfers[2], { x: 8.8, y: 10.1, teeCompany: { role: "waiting", moving: false } })];
    const course = ground(); course.tiles.fill("tee");
    const positions = display.map(r => [r.x, r.y]);
    applyPreShotPoses(golfers, display, course);
    expect(display[1].preShotPose).toBe("sight"); expect(display[2].preShotPose).toBeUndefined();
    expect([display[1].dirX, display[1].dirY]).toEqual([1, 0]);
    expect(display.map(r => [r.x, r.y])).toEqual(positions);
    display[1].y = 11.7;
    applyPreShotPoses(golfers, display, course);
    expect(display[1].preShotPose).toBeUndefined(); // lateral company is not sighting down the line
  });

  it("never sights from unsafe ground or during the on-deck/standing beat", () => {
    const active = player(1), g = player(2), course = ground(); active.segIndex = 1; g.segElapsed = 2;
    course.tiles.fill("tee"); course.tiles[10 * course.width + 8] = "water";
    const a = row(active, { shot: "swing" }), r = row(g, { x: 8, y: 10, teeCompany: { role: "waiting", moving: false } });
    applyPreShotPoses([active, g], [a, r], course); expect(r.preShotPose).toBeUndefined();
    course.tiles[10 * course.width + 8] = "tee";
    r.teeCompany = { role: "approaching", moving: true };
    applyPreShotPoses([active, g], [a, r], course); expect(r.preShotPose).toBeUndefined();
    r.teeCompany = { role: "waiting", moving: false }; g.segElapsed = 2.7;
    applyPreShotPoses([active, g], [a, r], course); expect(r.preShotPose).toBeUndefined();
  });
});

describe("waiting for the fairway to clear", () => {
  function pair() {
    const course = ground();
    course.tiles.fill("fairway");
    const first = player(1, "Driver", 10, .5, origin, 2);
    const second = player(2, "Driver", 10, 2, { x: 10.25, y: 10.15 }, 2);
    return { course, first, second };
  }
  function render(course: Course, players: Golfer[]) {
    const rows = players.map(g => row(g));
    spaceFairwayPartners(players, rows, course);
    return rows;
  }
  it("reserves the same spot through a seek, then restores the real lie before the swing", () => {
    const { course, first, second } = pair();
    const players = [first, second], before = structuredClone(players);
    const [a, b] = render(course, players);
    // The first player hits due east. Check the distance to that swing line
    // and the projected spacing in both pairs of camera rotations.
    expect(Math.hypot(Math.min(0, b.x - a.x), b.y - a.y)).toBeGreaterThan(.72);
    for (const sign of [-1, 1]) {
      const dx = b.x - a.x, dy = sign * (b.y - a.y);
      const shared = Math.max(0, 26 - Math.abs(dx + dy) * 32) * Math.max(0, 39 - Math.abs(dx - dy) * 16);
      expect(shared / (26 * 39)).toBeLessThan(.1);
    }
    expect(b.x).toBeLessThanOrEqual(second.pos.x + .01);
    expect(render(course, structuredClone(players).reverse()).reverse()).toEqual([a, b]);
    expect(players).toEqual(before);
    let previous = second.pos;
    for (let i = 0; i <= 200; i++) {
      second.segElapsed = i / 100;
      const next = render(course, players)[1];
      expect(distance(previous, next)).toBeLessThan(.08);
      expect(companyGround(course, next)).toBe(true);
      previous = next;
    }
    expect(previous).toMatchObject(second.pos);
    second.segIndex = 1;
    second.segElapsed = 0;
    expect(render(course, players)[1]).toEqual(row(second));
  });

  it("takes the final short leg directly to the waiting spot without a jump", () => {
    const { course, first, second } = pair();
    const from = { x: 9, y: 10 };
    second.segments.unshift({ kind: "walk", holeIndex: 0, dur: .35, from, to: { x: 10, y: 10 } });
    second.segElapsed = .349999;
    const walking = row(second, { segKind: "walk", segT: .99999, x: 10, y: 10 });
    spaceFairwayPartners([first, second], [row(first), walking], course);
    expect(walking.steppingAside).toBe(true);
    second.segIndex++;
    second.segElapsed = 0;
    const arrived = render(course, [first, second])[1];
    expect(distance(arrived, walking)).toBeLessThan(.001);
    expect(distance(arrived, second.pos)).toBeGreaterThan(.5);
  });

  it("lets close partners trade places without starting a swing on the way in", () => {
    const { course, first, second } = pair();
    const start = first.segments.reduce((sum, s) => sum + s.dur, 0);
    second.segments[0].dur = start;
    first.segments.push({ kind: "walk", holeIndex: 0, from: origin, to: { x: 18, y: 10 }, dur: 1.2 });
    first.segIndex = 3;
    second.segIndex = 1;
    const sample = (t: number) => {
      first.segElapsed = second.segElapsed = t;
      const a = row(first, { x: 10 + 8 * t / 1.2, segKind: "walk", segT: t / 1.2 });
      const b = row(second, { shot: "swing", readyClub: "Driver", segT: t / .9 });
      spaceFairwayPartners([first, second], [a, b], course);
      return [a, b];
    };
    const [departing, waiting] = sample(.12);
    expect(waiting.shot).toBeNull();
    expect(waiting.readyClub).toBeUndefined();
    expect(waiting.steppingAside).toBe(true);
    expect(distance(departing, waiting)).toBeGreaterThan(.85);
    expect(departing.y).toBeLessThan(origin.y);
    const [clear, striking] = sample(.55);
    expect(clear.y).toBeCloseTo(origin.y);
    expect(striking).toMatchObject({ ...second.pos, shot: "swing" });
    expect(striking.fairwayAddressT).toBeGreaterThan(0);
    expect(striking.fairwayAddressT).toBeLessThan(striking.segT);
    expect(sample(.9)[1].fairwayAddressT).toBeCloseTo(1);
    expect(sample(.12)).toEqual([departing, waiting]);
  });

  it("bends a through walk around the striker, respecting tight banks and route endpoints", () => {
    const { course, first, second } = pair();
    first.segments = [{ kind: "walk", from: { x: 6, y: 10 }, to: { x: 14, y: 10 }, holeIndex: 0, dur: 2 }];
    second.segments[0].dur = .8;
    second.segIndex = 1;
    function at(t: number, c: Course) {
      const walker = row(first, { segKind: "walk", segT: t, x: 6 + 8 * t });
      const striker = row(second, { shot: "swing" });
      spaceFairwayPartners([second, first], [striker, walker], c);
      expect(striker).toEqual(row(second, { shot: "swing" }));
      return walker;
    }
    const bank = structuredClone(course);
    bank.tiles.fill("water", 11 * bank.width);
    const channel = structuredClone(bank);
    channel.tiles.fill("water", 0, 10 * channel.width);
    expect(at(.5, bank).y).toBeLessThan(9.5);
    for (const terrain of [course, bank, channel]) {
      let previous = at(0, terrain);
      expect(previous).toMatchObject(first.segments[0].from);
      for (let i = 1; i <= 100; i++) {
        const step = at(i / 100, terrain);
        expect(companyGround(terrain, step)).toBe(true);
        expect(distance(previous, step)).toBeLessThan(.18);
        previous = step;
      }
      expect(previous).toMatchObject(first.segments[0].to);
    }
  });

  it("leaves short holds, other groups, rides, real addresses and blocked lies alone", () => {
    for (const mode of ["short", "group", "ride", "water", "blocked", "address", "tee", "putt"]) {
      const { course, first, second } = pair();
      if (mode === "short") second.segments[0].dur = .5;
      if (mode === "group") first.groupId = "other";
      if (mode === "ride") second.mobilityMode = "riding_cart";
      if (mode === "water") course.tiles.fill("water");
      if (mode === "blocked") course.obstacles = [{ type: "tree", ...origin }];
      if (mode === "address") second.segIndex = 1;
      if (mode === "tee") second.segments = player(2, "Driver", 10, 2, second.pos).segments;
      if (mode === "putt") second.segments = player(2, "Putter", 2, 2, second.pos).segments;
      expect(render(course, [first, second])[1], mode).toEqual(row(second));
    }
  });
});
