import { describe, expect, it } from "vitest";
import type { Course, Obstacle, Point, Terrain } from "../models/types";
import { calculateShotEffects, SHOT_CLUBS } from "../rules/shotEffects";
import type { GolferCapabilities } from "./m47Types";
import type { Personality } from "./personality";
import { liveCourseSnapshot, previewLiveShot, resolveLiveShot } from "./livePhysics";
import {
  followUpIntent,
  generateRecoveryCandidates,
  generateStrategicHolePlan,
} from "./strategicOptions";

const personality: Personality = {
  skill: .7,
  consistency: .7,
  patience: .5,
  spendPropensity: .5,
  prefs: { difficulty: 0, scenery: 0, price: 0 },
};

function capabilities(over: Partial<GolferCapabilities> = {}): GolferCapabilities {
  return {
    version: 1,
    seed: 551,
    power: 72,
    accuracy: 72,
    irons: 72,
    shortGame: 68,
    recovery: 65,
    consistency: 72,
    riskTolerance: .5,
    challengeSeeking: .5,
    sceneryAffinity: .5,
    valueSensitivity: .5,
    riskStyle: "balanced",
    strengths: ["irons", "recovery"],
    weaknesses: ["power", "shortGame"],
    ...over,
  };
}

function recoveryCourse(obstacles: Obstacle[] = [{ type: "tree", x: 15, y: 12 }]): Course {
  const width = 52;
  const height = 25;
  const tiles: Terrain[] = Array.from({ length: width * height }, () => "fairway");
  const tee = { x: 3, y: 12 };
  const green = { x: 47, y: 12 };
  tiles[tee.y * width + tee.x] = "tee";
  for (let y = green.y - 1; y <= green.y + 1; y++) {
    for (let x = green.x - 1; x <= green.x + 1; x++) tiles[y * width + x] = "green";
  }
  return {
    name: "ZK-551 recovery",
    width,
    height,
    tiles,
    elevations: new Array(width * height).fill(0),
    holes: [{ id: "zk-551-hole", tee, green, parMode: "MANUAL", parManual: 4 }],
    obstacles,
    buildings: [],
    yardsPerTile: 10,
    baseGreenFee: 60,
    condition: .85,
  };
}

function fact(intent: ReturnType<typeof generateRecoveryCandidates>[number], code: string) {
  return intent.facts.find((item) => item.code === code)?.detail ?? "";
}

function shape(intent: ReturnType<typeof generateRecoveryCandidates>[number]) {
  return fact(intent, "context").match(/shape:(around|under|over)/)?.[1];
}

function route(intent: ReturnType<typeof generateRecoveryCandidates>[number]) {
  return fact(intent, "context").match(/recovery:(safe|advance|hero)/)?.[1];
}

