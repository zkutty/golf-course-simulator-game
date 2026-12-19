import { describe, expect, it } from "vitest";
import { prepareRoundRules, rulesForShot } from "./penaltyAreas";
import {
  createControlledRoundSnapshotV2,
  decodeControlledRoundSnapshotV2,
} from "./roundSnapshot";
import { availableShotClubs, calculateShotEffects } from "./shotEffects";
import { createSharedShotOutcome, resolveSharedRules } from "./sharedOutcome";
import { isValidReliefResolution, isValidSharedShotOutcome } from "./contracts";
import { BIVARIATE_DISPERSION_MODEL_VERSION } from "./dispersionRegistry";
import { resolveBivariateDispersionShot } from "./dispersionRuntime";

function outcomeWithDispersion(requestedDispersionTiles: number) {
  const seed = 3195363487;
  const appliedWind = {
    version: 1 as const,
    sourceMode: "directional" as const,
    headwindMph: -7.646061379787964,
    crosswindMph: -2.353241461583352,
    carryMultiplier: 0.9723177123557482,
    lateralCenterlineTiles: -0.022526,
  };
  const dispersion = resolveBivariateDispersionShot({
    clubId: "five_iron",
    effectiveDispersionTiles: requestedDispersionTiles,
    accuracy: 41.80866556,
    consistency: 45.83442017,
    appliedWind,
  }, seed);
  const effects = calculateShotEffects({
    clubId: "five_iron", lie: "fairway", recoverySkill: 50,
    technique: "normal", flightProfile: "high",
  });
  if (!dispersion || !effects.ok) throw new Error("Expected a valid bivariate shot fixture");
  const { resolvedFrom, centerline, sample, appliedWindLateralTiles } = dispersion;
  const rest = { x: 14, y: 9 };
  const appliedDispersion = {
    version: 1 as const,
    mode: "bivariate_v1" as const,
    modelVersion: BIVARIATE_DISPERSION_MODEL_VERSION,
    clubId: "five_iron" as const,
    seed,
    effectiveDispersionTiles: resolvedFrom.effectiveDispersionTiles,
    accuracy: resolvedFrom.accuracy,
    consistency: resolvedFrom.consistency,
    centerlineLongitudinalTiles: centerline.longitudinalTiles,
    centerlineLateralInputTiles: resolvedFrom.centerlineLateralTiles,
    centerlineLateralTiles: centerline.lateralTiles,
    appliedWindLateralTiles,
    sample: {
      isTail: sample.isTail,
      mahalanobisRadius: sample.mahalanobisRadius,
      longitudinalTiles: sample.offset.longitudinalTiles,
      lateralTiles: sample.offset.lateralTiles,
    },
  };
  const outcome = createSharedShotOutcome({
    trace: {
      id: "shot-player-pro-hole-1-3",
      holeId: "hole-1",
      shotNumber: 3,
      club: "5 Iron",
      technique: "normal",
      power: 1,
      from: { x: 1, y: 9 },
      aim: rest,
      landing: rest,
      rest,
      carryYards: 130,
      rollYards: 0,
      lieBefore: "fairway",
      lieAfter: "fairway",
      penaltyStrokes: 0,
      holed: false,
      seed,
      evidence: [],
    },
    effects: effects.value,
    requestedCarryYards: 130,
    requestedDispersionTiles,
    appliedWind,
    appliedDispersion,
  });
  return { outcome, appliedDispersion, appliedWind };
}

