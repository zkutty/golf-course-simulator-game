import { createHash } from "node:crypto";
import { createRetainedShotMotion, sampleRetainedShotMotion } from "../rules/shotMotion";
import { liveRenderData } from "./simulation";
import { describe, it, expect } from "vitest";
import type { Course, World, Terrain } from "../models/types";
import { DEFAULT_WORLD } from "../models/defaults";
import { getGolferProfile } from "../sim/golferProfiles";
import { scoreCourseHoles } from "../sim/holes";
import { buildGolferRound, advanceGolfer, entryPoint } from "./golfer";
import {
  createLiveState,
  stepLive,
  avgSatisfactionSoFar,
  courseCanReceiveLiveArrivals,
  ensureOpeningDayArrivals,
  roundReactions,
  shouldHoldUnopenedLiveDay,
  reconcileGolfers,
} from "./simulation";
import type { RoundReactions } from "./types";
import { planDay, plannedGolfersForDay } from "./spawn";
import { findWalkPath } from "./walkPath";
import { pickGolferAt } from "./pick";
import { archetypeAppeal, courseProfile } from "./demand";
import { commitDay } from "./commitDay";
import { rollPersonality, type Personality } from "./personality";
import { ARCHETYPES } from "./archetypes";
import { mulberry32 } from "../../utils/rng";
import type { Golfer } from "./types";
import { normalizeOperations, PACE_PRESETS, staffFromLevel } from "./pace";
import { activeWeather, charterBenefits, seasonalState, weatherModifiers } from "../seasons/seasons";
import { LIVE } from "./liveConfig";

// A neutral, middling personality for tests that don't care about spread.
function testPersonality(over: Partial<Personality> = {}): Personality {
  return {
    skill: 0.6,
    consistency: 0.6,
    patience: 0.5,
    spendPropensity: 0.5,
    prefs: { difficulty: 0, scenery: 0, price: 0 },
    ...over,
  };
}

// A tiny but valid course: a single wide fairway hole from left to right.
function makeTestCourse(): Course {
  const width = 60;
  const height = 24;
  const tiles: Terrain[] = Array.from({ length: width * height }, () => "fairway" as Terrain);
  const set = (x: number, y: number, t: Terrain) => {
    tiles[y * width + x] = t;
  };
  const tee = { x: 4, y: 12 };
  const green = { x: 50, y: 12 };
  set(tee.x, tee.y, "tee");
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) set(green.x + dx, green.y + dy, "green");
  return {
    name: "Test",
    width,
    height,
    tiles,
    elevations: Array.from({ length: width * height }, () => 0),
    buildings: [],
    holes: [{ tee, green, parMode: "AUTO", name: "H1" }],
    obstacles: [],
    yardsPerTile: 10,
    baseGreenFee: 65,
    condition: 0.8,
  };
}

function makeTutorialNine(playable = true): Course {
  const base = makeTestCourse();
  const holes = Array.from({ length: 9 }, (_, index) => ({
    id: `hole-${index + 1}`,
    tee: { x: 4, y: 12 },
    green: playable || index < 8 ? { x: 50, y: 12 } : null,
    parMode: "AUTO" as const,
    name: `Hole ${index + 1}`,
  }));
  const holeIds = holes.map((hole) => hole.id);
  return {
    ...base,
    holes,
    layouts: [{
      id: "course-primary",
      name: "Tutorial Nine",
      draftHoleIds: holeIds,
      publishedHoleIds: holeIds,
      roundLength: 9,
      state: "open",
      greenFee: base.baseGreenFee,
    }],
    activeCourseId: "course-primary",
  };
}

function makePreviewThree(): Course {
  const course = makeTutorialNine(true);
  const holes = course.holes.slice(0, 3);
  const holeIds = holes.map((hole) => hole.id!);
  return {
    ...course,
    holes,
    layouts: [{ ...course.layouts![0], draftHoleIds: holeIds, publishedHoleIds: holeIds }],
  };
}

function freshGolfer(course: Course): Golfer {
  const round = buildGolferRound({
    course,
    profile: getGolferProfile("SCRATCH", course),
    entry: entryPoint(course),
    rng: (() => {
      let s = 0.5;
      return () => (s = (s * 9301 + 49297) % 1) as number;
    })(),
    personality: testPersonality({ skill: 0.85, consistency: 0.8 }),
  });
  return {
    id: 1,
    name: "Test G.",
    archetype: "lowHandicap",
    personality: testPersonality({ skill: 0.85, consistency: 0.8 }),
    color: "#fff",
    segments: round.segments,
    segIndex: 0,
    segElapsed: 0,
    pos: { ...entryPoint(course) },
    ball: null,
    holePar: round.holePar,
    holeStrokes: round.holeStrokes,
    scoredHoles: 0,
    currentHole: -1,
    strokes: 0,
    scoreToPar: 0,
    mood: 0.7,
    thought: null,
    thoughtUntil: 0,
    finished: false,
    spent: 0,
    wallet: 40,
    purchasedSegmentIndexes: [],
  };
}

describe("M4 concessions", () => {
  it("adds real concession detours to a golfer itinerary", () => {
    const course = makeTestCourse();
    course.buildings = [
      { type: "pro_shop", x: 24, y: 4, tier: 1, price: 20 },
      { type: "snack_bar", x: 28, y: 18, tier: 2, price: 8 },
      { type: "cart_rental", x: 20, y: 18, tier: 1, price: 15 },
    ];
    const round = buildGolferRound({
      course,
      profile: getGolferProfile("SCRATCH", course),
      entry: entryPoint(course),
      rng: () => 0,
      personality: testPersonality({ spendPropensity: 1 }),
      wallet: 100,
    });
    const visits = round.segments.filter((segment) => segment.concession);
    expect(visits.length).toBeGreaterThan(0);
    expect(visits.every((segment) => segment.kind === "pause")).toBe(true);
  });

  it("banks itemized concession transactions during a live day", () => {
    const course = makeTestCourse();
    course.buildings = [{ type: "snack_bar", x: 28, y: 18, tier: 3, price: 5 }];
    const live = createLiveState(course, { ...DEFAULT_WORLD, runSeed: 7 }, 0);
    let cash = 0;
    let guard = 0;
    while (!live.dayOver && guard++ < 100_000) cash += stepLive(live, course, 1).cashDelta;
    expect(live.concessionTransactions.length).toBeGreaterThan(0);
    expect(live.concessionCollected).toBe(
      live.concessionTransactions.reduce((sum, tx) => sum + tx.amount, 0)
    );
    expect(new Set(live.concessionTransactions.map((transaction) => transaction.id)).size)
      .toBe(live.concessionTransactions.length);
    expect(cash).toBe(live.greenFeeCollected + live.concessionCollected);
  });
});