describe("ZK-551 M50 recovery strategy", () => {
  it("generates legal around, under, and over candidates with expected-cost evidence", () => {
    const course = recoveryCourse([{ type: "tree", x: 15, y: 12.5 }]);
    const from = { x: 8, y: 12 };
    const candidates = generateRecoveryCandidates({
      course,
      hole: course.holes[0],
      from,
      lie: "deep_rough",
      capabilities: capabilities(),
      personality,
      shotNumber: 2,
    });

    expect(new Set(candidates.map(shape))).toEqual(new Set(["around", "under", "over"]));
    expect(new Set(candidates.map(route))).toEqual(new Set(["safe", "advance", "hero"]));
    expect(candidates.every((candidate) => {
      const club = SHOT_CLUBS.find((item) => item.label === candidate.club);
      return club && calculateShotEffects({
        clubId: club.id,
        lie: "deep_rough",
        recoverySkill: capabilities().recovery,
        technique: candidate.technique,
        flightProfile: candidate.flightProfile ?? "standard",
      }).ok;
    })).toBe(true);
    expect(candidates.find((candidate) => shape(candidate) === "under")).toMatchObject({
      technique: "punch",
      flightProfile: "low",
    });
    expect(candidates.filter((candidate) => shape(candidate) === "over").every((candidate) => candidate.flightProfile === "high")).toBe(true);
    expect(candidates.every((candidate) => candidate.facts.some((item) => item.code === "outcome" && item.detail.startsWith("expected-cost:")))).toBe(true);
  });

  it("prices a blocked direct recovery above a route with obstacle clearance", () => {
    const course = recoveryCourse([{ type: "tree", x: 15, y: 12 }]);
    const candidates = generateRecoveryCandidates({
      course,
      hole: course.holes[0],
      from: { x: 8, y: 12 },
      lie: "rough",
      capabilities: capabilities({ accuracy: 78, consistency: 80 }),
      personality,
    });
    const around = candidates.find((candidate) => route(candidate) === "safe" && shape(candidate) === "around");
    const under = candidates.find((candidate) => shape(candidate) === "under");

    expect(around).toBeDefined();
    expect(under).toBeDefined();
    expect(fact(around!, "outcome")).toContain("relationship:around");
    expect(fact(under!, "outcome")).toContain("relationship:through");
    expect(under!.hazardRisk).toBeGreaterThan(around!.hazardRisk);
    expect(under!.expectedStrokes).toBeGreaterThan(around!.expectedStrokes);
  });

  it("uses the first obstacle on the route while preserving deterministic ordering", () => {
    const course = recoveryCourse([
      { type: "tree", x: 15, y: 12 },
      { type: "rock", x: 23, y: 12 },
    ]);
    const candidates = generateRecoveryCandidates({
      course,
      hole: course.holes[0],
      from: { x: 8, y: 12 },
      lie: "rough",
      capabilities: capabilities(),
      personality,
    });
    const around = candidates.find((candidate) => route(candidate) === "safe" && shape(candidate) === "around");
    expect(around?.target.x).toBeLessThan(27);
  });

  it("makes conservative recovery and skilled aggressive advancement recognizable", () => {
    const course = recoveryCourse([{ type: "tree", x: 15, y: 12 }]);
    const from = { x: 8, y: 12 };
    const conservative = followUpIntent({
      course,
      hole: course.holes[0],
      from,
      lie: "deep_rough",
      capabilities: capabilities({
        seed: 17,
        power: 48,
        accuracy: 48,
        recovery: 28,
        consistency: 45,
        riskTolerance: .15,
        challengeSeeking: .1,
        riskStyle: "conservative",
      }),
      personality: { ...personality, prefs: { ...personality.prefs, difficulty: -.8 } },
      shotNumber: 2,
    });
    const aggressive = followUpIntent({
      course,
      hole: course.holes[0],
      from,
      lie: "deep_rough",
      capabilities: capabilities({
        seed: 18,
        power: 92,
        accuracy: 91,
        recovery: 94,
        consistency: 93,
        riskTolerance: .92,
        challengeSeeking: .95,
        riskStyle: "aggressive",
      }),
      personality: { ...personality, prefs: { ...personality.prefs, difficulty: .9 } },
      shotNumber: 2,
    });

    expect(route(conservative)).toBe("safe");
    expect(["advance", "hero"]).toContain(route(aggressive));
    expect(Math.hypot(aggressive.target.x - from.x, aggressive.target.y - from.y))
      .toBeGreaterThan(Math.hypot(conservative.target.x - from.x, conservative.target.y - from.y));
  });

  it("turns recovery, accuracy, and consistency into lower deterministic option cost", () => {
    const course = recoveryCourse([{ type: "tree", x: 15, y: 12.5 }]);
    const args = {
      course,
      hole: course.holes[0],
      from: { x: 8, y: 12 },
      lie: "deep_rough",
      personality,
      shotNumber: 2,
    };
    const developing = generateRecoveryCandidates({
      ...args,
      capabilities: capabilities({ seed: 77, recovery: 24, accuracy: 35, consistency: 32 }),
    }).find((candidate) => route(candidate) === "safe")!;
    const accomplished = generateRecoveryCandidates({
      ...args,
      capabilities: capabilities({ seed: 77, recovery: 94, accuracy: 92, consistency: 95 }),
    }).find((candidate) => route(candidate) === "safe")!;

    expect(accomplished.hazardRisk).toBeLessThan(developing.hazardRisk);
    expect(accomplished.variance).toBeLessThan(developing.variance);
    expect(accomplished.expectedStrokes).toBeLessThan(developing.expectedStrokes);
  });

  it("carries the chosen flight and technique through live resolution with obstacle, relief, and next-shot facts", () => {
    const course = recoveryCourse([{ type: "tree", x: 15, y: 12.5 }]);
    const from = { x: 8, y: 12 };
    const golfer = capabilities({ recovery: 88, accuracy: 84, consistency: 86 });
    const intent = followUpIntent({
      course,
      hole: course.holes[0],
      from,
      lie: "rough",
      capabilities: golfer,
      personality,
      shotNumber: 2,
    });
    const outcome = resolveLiveShot({
      snapshot: liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A" }),
      capabilities: golfer,
      holeId: "zk-551-hole",
      shotNumber: 2,
      from,
      lie: "rough",
      intent,
      seed: 551,
    });

    expect(outcome.technique).toBe(intent.technique);
    expect(outcome.flightProfile).toBe(intent.flightProfile);
    expect(intent.facts.some((item) => item.code === "outcome" && item.detail.includes("collision-risk:"))).toBe(true);
    expect(intent.facts.some((item) => item.code === "outcome" && item.detail.includes("relief:"))).toBe(true);
    expect(intent.facts.some((item) => item.code === "next-shot" && item.detail.includes("quality:"))).toBe(true);
  });

  it("is byte-stable across repeated recovery candidate and plan generation", () => {
    const course = recoveryCourse([{ type: "tree", x: 15, y: 12.5 }]);
    const golfer = capabilities({ seed: 9001, recovery: 77 });
    const args = {
      course,
      hole: course.holes[0],
      from: { x: 8, y: 12 } satisfies Point,
      lie: "rough",
      capabilities: golfer,
      personality,
      shotNumber: 2,
    };
    expect(generateRecoveryCandidates(args)).toEqual(generateRecoveryCandidates(args));

    const firstPlan = generateStrategicHolePlan({ course, hole: course.holes[0], par: 4, capabilities: golfer, personality });
    const secondPlan = generateStrategicHolePlan({ course, hole: course.holes[0], par: 4, capabilities: golfer, personality });
    expect(firstPlan).toEqual(secondPlan);
  });

  it("preserves the legacy follow-up contract without M50 recovery context", () => {
    const course = recoveryCourse([]);
    const from = { x: 18, y: 12 };
    const intent = followUpIntent({
      course,
      hole: course.holes[0],
      from,
      lie: "fairway",
      capabilities: capabilities(),
      personality,
      shotNumber: 2,
    });

    expect(intent.id).toBe("zk-551-hole-follow-2");
    expect(intent.kind).toBe("positional");
    expect(intent.technique).toBe("normal");
    expect(intent.flightProfile).toBeUndefined();
  });

  it("only plans proactive ordinary-lie recovery after an explicit obstacle collision", () => {
    const course = recoveryCourse([{ type: "tree", x: 10, y: 12 }]);
    const args = {
      course,
      hole: course.holes[0],
      from: { x: 8, y: 12 },
      lie: "fairway",
      capabilities: capabilities(),
      personality,
      shotNumber: 2,
    } as const;
    const ordinary = followUpIntent(args);
    const obstacleRecovery = followUpIntent({ ...args, obstacleRecoveryContext: true });

    expect(ordinary.id).toBe("zk-551-hole-follow-2");
    expect(ordinary.flightProfile).toBeUndefined();
    expect(obstacleRecovery.id).not.toBe(ordinary.id);
    expect(obstacleRecovery.flightProfile).toBeDefined();
    expect(obstacleRecovery.facts.some((item) => item.code === "context" && item.detail.includes("recovery:"))).toBe(true);
  });

  it("does not sample recovery alternatives for a normal tee route past a distant obstacle", () => {
    const course = recoveryCourse([{ type: "tree", x: 15, y: 12 }]);
    expect(generateRecoveryCandidates({
      course,
      hole: course.holes[0],
      from: course.holes[0].tee!,
      lie: "tee",
      capabilities: capabilities(),
      personality,
    })).toEqual([]);
  });

  it("aims an open near-green recovery at the cup with a legal proportional short-game club", () => {
    const course = recoveryCourse([]);
    const from = { x: 39, y: 12 };
    const candidates = generateRecoveryCandidates({
      course,
      hole: course.holes[0],
      from,
      lie: "deep_rough",
      capabilities: capabilities({ seed: 1156 }),
      personality,
      shotNumber: 3,
    });

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({ target: course.holes[0].green, kind: "recovery" });
    expect(["Chip", "Sand Wedge", "Pitching Wedge"]).toContain(candidates[0].club);
    expect(candidates[0].power).toBeGreaterThanOrEqual(.25);
    expect(candidates[0].power).toBeLessThanOrEqual(1.15);
    expect(fact(candidates[0], "context")).toContain("target:cup");
    expect(fact(candidates[0], "context")).toContain("power:");
    expect(fact(candidates[0], "next-shot")).toContain("expected-leave:");
  });

  it("keeps a 187-yard recovery out of the short-game cup-only branch", () => {
    const course = recoveryCourse([]);
    course.yardsPerTile = 17;
    const candidates = generateRecoveryCandidates({
      course,
      hole: course.holes[0],
      from: { x: 36, y: 12 },
      lie: "deep_rough",
      capabilities: capabilities({ seed: 1156 }),
      personality,
      shotNumber: 3,
    });

    expect(Math.hypot(47 - 36, 12 - 12) * course.yardsPerTile).toBe(187);
    expect(candidates).toHaveLength(5);
    expect(candidates.some((candidate) => candidate.target.x !== course.holes[0].green!.x || candidate.target.y !== course.holes[0].green!.y)).toBe(true);
    expect(candidates.some((candidate) => fact(candidate, "context").includes("shape:green"))).toBe(false);
  });

  it("demotes an ordinary in-play no-progress recovery behind a materially advancing alternative", () => {
    const course = recoveryCourse([]);
    const snapshot = {
      ...liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A" }),
      weather: { kind: "test", temperatureF: 60, windMph: 0, rainInches: 0, carryMultiplier: .05, dispersionMultiplier: 1, paceMultiplier: 1 },
    };
    const from = { x: 30, y: 12 };
    const candidates = generateRecoveryCandidates({
      course,
      hole: course.holes[0],
      from,
      lie: "deep_rough",
      capabilities: capabilities({ seed: 22, power: 20, accuracy: 20, recovery: 20, consistency: 20, riskStyle: "conservative", riskTolerance: .2 }),
      personality,
      shotNumber: 2,
      snapshot,
    });
    const safe = candidates.find((candidate) => route(candidate) === "safe")!;
    const currentYards = Math.hypot(course.holes[0].green!.x - from.x, course.holes[0].green!.y - from.y) * course.yardsPerTile;
    const expectedLeave = Number(fact(safe, "next-shot").match(/expected-leave:(\d+)yd/)?.[1]);

    expect(safe.facts.some((item) => item.code === "outcome" && item.detail.includes("rules:in_play relief:none"))).toBe(true);
    expect(expectedLeave).toBeGreaterThanOrEqual(currentYards - 4);
    expect(route(candidates[0])).toBe("advance");
    expect(Number(fact(candidates[0], "next-shot").match(/expected-leave:(\d+)yd/)?.[1])).toBeLessThan(currentYards - 4);
  });

  it("retains a history-aware forced punch-out when an obstacle blocks the cup", () => {
    const course = recoveryCourse([{ type: "tree", x: 31, y: 12 }]);
    const from = { x: 28, y: 12 };
    const candidates = generateRecoveryCandidates({
      course,
      hole: course.holes[0],
      from,
      lie: "deep_rough",
      capabilities: capabilities({ seed: 1157 }),
      personality,
      shotNumber: 3,
      recentOutcomes: [{ from, rest: from }],
    });
    const punch = candidates.find((candidate) => shape(candidate) === "under");
    const selected = followUpIntent({
      course,
      hole: course.holes[0],
      from,
      lie: "deep_rough",
      capabilities: capabilities({ seed: 1157, riskStyle: "conservative", riskTolerance: .15 }),
      personality,
      shotNumber: 4,
      recentOutcomes: [{ from, rest: from }],
    });

    expect(punch).toMatchObject({ technique: "punch", flightProfile: "low" });
    expect(punch!.target).not.toEqual(course.holes[0].green);
    expect(Math.hypot(punch!.target.x - course.holes[0].green!.x, punch!.target.y - course.holes[0].green!.y)).toBeGreaterThan(9.5);
    expect(fact(punch!, "outcome")).toContain("relationship:through");
    expect(selected.target).not.toEqual(course.holes[0].green);
    expect(fact(selected, "context")).toContain("recovery:safe");
  });

  it("breaks a repeated open recovery stall with a materially converging cup target", () => {
    const course = recoveryCourse([]);
    const from = { x: 28, y: 12 };
    const intent = followUpIntent({
      course,
      hole: course.holes[0],
      from,
      lie: "deep_rough",
      capabilities: capabilities({ seed: 1158, riskStyle: "conservative", riskTolerance: .15 }),
      personality,
      shotNumber: 4,
      recentOutcomes: [
        { from: { x: 27, y: 12 }, rest: from },
        { from, rest: from },
      ],
    });

    expect(intent.target).toEqual(course.holes[0].green);
    expect(fact(intent, "next-shot")).toContain("expected-leave:");
    expect(Math.hypot(intent.target.x - from.x, intent.target.y - from.y)).toBeGreaterThan(12);
  });
});

