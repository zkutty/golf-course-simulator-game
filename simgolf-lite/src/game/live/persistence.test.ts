import { describe, expect, it, vi } from "vitest";
import type { Course, Terrain } from "../models/types";
import { DEFAULT_WORLD } from "../models/defaults";
import { CURRENT_SAVE_SCHEMA_VERSION, normalizeLoadedSaveResult } from "../../utils/save";
import { __resetSaveStoreForTests, loadSlot, saveToSlot } from "../../utils/saveStore";
import { createLiveState, stepLive } from "./simulation";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";
import { stableGolferHandedness } from "./capabilities";
import * as capabilities from "./capabilities";

function playableCourse(): Course {
  const width = 60;
  const height = 24;
  const tiles = Array.from({ length: width * height }, () => "fairway" as Terrain);
  const tee = { x: 4, y: 12 };
  const green = { x: 50, y: 12 };
  tiles[tee.y * width + tee.x] = "tee";
  tiles[green.y * width + green.x] = "green";
  return {
    width,
    height,
    tiles,
    elevations: new Array(width * height).fill(0),
    holes: [{ tee, green, parMode: "AUTO" }],
    obstacles: [],
    buildings: [],
    yardsPerTile: 10,
    name: "Resume Links",
    baseGreenFee: 65,
    condition: 0.8,
  };
}

function midRound() {
  const course = playableCourse();
  const state = createLiveState(course, DEFAULT_WORLD, 2);
  let pendingCash = 0;
  let guard = 0;
  while (state.golfers.length === 0 && guard++ < 2_000) {
    pendingCash += stepLive(state, course, 1).cashDelta;
  }
  stepLive(state, course, 0.75);
  expect(state.golfers.length).toBeGreaterThan(0);
  return { course, state, pendingCash };
}

/** An absent modern carrier explicitly exercises historical certificate repair. */
function historicalSnapshot(state: ReturnType<typeof midRound>["state"]) {
  const snapshot = snapshotLiveSimulation({ state, pendingCash: 0, speed: "paused", selectedGolferId: null });
  for (const golfer of snapshot.state.golfers) {
    delete golfer.lastMotionSegmentIndex;
    for (const segment of golfer.segments) {
      delete segment.motion; delete segment.shotId; delete segment.motionContactTerrain;
    }
    for (const shot of golfer.shotOutcomes ?? []) {
      // A historical save predates individual putt records on both carriers.
      if (shot.greenPutting) {
        delete shot.greenPutting.strokes;
        delete shot.greenPutting.cup;
        delete shot.greenPutting.fallback;
        delete shot.greenPutting.gimme;
      }
      delete shot.shotStyle;
      if (shot.sharedOutcome) { delete shot.sharedOutcome.impact; delete shot.sharedOutcome.motion; }
    }
  }
  return snapshot;
}

