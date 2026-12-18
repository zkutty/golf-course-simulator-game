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