describe("ZK-632 elevation-aware live strategy", () => {
  it("uses plays-like distance for live club/power selection and authoritative carry", () => {
    const from = { x: 8, y: 12 };
    const variant = (rise: number) => {
      const course = recoveryCourse([]);
      course.elevations = course.elevations.map((_value, index) => {
        const x = index % course.width;
        if (rise > 0 && x >= 15) return rise;
        if (rise < 0 && x < 15) return -rise;
        return 0;
      });
      return course;
    };
    const liveCapabilities = capabilities({ power: 72 });
    const intentFor = (course: Course) => followUpIntent({
      course,
      hole: { ...course.holes[0], tee: from },
      from,
      lie: "fairway",
      capabilities: liveCapabilities,
      personality,
      shotNumber: 2,
    });
    const downhillIntent = intentFor(variant(-12));
    const flatIntent = intentFor(variant(0));
    const uphillIntent = intentFor(variant(12));
    const nominal = new Map([
      ["Driver", 270], ["3 Wood", 235], ["5 Iron", 185], ["7 Iron", 155],
      ["Pitching Wedge", 115], ["Sand Wedge", 78], ["Chip", 38], ["Putter", 28],
    ]);

    expect(nominal.get(uphillIntent.club)).toBeGreaterThan(nominal.get(downhillIntent.club)!);
    expect([uphillIntent.club, uphillIntent.power]).not.toEqual([downhillIntent.club, downhillIntent.power]);
    // Flat terrain deliberately retains the legacy strategic selection.
    expect(flatIntent).toMatchObject({ club: "Driver" });

    const outcomeFor = (course: Course) => {
      const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A" });
      const intent = {
        ...flatIntent,
        id: "zk-632-fixed-live-shot",
        from,
        target: { ...course.holes[0].green! },
        club: "Driver",
        power: 0.9,
      };
      return resolveLiveShot({
        snapshot,
        capabilities: liveCapabilities,
        holeId: course.holes[0].id!,
        shotNumber: 2,
        from,
        lie: "fairway",
        intent,
        seed: 632_002,
      });
    };
    const uphill = outcomeFor(variant(12));
    const flat = outcomeFor(variant(0));
    const downhill = outcomeFor(variant(-12));

    expect(uphill.shotSlope?.playsLikeDistanceYards).toBe(flat.shotSlope!.playsLikeDistanceYards + 30);
    expect(downhill.shotSlope?.playsLikeDistanceYards).toBe(flat.shotSlope!.playsLikeDistanceYards - 30);
    expect(uphill.carryYards).toBeLessThan(flat.carryYards);
    expect(flat.carryYards).toBeLessThan(downhill.carryYards);
    expect(uphill.sharedOutcome?.requestedCarryYards).toBe(flat.sharedOutcome?.requestedCarryYards);
    expect(downhill.sharedOutcome?.requestedCarryYards).toBe(flat.sharedOutcome?.requestedCarryYards);
  });
});

