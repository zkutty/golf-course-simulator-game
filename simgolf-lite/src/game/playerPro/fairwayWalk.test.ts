import { describe, expect, it } from "vitest";
import type { PlayerPlayableRound, PlayerRoundCourseSnapshot, PlayerShotTrace } from "../models/playerProTypes";
import { resolveObstacleCollision } from "../rules/obstacleCollision";
import { createRetainedShotMotion } from "../rules/shotMotion";
import { fairwayPose, fairwayWalk, practiceTeeStance, waitingFairwayPair } from "./fairwayWalk";
import { fieldOutcome } from "./fieldOutcome";
import { playerStrokeTimeline } from "./shotPlayback";
import { playerPuttReaction } from "./playerPuttReaction";
import { createPlayerShotPlaybackDriver } from "../../ui/playerPro/usePlayerShotPlayback";
import { playerPuttCloseUpFocus } from "../../ui/renderer/playerPuttCloseUp";

function pair(terrain = "rough") {
  const tee = { x: 27, y: 8 }, pin = { x: 4, y: 8 };
  const course = { width: 32, height: 16, yardsPerTile: 10, tiles: Array(512).fill("fairway"),
    elevations: Array(512).fill(0), obstacles: [], holes: [{ id: "h", tee, pin }] } as unknown as PlayerRoundCourseSnapshot;
  const make = (partner: boolean) => {
    const id = partner ? "partner-shot-h-1" : "shot-h-1";
    const rest = partner ? { x: 4.8, y: 8.4 } : { x: 6.55, y: 8.5 };
    const flight = resolveObstacleCollision({ from: tee, to: rest, retainGeometry: true, obstacles: [],
      width: course.width, height: course.height, elevations: course.elevations, yardsPerTile: 10,
      flight: { profile: "standard", apexHeightYards: 18 } }).retained!;
    const stop = { point: rest, heightYards: 0 };
    const motion = createRetainedShotMotion({ identity: { shotId: id, holeId: "h", shotNumber: 1,
      seed: 1, club: "Driver", style: "straight_run", modelVersion: "test" }, yardsPerTile: 10,
      from: { point: tee, heightYards: 0 }, landing: stop, physicalRest: stop, flight,
      rollPath: [stop], rollTiming: { version: 1, steps: [0] }, groundRestTerrain: terrain, holed: false })!;
    const ruling = { status: "in_play", penaltyKind: "none", penaltyStrokes: 0 };
    return { id, club: "Driver", holeId: "h", shotNumber: 1, from: tee, aim: pin, rest, finalPosition: rest,
      lieBefore: "tee", lieAfter: terrain, carryYards: 210, ruling, penaltyStrokes: 0,
      evidence: [{ successful: true, holeId: "h", shotNumber: 1 }],
      sharedOutcome: { motion, requestedCarryYards: 205, physicalRest: rest, ruling, relief: { status: "not_required" } },
    } as unknown as PlayerShotTrace;
  };
  const player = make(false), shot = make(true);
  const round = { id: "practice-h", kind: "exhibition", phase: "flight", course, opponent: { id: "other" },
    currentHoleIndex: 0, scorecard: [{ complete: false }], shots: [player], pendingShot: shot, ball: player.rest,
    practicePartner: { version: 1, status: "playing", shots: [] } } as unknown as PlayerPlayableRound;
  return { round, shot, player, course };
}

