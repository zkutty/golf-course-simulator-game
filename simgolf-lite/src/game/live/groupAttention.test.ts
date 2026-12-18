import { advanceGolfer } from "./golfer";
import { applyGreenHands } from "./greenHands";
import { greenHand } from "../greens/ballMarker";
import { DEFAULT_COURSE } from "../models/defaults";
import { LIVE } from "./liveConfig";
import { describe, expect, it } from "vitest";
import { createRetainedShotMotion, sampleRetainedShotMotion } from "../rules/shotMotion";
import { applyGroupAttention } from "./groupAttention";
import { stageGroupTurns } from "./groupTurns";
import type { Golfer, GolferRenderData } from "./types";

function player(id: number): Golfer {
  const from = { point: { x: 4, y: 4 }, heightYards: 0 };
  const to = { point: { x: 24, y: 8 }, heightYards: 0 };
  const motion = createRetainedShotMotion({
    identity: { shotId: `shot-${id}`, holeId: "first", shotNumber: 1, seed: id,
      club: "Driver", style: "stock", modelVersion: "test" },
    yardsPerTile: 10, from, landing: from, physicalRest: to, flight: null,
    rollPath: [from, to], holed: false,
  });
  return {
    id, name: `Player ${id}`, archetype: "casual", color: "#225533", groupId: "fourball", courseId: "club",
    personality: { skill: .5, consistency: .5, patience: .5, spendPropensity: .5,
      prefs: { difficulty: 0, scenery: 0, price: 0 } },
    segments: [
      { kind: "pause", from: from.point, to: from.point, dur: 1, holeIndex: 0, holeId: "first" },
      { kind: "flight", from: from.point, to: to.point, dur: 1, holeIndex: 0, holeId: "first", shot: "swing", motion: motion! },
      { kind: "walk", from: from.point, to: to.point, dur: 3, holeIndex: 0, holeId: "first" },
    ],
    segIndex: 0, segElapsed: 0, pos: { ...from.point }, ball: null, holePar: [4], holeStrokes: [4],
    scoredHoles: 0, currentHole: 0, currentHoleId: "first", strokes: 0, scoreToPar: 0, mood: .6,
    thought: null, thoughtUntil: 0, finished: false, spent: 0, wallet: 40, purchasedSegmentIndexes: [],
  };
}

function render(g: Golfer, patch: Partial<GolferRenderData> = {}): GolferRenderData {
  return {
    id: g.id, x: g.pos.x, y: g.pos.y, ballX: null, ballY: null, ballToX: null, ballToY: null,
    color: g.color, mood: .6, thought: null, archetype: "casual", segKind: "pause", segT: .5,
    shot: null, dirX: 0, dirY: 0, scoredHoles: 0, lastHoleDelta: 0, ...patch,
  };
}

function company() {
  const players = [player(1), player(2)];
  stageGroupTurns(players);
  const display = [render(players[0], { shot: "swing" }), render(players[1], { x: 2, y: 5 })];
  expect(players[1].segments[0].kind).toBe("pause");
  expect(players[1].segments[1].kind).toBe("pause");
  return { players, display };
}

