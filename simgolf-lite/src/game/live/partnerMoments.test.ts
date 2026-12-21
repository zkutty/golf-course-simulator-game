import { describe, expect, it } from "vitest";
import type { Course, Point } from "../models/types";
import { createRetainedShotMotion } from "../rules/shotMotion";
import { applyPartnerMoments, greenGallery } from "./partnerMoments";
import { LIVE } from "./liveConfig";
import type { Golfer, GolferRenderData, LiveState, Segment } from "./types";

const from = { x: 10, y: 10 }, cup = { x: 12, y: 10 };
const ground = (): Course => ({ name: "Company", width: 30, height: 30, tiles: Array(900).fill("green"), elevations: Array(900).fill(0),
  holes: [{ id: "one", tee: from, green: cup, parMode: "MANUAL", parManual: 4 }], buildings: [], obstacles: [], yardsPerTile: 10, condition: .8, baseGreenFee: 30 });
function flight(id: number, shotNumber: number, a: Point, b: Point, holed = false, club = "Putter"): Segment {
  const at = (point: Point) => ({ point, heightYards: 0 });
  const motion = createRetainedShotMotion({ identity: { shotId: `${id}-${shotNumber}`, holeId: "one", shotNumber, seed: id,
    club, style: club === "Putter" ? "putt" : "standard", modelVersion: "club_styles_v1" }, yardsPerTile: 10,
    from: at(a), landing: at(a), physicalRest: at(b), flight: null, rollPath: [at(a), at(b)], holed })!;
  return { kind: "flight", from: a, to: b, dur: .3, holeIndex: 0, holeId: "one", motion, shot: club === "Putter" ? "putt" : "swing" };
}
const pause = (at: Point, dur: number): Segment => ({ kind: "pause", from: at, to: at, dur, holeIndex: 0, holeId: "one" });
function player(id: number, segments: Segment[], index: number, elapsed = .2): Golfer {
  return { id, name: `Player ${id}`, archetype: "casual", color: "#fff", groupId: "a", courseId: "course", personality: {
    skill: .5, consistency: .5, patience: .5, spendPropensity: .5, prefs: { difficulty: 0, scenery: 0, price: 0 } },
    segments, segIndex: index, segElapsed: elapsed, pos: segments[index].from, ball: null, holePar: [4], holeStrokes: [4],
    scoredHoles: 0, currentHole: 0, currentHoleId: "one", strokes: 0, scoreToPar: 0, mood: .7, thought: null, thoughtUntil: 0,
    finished: false, spent: 0, wallet: 0, purchasedSegmentIndexes: [] };
}
function row(g: Golfer, extra: Partial<GolferRenderData> = {}): GolferRenderData {
  return { id: g.id, x: g.pos.x, y: g.pos.y, ballX: null, ballY: null, ballToX: null, ballToY: null,
    color: g.color, mood: g.mood, thought: null, archetype: g.archetype, segKind: g.segments[g.segIndex].kind, segT: .3,
    shot: null, dirX: 0, dirY: 1, scoredHoles: 0, lastHoleDelta: 0, ...extra };
}
const state = (golfers: Golfer[]) => ({ golfers } as LiveState);
function miss() {
  const rest = { x: 11.94, y: 10 };
  const g = player(1, [flight(1, 2, from, rest), { kind: "walk", from, to: rest, dur: .2, holeIndex: 0, holeId: "one" },
    pause(rest, 1.3), pause(rest, .32), flight(1, 3, rest, cup, true)], 2);
  return { g, r: row(g), course: ground() };
}
function tee() {
  const hitter = player(1, [flight(1, 1, from, cup, false, "Driver"), pause(from, 2)], 1, .5);
  const watchers = [2, 3].map(id => player(id, [pause(from, 4), pause(from, 1), flight(id, 1, from, cup, false, "Driver")], 0, .5));
  return { golfers: [hitter, ...watchers], display: [row(hitter, { x: 10, y: 11, teeCompany: { role: "clearing", moving: false } }),
    ...watchers.map(g => row(g, { x: 10 - g.id * .5, y: 10, teeCompany: { role: "waiting", moving: false } }))] };
}