describe("paired fairway travel", () => {
  it("waits for both rests, staggers the starts and goes around the nearer ball", () => {
    const { round, shot, course, player } = pair();
    const original = JSON.stringify(round);
    const plan = fairwayWalk(round, shot)!;
    expect(plan.striker.route.points.length).toBeGreaterThan(2);
    const first = fairwayPose(plan, 150);
    expect(first.striker.walking).not.toBe(first.companion.walking);
    let concurrent = 0;
    for (let ms = 0; ms <= plan.durationMs; ms += 25) {
      const { striker: a, companion: b } = fairwayPose(plan, ms);
      if (a.walking && b.walking) concurrent++;
      expect(Math.hypot(a.point.x - b.point.x, a.point.y - b.point.y)).toBeGreaterThan(1);
      expect(Math.hypot(a.point.x - player.rest.x, a.point.y - player.rest.y)).toBeGreaterThan(.78);
    }
    expect(concurrent).toBeGreaterThan(100);
    const end = fairwayPose(plan, plan.durationMs);
    expect(end.striker.point).toEqual(shot.rest);
    expect(end.companion.point).toEqual(player.rest);
    const waiting = { ...round, phase: "awaiting_shot" as const, pendingShot: null,
      practicePartner: { ...round.practicePartner!, status: "waiting" as const, shots: [shot] } };
    expect(waitingFairwayPair(waiting)).toEqual({ player: player.rest, partner: shot.rest });
    expect(playerStrokeTimeline(shot, course).pair).toBeUndefined();
    expect(JSON.stringify(round)).toBe(original);
  });

  it("does not cross a continuous pond or invent travel for relief, stale or solo shots", () => {
    const { round, shot, course } = pair();
    for (let y = 0; y < course.height; y++) course.tiles[y * course.width + 17] = "water";
    expect(fairwayWalk(round, shot)).toBeUndefined();
    const open = pair();
    for (const r of [{ ...open.round, practicePartner: undefined }, { ...open.round, shots: [] },
      { ...open.round, pendingShot: null }, { ...open.round, shots: [{ ...open.player, penaltyStrokes: 1 }] }]) {
      expect(fairwayWalk(r, open.shot)).toBeUndefined();
    }
  });

  it("holds the physical result, then walks, with one contact across pause, save and resume", () => {
    const { round, shot, course } = pair("sand");
    const timeline = playerStrokeTimeline(shot, course, round), span = timeline.spans[0]!;
    expect(timeline.outcomeAt(span.motionEnd - .0001)).toBeUndefined();
    const duration = timeline.elapsedAt(span.motionEnd);
    const beat = timeline.progressAt(duration + 400);
    expect(timeline.outcomeAt(beat)?.kind).toBe("bunker");
    expect(timeline.fairwayAt(beat)).toBeUndefined();
    for (let ms = 0; ms < timeline.totalMs; ms += 31) expect(timeline.elapsedAt(timeline.progressAt(ms))).toBeCloseTo(ms, 6);
    let driver = createPlayerShotPlaybackDriver(shot, undefined, course, round);
    const events: string[] = [];
    let resumed = false, finishes = 0;
    for (let i = 0; i < Math.ceil(timeline.totalMs / 40) + 10; i++) {
      const step = driver.advance(40);
      events.push(...step.events.map(e => e.kind));
      if (step.complete) finishes++;
      if (step.frame.fairway && !resumed && step.frame.fairway.elapsedMs > 1400) {
        expect(step.frame.motionProgress).toBe(1);
        expect(step.frame.outcome).toBeUndefined();
        const focus = playerPuttCloseUpFocus(round, step.frame)!;
        expect(focus.points).toHaveLength(timeline.pair!.striker.route.points.length + timeline.pair!.companion.route.points.length);
        expect(driver.advance(50, true).frame).toEqual(step.frame);
        const copy = JSON.parse(JSON.stringify(round)) as PlayerPlayableRound;
        driver = createPlayerShotPlaybackDriver(copy.pendingShot!, driver.cursor(), copy.course, copy);
        expect(driver.frame()).toEqual(step.frame);
        const skip = createPlayerShotPlaybackDriver(shot, driver.cursor(), course, round);
        expect(skip.advance(0, false, true)).toMatchObject({ events: [], complete: true, frame: { progress: 1 } });
        resumed = true;
      }
    }
    expect(resumed).toBe(true);
    expect(finishes).toBe(1);
    expect(events.filter(e => e === "contact")).toHaveLength(1);
  });
});