describe("persisted bivariate dispersion rounding", () => {
  it.each([
    { raw: 2.9325 * 1.0626, requested: 3.116075, retained: 3.1160745, rerounded: 3.116074 },
    { raw: 2.0000014999, requested: 2.000001, retained: 2.0000015, rerounded: 2.000002 },
  ])("accepts writer output from overlapping precision bins at $retained", ({ raw, requested, retained, rerounded }) => {
    const { outcome, appliedDispersion } = outcomeWithDispersion(raw);
    expect(outcome.requestedDispersionTiles).toBe(requested);
    expect(appliedDispersion.effectiveDispersionTiles).toBe(retained);
    expect(Number(retained.toFixed(6))).toBe(rerounded);
    expect(isValidSharedShotOutcome(JSON.parse(JSON.stringify(outcome)))).toBe(true);
  });

  it("preserves exact matches and rejects mismatches next to a six-place boundary", () => {
    // These are one nine-place unit away from the exact boundary on either side.
    for (const [raw, incorrectRequest] of [[3.116074499, 3.116075], [3.116074501, 3.116074]]) {
      const { outcome } = outcomeWithDispersion(raw);
      expect(isValidSharedShotOutcome(outcome)).toBe(true);
      expect(isValidSharedShotOutcome({ ...outcome, requestedDispersionTiles: incorrectRequest })).toBe(false);
    }
    const exact = outcomeWithDispersion(3.1160745);
    expect(isValidSharedShotOutcome(exact.outcome)).toBe(true);
    const noncanonical = { ...exact.appliedDispersion, effectiveDispersionTiles: 3.1160744999 };
    expect(isValidSharedShotOutcome({ ...exact.outcome, appliedDispersion: noncanonical })).toBe(true);
    expect(isValidSharedShotOutcome({ ...exact.outcome, requestedDispersionTiles: 3.116075, appliedDispersion: noncanonical })).toBe(false);
  });

  it("preserves seeded and wind checks when the two rounded values differ", () => {
    const { outcome, appliedDispersion, appliedWind } = outcomeWithDispersion(2.9325 * 1.0626);
    expect(appliedDispersion.sample).toEqual({
      isTail: false, mahalanobisRadius: 1.88801878, longitudinalTiles: 0.975526158, lateralTiles: 1.248250958,
    });
    expect(isValidSharedShotOutcome(outcome)).toBe(true);
    expect(isValidSharedShotOutcome({ ...outcome, requestedDispersionTiles: 3.1160749999 })).toBe(false);
    expect(isValidSharedShotOutcome({ ...outcome, requestedDispersionTiles: 3.116076 })).toBe(false);
    expect(isValidSharedShotOutcome({ ...outcome, appliedDispersion: { ...appliedDispersion, seed: appliedDispersion.seed + 1 } })).toBe(false);
    expect(isValidSharedShotOutcome({
      ...outcome, appliedDispersion: { ...appliedDispersion, sample: { ...appliedDispersion.sample, lateralTiles: 1.248250959 } },
    })).toBe(false);
    expect(isValidSharedShotOutcome({ ...outcome, appliedWind: { ...appliedWind, lateralCenterlineTiles: -0.022525 } })).toBe(false);
  });
});

function snapshotFor(classification: "red" | "yellow") {
  const width = 10;
  const height = 6;
  const inBounds = Array.from({ length: width * height }, () => true);
  const penaltyMask = inBounds.map((_, index) => index === 2 * width + 4);
  const empty = createControlledRoundSnapshotV2({
    width,
    height,
    inBounds,
    penaltyMask,
    holeClassifications: [{ holeId: "hole-1", red: [], yellow: [] }],
  });
  expect(empty.ok).toBe(true);
  if (!empty.ok) throw new Error(empty.error.message);
  const decoded = decodeControlledRoundSnapshotV2(empty.value);
  expect(decoded.ok).toBe(true);
  if (!decoded.ok) throw new Error(decoded.error.message);
  const componentId = decoded.value.components[0]?.id;
  if (!componentId) throw new Error("Expected one penalty component");
  const classified = createControlledRoundSnapshotV2({
    width,
    height,
    inBounds,
    penaltyMask,
    holeClassifications: [{
      holeId: "hole-1",
      red: classification === "red" ? [componentId] : [],
      yellow: classification === "yellow" ? [componentId] : [],
    }],
  });
  expect(classified.ok).toBe(true);
  if (!classified.ok) throw new Error(classified.error.message);
  return classified.value;
}