describe("ZK-635 shared slope evidence propagation", () => {
  it("counter-aims from the authoritative sidehill curve and keeps fixed-seed preview and commit identical", () => {
    const flat = recoveryCourse([]);
    const sidehill = recoveryCourse([]);
    const teeY = sidehill.holes[0].tee!.y;
    sidehill.elevations = sidehill.elevations.map((_value, index) => {
      const y = Math.floor(index / sidehill.width);
      return y > teeY ? 2 : 0;
    });
    const golfer = capabilities({ seed: 635_001, power: 64 });
    const plan = (course: Course) => generateStrategicHolePlan({
      course,
      hole: course.holes[0],
      par: 4,
      capabilities: golfer,
      personality,
      includeGreenLandingZones: false,
    });
    const flatPlan = plan(flat);
    const slopePlan = plan(sidehill);

    expect(slopePlan.chosen.shotSlope?.sidehill).not.toBe("flat");
    expect(
      slopePlan.chosen.target.x !== flatPlan.chosen.target.x
      || slopePlan.chosen.target.y !== flatPlan.chosen.target.y
      || slopePlan.chosen.club !== flatPlan.chosen.club,
    ).toBe(true);
    expect(slopePlan.chosen.facts).toEqual(expect.arrayContaining([
      expect.objectContaining({ detail: expect.stringContaining("elevation:") }),
      expect.objectContaining({ detail: expect.stringContaining("sidehill:") }),
    ]));

    const snapshot = liveCourseSnapshot({ course: sidehill, teeSet: "member", pinRotation: "A" });
    const args = {
      snapshot,
      capabilities: golfer,
      holeId: sidehill.holes[0].id!,
      shotNumber: 1,
      from: slopePlan.chosen.from,
      lie: "tee",
      intent: slopePlan.chosen,
      seed: slopePlan.chosen.previewSeed!,
    };
    const preview = previewLiveShot(args);
    const committed = resolveLiveShot(args);

    expect(preview).toEqual(committed);
    expect(preview.shotSlope).toEqual(slopePlan.chosen.shotSlope);
    expect(preview.landing).toEqual(slopePlan.chosen.previewLanding);
    expect(preview.rest).toEqual(slopePlan.chosen.previewRest);
    expect(preview.slopeExplanation).toContain("sidehill:");
  });

  it("keeps repeated selected-intent previews inside the focused strategy budget", () => {
    const course = recoveryCourse([]);
    const golfer = capabilities({ seed: 635_020, power: 64 });
    const started = performance.now();
    const plans = Array.from({ length: 20 }, (_, index) => generateStrategicHolePlan({
      course,
      hole: course.holes[0],
      par: 4,
      capabilities: { ...golfer, seed: golfer.seed + index },
      personality,
      includeGreenLandingZones: false,
    }));
    const elapsed = performance.now() - started;

    expect(plans.every((plan) => plan.chosen.previewSeed != null && plan.chosen.previewLanding && plan.chosen.previewRest)).toBe(true);
    expect(elapsed).toBeLessThan(2_500);
  });
});