describe("quiet attention to staged playing partners", () => {
  it("watches the actual striker then the retained ball without changing the itinerary", () => {
    const { players, display } = company();
    const before = structuredClone(players);
    applyGroupAttention(players, display, 12);
    expect(display[1].groupAttention).toEqual({ kind: "striker", partnerId: 1, targetX: 4, targetY: 4 });
    expect(display[0].groupAttention).toBeUndefined();
    expect(display.every(value => value.presentationMinute === 12)).toBe(true);
    expect(players).toEqual(before);
    players[0].segIndex = 1;
    const motion = players[0].segments[1].motion!;
    display[0].segKind = "flight";
    display[0].segT = .5;
    display[0].ballMotion = { identity: motion.identity, pose: sampleRetainedShotMotion(motion, .5)!,
      events: motion.events, active: true, contactTerrain: "fairway", collisionTerrain: null };
    applyGroupAttention(players, display, 12.5);
    expect(display[1].groupAttention).toMatchObject({ kind: "ball", partnerId: 1,
      targetX: display[0].ballMotion.pose.point.x, targetY: display[0].ballMotion.pose.point.y });
    display[0].segT = 1;
    display[0].ballMotion.pose = sampleRetainedShotMotion(motion, 1)!;
    applyGroupAttention(players, display, 13);
    expect(display[1].groupAttention?.kind).toBe("fairway");
  });

  it.each(["group", "course", "hole", "approaching", "distant", "walking", "concession", "moving", "finished", "legacy"])("does not infer company for %s", reason => {
    const { players, display } = company();
    applyGroupAttention(players, display, 12);
    if (reason === "approaching") display[0].teeCompany = { role: "approaching", moving: true };
    if (reason === "group") players[1].groupId = "other";
    if (reason === "course") players[1].courseId = "other";
    if (reason === "hole") players[1].segments[0].holeId = "other";
    if (reason === "distant") display[1].x = 20;
    if (reason === "walking") players[1].segments[0].kind = "walk";
    if (reason === "concession") players[1].segments[0].concession = { buildingType: "snack_bar", buildingX: 2, buildingY: 5, item: "water", amount: 2 };
    if (reason === "moving") display[1].teeCompany = { role: "approaching", moving: true };
    if (reason === "finished") players[1].finished = true;
    if (reason === "legacy") players[0].segments[1].motion = undefined;
    applyGroupAttention(players, display, 13);
    expect(display[1].groupAttention).toBeUndefined();
  });

  it("follows no ball before launch or from a stale retained shot", () => {
    const { players, display } = company();
    players[0].segIndex = 1;
    display[0].segKind = "flight";
    display[0].segT = .5;
    applyGroupAttention(players, display, 12);
    expect(display[1].groupAttention?.kind).toBe("striker");
    display[0].shot = null;
    applyGroupAttention(players, display, 12);
    expect(display[1].groupAttention).toBeUndefined();
  });

  it("marks only a resting green ball on the actual break and resets reused slots", () => {
    const { players, display } = company();
    const stroke = players[0].segments[1], motion = stroke.motion!;
    const from = motion.from, bend = { ...from, point: { x: 5, y: 5 } }, end = { ...from, point: { x: 6, y: 4 } };
    stroke.motion = createRetainedShotMotion({
      identity: { ...motion.identity, club: "Putter", style: "putt" },
      yardsPerTile: 10, from, landing: from, physicalRest: end, flight: null, rollPath: [from, bend, end], holed: true,
    })!;
    display[0].shot = "putt";
    const waiting = display[1];
    waiting.ballX = 5;
    waiting.ballY = 5;
    waiting.ballMotion = { identity: motion.identity, pose: sampleRetainedShotMotion(motion, 1)!,
      events: motion.events, active: false, contactTerrain: "green", groundRestTerrain: "green", collisionTerrain: null };
    const marked = () => { applyGroupAttention(players, display, 12); return waiting.ballMarked; };
    expect(marked()).toBe(true);
    waiting.ballY = 4;
    expect(marked()).toBe(false);
    waiting.ballY = 5;
    waiting.ballMotion.active = true;
    expect(marked()).toBe(false);
    waiting.ballMotion.active = false;
    expect(marked()).toBe(true);
    players[1].groupId = "other";
    expect(marked()).toBe(false);
  });
});

