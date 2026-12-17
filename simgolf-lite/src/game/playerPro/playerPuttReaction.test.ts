import { describe, expect, it } from "vitest";
import type { PlayerRoundCourseSnapshot, PlayerShotTrace } from "../models/playerProTypes";
import { createRetainedShotMotion, sampleRetainedShotMotion } from "../rules/shotMotion";
import { playerPuttOutcome, playerPuttReaction } from "./playerPuttReaction";
import { playerStrokeTimeline } from "./shotPlayback";
import { isValidGreenPutting, resolveAutomaticPutts } from "../greens/greenPutting";

function fixture(holed = false, from = 2, to = 4.06) {
  const at = (x: number) => ({ point: { x, y: 5 }, heightYards: 0 });
  const motion = createRetainedShotMotion({ identity: { shotId: "putt", holeId: "h1", shotNumber: 4,
    seed: 1, club: "Putter", style: "putt", modelVersion: "test" }, yardsPerTile: 5,
    from: at(from), landing: at(from), physicalRest: at(to), flight: null, rollPath: [at(from), at(to)], holed })!;
  const course = { width: 12, height: 12, yardsPerTile: 5, tiles: Array(144).fill("green"),
    elevations: Array(144).fill(0), obstacles: [], holes: [{ id: "h1", pin: { x: 4, y: 5 }, par: 3 }] } as unknown as PlayerRoundCourseSnapshot;
  const shot = { id: "putt", holeId: "h1", club: "Putter", carryYards: 0, holed,
    shotNumber: 4, penaltyStrokes: 0, sharedOutcome: { motion } } as unknown as PlayerShotTrace;
  return { shot, motion, course };
}