describe("short chips to a single-cell green", () => {
  function setup() {
    const course = recoveryCourse([]);
    const hole = course.holes[0];
    const pin = hole.green!;
    course.tiles.fill("rough");
    course.tiles[pin.y * course.width + pin.x] = "green";
    const golfer = capabilities();
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities: golfer, modernShotModel: true });
    return { course, hole, capabilities: golfer, snapshot, personality, shotNumber: 2 };
  }

  it.each(["rough", "deep_rough"] as const)("keeps close corner returns playable across independent %s strikes", (lie) => {
    const args = setup(); const pin = args.hole.green!;
    args.course.tiles.fill(lie); args.course.tiles[pin.y * args.course.width + pin.x] = "green";
    const snapshot = liveCourseSnapshot({ course: args.course, teeSet: "member", pinRotation: "A",
      capabilities: args.capabilities, modernShotModel: true });
    const from = { x: pin.x - .2, y: pin.y - .2 };
    const intent = followUpIntent({ ...args, snapshot, from, lie });
    const outcomes = Array.from({ length: 32 }, (_, seed) => resolveLiveShot({ snapshot,
      capabilities: args.capabilities, holeId: args.hole.id!, shotNumber: 2, from, lie, intent, seed: 7301 + seed }));
    expect(outcomes.every(outcome => outcome.penaltyStrokes === 0)).toBe(true);
    expect(outcomes.filter(outcome => outcome.holed || outcome.lieAfter === "green").length).toBeGreaterThanOrEqual(24);
  });

  it.each([[-1.7, 0], [1.5, .2], [0, -1.5], [.1, 1.6]])("leaves room to roll from offset %f,%f", (dx, dy) => {
    const args = setup();
    const pin = args.hole.green!;
    const from = { x: pin.x + dx, y: pin.y + dy };
    const selection = followUpIntent({ ...args, from, lie: "rough" });
    expect(selection.club).toBe("Chip");
    expect(selection.shotSlope).toBeDefined();
    // Run-up landings can use the immediate fringe, never a distant tile.
    expect(Math.max(Math.abs(Math.floor(selection.target.x) - pin.x),
      Math.abs(Math.floor(selection.target.y) - pin.y))).toBeLessThanOrEqual(1);
    const center = { x: pin.x + .5, y: pin.y + .5 };
    expect(Math.hypot(selection.target.x - from.x, selection.target.y - from.y))
      .toBeLessThan(Math.hypot(center.x - from.x, center.y - from.y));
    const play = () => resolveLiveShot({ snapshot: args.snapshot, capabilities: args.capabilities, holeId: args.hole.id!,
      shotNumber: 2, from, lie: "rough", intent: selection, seed: 251 });
    expect(play()).toEqual(play());
    expect(args.snapshot.holes[0].pin).toEqual(pin);
  });

  it.each(["horizontal", "vertical"] as const)("finds a landing inside a narrow %s green from its rough edge", (axis) => {
    const args = setup();
    const pin = args.hole.green!;
    const neighbor = axis === "horizontal" ? { x: pin.x - 1, y: pin.y } : { x: pin.x, y: pin.y - 1 };
    args.course.tiles[neighbor.y * args.course.width + neighbor.x] = "green";
    const snapshot = liveCourseSnapshot({ course: args.course, teeSet: "member", pinRotation: "A",
      capabilities: args.capabilities, modernShotModel: true });
    const from = axis === "horizontal" ? { x: pin.x + .2, y: pin.y - 1.4 }
      : { x: pin.x - 1.4, y: pin.y + .2 };
    const intent = followUpIntent({ ...args, snapshot, from, lie: "rough" });
    expect(intent.id).toContain("-chip");
    expect(intent.target).not.toEqual(pin);
    const outcome = resolveLiveShot({ snapshot, capabilities: args.capabilities, holeId: args.hole.id!,
      shotNumber: 2, from, lie: "rough", intent, seed: intent.previewSeed! });
    expect(outcome.lieAfter).toBe("green");
    expect(outcome.rest).toEqual(intent.previewRest);
    expect(outcome.penaltyStrokes).toBe(0);
  });

  it.each([{ yards: 22, angle: -45 }, { yards: 22, angle: 135 }, { yards: 28, angle: 0 }, { yards: 28, angle: 90 }])(
    "holds a longer rough chip across independent strikes at $yards yards and $angle degrees", ({ yards, angle }) => {
      const args = setup(), pin = args.hole.green!;
      const radians = angle * Math.PI / 180;
      const from = { x: pin.x + yards / 10 * Math.cos(radians), y: pin.y + yards / 10 * Math.sin(radians) };
      const intent = followUpIntent({ ...args, from, lie: "rough" });
      expect(intent.club).toBe("Chip");
      expect(intent.flightProfile).toBe("high");
      const outcomes = Array.from({ length: 64 }, (_, index) => resolveLiveShot({ snapshot: args.snapshot,
        capabilities: args.capabilities, holeId: args.hole.id!, shotNumber: 2, from, lie: "rough", intent, seed: 7301 + index }));
      expect(outcomes.every(outcome => outcome.penaltyStrokes === 0 && outcome.sharedOutcome?.collision.kind === "none")).toBe(true);
      expect(outcomes.filter(outcome => outcome.holed || outcome.lieAfter === "green").length).toBeGreaterThanOrEqual(60);
      expect(resolveLiveShot({ snapshot: args.snapshot, capabilities: args.capabilities, holeId: args.hole.id!,
        shotNumber: 2, from, lie: "rough", intent, seed: intent.previewSeed! }).rest).toEqual(intent.previewRest);
    },
  );

  it.each([-135, -90, 180])("holds a 28-yard rough recovery across the wider strike margin at %s degrees", angle => {
    const args = setup(), pin = args.hole.green!;
    const radians = angle * Math.PI / 180;
    const from = { x: pin.x + 2.8 * Math.cos(radians), y: pin.y + 2.8 * Math.sin(radians) };
    const intent = followUpIntent({ ...args, from, lie: "rough" });
    expect(intent.club).toBe("Chip");
    const outcomes = Array.from({ length: 64 }, (_, index) => resolveLiveShot({ snapshot: args.snapshot,
      capabilities: args.capabilities, holeId: args.hole.id!, shotNumber: 2, from, lie: "rough", intent, seed: 7301 + index }));
    expect(outcomes.every(outcome => outcome.penaltyStrokes === 0 && outcome.sharedOutcome?.collision.kind === "none")).toBe(true);
    expect(outcomes.filter(outcome => outcome.holed || outcome.lieAfter === "green").length).toBeGreaterThanOrEqual(58);
    expect(resolveLiveShot({ snapshot: args.snapshot, capabilities: args.capabilities, holeId: args.hole.id!,
      shotNumber: 2, from, lie: "rough", intent, seed: intent.previewSeed! }).rest).toEqual(intent.previewRest);
  });

  it.each(["rough", "fairway"] as const)("crosses the tiny cup boundary reliably after a clean chip from %s", lie => {
    const args = setup(), pin = args.hole.green!;
    args.course.tiles.fill(lie);
    args.course.tiles[pin.y * args.course.width + pin.x] = "green";
    const snapshot = liveCourseSnapshot({ course: args.course, teeSet: "member", pinRotation: "A",
      capabilities: args.capabilities, modernShotModel: true });
    const priorFrom = { x: pin.x - 2.5, y: pin.y - 1 };
    const priorIntent = followUpIntent({ ...args, snapshot, from: priorFrom, lie });
    const prior = resolveLiveShot({ snapshot, capabilities: args.capabilities, holeId: args.hole.id!,
      shotNumber: 1, from: priorFrom, lie, intent: priorIntent, seed: 7301 });
    expect(prior.club).toBe("Chip");
    expect(prior.sharedOutcome?.collision.kind).toBe("none");
    for (const yards of [1, 1.8]) for (const angle of [-135, -90, -45, 135, 180]) {
      const radians = angle * Math.PI / 180;
      const from = { x: pin.x + yards / 10 * Math.cos(radians), y: pin.y + yards / 10 * Math.sin(radians) };
      const intent = followUpIntent({ ...args, snapshot, from, lie, recentOutcomes: [{ ...prior, rest: from, lieAfter: lie }] });
      const outcomes = Array.from({ length: 64 }, (_, index) => resolveLiveShot({ snapshot,
        capabilities: args.capabilities, holeId: args.hole.id!, shotNumber: 2, from, lie, intent, seed: 7301 + index }));
      expect(outcomes.every(outcome => outcome.penaltyStrokes === 0 && outcome.sharedOutcome?.collision.kind === "none")).toBe(true);
      // A dying fringe putt can finish inches short of this corner cup.
      // Its retained follow-up is a real, separately counted stroke.
      expect(outcomes.filter(outcome => outcome.holed || outcome.lieAfter === "green"
        || intent.club === "Putter" && outcome.greenPutting?.strokes?.at(-1)?.events.some(event => event.kind === "hole_out"))
        .length).toBeGreaterThanOrEqual(63);
      if (intent.club === "Putter") expect(outcomes.every(outcome =>
        Math.hypot(outcome.rest.x - pin.x, outcome.rest.y - pin.y) * 10 < .5)).toBe(true);
      expect(outcomes.every(outcome => Math.hypot(outcome.rest.x - pin.x, outcome.rest.y - pin.y) * 10 < 5)).toBe(true);
    }
  });

  it("retains the established route for a legacy shot, a larger green or a blocked recovery", () => {
    const args = setup();
    const from = { x: 45, y: 12 };
    const legacy = liveCourseSnapshot({ course: args.course, teeSet: "member", pinRotation: "A" });
    expect(followUpIntent({ ...args, snapshot: legacy, from, lie: "rough" }).target).toEqual(args.hole.green);
    expect(followUpIntent({ ...args, from, lie: "rough", obstacleRecoveryContext: true }).id).not.toContain("-chip");
    const larger = { ...args.course, tiles: args.course.tiles.slice() };
    for (let y = 12; y <= 14; y++) for (let x = 47; x <= 49; x++) larger.tiles[y * larger.width + x] = "green";
    const snapshot = liveCourseSnapshot({ course: larger, teeSet: "member", pinRotation: "A", capabilities: args.capabilities, modernShotModel: true });
    expect(followUpIntent({ ...args, course: larger, snapshot, from, lie: "rough" }).target).toEqual(args.hole.green);
  });
});

