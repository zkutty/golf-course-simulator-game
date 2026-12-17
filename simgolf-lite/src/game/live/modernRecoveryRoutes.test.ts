import { describe, expect, it } from "vitest";
import type { Course, Point } from "../models/types";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent, generateRecoveryCandidates } from "./strategicOptions";

const personality = { skill: .7, consistency: .7, patience: .5, spendPropensity: .5,
  prefs: { difficulty: 0, scenery: 0, price: 0 } };

function fixture(from: Point, trees: Point[]) {
  const width = 30, height = 20;
  const pin = { x: 16, y: 10 };
  const tiles: Course["tiles"] = new Array(width * height).fill("rough");
  for (let x = 1; x < 16; x++) tiles[10 * width + x] = "fairway";
  for (let x = 10; x <= 16; x++) tiles[11 * width + x] = "deep_rough";
  tiles[10 * width + 16] = "green";
  const course: Course = { name: "Greenside recovery", width, height, tiles,
    elevations: new Array(width * height).fill(1),
    holes: [{ id: "recovery", tee: { x: 1, y: 10 }, green: pin, parMode: "MANUAL", parManual: 3 }],
    obstacles: trees.map((tree) => ({ ...tree, type: "tree" })), buildings: [],
    yardsPerTile: 10, baseGreenFee: 60, condition: .8 };
  const capabilities = { ...createGolferCapabilities({ personality, seed: 551 }),
    power: 60, accuracy: 70, recovery: 70, consistency: 70, riskStyle: "conservative" as const };
  const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", modernShotModel: true, capabilities });
  return { course, hole: course.holes[0], from, lie: "deep_rough", capabilities, personality, snapshot, shotNumber: 3 };
}