describe("live simulation persistence", () => {
  it("preserves exertion without replaying a walk and safely starts older rounds", () => {
    const { state, pendingCash } = midRound();
    state.golfers[0].walkLoad = .56;
    const snapshot = snapshotLiveSimulation({ state, pendingCash, speed: "paused", selectedGolferId: null });
    const golfer = snapshot.state.golfers[0];
    expect(restoreLiveSimulation(snapshot)?.state.golfers[0].walkLoad).toBe(.56);
    for (const value of [-.01, 1.01, Number.NaN]) {
      golfer.walkLoad = value;
      expect(restoreLiveSimulation(snapshot)).toBeNull();
    }
    delete golfer.walkLoad;
    const restored = restoreLiveSimulation(snapshot)!.state.golfers[0];
    expect(restored.walkLoad).toBe(0);
    expect(restored.segments).toEqual(golfer.segments);
  });

  it("round-trips a mid-round golfer, clock, pending cash, speed, and selection", () => {
    const { state, pendingCash } = midRound();
    const selectedGolferId = state.golfers[0].id;
    const snapshot = snapshotLiveSimulation({
      state,
      pendingCash,
      speed: "4x",
      selectedGolferId,
    });
    const restored = restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot)));

    expect(restored).not.toBeNull();
    expect(restored!.state.dayIndex).toBe(2);
    expect(restored!.state.dayMinute).toBe(state.dayMinute);
    expect(restored!.state.golfers).toEqual(state.golfers);
    expect(restored!.state.walkCache).toBeInstanceOf(Map);
    expect(restored!.state.walkCache.size).toBe(0);
    expect(restored!.pendingCash).toBe(pendingCash);
    expect(restored!.speed).toBe("4x");
    expect(restored!.selectedGolferId).toBe(selectedGolferId);
  });

  it.each([true, false])("preserves Follow %s between shots without changing play", followSelected => {
    const { course, state, pendingCash } = midRound();
    const selectedGolferId = state.golfers[0].id;
    const live = snapshotLiveSimulation({ state, pendingCash, speed: "paused", selectedGolferId, followSelected });
    const result = normalizeLoadedSaveResult({
      schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: 1, course, world: DEFAULT_WORLD, live,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload.live).toEqual(live);
    expect(restoreLiveSimulation(result.payload.live)).toMatchObject({ followSelected, selectedGolferId, pendingCash, speed: "paused" });
    expect(live.focusedShot).toBeUndefined();
  });

  it("ignores untrusted Follow hints without invalidating the rest of a save", () => {
    const { course, state, pendingCash } = midRound();
    const live = snapshotLiveSimulation({ state, pendingCash, speed: "paused", selectedGolferId: state.golfers[0].id });
    for (const input of [
      live,
      { ...live, version: 5, followSelected: true },
      { ...live, followSelected: "true" },
      { ...live, followSelected: true, selectedGolferId: null },
      { ...live, followSelected: true, selectedGolferId: 999999 },
    ]) {
      const result = normalizeLoadedSaveResult({
        schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: 1, course, world: DEFAULT_WORLD, live: input,
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.payload.live).toBeDefined();
        expect(result.payload.live?.followSelected).toBeUndefined();
      }
    }
  });

  it("builds fallback capabilities only for golfers with missing saved fields", () => {
    const { state } = midRound();
    const snapshot = snapshotLiveSimulation({ state, pendingCash: 0, speed: "paused", selectedGolferId: null });
    const golfer = snapshot.state.golfers[0];
    const saved = golfer.capabilities!;
    const fallback = capabilities.createGolferCapabilities({
      personality: golfer.personality,
      seed: capabilities.stableGolferSeed(golfer.personId ?? `${golfer.name}:${golfer.id}`, state.seed + golfer.id),
    });
    const buildFallback = vi.spyOn(capabilities, "createGolferCapabilities");
    try {
      expect(restoreLiveSimulation(snapshot)?.state.golfers[0].capabilities).toEqual(saved);
      expect(buildFallback).not.toHaveBeenCalled();

      const partial: Partial<typeof saved> = { ...saved };
      delete partial.power;
      delete partial.accuracy;
      golfer.capabilities = partial as typeof saved;
      expect(restoreLiveSimulation(snapshot)?.state.golfers[0].capabilities).toEqual({
        ...saved,
        power: fallback.power,
        accuracy: fallback.accuracy,
      });
      expect(buildFallback).toHaveBeenCalledTimes(1);

      delete golfer.capabilities;
      expect(restoreLiveSimulation(snapshot)?.state.golfers[0].capabilities).toEqual(fallback);
      expect(buildFallback).toHaveBeenCalledTimes(2);

      golfer.capabilities = saved;
      delete (golfer.personality as Partial<typeof golfer.personality>).prefs;
      expect(restoreLiveSimulation(snapshot)).toBeNull();
    } finally {
      buildFallback.mockRestore();
    }
  });

  it("round-trips directional applied-wind evidence exactly", () => {
    const { state } = midRound();
    const outcome = state.golfers.flatMap((golfer) => golfer.shotOutcomes ?? []).find((shot) => shot.sharedOutcome?.appliedWind);
    expect(outcome?.sharedOutcome?.appliedWind).toMatchObject({ version: 1, sourceMode: "directional" });
    const snapshot = snapshotLiveSimulation({ state, pendingCash: 0, speed: "paused", selectedGolferId: null });
    const restored = restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot)));
    const restoredOutcome = restored?.state.golfers.flatMap((golfer) => golfer.shotOutcomes ?? []).find((shot) => shot.id === outcome?.id);
    expect(restoredOutcome?.sharedOutcome?.appliedWind).toEqual(outcome?.sharedOutcome?.appliedWind);
  });

  it("drops only malformed applied-wind evidence while retaining its containing live outcome", () => {
    const { state } = midRound();
    const source = historicalSnapshot(state);
    const outcome = source.state.golfers.flatMap((golfer) => golfer.shotOutcomes ?? []).find((shot) => shot.sharedOutcome?.appliedWind);
    expect(outcome?.sharedOutcome?.appliedWind).toBeDefined();
    const mutations: Array<(wind: Record<string, unknown>) => void> = [
      (wind) => { wind.sourceMode = "legacy_scalar"; },
      (wind) => { wind.headwindMph = 71; },
      (wind) => { wind.crosswindMph = -71; },
      (wind) => { wind.headwindMph = Number.NaN; },
      (wind) => { wind.carryMultiplier = 2; },
      (wind) => { wind.lateralCenterlineTiles = 9; },
    ];
    for (const mutate of mutations) {
      const snapshot = structuredClone(source);
      const selected = snapshot.state.golfers.flatMap((golfer) => golfer.shotOutcomes ?? []).find((shot) => shot.id === outcome?.id)!;
      mutate(selected.sharedOutcome!.appliedWind as unknown as Record<string, unknown>);
      const restored = restoreLiveSimulation(snapshot);
      const retained = restored?.state.golfers.flatMap((golfer) => golfer.shotOutcomes ?? []).find((shot) => shot.id === outcome?.id);
      expect(retained).toBeDefined();
      expect(retained?.sharedOutcome).toBeUndefined();
    }
  });

  it("drops incoherent bivariate evidence without discarding valid historical shot truth", () => {
    const { state } = midRound();
    const source = historicalSnapshot(state);
    const selected = source.state.golfers.flatMap((golfer) => golfer.shotOutcomes ?? []).find((shot) => shot.sharedOutcome?.appliedDispersion);
    expect(selected?.sharedOutcome?.appliedDispersion).toBeDefined();
    selected!.sharedOutcome!.appliedDispersion!.seed += 1;
    const restored = restoreLiveSimulation(source);
    const retained = restored?.state.golfers.flatMap((golfer) => golfer.shotOutcomes ?? []).find((shot) => shot.id === selected?.id);
    expect(retained?.sharedOutcome).toBeDefined();
    expect(retained?.sharedOutcome?.appliedDispersion).toBeUndefined();
  });

  it("normalizes missing or malformed frozen wind to legacy scalar without touching completed shots", () => {
    const { state } = midRound();
    const snapshot = snapshotLiveSimulation({ state, pendingCash: 0, speed: "paused", selectedGolferId: null });
    const shotJson = JSON.stringify(snapshot.state.golfers.flatMap((golfer) => golfer.shotOutcomes ?? []));
    const missing = structuredClone(snapshot);
    delete missing.state.weather!.environment;
    expect(restoreLiveSimulation(missing)?.state.weather?.environment).toEqual({
      version: 1,
      mode: "legacy_scalar",
      speedMph: state.weather!.daily.windMph,
    });
    const malformed = structuredClone(snapshot);
    malformed.state.weather!.environment = { version: 1, mode: "directional", speedMph: 8, bearingDegrees: 720 } as never;
    const restored = restoreLiveSimulation(malformed);
    expect(restored?.state.weather?.environment).toEqual({
      version: 1,
      mode: "legacy_scalar",
      speedMph: state.weather!.daily.windMph,
    });
    expect(JSON.stringify(restored?.state.golfers.flatMap((golfer) => golfer.shotOutcomes ?? []))).toBe(shotJson);
  });

  it("freezes economic pressure in new snapshots and migrates legacy live difficulty", () => {
    const course = playableCourse();
    const state = createLiveState(course, {
      ...DEFAULT_WORLD,
      experienceProfile: "simulation",
      economicPressure: "friendly",
    }, 2);
    const snapshot = snapshotLiveSimulation({ state, pendingCash: 0, speed: "paused", selectedGolferId: null });
    expect(snapshot.state.economicPressure).toBe("friendly");
    expect(snapshot.state.difficulty).toBeUndefined();

    const { economicPressure: _pressure, ...legacyState } = snapshot.state;
    void _pressure;
    const restored = restoreLiveSimulation({
      ...snapshot,
      state: { ...legacyState, difficulty: "hard" },
    });
    expect(restored?.state.economicPressure).toBe("tight");
    expect(restored?.state.difficulty).toBeUndefined();
  });

  it("retains capability-derived handedness and frozen sidehill evidence without new live save state", () => {
    const { state } = midRound();
    const golfer = state.golfers[0];
    expect(golfer.capabilities).toBeDefined();
    expect(golfer.shotOutcomes?.length).toBeGreaterThan(0);
    const handedness = stableGolferHandedness(golfer.capabilities!.seed);
    expect(golfer.shotOutcomes?.every((outcome) => outcome.shotSlope?.handedness === handedness)).toBe(true);
    expect(golfer.shotOutcomes?.every((outcome) => outcome.slopeExplanation?.includes("plays-like:"))).toBe(true);
    expect(golfer.holePlans?.every((plan) => plan.chosen.shotSlope?.handedness === handedness)).toBe(true);

    const snapshot = snapshotLiveSimulation({
      state,
      pendingCash: 0,
      speed: "paused",
      selectedGolferId: golfer.id,
    });
    const restored = restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot)));
    expect(restored?.state.golfers[0].capabilities?.seed).toBe(golfer.capabilities!.seed);
    expect(restored?.state.golfers[0].shotOutcomes).toEqual(golfer.shotOutcomes);
    expect(restored?.state.golfers[0].holePlans).toEqual(golfer.holePlans);
  });

  it("round-trips an active M51 rental once and drops duplicate authorization IDs", () => {
    const { state, pendingCash } = midRound();
    state.m51!.assignments = [{ id: "assignment-1", groupId: "group-1", courseId: "course-primary", selectionId: "selection-1", mode: "riding_cart", buildingId: "rental-1", productId: "rental-1:riding_cart", fleetUnitIds: ["fleet-1"], riders: [], status: "active", routeCacheKey: "m51:course-primary:course-primary:riding_cart:1,1>2,2", serviceDelayMinutes: 0, availableUnitsAtSelection: 1, actualTravelMinutes: 0, walkingFallbackMinutes: 0, offPathTiles: 0, seed: 4, decisionOrder: 1 }];
    state.m51!.transactions = [
      { id: "charge-1", groupId: "group-1", courseId: "course-primary", assignmentId: "assignment-1", buildingId: "rental-1", productId: "rental-1:riding_cart", mode: "riding_cart", amount: 24, status: "authorized", seed: 4, decisionOrder: 2, authorizedAtMinute: 20 },
      { id: "charge-1", groupId: "group-1", courseId: "course-primary", assignmentId: "assignment-1", buildingId: "rental-1", productId: "rental-1:riding_cart", mode: "riding_cart", amount: 24, status: "authorized", seed: 4, decisionOrder: 3, authorizedAtMinute: 20 },
    ];
    const restored = restoreLiveSimulation(snapshotLiveSimulation({ state, pendingCash, speed: "paused", selectedGolferId: null }));
    expect(restored?.state.m51?.assignments[0]).toMatchObject({ id: "assignment-1", status: "active", fleetUnitIds: ["fleet-1"] });
    expect(restored?.state.m51?.transactions).toHaveLength(1);
  });

  it("resumes deterministically from the same snapshot", () => {
    const { course, state, pendingCash } = midRound();
    const snapshot = snapshotLiveSimulation({ state, pendingCash, speed: "2x", selectedGolferId: null });
    const a = restoreLiveSimulation(snapshot)!;
    const b = restoreLiveSimulation(snapshot)!;

    for (let i = 0; i < 20; i++) {
      stepLive(a.state, course, 0.5);
      stepLive(b.state, course, 0.5);
    }

    expect(snapshotLiveSimulation({ ...a, selectedGolferId: null })).toEqual(
      snapshotLiveSimulation({ ...b, selectedGolferId: null })
    );
  });

  it("migrates the retired 3x snapshot tier to the third 4x tier", () => {
    const { state } = midRound();
    const legacy = { ...snapshotLiveSimulation({ state, pendingCash: 0, speed: "1x", selectedGolferId: null }), version: 2, speed: "3x" };
    expect(restoreLiveSimulation(legacy)?.speed).toBe("4x");
  });

  it("persists live state through the main save normalization pipeline", () => {
    const { course, state, pendingCash } = midRound();
    const live = snapshotLiveSimulation({ state, pendingCash, speed: "1x", selectedGolferId: null });
    const result = normalizeLoadedSaveResult({
      schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
      savedAt: 1,
      course,
      world: DEFAULT_WORLD,
      live,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.payload.live).toEqual(live);
  });

  it("round-trips live state through an actual save slot", async () => {
    __resetSaveStoreForTests();
    const { course, state, pendingCash } = midRound();
    const live = snapshotLiveSimulation({
      state,
      pendingCash,
      speed: "paused",
      selectedGolferId: state.golfers[0].id,
    });
    const meta = await saveToSlot(null, "manual", "Mid-round", {
      course,
      world: DEFAULT_WORLD,
      live,
    });
    const loaded = await loadSlot(meta.id);
    expect(loaded?.live).toEqual(live);
  });

  it("rejects malformed live snapshots instead of partially restoring them", () => {
    const { course } = midRound();
    const result = normalizeLoadedSaveResult({
      schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
      savedAt: 1,
      course,
      world: DEFAULT_WORLD,
      live: { version: 1, state: { golfers: "not-an-array" } },
    });
    expect(result).toMatchObject({ ok: false, error: { code: "INVALID_LIVE_STATE" } });
  });

  it("rejects malformed M47 evidence instead of exposing unsafe inspector data", () => {
    const { state } = midRound();
    const snapshot = JSON.parse(JSON.stringify(snapshotLiveSimulation({ state, pendingCash: 0, speed: "paused", selectedGolferId: null })));
    snapshot.state.golfers[0].holePlans = [{ version: 1, holeId: "broken" }];
    expect(restoreLiveSimulation(snapshot)).toBeNull();
  });

  it("drops only malformed nested flight, collision, and relief payloads while retaining legacy live evidence", () => {
    const { state } = midRound();
    const source = historicalSnapshot(state);
    const mutations: Array<(shared: Record<string, unknown>) => void> = [
      (shared) => {
        (shared.flight as Record<string, unknown>).apexHeightYards = Number.NaN;
      },
      (shared) => {
        const flight = shared.flight as { clearance?: unknown[] };
        shared.collision = {
          kind: "obstacle",
          point: { x: Number.POSITIVE_INFINITY, y: 1 },
          obstacleType: "tree",
          distanceFromStartYards: 10,
          clearance: flight.clearance?.[0] ?? {
            point: { x: 1, y: 1 },
            pathHeightYards: 1,
            requiredHeightYards: 2,
            clearanceYards: -1,
          },
        };
      },
      (shared) => {
        shared.relief = {
          status: "resolved",
          type: "lateral",
          candidates: [],
          selectedCandidateId: "missing",
          finalPosition: { x: 1, y: 1 },
        };
      },
    ];
    for (const mutate of mutations) {
      const snapshot = structuredClone(source);
      const outcome = snapshot.state.golfers[0].shotOutcomes?.[0];
      expect(outcome?.sharedOutcome).toBeDefined();
      mutate(outcome!.sharedOutcome as unknown as Record<string, unknown>);
      const restored = restoreLiveSimulation(snapshot);
      expect(restored).not.toBeNull();
      expect(restored!.state.golfers[0].shotOutcomes?.[0]).not.toHaveProperty("sharedOutcome");
      expect(restored!.state.golfers[0].shotOutcomes?.[0].id).toBe(outcome!.id);
    }
  });
});