describe("field reactions", () => {
  it("uses matching aim, actual green, distance and successful evidence for a good approach", () => {
    const { shot, course } = pair("green");
    const beat = playerStrokeTimeline(shot, course).outcomeAt(.97);
    expect(beat?.kind).toBe("approach");
    expect(playerPuttReaction(beat)?.socialPose).toBe("ack");
    expect(playerPuttReaction(beat, { reducedMotion: true })).toBeNull();
    for (const trace of [{ ...shot, evidence: [] }, { ...shot, aim: shot.from }, { ...shot, lieAfter: "sand" },
      { ...shot, id: "stale" }, { ...shot, penaltyStrokes: 1 }]) expect(fieldOutcome(trace, course)).toBeUndefined();
    expect(fieldOutcome(pair().shot, course)).toBeUndefined();
  });

  it.each(["penalty_area", "out_of_bounds"] as const)("shows %s only at physical rest, never at a relief point", kind => {
    const { shot, course } = pair("water");
    const ruling = { ...shot.ruling!, status: "penalty" as const, penaltyKind: kind, penaltyStrokes: 1 };
    const trace = { ...shot, ruling, penaltyStrokes: 1, finalPosition: shot.from, lieAfter: "fairway",
      sharedOutcome: { ...shot.sharedOutcome!, ruling, finalPosition: shot.from } };
    const t = playerStrokeTimeline(trace, course);
    expect(t.outcomeAt(.92)).toBeUndefined();
    const beat = t.outcomeAt(.97);
    expect(beat?.kind).toBe(kind);
    expect(beat?.rest.point).toEqual(shot.rest);
    expect(playerPuttReaction(beat)?.socialPose).toBe("miss");
    expect(t.outcomeAt(1)).toBeUndefined();
    expect(fieldOutcome({ ...trace, ruling: shot.ruling }, course)).toBeUndefined();
  });
});


it("chooses a safe tee-side stance before the result is known and keeps it for the handoff", () => {
  const { round, shot, player, course } = pair();
  const stance = practiceTeeStance(round)!;
  expect(practiceTeeStance({ ...round, shots: [], pendingShot: player })).toEqual(stance);
  expect(fairwayPose(fairwayWalk(round, shot)!, 0).companion.point).toEqual(stance);
  expect(practiceTeeStance({ ...round, pendingShot: { ...shot, rest: { x: 12, y: 10 } } })).toEqual(stance);
  course.tiles.fill("water");
  expect(practiceTeeStance(round)).toBeUndefined();
});

it("uses a verified drop as the next stance without routing a golfer into the hazard", () => {
  const { round, shot, player } = pair();
  const drop = { x: 12, y: 8 };
  const resolved = { ...player, penaltyStrokes: 1, finalPosition: drop, rest: drop,
    sharedOutcome: { ...player.sharedOutcome!, ruling: { ...player.ruling!, status: "penalty", penaltyStrokes: 1 },
      relief: { status: "resolved", finalPosition: drop }, motion: { ...player.sharedOutcome!.motion, reliefPosition: drop } },
  } as PlayerShotTrace;
  const waiting = { ...round, phase: "awaiting_shot" as const, pendingShot: null, ball: drop, shots: [resolved],
    practicePartner: { ...round.practicePartner!, status: "waiting" as const, shots: [shot] } };
  expect(waitingFairwayPair(waiting)?.player).toEqual(drop);
  expect(fairwayWalk({ ...round, shots: [resolved] }, shot)).toBeUndefined();
  expect(waitingFairwayPair({ ...waiting, shots: [{ ...resolved, rest: shot.rest }] })).toBeUndefined();
});

it("walks to confirmed dry relief and keeps the cut if the bank is unreachable", () => {
  const { round, shot, player, course } = pair();
  const drop = { x: 12, y: 8 };
  const ruling = { ...player.ruling!, status: "penalty", penaltyKind: "penalty_area", penaltyStrokes: 1 };
  course.tiles[8 * course.width + 6] = "water";
  const resolved = { ...player, ruling, penaltyStrokes: 1, finalPosition: drop, rest: drop,
    sharedOutcome: { ...player.sharedOutcome!, ruling,
      relief: { status: "resolved", finalPosition: drop }, motion: { ...player.sharedOutcome!.motion, reliefPosition: drop } },
  } as PlayerShotTrace;
  const play = (trace = resolved) => fairwayWalk({ ...round, shots: [trace] }, shot);
  const plan = play()!;
  expect(fairwayPose(plan, plan.durationMs).companion.point).toEqual(drop);
  course.tiles[8 * course.width + 11] = "water";
  const bank = play({ ...resolved })!;
  expect(fairwayPose(bank, bank.durationMs).companion.point).toEqual({ x: 12.05, y: 8.05 });
  expect(resolved.rest).toEqual(drop);
  expect(play({ ...resolved, ruling: player.ruling })).toBeUndefined();
  expect(play({ ...resolved, finalPosition: player.rest })).toBeUndefined();
  for (let y = 0; y < course.height; y++) course.tiles[y * course.width + 15] = "water";
  expect(play({ ...resolved })).toBeUndefined();
});
