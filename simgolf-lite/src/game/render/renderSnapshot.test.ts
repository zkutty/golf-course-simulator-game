import { completePathPreviewCompute, createPathPreviewMeasurement, pathPreviewTelemetrySnapshot, resetPathPreviewTelemetry } from "./pathPreviewTelemetry";
import { buildContinuousPathPlan } from "../paths/continuousPathPlan";
import { authoredPathFixture, continuousPathFixture } from "../testing/continuousPathFixtures";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_STATE, type GameState } from "../gameState";
import type { PlayerProWorldDisplayPresentation } from "../playerPro/socialPresentation";
import {
  architectureOverlayRevisionDependencies,
  changedRenderSystems,
  createRenderSnapshot,
  createSurfacePathPreviewResolver,
  habitatFieldRevisionDependencies,
  holeMarkersRevisionDependencies,
  mobilityEntitiesRevisionDependencies,
  playerProCollectionRevisionDependencies,
  propertyAssetsRevisionDependencies,
  RENDER_SYSTEMS,
  RenderRevisionTracker,
  structuresPropsRevisionDependencies,
  surfaceEditorRevisionDependencies,
  terrainWaterRevisionDependencies,
} from "./renderSnapshot";

function snapshot(state: GameState, revisions: Partial<{
  mobileEntitiesRevision: number;
  overlayRevision: number;
  viewportInputRevision: number;
}> = {}) {
  return createRenderSnapshot({ state, ...revisions });
}

