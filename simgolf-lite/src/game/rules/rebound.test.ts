import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import type { Course } from "../models/types";
import { createLiveState, liveRenderData, stepLive } from "../live/simulation";
import { advanceGolfer } from "../live/golfer";
import { restoreLiveSimulation, snapshotLiveSimulation } from "../live/persistence";
import { REBOUND_GRAVITY, ROLLOUT_STEP_SECONDS, reboundRestitution, sampleGreenRolloutPath } from "../greens/greenRollout";
import type { PlayerRoundCourseSnapshot } from "../models/playerProTypes";
import { resolvePlayableShot, type PlayerShotSelection } from "../playerPro/playerPro";
import { reboundHeightPx, retainedPreviewShotPose } from "../render/ballFlight";
import { advanceOpeningPlaybackPhase, openingPlaybackFrame, openingShots, openingStrokeTiming } from "../onboarding/openingDemo";
import type { InvitedPreviewEvidence } from "../onboarding/invitedPreview";
import { isValidSharedShotOutcome } from "./contracts";
import { createShotModelSnapshotV1 } from "./shotModelSnapshot";
import { isValidRetainedShotMotionV1, sampleRetainedShotMotion, type RetainedShotMotionV1 } from "./shotMotion";

function course(terrain = "fairway", grade = 0): PlayerRoundCourseSnapshot {
  return { courseId: "rebound", courseName: "Rebound", theme: "parkland", width: 64, height: 24,
    yardsPerTile: 10, tiles: Array(64 * 24).fill(terrain),
    elevations: Array.from({ length: 64 * 24 }, (_, i) => 3 + grade * (i % 64)), obstacles: [],
    holes: [{ id: "h1", name: "First", par: 4, tee: { x: 3, y: 12 }, pin: { x: 55, y: 12 }, waypoints: [] }],
    shotModel: createShotModelSnapshotV1() };
}
function hit(snapshot = course(), changes: Partial<PlayerShotSelection> = {}, individualPlayback = true) {
  return resolvePlayableShot({ snapshot, holeId: "h1", shotNumber: 1, from: { x: 3, y: 12 },
    lie: changes.club === "Putter" ? "green" : "fairway", seed: 42, individualPlayback,
    skills: { power: 80, driving: 80, irons: 80, shortGame: 80, recovery: 80, putting: 80 },
    selection: { club: "7 Iron", technique: "normal", style: "straight_run", power: 1, aim: { x: 50, y: 12 }, ...changes } });
}
const motionOf = (shot: ReturnType<typeof hit>) => shot.sharedOutcome!.motion!;
function sampleAt(motion: RetainedShotMotionV1, seconds: number) {
  const contact = motion.groundPath[0].time;
  const fraction = seconds / (motion.groundTiming!.steps.at(-1)! * ROLLOUT_STEP_SECONDS);
  const time = contact + fraction * (1 - contact);
  return sampleRetainedShotMotion(motion, time)!;
}

