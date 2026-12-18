/// <reference types="vite/client" />

/** App version injected at build time from package.json (see vite.config.ts). */
declare const __APP_VERSION__: string;
/** Release and commit identifiers injected by Vite for deployment telemetry. */
declare const __APP_RELEASE__: string;
declare const __COMMIT_SHA__: string;
declare const __ZK682_STABILITY_BUILD_ID__: string;

interface ImportMetaEnv {
  readonly VITE_APP_ENVIRONMENT?: string;
  readonly VITE_BUG_REPORTING?: string;
  readonly VITE_ZK682_STABILITY_FIXTURE?: string;
}

interface Window {
  __coursecraftAnalysisWorkerBenchmark?: Promise<import("./game/analysis/benchmark").AnalysisWorkerBenchmarkReport>;
  __coursecraftDesktopPersistenceCertification?: Promise<import("./game/testing/zk682DesktopPersistenceCertification").Zk682DesktopPersistenceRendererReport>;
  coursecraftDesktop?: import("./platform/types").CourseCraftDesktopBridge;
  render_game_to_text?: () => string;
  advanceTime?: (ms: number) => void;
  __coursecraftPixiTest?: {
    viewportInputState(): import("./ui/renderer/viewportInputController").ViewportInputState | null;
    fitWholeCourse(): void;
    fitDefaultView(): void;
    sceneComposition(): import("./game/render/courseSceneComposition").CourseSceneCompositionPlanV1 | null;
    normalFrame(): import("./game/render/courseSceneCamera").CourseSceneCameraFrame | null;
    cameraTransform(): {
      world: {
        position: { x: number; y: number };
        pivot: { x: number; y: number };
        scale: { x: number; y: number };
      };
      camera: {
        center: { x: number; y: number };
        targetCenter: { x: number; y: number };
        zoom: number;
        targetZoom: number;
      };
    } | null;
    activeFlagGeometry(): {
      anchor: { x: number; y: number };
      bounds: { x: number; y: number; width: number; height: number };
    } | null;
    activeShotDestinationGeometry(): Array<{
      index: number;
      point: { x: number; y: number };
      role: "landing" | "approach" | "pin";
      bounds: { x: number; y: number; width: number; height: number };
    }>;
    viewport(): { width: number; height: number } | null;
    tileToScreen(x: number, y: number): { x: number; y: number } | null;
    openingPreview(): { targetIds: number[]; outlineCount: number } | null;
    screenToTile(x: number, y: number): { x: number; y: number } | null;
    screenToWorld(x: number, y: number): { x: number; y: number } | null;
    terrainStrokePointerDownCell(): { x: number; y: number } | null;
    resetTerrainStrokePointerDownCell(): void;
    surfaceCareLayer(): {
      children: number;
      workers: number;
      index: number;
      seasonalIndex: number;
      markerIndex: number;
      objectsIndex: number;
    } | null;
    terrainPreview(): import("./ui/renderer/scenes/overlaysDiagnosticsScene").TerrainPreviewRenderDiagnostics | null;
    routeOverlay(): {
      geometrySamples: number;
      semanticTargets: number;
      fullShotSegments: number;
      expectedPutts: number;
      visibleLayers: number;
    };
    playerProCollectionDisplay(): {
      rebuilds: number;
      items: readonly { label: string; x: number; y: number; zIndex: number }[];
    };
    resourceSnapshot(): {
      displayObjects: number;
      containers: number;
      sprites: number;
      graphics: number;
      meshes: number;
      text: number;
      attachedTextures: number;
      attachedTextureSources: number;
      managedTextureSources: number;
      canvasConnected: boolean;
    } | null;
    saveLoadResourceSnapshot(): import("./ui/renderer/resourceSnapshot").SaveLoadResourceSnapshot;
    rendererAtlasState(): {
      requested: {
        biome: import("./game/models/types").LandTheme;
        quality: "high" | "medium" | "low";
        season: import("./game/seasons/types").SeasonName | null;
        bundleKey: string;
        resolutionScale: number;
        seasonalVisualSignature: string;
      };
      rendered: import("./render/atlas").AtlasRenderContext & {
        resolutionScale: number;
        seasonalVisualSignature: string;
      };
      activation: import("./render/atlas").AtlasActivationSnapshot;
      residency: import("./render/atlas").AtlasResidencySnapshot;
      fallbacks: readonly import("./render/atlas").AtlasFallbackDiagnostic[];
      camera: { zoom: number; targetZoom: number; groundCoverTier: 0 | 1 | 2 };
      parklandComposable: import("./game/render/parklandComposable").ParklandComposableDiagnostics & {
        camera: { rotation: number; zoom: number; targetZoom: number };
      };
      landformDepth: {
        waterSurfaceOwners: { chunkSprites: number; chunkFoam: number; joinedMeshes: number };
        active: boolean;
        quality: "high" | "medium" | "low";
        macro: {
          active: boolean;
          maximumGrade: number;
          maximumShadowAlpha: number;
          maximumHighlightAlpha: number;
        };
        shoulderLevels: readonly number[];
        shoulderFaces: number;
        topSurfaceCrests: number;
        topSurfaceCrestLevels: readonly number[];
        surfaceForm: { mode: "material-field"; samples: number; levels: readonly number[] };
        hazards: readonly {
          terrain: "sand" | "water" | "wetland";
          topologyKey: string;
          rings: number;
          nearFaces: number;
          farFaces: number;
          minimumDropPx: number;
          maximumDropPx: number;
          floorBoundaryOwner: "shared";
          interiorFaceAreaPx: number;
        }[];
        camera: { rotation: number; zoom: number; targetZoom: number };
      };
      sharedContours: {
        authoritativeSingletonDeepRough: number;
        distinctSingletonDeepRoughFields: number;
        distinctSingletonDeepRoughBands: number;
        coalescedSingletonDeepRough: number;
        enclosedSingletonRoughToFairway: number;
        policy: {
          classification: typeof import("./game/render/terrainPresentationPolicy").TERRAIN_PRESENTATION_POLICY;
          tileSurface: readonly import("./game/models/types").Terrain[];
          organicHazard: readonly import("./game/models/types").Terrain[];
          route: readonly import("./game/models/types").Terrain[];
        };
        mappings: readonly import("./game/render/terrainPresentationPolicy").TerrainPresentationMapping[];
        authoritativeBytes: string;
        presentationBytes: string;
        authoritativeCellCounts: Readonly<Record<import("./game/models/types").Terrain, number>>;
        presentationCellCounts: Readonly<Record<import("./game/models/types").Terrain, number>>;
        authoritativeComponentCounts: Readonly<Record<import("./game/models/types").Terrain, number>>;
        presentationComponentCounts: Readonly<Record<import("./game/models/types").Terrain, number>>;
        authoritativeRingCounts: Readonly<Record<import("./game/models/types").Terrain, number>>;
        presentationRingCounts: Readonly<Record<import("./game/models/types").Terrain, number>>;
        tileSurfaceConnectedMasks: number;
      };
      layers: Record<string, number | null> | null;
      counts: {
        terrainChunks: number;
        terrainRebuilds: number;
        connectedSurfaces: number;
        connectedSurfaceOwnership: import("./ui/renderer/scenes/pathLayerOwnership").ConnectedSurfaceOwnership | null;
        structuresAndProps: number;
        naturalProps: {
          content: number;
          rebuilds: number;
          fallbackTextures: number;
          habitatMasses: number;
          habitatBedLayers: number;
        };
        dressing: number;
      } | null;
    };
    unrelatedObjectCountProbe(): { before: number; after: number };
    setZoomForTest(zoom: number): void;
    focusTileForTest(x: number, y: number, zoom: number): void;
    surfaceHeightAt(x: number, y: number): number;
    golferGrounding(id: number): {
      golfer: { x: number; y: number; segKind: string | null; segT: number };
      sample: { x: number; y: number; elevation: number };
      expected: { x: number; y: number; depth: number };
      holder: { x: number; y: number; depth: number; visible: boolean };
      feet: { x: number; y: number; anchorY: number } | null;
      shadow: { label: string; x: number; y: number; alpha: number } | null;
      sprite: { walkPhase: number; frame: string } | null;
      poolCount: number;
      activeEffects: number;
    } | null;
  };
  __coursecraftTest?: {
    getWatchedShot: ReturnType<typeof import("./hooks/useLiveSimulation").useLiveSimulation>["getWatchedShot"];
    getWatchSample(): {
      quality: import("./game/render/graphicsQuality").ResolvedGraphicsQuality;
      speed: import("./hooks/useLiveSimulation").LiveStatus["speed"];
      dayMinute: number; onCourse: number; roundsToday: number; groups: number;
      following: number | null;
      watchedShot: ReturnType<NonNullable<Window["__coursecraftTest"]>["getWatchedShot"]>;
      golfer: (Pick<import("./hooks/useLiveSimulation").SelectedGolferDetail,
        "id" | "currentHole" | "scoredHoles" | "strokes" | "scoreToPar" | "spent"> & { scores: number[] }) | null;
    };
    stabilityRuntime(): {
      dev: boolean; prod: boolean; mode: string; commit: string; buildId: string; privatePerfFixture: boolean;
      fixture: { id: string; theme: string; width: number; height: number; holes: number } | null;
    };
    enterNormalGameplayForTest(): void;
    setPinRotationForTest(rotation: import("./game/models/types").PinRotation): void;
    setGraphicsQualityFixture(quality: "high" | "medium" | "low"): void;
    setRendererThemeFixture(theme: import("./game/models/types").LandTheme): void;
    setRendererSeasonFixture(season: import("./game/seasons/types").SeasonName, phase?: "settled"): void;
    setZk330GroundingFixture(): void;
    setZk330GroundingProgress(progress: number): void;
    setZk330GroundingPause(): void;
    setZk330CaptureState(rotation: 0 | 1 | 2 | 3, quality: "high" | "medium" | "low"): void;
    zk330GroundingEvidence(): { validBridgeCrossing: boolean; blockedWaterBank: boolean };
    weekCloseState(): { speed: "paused" | "1x" | "2x" | "4x"; week: number };
    state(): {
      screen: string;
      screenBase: "title" | "setup-wizard" | "loading" | "in-game";
      paused: boolean;
      modal: "options" | "save-load" | "golfopedia" | "scenario-select" | null;
      dirty: boolean;
      speed: "paused" | "1x" | "2x" | "4x";
      dayMinute: number;
      weekReportOpen: boolean;
      golferPositions: Array<[number, number, number]>;
      week: number;
      cash: number;
      terrainVersion: number;
      economyVersion: number;
      loadingContext: import("./ui/loadingBiomeContext").LoadingBiomeContext | null;
      terrainCounts: Partial<Record<import("./game/models/types").Terrain, number>>;
      courseHash: string;
    };
    seedLoadingSaveFixture(options: {
      id: string;
      theme: import("./game/models/types").LandTheme;
      week: number;
      dayIndex: number;
      omitManifestTheme?: boolean;
      deletePayload?: boolean;
    }): Promise<{
      id: string;
      context: import("./ui/loadingBiomeContext").LoadingBiomeContext;
    }>;
    returnToTitle(): void;
    terrainSurfaceState(): {
      width: number;
      height: number;
      tiles: import("./game/models/types").Terrain[];
      effectiveTiles: import("./game/models/types").Terrain[];
      treeRoughCells: Array<{ x: number; y: number }>;
      elevations: number[];
      owned: boolean[];
      facilities: Array<{
        x: number; y: number; width: number; height: number;
        access: Array<{ x: number; y: number }>;
      }>;
      holes: Array<{
        tee: { x: number; y: number } | null;
        green: { x: number; y: number } | null;
        valid: boolean;
        issues: string[];
      }>;
      obstacles: import("./game/models/types").Obstacle[];
      greenSurface: import("./game/greens/greenSurface").GreenSurfaceV1 | null;
      features: Array<{
        id: string;
        terrain: import("./game/models/types").Terrain;
        kind: "corridor" | "region";
        points: Array<{ x: number; y: number }>;
        tangents: Array<{
          in: { x: number; y: number };
          out: { x: number; y: number };
        }> | null;
        width: number | null;
        coverage: number[];
        renderRings: Array<Array<{ x: number; y: number }>>;
      }>;
    };
    m35Metrics(): import("./game/render/m35Telemetry").M35TelemetrySnapshot;
    resetM35Metrics(): void;
    setPaintCash(cash: number): void;
    setZk470PlacementFixture(actionClass: "terrain-stroke" | "tee" | "pin" | "prop" | "structure" | "occlusion-selection"): Promise<import("./game/testing/zk470PlacementFixture").Zk470PlacementTarget>;
    configureZk470PlacementAction(actionClass: "terrain-stroke" | "tee" | "pin" | "prop" | "structure" | "occlusion-selection"): void;
    zk470PlacementSnapshot(actionClass: "terrain-stroke" | "tee" | "pin" | "prop" | "structure" | "occlusion-selection"): Promise<{
      target: import("./game/testing/zk470PlacementFixture").Zk470PlacementTarget;
      selectedCell: { x: number; y: number } | null;
      handledPointerCell: { x: number; y: number } | null;
      committedCell: { x: number; y: number } | null;
      courseHash: string;
      worldHash: string;
      authoritative: {
        terrain: import("./game/models/types").Terrain;
        tee: { x: number; y: number } | null;
        pin: { x: number; y: number } | null;
        obstacle: import("./game/models/types").Obstacle | null;
        building: import("./game/models/types").Building | null;
      };
    }>;
    zk470Undo(): void;
    zk470Redo(): void;
    zk470PersistenceProbe(actionClass: "terrain-stroke" | "tee" | "pin" | "prop" | "structure" | "occlusion-selection"): Promise<{
      id: string;
      beforeHash: string;
      afterHash: string | null;
      firstDifference: { path: string; before: unknown; after: unknown } | null;
      cleanedUp: boolean;
    }>;
    advanceLiveClock(realMs: number, speed: "1x" | "2x" | "4x"): {
      dayMinute: number;
      speed: "paused" | "1x" | "2x" | "4x";
      clockRemainderMinutes: number;
    };
    setPropertyFixture(): void;
    setPlayerProFixture(options?: { shotStyles?: boolean; scenario?: "obstacle" | "water" | "slopes" | "woodland" }): void;
    setChallengeContractFixture(): Promise<void>;
    setZk731DisplayFixture(): Promise<void>;
    moveZk731DisplayVehicleToCustody(): Promise<void>;
    forceChallengeRivalWithdrawal(): Promise<void>;
    forceChallengeTieCompletion(): Promise<void>;
    setChallengeGroupRoundFixture(groupSize?: 2 | 3 | 4): void;
    setM39Fixture(): void;
    setZk688ClassicFixture(): void;
    setZk689SimulationFixture(): void;
    setZk690CampaignFixture(chapterId: string, phaseIndex?: number): void;
    setZk690LegacyRecoveryFixture(): void;
    setZk690LegacyFinaleFixture(): void;
    setCampaignObjectiveWonFixture(): void;
    advanceCampaignFixture(): void;
    showZk688AdvisorMessage(target: "pricing" | "maintenance"): void;
    pauseLiveSimulation(): void;
    takeSystemControl(system: import("./game/experience/systemControl").AdvancedSystemId): void;
    setZk687RecoveryFixture(): Promise<void>;
    advanceSystemControlDay(): {
      greenFee: number;
      propertyMode: string;
      propertySource: string;
    };
    setM52ReferenceBookmark(
      view: import("./game/testing/biomeAuthoring").BiomeReferenceView,
      rotation: import("./game/testing/biomeAuthoring").BiomeReferenceRotation,
    ): void;
    startWeekCloseFixture(weekOverride?: number): Promise<void>;
    runGoldenWeek(): Promise<{
      beforeHash: string;
      afterHash: string;
      week: number;
      cash: number;
      rounds: number;
    }>;
    runResortGoldenPath(): Promise<{
      beforeHash: string;
      afterHash: string;
      status: string;
      fulfilled: number;
      total: number;
      folioTotal: number;
      value: number;
      serviceQueue: number;
    }>;
    runM33GoldenPath(): Promise<{
      beforeHash: string;
      afterHash: string;
      strategy: string;
      status: string;
      units: number;
      households: number;
      tenure: string;
      incidentKind: string;
      complaintStatus: string;
      claimStatus: string;
      riskWithoutMitigation: number;
      riskWithMitigation: number;
      protectedEasements: number;
      realEstateRevenue: number;
      realEstateCosts: number;
      residentLocalSpend: number;
      residentMembers: number;
      cash: number;
    }>;
    validateFixture(text: string): Promise<
      | { ok: true; migratedFrom: number | null }
      | { ok: false; error: string }>;
    startTournamentFixture(): Promise<void>;
    finishTournamentFixture(): void;
    invalidateAndCancelTournamentFixture(): void;
    setM53SeasonalFixture(season: "spring" | "summer" | "autumn" | "winter"): void;
    setM53SurfaceCareFixture(
      mode?: "evidence" | "resolved" | "healthy" | "cue-only" | "mowing",
    ): void;
  };
}
