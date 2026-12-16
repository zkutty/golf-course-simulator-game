import { describe, expect, it } from "vitest";
import type { PlayerShotTrace } from "../../game/models/playerProTypes";
import { createPlayerShotPlaybackDriver } from "./usePlayerShotPlayback";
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