describe("ZK-549 shared runtime ruling adapter", () => {
  it("accepts directional applied evidence and rejects hostile persisted variants", () => {
    const base = {
      rulesVersion: 1, lieEffect: { sourceLie: "fairway", effectiveLie: "fairway", carryMultiplier: 1, dispersionMultiplier: 1, rollMultiplier: 1 },
      requestedCarryYards: 10, effectiveCarryYards: 10, requestedDispersionTiles: 1, effectiveDispersionTiles: 1,
      flight: { profile: "standard", launchAngleDegrees: 1, apexHeightYards: 1, apexPosition: { x: 1, y: 1 }, carryEnd: { x: 2, y: 1 }, clearance: [] },
      collision: { kind: "none" }, physicalRest: { x: 2, y: 1 }, ruling: { status: "in_play", penaltyKind: "none", penaltyStrokes: 0, penaltyComponentId: null, penaltyAreaClassification: null, referencePoint: null, crossingPoint: null },
      relief: { status: "not_required", type: "none", candidates: [], selectedCandidateId: null, finalPosition: { x: 2, y: 1 } }, finalPosition: { x: 2, y: 1 },
      appliedWind: { version: 1, sourceMode: "directional", headwindMph: 70, crosswindMph: -70, carryMultiplier: 1, lateralCenterlineTiles: 0 },
    } as const;
    expect(isValidSharedShotOutcome(base)).toBe(true);
    expect(isValidSharedShotOutcome({ ...base, appliedWind: { ...base.appliedWind, sourceMode: "legacy_scalar" } })).toBe(false);
    expect(isValidSharedShotOutcome({ ...base, appliedWind: { ...base.appliedWind, headwindMph: 71 } })).toBe(false);
    expect(isValidSharedShotOutcome({ ...base, appliedWind: { ...base.appliedWind, crosswindMph: Infinity } })).toBe(false);
    expect(isValidSharedShotOutcome({ ...base, appliedWind: { ...base.appliedWind, lateralCenterlineTiles: 9 } })).toBe(false);
  });
  it("includes frozen obstacle collision evidence in the shared authoritative outcome", () => {
    const effects = calculateShotEffects({
      clubId: "chip",
      lie: "fairway",
      recoverySkill: 50,
      technique: "normal",
      flightProfile: "standard",
    });
    expect(effects.ok).toBe(true);
    if (!effects.ok) throw new Error(effects.blocker.message);
    const outcome = createSharedShotOutcome({
      trace: {
        id: "shot-1",
        holeId: "hole-1",
        shotNumber: 1,
        club: "Chip",
        technique: "normal",
        power: 1,
        from: { x: 1, y: 2 },
        aim: { x: 7, y: 2 },
        landing: { x: 7, y: 2 },
        rest: { x: 7, y: 2 },
        carryYards: 60,
        rollYards: 0,
        lieBefore: "fairway",
        lieAfter: "fairway",
        penaltyStrokes: 0,
        holed: false,
        seed: 1,
        evidence: [],
      },
      effects: effects.value,
      requestedCarryYards: 60,
      requestedDispersionTiles: 1,
      obstacleCollision: {
        width: 10,
        height: 5,
        yardsPerTile: 10,
        elevations: new Array(50).fill(0),
        obstacles: [{ type: "tree", x: 4, y: 2 }],
      },
    });

    expect(outcome.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
    expect(outcome.flight.clearance).toMatchObject([{ relationship: "through", obstacleType: "tree" }]);
  });

  it("rechecks editable classifications even when the snapshot is shallow frozen", () => {
    const rulesSnapshot = snapshotFor("red");
    const [hole] = rulesSnapshot.holeClassifications;
    Object.freeze(hole);
    Object.freeze(rulesSnapshot.holeClassifications);
    Object.freeze(rulesSnapshot);
    const resolve = () => resolveSharedRules({
      rulesSnapshot,
      holeId: "hole-1",
      hole: { x: 8, y: 2 },
      previousPosition: { x: 1, y: 2 },
      physicalRest: { x: 4, y: 2 },
      rollPath: [{ x: 1, y: 2 }, { x: 4, y: 2 }],
      clubLengthTiles: 2,
      holed: false,
    });
    expect(resolve().ruling.penaltyAreaClassification).toBe("red");
    hole.yellow.push(...hole.red.splice(0));
    expect(resolve().ruling.penaltyAreaClassification).toBe("yellow");
    hole.red.push(-1);
    expect(resolve().usedFrozenSnapshot).toBe(false);
  });

  it("shares immutable geometry while computing each shot's ruling and relief independently", () => {
    const rulesSnapshot = snapshotFor("yellow");
    for (const hole of rulesSnapshot.holeClassifications) {
      Object.freeze(hole.red);
      Object.freeze(hole.yellow);
      Object.freeze(hole);
    }
    Object.freeze(rulesSnapshot.holeClassifications);
    Object.freeze(rulesSnapshot);
    for (const x of [4, 8, 11, 4]) {
      const args = {
        holeId: "hole-1",
        hole: { x: 8, y: 2 },
        previousPosition: { x: 1, y: 2 },
        physicalRest: { x, y: 2 },
        rollPath: [{ x: 1, y: 2 }, { x, y: 2 }],
        clubLengthTiles: 2,
        holed: false,
      };
      const result = resolveSharedRules({ ...args, rulesSnapshot });
      expect(result.usedFrozenSnapshot).toBe(true);
      expect(result).toEqual(resolveSharedRules({ ...args, rulesSnapshot: structuredClone(rulesSnapshot) }));
    }
  });

  it("ignores a flight-over-hazard when landing and rest are in bounds", () => {
    const result = resolveSharedRules({
      rulesSnapshot: snapshotFor("yellow"),
      holeId: "hole-1",
      hole: { x: 8, y: 2 },
      previousPosition: { x: 1, y: 2 },
      physicalRest: { x: 8, y: 2 },
      rollPath: [{ x: 1, y: 2 }, { x: 8, y: 2 }],
      clubLengthTiles: 2,
      holed: false,
    });

    expect(result.usedFrozenSnapshot).toBe(true);
    expect(result.ruling).toMatchObject({ status: "in_play", penaltyStrokes: 0 });
    expect(result.relief.status).toBe("not_required");
    expect(result.finalPosition).toEqual({ x: 8, y: 2 });
  });

  it("applies one OB penalty and resolves deterministic stroke-and-distance", () => {
    const result = resolveSharedRules({
      rulesSnapshot: snapshotFor("yellow"),
      holeId: "hole-1",
      hole: { x: 8, y: 2 },
      previousPosition: { x: 2, y: 2 },
      physicalRest: { x: 12, y: 2 },
      rollPath: [{ x: 2, y: 2 }, { x: 12, y: 2 }],
      clubLengthTiles: 2,
      holed: false,
    });

    expect(result.ruling).toMatchObject({
      status: "penalty",
      penaltyKind: "out_of_bounds",
      penaltyStrokes: 1,
    });
    expect(result.relief.status).toBe("resolved");
    expect(result.relief.type).toBe("stroke_and_distance");
    expect(result.finalPosition).toEqual({ x: 2, y: 2 });
  });

  it("rejects an otherwise legal red drop on a cart path and keeps the original penalty", () => {
    const tiles = Array<string>(60).fill("path");
    tiles[21] = "rough";
    const args = { rulesSnapshot: snapshotFor("red"), holeId: "hole-1", hole: { x: 8, y: 2 },
      previousPosition: { x: 1, y: 2 }, physicalRest: { x: 4, y: 2 },
      rollPath: [{ x: 1, y: 2 }, { x: 4, y: 2 }], clubLengthTiles: 2, holed: false, tiles };
    expect(availableShotClubs("path")).toHaveLength(0);
    const blocked = resolveSharedRules(args);
    expect(blocked.relief.type).toBe("stroke_and_distance");
    expect(blocked.finalPosition).toEqual(args.previousPosition);
    expect(availableShotClubs("rough").length).toBeGreaterThan(0);
    expect(blocked.ruling.penaltyStrokes).toBe(1);
    expect(blocked.relief.candidates.filter(c => c.legal)).toHaveLength(1);
    for (const surface of ["rough", "fairway", "sand"]) {
      expect(resolveSharedRules({ ...args, tiles: Array(60).fill(surface) }).relief.type).toBe("lateral");
    }
    tiles[21] = "path";
    expect(resolveSharedRules(args).relief).toMatchObject({ status: "unavailable", finalPosition: null });
  });

  it("keeps the physical landing but drops away from a different hole's green", () => {
    const tiles = Array<string>(60).fill("rough");
    const rest = { x: 3.5, y: 1.5 }, hole = { x: 8, y: 1.5 };
    tiles[12] = tiles[13] = tiles[18] = "green";
    const holes = [{ pin: hole }, { pin: { x: 2, y: 1 } }];
    const args = { rulesSnapshot: snapshotFor("red"), tiles, holes, holeId: "hole-1", hole,
      previousPosition: { x: 1, y: 1 }, physicalRest: rest, rollPath: [rest], clubLengthTiles: 2,
      holed: false, yardsPerTile: 3 };
    const result = resolveSharedRules(args);
    expect(result.relief.type).toBe("wrong_green_drop");
    expect(result.ruling.penaltyStrokes).toBe(0);
    expect(result.finalPosition).toEqual({ x: 3.5, y: .5 });
    expect(result.relief.candidates[0].distanceFromReferenceYards).toBe(3);
    expect(isValidReliefResolution(JSON.parse(JSON.stringify(result.relief)))).toBe(true);
    expect(args.physicalRest).toEqual({ x: 3.5, y: 1.5 });
    // Unassigned practice turf and older snapshots cannot prove a wrong green.
    for (const pins of [undefined, [{ pin: hole }]]) {
      expect(resolveSharedRules({ ...args, holes: pins }).finalPosition).toEqual(rest);
    }
    const unavailable = tiles.map(t => t === "rough" ? "path" : t);
    expect(resolveSharedRules({ ...args, tiles: unavailable }).relief.status).toBe("unavailable");
    // Completing a shared green, even with two pins, keeps the ball in play.
    tiles.fill("green", 14, 18);
    expect(resolveSharedRules(args).finalPosition).toEqual(rest);
  });

  it("checks the playable side of a rounded bunker against the adjoining green", () => {
    const tiles = Array<string>(60).fill("rough");
    const hole = { x: 8, y: 1 }, neighbor = { x: 2, y: 1 };
    tiles[2] = "sand";
    tiles[12] = tiles[18] = "green";
    const shot = (y: number, pin = hole) => resolveSharedRules({
      rulesSnapshot: snapshotFor("red"), tiles, holes: [{ pin: hole }, { pin: neighbor }],
      holeId: "hole-1", hole: pin, previousPosition: { x: 1, y: 1 },
      physicalRest: { x: 2.2, y }, rollPath: [{ x: 2.2, y }], clubLengthTiles: 2,
      holed: false, yardsPerTile: 3,
    });
    const bank = shot(.8);
    expect(bank.relief.type).toBe("wrong_green_drop");
    expect(bank.ruling.penaltyStrokes).toBe(0);
    expect(bank.finalPosition).not.toEqual({ x: 2.2, y: .8 });
    expect(shot(.8, neighbor).finalPosition).toEqual({ x: 2.2, y: .8 });
    expect(shot(.1).finalPosition).toEqual({ x: 2.2, y: .1 });
  });

  it("gives a direct path rest a stable free drop off the path, never nearer the pin", () => {
    const tiles = Array<string>(60).fill("path");
    const rest = { x: 3.5, y: 1.5 };
    const args = { rulesSnapshot: snapshotFor("red"), holeId: "hole-1", hole: { x: 8, y: 1.5 },
      previousPosition: { x: 1, y: 1 }, physicalRest: rest, rollPath: [{ x: 1, y: 1 }, rest],
      clubLengthTiles: 1, yardsPerTile: 10, holed: false, tiles };
    tiles[14] = "fairway";
    expect(resolveSharedRules(args).relief.status).toBe("unavailable");
    tiles[12] = "rough";
    const drop = resolveSharedRules(args);
    expect(drop.ruling.penaltyStrokes).toBe(0);
    expect(drop.relief.type).toBe("path_drop");
    expect(drop.finalPosition).toEqual({ x: 2.5, y: 1.5 });
    expect(drop.relief.candidates[0].distanceFromReferenceYards).toBe(10);
    expect(isValidReliefResolution(JSON.parse(JSON.stringify(drop.relief)))).toBe(true);
    expect(resolveSharedRules(args)).toEqual(drop);
    expect(args.physicalRest).toEqual({ x: 3.5, y: 1.5 });
  });

  it("keeps yellow lateral seeds illegal and selects red lateral relief", () => {
    const yellow = resolveSharedRules({
      rulesSnapshot: snapshotFor("yellow"),
      holeId: "hole-1",
      hole: { x: 8, y: 2 },
      previousPosition: { x: 1, y: 2 },
      physicalRest: { x: 4, y: 2 },
      rollPath: [{ x: 1, y: 2 }, { x: 4, y: 2 }],
      clubLengthTiles: 2,
      holed: false,
    });
    expect(yellow.ruling.penaltyAreaClassification).toBe("yellow");
    expect(yellow.relief.candidates.some((candidate) => candidate.type === "lateral" && candidate.legal)).toBe(false);

    const red = resolveSharedRules({
      rulesSnapshot: snapshotFor("red"),
      holeId: "hole-1",
      hole: { x: 8, y: 2 },
      previousPosition: { x: 1, y: 2 },
      physicalRest: { x: 4, y: 2 },
      rollPath: [{ x: 1, y: 2 }, { x: 4, y: 2 }],
      clubLengthTiles: 2,
      holed: false,
    });
    expect(red.ruling.penaltyAreaClassification).toBe("red");
    expect(red.relief.candidates.some((candidate) => candidate.type === "lateral" && candidate.legal)).toBe(true);
    expect(red.relief.type).toBe("lateral");
    expect(red.finalPosition).not.toEqual({ x: 4, y: 2 });
  });
});

describe("repeated recovery probes on a prepared round", () => {
  it.each(["red", "yellow"] as const)("preserves %s penalties, ordinary lies, relief and path checks", color => {
    const raw = snapshotFor(color);
    const prepared = prepareRoundRules(raw);
    expect(prepared).toStrictEqual(raw);
    expect(prepared).not.toBe(raw);
    const map = rulesForShot(prepared)!.map;
    expect(rulesForShot(prepared)!.map).toBe(map);
    for (const owned of [map, map.inBounds, map.penaltyComponents, map.components, map.components[0],
      prepared, prepared.holeClassifications, prepared.holeClassifications[0], prepared.holeClassifications[0][color]]) {
      expect(Object.isFrozen(owned)).toBe(true);
    }
    for (const rest of [{ x: 4, y: 2 }, { x: 2, y: 2 }, { x: -1, y: 2 }, { x: NaN, y: 1 }]) {
      const args = { holeId: "hole-1", hole: { x: 8, y: 2 }, previousPosition: { x: 1, y: 2 },
        physicalRest: rest, rollPath: [{ x: 1, y: 2 }, rest], clubLengthTiles: 2, holed: false };
      expect(resolveSharedRules({ ...args, rulesSnapshot: prepared })).toStrictEqual(resolveSharedRules({ ...args, rulesSnapshot: raw }));
    }
  });

  it("never trusts mutable inputs, shallow freezes, corrupted saves or a cloned round", () => {
    const raw = snapshotFor("red");
    const prepared = prepareRoundRules(raw);
    const clone = structuredClone(prepared);
    expect(rulesForShot(clone)!.map).not.toBe(rulesForShot(prepared)!.map);
    Object.freeze(raw);
    raw.holeClassifications[0].yellow.push(1);
    clone.penaltyComponentsRle = "bad";
    expect(rulesForShot(raw)).toBeUndefined();
    expect(rulesForShot(clone)).toBeUndefined();
    expect(prepareRoundRules(clone)).toBe(clone);
    expect(rulesForShot(prepared)!.snapshot.holeClassifications[0]).toEqual({ holeId: "hole-1", red: [1], yellow: [] });
  });
});
