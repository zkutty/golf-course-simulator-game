import { expect, it } from "vitest";
import { createRetainedShotMotion, sampleRetainedShotMotion } from "../rules/shotMotion";
import { followStroke } from "./followStroke";
import type { Golfer, GolferRenderData, Segment } from "./types";

it("samples the original putting path between ticks without advancing the cursor or changing the result", () => {
  const from = { point: { x: 7, y: 3 }, heightYards: 0 }, to = { point: { x: 8, y: 3 }, heightYards: 0 };
  const motion = createRetainedShotMotion({
    identity: { shotId: "roll", holeId: "one", shotNumber: 3, seed: 1, club: "Putter", style: "stock", modelVersion: "test" },
    yardsPerTile: 10, from, landing: from, physicalRest: to, flight: null, rollPath: [from, to], holed: true,
  })!;
  const flight: Segment = { kind: "flight", holeIndex: 0, motion, from: from.point, to: to.point, dur: .2 };
  const g = { id: 1, segElapsed: .05, segIndex: 0, segments: [flight] } as Golfer;
  const row = { id: 1, shot: "putt", segKind: "flight", segT: .25,
    ballMotion: { active: true, identity: motion.identity, pose: sampleRetainedShotMotion(motion, .25) } } as GolferRenderData;
  const original = structuredClone([g, row]);
  const view = followStroke(g, row)!;
  expect(view.scale).toBeLessThan(1);
  const mid = view.sample(.025);
  expect(mid.segT).toBeCloseTo(.375);
  expect(mid.ballMotion!.pose).toEqual(sampleRetainedShotMotion(motion, mid.segT));
  expect(mid.ballX).toBe(mid.ballMotion!.pose.point.x);
  expect([g, row]).toEqual(original);
  expect(followStroke(g, { ...row, id: 2 })).toBeUndefined();
  expect(followStroke(g, { ...row, shot: null })).toBeUndefined();
  expect(followStroke(g, { ...row, ballMotion: null })).toBeUndefined();
  g.segments.unshift({ ...flight, kind: "pause", motion: undefined });
  expect(followStroke(g, { ...row, segKind: "pause" })!.scale).toBeLessThan(1);
  g.segments[1] = { ...flight, motion: undefined };
  expect(followStroke(g, { ...row, segKind: "pause" })).toBeUndefined();
});