describe("retained live motion persistence", () => {
  it("retains exact motion and rejects changed shot, segment and seed ownership", () => {
    const { state } = midRound();
    const source = snapshotLiveSimulation({ state, pendingCash: 0, speed: "2x", selectedGolferId: null });
    const retained = source.state.golfers[0].segments.find((segment) => segment.motion);
    expect(retained?.motion).toBeDefined();
    const restored = restoreLiveSimulation(structuredClone(source));
    expect(restored?.state.golfers[0].segments.find((segment) => segment.shotId === retained?.shotId)?.motion).toEqual(retained!.motion);
    for (const mutate of [
      (segment: typeof retained) => { segment!.motion!.identity.shotId = "wrong-owner"; },
      (segment: typeof retained) => { segment!.motion!.identity.seed++; segment!.shotId = segment!.motion!.identity.shotId; },
      (segment: typeof retained) => { segment!.motion!.groundPath[0].heightYards = Number.NaN; },
      (segment: typeof retained) => { segment!.to = { x: 999, y: 999 }; },
    ]) {
      const altered = structuredClone(source);
      mutate(altered.state.golfers[0].segments.find((segment) => segment.motion));
      expect(restoreLiveSimulation(altered)).toBeNull();
    }
    const altered = structuredClone(source);
    const outcome = altered.state.golfers[0].shotOutcomes!.find((shot) => shot.sharedOutcome?.motion)!;
    outcome.sharedOutcome!.motion!.identity.style = "fade";
    expect(restoreLiveSimulation(altered)).toBeNull();
  });
});