describe("recovering from a blocked uphill launch", () => {
  it.each(["tee", "fairway"] as const)("takes a playable second shot after the bank stops a %s swing", lie => {
    const course = recoveryCourse(lie === "tee" ? [{ type: "tree", x: 7, y: 12 }] : []);
    course.yardsPerTile = 3;
    const from = { x: 6, y: 12 };
    const hole = course.holes[0];
    hole.tee = from;
    course.tiles[12 * course.width + 6] = lie;
    course.tiles[11 * course.width + 6] = lie;
    for (let y = 0; y < course.height; y++) {
      course.elevations.fill(1, y * course.width + 7, y * course.width + 10);
    }
    const golfer = capabilities();
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities: golfer, modernShotModel: true });
    const args = { snapshot, capabilities: golfer, holeId: hole.id!, from, lie, shotNumber: 1 };
    const first = resolveLiveShot({ ...args, seed: 731345, intent: {
      id: "bank", kind: "safe", from, target: hole.green!, club: "5 Iron", power: .8, technique: "normal",
      flightProfile: "low", expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [],
    } });
    expect(first.sharedOutcome?.collision.kind).toBe("terrain");
    expect(first.rest.x - from.x).toBeLessThan(.1);
    const next = { ...args, from: first.rest, lie: first.lieAfter };
    const intent = followUpIntent({ ...next, course, hole, personality, recentOutcomes: [first] });
    expect(intent.club).toBe(lie === "tee" ? "Pitching Wedge" : "Sand Wedge");
    if (lie === "fairway") {
      // Rolling most of a tile before hitting the bank still needs loft.
      const rolled = { ...first, from: { ...first.rest, x: first.rest.x - .85 } };
      const retry = followUpIntent({ ...next, course, hole, personality, recentOutcomes: [rolled] });
      expect(retry.technique).toBe("flop");
      expect(retry.previewRest).toEqual(intent.previewRest);
    }
    const out = resolveLiveShot({ ...next, shotNumber: 2, intent, seed: intent.previewSeed! });
    expect(out.sharedOutcome?.collision.kind).toBe("none");
    expect(out.penaltyStrokes).toBe(0);
    expect(out.rest).toEqual(intent.previewRest);
    expect(Math.hypot(out.rest.x - first.rest.x, out.rest.y - first.rest.y)).toBeGreaterThan(1);
  });

  it.each(["rough", "deep_rough"] as const)("escapes a bank beside a tree from %s across independent strikes", lie => {
    const course = recoveryCourse([{ type: "tree", x: 7, y: 12 }]);
    course.yardsPerTile = 3;
    const from = { x: 6, y: 12 };
    const hole = course.holes[0];
    hole.tee = from;
    course.tiles.fill(lie);
    course.tiles[hole.green!.y * course.width + hole.green!.x] = "green";
    for (let y = 0; y < course.height; y++) {
      course.elevations.fill(1, y * course.width + 7, y * course.width + 10);
    }
    const golfer = capabilities();
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities: golfer, modernShotModel: true });
    const args = { snapshot, capabilities: golfer, holeId: hole.id!, from, lie, shotNumber: 1 };
    const first = resolveLiveShot({ ...args, seed: 731345, intent: {
      id: "rough-bank", kind: "safe", from, target: hole.green!, club: "Sand Wedge", power: .8,
      technique: "punch", flightProfile: "low", expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [],
    } });
    expect(first.sharedOutcome?.collision.kind).toBe("terrain");
    const next = { ...args, from: first.rest, lie: first.lieAfter, shotNumber: 2 };
    const intent = followUpIntent({ ...next, course, hole, personality, recentOutcomes: [first] });
    expect(intent.id).toContain("-escape-");
    const samples = Array.from({ length: 16 }, (_, seed) => resolveLiveShot({ ...next, intent, seed: 9020 + seed }));
    expect(samples.every(outcome => outcome.penaltyStrokes === 0
      && outcome.sharedOutcome?.collision.kind === "none"
      && Math.hypot(outcome.rest.x - first.rest.x, outcome.rest.y - first.rest.y) > .4)).toBe(true);
  });

});

