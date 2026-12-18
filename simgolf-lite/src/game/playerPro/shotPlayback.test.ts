import { describe, expect, it } from "vitest";
import { advancePlayerShotPresentation, isPlayerShotPresentation, playerShotPlaybackFrame, playerShotDurationMs, type PlayerShotPresentationV1 } from "./shotPlayback";

describe("Player Pro presentation cursor", () => {
  it("keeps address/contact separate from retained motion", () => {
    expect(playerShotPlaybackFrame("s1", .1)).toMatchObject({ addressing: true, motionProgress: 0 });
    expect(playerShotPlaybackFrame("s1", .18)).toMatchObject({ addressing: false, motionProgress: 0 });
    expect(playerShotPlaybackFrame("s1", 1)).toMatchObject({ complete: true, motionProgress: 1 });
  });
  it("gives all display sampling rates the same motion/end for the same elapsed time", () => {
    const duration = playerShotDurationMs("Driver", 250);
    for (const hz of [30, 60, 120]) {
      let cursor: PlayerShotPresentationV1 = { version: 1, shotId: "s1", progress: 0 };
      for (let i = 0; i < hz * 6; i++) cursor = advancePlayerShotPresentation(cursor, 1000 / hz, duration);
      expect(cursor.progress).toBe(1);
    }
  });
  it("pauses, bounds background gaps, and resumes a JSON cursor without replaying address", () => {
    const cursor: PlayerShotPresentationV1 = { version: 1, shotId: "s1", progress: .65 };
    expect(advancePlayerShotPresentation(cursor, 60_000, 3000, true)).toBe(cursor);
    expect(advancePlayerShotPresentation(cursor, 60_000, 3000).progress).toBeCloseTo(.65 + 1 / 30);
    const restored = JSON.parse(JSON.stringify(cursor));
    expect(isPlayerShotPresentation(restored, "s1")).toBe(true);
    expect(playerShotPlaybackFrame(restored.shotId, restored.progress).addressing).toBe(false);
    for (const invalid of [{ ...cursor, progress: NaN }, { ...cursor, progress: 1.01 }, { ...cursor, version: 2 }, { ...cursor, score: 2 }]) {
      expect(isPlayerShotPresentation(invalid, "s1")).toBe(false);
    }
    expect(isPlayerShotPresentation(cursor, "other")).toBe(false);
  });
});

import type { PlayerRoundCourseSnapshot, PlayerShotTrace } from "../models/playerProTypes";
import { createRetainedShotMotion } from "../rules/shotMotion";
import { resolveObstacleCollision } from "../rules/obstacleCollision";
import { playerStrokeTimeline } from "./shotPlayback";

function retainedPutts() {
  const course = { width: 12, height: 12, yardsPerTile: 5, tiles: Array(144).fill("green"), elevations: Array(144).fill(0), obstacles: [] } as unknown as PlayerRoundCourseSnapshot;
  const at = (x: number) => ({ point: { x, y: 5 }, heightYards: 0 });
  const putt = (from: number, to: number, holed: boolean) => createRetainedShotMotion({
    identity: { shotId: `p${from}`, holeId: "h1", shotNumber: from, seed: 1, club: "Putter", style: "putt", modelVersion: "test" },
    yardsPerTile: 5, from: at(from), landing: at(from), physicalRest: at(to), flight: null,
    rollPath: [at(from), at(to)], holed,
  })!;
  const first = putt(2, 4, false), second = putt(4, 4.2, true);
  const shot = { id: "putts", club: "Putter", carryYards: 0, sharedOutcome: { motion: first },
    greenPutting: { strokes: [second] } } as unknown as PlayerShotTrace;
  return { shot, course };
}

it("gives a real consecutive putt a walk, turn, settle and an unchanged local stroke clock", () => {
  const { shot, course } = retainedPutts();
  const timeline = playerStrokeTimeline(shot, course);
  const next = timeline.spans[1]!;
  expect(timeline.transitionAt(next.start)).toMatchObject({ phase: "walk", fromStrokeIndex: 0, walkProgress: 0 });
  expect(timeline.transitionAt(timeline.progressAt(timeline.elapsedAt(next.strokeStart) - 250))?.phase).toBe("turn");
  expect(timeline.transitionAt(timeline.progressAt(timeline.elapsedAt(next.strokeStart) - 100))).toMatchObject({ phase: "settle", walkProgress: 1, turnProgress: 1 });
  expect(timeline.transitionAt(next.strokeStart)).toBeUndefined();
  const legacy = playerStrokeTimeline(shot);
  expect(timeline.spans.map(({ start, end }) => ({ start, end }))).toEqual(legacy.spans.map(({ start, end }) => ({ start, end })));
  expect(timeline.elapsedAt(next.motionEnd) - timeline.elapsedAt(next.strokeStart)).toBeCloseTo(1800 * .88);
  expect(timeline.elapsedAt(next.end) - timeline.elapsedAt(next.motionEnd)).toBeCloseTo(700);
  for (const progress of [0, .1, .5, .51, .56, .59, .9, 1]) expect(timeline.progressAt(timeline.elapsedAt(progress))).toBeCloseTo(progress);
  expect(timeline.indexAt(next.start)).toBe(1);
});