describe("test course validity", () => {
  it("has one complete, valid hole", () => {
    const course = makeTestCourse();
    const summary = scoreCourseHoles(course);
    expect(summary.holes[0].isComplete).toBe(true);
    expect(summary.holes[0].isValid).toBe(true);
  });
});

describe("buildGolferRound", () => {
  it("produces an itinerary and per-hole scores", () => {
    const course = makeTestCourse();
    const round = buildGolferRound({
      course,
      profile: getGolferProfile("SCRATCH", course),
      entry: entryPoint(course),
      rng: () => 0.5,
      personality: testPersonality(),
    });
    expect(round.segments.length).toBeGreaterThan(0);
    expect(round.holeStrokes.length).toBe(1);
    expect(round.holePar.length).toBe(1);
    // Includes shots to green plus at least one putt.
    expect(round.holeStrokes[0]).toBeGreaterThanOrEqual(2);
  });

  it("skips invalid holes and falls back to the legacy straight walk when no route exists", () => {
    const course = makeTestCourse();
    course.holes = [
      { tee: null, green: null, parMode: "AUTO", name: "Invalid" },
      ...course.holes,
    ];
    const entry = entryPoint(course);
    const round = buildGolferRound({
      course,
      profile: getGolferProfile("SCRATCH", course),
      entry,
      rng: () => .5,
      personality: testPersonality(),
      route: () => null,
    });
    expect(round.holePar).toHaveLength(1);
    expect(round.holeStrokes).toHaveLength(1);
    expect(round.segments[0]).toMatchObject({ kind: "walk", from: entry, to: course.holes[1].tee });
  });
});

describe("personality-driven scoring (ZKU-113)", () => {
  // Total strokes over par for a round planned with a fixed shot model but a
  // given personality + rng seed. Isolates the personality variance layer.
  function scoreToPar(course: Course, personality: Personality, seed: number): number {
    const round = buildGolferRound({
      course,
      profile: getGolferProfile("SCRATCH", course),
      entry: entryPoint(course),
      rng: mulberry32(seed),
      personality,
    });
    const strokes = round.holeStrokes.reduce((a, b) => a + b, 0);
    const par = round.holePar.reduce((a, b) => a + b, 0);
    return strokes - par;
  }

  it("is deterministic for the same personality and seed", () => {
    const course = makeTestCourse();
    const p = testPersonality({ skill: 0.5, consistency: 0.5 });
    expect(scoreToPar(course, p, 42)).toBe(scoreToPar(course, p, 42));
  });

  it("produces a spread of scores within one archetype", () => {
    const course = makeTestCourse();
    const rng = mulberry32(7);
    const scores = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const p = rollPersonality(ARCHETYPES.casual.personality, rng);
      scores.add(scoreToPar(course, p, 1000 + i));
    }
    // Same archetype, same hole, but not one uniform result.
    expect(scores.size).toBeGreaterThan(1);
  });

  it("scores better on average as skill rises", () => {
    const course = makeTestCourse();
    const N = 120;
    const mean = (skill: number, consistency: number) => {
      let sum = 0;
      for (let i = 0; i < N; i++) {
        sum += scoreToPar(course, testPersonality({ skill, consistency }), i * 31 + 5);
      }
      return sum / N;
    };
    const strong = mean(0.95, 0.9);
    const weak = mean(0.2, 0.3);
    expect(strong).toBeLessThan(weak);
  });
});

describe("advanceGolfer", () => {
  it("walks the full itinerary to completion and scores every hole", () => {
    const course = makeTestCourse();
    const g = freshGolfer(course);
    // Advance well past the total round duration.
    for (let i = 0; i < 400 && !g.finished; i++) {
      advanceGolfer(g, 2, course.condition);
    }
    expect(g.finished).toBe(true);
    expect(g.scoredHoles).toBe(g.holeStrokes.length);
    expect(g.strokes).toBeGreaterThan(0);
  });

  it("shows a ball only while a shot is in flight", () => {
    const course = makeTestCourse();
    const g = freshGolfer(course);
    let sawBall = false;
    for (let i = 0; i < 400 && !g.finished; i++) {
      advanceGolfer(g, 0.25, course.condition);
      if (g.ball) sawBall = true;
    }
    expect(sawBall).toBe(true);
  });

  it("animates the retained authoritative rollout path instead of a straight chord", () => {
    const course = makeTestCourse();
    const g = freshGolfer(course);
    g.segments = [{
      kind: "flight",
      from: { x: 0, y: 0 },
      to: { x: 2, y: 0 },
      landing: { x: 0, y: 0 },
      rollPath: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }],
      rolloutStartT: 0,
      dur: 10,
      holeIndex: 0,
      shot: "putt",
    }];
    g.segIndex = 0;
    g.segElapsed = 0;
    g.pos = { x: 0, y: 0 };
    advanceGolfer(g, 5, course.condition);
    expect(g.ball).toEqual({ x: 1, y: 1 });
    advanceGolfer(g, 2.5, course.condition);
    expect(g.ball).toEqual({ x: 1.5, y: 0.5 });
  });
});

describe("planDay + volume", () => {
  it("clamps daily golfers into the watchable range", () => {
    const course = makeTestCourse();
    const world: World = { ...DEFAULT_WORLD };
    const n = plannedGolfersForDay(course, world);
    expect(n).toBeGreaterThanOrEqual(3);
    expect(n).toBeLessThanOrEqual(42);
    const arrivals = planDay(course, world, 123);
    const season = seasonalState(world, course, 0);
    const expected = Math.floor(n
      * weatherModifiers(activeWeather(world, course, 0), season.operations.drainageLevel).demandMultiplier
      * charterBenefits(world, course, 0).demandMultiplier);
    expect(arrivals.length).toBe(expected);
    // sorted ascending
    for (let i = 1; i < arrivals.length; i++) {
      expect(arrivals[i].atMinute).toBeGreaterThanOrEqual(arrivals[i - 1].atMinute);
    }
  });
});