it("changes the launch line when relief returns a tree strike to the tee", () => {
  const course = recoveryCourse([{ type: "tree", x: 9, y: 12 }]);
  course.yardsPerTile = 3;
  const from = { x: 6, y: 12 };
  const hole = course.holes[0];
  hole.tee = from;
  course.tiles[12 * course.width + 6] = "tee";
  const golfer = capabilities();
  const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities: golfer, modernShotModel: true });
  const args = { snapshot, capabilities: golfer, holeId: hole.id!, from, lie: "tee", shotNumber: 1 };
  const hit = resolveLiveShot({ ...args, seed: 731345, intent: {
    id: "drive", kind: "safe", from, target: hole.green!, club: "5 Iron", power: .8, technique: "normal",
    flightProfile: "low", expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [],
  } });
  expect(hit.sharedOutcome?.collision.kind).toBe("obstacle");
  // Keep the measured contact but supply the post-relief lie to the planner.
  const intent = followUpIntent({ ...args, course, hole, personality, obstacleRecoveryContext: true,
    recentOutcomes: [{ from, rest: from, sharedOutcome: hit.sharedOutcome }] });
  expect(intent.id).toContain("-escape-");
  const next = resolveLiveShot({ ...args, shotNumber: 2, intent, seed: intent.previewSeed! });
  expect(next.sharedOutcome?.collision.kind).toBe("none");
  expect(next.penaltyStrokes).toBe(0);
  expect(next.rest.x).toBeLessThan(from.x);
});