it("restores a public pickup mid-bend and leaves a legacy itinerary untouched", () => {
  const course = playableCourse();
  for (let y = 9; y <= 15; y++) for (let x = 47; x <= 53; x++) course.tiles[y * course.width + x] = "green";
  const state = createLiveState(course, DEFAULT_WORLD, 2);
  for (let i = 0; i < 2000 && !state.golfers.some(g => g.segments.some(s => s.greenTask === "collect")); i++) {
    stepLive(state, course, 1);
  }
  const g = state.golfers.find(g => g.segments.some(s => s.greenTask === "collect"))!;
  expect(g).toBeDefined();
  g.segIndex = g.segments.findIndex(s => s.greenTask === "collect");
  const stop = g.segments[g.segIndex];
  g.lastMotionSegmentIndex = g.segments.slice(0, g.segIndex).map(s => !!s.motion).lastIndexOf(true);
  g.segElapsed = stop.dur / 2;
  g.pos = { ...stop.from };
  const snapshot = snapshotLiveSimulation({ state, pendingCash: 0, speed: "paused", selectedGolferId: null });
  const restored = restoreLiveSimulation(snapshot);
  const after = restored?.state.golfers.find(p => p.id === g.id);
  expect(after?.segments[after.segIndex]).toEqual(stop);
  expect(after?.segElapsed).toBeCloseTo(g.segElapsed);
  const saved = snapshot.state.golfers.find(p => p.id === g.id)!;
  saved.segments.splice(g.segIndex, 1);
  saved.segElapsed = 0;
  expect(restoreLiveSimulation(snapshot)?.state.golfers.find(p => p.id === g.id)?.segments).toEqual(saved.segments);
});