it("holds a verified final sink at physical rest before completion without moving contacts or save boundaries", () => {
  const { shot, course } = retainedPutts();
  const saved = JSON.stringify(shot), timeline = playerStrokeTimeline(shot, course);
  const span = timeline.spans[1]!;
  const noSink = structuredClone(shot);
  noSink.greenPutting!.strokes![0]!.events.at(-1)!.kind = "rest";
  const legacy = playerStrokeTimeline(noSink, course);
  expect(timeline.spans.map(({ start, contact, end }) => ({ start, contact, end })))
    .toEqual(legacy.spans.map(({ start, contact, end }) => ({ start, contact, end })));
  expect(timeline.elapsedAt(span.contact)).toBeCloseTo(legacy.elapsedAt(span.contact));
  expect(timeline.totalMs - legacy.totalMs).toBeCloseTo(700);
  expect(timeline.outcomeAt(span.motionEnd - .00001)).toBeUndefined();
  expect(timeline.outcomeAt(span.motionEnd)).toMatchObject({ kind: "holed", make: "normal", strokeIndex: 1, progress: 0,
    rest: shot.greenPutting!.strokes![0]!.physicalRest });
  const middle = timeline.progressAt(timeline.elapsedAt(span.motionEnd) + 350);
  expect(middle).toBeLessThan(1);
  expect(timeline.strokeProgressAt(middle)).toBe(1);
  expect(timeline.outcomeAt(middle)?.progress).toBeCloseTo(.5);
  expect(timeline.outcomeAt(1)).toBeUndefined();
  expect(timeline.progressAt(timeline.totalMs)).toBe(1);
  expect(JSON.stringify(shot)).toBe(saved);
});

it("restores the same result beat with a V1 cursor and skips straight to an unanimated final state", () => {
  const { shot, course } = retainedPutts(), timeline = playerStrokeTimeline(shot, course);
  const span = timeline.spans[1]!;
  const progress = timeline.progressAt(timeline.elapsedAt(span.motionEnd) + 400);
  const cursor = { version: 1 as const, shotId: shot.id, progress };
  const restored = JSON.parse(JSON.stringify(cursor));
  expect(isPlayerShotPresentation(restored, shot.id)).toBe(true);
  const rebuilt = playerStrokeTimeline(shot, course);
  expect(rebuilt.outcomeAt(restored.progress)).toEqual(timeline.outcomeAt(progress));
  expect(rebuilt.strokeProgressAt(restored.progress)).toBe(1);
  expect(rebuilt.progressAt(rebuilt.elapsedAt(restored.progress))).toBeCloseTo(progress);
  expect(playerShotPlaybackFrame(shot.id, rebuilt.strokeProgressAt(1))).toMatchObject({ complete: true, motionProgress: 1 });
  expect(rebuilt.outcomeAt(1)).toBeUndefined();
});

it("routes around local hazards and omits long or discontinuous putts and unknown terrain", () => {
  const { shot, course } = retainedPutts();
  const walks = (trace = shot, surface: PlayerRoundCourseSnapshot | undefined = course) => {
    const { spans } = playerStrokeTimeline(trace, surface);
    return spans[1]!.strokeStart > spans[1]!.start;
  };
  expect(walks()).toBe(true);
  expect(walks(shot, { ...course, tiles: course.tiles.map((tile, index) => index === 5 * 12 + 2 ? "fairway" : tile) })).toBe(true);
  expect(walks(shot, { ...course, tiles: course.tiles.map((tile, index) => index === 5 * 12 + 3 ? "water" : tile) })).toBe(false);
  expect(walks(shot, { ...course, yardsPerTile: 20 })).toBe(false);
  expect(playerStrokeTimeline(shot).transitionAt(.6)).toBeUndefined();
  const approach = structuredClone(shot);
  approach.sharedOutcome!.motion!.identity.club = "7 Iron";
  expect(walks(approach)).toBe(true);
  const discontinuous = structuredClone(shot);
  discontinuous.greenPutting!.strokes![0]!.from.point.x += .01;
  expect(walks(discontinuous)).toBe(false);
  const relief = structuredClone(shot);
  relief.sharedOutcome!.motion!.reliefPosition = { x: 3, y: 5 };
  expect(walks(relief)).toBe(false);
});


it("walks between retained automatic putts while leaving the approach handoff untouched", () => {
  const { shot, course } = retainedPutts();
  const lag = shot.sharedOutcome!.motion!;
  const approach = structuredClone(lag);
  approach.identity.club = "7 Iron";
  const sequence = { ...shot, club: "7 Iron", sharedOutcome: { motion: approach },
    greenPutting: { strokes: [lag, ...shot.greenPutting!.strokes!] } } as unknown as PlayerShotTrace;
  const timeline = playerStrokeTimeline(sequence, course);
  expect(timeline.transitionAt(timeline.spans[1]!.start)).toBeUndefined();
  expect(timeline.transitionAt(timeline.spans[2]!.start)).toMatchObject({ phase: "walk", fromStrokeIndex: 1 });
  const blocked = { ...course, obstacles: [{ x: 3, y: 5, type: "tree" }] };
  expect(playerStrokeTimeline(sequence, blocked).routes[2]!.points.length).toBeGreaterThan(2);
});