describe("retained physical rebound", () => {
  it("shows retained touchdown, every short hop, and rest even when Watch frames arrive late", () => {
    const resolved = hit();
    const motion = motionOf(resolved);
    const evidence: InvitedPreviewEvidence = {
      id: "watch-rebound", holeId: "h1", holeIndex: 0, runSeed: 42, version: 1, courseName: "Rebound", holeFingerprint: "rebound",
      group: [{ id: "preview-first", name: "Casey", archetype: "casual", reaction: "pleased", par: 4, strokes: 1,
        expectedScore: 4, satisfaction: 75, thought: "", shots: [{ id: motion.identity.shotId, shotNumber: 1, intent: "safe",
          club: motion.identity.club, from: motion.from.point, landing: motion.landing.point, rest: resolved.rest,
          lieAfter: "fairway", penaltyStrokes: 0 }],
        scoreEvidence: { version: 1, finish: null, swings: [{ motion, physicalRest: motion.physicalRest.point,
          penaltyStrokes: 0, automaticPutts: 0, strokeCost: 1 }] } }],
    };
    const shots = openingShots(evidence);
    const { strokeMs, totalMs } = openingStrokeTiming(shots, 0);
    const contact = motion.groundPath[0].time;
    let phase = (.16 + .70 * contact) * strokeMs / totalMs - 100 / totalMs;
    const frames = [];
    const frameLimit = Math.ceil(totalMs / 200) + motion.events.length + motion.rebound!.hops.length;
    while (phase < 1 && frames.length < frameLimit) {
      phase = advanceOpeningPlaybackPhase(shots, 0, phase, 420, 1);
      frames.push(openingPlaybackFrame(evidence, 0, phase)!);
    }
    expect(frames[0].pose).toMatchObject({ phase: "touchdown", ball: motion.landing.point, heightPx: 0 });
    for (const hop of motion.rebound!.hops) {
      const middle = sampleAt(motion, (hop.startSeconds + hop.endSeconds) / 2);
      const sampled = frames.find((frame) => Math.abs(frame.progress - middle.time) < 1e-9);
      expect(sampled?.pose).toMatchObject({ phase: "rollout" });
      expect(sampled?.pose?.heightPx).toBeCloseTo(reboundHeightPx(middle.reboundYards!), 9);
    }
    expect(phase).toBe(1);
    expect(frames.at(-1)?.pose).toMatchObject({ phase: "rest", ball: resolved.rest, heightPx: 0 });
  });

  it("resolves gravity and lossy impacts on the existing horizontal path, then rolls to the same score", () => {
    const shot = hit(), motion = motionOf(shot);
    const old = hit(course(), {}, false), historical = motionOf(old);
    expect(historical).not.toHaveProperty("rebound");
    const { rebound, ...rest } = motion;
    expect(rest).toEqual(historical);
    expect(shot.greenRollout).toEqual(old.greenRollout);
    expect(shot.ruling).toEqual(old.ruling);
    expect(shot.rest).toEqual(old.rest);
    expect(isValidSharedShotOutcome(shot.sharedOutcome)).toBe(true);
    expect(rebound!.hops.length).toBeGreaterThanOrEqual(2);
    const [first, second] = rebound!.hops;
    expect(first.startSeconds).toBe(0);
    expect(first.endSeconds).toBeCloseTo(2 * first.launchYardsPerSecond / REBOUND_GRAVITY, 10);
    expect(second.startSeconds).toBe(first.endSeconds);
    expect(second.launchYardsPerSecond).toBeCloseTo(first.launchYardsPerSecond * reboundRestitution(rebound!), 10);
    const apex = sampleAt(motion, first.endSeconds / 2);
    expect(apex.reboundYards).toBeCloseTo(first.launchYardsPerSecond ** 2 / (2 * REBOUND_GRAVITY), 10);
    expect(apex.heightYards).toBeCloseTo(7.5 + apex.reboundYards!, 10);
    expect(sampleAt(motion, 0).reboundYards).toBeUndefined();
    for (const hop of rebound!.hops) expect(sampleAt(motion, hop.endSeconds).heightYards).toBeCloseTo(7.5, 10);
    expect(sampleAt(motion, (second.startSeconds + second.endSeconds) / 2).reboundYards).toBeLessThan(apex.reboundYards!);
    expect(sampleRetainedShotMotion(motion, 1)).toMatchObject({ heightYards: 7.5, phase: "rest", point: shot.rest });
    expect(motion.events.map(e => e.kind)).toEqual(["launch", "first_contact", "rest"]);
    const watch = retainedPreviewShotPose({ ...shot, motion }, apex.time);
    expect(watch).toMatchObject({ ball: apex.point, landed: true, heightPx: reboundHeightPx(apex.reboundYards!) });
    expect(watch.heightPx).toBeGreaterThan(2);
    const fraction = (apex.time - motion.flight!.endTime) / (1 - motion.flight!.endTime);
    const point = sampleGreenRolloutPath(shot.greenRollout!.path, shot.greenRollout!.timing!, fraction)!;
    expect(apex.point.x).toBeCloseTo(point.x, 10);
    expect(apex.point.y).toBeCloseTo(point.y, 10);
    expect(sampleAt(historical, first.endSeconds / 2).heightYards).toBe(7.5);
  });

  it("retains an actual live bounce across a paused save with exactly the Watch track", () => {
    const live: Course = { name: "Live rebound", width: 64, height: 20,
      tiles: new Array(1280).fill("fairway"), elevations: new Array(1280).fill(0),
      holes: [{ id: "styles", tee: { x: 3, y: 10 }, green: { x: 40, y: 10 }, parMode: "MANUAL", parManual: 4 }],
      obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 60, condition: .8 };
    const state = createLiveState(live, DEFAULT_WORLD, 2);
    for (let step = 0; !state.golfers.length && step < 2000; step++) stepLive(state, live, 1);
    const golfer = state.golfers[0];
    const index = golfer.segments.findIndex(segment => segment.motion?.rebound);
    expect(index).toBeGreaterThanOrEqual(0);
    const segment = golfer.segments[index], motion = segment.motion!;
    const apex = sampleAt(motion, motion.rebound!.hops[0].endSeconds / 2);
    golfer.segIndex = index;
    golfer.segElapsed = 0;
    golfer.finished = false;
    advanceGolfer(golfer, segment.dur * apex.time, .8);
    const saved = JSON.parse(JSON.stringify(snapshotLiveSimulation({ state, pendingCash: 0, speed: "paused", selectedGolferId: golfer.id })));
    const restored = restoreLiveSimulation(saved)!;
    const pose = liveRenderData(restored.state).find(item => item.id === golfer.id)!.ballMotion!.pose;
    expect(pose.reboundYards).toBeCloseTo(apex.reboundYards!, 10);
    expect(pose.heightYards).toBeCloseTo(apex.heightYards, 10);
    const shot = golfer.shotOutcomes!.find(outcome => outcome.id === motion.identity.shotId)!;
    const watch = retainedPreviewShotPose({ ...shot, motion }, pose.time);
    expect(watch.ball).toEqual(pose.point);
    expect(watch.heightPx).toBeCloseTo(reboundHeightPx(pose.reboundYards!), 10);
  });

  it("uses surface, moisture, firmness, spin, slope and incoming energy", () => {
    const launch = (shot: ReturnType<typeof hit>) => motionOf(shot).rebound!.hops[0].launchYardsPerSecond;
    const fairway = launch(hit());
    expect(launch(hit(course("green")))).toBeLessThan(fairway);
    expect(launch(hit(course("path")))).toBeGreaterThan(fairway);
    expect(launch(hit(course(), { style: "high_spin", technique: "backspin" }))).toBeLessThan(fairway);
    expect(launch(hit(course(), { power: .45 }))).toBeLessThan(fairway);
    expect(launch(hit(course("fairway", .1)))).toBeGreaterThan(launch(hit(course("fairway", -.1))));
    for (const flightProfile of ["high", "low"] as const) {
      const value = motionOf(hit(course(), { flightProfile }));
      expect(value.rebound!.hops[0].endSeconds).toBeGreaterThan(0);
      expect(value).toEqual(motionOf(hit(course(), { flightProfile })));
    }
    const wet = course();
    wet.weather = { kind: "heavy_rain", rainInches: 1, windMph: 0, temperatureF: 60,
      carryMultiplier: 1, paceMultiplier: 1, dispersionMultiplier: 1 };
    const wetMotion = motionOf(hit(wet)), dryMotion = motionOf(hit());
    expect(wetMotion.rebound!.firmness).toBeLessThan(dryMotion.rebound!.firmness);
    expect(wetMotion.rebound!.moisture).toBeGreaterThan(dryMotion.rebound!.moisture);
    expect(launch(hit(wet))).toBeLessThan(fairway);
  });

  it("does not simulate clearance over plugs, hazards, putts, collisions or an obstacle just beyond touchdown", () => {
    for (const material of ["water", "wetland", "sand", "waste_area", "rough", "deep_rough"]) {
      expect(motionOf(hit(course(material))).rebound).toBeUndefined();
    }
    expect(motionOf(hit(course("green"), { club: "Putter", style: "putt" })).rebound).toBeUndefined();
    const blocked = course();
    blocked.obstacles = [{ x: 3.3, y: 12, type: "tree" }];
    const struck = motionOf(hit(blocked));
    expect(struck.flight!.collision.kind).toBe("obstacle");
    expect(struck.rebound).toBeUndefined();
    const landing = hit().landing;
    const rolloutObstacle = { ...course(), obstacles: [{ x: landing.x + 1, y: landing.y, type: "rock" }] };
    const behind = motionOf(hit(rolloutObstacle));
    expect(behind.flight!.collision.kind).toBe("none");
    expect(behind.rebound).toBeUndefined();
  });

  it("rejects otherwise valid shared outcomes with missing or contradictory source impacts", () => {
    const outcome = hit().sharedOutcome!;
    expect(outcome.motion!.rebound).toBeDefined();
    expect(isValidSharedShotOutcome({ ...outcome, impact: undefined })).toBe(false);
    for (const change of [{ stoppingPotential: 0 }, { landingAngleDegrees: 15 }, { launchAngleDegrees: 30 }, { forwardRollPotentialYards: 0 }]) {
      expect(isValidSharedShotOutcome({ ...outcome, impact: { ...outcome.impact, ...change } })).toBe(false);
    }
    expect(isValidSharedShotOutcome({ ...outcome, flight: { ...outcome.flight, apexHeightYards: 15 } })).toBe(false);
    expect(isValidSharedShotOutcome(hit(course(), {}, false).sharedOutcome)).toBe(true);
  });

  it("replays arbitrary frame order on sloping terrain and rejects forged contact or impossible energy", () => {
    const original = motionOf(hit(course("fairway", .1)));
    const saved = JSON.parse(JSON.stringify(original));
    expect(saved).toEqual(motionOf(hit(course("fairway", .1))));
    for (const seconds of [.25, .1, .5, .12, 0, .9, .25]) {
      expect(sampleAt(saved, seconds)).toEqual(sampleAt(original, seconds));
      const ground = sampleAt({ ...original, rebound: undefined }, seconds);
      const pose = sampleAt(original, seconds);
      expect(pose.heightYards).toBeCloseTo(ground.heightYards + (pose.reboundYards ?? 0), 10);
    }
    for (const corrupt of [
      { version: 2 }, { hops: [] }, { hops: new Array(2) }, { hops: Array(4).fill(saved.rebound.hops[0]) },
      { terrain: "water" }, { moisture: -1 }, { firmness: Infinity }, { stoppingPotential: NaN }, { extra: true },
      ...[{ endSeconds: 20 }, { endSeconds: .1 }, { startSeconds: .1 }, { startHeightYards: 0 }, { launchYardsPerSecond: 100 }]
        .map(overrides => ({ hops: [{ ...saved.rebound.hops[0], ...overrides }] })),
    ]) {
      const invalid = { ...original, rebound: { ...original.rebound, ...corrupt } };
      expect(isValidRetainedShotMotionV1(invalid)).toBe(false);
      expect(sampleRetainedShotMotion(invalid, .75)).toBeNull();
    }
    saved.groundPath[1].heightYards += 5;
    expect(isValidRetainedShotMotionV1(saved)).toBe(false);
  });
});