describe("public green etiquette", () => {
  const course = { ...DEFAULT_COURSE, tiles: DEFAULT_COURSE.tiles.map(() => "green" as const),
    elevations: DEFAULT_COURSE.elevations.map(() => 0), obstacles: [], decorations: [], buildings: [] };
  const pin = { x: 12, y: 12 };
  function putting(id: number, away: number) {
    const g = player(id);
    const start = { x: pin.x - away, y: pin.y };
    const from = { point: start, heightYards: 0 }, end = { point: pin, heightYards: 0 };
    const motion = createRetainedShotMotion({
      identity: { ...g.segments[1].motion!.identity, shotNumber: 3, club: "Putter", style: "putt" },
      yardsPerTile: 10, from, landing: from, physicalRest: end, flight: null,
      rollPath: [from, end], holed: true, rollTiming: { version: 1, steps: [0, 5] }, groundRestTerrain: "green",
    })!;
    g.pos = start;
    g.segments = [
      { kind: "pause", from: start, to: start, dur: .3, holeIndex: 0 },
      { kind: "flight", from: start, to: pin, dur: .3, holeIndex: 0, motion, shot: "putt" },
      { kind: "walk", from: start, to: pin, dur: away * .15, holeIndex: 0 },
      { kind: "walk", from: pin, to: { x: 20, y: 12 }, dur: 1.2, holeIndex: -1 },
    ];
    return g;
  }

  it("reserves the cup through a tap-in pickup, then scores exactly once", () => {
    const g = putting(1, .1), other = putting(2, .65);
    stageGroupTurns([g, other]);
    const pause = g.segments[3];
    expect(pause).toMatchObject({ kind: "pause", greenTask: "collect", from: pin });
    expect(pause.dur / LIVE.speed["1x"]).toBeCloseTo(.4);
    expect(other.segments[0].dur).toBeGreaterThanOrEqual(.615 + pause.dur - 1e-8);
    advanceGolfer(g, .615 + .5 * pause.dur, 1);
    expect(g.scoredHoles).toBe(0);
    const snapshot = structuredClone(g);
    const draw = (golfer: Golfer) => {
      const row = render(golfer);
      applyGreenHands([golfer], [row], course);
      return row;
    };
    const frame = draw(g);
    expect(frame.greenAction?.kind).toBe("pickup");
    expect(frame.greenAction?.progress).toBeCloseTo(.5);
    expect(Math.hypot(frame.x - pin.x, frame.y - pin.y)).toBeCloseTo(.3);
    expect(draw(snapshot)).toEqual(frame);
    expect(g).toEqual(snapshot);
    advanceGolfer(g, .5 * pause.dur + .01, 1);
    expect(draw(g).greenAction).toBeUndefined();
    expect(g.scoredHoles).toBe(1);
    advanceGolfer(g, 2, 1);
    expect(g.strokes).toBe(4);
  });

  it("keeps a marked ball down through a partner's pickup and returns it on contact", () => {
    const a = putting(1, 1.25), b = putting(2, .62);
    stageGroupTurns([a, b]);
    const wait = b.segments[0];
    expect(wait.greenTask).toBe("mark");
    const motion = b.segments[2].motion!;
    const sample = (time: number) => {
      b.segElapsed = time;
      const row = render(b, { ballX: b.pos.x, ballY: b.pos.y, ballMotion: {
        active: false, identity: motion.identity, pose: sampleRetainedShotMotion(motion, 1)!,
        events: [], contactTerrain: "green", groundRestTerrain: "green", collisionTerrain: null } });
      applyGreenHands([b], [row], course);
      return row;
    };
    expect(sample(.3)).toMatchObject({ ballMarked: false, greenAction: { kind: "mark" } });
    expect(sample(.48)).toMatchObject({ ballMarked: true, greenAction: { kind: "mark" } });
    expect(sample(wait.dur / 2).ballMarked).toBe(true);
    const before = sample(wait.dur - .5);
    expect(before).toMatchObject({ ballMarked: true, greenAction: { kind: "replace" } });
    expect(greenHand(before.greenAction!).ball).toBe(true);
    expect(sample(wait.dur - .3)).toMatchObject({ ballMarked: false, ballX: b.pos.x, ballY: b.pos.y });
  });

  it("does not schedule an inferred pickup or replay one on a reused slot", () => {
    const g = putting(1, .2);
    const motion = g.segments[1].motion;
    g.segments[1].motion = undefined;
    stageGroupTurns([g]);
    expect(g.segments.some(s => s.greenTask)).toBe(false);
    g.segments[1].motion = motion;
    g.segments.splice(2, 1);
    stageGroupTurns([g]);
    expect(g.segments.some(s => s.greenTask)).toBe(false);
    const row = render(g, { greenAction: { kind: "pickup", progress: .5, target: pin } });
    applyGreenHands([g], [row], course);
    expect(row.greenAction).toBeUndefined();
  });
});