describe("partner moments use itinerary pauses", () => {
  it("gives a real narrow retained miss one readable reaction after its walk, then stops before address", () => {
    const { g, r, course } = miss(), initial = structuredClone(g);
    let hold = 0;
    for (let t = 0; t < 1.3; t += .002) {
      g.segElapsed = t;
      applyPartnerMoments(state([g]), [r], course);
      if (r.socialPose === "miss") { hold += .002; expect(r.socialProgress).toBeGreaterThanOrEqual(0); expect(r.socialProgress).toBeLessThan(1); }
      expect([r.x, r.y]).toEqual([11.94, 10]); expect(r.shot).toBeNull(); expect(r.segT).toBe(.3);
    }
    expect(hold / LIVE.speed["1x"]).toBeGreaterThanOrEqual(.42);
    expect(hold).toBeCloseTo(1.3 - .035 - .08, 2);
    g.segElapsed = initial.segElapsed;
    expect(g).toEqual(initial);
    g.segIndex = 3; g.segElapsed = .1; r.shot = "putt";
    applyPartnerMoments(state([g]), [r], course);
    expect(r.socialPose).toBeUndefined();
  });

  it.each(["holed", "legacy", "recovery", "far leave", "mismatched next", "other hole", "concession", "address", "walk", "moving", "too short", "later pause"])("does not invent disappointment for %s", reason => {
    const { g, r, course } = miss();
    if (reason === "holed") g.segments[0] = flight(1, 2, from, cup, true);
    if (reason === "legacy") g.segments[0].motion = undefined;
    if (reason === "recovery") g.segments[0].motion = { ...g.segments[0].motion!, reliefPosition: { x: 2, y: 2 } };
    if (reason === "far leave") { g.segments[0] = flight(1, 2, from, { x: 11.7, y: 10 }); g.segments[4] = flight(1, 3, { x: 11.7, y: 10 }, cup, true); }
    if (reason === "mismatched next") g.segments[4] = flight(1, 3, from, cup, true);
    if (reason === "other hole") g.segments[4].holeIndex = 1;
    if (reason === "concession") g.segments[2].concession = { buildingType: "snack_bar", buildingX: 0, buildingY: 0, item: "water", amount: 1 };
    if (reason === "address") r.shot = "putt";
    if (reason === "walk") r.segKind = "walk";
    if (reason === "moving") r.steppingAside = true;
    if (reason === "too short") g.segments[2].dur = .7;
    if (reason === "later pause") { g.segments.splice(2, 0, pause(g.pos, .1)); g.segIndex = 3; }
    applyPartnerMoments(state([g]), [r], course);
    expect(r.socialPose).toBeUndefined();
  });

  it("skips an unverified moved pin and a miss with no retained cup target", () => {
    const f = miss(); f.course.holes[0].green = { x: 11.8, y: 10 };
    applyPartnerMoments(state([f.g]), [f.r], f.course); expect(f.r.socialPose).toBeUndefined();
    applyPartnerMoments(state([f.g]), [f.r]); expect(f.r.socialPose).toBeUndefined();
  });

  it("turns exactly two nearby tee partners toward each other with a single cap acknowledgement", () => {
    const { golfers, display } = tee(), before = structuredClone(golfers), positions = display.map(r => [r.x, r.y]);
    display[1].preShotPose = "lean";
    applyPartnerMoments(state(golfers), display);
    expect(display.filter(r => r.socialPose === "ack").map(r => r.id)).toEqual([1]);
    expect(display[0].socialPartnerId).toBe(2); expect(display[1].socialPartnerId).toBe(1);
    expect(display[0].dirX).toBeCloseTo(-Math.SQRT1_2); expect(display[0].dirY).toBeCloseTo(-Math.SQRT1_2);
    expect(display[1].dirX).toBeCloseTo(Math.SQRT1_2); expect(display[1].dirY).toBeCloseTo(Math.SQRT1_2);
    expect(display[1].preShotPose).toBeUndefined(); expect(display[2].socialPartnerId).toBeUndefined();
    expect(display.map(r => [r.x, r.y])).toEqual(positions); expect(golfers).toEqual(before);
    const once = structuredClone(display); applyPartnerMoments(state(golfers), display); expect(display).toEqual(once);
    golfers[0].segElapsed = 1.95; applyPartnerMoments(state(golfers), display);
    expect(display.every(r => !r.socialPose && !r.socialPartnerId)).toBe(true);
  });

  it("uses the settled tee pause for one continuous readable cap tip with the same recipient", () => {
    const { golfers, display } = tee();
    const before = structuredClone(golfers);
    const progress: number[] = [];
    for (let t = 0; t < 2; t += .002) {
      for (const g of golfers) g.segElapsed = t;
      applyPartnerMoments(state(golfers), display);
      if (t >= .45 && t < 1.92) {
        expect(display[0].socialPose).toBe("ack");
        expect(display[0].socialPartnerId).toBe(2);
        expect(display[1].socialPartnerId).toBe(1);
        expect(display[2].socialPartnerId).toBeUndefined();
        progress.push(display[0].socialProgress!);
      } else expect(display.every(r => !r.socialPose && !r.socialPartnerId)).toBe(true);
    }
    expect(progress.length * .002 / LIVE.speed["1x"]).toBeGreaterThan(.52);
    expect(progress.every((value, index) => index === 0 || value > progress[index - 1])).toBe(true);
    for (const [index, g] of golfers.entries()) g.segElapsed = before[index].segElapsed;
    expect(golfers).toEqual(before);
  });

  it("fits the cap tip to its fixed recipient's remaining wait without restarting or changing partners", () => {
    const { golfers, display } = tee();
    for (let t = .45; t < 1.5; t += .002) {
      golfers[0].segElapsed = t;
      golfers[1].segElapsed = t + 2.2;
      golfers[2].segElapsed = t;
      applyPartnerMoments(state(golfers), display);
      if (t < 1.4 - .001) {
        expect(display[0].socialPose).toBe("ack");
        expect(display[0].socialPartnerId).toBe(2);
        expect(display[0].socialProgress).toBeCloseTo((t - .45) / .95);
      } else expect(display.every(r => !r.socialPose && !r.socialPartnerId)).toBe(true);
    }
  });

  it("never substitutes another green recipient when the selected partner becomes unavailable", () => {
    const golfers = [1, 2, 3].map(id => player(id, [pause(cup, 3)], 0));
    const display = golfers.map(g => row(g, { x: 10 + g.id, y: 10,
      greenExit: { phase: "waiting", waitElapsed: .2, waitRemaining: 2 } }));
    applyPartnerMoments(state(golfers), display);
    expect(display[0].socialPartnerId).toBe(2);
    display[1].steppingAside = true;
    applyPartnerMoments(state(golfers), display);
    expect(display.every(r => !r.socialPose && !r.socialPartnerId)).toBe(true);
  });

  it.each(["different party", "different course", "different hole", "approaching", "swing", "read", "too far", "walking"])("does not acknowledge an unavailable partner: %s", reason => {
    const f = tee(); f.golfers.pop(); f.display.pop();
    const watcher = f.golfers[1], r = f.display[1];
    if (reason === "different party") watcher.groupId = "b";
    if (reason === "different course") watcher.courseId = "elsewhere";
    if (reason === "different hole") watcher.segments[0].holeIndex = 1;
    if (reason === "approaching") r.teeCompany = { role: "approaching", moving: true };
    if (reason === "swing") r.shot = "swing";
    if (reason === "read") r.preShotPose = "read";
    if (reason === "too far") r.x = 1;
    if (reason === "walking") r.segKind = "walk";
    applyPartnerMoments(state(f.golfers), f.display);
    expect(f.display.every(r => !r.socialPose && !r.socialPartnerId)).toBe(true);
  });

  it("fits a visible one-on-one exchange in a .7-minute green exit wait without stopping any walk", () => {
    const golfers = [1, 2, 3].map(id => player(id, [{ kind: "walk", from: cup, to: from, dur: 3, holeIndex: 0, holeId: "one" }], 0));
    const display = golfers.map(g => row(g, { x: 10 + g.id, y: 10,
      greenExit: { phase: "waiting", partnerId: g.id === 1 ? 2 : 1, waitElapsed: .2, waitRemaining: .5 } }));
    display[2].greenExit = { phase: "leaving" };
    const before = structuredClone(golfers), positions = display.map(r => [r.x, r.y]);
    let visible = 0;
    for (let t = 0; t < .7; t += .001) {
      for (const r of display.slice(0, 2)) r.greenExit = { ...r.greenExit!, waitElapsed: t, waitRemaining: .7 - t };
      applyPartnerMoments(state(golfers), display);
      if (display[0].socialPose === "ack") visible += .001;
      expect(display[2].socialPose).toBeUndefined();
    }
    expect(visible / LIVE.speed["1x"]).toBeGreaterThanOrEqual(.22);
    expect(golfers).toEqual(before); expect(display.map(r => [r.x, r.y])).toEqual(positions);
    display[0].greenExit = { phase: "clearing" }; display[1].greenExit = { phase: "leaving" };
    applyPartnerMoments(state(golfers), display); expect(display.every(r => !r.socialPose)).toBe(true);
  });

  it("selects two meaningful misses in a foursome, faces the cup, and keeps the other tiny putts quiet", () => {
    const fixtures = [1, 2, 3, 4].map(id => {
      const f = miss(); f.g.id = id;
      f.g.segments[0] = flight(id, 2, { x: 12 - (12 - id * 2) / 10, y: 10 }, { x: 11.94, y: 10 });
      return f;
    });
    const golfers = fixtures.map(f => f.g), display = golfers.map(g => row(g));
    applyPartnerMoments(state(golfers), display, ground());
    expect(display.filter(r => r.socialPose === "miss").map(r => r.id)).toEqual([1, 2]);
    expect(display[0].dirX).toBe(1); expect(display[0].dirY).toBe(0);
    const again = structuredClone(display); applyPartnerMoments(state(golfers), display, ground()); expect(display).toEqual(again);
  });

  it("permits a real final gate wait but does not repeat the exchange for a second departure pair", () => {
    const golfers = [1, 2, 3, 4].map(id => player(id, [{ kind: "walk", from: cup, to: from, dur: 3, holeIndex: -1 }], 0));
    const display = golfers.map(g => row(g, { x: 10 + g.id, y: 10, leavingCourse: true }));
    const waiting = (partnerId: number) => ({ phase: "waiting" as const, partnerId, waitElapsed: .2, waitRemaining: .5 });
    display[0].greenExit = waiting(3); display[2].greenExit = waiting(1);
    display[1].greenExit = { phase: "clearing" }; display[3].greenExit = { phase: "clearing" };
    applyPartnerMoments(state(golfers), display);
    expect(display[0].socialPose).toBe("ack"); expect(display[2].socialPartnerId).toBe(1);
    display[0].greenExit = { phase: "leaving" }; display[2].greenExit = { phase: "leaving" };
    display[1].greenExit = waiting(4); display[3].greenExit = waiting(2);
    applyPartnerMoments(state(golfers), display);
    expect(display.every(r => !r.socialPose && !r.socialPartnerId)).toBe(true);
  });

});