describe("modern short recovery routes", () => {
  it("uses an open low line beside a tree without advancing beyond the cup", () => {
    const args = fixture({ x: 15.9, y: 11.1 }, [{ x: 15, y: 11 }]);
    const intent = followUpIntent(args);
    const outcome = resolveLiveShot({ ...args, holeId: args.hole.id!, intent, seed: intent.previewSeed! });
    expect(Math.hypot(intent.target.x - 16, intent.target.y - 10)).toBeLessThan(2);
    expect(outcome.sharedOutcome?.collision.kind).toBe("none");
    expect(Math.hypot(outcome.rest.x - args.from.x, outcome.rest.y - args.from.y)).toBeGreaterThan(.3);
    expect(outcome.rest).toEqual(intent.previewRest);
    expect(outcome.penaltyStrokes).toBe(0);
  });

  it("takes an outward short escape after trunk contact instead of repeating a failed wedge", () => {
    const from = { x: 12.910245, y: 11.22035 };
    const args = fixture(from, [{ x: 11, y: 11 }, { x: 13, y: 11 }, { x: 15, y: 11 }]);
    const blocked = generateRecoveryCandidates({ ...args, sampleCount: 1 })
      .find((candidate) => candidate.id.endsWith("cup-chip"))!;
    const contact = resolveLiveShot({ ...args, holeId: args.hole.id!, intent: blocked, seed: blocked.previewSeed! });
    expect(contact.sharedOutcome?.collision.kind).toBe("obstacle");
    const intent = followUpIntent({ ...args, obstacleRecoveryContext: true,
      recentOutcomes: [{ from, rest: from }, { from, rest: from }] });
    const outcome = resolveLiveShot({ ...args, holeId: args.hole.id!, intent, seed: intent.previewSeed! });
    expect(intent.club).toBe("Chip");
    expect(Math.hypot(intent.target.x - from.x, intent.target.y - from.y)).toBeLessThan(3);
    expect(Math.hypot(outcome.rest.x - from.x, outcome.rest.y - from.y)).toBeGreaterThan(.3);
    expect(outcome.sharedOutcome?.collision.kind).toBe("none");
    expect(outcome.rest).toEqual(intent.previewRest);
    expect(outcome.penaltyStrokes).toBe(0);
  });

  it("keeps the legacy recovery set and deterministic outcomes unchanged by modern lanes", () => {
    const args = fixture({ x: 12.9, y: 11.2 }, [{ x: 13, y: 11 }, { x: 15, y: 11 }]);
    const snapshot = liveCourseSnapshot({ course: args.course, teeSet: "member", pinRotation: "A" });
    const candidates = generateRecoveryCandidates({ ...args, snapshot });
    expect(candidates).toHaveLength(5);
    expect(candidates.map((candidate) => candidate.id)).toEqual(expect.arrayContaining([
      "recovery-recovery-3-safe-around", "recovery-recovery-3-advance-under", "recovery-recovery-3-hero-over",
    ]));
    expect(candidates).toEqual(generateRecoveryCandidates({ ...args, snapshot }));
  });

  it.each([{ trees: [] }, { trees: [{ x: 11, y: 10 }] }])("preserves ordinary conservative recovery beyond 90 yards with obstacles $trees", ({ trees }) => {
    const args = fixture({ x: 4, y: 10 }, trees);
    const candidates = generateRecoveryCandidates({ ...args, sampleCount: 1 });
    const safe = candidates.find((candidate) => candidate.id.endsWith("safe-around"))!;
    expect(candidates).toHaveLength(5);
    expect(candidates.every((candidate) => candidate.style === undefined)).toBe(true);
    const chosen = followUpIntent(args);
    expect(chosen.target).toEqual(safe.target);
    expect(chosen.expectedStrokes).toBe(safe.expectedStrokes);
  });

  it.each([{ x: 4, y: 10 }, { x: 28, y: 10 }])("advances toward an unobstructed cup from $x without circling it", (from) => {
    const args = fixture(from, []);
    const selected = followUpIntent(args);
    expect(selected.kind).toBe("recovery");
    expect(selected.target.y).toBe(from.y);
    expect(Math.abs(selected.target.x - from.x)).toBe(4);
    expect(Math.abs(selected.target.x - args.hole.green!.x)).toBe(8);
    const played = resolveLiveShot({ ...args, holeId: args.hole.id!, intent: selected, seed: 1300 });
    expect(played.penaltyStrokes).toBe(0);
    expect(Math.hypot(played.rest.x - 16, played.rest.y - 10)).toBeLessThan(12);

    // Recorded saves keep their established lateral recovery and preview.
    const snapshot = liveCourseSnapshot({ course: args.course, teeSet: "member", pinRotation: "A" });
    const legacy = followUpIntent({ ...args, snapshot });
    expect(legacy.target.y).toBe(7);
    expect(Math.abs(legacy.target.x - from.x)).toBe(3);
    // Rotate the same safe shot toward the hole, allowing for tile rounding.
    const oldDistance = Math.hypot(legacy.target.x - from.x, legacy.target.y - from.y);
    expect(Math.abs(selected.target.x - from.x)).toBe(Math.round(oldDistance));
    expect(followUpIntent({ ...args, snapshot })).toEqual(legacy);
  });

  it("keeps a better side exit when the straight recovery would stop in sand", () => {
    const args = fixture({ x: 4, y: 10 }, []);
    args.course.tiles[10 * args.course.width + 8] = "sand";
    args.course.tiles[7 * args.course.width + 7] = "fairway";
    const safe = generateRecoveryCandidates({ ...args, sampleCount: 1 })
      .find(candidate => candidate.id.endsWith("safe-around"));
    expect(safe?.target).toEqual({ x: 7, y: 7 });
  });

  it("preserves unobstructed short recovery selection and preview behavior", () => {
    const args = fixture({ x: 8, y: 10 }, []);
    const candidates = generateRecoveryCandidates({ ...args, sampleCount: 1 });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].style).toBeUndefined();
    expect(candidates[0].id).toBe("recovery-recovery-3-safe-green");
    const chosen = followUpIntent(args);
    expect(chosen.target).toEqual(candidates[0].target);
    expect(chosen.expectedStrokes).toBe(candidates[0].expectedStrokes);
    // Ordinary modern recovery still resolves its style and selected preview
    // after ranking, as before this obstacle-only improvement.
    expect(chosen.previewSeed).not.toBe(candidates[0].previewSeed);
  });

  it("retains longer around, under, and over routes within the same evaluation budget", () => {
    const args = fixture({ x: 8, y: 10 }, [{ x: 11, y: 10 }]);
    const candidates = generateRecoveryCandidates({ ...args, sampleCount: 1 });
    const longer = candidates.filter((candidate) => /-long-\d$/.test(candidate.id));
    expect(candidates).toHaveLength(14);
    expect(longer).toHaveLength(4);
    const snapshot = liveCourseSnapshot({ course: args.course, teeSet: "member", pinRotation: "A" });
    const priorRoutes = generateRecoveryCandidates({ ...args, snapshot, sampleCount: 1 });
    for (const candidate of longer) {
      expect(priorRoutes.some((prior) => prior.target.x === candidate.target.x && prior.target.y === candidate.target.y
        && prior.technique === candidate.technique && prior.flightProfile === candidate.flightProfile)).toBe(true);
    }
  });
});