describe("verified putt presentation outcomes", () => {
  it("gives a real close miss a post-rest beat without inventing a hole-out", () => {
    const { shot, motion, course } = fixture();
    const before = JSON.stringify(shot), timeline = playerStrokeTimeline(shot, course), span = timeline.spans[0]!;
    expect(timeline.outcomeAt(span.contact)).toBeUndefined();
    expect(timeline.outcomeAt(span.motionEnd - .00001)).toBeUndefined();
    const beat = timeline.outcomeAt(timeline.progressAt(timeline.elapsedAt(span.motionEnd) + 325));
    expect(beat).toMatchObject({ kind: "near_miss", durationMs: 650 });
    expect(beat!.progress).toBeCloseTo(.5);
    expect(playerPuttReaction(beat)).toEqual({ socialPose: "miss", socialProgress: beat!.progress, reaction: null });
    expect(sampleRetainedShotMotion(motion, timeline.strokeProgressAt(span.motionEnd))).toMatchObject({ phase: "rest", point: motion.physicalRest.point });
    expect(motion.events.some(event => event.kind === "hole_out")).toBe(false);
    expect(JSON.stringify(shot)).toBe(before);
  });

  it("uses a quiet acknowledgement for a bogey make and recognizes distance without guessing the score", () => {
    const { shot, motion, course } = fixture(true, 3.5, 4);
    const outcome = playerPuttOutcome(shot, motion, course)!;
    expect(outcome).toMatchObject({ kind: "holed", make: "normal", durationMs: 700 });
    expect(playerPuttReaction({ ...outcome, strokeIndex: 0, progress: .5 }))
      .toEqual({ socialPose: "ack", socialProgress: .5, reaction: null });
    const long = fixture(true, 2, 4);
    expect(playerPuttOutcome(long.shot, long.motion, long.course)).toMatchObject({ kind: "holed", make: "long", durationMs: 900 });
  });

  it("rejects missing, invalid, contradictory, relief, penalty and unsupported putt results", () => {
    const { shot, motion, course } = fixture();
    expect(playerPuttOutcome(shot, undefined, course)).toBeUndefined();
    expect(playerPuttOutcome(shot, motion)).toBeUndefined();
    const variants = [
      (trace: PlayerShotTrace) => { trace.penaltyStrokes = 1; },
      (trace: PlayerShotTrace) => { trace.ruling = { status: "penalty", penaltyStrokes: 0 } as PlayerShotTrace["ruling"]; },
      (trace: PlayerShotTrace) => { trace.sharedOutcome!.ruling = { status: "penalty", penaltyStrokes: 1 } as NonNullable<PlayerShotTrace["ruling"]>; },
      (trace: PlayerShotTrace) => { trace.relief = { status: "resolved", type: "play_as_it_lies" } as PlayerShotTrace["relief"]; },
      (trace: PlayerShotTrace) => { trace.sharedOutcome!.motion!.reliefPosition = { x: 4, y: 5 }; },
      (trace: PlayerShotTrace) => { trace.sharedOutcome!.motion!.version = 2 as 1; },
      (trace: PlayerShotTrace) => { trace.sharedOutcome!.motion!.identity.holeId = "other"; },
      (trace: PlayerShotTrace) => { trace.greenPutting = { cup: { x: 3, y: 5 } } as PlayerShotTrace["greenPutting"]; },
      (trace: PlayerShotTrace) => { trace.greenPutting = { fallback: "stroke_limit" } as PlayerShotTrace["greenPutting"]; },
    ];
    for (const edit of variants) {
      const trace = structuredClone(shot);
      edit(trace);
      expect(playerPuttOutcome(trace, trace.sharedOutcome!.motion, course)).toBeUndefined();
      expect(playerStrokeTimeline(trace, course).outcomeAt(.97)).toBeUndefined();
    }
    const inCupWithoutSink = fixture(false, 2, 4), far = fixture(false, 2, 4.5), nudge = fixture(false, 4.1, 4.06);
    for (const value of [inCupWithoutSink, far, nudge]) expect(playerPuttOutcome(value.shot, value.motion, value.course)).toBeUndefined();
    const contradictorySink = fixture(true);
    expect(playerPuttOutcome(contradictorySink.shot, contradictorySink.motion, contradictorySink.course)).toBeUndefined();
  });

  it("keeps reduced motion, completed/skip states and unavailable results quiet", () => {
    const { shot, course } = fixture(true, 2, 4), timeline = playerStrokeTimeline(shot, course);
    const beat = timeline.outcomeAt(.97)!;
    expect(playerPuttReaction(beat)).not.toBeNull();
    expect(playerPuttReaction(beat, { reducedMotion: true })).toBeNull();
    expect(playerPuttReaction(beat, { complete: true })).toBeNull();
    expect(playerPuttReaction(timeline.outcomeAt(1))).toBeNull();
    expect(playerPuttReaction(undefined)).toBeNull();
    expect(playerPuttReaction({ ...beat, progress: NaN })).toBeNull();
  });

  it("accepts a real generated final tap-in, holds its one sink and rejects fallback or hazardous evidence", () => {
    const { shot, course } = fixture(false, 2, 3.97);
    const greenPutting = resolveAutomaticPutts({ snapshot: course, holeId: "h1", rest: { x: 3.97, y: 5 },
      skills: { putting: 95, shortGame: 95, recovery: 95 }, seed: 1, owner: { shotId: shot.id, shotNumber: 4 } });
    expect(isValidGreenPutting(greenPutting)).toBe(true);
    expect(greenPutting.fallback).toBeUndefined();
    const sequence = { ...shot, greenPutting };
    const timeline = playerStrokeTimeline(sequence, course), final = timeline.spans.at(-1)!;
    expect(greenPutting.strokes!.flatMap(stroke => stroke.events).filter(event => event.kind === "hole_out")).toHaveLength(1);
    expect(timeline.outcomeAt(final.motionEnd)).toMatchObject({ kind: "holed", make: "normal", durationMs: 700 });
    const progress = timeline.progressAt(timeline.totalMs - 100);
    expect(progress).toBeLessThan(1);
    expect(sampleRetainedShotMotion(greenPutting.strokes!.at(-1), timeline.strokeProgressAt(progress)))
      .toMatchObject({ phase: "hole_out", point: course.holes[0]!.pin });
    const fallback = { ...sequence, greenPutting: { ...greenPutting, fallback: "invalid_surface" as const } };
    expect(playerPuttOutcome(fallback, greenPutting.strokes!.at(-1), course)).toBeUndefined();
    const water = structuredClone(greenPutting.strokes!.at(-1)!);
    water.groundRestTerrain = "water";
    expect(playerPuttOutcome(sequence, water, course)).toBeUndefined();
  });
});