describe("opening-day arrival handoff", () => {
  it("requires the explicit completed-preview policy for a valid three-hole public tee sheet", () => {
    const world: World = { ...DEFAULT_WORLD, runSeed: 686 };
    const course = makePreviewThree();
    expect(courseCanReceiveLiveArrivals(course)).toBe(false);
    expect(createLiveState(course, world, 0).arrivals).toEqual([]);
    const policy = { tutorialThreeHolePreview: true } as const;
    expect(courseCanReceiveLiveArrivals(course, policy)).toBe(true);
    expect(createLiveState(course, world, 0, policy).arrivals.length).toBeGreaterThan(0);
    expect(course.layouts?.[0].legacyPartial).not.toBe(true);
  });

  it("plans a deterministic first group when a real nine-hole course becomes playable", () => {
    const world: World = { ...DEFAULT_WORLD, runSeed: 702 };
    const invalid = makeTutorialNine(false);
    const live = createLiveState(invalid, world, 0);

    expect(live.arrivals).toHaveLength(0);
    expect(courseCanReceiveLiveArrivals(invalid)).toBe(false);
    expect(shouldHoldUnopenedLiveDay(live, false)).toBe(true);
    expect(ensureOpeningDayArrivals(live, invalid, world)).toBe(false);

    const playable = makeTutorialNine(true);
    expect(courseCanReceiveLiveArrivals(playable)).toBe(true);
    expect(ensureOpeningDayArrivals(live, playable, world)).toBe(true);
    expect(shouldHoldUnopenedLiveDay(live, true)).toBe(false);
    expect(live.arrivals.length).toBeGreaterThan(0);
    expect(live.arrivals[0].atMinute).toBe(2);
    expect(live.groups?.length).toBeGreaterThan(0);
    expect(live.perCourse?.["course-primary"].arrivals).toBe(live.arrivals.length);

    const canonical = live.arrivals.map((arrival) =>
      `${arrival.atMinute}:${arrival.courseId}:${arrival.groupId}:${arrival.archetype}`
    );
    const restoredEmpty = createLiveState(invalid, world, 0);
    expect(ensureOpeningDayArrivals(restoredEmpty, playable, world)).toBe(true);
    expect(restoredEmpty.arrivals.map((arrival) =>
      `${arrival.atMinute}:${arrival.courseId}:${arrival.groupId}:${arrival.archetype}`
    )).toEqual(canonical);

    stepLive(live, playable, 3);
    expect(live.golfers.length).toBeGreaterThan(0);
    expect(shouldHoldUnopenedLiveDay(live, false)).toBe(false);
    const admitted = live.roundsStarted;
    expect(ensureOpeningDayArrivals(live, playable, world)).toBe(false);
    expect(live.roundsStarted).toBe(admitted);
  });

  it("never creates arrivals for an invalid normal layout", () => {
    const world: World = { ...DEFAULT_WORLD, runSeed: 702 };
    const invalid = makeTutorialNine(false);
    const live = createLiveState(invalid, world, 0);

    expect(live.arrivals).toEqual([]);
    expect(live.groups).toEqual([]);
    expect(ensureOpeningDayArrivals(live, invalid, world)).toBe(false);

    const lateOpening = createLiveState(invalid, world, 0);
    lateOpening.dayMinute = 601;
    expect(ensureOpeningDayArrivals(lateOpening, makeTutorialNine(true), world)).toBe(false);
    expect(lateOpening.arrivals).toEqual([]);
  });

  it("does not hold an unopened invalid layout past the final tee window", () => {
    const live = createLiveState(makeTutorialNine(false), { ...DEFAULT_WORLD, runSeed: 702 }, 0);
    live.dayMinute = LIVE.day.closeMinute;

    expect(shouldHoldUnopenedLiveDay(live, false)).toBe(false);
    stepLive(live, makeTutorialNine(false), 1);
    expect(live.dayOver).toBe(true);
  });
});

describe("personality-driven demand (ZKU-115)", () => {
  it("derives a course profile from price and reputation", () => {
    const course = makeTestCourse();
    const cheap = courseProfile({ ...course, baseGreenFee: 40 }, { ...DEFAULT_WORLD });
    const dear = courseProfile({ ...course, baseGreenFee: 160 }, { ...DEFAULT_WORLD });
    expect(cheap.premium).toBeLessThan(0);
    expect(dear.premium).toBeGreaterThan(0);

    const lowRep = courseProfile(course, { ...DEFAULT_WORLD, reputation: 10 });
    const highRep = courseProfile(course, { ...DEFAULT_WORLD, reputation: 90 });
    expect(highRep.prestige).toBeGreaterThan(lowRep.prestige);
  });

  it("normalises appeal into a distribution that sums to 1", () => {
    const appeal = archetypeAppeal(courseProfile(makeTestCourse(), { ...DEFAULT_WORLD }));
    const sum = Object.values(appeal).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 5);
  });

  it("draws more skilled players as reputation rises", () => {
    const course = makeTestCourse();
    const low = archetypeAppeal(courseProfile(course, { ...DEFAULT_WORLD, reputation: 15 }));
    const high = archetypeAppeal(courseProfile(course, { ...DEFAULT_WORLD, reputation: 95 }));
    // Pros are gated behind reputation; low-rep courses barely see them.
    expect(high.pro).toBeGreaterThan(low.pro);
    expect(low.pro).toBeLessThan(0.05);
  });

  it("repels price-sensitive golfers when the fee is premium", () => {
    const course = makeTestCourse();
    const world = { ...DEFAULT_WORLD };
    const market = archetypeAppeal(courseProfile({ ...course, baseGreenFee: 80 }, world));
    const pricey = archetypeAppeal(courseProfile({ ...course, baseGreenFee: 200 }, world));
    // Juniors are the most price-sensitive archetype (prefs.price = -0.4).
    expect(pricey.junior).toBeLessThan(market.junior);
  });

  it("scales daily volume with demand and stays in the watchable range", () => {
    const course = makeTestCourse();
    const weak = plannedGolfersForDay(course, { ...DEFAULT_WORLD, reputation: 5 });
    const strong = plannedGolfersForDay(course, { ...DEFAULT_WORLD, reputation: 100 });
    expect(strong).toBeGreaterThanOrEqual(weak);
    for (const n of [weak, strong]) {
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(42);
    }
  });
});

describe("stepLive", () => {
  it("spawns golfers, banks green fees, and finishes the day", () => {
    const course = makeTestCourse();
    const world: World = { ...DEFAULT_WORLD };
    const live = createLiveState(course, world, 0);
    const planned = live.arrivals.length;

    let totalCash = 0;
    let guard = 0;
    while (!live.dayOver && guard++ < 100_000) {
      const ev = stepLive(live, course, 1);
      totalCash += ev.cashDelta;
    }

    expect(live.dayOver).toBe(true);
    expect(live.roundsStarted).toBe(planned);
    expect(live.roundsFinished).toBe(planned);
    expect(totalCash).toBe(planned * course.baseGreenFee);
    expect(live.greenFeeCollected).toBe(planned * course.baseGreenFee);
    expect(avgSatisfactionSoFar(live)).toBeGreaterThan(0);
  });

  it("freezes the selected pin rotation onto every completed regular round", () => {
    const base = makeTestCourse();
    const course: Course = {
      ...base,
      activePinRotation: "C",
      holes: base.holes.map((hole) => ({
        ...hole,
        teeBoxes: { member: hole.tee },
        pinPositions: { A: hole.green, B: hole.green, C: hole.green },
      })),
    };
    const live = createLiveState(course, { ...DEFAULT_WORLD, runSeed: 770 }, 0);
    const completed = [];
    let guard = 0;
    while (!live.dayOver && guard++ < 100_000) completed.push(...stepLive(live, course, 1).completedRounds);
    expect(completed.length).toBeGreaterThan(0);
    expect(completed.every((round) => round.pinRotation === "C")).toBe(true);
  });
});