describe("finishing out in a live group", () => {
  function putter(id: number, leaves: number[], terrain = "green", yardsPerTile = 8) {
    const golfer = player(id);
    const cup = { x: 0, y: 0 };
    const points = [10, ...leaves, 0].map(feet => ({
      point: { x: feet / (3 * yardsPerTile), y: 0 }, heightYards: 0,
    }));
    const strokes = points.slice(1).map((to, i) => createRetainedShotMotion({
      identity: { shotId: `putt-${id}-${i}`, holeId: "first", shotNumber: i + 2, seed: id,
        club: "Putter", style: "putt", modelVersion: "test" },
      yardsPerTile, from: points[i], landing: points[i], physicalRest: to, flight: null,
      rollPath: [points[i], to], rollTiming: { version: 1, steps: [0, 4] },
      groundRestTerrain: i ? "green" : terrain, holed: i === leaves.length,
    })!);
    const start = points[0].point;
    golfer.shotOutcomes = [{
      version: 1, id: "approach", holeId: "first", shotNumber: 1, intentId: "a", intent: "approach",
      club: "5 Iron", technique: "normal", from: golfer.pos, aim: cup, landing: start, rest: start,
      lieBefore: "tee", lieAfter: "green", carryYards: 80, rollYards: 0, penaltyStrokes: 0, holed: false,
      seed: id, facts: [], greenPutting: { version: 1, seed: id, putts: strokes.length, strokes, cup,
        leaveDistanceYards: 10 / 3, breakTiles: 0, pinDifficulty: 0, realizedSpeedFeet: 10,
        effectiveMoisture: .5, wear: 0, puttingSkill: .5, consistency: .5 },
    }];
    golfer.holeStrokes = [1 + strokes.length];
    golfer.segments = [];
    for (const [i, motion] of strokes.entries()) {
      const from = points[i].point, to = points[i + 1].point;
      const hole = { holeIndex: 0, holeId: "first" };
      golfer.segments.push({ ...hole, kind: "pause", from, to: from, dur: .3 },
        { ...hole, kind: "flight", from, to, dur: .3, shot: "putt", motion },
        { ...hole, kind: "walk", from, to, dur: .05 });
    }
    return golfer;
  }

  function schedule(first: Golfer, second = putter(2, [])) {
    const group = [first, second];
    stageGroupTurns(group);
    return group.flatMap(g => {
      let t = 0;
      return g.segments.flatMap((s, i) => {
        t += s.dur;
        return s.motion ? [{ id: g.id, start: t - s.dur - g.segments[i - 1].dur, end: t }] : [];
      });
    }).sort((a, b) => a.start - b.start);
  }

  it("gives a nearby partner time to clear a first-putt finish without delaying a distant ball", () => {
    const first = putter(1, []);
    const turns = schedule(first, putter(2, [], "green", 5));
    const collect = first.segments.find(segment => segment.greenTask === "collect")!;
    expect(collect.dur).toBeCloseTo(LIVE.pace.pickup);
    expect(turns[1].start - turns[0].end).toBeCloseTo(.05 + collect.dur);
    const shortWalk = putter(1, []);
    shortWalk.segments[2].to = { x: .05, y: 0 };
    const withoutPickup = schedule(shortWalk, putter(2, [], "green", 5));
    expect(withoutPickup[1].start - withoutPickup[0].end).toBeCloseTo(.35);
    const distant = putter(2, [], "green", 1);
    stageGroupTurns([putter(1, []), distant]);
    // Only the original address and the wait for the first stroke.
    expect(distant.segments[0].dur).toBeCloseTo(turns[0].end);
    expect(distant.segments[1].dur).toBeCloseTo(.3);
  });

  it("lets a player step away from a short miss when the turn changes", () => {
    const first = putter(1, [5]), second = putter(2, []);
    const turns = schedule(first, second);
    expect(turns.map(turn => turn.id)).toEqual([1, 2, 1]);
    expect(second.segments[0].greenTask).toBe("mark");
    expect(turns[1].start - turns[0].end).toBeCloseTo(.15 + .82);
    expect(first.segments.some(segment => segment.greenTask === "mark")).toBe(true);
    expect(turns[2].start - turns[1].end).toBeCloseTo(.05 + LIVE.pace.pickup + .82);
    const withoutMark = schedule(putter(1, [5]), putter(2, [], "green", 5));
    expect(withoutMark.map(turn => turn.id)).toEqual([1, 2, 1]);
    expect(withoutMark[1].start - withoutMark[0].end).toBeCloseTo(.15);
  });

  it("lets a player finish repeated close misses, preserving every stroke and clearing the cup", () => {
    const golfer = putter(1, [4, 1]);
    const original = structuredClone(golfer);
    const turns = schedule(golfer);
    expect(turns.map(t => t.id)).toEqual([1, 1, 1, 2]);
    for (let i = 1; i < turns.length; i++) expect(turns[i].start).toBeGreaterThan(turns[i - 1].end);
    expect(golfer.shotOutcomes).toEqual(original.shotOutcomes);
    expect(golfer.holeStrokes).toEqual(original.holeStrokes);
    expect(golfer.segments.filter(s => s.motion)).toEqual(original.segments.filter(s => s.motion));
  });

  it.each(["long", "fringe", "tournament", "detour", "stop", "legacy"])("returns to ready golf for %s", reason => {
    const golfer = putter(1, [reason === "long" ? 4.01 : 2], reason === "fringe" ? "rough" : "green", 15);
    if (reason === "tournament") golfer.tournamentId = "open";
    if (reason === "detour") golfer.segments[2].dur = 1;
    if (reason === "stop") golfer.segments[2].kind = "pause";
    if (reason === "legacy") delete golfer.shotOutcomes![0].greenPutting!.strokes;
    expect(schedule(golfer).map(t => t.id)).toEqual([1, 2, 1]);
  });
});

it("keeps the next tee free until the last partner finishes the previous green", () => {
  const first = player(1), last = player(2);
  const [address, shot] = last.segments;
  last.segments.push({ ...address }, { ...shot, shot: "putt", motion: {
    ...shot.motion!, identity: { ...shot.motion!.identity, shotNumber: 2 },
  } });
  first.segments[2].dur = .1;
  for (const g of [first, last]) {
    g.segments.push({ ...address, holeIndex: 1 }, { ...shot, holeIndex: 1 });
  }
  stageGroupTurns([first, last]);
  const elapsed = (g: Golfer, index: number) => g.segments.slice(0, index).reduce((t, s) => t + s.dur, 0);
  const rest = elapsed(last, last.segments.findIndex(s => s.shot === "putt") + 1);
  const nextAddress = first.segments.findIndex(s => s.holeIndex === 1 && s.motion) - 1;
  expect(elapsed(first, nextAddress)).toBeGreaterThanOrEqual(rest);
});
