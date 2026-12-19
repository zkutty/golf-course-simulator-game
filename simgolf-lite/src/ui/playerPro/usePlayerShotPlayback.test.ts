import { describe, expect, it } from "vitest";
import type { PlayerShotTrace } from "../../game/models/playerProTypes";
import type { SavePayload } from "../../utils/save";
import { createPlayerShotPlaybackDriver, snapshotPlayerPlayback } from "./usePlayerShotPlayback";
import { playerShotDurationMs } from "../../game/playerPro/shotPlayback";

const shot = {
  id: "s1", club: "Driver", carryYards: 250,
  sharedOutcome: { motion: { events: [
    { kind: "launch", time: 0 }, { kind: "collision", time: .4 },
    { kind: "first_contact", time: .72 }, { kind: "hole_out", time: 1 },
  ] } },
} as unknown as PlayerShotTrace;

describe("Player Pro independent presentation driver", () => {
  it("keeps the address stationary, advances intermediate motion and claims completion exactly once", () => {
    const clock = createPlayerShotPlaybackDriver(shot);
    const events: string[] = [];
    let completions = 0;
    for (let index = 0; index < 300; index += 1) {
      const next = clock.advance(20);
      events.push(...next.events.map((event) => event.kind));
      if (next.complete) completions += 1;
      if (next.frame.progress < .18) expect(next.frame.motionProgress).toBe(0);
      if (next.frame.progress > .3 && next.frame.progress < .9) expect(next.frame.motionProgress).toBeGreaterThan(0);
    }
    expect(events).toEqual(["contact", "collision", "first_contact", "hole_out"]);
    expect(completions).toBe(1);
    expect(clock.advance(1000).complete).toBe(false);
  });

  it("freezes paused/modal/hidden time, caps background gaps and resumes the same shot cursor", () => {
    const clock = createPlayerShotPlaybackDriver(shot, { version: 1, shotId: "s1", progress: .65 });
    const before = clock.cursor();
    expect(clock.advance(60_000, true).frame.progress).toBe(.65);
    expect(clock.cursor()).toEqual(before);
    const resumed = clock.advance(60_000);
    expect(resumed.frame.progress).toBeCloseTo(.65 + 100 / playerShotDurationMs(shot.club, shot.carryYards));
    expect(resumed.events).toEqual([]);
    const restored = createPlayerShotPlaybackDriver(shot, JSON.parse(JSON.stringify(clock.cursor())));
    const resumedEvents: string[] = [];
    for (let index = 0; index < 200; index += 1) resumedEvents.push(...restored.advance(20).events.map((event) => event.kind));
    expect(resumedEvents).toEqual(["first_contact", "hole_out"]);
  });

  it("skip/reduced motion use final authority once without a burst of skipped sounds", () => {
    const clock = createPlayerShotPlaybackDriver(shot);
    expect(clock.advance(0, false, true)).toMatchObject({ frame: { complete: true, progress: 1, motionProgress: 1 }, complete: true, events: [] });
    expect(clock.advance(0, false, true).complete).toBe(false);
    expect(clock.advance(20).events).toEqual([]);
    const other = { ...shot, id: "s2" };
    const next = createPlayerShotPlaybackDriver(other, { version: 1, shotId: "s1", progress: .9 });
    expect(next.cursor()).toEqual({ version: 1, shotId: "s2", progress: 0 });
  });

  it("reload at a completed cursor claims one pending finish without replaying contact or scores", () => {
    const clock = createPlayerShotPlaybackDriver(shot, { version: 1, shotId: "s1", progress: 1 });
    expect(clock.advance(0)).toMatchObject({ complete: true, events: [] });
    expect(clock.advance(0)).toMatchObject({ complete: false, events: [] });
  });
});

