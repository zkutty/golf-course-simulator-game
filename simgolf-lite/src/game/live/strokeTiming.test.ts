import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import { TimedItineraryBuilder } from "../m51/timedItinerary";
import { golferPose } from "../render/golferSprites";
import { createRetainedShotMotion, sampleRetainedShotMotion } from "../rules/shotMotion";
import { createM47CertificationCourse, M47_REFERENCE_GOLFERS } from "../testing/m47Certification";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { mulberry32 } from "../../utils/rng";
import { createGolferCapabilities } from "./capabilities";
import { consumeClock, FIXED_GAME_STEP_MINUTES } from "./clock";
import { stageGroupTurns } from "./groupTurns";
import { advanceGolfer } from "./golfer";
import { LIVE, type SpeedName } from "./liveConfig";
import { buildStrategicGolferRound } from "./m47Round";
import { createLiveState, liveRenderData } from "./simulation";
import type { Golfer } from "./types";

const reference = M47_REFERENCE_GOLFERS.find(g => g.id === "balanced")!;
const course = createM47CertificationCourse(18);
const from = { x: 4, y: 4 }, to = { x: 24, y: 4 };
const at = (point: typeof from) => ({ point, heightYards: 0 });

function fixture(club = "Driver", end = to) {
  const putting = club === "Putter", compact = club === "Chip";
  const motion = createRetainedShotMotion({
    identity: { shotId: club, holeId: "one", shotNumber: 1, seed: 7, club,
      style: putting ? "putt" : compact ? "chip" : "standard", modelVersion: "club_styles_v1" },
    yardsPerTile: 10, from: at(from), landing: at(from), physicalRest: at(end),
    flight: null, rollPath: [at(from), at(end)], holed: false,
  })!;
  const builder = new TimedItineraryBuilder({ course, cursor: from, personality: reference.personality, rng: () => .5 });
  builder.appendPause(from, 0, putting ? LIVE.pace.puttPause : LIVE.pace.swingPause);
  builder.appendFlight(from, end, 0, putting ? "putt" : "swing", undefined, { motion, contactTerrain: "fairway" });
  builder.appendWalk(from, end, 0);
  const golfer: Golfer = { id: 1, name: "Timing", archetype: "pro", personality: reference.personality,
    color: "#ffffff", segments: builder.segments, segIndex: 0, segElapsed: 0, pos: from, ball: null,
    holePar: [4], holeStrokes: [4], scoredHoles: 0, currentHole: 0, strokes: 0, scoreToPar: 0,
    mood: .7, thought: null, thoughtUntil: 0, finished: false, spent: 0, wallet: 0, purchasedSegmentIndexes: [] };
  const state = createLiveState(course, DEFAULT_WORLD, 0);
  state.golfers = [golfer];
  const sample = () => {
    const render = liveRenderData(state)[0];
    const pose = golferPose({ ...render, facingOct: 2, walkPhase: 0, timeSec: 0, reaction: null });
    return { render, pose };
  };
  return { golfer, motion, sample };
}

