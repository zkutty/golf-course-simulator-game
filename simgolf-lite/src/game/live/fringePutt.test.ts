import { describe, expect, it } from "vitest";
import type { Course } from "../models/types";
import { isValidRetainedShotMotionV1 } from "../rules/shotMotion";
import { committedShotStrokeCost } from "../rules/shotTruth";
import { availableShotClubs } from "../rules/shotEffects";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";
import { buildStrategicGolferRound } from "./m47Round";

const personality = { skill: .7, consistency: .7, patience: .5, spendPropensity: .5,
  prefs: { difficulty: 0, scenery: 0, price: 0 } };
function fixture() {
  const width = 20, height = 15, pin = { x: 12, y: 8 };
  const course: Course = { name: "Playable apron", width, height, yardsPerTile: 10,
    tiles: new Array(width * height).fill("fairway"), elevations: new Array(width * height).fill(0),
    holes: [{ id: "fringe", tee: { x: 2, y: 8 }, green: pin, parMode: "MANUAL", parManual: 3 }],
    obstacles: [], buildings: [], baseGreenFee: 60, condition: .8 };
  course.tiles[8 * width + 12] = "green";
  const capabilities = createGolferCapabilities({ personality, seed: 551 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true });
  return { course, snapshot, capabilities, personality, hole: course.holes[0], lie: "fairway", shotNumber: 3 };
}

describe("short-turf fringe strokes", () => {
  it.each([{ x: 11.93, y: 8.04 }, { x: 11.9, y: 8.3 }])("selects a retained ground putt from %j and counts every stroke", (from) => {
    const args = fixture();
    const intent = followUpIntent({ ...args, from });
    expect(intent.club).toBe("Putter");
    expect(intent.style).toBe("putt");
    const shot = resolveLiveShot({ ...args, from, intent, holeId: "fringe", seed: intent.previewSeed! });
    expect(shot.rest).toEqual(intent.previewRest);
    expect(shot.lieBefore).toBe("fairway");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.motion?.flight).toBeNull();
    expect(isValidRetainedShotMotionV1(shot.sharedOutcome?.motion)).toBe(true);
    expect(shot.sharedOutcome?.motion?.landing.point).toEqual(from);
    expect(committedShotStrokeCost(shot)).toBe(1 + (shot.greenPutting?.putts ?? 0));
    expect(availableShotClubs("fairway").some(club => club.id === "putter")).toBe(true);
  });

  it.each(["rough", "deep_rough", "sand"])("keeps a %s seam outside fringe eligibility", (lie) => {
    const args = fixture(), from = { x: 11.93, y: 8.04 };
    args.course.tiles[8 * args.course.width + 11] = lie as Course["tiles"][number];
    const snapshot = liveCourseSnapshot({ ...args, teeSet: "member", pinRotation: "A", modernShotModel: true });
    expect(followUpIntent({ ...args, snapshot, from, lie }).club).not.toBe("Putter");
  });

  it("retains fairway putts in the watched itinerary with the scored stroke count", () => {
    const args = fixture(), from = { x: 11.93, y: 8.04 };
    const intent = followUpIntent({ ...args, from });
    const shot = resolveLiveShot({ ...args, from, intent, holeId: "fringe", seed: intent.previewSeed! });
    const round = buildStrategicGolferRound({ ...args, entry: from, rng: () => .5,
      skipPreRoundPurchases: true, practice: { par: 3, committed: [shot] } });
    const flights = round.segments.filter(segment => segment.kind === "flight");
    expect(flights.length).toBe(committedShotStrokeCost(shot));
    expect(round.holeStrokes).toEqual([committedShotStrokeCost(shot)]);
    expect(flights.every(segment => segment.shot === "putt" && segment.motion?.flight === null)).toBe(true);
    expect(flights[0].motion?.from.point).toEqual(from);
    expect(round.shotOutcomes?.[0].sharedOutcome?.motion).toEqual(shot.sharedOutcome?.motion);
  });

  it("keeps short-putt variance and physical progress across independent strikes", () => {
    const args = fixture(), from = { x: 11.93, y: 8.04 }, pin = args.hole.green!;
    const intent = followUpIntent({ ...args, from });
    const rests = new Set<string>();
    let progress = 0, totalLeave = 0;
    for (let index = 0; index < 128; index++) {
      const seed = (0x273dba81 + Math.imul(index, 0x9e3779b9)) >>> 0;
      const shot = resolveLiveShot({ ...args, from, intent, holeId: "fringe", seed });
      const leave = Math.hypot(shot.rest.x - pin.x, shot.rest.y - pin.y);
      progress += Number(leave < Math.hypot(from.x - pin.x, from.y - pin.y));
      totalLeave += leave * args.course.yardsPerTile;
      rests.add(`${shot.rest.x},${shot.rest.y}`);
      expect(shot.penaltyStrokes).toBe(0);
      expect(isValidRetainedShotMotionV1(shot.sharedOutcome?.motion)).toBe(true);
      expect(committedShotStrokeCost(shot)).toBe(1 + (shot.greenPutting?.putts ?? 0));
    }
    expect(progress).toBeGreaterThanOrEqual(120);
    expect(totalLeave / 128).toBeLessThan(.3);
    expect(rests.size).toBeGreaterThan(20);
  });
});
