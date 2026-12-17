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

  function schedule(first: Golfer) {
    const group = [first, putter(2, [])];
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
    const turns = schedule(first);
    expect(turns[1].start - turns[0].end).toBeCloseTo(.35);
    const distant = putter(2, [], "green", 1);
    stageGroupTurns([putter(1, []), distant]);
    // Only the original address and the wait for the first stroke.
    expect(distant.segments[0].dur).toBeCloseTo(turns[0].end);
    expect(distant.segments[1].dur).toBeCloseTo(.3);
  });

  it("lets a player step away from a short miss when the turn changes", () => {
    const turns = schedule(putter(1, [5]));
    expect(turns.map(turn => turn.id)).toEqual([1, 2, 1]);
    expect(turns[1].start - turns[0].end).toBeCloseTo(.15);
    expect(turns[2].start - turns[1].end).toBeCloseTo(.35);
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