describe("full strokes on the live world clock", () => {
  it("keeps the regular address at Relaxed speed without shortening the flight or walk", () => {
    const { golfer } = fixture();
    const original = structuredClone(golfer.segments);
    expect(original[0].dur).toBeGreaterThan(LIVE.pace.swingPause);
    stageGroupTurns([golfer], "relaxed");
    expect(golfer.segments[0].dur).toBe(LIVE.pace.swingPause);
    expect(golfer.segments.slice(1)).toEqual(original.slice(1));
    stageGroupTurns([golfer], "relaxed");
    expect(golfer.segments[0].dur).toBe(LIVE.pace.swingPause);
  });

  it("preserves the weather delay on the normal Relaxed setup without slowing the flight", () => {
    const { golfer } = fixture();
    const pace = 1.12;
    golfer.segments[0].dur *= pace;
    const flight = structuredClone(golfer.segments[1]);
    stageGroupTurns([golfer], "relaxed", pace);
    expect(golfer.segments[0].dur).toBeCloseTo(LIVE.pace.swingPause * pace);
    expect(golfer.segments[1]).toEqual(flight);
  });

  it("preserves Classic, competition, past, custom, chip and putt timing", () => {
    const players = [fixture(), fixture(), fixture(), fixture(), fixture("Chip"), fixture("Putter")].map(f => f.golfer);
    players[1].tournamentId = "event";
    players[2].segIndex = 1;
    players[3].segments[0].dur = 1.5;
    for (const [i, golfer] of players.entries()) {
      const before = structuredClone(golfer.segments);
      stageGroupTurns([golfer], i ? "relaxed" : "classic");
      expect(golfer.segments).toEqual(before);
    }
  });

  it("gives coil, transition and balanced finish visible dwell at real 60 Hz / 1x", () => {
    const { golfer, motion, sample } = fixture();
    let remainder = 0;
    const dwell = new Map<string, number>();
    for (let frame = 0; frame < 39; frame++) {
      const { render, pose } = sample();
      const key = `${render.segKind}:${pose.col}`;
      dwell.set(key, (dwell.get(key) ?? 0) + 1);
      if (render.segKind === "pause") {
        expect(pose.col).toBeLessThan(5);
        expect(render.ballMotion).toBeNull();
        expect([render.ballX, render.ballY]).toEqual([from.x, from.y]);
      } else {
        expect(render.ballMotion?.identity).toBe(motion.identity);
        expect(render.ballMotion?.pose).toEqual(sampleRetainedShotMotion(motion, render.segT));
      }
      const clock = consumeClock(1000 / 60, "1x", remainder);
      remainder = clock.remainderMinutes;
      for (let i = 0; i < clock.steps; i++) advanceGolfer(golfer, FIXED_GAME_STEP_MINUTES, .8);
    }
    // ~96 ms at the top, 81 ms in transition and 137 ms in the finish.
    expect(dwell.get("pause:3")).toBeGreaterThanOrEqual(5);
    expect(dwell.get("pause:4")).toBeGreaterThanOrEqual(4);
    expect(dwell.get("flight:7")).toBeGreaterThanOrEqual(7);
    for (const col of [5, 6, 8, 9, 7]) expect(dwell.get(`flight:${col}`)).toBeGreaterThan(0);
    expect(sample().render.segKind).toBe("flight");
  });

  it("shows contact after every possible fixed-step launch crossing, including short wedges", () => {
    for (const distance of [1, 6, 13, 20]) {
      for (const offset of [0, .007, .019, .031, .049]) {
        const { golfer, sample } = fixture("Pitching Wedge", { x: from.x + distance, y: from.y });
        golfer.segElapsed = offset;
        while (golfer.segIndex === 0) advanceGolfer(golfer, FIXED_GAME_STEP_MINUTES, .8);
        expect(sample().pose).toMatchObject({ anim: "swing", col: 5 });
        expect(sample().render.ballMotion?.pose.time).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("launches on contact, freezes on pause, and seeks deterministically at every speed", () => {
    for (const speed of ["1x", "2x", "4x"] satisfies SpeedName[]) {
      const { golfer, sample } = fixture();
      const windupMs = golfer.segments[0].dur / LIVE.speed["1x"] * 1000;
      const clock = consumeClock(windupMs * LIVE.speed["1x"] / LIVE.speed[speed], speed);
      for (let i = 0; i < clock.steps; i++) advanceGolfer(golfer, FIXED_GAME_STEP_MINUTES, .8);
      expect(golfer.segIndex).toBe(0);
      expect(sample().pose.col).toBe(4);
      // The next world step crosses the shared contact/launch boundary.
      advanceGolfer(golfer, FIXED_GAME_STEP_MINUTES, .8);
      expect(golfer.segIndex).toBe(1);
      expect(sample().pose.col).toBe(5);
      expect(sample().render.ballMotion?.pose.time).toBeLessThan(.03);
      const frozen = sample();
      expect(consumeClock(60_000, "paused", clock.remainderMinutes).steps).toBe(0);
      expect(sample()).toEqual(frozen);
      golfer.segElapsed = golfer.segments[1].dur * .42;
      const sought = sample();
      expect(sought.pose.col).toBe(9);
      golfer.segElapsed = .1;
      golfer.segElapsed = golfer.segments[1].dur * .42;
      expect(sample()).toEqual(sought);
    }
  });

  it("keeps chips and putts on their short original timeline", () => {
    expect(fixture("Chip").golfer.segments.map(s => s.dur).slice(0, 2)).toEqual([.4, 1]);
    expect(fixture("Putter").golfer.segments.map(s => s.dur).slice(0, 2)).toEqual([.3, 1]);
    const long = fixture().golfer.segments;
    const short = fixture("Driver", { x: 5, y: 4 }).golfer.segments;
    const middle = fixture("Driver", { x: 17, y: 4 }).golfer.segments;
    expect(long[0].dur / 2.8 * 1000).toBeCloseTo(370);
    expect(long[1].dur / 2.8 * 1000).toBeCloseTo(290.714);
    expect(short[0].dur + short[1].dur - .7).toBeCloseTo(.135);
    expect(long[0].dur + long[1].dur - 1.4).toBeCloseTo(.45);
    expect(middle[1].dur).toBeGreaterThan(short[1].dur);
    expect(middle[1].dur).toBeLessThan(long[1].dur);
  });

  it("preserves the historical clock for a flight without retained motion", () => {
    const builder = new TimedItineraryBuilder({ course, cursor: from, personality: reference.personality, rng: () => .5 });
    builder.appendPause(from, 0, LIVE.pace.swingPause);
    builder.appendFlight(from, to, 0);
    expect(builder.segments.map(s => s.dur)).toEqual([.4, 1]);
  });

  it("does not repurpose service, unrelated waits or unpaired flights", () => {
    const { motion } = fixture();
    for (const kind of ["service", "other-hole", "other-point", "unpaired"] as const) {
      const builder = new TimedItineraryBuilder({ course, cursor: from, personality: reference.personality, rng: () => .5 });
      if (kind !== "unpaired") {
        builder.appendPause(kind === "other-point" ? to : from, kind === "other-hole" ? 1 : 0, .4,
          kind === "service" ? { buildingType: "snack_bar", buildingX: 4, buildingY: 4, item: "drink", amount: 5 } : undefined);
      }
      builder.appendFlight(from, to, 0, "swing", undefined, { motion, contactTerrain: "fairway" });
      expect(builder.segments.at(-1)?.dur).toBe(1);
      if (kind !== "unpaired") expect(builder.segments[0].dur).toBe(.4);
    }
  });

  it("quantifies the eighteen-hole itinerary cost without changing outcomes or walking", () => {
    const round = buildStrategicGolferRound({ course: createTournamentStandardsCourse(), entry: from, rng: mulberry32(reference.seed),
      personality: reference.personality, capabilities: createGolferCapabilities({ personality: reference.personality, seed: reference.seed }),
      skipPreRoundPurchases: true });
    const full = round.segments.filter(s => s.kind === "flight" && s.shot !== "putt" && s.motion?.identity.club !== "Chip");
    const added = full.reduce((total, s) => total + round.segments[round.segments.indexOf(s) - 1].dur - .4 + s.dur
      - Math.max(.3, Math.min(1, Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y) * .05)), 0);
    expect(round.holeStrokes).toHaveLength(18);
    expect(full).not.toHaveLength(0);
    expect(full.every(s => s.motion === round.shotOutcomes?.find(o => o.id === s.shotId)?.sharedOutcome?.motion)).toBe(true);
    for (const flight of full) {
      const address = round.segments[round.segments.indexOf(flight) - 1];
      const baseline = .4 + Math.max(.3, Math.min(1, Math.hypot(flight.to.x - flight.from.x, flight.to.y - flight.from.y) * .05));
      expect(address.dur + flight.dur - baseline).toBeLessThanOrEqual(.45 + 1e-9);
    }
    // A representative 18-hole round spends under 20 added game-minutes.
    expect(added).toBeLessThan(20);
  });
});