describe("RenderSnapshot invalidation contract", () => {
  it("declares every plan, tier, palette, and projection dependency for habitatField", () => {
    const course = DEFAULT_STATE.course;
    const surfaceHeightAt = () => 0;
    const input = {
      atlasRevision: 7,
      course,
      effectiveTiles: course.tiles,
      obstacles: course.obstacles,
      holes: course.holes,
      worldSeed: 1202,
      graphicsQuality: "high" as const,
      colorVision: "standard" as const,
      rotation: 0 as const,
      surfaceHeightAt,
    };
    expect(habitatFieldRevisionDependencies(input)).toEqual([
      7,
      course.name,
      course.width,
      course.height,
      course.theme,
      course.buildings,
      course.elevations,
      course.tiles,
      course.obstacles,
      course.holes,
      1202,
      "high",
      "standard",
      0,
      surfaceHeightAt,
    ]);
    const tracker = new RenderRevisionTracker();
    const required = {
      atmosphere: [],
      surfaceCare: [],
      structuresProps: [],
      playerProCollection: [],
      naturalProps: [],
      overlaysDiagnostics: [],
      estateSurvey: [],
    };
    const first = tracker.update({ ...required, habitatField: habitatFieldRevisionDependencies(input) });
    expect(habitatFieldRevisionDependencies({ ...input, course: { ...course, decorations: [] } }))
      .toEqual(habitatFieldRevisionDependencies(input));
    expect(habitatFieldRevisionDependencies({ ...input, course: { ...course, width: course.width + 1 } }))
      .not.toEqual(habitatFieldRevisionDependencies(input));
    expect(tracker.update({ ...required, habitatField: habitatFieldRevisionDependencies(input) }).habitatField)
      .toBe(first.habitatField);
    expect(tracker.update({
      ...required,
      habitatField: habitatFieldRevisionDependencies({ ...input, colorVision: "tritanopia" }),
    }).habitatField).toBe((first.habitatField ?? 0) + 1);
  });

  it("starts every scene system once and keeps unrelated cash changes static", () => {
    const first = snapshot(DEFAULT_STATE);
    const cashOnly = snapshot({
      ...DEFAULT_STATE,
      world: { ...DEFAULT_STATE.world, cash: DEFAULT_STATE.world.cash + 1 },
    });

    expect(changedRenderSystems(null, first)).toEqual(RENDER_SYSTEMS);
    expect(changedRenderSystems(first, cashOnly)).toEqual([]);
  });

  it("does not invalidate terrain/water for cash, selection, or overlay-only state", () => {
    const tracker = new RenderRevisionTracker();
    const state = DEFAULT_STATE;
    const terrainDependencies = (course: GameState["course"] = state.course, shoreSignature = "") => terrainWaterRevisionDependencies({
      shoreSignature,
      atlasRevision: 4,
      course,
      effectiveTiles: course.tiles,
      graphicsQuality: "high",
      colorVision: "standard",
      reducedMotion: false,
      seasonalVisualState: undefined,
      terrainPatterns: false,
      worldSeed: 1202,
      rotation: 0,
    });
    const required = {
      atmosphere: [], surfaceCare: [], structuresProps: [], playerProCollection: [],
      naturalProps: [], overlaysDiagnostics: [], estateSurvey: [],
    };
    const initial = tracker.update({ ...required, terrainWater: terrainDependencies() }).terrainWater;

    const uiOnly = {
      ...state,
      selectedTerrain: state.selectedTerrain === "rough" ? "fairway" as const : "rough" as const,
      world: { ...state.world, cash: state.world.cash + 500 },
    };
    expect(uiOnly.world.cash).not.toBe(state.world.cash);
    expect(tracker.update({
      ...required,
      overlaysDiagnostics: ["panel-open"],
      terrainWater: terrainDependencies(uiOnly.course),
    }).terrainWater).toBe(initial);

    expect(tracker.update({
      ...required,
      overlaysDiagnostics: ["panel-open"],
      terrainWater: terrainDependencies(uiOnly.course, "105,106"),
    }).terrainWater).toBe((initial ?? 0) + 1);
    expect(tracker.update({
      ...required,
      overlaysDiagnostics: ["panel-open"],
      terrainWater: terrainDependencies({ ...uiOnly.course, tiles: [...uiOnly.course.tiles] }, "105,106"),
    }).terrainWater).toBe((initial ?? 0) + 2);
  });

  it("keeps real authored-props dependencies stable across unrelated course state", () => {
    const tracker = new RenderRevisionTracker();
    const baseCourse = DEFAULT_STATE.course;
    expect(baseCourse.property).toBeDefined();
    const effectiveTiles = baseCourse.tiles;
    const dependencies = (course: GameState["course"]) => ({
      atmosphere: [],
      surfaceCare: [],
      structuresProps: structuresPropsRevisionDependencies({
        atlasRevision: 1,
        course,
        effectiveTiles,
        graphicsQuality: "high",
        rotation: 0,
        seasonalPlantsSignature: "spring:full",
      }),
      playerProCollection: [],
      naturalProps: [],
      overlaysDiagnostics: [],
      estateSurvey: [],
    });
    const initial = tracker.update(dependencies(baseCourse));
    const unrelated = {
      ...baseCourse,
      property: baseCourse.property
        ? { ...baseCourse.property }
        : undefined,
    };

    expect(tracker.update(dependencies(unrelated)).structuresProps).toBe(
      initial.structuresProps,
    );
    const replacedPropertyAssets = tracker.update(dependencies({
      ...unrelated,
      property: unrelated.property
        ? { ...unrelated.property, assets: [...unrelated.property.assets] }
        : undefined,
    }));
    expect(replacedPropertyAssets.structuresProps).toBe(initial.structuresProps + 1);
    expect(tracker.update(dependencies({
      ...unrelated,
      decorations: [...(unrelated.decorations ?? [])],
    })).structuresProps).toBe(initial.structuresProps + 2);
  });

  it("invalidates engineered structures for grade/tier, elevation, rotation, and LOD inputs", () => {
    const tracker = new RenderRevisionTracker();
    const baseCourse = DEFAULT_STATE.course;
    const dependencies = (
      course: GameState["course"],
      rotation: 0 | 90 | 180 | 270 = 0,
      graphicsQuality: "high" | "medium" | "low" = "high",
    ) => ({
      atmosphere: [], surfaceCare: [], playerProCollection: [], naturalProps: [], overlaysDiagnostics: [], estateSurvey: [],
      structuresProps: structuresPropsRevisionDependencies({
        atlasRevision: 1,
        course,
        effectiveTiles: course.tiles,
        graphicsQuality,
        rotation,
        seasonalPlantsSignature: "spring:full",
      }),
    });
    const initial = tracker.update(dependencies(baseCourse)).structuresProps;
    const buildingChanged = {
      ...baseCourse,
      buildings: [{ type: "pro_shop" as const, x: 4, y: 4, tier: 3 as const, price: 30 }],
    };
    expect(tracker.update(dependencies(buildingChanged)).structuresProps).toBe((initial ?? 0) + 1);
    const gradeChanged = { ...buildingChanged, elevations: [...buildingChanged.elevations] };
    expect(tracker.update(dependencies(gradeChanged)).structuresProps).toBe((initial ?? 0) + 2);
    expect(tracker.update(dependencies(gradeChanged, 90)).structuresProps).toBe((initial ?? 0) + 3);
    expect(tracker.update(dependencies(gradeChanged, 90, "low")).structuresProps).toBe((initial ?? 0) + 4);
  });

  it("invalidates Player Pro dressing only for visible display or physical scene inputs", () => {
    const tracker = new RenderRevisionTracker();
    const course = DEFAULT_STATE.course;
    const display: PlayerProWorldDisplayPresentation = {
      revision: "vehicle:owned-cart|watch:owned-watch",
      vehicle: { id: "owned-cart", name: "Owned cart", category: "vehicle" as const },
      equipped: [{ id: "owned-watch", name: "Owned watch", category: "watch" as const }],
      collection: [],
    };
    const stableSurfaceHeightAt = () => 0;
    const dependencies = (
      worldDisplay = display,
      surfaceHeightAt = stableSurfaceHeightAt,
    ) => ({
      atmosphere: [],
      surfaceCare: [],
      structuresProps: [],
      playerProCollection: playerProCollectionRevisionDependencies({
        atlasRevision: 1,
        course,
        graphicsQuality: "high" as const,
        rotation: 0 as const,
        surfaceHeightAt,
        worldDisplay,
      }),
      naturalProps: [],
      overlaysDiagnostics: [],
      estateSurvey: [],
    });
    const initial = tracker.update(dependencies());
    const equivalentPresentation = { ...display, equipped: [...display.equipped] };
    expect(tracker.update(dependencies(equivalentPresentation)).playerProCollection)
      .toBe(initial.playerProCollection);
    expect(tracker.update(dependencies(equivalentPresentation, stableSurfaceHeightAt)).playerProCollection)
      .toBe(initial.playerProCollection);
    expect(tracker.update(dependencies(equivalentPresentation, () => 0)).playerProCollection)
      .toBe(initial.playerProCollection + 1);
    expect(tracker.update(dependencies({
      ...display,
      revision: "vehicle:none|watch:owned-watch",
      vehicle: null,
    }, () => 0)).playerProCollection).toBe(initial.playerProCollection + 2);
  });

  it("invalidates hole markers only for normalized visual and physical inputs", () => {
    const tracker = new RenderRevisionTracker();
    const course = DEFAULT_STATE.course;
    const stableHeight = () => 0;
    const dependencies = (overrides: Partial<Parameters<typeof holeMarkersRevisionDependencies>[0]> = {}) => ({
      atmosphere: [],
      surfaceCare: [],
      structuresProps: [],
      playerProCollection: [],
      naturalProps: [],
      holeMarkers: holeMarkersRevisionDependencies({
        holes: course.holes,
        activePinRotation: course.activePinRotation,
        draftTee: null,
        draftGreen: null,
        selectedTeeSet: undefined,
        showMarkers: undefined,
        rotation: 0,
        surfaceHeightAt: stableHeight,
        flagColor: undefined,
        animationsEnabled: true,
        reducedMotion: false,
        ...overrides,
      }),
      overlaysDiagnostics: [],
      estateSurvey: [],
    });
    const initial = tracker.update(dependencies());

    expect(tracker.update(dependencies({
      selectedTeeSet: "member",
      showMarkers: true,
      flagColor: "#d9534f",
      activePinRotation: "A",
    })).holeMarkers).toBe(initial.holeMarkers);
    expect(tracker.update(dependencies({ selectedTeeSet: "forward" })).holeMarkers)
      .toBe((initial.holeMarkers ?? 0) + 1);
    expect(tracker.update(dependencies({ rotation: 90 })).holeMarkers)
      .toBe((initial.holeMarkers ?? 0) + 2);
    expect(tracker.update(dependencies({ surfaceHeightAt: () => 0 })).holeMarkers)
      .toBe((initial.holeMarkers ?? 0) + 3);
  });

  it("invalidates Architecture overlays only for normalized visible inputs", () => {
    const tracker = new RenderRevisionTracker();
    const course = DEFAULT_STATE.course;
    const stableHeight = () => 0;
    const dependencies = (overrides: Partial<Parameters<typeof architectureOverlayRevisionDependencies>[0]> = {}) => ({
      atmosphere: [],
      surfaceCare: [],
      structuresProps: [],
      playerProCollection: [],
      naturalProps: [],
      architectureOverlay: architectureOverlayRevisionDependencies({
        activePath: undefined,
        activeShotDestinations: undefined,
        activePinRotation: undefined,
        failingCorridorSegments: undefined,
        holes: course.holes,
        architectureOverlay: null,
        architectureWarnings: undefined,
        paceBottlenecks: undefined,
        showMarkers: undefined,
        showFixOverlay: undefined,
        showShotPlan: undefined,
        rotation: 0,
        surfaceHeightAt: stableHeight,
        ...overrides,
      }),
      overlaysDiagnostics: [],
      estateSurvey: [],
    });
    const initial = tracker.update(dependencies());

    expect(tracker.update(dependencies({
      activePinRotation: "A",
      showMarkers: true,
      showFixOverlay: false,
      showShotPlan: false,
    })).architectureOverlay).toBe(initial.architectureOverlay);
    expect(tracker.update(dependencies({ activePath: [{ x: 1, y: 1 }, { x: 2, y: 2 }] })).architectureOverlay)
      .toBe((initial.architectureOverlay ?? 0) + 1);
    expect(tracker.update(dependencies({ activeShotDestinations: [{ x: 2, y: 2 }] })).architectureOverlay)
      .toBe((initial.architectureOverlay ?? 0) + 2);
    expect(tracker.update(dependencies({ rotation: 90 })).architectureOverlay)
      .toBe((initial.architectureOverlay ?? 0) + 3);
  });

  it("invalidates property assets only for exact normalized scene inputs", () => {
    const tracker = new RenderRevisionTracker();
    const course = DEFAULT_STATE.course;
    const stableHeight = () => 0;
    const dependencies = (
      nextCourse: GameState["course"] = course,
      hasResortServicePressure: boolean = false,
      rotation: Parameters<typeof propertyAssetsRevisionDependencies>[0]["rotation"] = 0,
      surfaceHeightAt = stableHeight,
    ) => ({
      atmosphere: [],
      surfaceCare: [],
      structuresProps: [],
      playerProCollection: [],
      naturalProps: [],
      propertyAssets: propertyAssetsRevisionDependencies({
        course: nextCourse,
        hasResortServicePressure,
        rotation,
        surfaceHeightAt,
      }),
      overlaysDiagnostics: [],
      estateSurvey: [],
    });
    const initial = tracker.update(dependencies());

    expect(tracker.update(dependencies({ ...course, name: `${course.name} renamed` })).propertyAssets)
      .toBe(initial.propertyAssets);
    expect(tracker.update(dependencies({
      ...course,
      property: course.property ? { ...course.property, developments: [...course.property.developments] } : undefined,
    })).propertyAssets).toBe(initial.propertyAssets);
    expect(tracker.update(dependencies({
      ...course,
      property: course.property ? { ...course.property, assets: [...course.property.assets] } : undefined,
    })).propertyAssets).toBe((initial.propertyAssets ?? 0) + 1);
    expect(tracker.update(dependencies({
      ...course,
      property: course.property ? { ...course.property, units: [...course.property.units] } : undefined,
    })).propertyAssets).toBe((initial.propertyAssets ?? 0) + 2);
    expect(tracker.update(dependencies({ ...course, theme: "links" })).propertyAssets)
      .toBe((initial.propertyAssets ?? 0) + 3);
    expect(tracker.update(dependencies(course, true)).propertyAssets)
      .toBe((initial.propertyAssets ?? 0) + 4);
    expect(tracker.update(dependencies(course, Boolean(7))).propertyAssets)
      .toBe((initial.propertyAssets ?? 0) + 4);
    expect(tracker.update(dependencies(course, false, 90)).propertyAssets)
      .toBe((initial.propertyAssets ?? 0) + 5);
    expect(tracker.update(dependencies(course, false, 0, () => 0)).propertyAssets)
      .toBe((initial.propertyAssets ?? 0) + 6);
  });

  it("invalidates mobility entities only for exact static authority inputs", () => {
    const tracker = new RenderRevisionTracker();
    const course = DEFAULT_STATE.course;
    const stableHeight = () => 0;
    const dependencies = (
      nextCourse: GameState["course"] = course,
      rotation: Parameters<typeof mobilityEntitiesRevisionDependencies>[0]["rotation"] = 0,
      surfaceHeightAt = stableHeight,
    ) => ({
      atmosphere: [],
      surfaceCare: [],
      structuresProps: [],
      playerProCollection: [],
      mobilityEntities: mobilityEntitiesRevisionDependencies({
        course: nextCourse,
        rotation,
        surfaceHeightAt,
      }),
      naturalProps: [],
      overlaysDiagnostics: [],
      estateSurvey: [],
    });
    const initial = tracker.update(dependencies());

    expect(tracker.update(dependencies({ ...course, name: `${course.name} renamed` })).mobilityEntities)
      .toBe(initial.mobilityEntities);
    const m51Changed = { ...course, m51: course.m51 ? { ...course.m51 } : undefined };
    expect(tracker.update(dependencies(m51Changed)).mobilityEntities)
      .toBe((initial.mobilityEntities ?? 0) + 1);
    const buildingsChanged = { ...m51Changed, buildings: [...m51Changed.buildings] };
    expect(tracker.update(dependencies(buildingsChanged)).mobilityEntities)
      .toBe((initial.mobilityEntities ?? 0) + 2);
    const identityChanged = { ...buildingsChanged, activeCourseId: "mobility-secondary" };
    expect(tracker.update(dependencies(identityChanged)).mobilityEntities)
      .toBe((initial.mobilityEntities ?? 0) + 3);
    expect(tracker.update(dependencies(identityChanged, 90)).mobilityEntities)
      .toBe((initial.mobilityEntities ?? 0) + 4);
    expect(tracker.update(dependencies(identityChanged, 90, () => 0)).mobilityEntities)
      .toBe((initial.mobilityEntities ?? 0) + 5);

    expect(mobilityEntitiesRevisionDependencies({
      course: { ...course, activeCourseId: undefined },
      rotation: 0,
      surfaceHeightAt: stableHeight,
    })[2]).toBe(course.layouts?.[0]?.id ?? "course-primary");
  });

  it("invalidates the surface editor only for its consumed persisted, preview, editor, and projection inputs", () => {
    const tracker = new RenderRevisionTracker();
    const course = DEFAULT_STATE.course;
    const stableHeight = () => 0;
    const stableDraft = [{ x: 1, y: 1 }];
    const dependencies = (
      overrides: Partial<Parameters<typeof surfaceEditorRevisionDependencies>[0]> = {},
    ) => ({
      atmosphere: [],
      surfaceCare: [],
      structuresProps: [],
      playerProCollection: [],
      naturalProps: [],
      surfaceEditor: surfaceEditorRevisionDependencies({
        width: course.width,
        height: course.height,
        tiles: course.tiles,
        elevations: course.elevations,
        greenSurface: course.greenSurface,
        previewSurface: undefined,
        editorMode: "PAINT",
        showGridOverlays: false,
        graphicsQuality: "high",
        colorVision: "standard",
        terrainTool: "curve",
        splineDraft: stableDraft,
        splineHover: null,
        selectedFeature: null,
        selectedNode: null,
        rotation: 0,
        surfaceHeightAt: stableHeight,
        ...overrides,
      }),
      overlaysDiagnostics: [],
      estateSurvey: [],
    });
    const initial = tracker.update(dependencies());

    expect(tracker.update(dependencies()).surfaceEditor).toBe(initial.surfaceEditor);
    expect(tracker.update({
      ...dependencies(),
      architectureOverlay: ["unrelated"],
    }).surfaceEditor).toBe(initial.surfaceEditor);
    expect(tracker.update(dependencies({ showGridOverlays: true })).surfaceEditor)
      .toBe((initial.surfaceEditor ?? 0) + 1);
    expect(tracker.update(dependencies({ splineHover: { x: 2, y: 3 } })).surfaceEditor)
      .toBe((initial.surfaceEditor ?? 0) + 2);
    expect(tracker.update(dependencies({ surfaceHeightAt: () => 0 })).surfaceEditor)
      .toBe((initial.surfaceEditor ?? 0) + 3);
    expect(tracker.update(dependencies({ elevations: [...course.elevations] })).surfaceEditor)
      .toBe((initial.surfaceEditor ?? 0) + 4);
    const preview = buildContinuousPathPlan(continuousPathFixture("straight"));
    expect(tracker.update(dependencies({ pathPreview: preview })).surfaceEditor).toBe((initial.surfaceEditor ?? 0) + 5);
    expect(tracker.update(dependencies({ pathPreview: preview, pathPreviewAffordable: false })).surfaceEditor).toBe((initial.surfaceEditor ?? 0) + 6);
    const coverage = [66];
    expect(tracker.update(dependencies({ pathPreview: preview, pathPreviewAffordable: false, pathPreviewCoverage: coverage })).surfaceEditor).toBe((initial.surfaceEditor ?? 0) + 7);
    const receipt = { epoch: 0, id: 1, key: preview.key, quoteMs: 1, keyMs: 2, buildMs: 3 };
    expect(tracker.update(dependencies({ pathPreview: preview, pathPreviewAffordable: false, pathPreviewCoverage: coverage, pathPreviewReceipt: receipt })).surfaceEditor).toBe((initial.surfaceEditor ?? 0) + 8);
  });

  it("isolates editor, terrain, marker, live, atmosphere, and viewport revisions", () => {
    const first = snapshot(DEFAULT_STATE);
    const editor = snapshot({ ...DEFAULT_STATE, selectedTerrain: "rough" });
    expect(changedRenderSystems(first, editor)).toEqual(["overlays-diagnostics"]);

    const terrain = snapshot({ ...DEFAULT_STATE, terrainVersion: 1 });
    expect(changedRenderSystems(first, terrain)).toEqual(["terrain-materials"]);

    const structures = snapshot({ ...DEFAULT_STATE, markersVersion: 1 });
    expect(changedRenderSystems(first, structures)).toEqual(["structures-props"]);

    const mobile = snapshot(DEFAULT_STATE, { mobileEntitiesRevision: 1 });
    expect(changedRenderSystems(first, mobile)).toEqual(["mobile-entities"]);

    const atmosphere = snapshot({
      ...DEFAULT_STATE,
      world: {
        ...DEFAULT_STATE.world,
        seasonal: {
          ...DEFAULT_STATE.world.seasonal!,
          calendar: {
            ...DEFAULT_STATE.world.seasonal!.calendar,
            absoluteDay: DEFAULT_STATE.world.seasonal!.calendar.absoluteDay + 1,
          },
        },
      },
    });
    expect(changedRenderSystems(first, atmosphere)).toEqual(["atmosphere"]);

    const viewport = snapshot(DEFAULT_STATE, { viewportInputRevision: 1 });
    expect(changedRenderSystems(first, viewport)).toEqual(["viewport-input"]);
  });
});