describe("commitDay reputation from real reactions (ZKU-116)", () => {
  function reactions(over: Partial<RoundReactions>): RoundReactions {
    return {
      rounds: 20,
      avgSatisfaction: 70,
      promoters: 0,
      detractors: 0,
      willReturnRate: 0.5,
      ...over,
    };
  }

  it("applies costs and moves reputation with the net-promoter balance", () => {
    const course = makeTestCourse();
    const world: World = { ...DEFAULT_WORLD, reputation: 40 };

    const happy = commitDay({
      course,
      world,
      revenue: 20 * 65,
      reactions: reactions({ promoters: 15, detractors: 2, willReturnRate: 0.8 }),
    });
    expect(happy.result.costs).toBeGreaterThan(0);
    expect(happy.result.reputationDelta).toBeGreaterThan(0);

    const unhappy = commitDay({
      course,
      world,
      revenue: 20 * 65,
      reactions: reactions({ promoters: 1, detractors: 16, willReturnRate: 0.1 }),
    });
    expect(unhappy.result.reputationDelta).toBeLessThan(0);
    expect(unhappy.result.detractors).toBe(16);

    // No rounds => no reputation movement.
    const noPlay = commitDay({
      course,
      world,
      revenue: 0,
      reactions: reactions({ rounds: 0, promoters: 0, detractors: 0 }),
    });
    expect(noPlay.result.reputationDelta).toBe(0);
  });

  it("aggregates reactions from a simulated day", () => {
    const course = makeTestCourse();
    const world: World = { ...DEFAULT_WORLD };
    const live = createLiveState(course, world, 0);
    let guard = 0;
    while (!live.dayOver && guard++ < 100_000) stepLive(live, course, 1);

    const r = roundReactions(live);
    expect(r.rounds).toBe(live.roundsFinished);
    expect(r.promoters + r.detractors).toBeLessThanOrEqual(r.rounds);
    expect(r.willReturnRate).toBeGreaterThanOrEqual(0);
    expect(r.willReturnRate).toBeLessThanOrEqual(1);
  });
});

describe("reconcileGolfers on mid-round edits (ZKU-136)", () => {
  it("re-plans in-progress golfers and still finishes a coherent round", () => {
    const course = makeTestCourse();
    const world: World = { ...DEFAULT_WORLD };
    const live = createLiveState(course, world, 0);

    // Run until at least one golfer is out on the course.
    let guard = 0;
    while (live.golfers.length === 0 && !live.dayOver && guard++ < 100_000) {
      stepLive(live, course, 1);
    }
    expect(live.golfers.length).toBeGreaterThan(0);

    const g = live.golfers[0];
    const scoredBefore = g.scoredHoles;
    const parBefore = g.holePar.slice(0, scoredBefore);

    // Edit the course: move the green. Then reconcile.
    const edited: Course = {
      ...course,
      tiles: course.tiles.slice(),
      holes: course.holes.map((h) => ({ ...h, green: { x: 40, y: 6 } })),
    };
    reconcileGolfers(live, edited);

    // Already-scored holes are preserved; the golfer resets onto the new plan.
    expect(g.holePar.slice(0, scoredBefore)).toEqual(parBefore);
    expect(g.segIndex).toBe(0);
    expect(g.ball).toBeNull();
    expect(live.reconcileEpoch).toBe(1);

    // The round still completes and scores every planned hole.
    guard = 0;
    while (!g.finished && guard++ < 100_000) advanceGolfer(g, 2, edited.condition);
    expect(g.finished).toBe(true);
    expect(g.scoredHoles).toBe(g.holeStrokes.length);
  });
});

describe("findWalkPath (ZKU-107)", () => {
  // A fairway field with an optional vertical water wall at x=10.
  function fieldWithWall(gapAtY: number | null): Course {
    const width = 24, height = 16;
    const tiles: Terrain[] = Array.from({ length: width * height }, () => "fairway" as Terrain);
    for (let y = 0; y < height; y++) {
      if (gapAtY != null && y === gapAtY) continue; // leave a passable gap
      tiles[y * width + 10] = "water";
    }
    return {
      name: "wall", width, height, tiles,
      elevations: Array.from({ length: width * height }, () => 0),
      holes: [], obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 65, condition: 0.8,
    };
  }
  const isWater = (c: Course, p: { x: number; y: number }) => c.tiles[p.y * c.width + p.x] === "water";

  it("returns a route on open ground ending at the target", () => {
    const c = fieldWithWall(null);
    c.tiles.fill("fairway"); // remove the wall entirely
    const path = findWalkPath(c, { x: 2, y: 8 }, { x: 20, y: 8 });
    expect(path).not.toBeNull();
    expect(path![path!.length - 1]).toEqual({ x: 20, y: 8 });
  });

  it("routes around a water wall through the gap, never onto water", () => {
    const c = fieldWithWall(2); // wall x=10 with a single gap at y=2
    const path = findWalkPath(c, { x: 4, y: 8 }, { x: 16, y: 8 });
    expect(path).not.toBeNull();
    expect(path![path!.length - 1]).toEqual({ x: 16, y: 8 });
    for (const wp of path!) expect(isWater(c, wp)).toBe(false);
  });

  it("returns null when the target is unreachable (solid water wall)", () => {
    const c = fieldWithWall(null); // full wall, no gap
    expect(findWalkPath(c, { x: 4, y: 8 }, { x: 16, y: 8 })).toBeNull();
  });
});

describe("pickGolferAt (ZKU-134)", () => {
  const golfers = [
    { id: 1, x: 10, y: 10 },
    { id: 2, x: 20, y: 12 },
  ];
  it("selects the golfer whose tile-center is under the click", () => {
    expect(pickGolferAt(golfers, 10.5, 10.5)).toBe(1);
    expect(pickGolferAt(golfers, 20.6, 12.4)).toBe(2);
  });
  it("returns null when the click is beyond the pick radius", () => {
    expect(pickGolferAt(golfers, 15, 15)).toBe(null);
  });
});

describe("tee-time queueing (ZKU-110)", () => {
  it("spaces out backed-up arrivals instead of teeing them all off at once", () => {
    const course = makeTestCourse();
    const live = createLiveState(course, { ...DEFAULT_WORLD }, 0);
    // Force a backlog: 5 golfers all "arriving" at minute 20.
    live.arrivals = Array.from({ length: 5 }, () => ({ atMinute: 20, archetype: "casual" as const }));
    live.nextArrivalIdx = 0;
    live.nextTeeFreeAt = 0;
    live.dayMinute = 0;

    // Jump to minute 21: despite 5 being due, only one may tee off.
    stepLive(live, course, 21);
    expect(live.roundsStarted).toBe(1);

    // Advancing a minute at a time, the rest drain ~one per tee gap.
    for (let i = 0; i < 45; i++) stepLive(live, course, 1);
    expect(live.roundsStarted).toBe(5);
  });
});

