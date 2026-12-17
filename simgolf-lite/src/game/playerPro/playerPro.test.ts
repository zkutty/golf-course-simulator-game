import { normalizeLivingClub } from "../livingClub/livingClub";
import { partnerCard } from "./practicePartner";
import { startArchitectureTestPlayerRound } from "../competition/equipmentMentor";
import { settleRound } from "./playerProRoundLifecycle";
import type { GameState } from "../gameState";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Course, Terrain, World } from "../models/types";
import { DEFAULT_WORLD } from "../models/defaults";
import type { TournamentEvent } from "../tournaments/types";
import {
  activatePlayerChallenge,
  autoFinishPlayerRound,
  availablePlayerClubs,
  caddieShotGuidance,
  caddieRecommendation,
  commitPlayerShot,
  concedePlayerRound,
  createDefaultPlayerPro,
  createPlayerChallenge,
  finishPlayerShot,
  normalizePlayerPro,
  previewPlayableShot,
  resolvePlayableShot,
  startPlayableRound as startCurrentPlayableRound,
} from "./playerPro";
import { playerTournamentEligibility } from "../tournaments/tournamentLifecycle";
import { settlePlayerRound } from "./playerProSettlement";
import { completePlayerTraining, playerTechniqueCatalog, playerTrainingOptions } from "./playerProPanelAuthority";
import { normalizeLoadedSaveResult } from "../../utils/save";
import { starterPropertyCourse } from "../property/property";
import { createRenderPerfCourse } from "../testing/referenceCourse";
import {
  __resetSaveStoreForTests,
  autosave,
  exportSlot,
  importSave,
  loadSlot,
  loadSlotResult,
} from "../../utils/saveStore";
import {
  createGreenProgram,
  greenGeometryVersion,
  normalizeGreenLocalState,
  normalizeGreenSurfaceV1,
} from "../greens/greenSurface";
import { calculateShotEffects } from "../rules/shotEffects";
import { confidenceDispersionMultiplier } from "./confidence";
import { resolveBivariateDispersion } from "../rules/dispersionModel";

/** M36 compatibility fixtures retain their historical distance/style authority. */
function startPlayableRound(args: Parameters<typeof startCurrentPlayableRound>[0]): ReturnType<typeof startCurrentPlayableRound> {
  const result = startCurrentPlayableRound(args);
  if (!result.ok) return result;
  const { shotModel: _shotModel, distanceProfile: _distanceProfile, ...legacyCourse } = result.round.course;
  return { ...result, round: { ...result.round, course: legacyCourse } };
}

function threeHoleCourse(): Course {
  const width = 64;
  const height = 32;
  const tiles = new Array<Terrain>(width * height).fill("rough");
  const holes: Course["holes"] = [];
  for (let index = 0; index < 3; index++) {
    const y = 7 + index * 8;
    const tee = { x: 5, y };
    const green = { x: 35 + index * 5, y };
    for (let yy = y - 2; yy <= y + 2; yy++) for (let x = tee.x; x <= green.x; x++) {
      tiles[yy * width + x] = "fairway";
    }
    tiles[tee.y * width + tee.x] = "tee";
    for (let yy = y - 1; yy <= y + 1; yy++) for (let x = green.x - 1; x <= green.x + 1; x++) {
      tiles[yy * width + x] = "green";
    }
    holes.push({
      id: `hole-${index + 1}`,
      name: `Slice ${index + 1}`,
      tee,
      green,
      teeBoxes: { member: tee },
      pinPositions: { A: green },
      parMode: "MANUAL",
      parManual: index === 0 ? 4 : 5,
      parByTee: { member: { mode: "MANUAL", par: index === 0 ? 4 : 5 } },
    });
  }
  // A broad deterministic hazard beside the first fairway.
  for (let y = 2; y <= 12; y++) for (let x = 20; x <= 28; x++) tiles[y * width + x] = "water";
  // Preserve a safe lower edge route through the hazard fixture.
  for (let x = 20; x <= 28; x++) tiles[10 * width + x] = "fairway";
  return {
    width,
    height,
    tiles,
    elevations: new Array(width * height).fill(0),
    holes,
    layouts: [{
      id: "slice",
      name: "Three-Hole Slice",
      draftHoleIds: holes.map((hole) => hole.id!),
      publishedHoleIds: holes.map((hole) => hole.id!),
      roundLength: 9,
      state: "open",
      greenFee: 0,
      legacyPartial: true,
    }],
    activeCourseId: "slice",
    activePinRotation: "A",
    obstacles: [],
    buildings: [],
    yardsPerTile: 10,
    name: "Three-Hole Slice",
    baseGreenFee: 0,
    condition: 1,
    theme: "parkland",
  };
}

function world(): World {
  return {
    ...DEFAULT_WORLD,
    runSeed: 360037,
    cash: 10_000,
    playerPro: createDefaultPlayerPro({ seed: 360037, name: "Casey Fairway" }),
  };
}

function certifiedCourse(holeCount: 9 | 18): Course {
  const base = createRenderPerfCourse("parkland");
  const holes = base.holes.slice(0, holeCount).map((hole, index) => ({
    ...hole,
    id: `cert-hole-${index + 1}`,
    teeBoxes: { member: hole.tee },
    pinPositions: { A: hole.green },
    parByTee: { member: { mode: "MANUAL" as const, par: hole.parManual ?? 5 } },
  }));
  const ids = holes.map((hole) => hole.id);
  return {
    ...base,
    holes,
    layouts: [{
      id: `cert-${holeCount}`,
      name: `${holeCount}-Hole Certification`,
      draftHoleIds: ids,
      publishedHoleIds: ids,
      roundLength: holeCount,
      state: "open",
      greenFee: 0,
    }],
    activeCourseId: `cert-${holeCount}`,
    activePinRotation: "A",
  };
}

function started() {
  const course = threeHoleCourse();
  const currentWorld = world();
  const result = startPlayableRound({ course, world: currentWorld, layoutId: "slice", teeSet: "member", pinRotation: "A" });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  return { course, world: currentWorld, career: currentWorld.playerPro!, round: result.round };
}