describe("surface path preview geometry cache", () => {
  it("preserves exact fresh-plan output through width reversals and intersecting edits", () => {
    const narrow = authoredPathFixture(undefined, 1.5);
    const wide = authoredPathFixture(undefined, 2.5);
    const crossing = structuredClone(narrow);
    for (let y = 1; y < 12; y++) crossing.tiles[y * crossing.width + 6] = "path";
    const sources = [narrow, wide, narrow, crossing, wide, crossing, undefined, narrow, continuousPathFixture("corner")];
    const resolve = createSurfacePathPreviewResolver();
    for (const source of sources) {
      const fresh = source ? buildContinuousPathPlan(source) : null;
      expect(resolve(source)).toStrictEqual(fresh);
    }
  });

  it("reuses identical inputs across frame, camera, quality and quote-only renders", () => {
    const source = continuousPathFixture("straight");
    const build = vi.fn(buildContinuousPathPlan);
    const resolve = createSurfacePathPreviewResolver(build);
    const first = resolve(source);
    for (const rotation of [0, 1, 2, 3] as const) {
      const snapshot = { rotation, quality: "low", cash: rotation * 100, source: { ...source, tiles: [...source.tiles] } };
      expect(resolve(snapshot.source)).toBe(first);
    }
    expect(build).toHaveBeenCalledTimes(1);
    const changed = { ...source, tiles: [...source.tiles] }; changed.tiles[4 * source.width + 11] = "path";
    expect(resolve(changed)).not.toBe(first); expect(build).toHaveBeenCalledTimes(2);
    expect(resolve(undefined)).toBeNull();
    expect(resolve(changed)).not.toBe(first); expect(build).toHaveBeenCalledTimes(3);
  });
});