it("exports the same cached route to locomotion and camera without changing saved contacts", () => {
  const { shot, course } = retainedPutts();
  const before = JSON.stringify(shot);
  const timeline = playerStrokeTimeline(shot, course), legacy = playerStrokeTimeline(shot);
  expect(timeline.routes[0]).toBeUndefined();
  expect(timeline.routes[1]).toEqual({ points: [{ x: 2, y: 5 }, { x: 4, y: 5 }], distance: 2 });
  expect(timeline.transitionAt(timeline.spans[1]!.start)!.route).toBe(timeline.routes[1]);
  expect(playerStrokeTimeline(shot, course).routes).toBe(timeline.routes);
  expect(timeline.spans.map(span => span.contact)).toEqual(legacy.spans.map(span => span.contact));
  expect(JSON.stringify(shot)).toBe(before);
});

it("cuts discontinuous heights, wrong holes, invalid motion, hole-outs, penalties and relief", () => {
  const { shot, course } = retainedPutts();
  const variants = [
    (trace: PlayerShotTrace) => { trace.greenPutting!.strokes![0]!.from.heightYards = 1; },
    (trace: PlayerShotTrace) => { trace.greenPutting!.strokes![0]!.identity.holeId = "other"; },
    (trace: PlayerShotTrace) => { trace.sharedOutcome!.motion!.version = 2 as 1; },
    (trace: PlayerShotTrace) => { trace.sharedOutcome!.motion!.events.at(-1)!.kind = "hole_out"; },
    (trace: PlayerShotTrace) => { trace.penaltyStrokes = 1; },
    (trace: PlayerShotTrace) => { trace.relief = { status: "resolved", type: "path_drop", candidates: [], selectedCandidateId: null, finalPosition: { x: 4, y: 5 } }; },
  ];
  for (const edit of variants) {
    const trace = structuredClone(shot);
    edit(trace);
    const timeline = playerStrokeTimeline(trace, course);
    expect(timeline.routes[1]).toBeUndefined();
    expect(timeline.transitionAt(timeline.spans[1]!.start)).toBeUndefined();
  }
});

it("walks an actual retained 71-yard approach into the first putt within the bounded clock", () => {
  const { shot, course: base } = retainedPutts();
  const course = { ...base, width: 24, height: 12, yardsPerTile: 10, tiles: Array(288).fill("fairway"), elevations: Array(288).fill(0) };
  const at = (x: number) => ({ point: { x, y: 5.5 }, heightYards: 0 });
  const make = (yards: number, club = "7 Iron") => {
    const from = at(2.5), rest = at(2.5 + yards / 10);
    const flight = club === "Putter" ? null : resolveObstacleCollision({
      from: from.point, to: rest.point, flight: { profile: "standard", apexHeightYards: 4 },
      width: course.width, height: course.height, yardsPerTile: 10, elevations: course.elevations,
      obstacles: [], retainGeometry: true,
    }).retained!;
    const approach = createRetainedShotMotion({
      identity: { ...shot.sharedOutcome!.motion!.identity, club }, yardsPerTile: 10,
      from, landing: flight ? rest : from, physicalRest: rest, flight, rollPath: flight ? [rest] : [from, rest], holed: false,
    })!;
    const putt = createRetainedShotMotion({
      identity: { ...approach.identity, shotId: "next", club: "Putter" }, yardsPerTile: 10,
      from: rest, landing: rest, physicalRest: at(rest.point.x + .1), flight: null,
      rollPath: [rest, at(rest.point.x + .1)], holed: true,
    })!;
    return { ...shot, club, carryYards: yards, sharedOutcome: { motion: approach }, greenPutting: { strokes: [putt] } } as unknown as PlayerShotTrace;
  };
  const trace = make(71), saved = JSON.stringify(trace), timeline = playerStrokeTimeline(trace, course);
  expect(timeline.routes[1]!.distance).toBeCloseTo(7.1);
  expect(timeline.routes[1]!.points).toEqual([trace.sharedOutcome!.motion!.from.point, trace.greenPutting!.strokes![0]!.from.point]);
  expect(timeline.elapsedAt(timeline.spans[1]!.strokeStart) - timeline.spans[1]!.elapsedStart).toBeCloseTo(7.1 * 1080 + 220 + 180);
  expect(timeline.spans.map(({ start, contact, end }) => ({ start, contact, end })))
    .toEqual(playerStrokeTimeline(trace).spans.map(({ start, contact, end }) => ({ start, contact, end })));
  expect(JSON.stringify(trace)).toBe(saved);
  expect(playerStrokeTimeline(make(80), course).routes[1]).toBeDefined();
  expect(playerStrokeTimeline(make(81), course).routes[1]).toBeUndefined();
  expect(playerStrokeTimeline(make(35, "Putter"), course).routes[1]).toBeDefined();
  expect(playerStrokeTimeline(make(41, "Putter"), course).routes[1]).toBeUndefined();
});
