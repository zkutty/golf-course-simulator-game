import { describe, expect, it } from "vitest";
import type { PlayerRoundCourseSnapshot, PlayerProSkills } from "../models/playerProTypes";
import { resolvePlayableShot } from "./playerPro";
import { createShotModelSnapshotV1 } from "../rules/shotModelSnapshot";
import { isValidSharedShotOutcome } from "../rules/contracts";
import { sampleRetainedShotMotion } from "../rules/shotMotion";

const skills: PlayerProSkills = { power: 80, driving: 80, irons: 80, shortGame: 80, recovery: 80, putting: 80 };
const snapshot = (modern = true): PlayerRoundCourseSnapshot => ({ courseId: "styles", courseName: "Styles", theme: "parkland", width: 64, height: 24,
  yardsPerTile: 10, tiles: Array(64 * 24).fill("fairway"), elevations: Array(64 * 24).fill(0), obstacles: [],
  holes: [{ id: "h1", name: "First", par: 4, tee: { x: 3, y: 12 }, pin: { x: 55, y: 12 }, waypoints: [] }],
  ...(modern ? { shotModel: createShotModelSnapshotV1() } : {}) });
const hit = (course: PlayerRoundCourseSnapshot, style: "straight_run" | "draw" | "fade" | "high_spin" | "pitch" = "straight_run") => resolvePlayableShot({
  snapshot: course, holeId: "h1", shotNumber: 1, from: { x: 3, y: 12 }, lie: "fairway", skills, seed: 42,
  selection: { club: style === "pitch" ? "Pitching Wedge" : "7 Iron", technique: "normal", style, power: 1, aim: { x: 50, y: 12 } },
});

describe("versioned shot styles through shared authority", () => {
  it.each([true, false])("only grades skill for a retained stroke (modern %s)", modern => {
    const course = snapshot(modern);
    const shot = { snapshot: course, holeId: "h1", shotNumber: 1, from: { x: 3, y: 12 },
      lie: "fairway", skills, seed: 42, selection: { club: "7 Iron", technique: "normal" as const,
        power: 1, aim: { x: 50, y: 12 } } };
    const played = resolvePlayableShot(shot);
    expect(played.evidence).toEqual([expect.objectContaining({ skill: "irons" })]);
    for (const planningProbe of [true, {}] as const) {
      const planned = resolvePlayableShot({ ...shot, planningProbe });
      expect(planned.evidence).toEqual([]);
      expect(planned).toMatchObject({ landing: played.landing, rest: played.rest, lieAfter: played.lieAfter,
        penaltyStrokes: played.penaltyStrokes, holed: played.holed, ruling: played.ruling, relief: played.relief });
      expect(planned.sharedOutcome?.collision).toEqual(played.sharedOutcome?.collision);
    }
    expect(resolvePlayableShot(shot)).toEqual(played);
  });

  it("plays the retained apex at the reported point on a full iron after reload", () => {
    const outcome = JSON.parse(JSON.stringify(hit(snapshot()).sharedOutcome));
    expect(isValidSharedShotOutcome(outcome)).toBe(true);
    const { geometry, endTime } = outcome.motion.flight;
    expect(geometry.apexFraction).toBeGreaterThan(.5);
    expect(geometry.apexFraction).toBeLessThanOrEqual(.55);
    const peak = sampleRetainedShotMotion(outcome.motion, endTime * geometry.apexFraction)!;
    expect(peak.point).toEqual(outcome.flight.apexPosition);
    expect(peak.heightYards).toBeCloseTo(geometry.apexHeightYards);
  });

  it("retains coherent deterministic motion and independent style impacts", () => {
    for (const style of ["straight_run", "draw", "fade", "high_spin", "pitch"] as const) {
      const shot = hit(snapshot(), style);
      expect(shot.shotStyle).toBe(style);
      expect(isValidSharedShotOutcome(shot.sharedOutcome)).toBe(true);
      const motion = shot.sharedOutcome!.motion!;
      expect(sampleRetainedShotMotion(motion, 0)?.point).toEqual(shot.from);
      expect(sampleRetainedShotMotion(motion, 1)?.point).toEqual(shot.sharedOutcome!.physicalRest);
      expect(sampleRetainedShotMotion(motion, .3)?.heightYards).toBeGreaterThan(0);
      expect(JSON.parse(JSON.stringify(shot))).toEqual(shot);
      expect(hit(snapshot(), style)).toEqual(shot);
    }
  });
  it("rejects contradictory retained style, contact and relief metadata", () => {
    const shot = hit(snapshot());
    const outcome = shot.sharedOutcome!;
    expect(isValidSharedShotOutcome({ ...outcome, motion: { ...outcome.motion!, identity: {
      ...outcome.motion!.identity, modelVersion: "club_styles_v999",
    } } })).toBe(false);
    expect(isValidSharedShotOutcome({ ...outcome, impact: { ...outcome.impact!, style: "fade" } })).toBe(false);
    expect(isValidSharedShotOutcome({ ...outcome, collision: { kind: "terrain", point: shot.from, terrain: "fairway", distanceFromStartYards: 0 } })).toBe(false);
    expect(isValidSharedShotOutcome({ ...outcome, motion: { ...outcome.motion!, reliefPosition: shot.rest } })).toBe(false);
  });
  it("mirrors intentional curvature with handedness while retaining exact collision geometry", () => {
    const course = snapshot();
    const resolve = (handedness: "right" | "left", style: "draw" | "fade") => resolvePlayableShot({
      snapshot: course, holeId: "h1", shotNumber: 1, from: { x: 3, y: 12 }, lie: "fairway", skills, seed: 42, handedness,
      selection: { club: "7 Iron", technique: style, style, power: 1, aim: { x: 50, y: 12 } },
    });
    const right = resolve("right", "draw");
    const left = resolve("left", "draw");
    const fade = resolve("right", "fade");
    const curve = (shot: ReturnType<typeof resolve>) => shot.sharedOutcome!.motion!.flight!.geometry.curve!.lateralOffsetTiles;
    expect(curve(right)).toBe(-curve(left));
    expect(curve(right)).toBe(-curve(fade));
    const motion = right.sharedOutcome!.motion!;
    const progress = motion.flight!.endTime * .5;
    expect(sampleRetainedShotMotion(motion, progress)!.point).not.toEqual({ x: (right.from.x + right.landing.x) / 2, y: (right.from.y + right.landing.y) / 2 });
  });
  it("keeps old snapshots on the historical path without invented motion", () => {
    const shot = hit(snapshot(false));
    expect(shot.shotStyle).toBeUndefined();
    expect(shot.sharedOutcome?.impact).toBeUndefined();
    expect(shot.sharedOutcome?.motion).toBeUndefined();
  });
  it("stops ground travel at the actual sampled collision before recording rollout", () => {
    const course = snapshot();
    course.obstacles = [{ x: 3.3, y: 12, type: "tree" }];
    const shot = hit(course);
    expect(shot.sharedOutcome!.collision.kind).toBe("obstacle");
    expect(shot.sharedOutcome!.motion!.postCollisionPath.length).toBeGreaterThanOrEqual(2);
    expect(shot.greenRollout!.path).toHaveLength(1);
    expect(shot.rollYards).toBe(0);
    expect(isValidSharedShotOutcome(shot.sharedOutcome)).toBe(true);
  });
});