describe("green-side witnesses", () => {
  it.each([
    [.2, 0, "nod", undefined], [3, 0, "clap", undefined], [8, 0, "salute", "wayOut"],
    [4, .06, "wince", "almostIn"], [4, .8, "wince", undefined],
  ] as const)("grades the reaction to a %s yard putt with %s left", (yards, leave, kind, remark) => {
    const start = { ...cup, x: cup.x - yards / 10 }, end = { ...cup, x: cup.x - leave / 10 };
    const hit = player(1, [flight(1, 2, start, end, !leave), pause(end, 1)], 1, .15);
    hit.lastMotionSegmentIndex = 0;
    const peer = player(2, [pause({ x: 12, y: 12 }, 4)], 0, 1);
    const rows = [row(hit), row(peer)];
    greenGallery([hit, peer], rows, ground());
    expect(rows[1].greenResponse).toMatchObject({ kind, remark, partnerId: 1 });
    peer.personality.patience = .9;
    greenGallery([hit, peer], rows, ground());
    expect(rows[1].greenResponse?.remark).toBe(remark ? leave ? "oneTurn" : "longRead" : undefined);
  });

  it("distinguishes a putt that ran past the cup from one that ran out of roll", () => {
    const end = { ...cup, x: cup.x + .015 };
    const hit = player(1, [flight(1, 2, from, end), pause(end, 1)], 1, .15);
    hit.lastMotionSegmentIndex = 0;
    const peer = player(2, [pause({ x: 12, y: 12 }, 4)], 0, 1);
    const rows = [row(hit), row(peer)];
    greenGallery([hit, peer], rows, ground());
    expect(rows[1].greenResponse).toMatchObject({ kind: "wince", remark: "pastCup" });
  });

  it.each([true, false])("responds to the finished putt with one waiting partner, holed=%s", holed => {
    const end = holed ? cup : { x: 11.91, y: 10 };
    const hit = player(1, [flight(1, 2, from, end, holed), pause(end, 1)], 1, .15);
    hit.lastMotionSegmentIndex = 0;
    const spot = { x: 12, y: 12 };
    const peer = player(2, [pause(spot, 4)], 0, 1);
    const group = [hit, player(3, [pause(spot, 3)], 0, .8), peer];
    const original = structuredClone(group);
    const rows = group.map(g => row(g));
    greenGallery(group, rows, ground());
    expect(rows.filter(r => r.greenResponse)).toHaveLength(1);
    expect(rows[2].greenResponse).toMatchObject({ kind: holed ? "salute" : "wince", partnerId: 1, target: holed ? from : cup });
    const gesture = structuredClone(rows[2].greenResponse);
    greenGallery(structuredClone(group), rows, ground());
    expect(rows[2].greenResponse).toEqual(gesture);
    expect(group).toEqual(original);
    rows[2].greenAction = { kind: "pickup", target: cup, progress: .2 };
    greenGallery(group, rows, ground());
    expect(rows.some(r => r.greenResponse)).toBe(false);
    hit.segElapsed = 1.2;
    rows[2].greenAction = undefined;
    greenGallery(group, rows, ground());
    expect(rows.some(r => r.greenResponse)).toBe(false);
  });

  it("ignores distant misses, other parties, golfers walking in and a putt still rolling", () => {
    const peer = player(2, [pause(from, 3)], 0, .9);
    const hit = player(1, [flight(1, 2, from, { x: 11, y: 10 }), pause(from, 1)], 1, .1);
    hit.lastMotionSegmentIndex = 0;
    const check = () => {
      const rows = [row(hit), row(peer)];
      greenGallery([hit, peer], rows, ground());
      expect(rows[1].greenResponse).toBeUndefined();
    };
    check();
    hit.segments[0] = flight(1, 2, from, cup, true);
    peer.groupId = "elsewhere";
    check();
    peer.groupId = hit.groupId;
    peer.segElapsed = .01;
    check();
    peer.segElapsed = .9;
    hit.segIndex = 0;
    check();
  });
});