it("resumes the actual lag and tap-in and makes exactly one completion claim", () => {
  const approach = structuredClone(shot);
  approach.sharedOutcome!.motion! = { ...approach.sharedOutcome!.motion!, events: approach.sharedOutcome!.motion!.events.slice(0, -1) };
  const putt = (steps: number, kind: string) => ({ groundTiming: { steps: [0, steps] },
    events: [{ kind: "launch", time: 0 }, { kind: "first_contact", time: 0 }, { kind, time: 1 }] });
  approach.greenPutting = { putts: 2, strokes: [putt(50, "rest"), putt(4, "hole_out")] } as unknown as PlayerShotTrace["greenPutting"];
  let driver = createPlayerShotPlaybackDriver(approach);
  const contacts: string[] = [], durations = [0, 0, 0];
  let restored = false, completed = 0, cups = 0;
  for (let i = 0; i < 550; i++) {
    const { frame, events, complete } = driver.advance(20);
    if (!frame.complete) durations[frame.strokeIndex!]++;
    for (const event of events) {
      if (event.kind === "contact") contacts.push(event.club!);
      if (event.kind === "hole_out") cups++;
    }
    if (frame.strokeIndex === 1 && frame.motionProgress > .4 && !restored) {
      driver = createPlayerShotPlaybackDriver(approach, structuredClone(driver.cursor()));
      expect(driver.frame()).toEqual(frame);
      expect(driver.advance(900, true).frame).toEqual(frame);
      restored = true;
    }
    if (complete) completed++;
  }
  expect(restored).toBe(true);
  expect(contacts).toEqual(["Driver", "Putter", "Putter"]);
  expect(durations[1]).toBeGreaterThan(durations[2]);
  expect([completed, cups]).toEqual([1,1]);
});

import { createRetainedShotMotion } from "../../game/rules/shotMotion";
import { playerStrokeTimeline } from "../../game/playerPro/shotPlayback";
import type { PlayerRoundCourseSnapshot } from "../../game/models/playerProTypes";

it("restores every putt transition phase with the ball held, then emits each contact and cup once", () => {
  const course = { width: 12, height: 12, yardsPerTile: 5, tiles: Array(144).fill("green"), elevations: Array(144).fill(0), obstacles: [] } as unknown as PlayerRoundCourseSnapshot;
  const at = (x: number) => ({ point: { x, y: 5 }, heightYards: 0 });
  const putt = (from: number, to: number, holed: boolean) => createRetainedShotMotion({
    identity: { shotId: `p${from}`, holeId: "h1", shotNumber: from, seed: 1, club: "Putter", style: "putt", modelVersion: "test" },
    yardsPerTile: 5, from: at(from), landing: at(from), physicalRest: at(to), flight: null,
    rollPath: [at(from), at(to)], holed,
  })!;
  const sequence = { id: "putts", club: "Putter", carryYards: 0, sharedOutcome: { motion: putt(2, 4, false) },
    greenPutting: { strokes: [putt(4, 4.2, true)] } } as unknown as PlayerShotTrace;
  const timeline = playerStrokeTimeline(sequence, course), span = timeline.spans[1]!;
  for (const [phase, progress] of [["walk", timeline.progressAt(span.elapsedStart + 200)],
    ["turn", timeline.progressAt(timeline.elapsedAt(span.strokeStart) - 250)], ["settle", timeline.progressAt(timeline.elapsedAt(span.strokeStart) - 100)]] as const) {
    const saved = { version: 1 as const, shotId: sequence.id, progress };
    const driver = createPlayerShotPlaybackDriver(sequence, saved, course);
    const frame = driver.frame();
    expect(frame).toMatchObject({ strokeIndex: 1, strokeProgress: 0, motionProgress: 0, addressing: true, transition: { phase } });
    expect(driver.advance(100, true).frame).toEqual(frame);
    expect(createPlayerShotPlaybackDriver(sequence, JSON.parse(JSON.stringify(driver.cursor())), course).frame()).toEqual(frame);
    const events: string[] = [];
    let completed = 0;
    for (let index = 0; index < Math.ceil(timeline.totalMs / 20) + 1; index++) {
      const result = driver.advance(20);
      events.push(...result.events.map(event => event.kind));
      if (result.complete) completed++;
    }
    expect(events).toEqual(["contact", "hole_out"]);
    expect(completed).toBe(1);
  }
  // V1 saves use the same normalized before/after-contact positions as before locomotion.
  for (const local of [.17, .19]) {
    const progress = span.start + (span.end - span.start) * local;
    const resumed = createPlayerShotPlaybackDriver(sequence, { version: 1, shotId: sequence.id, progress }, course);
    const kinds: string[] = [];
    for (let i = 0; i < 120; i++) kinds.push(...resumed.advance(20).events.map(event => event.kind));
    expect(kinds).toEqual(local < .18 ? ["contact", "hole_out"] : ["hole_out"]);
  }
  const skipped = createPlayerShotPlaybackDriver(sequence, { version: 1, shotId: sequence.id, progress: span.start }, course);
  expect(skipped.advance(0, false, true)).toMatchObject({ events: [], complete: true, frame: { strokeIndex: 1, progress: 1 } });
  expect(skipped.frame().transition).toBeUndefined();
  expect(skipped.advance(0, false, true).complete).toBe(false);
});

