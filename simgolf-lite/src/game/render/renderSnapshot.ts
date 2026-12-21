import type { PathPreviewComputeReceipt, PathPreviewResolution } from "./pathPreviewTelemetry";
import { continuousPathPlanKey, createContinuousPathPreviewBuilder, type ContinuousPathInput, type ContinuousPathPlan } from "../paths/continuousPathPlan";
import { terrainStrokeHasChanges, type TerrainStrokePreview } from "../models/terrainStroke";
import type { GameState } from "../gameState";
import type { ColorVisionMode } from "../onboarding/profile";
import type { Course, Hole, Obstacle, Point, SurfaceFeature, TeeSet, Terrain, TerrainAuthoringTool } from "../models/types";
import type { GreenSurfaceV1 } from "../greens/greenSurface";
import type { SeasonalVisualState } from "../presentation/seasonalVisualState";
import type { PlayerPlayableRound, PlayerProPoint } from "../models/playerProTypes";
import type { IsoRotation } from "./iso";
import type { PlayerProWorldDisplayPresentation } from "../playerPro/socialPresentation";
import type { ArchitectureWarning } from "../architecture/architecture";
import type { ArchitectureOverlayRender } from "../architecture/reviewTypes";
import type { PaceAdvisorFinding } from "../live/paceHistory";
import type { OpeningPlaybackFrame, OpeningTargetTile } from "../onboarding/openingDemo";

/** Stable ownership boundaries for the Pixi scene-system migration. */
export const RENDER_SYSTEMS = [
  "terrain-materials",
  "structures-props",
  "mobile-entities",
  "overlays-diagnostics",
  "atmosphere",
  "viewport-input",
] as const;

export type RenderSystem = (typeof RENDER_SYSTEMS)[number];
export type RenderRevision = number | string;
export type RenderSystemRevisions = Readonly<Record<RenderSystem, RenderRevision>>;

/**
 * Typed renderer input derived from authoritative game state plus host-owned
 * live/viewport revisions. Systems must only observe their declared revision.
 */
export interface RenderSubsystemSnapshot {
  readonly course: Course;
  readonly revisions: RenderSystemRevisions;
}

