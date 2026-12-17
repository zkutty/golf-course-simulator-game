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
import { playerStrokeTimeline } from "./shotPlayback";

function retainedPutts() {
  const course = { width: 12, height: 12, yardsPerTile: 5, tiles: Array(144).fill("green"), obstacles: [] } as unknown as PlayerRoundCourseSnapshot;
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
  expect(timeline.elapsedAt(next.end) - timeline.elapsedAt(next.strokeStart)).toBeCloseTo(1800 * .88);
  for (const progress of [0, .1, .5, .51, .56, .59, .9, 1]) expect(timeline.progressAt(timeline.elapsedAt(progress))).toBeCloseTo(progress);
  expect(timeline.indexAt(next.start)).toBe(1);
});

it("omits travel for approaches, hazards, long or discontinuous putts, and unknown terrain", () => {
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
  expect(walks(approach)).toBe(false);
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
  expect(playerStrokeTimeline(sequence, blocked).transitionAt(timeline.spans[2]!.start)).toBeUndefined();
});