describe("M29 grouped pace operations", () => {
  it("normalizes policy bounds and preserves the three operating identities", () => {
    expect(PACE_PRESETS.relaxed.teeIntervalMinutes).toBe(12);
    expect(PACE_PRESETS.brisk.maxGroupSize).toBe(3);
    expect(normalizeOperations({ teeIntervalMinutes: 99, maxGroupSize: 2 }).teeIntervalMinutes).toBe(15);
    expect(normalizeOperations({ teeIntervalMinutes: 1 }).teeIntervalMinutes).toBe(7);
  });

  it("creates named legacy staff with marshal and beverage coverage roles", () => {
    const staff = staffFromLevel(4, "course-primary");
    expect(staff.map((member) => member.role)).toEqual(["groundskeeper", "cart_attendant", "pro_shop", "marshal"]);
    expect(staff.every((member) => member.courseId === "course-primary")).toBe(true);
  });

  function teeParty(holeIndex = 17) {
    const course = makeTestCourse();
    const world = { ...DEFAULT_WORLD, experienceProfile: "relaxed" as const };
    const live = createLiveState(course, world, 0);
    live.dayMinute = 400;
    live.arrivals = [];
    live.groups = ["a", "b"].map((id, i) => ({
      id, courseId: "course-primary", bookedAt: 20 + i * 10, startedAt: 20 + i * 10,
      golferIds: i ? [2, 3] : [1], waitMinutes: 0, blocked: false, interventions: 0, pickups: 0, finishedAt: null,
    }));
    const tee = { x: 5, y: 12 }, landing = { x: 21, y: 12 }, end = { x: 26, y: 12 };
    const at = (point: typeof tee) => ({ point, heightYards: 0 });
    const motion = createRetainedShotMotion({
      identity: { shotId: "drive", holeId: "last", shotNumber: 1, seed: 41, club: "Chip", style: "chip", modelVersion: "club_styles_v1" },
      yardsPerTile: 10, from: at(tee), landing: at(tee), physicalRest: at(end),
      flight: null, rollPath: [at(tee), at(landing), at(end)], holed: false,
    })!;
    const pause = (from: typeof tee, dur: number) => ({ kind: "pause" as const, from, to: from, holeIndex, dur });
    const drive = { kind: "flight" as const, from: tee, to: end, holeIndex, motion, dur: .3 };
    const make = (id: number, segments: Golfer["segments"]): Golfer => ({
      ...freshGolfer(course), id, groupId: id === 1 ? "a" : "b", courseId: "course-primary",
      holePar: Array(18).fill(4), holeStrokes: Array(18).fill(4), currentHole: segments[0].holeIndex,
      scoredHoles: segments[0].holeIndex, segIndex: 0, segElapsed: 0, pos: segments[0].from, segments,
    });
    const ahead = make(1, [pause(landing, 10)]);
    const first = make(2, [pause(tee, .2), drive, pause(tee, 2)]);
    const last = make(3, [{ ...drive, holeIndex: holeIndex - 1, motion: undefined, dur: .6 }, pause(tee, .8), drive]);
    live.golfers = [ahead, first, last];
    return { course, live, world, ahead, first, last };
  }

  it("reserves the seventh tee on a nine until a split party can drive safely", () => {
    const { course, live, world, ahead, first, last } = teeParty(6);
    for (const g of live.golfers) {
      g.holePar = Array(9).fill(4);
      g.holeStrokes = Array(9).fill(4);
    }
    for (let i = 0; i < 14; i++) stepLive(live, course, .05, world);
    expect(last.scoredHoles).toBe(6);
    expect(first.segIndex).toBe(0);
    expect(first.segments[0].dur).toBeCloseTo(.65);
    expect(live.groups![1].blocked).toBe(true);
    ahead.pos = ahead.segments[0].from = { x: 46, y: 12 };
    ahead.segElapsed = 9.5;
    stepLive(live, course, .05, world);
    expect(live.groups![1].blocked).toBe(false);
    expect(first.segIndex).toBe(1);
  });

  it("accounts for a player walking into the lane across two legs before the drive lands", () => {
    for (const walking of [true, false]) {
      const { course, live, world, ahead, first } = teeParty(6);
      for (const g of live.golfers) {
        g.holePar = Array(9).fill(4);
        g.holeStrokes = Array(9).fill(4);
      }
      const start = { x: 21, y: 16.5 };
      const corner = { x: 21, y: 16 };
      ahead.pos = start;
      ahead.segments = [
        { kind: "walk", from: start, to: corner, dur: .1, holeIndex: 6 },
        { kind: walking ? "walk" : "pause", from: corner, to: walking ? { x: 21, y: 12 } : corner, dur: .6, holeIndex: 6 },
      ];
      // Both current positions and the corner are outside the 35-yard margin.
      stepLive(live, course, .25, world);
      expect(first.segIndex).toBe(walking ? 0 : 1);
      expect(first.segments[0].dur).toBeCloseTo(walking ? .85 : .2);
    }
  });

  it("does not briefly restart a held ninth tee as a walker crosses the lane", () => {
    const { course, live, world, ahead, first, last } = teeParty(8);
    for (const g of live.golfers) {
      g.holePar = Array(9).fill(4);
      g.holeStrokes = Array(9).fill(4);
    }
    last.segIndex = 1;
    last.currentHole = last.scoredHoles = 8;
    first.segments[0].dur = 2;
    live.groups![1].blocked = true;
    ahead.pos = { x: 21, y: 17 };
    ahead.segments = [
      { kind: "walk", from: ahead.pos, to: { x: 21, y: 12 }, dur: 1, holeIndex: 8 },
    ];
    stepLive(live, course, .05, world);
    expect(live.groups![1].blocked).toBe(true);
    expect(first.segElapsed).toBe(0);
    ahead.segments = [
      { kind: "pause", from: ahead.pos, to: ahead.pos, dur: 4, holeIndex: 8 },
    ];
    stepLive(live, course, .05, world);
    expect(live.groups![1].blocked).toBe(false);
    expect(first.segElapsed).toBeCloseTo(.05);
  });

  it("reserves the last tee once while a partner finishes 17 and keeps the tee slots apart", () => {
    const { course, live, world, ahead, first, last } = teeParty();
    const tick = () => stepLive(live, course, .05, world);
    tick();
    expect(last.segElapsed).toBeCloseTo(.05);
    expect(first.segments[0].dur).toBeCloseTo(.65);
    expect(last.segments[1].dur).toBeCloseTo(1.25);
    for (let i = 0; i < 13; i++) tick();
    expect(last.scoredHoles).toBe(17);
    expect(first.segIndex).toBe(0);
    expect(first.segments[0].dur).toBeCloseTo(.65);
    expect(live.groups![1].blocked).toBe(true);
    ahead.pos = ahead.segments[0].from = { x: 46, y: 12 };
    tick();
    expect(live.groups![1].blocked).toBe(false);
    expect(first.segIndex).toBe(1);
    expect(last.segIndex).toBe(1);
    ahead.pos = ahead.segments[0].from = { x: 20, y: 12 };
    tick();
    expect(live.groups![1].blocked).toBe(false);
    expect(first.segElapsed).toBeGreaterThan(.05);
  });

  function transferQueue() {
    const f = teeParty(12);
    const { first, last, ahead } = f;
    const tee = { x: 5, y: 12 }, bend = { x: 2, y: 12 }, green = { x: 0, y: 9 };
    const walk = (from: typeof tee, to: typeof tee, dur: number) =>
      ({ kind: "walk" as const, from, to, dur, holeIndex: 12 });
    const plan = first.segments;
    for (const g of [first, last]) {
      g.currentHole = 12;
      g.pos = green;
      g.segments = [walk(green, bend, 1), walk(bend, tee, g === first ? 2 : 3), ...plan];
    }
    ahead.pos = tee;
    ahead.segments = plan;
    const tick = (dt = .05) => stepLive(f.live, f.course, dt, f.world);
    function leaveTee(minutes: number, point = { x: 22, y: 12 }) {
      ahead.segments = [plan[1], { kind: "pause", from: point, to: point, holeIndex: 12, dur: minutes }];
      ahead.pos = point;
      ahead.segIndex = 1;
      ahead.segElapsed = 0;
      ahead.lastMotionSegmentIndex = 0;
    }
    return { ...f, tick, leaveTee };
  }

  it("releases a backed-up transfer in one continuous walk through the bend", () => {
    const { first, last, live, tick, leaveTee } = transferQueue();
    tick();
    expect(live.groups![1].queuedTeeIndex).toBe(12);
    leaveTee(3.08);
    tick();
    tick();
    expect(first.segElapsed).toBe(0);
    // Ahead is still in the drive lane but will be gone by the first arrival.
    for (let j = 0; j < 60; j++) {
      tick();
      expect(live.groups![1].blocked, `tick ${j} leg ${first.segIndex} elapsed ${first.segElapsed}`).toBe(false);
      expect(first.segIndex).toBeLessThan(3);
      expect(last.segIndex).toBeLessThan(2);
    }
    expect(first.pos.x).toBeCloseTo(5);
    expect(last.pos.x).toBeCloseTo(4);
    expect(first.waitMinutes).toBeCloseTo(.15);
  });

  it("keeps ordinary transfers, approaching players, the tee and imminent contact protected", () => {
    const { ahead, first, last, live, tick, leaveTee } = transferQueue();
    leaveTee(2);
    tick();
    expect(live.groups![1].queuedTeeIndex).toBeUndefined();
    expect(first.segElapsed).toBe(0);
    live.groups![1].queuedTeeIndex = 12;
    ahead.lastMotionSegmentIndex = undefined;
    tick();
    expect(first.segElapsed).toBe(0);
    leaveTee(2, { x: 6, y: 12 });
    tick();
    expect(first.segElapsed).toBe(0);
    leaveTee(2);
    first.segIndex = 2;
    tick(.3);
    expect(first.segIndex).toBe(2);
    expect(last.segElapsed).toBe(0);
  });

  function closingPair() {
    const f = teeParty(16);
    const { first, last, ahead } = f;
    const [address, drive] = first.segments;
    const green = { x: 46, y: 12 };
    const finalDrive = { ...drive, holeIndex: 17 };
    const finalAddress = { ...address, holeIndex: 17, dur: 1 };
    for (const g of [first, last]) {
      g.currentHole = g.scoredHoles = 16;
      g.segments = [{ ...address, dur: .6 }, drive, { ...address, dur: g === first ? 4 : 7 },
        finalAddress, finalDrive];
    }
    ahead.pos = green;
    ahead.segIndex = 1;
    ahead.lastMotionSegmentIndex = 0;
    ahead.segments = [drive, { ...address, from: green, to: green, dur: 1.8 },
      { ...finalAddress, dur: .4 }, finalDrive,
      { ...finalAddress, kind: "walk", from: drive.to, to: green },
      { ...finalAddress, from: green, to: green, dur: .5 }];
    const tick = () => stepLive(f.live, f.course, .05, f.world);
    return { ...f, tick };
  }

  it("lets a clear 17th tee move continuously when both closing slots fit", () => {
    const { first, live, tick } = closingPair();
    for (let i = 0; i < 16; i++) {
      tick();
      expect(live.groups![1].blocked).toBe(false);
    }
    expect(first.segIndex).toBe(1);
  });

  it("keeps the usual hold when 18 would delay a drive or the approach behind it", () => {
    for (const reason of ["drive lane", "green", "return walk", "missing plan", "occupied 17"] as const) {
      const { first, last, ahead, live, tick } = closingPair();
      if (reason === "drive lane") ahead.segments[4].dur = 4;
      if (reason === "green") ahead.segments[5].dur = 5;
      if (reason === "return walk") ahead.segments[5].dur = 3.8;
      if (reason === "missing plan") last.segments.pop();
      if (reason === "occupied 17") ahead.pos = first.segments[1].to;
      tick();
      expect(live.groups![1].blocked, reason).toBe(true);
      expect(first.segElapsed).toBe(0);
    }
  });

  it("accounts for the group two places ahead before opening 17", () => {
    const { ahead, first, live, tick } = closingPair();
    const front = { ...ahead, id: 4, groupId: "front", currentHole: 17, scoredHoles: 17,
      segIndex: 0, segments: [{ ...ahead.segments[5], dur: 4 }] };
    live.groups!.unshift({ ...live.groups![0], id: "front", golferIds: [4], bookedAt: 10, startedAt: 10 });
    live.golfers.unshift(front);
    tick();
    expect(first.segElapsed).toBe(0);
    front.segments[0].dur = .6;
    tick();
    expect(first.segElapsed).toBeCloseTo(.05);
  });

  it("holds a drive on 15 before contact while the last player finishes 14", () => {
    const { course, live, world, ahead, first, last } = teeParty(14);
    const tick = () => stepLive(live, course, .05, world);
    for (let i = 0; i < 14; i++) tick();
    expect(last.scoredHoles).toBe(14);
    expect(first.segIndex).toBe(0);
    expect(live.groups![1].blocked).toBe(true);
    // Clear lane alone would send the whole party into the next queue.
    ahead.pos = ahead.segments[0].from = { x: 46, y: 12 };
    ahead.segElapsed = 8.96;
    tick();
    expect(live.groups![1].blocked).toBe(true);
    expect(first.segIndex).toBe(0);
    tick();
    expect(live.groups![1].blocked).toBe(false);
    expect(first.segIndex).toBe(1);
    expect(last.segIndex).toBe(1);
  });

  it("checks the whole remaining hole, then the drive lane, before overlapping a finish", () => {
    const { course, live, world, ahead, first, last } = teeParty(6);
    last.segIndex = 1;
    last.currentHole = 6;
    const lane = ahead.pos;
    const green = { x: 46, y: 12 };
    ahead.pos = green;
    ahead.segments[0] = { ...ahead.segments[0], from: green, to: green, dur: .45 };
    ahead.segments.push({ ...ahead.segments[0], dur: .6 }, { ...ahead.segments[0], holeIndex: 7, dur: 10 });
    stepLive(live, course, .1, world);
    expect(first.segElapsed).toBe(0);
    ahead.pos = ahead.segments[0].from = lane;
    stepLive(live, course, .1, world);
    expect(first.segElapsed).toBe(0);
    ahead.pos = ahead.segments[0].from = green;
    stepLive(live, course, .1, world);
    expect(first.segElapsed).toBeCloseTo(.1);
  });

  it.each([
    ["classic", 18, 1], ["classic", 9, 1], ["relaxed", 3, 1], ["relaxed", 6, 1], ["relaxed", 9, 0],
  ] as const)("keeps split-party drive protection specific to full Relaxed nines and eighteens (%s, %i)", (profile, holes, segment) => {
    const { course, live, world, first } = teeParty(Math.min(6, holes - 1));
    for (const g of live.golfers) {
      g.holePar = Array(holes).fill(4);
      g.holeStrokes = Array(holes).fill(4);
    }
    stepLive(live, course, .25, { ...world, experienceProfile: profile });
    expect(first.segIndex).toBe(segment);
  });

  it("does not book a delay for someone crossing the lane during the walk to the tee", () => {
    const { course, live, world, ahead, first } = teeParty();
    first.segments.unshift({ ...first.segments[0], kind: "walk", dur: .1 });
    stepLive(live, course, .05, world);
    expect(first.segments[1].dur).toBe(.2);
    ahead.pos = ahead.segments[0].from = { x: 46, y: 12 };
    stepLive(live, course, .3, world);
    expect(first.segIndex).toBe(2);
    expect(first.segments[1].dur).toBe(.2);
  });

  it("leaves a clear closing drive on schedule and keeps Classic's party rule", () => {
    for (const classic of [false, true]) {
      const { course, live, world, ahead, first } = teeParty();
      if (!classic) ahead.pos = ahead.segments[0].from = { x: 46, y: 12 };
      stepLive(live, course, .25, classic ? { ...world, experienceProfile: "classic" } : world);
      expect(first.segments[0].dur).toBe(.2);
      expect(first.segIndex).toBe(1);
    }
  });

  it("holds approaches and unrecognized shots even with a clear tee lane", () => {
    for (const known of [false, true]) {
      const { course, live, world, ahead, first, last } = teeParty();
      ahead.pos = ahead.segments[0].from = { x: 46, y: 12 };
      last.currentHole = 17;
      last.segIndex = 1;
      const drive = first.segments[1];
      drive.motion = known ? { ...drive.motion!, identity: { ...drive.motion!.identity, shotNumber: 2 } } : undefined;
      stepLive(live, course, .25, world);
      expect(live.groups![1].blocked).toBe(true);
      expect(first.segElapsed).toBe(0);
    }
  });

  it.each([9, 18])("releases a Relaxed %i only after the last player has cleared the final green", holes => {
    const course = makeTestCourse();
    const world = { ...DEFAULT_WORLD, experienceProfile: "relaxed" as const };
    const live = createLiveState(course, world, 0);
    live.dayMinute = 400;
    live.arrivals = [];
    live.groups = ["a", "b"].map((id, i) => ({
      id, courseId: "course-primary", bookedAt: 20 + i * 10, startedAt: 20 + i * 10,
      golferIds: i ? [3] : [1, 2], waitMinutes: 0, blocked: false, interventions: 0, pickups: 0, finishedAt: null,
    }));
    live.golfers = [1, 2, 3].map(id => {
      const g = freshGolfer(course);
      const ahead = id < 3;
      return { ...g, id, groupId: ahead ? "a" : "b", courseId: "course-primary",
        holePar: Array(holes).fill(4), holeStrokes: Array(holes).fill(4), currentHole: holes - 1,
        scoredHoles: id === 1 ? holes : holes - 1, segIndex: 0, segElapsed: id === 1 ? 2 : 0,
        segments: [{ kind: "walk" as const, from: g.pos, to: g.pos, holeIndex: ahead ? -1 : holes - 1, dur: 6 }],
      };
    });
    const [, last, next] = live.golfers;
    stepLive(live, course, .05, world);
    expect(live.groups[1].blocked).toBe(true);
    last.scoredHoles = holes;
    last.segElapsed = .95;
    stepLive(live, course, .05, world);
    expect(live.groups[1].blocked).toBe(true);
    stepLive(live, course, .05, { ...world, experienceProfile: "classic" });
    expect(live.groups[1].blocked).toBe(true);
    expect(next.segElapsed).toBe(0);
    stepLive(live, course, .05, world);
    expect(live.groups[1].blocked).toBe(false);
    expect(next.segElapsed).toBeCloseTo(.05);
    expect(last.finished).toBe(false);
    expect(live.roundsFinished).toBe(0);
  });

  it("tees a booked party together and records a downstream blocked group", () => {
    const course = makeTestCourse();
    const live = createLiveState(course, { ...DEFAULT_WORLD, staffLevel: 4 }, 0);
    live.arrivals = [
      { atMinute: 20, archetype: "casual", groupId: "a" },
      { atMinute: 20, archetype: "senior", groupId: "a" },
      { atMinute: 30, archetype: "lowHandicap", groupId: "b" },
    ];
    live.groups = [
      { id: "a", courseId: "course-primary", bookedAt: 20, startedAt: null, golferIds: [], waitMinutes: 0, blocked: false, interventions: 0, pickups: 0, finishedAt: null },
      { id: "b", courseId: "course-primary", bookedAt: 30, startedAt: null, golferIds: [], waitMinutes: 0, blocked: false, interventions: 0, pickups: 0, finishedAt: null },
    ];
    live.nextArrivalIdx = 0; live.dayMinute = 0; live.nextTeeFreeAt = 0; live.nextTeeFreeAtByCourse = {};
    stepLive(live, course, 19);
    stepLive(live, course, 1);
    expect(live.golfers).toHaveLength(2);
    expect(new Set(live.golfers.map((golfer) => golfer.groupId))).toEqual(new Set(["a"]));
    for (const golfer of live.golfers) {
      golfer.currentHole = 0;
      golfer.segments = [{ kind: "pause", from: golfer.pos, to: golfer.pos, holeIndex: 0, dur: 100 }];
      golfer.segIndex = 0; golfer.segElapsed = 0;
    }
    stepLive(live, course, 9);
    stepLive(live, course, 1);
    expect(live.golfers).toHaveLength(3);
    for (const golfer of live.golfers) {
      golfer.currentHole = 0;
      golfer.segments = [{ kind: "pause", from: golfer.pos, to: golfer.pos, holeIndex: 0, dur: 100 }];
      golfer.segIndex = 0; golfer.segElapsed = 0; golfer.finished = false;
    }
    stepLive(live, course, 1);
    expect(live.groups.find((group) => group.id === "b")?.blocked).toBe(true);
    expect(live.groups.find((group) => group.id === "b")?.waitMinutes).toBeGreaterThan(0);
  });
});