it("holds an observed near miss and a make once each, including a save mid-reaction", () => {
  const at = (x: number) => ({ point: { x, y: 4 }, heightYards: 0 });
  const putt = (n: number, from: number, to: number, holed: boolean) => createRetainedShotMotion({
    identity: { shotId: "putt-" + n, holeId: "h1", shotNumber: n, seed: 2, club: "Putter", style: "putt", modelVersion: "test" },
    yardsPerTile: 5, from: at(from), landing: at(from), physicalRest: at(to), flight: null,
    rollPath: [at(from), at(to)], holed,
  })!;
  const sequence = { id: "putt-1", holeId: "h1", club: "Putter", carryYards: 0,
    sharedOutcome: { motion: putt(1, 2, 4.94, false) },
    greenPutting: { cup: at(5).point, strokes: [putt(2, 4.94, 5, true)] } } as unknown as PlayerShotTrace;
  const timeline = playerStrokeTimeline(sequence);
  let driver = createPlayerShotPlaybackDriver(sequence);
  const cues: string[] = [];
  let finishes = 0;
  for (let i = 0; i < 600; i++) {
    const step = driver.advance(17);
    cues.push(...step.events.map(event => event.kind));
    const beat = step.frame.outcome;
    const span = timeline.spans[step.frame.strokeIndex!]!;
    if (step.frame.progress < span.motionEnd) expect(beat).toBeUndefined();
    if (beat && !cues.includes(beat.kind)) {
      expect(step.frame.motionProgress).toBe(1);
      expect(step.complete).toBe(false);
      cues.push(beat.kind);
      driver = createPlayerShotPlaybackDriver(sequence, structuredClone(driver.cursor()));
      expect(driver.advance(75, true).frame).toEqual(step.frame);
      const skipped = createPlayerShotPlaybackDriver(sequence, driver.cursor()).advance(0, false, true);
      expect(skipped.events).toEqual([]);
      expect(skipped.frame.outcome).toBeUndefined();
      expect(skipped.complete).toBe(true);
    }
    if (step.complete) finishes++;
  }
  expect(cues).toEqual(["contact", "near_miss", "contact", "hole_out", "holed"]);
  expect(finishes).toBe(1);
});

it("saves the exact displayed cursor between checkpoints without mutating or reviving an old shot", () => {
  const round = { phase: "flight", pendingShot: shot, shotPresentation: { version: 1, shotId: shot.id, progress: .94 } };
  const payload = { world: { playerPro: { activeRound: round } } } as unknown as SavePayload;
  const frame = { ...createPlayerShotPlaybackDriver(shot).frame(), progress: .9632 };
  const saved = snapshotPlayerPlayback(payload, shot, frame);
  expect(saved.world.playerPro!.activeRound!.shotPresentation?.progress).toBe(.9632);
  expect(round.shotPresentation.progress).toBe(.94);
  expect(snapshotPlayerPlayback(saved, shot, frame)).toBe(saved);
  expect(snapshotPlayerPlayback(payload, { ...shot }, frame)).toBe(payload);
  for (const progress of [0, .91, 1, NaN]) {
    expect(snapshotPlayerPlayback(payload, shot, { ...frame, progress })).toBe(payload);
  }
});