describe("exposed greenside bunker recovery", () => {
  it.each([{ x: -.15, y: .53 }, { x: .33, y: -.23 }])("lands a short sand recovery inside the exposed corner from %j", offset => {
    const course = recoveryCourse([]);
    course.yardsPerTile = 3;
    course.tiles.fill("sand");
    const hole = course.holes[0], pin = hole.green!;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) course.tiles[(pin.y + dy) * course.width + pin.x + dx] = "green";
    const golfer = capabilities();
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", capabilities: golfer, modernShotModel: true });
    const from = { x: pin.x + offset.x, y: pin.y + offset.y };
    const intent = followUpIntent({ course, hole, snapshot, capabilities: golfer, personality, from, lie: "sand", shotNumber: 6,
      recentOutcomes: [{ from: { x: pin.x + .3, y: pin.y - .2 }, rest: from }, { from, rest: from }] });
    expect(intent.id).toContain("-chip");
    const args = { snapshot, capabilities: golfer, holeId: hole.id!, from, lie: "sand", shotNumber: 6, intent };
    const samples = Array.from({ length: 32 }, (_, index) => resolveLiveShot({ ...args, seed: 9000 + index }));
    expect(samples.every(sample => sample.penaltyStrokes === 0)).toBe(true);
    expect(samples.filter(sample => sample.holed || sample.lieAfter === "green").length).toBeGreaterThanOrEqual(28);
    expect(resolveLiveShot({ ...args, seed: intent.previewSeed! }).rest).toEqual(intent.previewRest);
  });
});

it("advances beyond a reached layup and keeps a useful later waypoint", () => {
  const course = recoveryCourse([]);
  const hole = { ...course.holes[0], waypoints: [{ x: 17, y: 12 }, { x: 27, y: 12 }] };
  const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", modernShotModel: true });
  for (const x of [16, 17, 18]) {
    const next = followUpIntent({ course, hole, from: { x, y: 12 }, lie: "fairway", capabilities: capabilities(),
      personality, shotNumber: 2, snapshot });
    expect(next.target.x).toBeCloseTo(27, 0);
  }
  expect(hole.waypoints[0].x).toBe(17);
});