describe("live retained motion adoption", () => {
  it("distinguishes the exit walk from arrival and resets the flag on a reused render slot", () => {
    const course = makeTestCourse();
    const g = freshGolfer(course);
    g.segments = [{ kind: "walk", from: { x: 20, y: 12 }, to: { x: 0, y: 12 }, dur: 2, holeIndex: -1 }];
    g.holePar = [3];
    g.holeStrokes = [4];
    g.scoredHoles = 1;
    const state = createLiveState(course, DEFAULT_WORLD, 1);
    state.golfers = [g];
    const out = liveRenderData(state);
    expect(out[0].leavingCourse).toBe(true);
    g.scoredHoles = 0;
    expect(liveRenderData(state, out)[0].leavingCourse).toBe(false);
  });

  it("clears chip, putt and short-walk cues on a reused slot", () => {
    const course = makeTestCourse();
    const g = freshGolfer(course);
    const state = createLiveState(course, DEFAULT_WORLD, 1);
    state.golfers = [g];
    const from = { x: 4, y: 4 }, to = { x: 5, y: 4 };
    const at = (point: typeof from) => ({ point, heightYards: 0 });
    const motion = createRetainedShotMotion({
      identity: { shotId: "chip", holeId: "one", shotNumber: 1, seed: 41, club: "Chip", style: "chip", modelVersion: "club_styles_v1" },
      yardsPerTile: 10, from: at(from), landing: at(from), physicalRest: at(to),
      flight: null, rollPath: [at(from), at(to)], holed: false,
    })!;
    const leg = { from, to, dur: 1, holeIndex: 0 };
    g.segments = [
      { ...leg, kind: "pause" },
      { ...leg, kind: "flight", shot: "swing", motion },
      { ...leg, kind: "walk" },
      { ...leg, kind: "pause" },
      { ...leg, kind: "flight", shot: "putt", motion: { ...motion, identity: { ...motion.identity, club: "Putter", style: "putt" } } },
      { ...leg, kind: "walk", to: { x: 16, y: 4 } },
      { ...leg, kind: "walk", holeIndex: -1, to: { x: 16, y: 4 } },
    ];
    g.segIndex = 0;
    const out = liveRenderData(state);
    const slot = out[0];
    expect(slot).toMatchObject({ ballX: from.x, ballY: from.y, ballMotion: null });
    expect(g.ball).toBeNull();
    for (let i = 0; i < g.segments.length; i++) {
      g.segIndex = i;
      g.lastMotionSegmentIndex = i > 4 ? 4 : i > 1 ? 1 : undefined;
      expect(liveRenderData(state, out)[0]).toBe(slot);
      expect(slot).toMatchObject({ compactSwing: i < 2, shortWalk: i === 2 || i === 5, addressingPutt: i === 3 });
    }
  });

  it("samples retained ground geometry and leaves physical results unchanged across time steps", () => {
    const at = (x: number, y: number) => ({ point: { x, y }, heightYards: 7.5 });
    const motion = createRetainedShotMotion({ identity: { shotId: "retained-1", holeId: "one", shotNumber: 1, seed: 11, club: "Putter", style: "putt", modelVersion: "club_styles_v1" },
      yardsPerTile: 10, from: at(1, 5), landing: at(1, 5), physicalRest: at(12, 6), flight: null,
      rollPath: [at(1, 5), at(8, 9), at(12, 6)], reliefPosition: { x: 2, y: 2 }, holed: false })!;
    const originalHash = createHash("sha256").update(JSON.stringify(motion)).digest("hex");
    for (const count of [1, 2, 4]) {
      const course = makeTestCourse();
      const g = freshGolfer(course);
      g.segments = [{ kind: "flight", from: motion.from.point, to: motion.physicalRest.point, dur: 10, holeIndex: 0, holeId: "one", shot: "putt", shotId: motion.identity.shotId, motion, motionContactTerrain: "green" },
        { kind: "walk", from: motion.physicalRest.point, to: { x: 14, y: 6 }, dur: 10, holeIndex: 0 }];
      for (let step = 0; step < count; step++) advanceGolfer(g, 5 / count, .8);
      expect(g.ball).toEqual(sampleRetainedShotMotion(motion, .5)!.point);
      expect(g.ball).not.toEqual(motion.reliefPosition);
      const state = createLiveState(course, DEFAULT_WORLD, 1);
      state.golfers = [g];
      const render = liveRenderData(state)[0];
      expect(render.ballMotion).toMatchObject({ active: true, identity: motion.identity, pose: { time: .5, heightYards: 7.5 } });
      advanceGolfer(g, 5.1, .8);
      expect(g.ball).toBeNull();
      expect(g.lastMotionSegmentIndex).toBe(0);
      expect(liveRenderData(state)[0].ballMotion).toMatchObject({ active: false, pose: { time: 1, point: motion.physicalRest.point } });
      expect(g.strokes).toBe(0);
      expect(createHash("sha256").update(JSON.stringify(motion)).digest("hex")).toBe(originalHash);
    }
    const course = makeTestCourse();
    const state = createLiveState(course, DEFAULT_WORLD, 1);
    const base = freshGolfer(course);
    state.golfers = Array.from({ length: 100 }, (_, index) => ({ ...base, id: index + 1, segIndex: 0, segElapsed: 5,
      ball: sampleRetainedShotMotion(motion, .5)!.point, segments: [{ kind: "flight" as const, from: motion.from.point, to: motion.physicalRest.point,
        dur: 10, holeIndex: 0, holeId: "one", motion: { ...motion, identity: { ...motion.identity, shotId: `retained-${index}` } }, motionContactTerrain: "green" }] }));
    const out = liveRenderData(state);
    const started = performance.now();
    for (let frame = 0; frame < 100; frame++) expect(liveRenderData(state, out)).toHaveLength(100);
    console.info(`retained liveRenderData: 100 golfers, 100 frames, ${((performance.now() - started) / 100).toFixed(3)} ms/frame`);
    expect(out.every((golfer) => golfer.ballMotion?.pose.heightYards === 7.5)).toBe(true);
  });
});