export interface RenderSnapshotInput {
  readonly state: GameState;
  /** Live golfers, vehicles, wildlife, and transient flight state stay external to the reducer. */
  readonly mobileEntitiesRevision?: number;
  /** UI-only overlays and diagnostics not represented by `selectedTerrain`. */
  readonly overlayRevision?: number;
  /** Camera, pane size, and input-mode changes are host-owned. */
  readonly viewportInputRevision?: number;
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

/**
 * Creates the coarse-grained invalidation contract. The existing GameSession
 * version fields remain authoritative for persistent course edits; the host
 * supplies only revisions for state it already owns outside GameSession.
 */
export function createRenderSnapshot(input: RenderSnapshotInput): RenderSubsystemSnapshot {
  const { state } = input;
  const atmosphereRevision = state.world.seasonal?.calendar.absoluteDay ?? 0;
  return Object.freeze({
    course: state.course,
    revisions: Object.freeze({
      "terrain-materials": nonNegativeInteger(state.terrainVersion),
      "structures-props": nonNegativeInteger(state.markersVersion),
      "mobile-entities": nonNegativeInteger(input.mobileEntitiesRevision),
      "overlays-diagnostics": `${state.selectedTerrain}:${nonNegativeInteger(input.overlayRevision)}`,
      atmosphere: nonNegativeInteger(atmosphereRevision),
      "viewport-input": nonNegativeInteger(input.viewportInputRevision),
    }),
  });
}

/** Returns only the systems that need an update for a new snapshot. */
export function changedRenderSystems(
  previous: RenderSubsystemSnapshot | null | undefined,
  next: RenderSubsystemSnapshot,
): readonly RenderSystem[] {
  if (!previous) return RENDER_SYSTEMS;
  return RENDER_SYSTEMS.filter((system) => previous.revisions[system] !== next.revisions[system]);
}

/**
 * Concrete scene IDs hosted by PixiStage. These refine the coarse migration
 * boundaries above without creating a second renderer snapshot authority.
 */
export type RenderSceneId =
  | "terrainWater"
  | "atmosphere"
  | "surfaceCare"
  | "structuresProps"
  | "playerProCollection"
  | "mobilityEntities"
  | "liveEntities"
  | "naturalProps"
  | "habitatField"
  | "propertyAssets"
  | "holeMarkers"
  | "surfaceEditor"
  | "architectureOverlay"
  | "overlaysDiagnostics"
  | "openingPreview"
  | "estateSurvey";

type LegacyRenderSceneId = Exclude<
  RenderSceneId,
  "terrainWater" | "holeMarkers" | "surfaceEditor" | "architectureOverlay" | "propertyAssets" | "mobilityEntities" | "liveEntities" | "openingPreview" | "habitatField"
>;

/** New bounded scenes stay optional for compatibility with older test fixtures. */
export type RenderRevisions = Readonly<
  Record<LegacyRenderSceneId, number> & Partial<Record<RenderSceneId, number>>
>;

/** Canonical typed payload consumed by every hosted Pixi scene system. */
export interface RenderSnapshot {
  /** Optional Parkland arrival dressing. Never persisted in course state. */
  readonly firstFairway?: boolean;
  readonly course: Course;
  /** Natural obstacles may be previewed independently of the persisted course object. */
  readonly obstacles: readonly Obstacle[];
  readonly effectiveTiles: readonly Terrain[];
  readonly holes: readonly Hole[];
  readonly draftTee: Point | null;
  readonly draftGreen: Point | null;
  readonly rotation: IsoRotation;
  readonly seasonalVisualState?: SeasonalVisualState;
  readonly graphicsQuality: "high" | "medium" | "low";
  readonly colorVision: ColorVisionMode;
  readonly reducedMotion: boolean;
  readonly animationsEnabled: boolean;
  readonly showObstacles: boolean;
  readonly showMarkers?: boolean;
  readonly selectedTeeSet?: TeeSet;
  readonly activeTeeHoleIndex?: number;
  readonly flagColor?: string;
  /** Sampled geometry stays visual-only; semantic targets come from shotPlan. */
  readonly activePath?: readonly Point[];
  readonly activeShotDestinations?: readonly Point[];
  readonly architectureWarnings?: readonly ArchitectureWarning[];
  readonly architectureOverlay?: ArchitectureOverlayRender | null;
  readonly onArchitectureHoleSelect?: (point: Point, holeId: string) => void;
  readonly paceBottlenecks?: readonly PaceAdvisorFinding[];
  readonly showFixOverlay?: boolean;
  readonly failingCorridorSegments?: readonly Point[];
  readonly showShotPlan?: boolean;
  /** Narrow renderer-only projection; raw resort operations stay outside the snapshot. */
  readonly hasResortServicePressure?: boolean;
  /** Asset completion is a declared input for systems that resolve atlas frames. */
  readonly atlasRevision: number;
  readonly playerRound?: PlayerPlayableRound | null;
  readonly playerShotAim?: PlayerProPoint | null;
  readonly openingMarker?: OpeningPlaybackFrame | null;
  readonly openingTargets?: readonly OpeningTargetTile[];
  /** Player-visible inventory projection; never raw career or rival state. */
  readonly playerProWorldDisplay?: PlayerProWorldDisplayPresentation | null;
  readonly surveyMode: boolean;
  readonly selectedParcelId?: string | null;
  readonly worldSeed: number;
  readonly surfaceHeightAt: (x: number, y: number) => number;
  /** Optional while older scene fixtures migrate to the editor-owned payload. */
  readonly surfaceEditor?: SurfaceEditorRenderSnapshot;
  readonly revisions: RenderRevisions;
}

export type RenderRevisionDependencies = Readonly<
  Record<LegacyRenderSceneId, readonly unknown[]> &
  Partial<Record<RenderSceneId, readonly unknown[]>>
>;

export interface StructuresPropsRevisionInput {
  readonly firstFairway?: boolean;
  readonly atlasRevision: number;
  readonly course: Pick<
    Course,
    "buildings" | "decorations" | "elevations" | "height" | "property" | "theme" | "width"
  >;
  readonly effectiveTiles: readonly Terrain[];
  readonly graphicsQuality: RenderSnapshot["graphicsQuality"];
  readonly rotation: IsoRotation;
  readonly seasonalPlantsSignature: string;
}

export interface PlayerProCollectionRevisionInput {
  readonly atlasRevision: number;
  readonly course: Pick<Course, "buildings" | "elevations" | "height" | "theme" | "width">;
  readonly graphicsQuality: RenderSnapshot["graphicsQuality"];
  readonly rotation: IsoRotation;
  readonly surfaceHeightAt: RenderSnapshot["surfaceHeightAt"];
  readonly worldDisplay?: PlayerProWorldDisplayPresentation | null;
}

export interface HoleMarkersRevisionInput {
  readonly course?: Pick<Course, "theme" | "buildings" | "decorations" | "property" | "estate" | "width" | "height">;
  readonly effectiveTiles?: readonly Terrain[];
  readonly obstacles?: readonly Obstacle[];
  readonly activeTeeHoleIndex?: number;
  readonly firstTarget?: Point;
  readonly quality?: RenderSnapshot["graphicsQuality"];
  readonly frost?: number;
  readonly openingFrom?: Point;
  readonly holes: readonly Hole[];
  readonly activePinRotation: Course["activePinRotation"];
  readonly draftTee: Point | null;
  readonly draftGreen: Point | null;
  readonly selectedTeeSet?: TeeSet;
  readonly showMarkers?: boolean;
  readonly rotation: IsoRotation;
  readonly surfaceHeightAt: RenderSnapshot["surfaceHeightAt"];
  readonly flagColor?: string;
  readonly animationsEnabled: boolean;
  readonly reducedMotion: boolean;
}

export interface ArchitectureOverlayRevisionInput {
  readonly activePath?: readonly Point[];
  readonly activeShotDestinations?: readonly Point[];
  readonly activePinRotation: Course["activePinRotation"];
  readonly failingCorridorSegments?: readonly Point[];
  readonly holes: readonly Hole[];
  readonly architectureOverlay?: ArchitectureOverlayRender | null;
  readonly onArchitectureHoleSelect?: (point: Point, holeId: string) => void;
  readonly architectureWarnings?: readonly ArchitectureWarning[];
  readonly paceBottlenecks?: readonly PaceAdvisorFinding[];
  readonly showMarkers?: boolean;
  readonly showFixOverlay?: boolean;
  readonly showShotPlan?: boolean;
  readonly rotation: IsoRotation;
  readonly surfaceHeightAt: RenderSnapshot["surfaceHeightAt"];
}

export interface PropertyAssetsRevisionInput {
  readonly surveyMode?: boolean;
  readonly firstFairway?: boolean;
  readonly graphicsQuality?: RenderSnapshot["graphicsQuality"];
  readonly course: Pick<Course, "property" | "theme" | "buildings">
    & Partial<Pick<Course, "tiles" | "obstacles" | "decorations">>;
  readonly hasResortServicePressure: boolean;
  readonly rotation: IsoRotation;
  readonly surfaceHeightAt: RenderSnapshot["surfaceHeightAt"];
}

export interface MobilityEntitiesRevisionInput {
  readonly course: Pick<Course, "activeCourseId" | "buildings" | "layouts" | "m51">;
  readonly rotation: IsoRotation;
  readonly surfaceHeightAt: RenderSnapshot["surfaceHeightAt"];
}

export interface HabitatFieldRevisionInput {
  readonly atlasRevision: number;
  readonly course: Course;
  readonly effectiveTiles: readonly Terrain[];
  readonly obstacles: readonly Obstacle[];
  readonly holes: readonly Hole[];
  readonly worldSeed: number;
  readonly graphicsQuality: RenderSnapshot["graphicsQuality"];
  readonly colorVision: ColorVisionMode;
  readonly rotation: IsoRotation;
  readonly surfaceHeightAt: RenderSnapshot["surfaceHeightAt"];
}

export interface TerrainWaterRevisionInput {
  readonly shoreSignature?: string;
  readonly atlasRevision: number;
  readonly course: Pick<
    Course,
    | "buildings"
    | "elevations"
    | "estate"
    | "height"
    | "holes"
    | "property"
    | "surfaceCare"
    | "surfaceIntent"
    | "theme"
    | "tiles"
    | "width"
  >;
  readonly effectiveTiles: readonly Terrain[];
  readonly graphicsQuality: RenderSnapshot["graphicsQuality"];
  readonly colorVision: ColorVisionMode;
  readonly reducedMotion: boolean;
  readonly seasonalVisualState?: SeasonalVisualState;
  readonly terrainPatterns: boolean;
  readonly worldSeed: number;
  readonly rotation: IsoRotation;
}

/** Exact physical/material inputs owned by the atomic terrain+water scene. */
export function terrainWaterRevisionDependencies(
  input: TerrainWaterRevisionInput,
): readonly unknown[] {
  const { course } = input;
  return [
    input.shoreSignature,
    input.atlasRevision,
    course.buildings,
    course.elevations,
    course.estate,
    course.height,
    course.holes,
    course.property?.assets,
    course.surfaceCare,
    course.surfaceIntent,
    course.theme,
    course.tiles,
    course.width,
    input.effectiveTiles,
    input.graphicsQuality,
    input.colorVision,
    input.reducedMotion,
    input.seasonalVisualState,
    input.terrainPatterns,
    input.worldSeed,
    input.rotation,
  ];
}

export type SurfaceEditorMode = "PAINT" | "HOLE_WIZARD" | "OBSTACLE" | "SCULPT" | "BUILDING" | "DECOR";

/** Existing tile quote plus the exact post-edit path input; transient, never saved. */
export type SurfaceEditorTerrainPreview = TerrainStrokePreview & {
  readonly surfaceFeature?: SurfaceFeature;
  readonly pathSource?: ContinuousPathInput;
  readonly pathQuoteMs?: number;
  /** Old/new accepted coverage touched by this edit, never the whole network. */
  readonly pathAffectedCoverage?: readonly number[];
  readonly surfaceCommitAllowed?: boolean;
};

export function terrainQuoteInstructionKey(preview: SurfaceEditorTerrainPreview) {
  const canApply = preview.previewKind === "surface-edit"
    ? preview.surfaceCommitAllowed === true
    : terrainStrokeHasChanges(preview);
  return preview.affordable && canApply
    ? "terrainStroke.instructions" : "terrainStroke.noChangeInstructions";
}

/** Cache only geometry inputs; camera, ticker and affordability never rebuild G. */
export function createSurfacePathPreviewResolver(
  build?: (source: ContinuousPathInput) => ContinuousPathPlan,
  observe?: (resolution: PathPreviewResolution) => void,
  now: () => number = () => performance.now(),
) {
  let previous: ContinuousPathPlan | null = null;
  let previewBuild: typeof build;
  return (source: ContinuousPathInput | undefined): ContinuousPathPlan | null => {
    if (!source) { previous = null; previewBuild = undefined; return null; }
    const keyStartedAt = observe ? now() : 0;
    const key = continuousPathPlanKey(source);
    const keyMs = observe ? now() - keyStartedAt : 0;
    if (previous?.key === key) {
      observe?.({ key, keyMs, buildMs: 0, built: false, succeeded: true });
      return previous;
    }
    const buildStartedAt = observe ? now() : 0;
    let succeeded = false;
    try {
      previous = (build ?? (previewBuild ??= createContinuousPathPreviewBuilder()))(source);
      succeeded = true;
      return previous;
    } finally {
      // Count real invocations even when a build throws or its render is discarded.
      observe?.({ key, keyMs, buildMs: now() - buildStartedAt, built: true, succeeded });
    }
  };
}

/** Exact persisted, preview, editor, and projection inputs read by the surface-editor scene. */
export interface SurfaceEditorRenderSnapshot {
  readonly width: number;
  readonly height: number;
  readonly tiles: readonly Terrain[];
  readonly elevations: readonly number[];
  readonly greenSurface?: GreenSurfaceV1;
  readonly previewSurface?: GreenSurfaceV1;
  readonly editorMode: SurfaceEditorMode;
  readonly showGridOverlays: boolean;
  readonly graphicsQuality: RenderSnapshot["graphicsQuality"];
  readonly colorVision: ColorVisionMode;
  readonly terrainTool: TerrainAuthoringTool;
  readonly splineDraft: readonly Point[];
  readonly splineHover: Point | null;
  readonly selectedFeature: SurfaceFeature | null;
  readonly selectedNode: number | null;
  readonly pathPreview?: ContinuousPathPlan | null;
  readonly pathPreviewAffordable?: boolean;
  readonly pathPreviewCoverage?: readonly number[];
  readonly pathPreviewReceipt?: PathPreviewComputeReceipt | null;
  readonly rotation: IsoRotation;
  readonly surfaceHeightAt: RenderSnapshot["surfaceHeightAt"];
}

export type SurfaceEditorRevisionInput = SurfaceEditorRenderSnapshot;

export function surfaceEditorRevisionDependencies(
  input: SurfaceEditorRevisionInput,
): readonly unknown[] {
  return [
    input.width,
    input.height,
    input.tiles,
    input.elevations,
    input.greenSurface,
    input.previewSurface,
    input.editorMode,
    input.showGridOverlays,
    input.graphicsQuality,
    input.colorVision,
    input.terrainTool,
    input.splineDraft,
    input.splineHover,
    input.selectedFeature,
    input.selectedNode,
    input.pathPreview,
    input.pathPreviewAffordable,
    input.pathPreviewCoverage,
    input.pathPreviewReceipt,
    input.rotation,
    input.surfaceHeightAt,
  ];
}

/** Exact physical/presentation inputs consumed by property asset footprints. */
export function propertyAssetsRevisionDependencies(
  input: PropertyAssetsRevisionInput,
): readonly unknown[] {
  const arrival = input.course.property?.assets.some(a => a.kind === "road" || a.kind === "parking" || a.kind === "overflow_parking");
  return [
    Boolean(input.surveyMode),
    arrival && input.course.tiles,
    arrival && input.course.decorations,
    arrival && input.course.obstacles,
    arrival && input.graphicsQuality,
    input.course.property?.assets,
    input.course.property?.units,
    input.course.property?.arrivalVersion,
    input.course.buildings,
    Boolean(input.firstFairway),
    input.course.theme,
    Boolean(input.hasResortServicePressure),
    input.rotation,
    input.surfaceHeightAt,
  ];
}

/** Exact static authority consumed by the tick-driven M51 mobility scene. */
export function mobilityEntitiesRevisionDependencies(
  input: MobilityEntitiesRevisionInput,
): readonly unknown[] {
  return [
    input.course.m51,
    input.course.buildings,
    input.course.activeCourseId ?? input.course.layouts?.[0]?.id ?? "course-primary",
    input.rotation,
    input.surfaceHeightAt,
  ];
}

/** Exact plan, atlas, palette, and projection inputs consumed by habitatField. */
export function habitatFieldRevisionDependencies(
  input: HabitatFieldRevisionInput,
): readonly unknown[] {
  return [
    input.atlasRevision,
    // A bench changes the authored props, not the habitat geometry.
    input.course.name,
    input.course.width,
    input.course.height,
    input.course.theme,
    input.course.buildings,
    input.course.elevations,
    input.effectiveTiles,
    input.obstacles,
    input.holes,
    input.worldSeed,
    input.graphicsQuality,
    input.colorVision,
    input.rotation,
    input.surfaceHeightAt,
  ];
}

/** Exact inputs consumed by route, Architecture-review, pace, and corridor decals. */
export function architectureOverlayRevisionDependencies(
  input: ArchitectureOverlayRevisionInput,
): readonly unknown[] {
  return [
    input.activePath,
    input.activeShotDestinations,
    input.activePinRotation ?? "A",
    input.failingCorridorSegments,
    input.holes,
    input.architectureOverlay,
    input.onArchitectureHoleSelect,
    input.architectureWarnings,
    input.paceBottlenecks,
    input.showMarkers !== false,
    Boolean(input.showFixOverlay),
    Boolean(input.showShotPlan),
    input.rotation,
    input.surfaceHeightAt,
  ];
}

/** Exact physical/presentation inputs consumed by tee, cup, draft, and flag visuals. */
export function holeMarkersRevisionDependencies(
  input: HoleMarkersRevisionInput,
): readonly unknown[] {
  return [
    input.holes,
    input.course?.theme,
    input.course?.width,
    input.course?.height,
    input.course?.buildings,
    input.course?.decorations,
    input.course?.property?.assets,
    input.course?.property?.easements,
    input.course?.estate,
    input.effectiveTiles,
    input.obstacles,
    input.activeTeeHoleIndex,
    input.firstTarget?.x,
    input.firstTarget?.y,
    input.quality,
    input.frost,
    input.activePinRotation ?? "A",
    input.draftTee,
    input.draftGreen,
    input.selectedTeeSet ?? "member",
    input.showMarkers !== false,
    input.rotation,
    input.surfaceHeightAt,
    input.flagColor ?? "#d9534f",
    input.openingFrom?.x,
    input.openingFrom?.y,
    input.animationsEnabled,
    input.reducedMotion,
  ];
}

/** Exact visible and physical inputs consumed by the Player Pro display scene. */
export function playerProCollectionRevisionDependencies(
  input: PlayerProCollectionRevisionInput,
): readonly unknown[] {
  return [
    input.atlasRevision,
    input.course.buildings,
    input.course.elevations,
    input.course.height,
    input.course.theme,
    input.course.width,
    input.graphicsQuality,
    input.rotation,
    input.surfaceHeightAt,
    input.worldDisplay?.revision ?? "player-pro-display:none",
  ];
}

/** Exact physical/presentation inputs consumed by the authored-props scene. */
export function structuresPropsRevisionDependencies(
  input: StructuresPropsRevisionInput,
): readonly unknown[] {
  const { course } = input;
  return [
    input.atlasRevision,
    course.buildings,
    course.decorations,
    Boolean(input.firstFairway),
    course.elevations,
    course.height,
    course.property?.assets,
    course.theme,
    course.width,
    input.effectiveTiles,
    input.graphicsQuality,
    input.rotation,
    input.seasonalPlantsSignature,
  ];
}

function dependenciesChanged(
  previous: readonly unknown[] | undefined,
  next: readonly unknown[],
): boolean {
  if (!previous || previous.length !== next.length) return true;
  return next.some((value, index) => !Object.is(value, previous[index]));
}

/**
 * Converts React/input identities into explicit, monotonic scene revisions.
 * Each scene owns its dependency list, so adding a system does not broaden
 * invalidation for existing layers.
 */
export class RenderRevisionTracker {
  private dependencies: Partial<Record<RenderSceneId, readonly unknown[]>> = {};
  private revisions: RenderRevisions = {
    terrainWater: 0,
    atmosphere: 0,
    surfaceCare: 0,
    structuresProps: 0,
    playerProCollection: 0,
    naturalProps: 0,
    overlaysDiagnostics: 0,
    estateSurvey: 0,
  };

  update(next: RenderRevisionDependencies): RenderRevisions {
    let revisions = this.revisions;
    for (const scene of Object.keys(next) as RenderSceneId[]) {
      const sceneDependencies = next[scene];
      if (!sceneDependencies) continue;
      if (!dependenciesChanged(this.dependencies[scene], sceneDependencies)) continue;
      if (revisions === this.revisions) revisions = { ...this.revisions };
      revisions = { ...revisions, [scene]: (revisions[scene] ?? 0) + 1 };
      this.dependencies[scene] = [...sceneDependencies];
    }
    this.revisions = revisions;
    return revisions;
  }
}