describe("M36 deterministic Player Pro play", () => {
  it("freezes bivariate authority and records its one-pass factor ledger", () => {
    const { career, round } = started();
    expect(round.course.dispersionSnapshot).toEqual({ version: 1, mode: "bivariate_v1", modelVersion: 1 });
    const snapshot = {
      ...round.course,
      obstacles: [{ type: "tree", x: round.ball.x + 1, y: round.ball.y }],
      weather: {
        ...round.course.weather!,
        dispersionMultiplier: 1.18,
        environment: { version: 1 as const, mode: "directional" as const, speedMph: 20, bearingDegrees: 180 },
      },
    };
    const selection = { club: "7 Iron", aim: { x: 34, y: 10 }, power: .86, technique: "normal" as const, flightProfile: "low" as const };
    const confidenceSnapshot = { version: 1 as const, current: 20, reason: "round_feedback" as const, trend: "falling" as const, lastUpdatedAbsoluteDay: 3 };
    const performanceLoadout = {
      version: 1 as const, frozenWeek: 1, frozenDay: 0, itemIds: ["ledger-dispersion"],
      modifiers: [{ channel: "dispersion" as const, multiplier: 1.1, sourceKind: "equipment" as const, sourceId: "ledger-dispersion" }],
    };
    const trace = resolvePlayableShot({
      snapshot, holeId: "hole-1", shotNumber: 1, from: round.ball, lie: "rough", skills: career.skills,
      selection, confidenceSnapshot, performanceLoadout, seed: 29_311,
    });
    const applied = trace.sharedOutcome?.appliedDispersion;
    expect(applied).toBeDefined();
    if (!applied) throw new Error("missing bivariate evidence");
    const effects = calculateShotEffects({
      clubId: "seven_iron", lie: "rough", recoverySkill: career.skills.recovery, technique: "normal", flightProfile: "low",
    });
    expect(effects.ok).toBe(true);
    if (!effects.ok) throw new Error("missing shot effects");
    // lie/flight/technique are in effects once; weather, confidence,
    // obstruction, and performance are then each applied once. Skill is
    // evidence/model-only, never a second scalar base multiplier.
    expect(applied.effectiveDispersionTiles).toBeCloseTo(
      effects.value.dispersionTiles * 1.18 * confidenceDispersionMultiplier(confidenceSnapshot) * 1.55 * 1.1,
      9,
    );
    expect(applied.accuracy).toBe(career.skills.irons);
    expect(applied.consistency).toBe(career.skills.irons);
    expect(applied.appliedWindLateralTiles).toBe(trace.sharedOutcome?.appliedWind?.lateralCenterlineTiles);
    const reconstructed = resolveBivariateDispersion({
      clubId: applied.clubId,
      effectiveDispersionTiles: applied.effectiveDispersionTiles,
      accuracy: applied.accuracy,
      consistency: applied.consistency,
      centerlineLongitudinalTiles: applied.centerlineLongitudinalTiles,
      centerlineLateralTiles: applied.centerlineLateralInputTiles,
      appliedWind: trace.sharedOutcome?.appliedWind,
    });
    expect(reconstructed.ok && reconstructed.value.centerline).toEqual({
      longitudinalTiles: applied.centerlineLongitudinalTiles,
      lateralTiles: applied.centerlineLateralTiles,
    });
    expect(createHash("sha256").update(JSON.stringify(trace)).digest("hex")).toBe("7ce84cb972a3aa6790c2c79239aac7af2c316fd64c66f0798048963b4853439c");
  });

  it("round-trips a bivariate active round while missing and malformed carriers diverge safely", () => {
    const { career, round } = started();
    const selection = { club: "Driver", aim: { x: 34, y: 10 }, power: .86, technique: "normal" as const };
    const preview = previewPlayableShot(round, career.skills, selection);
    const committed = commitPlayerShot(round, career.skills, selection);
    expect(preview.sharedOutcome).toEqual(committed.pendingShot?.sharedOutcome);
    const original = resolvePlayableShot({ snapshot: round.course, holeId: "hole-1", shotNumber: 1, from: round.ball, lie: round.lie, skills: career.skills, selection, seed: 7_711 });
    const restoredCareer = normalizePlayerPro(JSON.parse(JSON.stringify({ ...career, activeRound: round })), { seed: round.rngSeed });
    const restored = restoredCareer.activeRound;
    expect(restored?.course.dispersionSnapshot).toEqual(round.course.dispersionSnapshot);
    const replay = resolvePlayableShot({ snapshot: restored!.course, holeId: "hole-1", shotNumber: 1, from: restored!.ball, lie: restored!.lie, skills: restoredCareer.skills, selection, seed: 7_711 });
    expect(replay).toEqual(original);
    const missing = normalizePlayerPro({ ...career, activeRound: { ...round, course: { ...round.course, dispersionSnapshot: undefined } } }, { seed: round.rngSeed });
    expect(missing.activeRound?.course.dispersionSnapshot).toEqual({ version: 1, mode: "legacy_scalar" });
    const malformed = normalizePlayerPro({ ...career, activeRound: { ...round, course: { ...round.course, dispersionSnapshot: null } } }, { seed: round.rngSeed });
    expect(malformed.activeRound).toBeNull();
    const incoherent = structuredClone(round);
    incoherent.shots = [{ ...original, sharedOutcome: { ...original.sharedOutcome!, appliedDispersion: { ...original.sharedOutcome!.appliedDispersion!, seed: original.seed + 1 } } }];
    expect(normalizePlayerPro({ ...career, activeRound: incoherent }, { seed: round.rngSeed }).activeRound).toBeNull();
    const highBitRound = { ...round, rngSeed: -40_555, rngCursor: 0 };
    const highBitCommitted = commitPlayerShot(highBitRound, career.skills, selection);
    expect(highBitCommitted.pendingShot?.seed).toBe(-40_555);
    expect(highBitCommitted.pendingShot?.sharedOutcome?.appliedDispersion?.seed).toBe(4_294_926_741);
    const highBitReloaded = normalizePlayerPro(JSON.parse(JSON.stringify({ ...career, activeRound: highBitCommitted })), { seed: round.rngSeed });
    expect(highBitReloaded.activeRound?.pendingShot).toEqual(highBitCommitted.pendingShot);
  });

  it("freezes legacy scalar shot compatibility and directional preview/commit authority", () => {
    const { career, round } = started();
    const selection = { club: "Driver", aim: { x: 34, y: 7 }, power: 0.86, technique: "normal" as const };
    const legacyRound = {
      ...round,
      course: {
        ...round.course,
        dispersionSnapshot: undefined,
        weather: { ...round.course.weather!, environment: { version: 1 as const, mode: "legacy_scalar" as const, speedMph: round.course.weather!.windMph } },
      },
    };
    const legacyShot = resolvePlayableShot({ snapshot: legacyRound.course, holeId: "hole-1", shotNumber: 1, from: legacyRound.ball, lie: legacyRound.lie, skills: career.skills, selection, seed: 1152 });
    const legacyPreview = previewPlayableShot(legacyRound, career.skills, selection);
    expect(legacyShot.sharedOutcome?.appliedWind).toBeUndefined();
    expect(createHash("sha256").update(JSON.stringify(legacyShot)).digest("hex")).toBe("ebb1d708dbdefe1590ea6fa7a25cacc5b54cd082107c2072007bbf0dc8d8dfc4");
    expect(legacyPreview.carryYards).toBe(206.36774999999997);

    const directionalRound = (speedMph: number, bearingDegrees: number, carryMultiplier = 1) => ({
      ...round,
      course: {
        ...round.course,
        weather: { ...round.course.weather!, carryMultiplier, environment: { version: 1 as const, mode: "directional" as const, speedMph, bearingDegrees } },
      },
    });
    const shotCases = [
      ["head", directionalRound(34, 270)],
      ["calm", directionalRound(0, 0, 1.02)],
      ["tail", directionalRound(34, 90)],
      ["right", directionalRound(34, 180)],
      ["left", directionalRound(34, 0)],
    ] as const;
    const previews = new Map(shotCases.map(([name, scenario]) => [name, previewPlayableShot(scenario, career.skills, selection)]));
    expect(previews.get("head")!.carryYards).toBeLessThan(previews.get("calm")!.carryYards);
    expect(previews.get("calm")!.carryYards).toBeLessThan(previews.get("tail")!.carryYards);
    for (const [, scenario] of shotCases) {
      const preview = previewPlayableShot(scenario, career.skills, selection);
      const committed = commitPlayerShot(scenario, career.skills, selection);
      expect(preview.sharedOutcome).toEqual(committed.pendingShot?.sharedOutcome);
      expect(preview.carryYards).toBe(committed.pendingShot?.sharedOutcome?.requestedCarryYards);
    }
    expect(previews.get("right")!.sharedOutcome?.appliedWind?.crosswindMph).toBeGreaterThan(0);
    expect(previews.get("left")!.sharedOutcome?.appliedWind?.crosswindMph).toBeLessThan(0);
    expect(previews.get("right")!.sharedOutcome?.appliedWind?.lateralCenterlineTiles).toBeGreaterThan(0);
    expect(previews.get("left")!.sharedOutcome?.appliedWind?.lateralCenterlineTiles).toBeLessThan(0);
  });

  it("freezes stroke indexes, setup, par, and rating at round start", () => {
    const course = threeHoleCourse();
    course.holes[0] = { ...course.holes[0], holeIndex: 7, holeIndexSource: "manual" };
    const result = startPlayableRound({ course, world: world(), layoutId: "slice", teeSet: "member", pinRotation: "A" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.round.course.holes[0]).toMatchObject({ strokeIndex: 7, teeSet: "member", pinRotation: "A", par: 4 });
    expect(result.round.course.rating).toEqual(expect.objectContaining({ courseRating: expect.any(Number), slope: expect.any(Number) }));
    course.holes[0] = { ...course.holes[0], holeIndex: 1, parManual: 5 };
    expect(result.round.course.holes[0]).toMatchObject({ strokeIndex: 7, par: 4 });
  });

  it("automatically completes a green arrival and preserves the resolved putt count", () => {
    const { career, round } = started();
    const committed = commitPlayerShot(round, career.skills, { club: "Pitching Wedge", aim: { x: 34, y: 7 }, power: .25, technique: "normal" });
    expect(committed.pendingShot).not.toBeNull();
    if (!committed.pendingShot) throw new Error("Expected a pending shot");
    const automatic = {
      ...committed,
      pendingShot: {
        ...committed.pendingShot,
        holed: false,
        lieAfter: "green",
        greenPutting: { version: 1 as const, seed: 640, putts: 2 as const, leaveDistanceYards: 12, breakTiles: .4, pinDifficulty: .2, realizedSpeedFeet: 10, effectiveMoisture: .5, wear: .1, puttingSkill: .7, consistency: .7 },
      },
    };
    const finished = finishPlayerShot(automatic);
    expect(finished.phase).toBe("hole_complete");
    expect(finished.strokes).toBe(round.strokes + 3);
    expect(finished.scorecard[0].strokes).toBe(3);
    expect(finished.shots[0].greenPutting?.putts).toBe(2);
    const resumed = normalizePlayerPro({ ...career, activeRound: finished }, { seed: 71 });
    expect(resumed.activeRound?.shots[0].greenPutting).toEqual(finished.shots[0].greenPutting);
  });
  it("freezes canonical biome and climate compatibility evidence in active rounds", () => {
    const { round } = started();
    expect(round.course.biomeCompatibility).toMatchObject({
      version: 1,
      biome: round.course.theme,
      contentVersion: 1,
      climate: {
        phenologyRegime: "temperate-four-season",
        exposure: "moderate",
      },
    });
  });

  it("freezes directional wind for new Player Pro and tournament rounds while legacy active payloads stay scalar", () => {
    const { course, world: currentWorld, career, round } = started();
    expect(round.course.weather?.environment).toMatchObject({ version: 1, mode: "directional", speedMph: round.course.weather?.windMph });

    const completed = autoFinishPlayerRound(round, career.skills);
    const historyCareer = settlePlayerRound(career, completed).career;
    expect(historyCareer.rounds).toHaveLength(1);
    expect(historyCareer.rounds[0]?.shots.length).toBeGreaterThan(0);
    const completedHistoryJSON = JSON.stringify(historyCareer.rounds);

    const legacy = structuredClone(round);
    delete legacy.course.weather!.environment;
    const normalizedLegacy = normalizePlayerPro({ ...historyCareer, activeRound: legacy }, { seed: currentWorld.runSeed });
    expect(normalizedLegacy.activeRound?.course.weather?.environment).toEqual({ version: 1, mode: "legacy_scalar", speedMph: legacy.course.weather!.windMph });
    const malformed = structuredClone(round);
    malformed.course.weather!.environment = { version: 1, mode: "directional", speedMph: 999, bearingDegrees: 90 } as never;
    const normalizedMalformed = normalizePlayerPro({ ...historyCareer, activeRound: malformed }, { seed: currentWorld.runSeed });
    expect(normalizedMalformed.activeRound?.course.weather?.environment).toEqual({ version: 1, mode: "legacy_scalar", speedMph: malformed.course.weather!.windMph });
    expect(JSON.stringify(normalizedLegacy.rounds)).toBe(completedHistoryJSON);
    expect(JSON.stringify(normalizedMalformed.rounds)).toBe(completedHistoryJSON);

    const tournament = startPlayableRound({
      course,
      world: currentWorld,
      day: 2,
      tournamentSnapshot: {
        version: 1,
        activationId: "wind-cup",
        activatedWeek: currentWorld.week,
        activatedDay: 2,
        scoringMode: "gross-stroke",
        teamFormat: "individual",
        courseId: round.course.courseId,
        courseName: round.course.courseName,
        rating: round.course.rating!.courseRating,
        slope: round.course.rating!.slope,
        par: round.course.holes.reduce((sum, hole) => sum + hole.par, 0),
        teeSet: "member",
        pinRotation: "A",
        holes: round.course.holes.map((hole) => ({ id: hole.id, par: hole.par, strokeIndex: hole.strokeIndex ?? 0, tee: hole.tee, pin: hole.pin })),
        entrants: [],
        teams: [],
      },
    });
    expect(tournament.ok).toBe(true);
    if (tournament.ok) expect(tournament.round.course.weather?.environment).toMatchObject({ version: 1, mode: "directional" });
  });

  it("freezes fine contours, program, and local condition for the active round", () => {
    const course = threeHoleCourse();
    const target = course.holes[0].green!;
    course.greenSurface = normalizeGreenSurfaceV1({ tiles: [{
      x: target.x,
      y: target.y,
      offsets: Array.from({ length: 16 }, (_, index) => index - 8),
    }] }, course);
    course.greenProgram = createGreenProgram("championship");
    course.greenLocalState = normalizeGreenLocalState({ holes: [{
      holeId: "hole-1",
      health: 0.82,
      moisture: 0.43,
      compaction: 0.31,
      wear: 0.24,
    }] }, course);
    const result = startPlayableRound({ course, world: world(), layoutId: "slice" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const frozen = structuredClone(result.round.course.greenSnapshot!);
    expect(frozen.geometryVersion).toBe(greenGeometryVersion(course));
    expect(frozen.program.preset).toBe("championship");
    expect(frozen.localState.holes.find((hole) => hole.holeId === "hole-1")).toMatchObject({
      health: 0.82,
      moisture: 0.43,
      compaction: 0.31,
      wear: 0.24,
    });

    course.greenSurface.tiles[0].offsets[0] = 777;
    course.greenProgram.targetSpeedFeet = 6;
    course.greenLocalState.holes[0].health = 0;
    expect(result.round.course.greenSnapshot).toEqual(frozen);
  });

  it("freezes Player Pro handedness and keeps sidehill preview, commit, save, and mirrored shapes identical", () => {
    const course = threeHoleCourse();
    course.elevations = Array.from({ length: course.width * course.height }, (_, index) => -Math.floor(index / course.width));
    const baseLeftCareer = createDefaultPlayerPro({ seed: 633, handedness: "left" });
    const leftCareer = {
      ...baseLeftCareer,
      skills: { ...baseLeftCareer.skills, driving: 70 },
    };
    const leftWorld = { ...world(), playerPro: leftCareer };
    const startedLeft = startPlayableRound({ course, world: leftWorld, layoutId: "slice" });
    expect(startedLeft.ok).toBe(true);
    if (!startedLeft.ok) return;
    expect(startedLeft.round.handedness).toBe("left");

    const selection = {
      club: "Driver",
      aim: { x: 30, y: startedLeft.round.ball.y },
      power: 0.9,
      technique: "draw" as const,
    };
    const preview = previewPlayableShot(startedLeft.round, leftCareer.skills, selection);
    const committed = commitPlayerShot(startedLeft.round, leftCareer.skills, selection);
    expect(committed.pendingShot?.shotSlope).toMatchObject({
      handedness: "left",
      sidehill: "ball_above_feet",
    });
    expect(preview.sharedOutcome).toEqual(committed.pendingShot?.sharedOutcome);
    const restored = normalizePlayerPro(
      JSON.parse(JSON.stringify({ ...leftCareer, activeRound: committed })),
      { seed: 633 },
    );
    expect(restored.activeRound?.handedness).toBe("left");
    expect(restored.activeRound?.pendingShot).toEqual(committed.pendingShot);

    const snapshot = startedLeft.round.course;
    const mirroredSnapshot = {
      ...snapshot,
      elevations: snapshot.elevations.map((elevation) => -elevation),
    };
    const direct = (handedness: "right" | "left", technique: "normal" | "draw") => resolvePlayableShot({
      snapshot: handedness === "right" ? mirroredSnapshot : snapshot,
      holeId: snapshot.holes[0].id,
      shotNumber: 1,
      from: startedLeft.round.ball,
      lie: startedLeft.round.lie,
      skills: leftCareer.skills,
      selection: { ...selection, technique },
      handedness,
      seed: 633_001,
    });
    const rightNormal = direct("right", "normal");
    const rightDraw = direct("right", "draw");
    const leftNormal = direct("left", "normal");
    const leftDraw = direct("left", "draw");
    expect(rightDraw.shotSlope?.sidehill).toBe("ball_above_feet");
    expect(leftDraw.shotSlope?.sidehill).toBe("ball_above_feet");
    expect(rightDraw.landing.y).toBeLessThan(rightNormal.landing.y - 0.8);
    expect(leftDraw.landing.y).toBeGreaterThan(leftNormal.landing.y + 0.8);
  });

  it("derives caddie slope, sidehill, and risk guidance from the exact committed preview", () => {
    const course = threeHoleCourse();
    course.elevations = Array.from({ length: course.width * course.height }, (_, index) => -Math.floor(index / course.width));
    const baseCareer = createDefaultPlayerPro({ seed: 634, handedness: "left" });
    const career = { ...baseCareer, skills: { ...baseCareer.skills, driving: 70 } };
    const result = startPlayableRound({ course, world: { ...world(), playerPro: career }, layoutId: "slice" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const guidance = caddieShotGuidance(result.round, career.skills);
    expect(guidance.selection).toEqual(caddieRecommendation(result.round, career.skills));
    expect(guidance.preview).toMatchObject({ available: true, risk: expect.stringMatching(/^(low|medium|high)$/) });
    expect(guidance.shotSlope).toMatchObject({ handedness: "left", sidehill: "ball_above_feet" });
    expect(guidance.preview.shotSlope).toEqual(guidance.shotSlope);

    const committed = commitPlayerShot(result.round, career.skills, guidance.selection);
    expect(committed.pendingShot?.shotSlope).toEqual(guidance.shotSlope);
    expect(committed.pendingShot?.sharedOutcome).toEqual(guidance.preview.sharedOutcome);
  });

  it("restores active-round biome evidence through autosave and exported-file import", async () => {
    const { course, world: currentWorld, career, round } = started();
    const sourceWorld = {
      ...currentWorld,
      playerPro: { ...career, activeRound: round },
    };
    __resetSaveStoreForTests();
    const saved = await autosave({ course, world: sourceWorld });
    const text = await exportSlot(saved.id);
    expect(text).not.toBeNull();

    __resetSaveStoreForTests();
    const imported = await importSave(text!, "Active round import");
    expect(imported).not.toBeNull();
    const restored = await loadSlot(imported!.id);
    expect(restored?.world.playerPro?.activeRound?.course).toMatchObject({
      theme: round.course.theme,
      biomeCompatibility: round.course.biomeCompatibility,
      greenSnapshot: round.course.greenSnapshot,
    });
    expect(restored?.world.playerPro?.activeRound?.rngSeed).toBe(round.rngSeed);
    expect(restored?.world.playerPro?.activeRound?.rngCursor).toBe(round.rngCursor);
  });

  it("resolves identical selections and seeds byte-equivalently without replacing the target", () => {
    const { career, round } = started();
    const args = {
      snapshot: round.course,
      holeId: round.course.holes[0].id,
      shotNumber: 1,
      from: round.ball,
      lie: round.lie,
      skills: career.skills,
      selection: { club: "Driver", aim: { x: 34, y: 10 }, power: 0.86, technique: "normal" as const },
      seed: 99177,
    };
    const first = resolvePlayableShot(args);
    const second = resolvePlayableShot(args);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.aim).toEqual({ x: 34, y: 10 });
    expect(first.carryYards).toBeGreaterThan(0);
    expect(first.lieAfter).toBeTruthy();
    expect(first.evidence.some((item) => item.skill === "driving")).toBe(true);
  });

  it("forwards the frozen course obstacle context into the shared outcome", () => {
    const { career, round } = started();
    const args = {
      snapshot: round.course,
      holeId: round.course.holes[0].id,
      shotNumber: 1,
      from: round.ball,
      lie: round.lie,
      skills: career.skills,
      selection: { club: "Driver", aim: { x: 34, y: 10 }, power: 0.86, technique: "normal" as const },
      seed: 99177,
    };
    const clear = resolvePlayableShot(args);
    const obstructed = resolvePlayableShot({
      ...args,
      snapshot: {
        ...round.course,
        obstacles: [{ type: "rock", x: Math.round(clear.landing.x), y: Math.round(clear.landing.y) }],
      },
    });

    expect(obstructed.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "rock" });
    expect(obstructed.sharedOutcome?.flight.clearance[0]).toMatchObject({ obstacleType: "rock" });
  });

  it("uses one preview contract for continuous power, lie blockers, hazards, and committed shots", () => {
    const { career, round } = started();
    const low = previewPlayableShot(round, career.skills, { club: "Driver", aim: { x: 34, y: 10 }, power: 0.45, technique: "normal" });
    const high = previewPlayableShot(round, career.skills, { club: "Driver", aim: { x: 34, y: 10 }, power: 1, technique: "normal" });
    expect(low.carryYards).toBeLessThan(high.carryYards);
    expect(low.targetYards).toBe(high.targetYards);
    const committed = commitPlayerShot(round, career.skills, { club: "Driver", aim: { x: 34, y: 10 }, power: 0.86, technique: "normal" });
    expect(committed.phase).toBe("flight");
    expect(committed.pendingShot?.aim).toEqual({ x: 34, y: 10 });
    const landed = finishPlayerShot(committed);
    expect(landed.strokes).toBe(1);
    expect(landed.shots).toHaveLength(1);

    const bunkerRound = { ...round, lie: "sand", ball: { x: 15, y: 7 } };
    expect(previewPlayableShot(bunkerRound, career.skills, { club: "Driver", aim: { x: 35, y: 7 }, power: 1, technique: "normal" }).blocker).toBe("lie:sand");
    expect(previewPlayableShot(round, career.skills, { club: "Driver", aim: { x: 24, y: 5 }, power: 0.7, technique: "normal" }).expectedPenalty).toBeGreaterThan(0);

    const obstructedRound = {
      ...round,
      course: {
        ...round.course,
        obstacles: [{ type: "tree", x: round.ball.x + 1, y: round.ball.y }],
      },
    };
    const obstructed = previewPlayableShot(obstructedRound, career.skills, { club: "Driver", aim: { x: 35, y: 7 }, power: 1, technique: "normal" });
    expect(obstructed.available).toBe(true);
    expect(obstructed.risk).toBe("high");
    expect(obstructed.dispersionTiles).toBeGreaterThan(high.dispersionTiles);
    expect(commitPlayerShot(obstructedRound, career.skills, { club: "Driver", aim: { x: 35, y: 7 }, power: 1, technique: "normal" }).phase).toBe("flight");
  });

  it("plays the next stroke from free path relief while preserving the physical end of the drive", () => {
    const { career, round } = started();
    const shot = { club: "Driver", aim: { x: 34, y: 10 }, power: .86, technique: "normal" as const };
    const { width, tiles } = round.course;
    const pathRound = { ...round, course: { ...round.course, tiles: tiles.map((tile, i) =>
      i % width > 9 && tile !== "water" ? "path" : tile) } };
    const preview = previewPlayableShot(pathRound, career.skills, shot);
    const committed = commitPlayerShot(pathRound, career.skills, shot);
    const outcome = committed.pendingShot!.sharedOutcome!;
    expect(preview.sharedOutcome).toEqual(outcome);
    expect(outcome.ruling.penaltyStrokes).toBe(0);
    expect(outcome.relief.type).toBe("path_drop");
    expect(outcome.physicalRest).not.toEqual(outcome.finalPosition);
    const landed = finishPlayerShot(committed);
    expect(availablePlayerClubs("path")).toHaveLength(0);
    expect(availablePlayerClubs(landed.lie).length).toBeGreaterThan(0);
    expect(landed.lie).not.toBe("path");
    expect(previewPlayableShot(landed, career.skills, { ...shot, club: availablePlayerClubs(landed.lie)[0].name }).available).toBe(true);
  });

  it("keeps preview and execution on one deterministic flight-profile/effects contract", () => {
    const { career, round } = started();
    const selection = { club: "Driver", aim: { x: 34, y: 10 }, power: 0.86, technique: "normal" as const };
    const preview = previewPlayableShot(round, career.skills, selection);
    const committed = commitPlayerShot(round, career.skills, selection);
    expect(preview.flightProfile).toBe("standard");
    expect(committed.pendingShot?.flightProfile).toBe("standard");
    expect(committed.pendingShot?.sharedOutcome?.requestedCarryYards).toBeCloseTo(preview.carryYards, 5);
    expect(committed.pendingShot?.sharedOutcome?.ruling).toMatchObject({ status: "in_play", penaltyStrokes: 0 });
    expect(preview.sharedOutcome).toEqual(committed.pendingShot?.sharedOutcome);
    expect(preview.greenRollout).toEqual(committed.pendingShot?.greenRollout);
    expect(preview.sharedOutcome).toMatchObject({
      lieEffect: { sourceLie: "tee", effectiveLie: "tee" },
      flight: { profile: "standard", apexHeightYards: expect.any(Number), clearance: expect.any(Array) },
      collision: { kind: expect.stringMatching(/^(none|terrain|obstacle)$/) },
      ruling: { status: expect.stringMatching(/^(in_play|holed|penalty)$/) },
      relief: { type: expect.any(String) },
      finalPosition: expect.any(Object),
    });

    const punch = previewPlayableShot(round, { ...career.skills, recovery: 70 }, {
      club: "Driver", aim: { x: 34, y: 10 }, power: 0.86, technique: "punch",
    });
    expect(punch.flightProfile).toBe("low");
    const blockedPunch = previewPlayableShot(round, { ...career.skills, recovery: 70 }, {
      club: "Driver", aim: { x: 34, y: 10 }, power: 0.86, technique: "punch", flightProfile: "high",
    });
    expect(blockedPunch).toMatchObject({ available: false, blocker: "technique_requires_low_flight", sharedOutcome: null });
    const flop = previewPlayableShot(round, { ...career.skills, shortGame: 70 }, {
      club: "Pitching Wedge", aim: { x: 34, y: 10 }, power: 0.7, technique: "flop",
    });
    expect(flop.flightProfile).toBe("high");
    const blockedFlop = previewPlayableShot(round, { ...career.skills, shortGame: 70 }, {
      club: "Pitching Wedge", aim: { x: 34, y: 10 }, power: 0.7, technique: "flop", flightProfile: "low",
    });
    expect(blockedFlop).toMatchObject({ available: false, blocker: "technique_requires_high_flight", sharedOutcome: null });
  });

  it("snapshots routing, resumes through schema v14, and drops only malformed optional rounds", () => {
    const { course, world: currentWorld, career, round } = started();
    const original = JSON.stringify(round.course);
    course.tiles.fill("water");
    course.holes.reverse();
    expect(JSON.stringify(round.course)).toBe(original);

    const save = normalizeLoadedSaveResult({
      schemaVersion: 14,
      savedAt: 1,
      course: threeHoleCourse(),
      world: { ...currentWorld, playerPro: { ...career, activeRound: round } },
    });
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    expect(save.payload.world.playerPro?.identity.id).toBe(career.identity.id);
    expect(JSON.stringify(save.payload.world.playerPro?.activeRound)).toBe(JSON.stringify(round));

    const malformed = normalizeLoadedSaveResult({
      schemaVersion: 14,
      savedAt: 1,
      course: threeHoleCourse(),
      world: { ...currentWorld, playerPro: { ...career, activeRound: { version: 99, id: "future" } } },
    });
    expect(malformed.ok).toBe(true);
    if (malformed.ok) {
      expect(malformed.payload.world.playerPro?.identity.id).toBe(career.identity.id);
      expect(malformed.payload.world.playerPro?.activeRound).toBeNull();
    }

    const committed = commitPlayerShot(round, career.skills, {
      club: "Driver",
      aim: { x: 34, y: 10 },
      power: 0.86,
      technique: "normal",
    });
    const hostileOutcome = {
      ...committed,
      pendingShot: committed.pendingShot && {
        ...committed.pendingShot,
        sharedOutcome: committed.pendingShot.sharedOutcome && {
          ...committed.pendingShot.sharedOutcome,
          flight: {
            ...committed.pendingShot.sharedOutcome.flight,
            apexHeightYards: Number.NaN,
          },
        },
      },
    };
    const historicalRound = {
      id: "historical",
      kind: "casual" as const,
      courseId: "course-primary",
      courseName: "History",
      week: 1,
      strokes: 4,
      penalties: 0,
      par: 4,
      scoreToPar: 0,
      result: "complete" as const,
      earnings: 0,
      scorecard: [],
      shots: [{ id: "legacy-history", seed: 9 }],
      evidence: [],
      skillGains: {},
    };
    const hostileNormalized = normalizePlayerPro({
      ...career,
      activeRound: hostileOutcome,
      rounds: [historicalRound],
    }, { seed: 1 });
    expect(hostileNormalized.activeRound).toBeNull();
    expect(hostileNormalized.rounds[0].shots).toEqual(historicalRound.shots);

    expect(normalizePlayerPro({
      ...career,
      activeRound: { ...round, course: { ...round.course, holes: "hostile" } },
    }, { seed: 1 }).activeRound).toBeNull();
  });

  it("auto-finishes with the same shot resolver and settles progression exactly once", () => {
    const { career, round } = started();
    const completed = autoFinishPlayerRound(round, career.skills);
    expect(completed.phase).toBe("round_complete");
    expect(completed.scorecard.every((hole) => hole.complete)).toBe(true);
    expect(completed.shots.length).toBeGreaterThan(completed.scorecard.length);
    const settled = settlePlayerRound(career, completed);
    expect(settled.round?.evidence.length).toBeGreaterThan(0);
    expect(settled.career.rounds).toHaveLength(1);
    expect(settled.career.careerPoints).toBeGreaterThan(0);
    const duplicate = settlePlayerRound(settled.career, completed);
    expect(duplicate.round).toBeNull();
    expect(duplicate.cashDelta).toBe(0);
    expect(duplicate.career.rounds).toHaveLength(1);
  });

  it("uses one frozen elevation adjustment for Player Pro preview and committed physical carry", () => {
    const { career, round } = started();
    const selection = { club: "Driver", aim: { x: 60, y: round.ball.y }, power: 0.9, technique: "normal" as const };
    const variant = (rise: number) => {
      const elevations = round.course.elevations.slice();
      if (rise > 0) elevations[Math.round(selection.aim.y) * round.course.width + Math.round(selection.aim.x)] = rise;
      if (rise < 0) elevations[Math.round(round.ball.y) * round.course.width + Math.round(round.ball.x)] = -rise;
      return { ...round.course, elevations };
    };
    const args = {
      holeId: round.course.holes[0].id,
      shotNumber: 1,
      from: round.ball,
      lie: round.lie,
      skills: career.skills,
      selection,
      seed: 632_001,
    };
    const uphill = resolvePlayableShot({ ...args, snapshot: variant(8) });
    const flat = resolvePlayableShot({ ...args, snapshot: variant(0) });
    const downhill = resolvePlayableShot({ ...args, snapshot: variant(-8) });

    expect(uphill.shotSlope).toMatchObject({ targetElevationDelta: 8, playsLikeDistanceYards: 570 });
    expect(flat.shotSlope).toMatchObject({ targetElevationDelta: 0, playsLikeDistanceYards: 550 });
    expect(downhill.shotSlope).toMatchObject({ targetElevationDelta: -8, playsLikeDistanceYards: 530 });
    expect(uphill.landing.x).toBeCloseTo(flat.landing.x - 2, 3);
    expect(downhill.landing.x).toBeCloseTo(flat.landing.x + 2, 3);
    expect(uphill.carryYards).toBeLessThan(flat.carryYards);
    expect(flat.carryYards).toBeLessThan(downhill.carryYards);
    expect(uphill.sharedOutcome?.requestedCarryYards).toBe(flat.sharedOutcome?.requestedCarryYards);
    expect(downhill.sharedOutcome?.requestedCarryYards).toBe(flat.sharedOutcome?.requestedCarryYards);
    expect(uphill.sharedOutcome?.effectiveCarryYards).not.toBe(uphill.sharedOutcome?.requestedCarryYards);

    const uphillRound = { ...round, course: variant(8) };
    const preview = previewPlayableShot(uphillRound, career.skills, selection);
    const committed = commitPlayerShot(uphillRound, career.skills, selection);
    expect(preview.targetYards).toBe(570);
    expect(preview.sharedOutcome).toEqual(committed.pendingShot?.sharedOutcome);
    expect(committed.pendingShot?.shotSlope).toEqual(uphill.shotSlope);
  });

  it("uses plays-like distance for caddie club/power and autoplay selection", () => {
    const { career, round } = started();
    const ball = { x: 18, y: round.ball.y };
    const pin = round.course.holes[0].pin;
    const variant = (rise: number) => {
      const elevations = round.course.elevations.slice();
      if (rise > 0) elevations[pin.y * round.course.width + pin.x] = rise;
      if (rise < 0) elevations[ball.y * round.course.width + ball.x] = -rise;
      return { ...round, ball, lie: "fairway", course: { ...round.course, elevations } };
    };
    const downhillRound = variant(-12);
    const flatRound = variant(0);
    const uphillRound = variant(12);
    const downhill = caddieRecommendation(downhillRound, career.skills);
    const flat = caddieRecommendation(flatRound, career.skills);
    const uphill = caddieRecommendation(uphillRound, career.skills);
    const nominal = new Map([
      ["Driver", 270], ["3 Wood", 235], ["5 Iron", 185], ["7 Iron", 155],
      ["Pitching Wedge", 115], ["Sand Wedge", 78], ["Chip", 38], ["Putter", 28],
    ]);

    expect(nominal.get(uphill.club)).toBeGreaterThan(nominal.get(flat.club)!);
    expect(nominal.get(flat.club)).toBeGreaterThan(nominal.get(downhill.club)!);
    expect(new Set([
      `${downhill.club}:${downhill.power}`,
      `${flat.club}:${flat.power}`,
      `${uphill.club}:${uphill.power}`,
    ]).size).toBe(3);
    expect(uphill.power).not.toBe(downhill.power);

    const completed = autoFinishPlayerRound(uphillRound, career.skills);
    expect(completed.shots[0]).toMatchObject({
      club: uphill.club,
      power: uphill.power,
      aim: uphill.aim,
    });
  });

  it.each([9, 18] as const)("completes and resumes the %i-hole certification route without duplicated settlement", (holeCount) => {
    const course = certifiedCourse(holeCount);
    const currentWorld = world();
    const startedRound = startPlayableRound({
      course,
      world: currentWorld,
      layoutId: `cert-${holeCount}`,
      teeSet: "member",
      pinRotation: "A",
    });
    expect(startedRound.ok).toBe(true);
    if (!startedRound.ok) return;
    const completed = autoFinishPlayerRound(startedRound.round, currentWorld.playerPro!.skills);
    expect(completed.phase).toBe("round_complete");
    expect(completed.scorecard).toHaveLength(holeCount);
    expect(completed.scorecard.every((hole) => hole.complete)).toBe(true);
    expect(new Set(completed.shots.map((shot) => shot.id)).size).toBe(completed.shots.length);
    const settlement = settlePlayerRound(currentWorld.playerPro!, completed);
    expect(settlement.career.rounds).toHaveLength(1);
    const saved = normalizeLoadedSaveResult({
      schemaVersion: 14,
      savedAt: 1,
      course,
      world: { ...currentWorld, playerPro: settlement.career },
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.payload.world.playerPro?.rounds[0]?.scorecard).toHaveLength(holeCount);
    expect(settlePlayerRound(saved.payload.world.playerPro!, completed).round).toBeNull();
  });
});

describe("M37 growth, training, matches, and tournaments", () => {
  it("shows exact technique gates and unlocks shapes only from earned skills", () => {
    const career = createDefaultPlayerPro({ seed: 1 });
    const locked = playerTechniqueCatalog(career.skills);
    expect(locked.find((item) => item.technique === "flop")).toMatchObject({ unlocked: false, requirement: "shortGame:55" });
    const skilled = { ...career, skills: { ...career.skills, driving: 60, irons: 70, shortGame: 70, recovery: 60 } };
    expect(playerTechniqueCatalog(skilled.skills).every((item) => item.unlocked)).toBe(true);
  });

  it("requires an open facility and coach, consumes cash, caps sessions, and awards bounded evidence", () => {
    const course = { ...threeHoleCourse(), property: starterPropertyCourse() };
    course.property!.assets.push({
      id: "range",
      kind: "driving_range",
      name: "Learning Range",
      category: "practice",
      tier: 1,
      x: 2,
      y: 2,
      width: 12,
      height: 5,
      capacity: 20,
      condition: 1,
      price: 20,
      enabled: true,
      openHour: 7,
      closeHour: 20,
    });
    const currentWorld = world();
    let options = playerTrainingOptions(course, currentWorld, 0, 600);
    expect(options.every((option) => option.blocker === "coach")).toBe(true);
    currentWorld.staffRoster = [{ id: "coach", name: "Morgan", role: "club_pro", shiftStart: 0, shiftEnd: 840, weeklyWage: 500 }];
    options = playerTrainingOptions(course, currentWorld, 0, 600);
    const driving = options.find((option) => option.skill === "driving")!;
    expect(driving.available).toBe(true);
    const first = completePlayerTraining(currentWorld.playerPro!, currentWorld, driving, 0);
    expect(first.cost).toBeGreaterThan(0);
    expect(first.career.training).toHaveLength(1);
    expect(first.career.skillXp.driving).toBe(4);
    expect(first.career.confidence).toMatchObject({ current: 56, reason: "practice", trend: "rising" });
    const trainedWorld = { ...currentWorld, playerPro: first.career };
    const secondOption = playerTrainingOptions(course, trainedWorld, 0, 600).find((option) => option.skill === "irons")!;
    const second = completePlayerTraining(first.career, trainedWorld, secondOption, 0);
    const cappedWorld = { ...trainedWorld, playerPro: second.career };
    expect(playerTrainingOptions(course, cappedWorld, 0, 600).every((option) => option.blocker === "daily_cap")).toBe(true);
  });

  it("freezes confidence for a round and restores it without changing the future state", () => {
    const currentWorld = world();
    const career = { ...currentWorld.playerPro!, confidence: { ...currentWorld.playerPro!.confidence, current: 80, lastUpdatedAbsoluteDay: 0 } };
    const started = startPlayableRound({ course: threeHoleCourse(), world: { ...currentWorld, playerPro: career }, layoutId: "slice", day: 1 });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    // 80 decays toward neutral once before the immutable round snapshot is made.
    expect(started.round.confidenceSnapshot).toMatchObject({ current: 74, reason: "daily_decay" });
    const restored = normalizePlayerPro({ ...career, activeRound: started.round }, { seed: currentWorld.runSeed });
    expect(restored.activeRound?.confidenceSnapshot).toEqual(started.round.confidenceSnapshot);
    expect(restored.confidence.current).toBe(80);
  });

  it("settles friendly/wager matches and tournament prizes atomically", () => {
    const { course, world: currentWorld, career, round } = started();
    const opponent = { id: "regular-1", name: "Jamie Park", skill: 0.45, relationship: 10 };
    const challenge = createPlayerChallenge(career, opponent, "wager", 100);
    const matchRound = {
      ...round,
      kind: "wager" as const,
      opponent: { id: opponent.id, name: opponent.name, skill: opponent.skill, relationshipDelta: 0, wager: 100, projectedStrokes: 999 },
    };
    const completedMatch = autoFinishPlayerRound(matchRound, challenge.career.skills);
    const activeCareer = activatePlayerChallenge(challenge.career, challenge.challenge.id, completedMatch.id);
    const matchSettlement = settlePlayerRound(activeCareer, completedMatch);
    expect(matchSettlement.cashDelta).toBe(100);
    expect(matchSettlement.career.challenges[0]).toMatchObject({ status: "complete", result: "won", settled: true });
    expect(settlePlayerRound(matchSettlement.career, completedMatch).cashDelta).toBe(0);

    const event: TournamentEvent = {
      id: "event-1",
      name: "Slice Open",
      tier: "local",
      courseId: "slice",
      scheduledWeek: 1,
      scheduledDay: 0,
      status: "scheduled",
      bookingCost: 0,
      revenueAward: 6_000,
      reputationAward: 2,
      field: [
        { id: "a", name: "A", archetype: "casual", skill: 0.2 },
        { id: "b", name: "B", archetype: "casual", skill: 0.25 },
      ],
      teeSet: "member",
      pinRotation: "A",
    };
    expect(playerTournamentEligibility(career, event).eligible).toBe(true);
    const registered = { ...career, tournaments: [{ id: `pro-event-${event.id}`, eventId: event.id, name: event.name, tier: event.tier, status: "registered" as const }] };
    expect(registered.tournaments[0].status).toBe("registered");
    const tournamentRound = autoFinishPlayerRound({ ...round, kind: "tournament", tournamentId: event.id, tournamentName: event.name }, registered.skills);
    const tournamentSettlement = settlePlayerRound(registered, tournamentRound, event);
    expect(tournamentSettlement.career.tournaments[0]).toMatchObject({ status: "complete", settled: true });
    expect(tournamentSettlement.tournamentEvent).toMatchObject({
      status: "completed",
      field: expect.arrayContaining([expect.objectContaining({ id: career.identity.id, name: career.identity.name, archetype: "pro" })]),
      results: expect.arrayContaining([expect.objectContaining({ entrantId: career.identity.id, name: career.identity.name, finished: true })]),
    });
    expect(tournamentSettlement.tournamentEvent?.winnerName).toBe(tournamentSettlement.tournamentEvent?.results?.[0]?.name);
    expect(tournamentSettlement.cashDelta).toBeGreaterThanOrEqual(0);
    expect(tournamentSettlement.career.settlementLedger).toContain(`round:${tournamentRound.id}`);
    expect(currentWorld.cash).toBe(10_000);
    expect(course.layouts?.[0].publishedHoleIds).toHaveLength(3);
  });

  it("normalizes one stable neutral identity for every legacy game", () => {
    const legacy = normalizePlayerPro(null, { seed: 77 });
    const again = normalizePlayerPro(null, { seed: 77 });
    expect(legacy.identity).toEqual(again.identity);
    expect(legacy.identity.id).toBe("player-pro-77");
    expect(Object.values(legacy.skills).every((value) => value >= 40 && value <= 44)).toBe(true);
  });
});

describe("One-hole practice", () => {
  const play = (course: Course, current: World) => {
    const result = startArchitectureTestPlayerRound({ course, world: current,
      layoutId: "slice", holeId: "hole-2", teeSet: "member", pinRotation: "A", day: 0 });
    if (!result.ok) throw new Error(result.reason);
    return result;
  };
  function pairedPractice(id = "regular-a") {
    const course = threeHoleCourse();
    const hole = course.holes[1];
    hole.teeBoxes!.forward = { x: 12, y: 15 };
    hole.pinPositions!.B = { x: 40, y: 16 };
    const livingClub = normalizeLivingClub({ regulars: [{ id, name: "Jamie Park", skill: .66 }] });
    const current = { ...world(), livingClub };
    const result = startArchitectureTestPlayerRound({ course, world: current, layoutId: "slice",
      holeId: "hole-2", teeSet: "forward", pinRotation: "B", day: 0, partnerId: id });
    if (!result.ok) throw new Error(result.reason);
    return { ...result, course, round: result.career.activeRound! };
  }

  it("gives a regular a separate turn, retained putts and score without posting either card", () => {
    const { round, career, course, world: current } = pairedPractice();
    const human = commitPlayerShot(round, career.skills, caddieRecommendation(round, career.skills));
    const turn = finishPlayerShot(human);
    expect(turn.practicePartner).toMatchObject({ status: "playing", shots: [] });
    expect(turn.pendingShot?.from).toEqual({ x: 12, y: 15 });
    expect(turn.pendingShot?.id).not.toBe(human.pendingShot?.id);
    expect(turn.pendingShot?.seed).not.toBe(human.pendingShot?.seed);
    expect(turn.shots).toEqual([human.pendingShot]);
    const resume = normalizePlayerPro(JSON.parse(JSON.stringify({ ...career, activeRound: {
      ...turn, shotPresentation: { ...turn.shotPresentation, progress: .4 },
    } })), { seed: current.runSeed });
    expect(resume.activeRound?.shotPresentation?.progress).toBe(.4);
    const finished = autoFinishPlayerRound(resume.activeRound!, resume.skills);
    const solo = autoFinishPlayerRound({ ...round, opponent: undefined, practicePartner: undefined }, career.skills);
    expect(finished.phase).toBe("round_complete");
    expect(finished.shots).toEqual(solo.shots);
    expect(finished.scorecard).toEqual(solo.scorecard);
    expect(finished.rngCursor).toBe(solo.rngCursor);
    const partner = finished.practicePartner!;
    expect(partner.status).toBe("holed");
    expect(partner.shots).toEqual(autoFinishPlayerRound(round, career.skills).practicePartner?.shots);
    expect(partner.shots.every(shot => shot.holeId === "hole-2" && !!shot.sharedOutcome?.motion)).toBe(true);
    expect(partner.shots.at(-1)?.greenPutting?.cup).toEqual({ x: 40, y: 16 });
    expect(partner.shots.at(-1)?.greenPutting?.strokes?.at(-1)?.events.at(-1)?.kind).toBe("hole_out");
    const card = partnerCard(partner.shots);
    expect(card.total).toBe(partner.shots.length + card.penalties + card.putts);
    const settled = settleRound({ course, world: { ...current, playerPro: { ...career, activeRound: finished } } } as GameState, finished, 0)!;
    expect(settled.cash).toBe(current.cash);
    expect(settled.playerPro?.rounds).toHaveLength(0);
    expect(settled.playerPro?.handicapProfile).toEqual(career.handicapProfile);
    expect(settled.playerPro?.skillXp).toEqual(career.skillXp);
    expect(settled.playerPro?.challenges).toEqual(career.challenges);
  });

  it("autosaves both sides of a partner handoff and resumes the same individual putts", async () => {
    const { round, career, course, world: current } = pairedPractice();
    const restore = async (activeRound: typeof round) => {
      __resetSaveStoreForTests();
      const slot = await autosave({ course, world: { ...current, playerPro: { ...career, activeRound } } });
      const durable = await loadSlotResult(slot.id);
      if (!durable.ok) throw new Error(durable.error.message);
      const resumed = durable.payload.world.playerPro?.activeRound;
      expect(resumed?.practicePartner).toEqual(activeRound.practicePartner);
      expect(resumed?.pendingShot).toEqual(activeRound.pendingShot);
      expect(resumed?.rngCursor).toBe(activeRound.rngCursor);
      return resumed!;
    };
    const turn = finishPlayerShot(commitPlayerShot(round, career.skills, caddieRecommendation(round, career.skills)));
    const handoff = await restore(finishPlayerShot(await restore(turn)));
    expect(handoff.phase).toBe("awaiting_shot");
    expect(handoff.practicePartner?.shots).toEqual([turn.pendingShot]);
    const finished = await restore(autoFinishPlayerRound(handoff, career.skills));
    expect(finished.practicePartner).toEqual(autoFinishPlayerRound(round, career.skills).practicePartner);
    expect(finished.practicePartner?.status).toBe("holed");
    const tampered = JSON.parse(JSON.stringify(finished));
    tampered.practicePartner.shots.at(-1).greenPutting.strokes[0].identity.shotId = "wrong-owner";
    expect(normalizePlayerPro({ ...career, activeRound: tampered }, { seed: current.runSeed }).activeRound).toBeNull();
  });

  it("isolates equal-length partner IDs, validates saved turns and preserves legacy projections", () => {
    const { round, career } = pairedPractice();
    const playFirst = (start: typeof round) => finishPlayerShot(commitPlayerShot(start, career.skills, caddieRecommendation(start, career.skills)));
    const a = playFirst(round), b = playFirst(pairedPractice("regular-b").round);
    expect(a.shots).toEqual(b.shots);
    expect(a.pendingShot!.seed).not.toBe(b.pendingShot!.seed);
    const restore = (activeRound: typeof round) => normalizePlayerPro(JSON.parse(JSON.stringify({ ...career, activeRound })), { seed: 360037 }).activeRound;
    expect(restore({ ...a, practicePartner: undefined })).toBeNull();
    expect(restore({ ...a, practicePartner: { ...a.practicePartner!, status: "waiting" } })).toBeNull();
    expect(restore({ ...a, pendingShot: b.pendingShot })).toBeNull();
    expect(restore(concedePlayerRound(a))?.phase).toBe("conceded");
    expect(restore({ ...round, practicePartner: undefined, opponent: { ...round.opponent!, projectedStrokes: 6 } })?.opponent?.projectedStrokes).toBe(6);
  });

  it("plays a draft, restores the selected hole and never posts a practice card", () => {
    const course = threeHoleCourse();
    course.layouts![0].publishedHoleIds = [];
    const result = play(course, world());
    expect(course.layouts![0].publishedHoleIds).toEqual([]);
    const saved = normalizePlayerPro(JSON.parse(JSON.stringify(result.career)), { seed: result.world.runSeed });
    expect(saved.activeRound?.course.holes.map(h => h.id)).toEqual(["hole-2"]);
    const round = autoFinishPlayerRound(saved.activeRound!, saved.skills);
    expect(round.phase).toBe("round_complete");
    expect(round.autoPlay).toBe(true);
    expect(settlePlayerRound(saved, round).round).toBeNull();
    const settled = settleRound({ course, world: { ...result.world, playerPro: { ...saved, activeRound: round } } } as GameState, round, 0)!;
    expect(settled.playerPro?.skillXp).toEqual(saved.skillXp);
    expect(settled.playerPro?.rounds).toEqual(saved.rounds);
    expect(settled.cash).toBe(result.world.cash);
    expect(settled.livingClub?.architecture.evidence[0].holeId).toBe("hole-2");
  });
  it("retains both visits but awards successful manual practice only once per hole each week", () => {
    const course = threeHoleCourse();
    let current = world();
    const before = current.playerPro!;
    for (let visit = 0; visit < 2; visit++) {
      const result = play(course, current);
      const round = { ...autoFinishPlayerRound(result.career.activeRound!, result.career.skills), autoPlay: false };
      expect(round.shots.some(s => s.evidence.some(e => e.successful))).toBe(true);
      const state = { course, world: { ...result.world, playerPro: { ...result.career, activeRound: round } } } as GameState;
      const settled = settleRound(state, round, 0)!;
      expect(settleRound({ ...state, world: settled }, round, 0)).toBeNull();
      current = { ...settled, playerPro: { ...settled.playerPro!, activeRound: null } };
    }
    expect(new Set(current.livingClub?.architecture.evidence.map(e => e.roundId)).size).toBe(2);
    expect(Object.values(current.playerPro!.skillXp).reduce((a,b) => a + b, 0)).toBe(1);
    expect(current.playerPro!.handicapProfile).toEqual(before.handicapProfile);
    expect(current.playerPro!.rounds).toHaveLength(0);
  });
});