describe("observed path preview resolver", () => {
  it("measures actual key/build calls and preserves their receipt through repeated same-key calculations", () => {
    resetPathPreviewTelemetry();
    const source = continuousPathFixture("straight"); const plan = buildContinuousPathPlan(source); const build = vi.fn(() => plan);
    const ticks = [0, 2, 2, 9, 10, 12]; const now = vi.fn(() => ticks.shift()!);
    const owner = createPathPreviewMeasurement(); const resolve = createSurfacePathPreviewResolver(build, owner.observe, now);
    expect(resolve(source)).toBe(plan); const receipt = owner.receipt(3)!;
    expect(receipt).toMatchObject({ keyMs: 2, buildMs: 7, quoteMs: 3 });
    expect(resolve({ ...source, tiles: [...source.tiles] })).toBe(plan);
    expect(owner.receipt(99)).toEqual({ ...receipt, keyMs: 4 }); expect(build).toHaveBeenCalledTimes(1);
    expect(completePathPreviewCompute(owner.receipt(99)!, 5, 11)).toBe(true);
    expect(pathPreviewTelemetrySnapshot()).toMatchObject({ resolutionCount: 2, buildCount: 1, completedCount: 1 });
  });

  it("counts failed builder invocations and retries without inventing a completed sample", () => {
    resetPathPreviewTelemetry(); const source = continuousPathFixture("straight"); const plan = buildContinuousPathPlan(source);
    const build = vi.fn().mockImplementationOnce(() => { throw new Error("build failed"); }).mockReturnValueOnce(plan);
    const owner = createPathPreviewMeasurement(); let tick = 0;
    const resolve = createSurfacePathPreviewResolver(build, owner.observe, () => ++tick);
    expect(() => resolve(source)).toThrow("build failed");
    expect(owner.receipt(3)).toBeNull(); expect(pathPreviewTelemetrySnapshot()).toMatchObject({ buildCount: 1, failedBuildCount: 1, completedCount: 0 });
    expect(resolve(source)).toBe(plan); expect(owner.receipt(3)).not.toBeNull();
    expect(pathPreviewTelemetrySnapshot()).toMatchObject({ buildCount: 2, failedBuildCount: 1, completedCount: 0 });
  });

  it("keeps the original unobserved API free of instrumentation clock calls", () => {
    const source = continuousPathFixture("straight"); const plan = buildContinuousPathPlan(source);
    const now = vi.fn(() => { throw new Error("unobserved clock"); });
    const resolve = createSurfacePathPreviewResolver(() => plan, undefined, now);
    expect(resolve(source)).toBe(plan); expect(resolve(source)).toBe(plan); expect(resolve(undefined)).toBeNull();
    expect(now).not.toHaveBeenCalled();
  });
});
