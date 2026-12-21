import { PracticeGolferInspector, type PracticeGolferDetail } from "./playerPro/PracticeGolferInspector";
import { pickPracticeGolfer, type PracticeGallery } from "./playerPro/practiceGallery";
import type { RegularGolfer } from "../game/livingClub/types";
import { nativeCrownScale, fallbackFoliage } from "./renderer/scenes/nativeFoliage";
import { trunkAnchor } from "./renderer/scenes/plantingArt";
import type { GreenTreeHighlight } from "./greenTreeReviewModel";
import { indexPaintPreview } from "../game/render/parklandSightlines";
import type { PlacementContext, PlacementReceipt } from "../game/render/placementFeedback";
import { createPathPreviewMeasurement, pathPreviewTelemetrySnapshot } from "../game/render/pathPreviewTelemetry";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
// Pixi's strict-CSP adapter replaces runtime-generated shader/uniform
// functions with static implementations. Keep this before renderer startup so
// Workers deployments can retain a script-src policy without 'unsafe-eval'.
import "pixi.js/unsafe-eval";
import { LoadingCard } from "./appShell/LoadingCard";
import { loadCourseSceneModules } from "./courseSceneModules";
import { createRendererResourceSnapshots } from "./renderer/resourceSnapshot";
import type { FirstCourseRender } from "../game/render/firstCourseRender";
import { currentM27PhaseObservation, startM27PhaseObservation } from "../game/render/m27PhaseObservation.mjs";
import { destroySceneSubtree } from "../game/render/destroySceneSubtree";
import { releaseIdleGraphicsPools } from "../game/render/releaseIdleGraphicsPools";
import * as PIXI from "pixi.js";
import { courseAntialias } from "./renderer/courseAntialias";
import { createFlagAnchorReporter, projectCanvasAnchor, type FlagCanvasAnchor } from "./renderer/flagCanvasAnchor";
import { ShotLandingReadout } from "./playerPro/ShotLandingReadout";
import { landingReadoutMetrics, placeLandingReadout, type ReadoutRect } from "./playerPro/landingReadout";
import { getPinPosition, resolveCourseSetup } from "../game/models/courseSetup";
import type { ConcessionType, Course, DecorationKind, DecorationRotation, Hole, Obstacle, Point, StaffMember, SurfaceFeature, TeeSet, Terrain, TerrainAuthoringTool } from "../game/models/types";
import type { ShotRoutePresentation } from "../game/presentation/shotRoutePresentation";
import type { GolferRenderData } from "../game/live/types";
import type { PlayerPlayableRound, PlayerProPoint } from "../game/models/playerProTypes";
import type { PlayerShotPreview } from "../game/playerPro/playerPro";
import type { PlayerShotPlaybackFrame } from "../game/playerPro/shotPlayback";
import type { PlayerProWorldDisplayPresentation } from "../game/playerPro/socialPresentation";
import type { SeasonName } from "../game/seasons/types";
import type { SeasonalVisualState } from "../game/presentation/seasonalVisualState";
import type { CameraState, IsoCameraSnapshot, SavedCourseCamera } from "../game/render/camera";
import {
  ELEVATION_STEP_PX,
  TILE_H,
  TILE_W,
  isoDepth,
  tileCenterIso,
  unrotateWorld,
  worldToIso,
  type IsoRotation,
} from "../game/render/iso";
import {
  atlasActivationSnapshot,
  atlasFallbackDiagnostics,
  atlasResidencySnapshot,
  getLandscapeMaterialField,
  isActiveOpaqueParklandField,
  getParklandComposableField,
  getParklandComposableRuntime,
  getPathMaterialField,
  getPropFrame,
  getTerrainDetailFrame,
  getTerrainFrame,
  golfersAtlasReady,
  loadAtlases,
  prefetchCourseBaseAtlas,
  supersedePendingAtlasLoad,
  type AtlasRenderContext,
} from "../render/atlas";
import type {
  FineGreenBrush,
  FineGreenRadius,
  FineGreenSculptPreview,
} from "../game/greens/fineGreenSculpt";
import { formatQuote } from "../i18n/format";
import type { MessageKey } from "../i18n/catalog";
import { useI18n } from "../i18n/useI18n";
import { ELEVATION_MAX, getElevation } from "../game/models/elevation";
import { TERRAIN_PALETTES, terrainPattern } from "../accessibility/terrainPalettes";
import type { ColorVisionMode } from "../game/onboarding/profile";
import type { ResortOperations } from "../game/property/types";
import type { Keybindings } from "../accessibility/keybindings";
import { buildFlyoverKeys } from "../game/render/flyover";
import { colorCss, mixColor, terrainMaterialSeed } from "../game/render/terrainMaterialColors";
import { compactedPathSize, paintCompactedPath, PARKLAND_PATH_COLOR } from "../game/render/compactedPathMaterial";
import { prepareParklandPath, preparedParklandPath } from "../game/render/prepareParklandPath";
import { recordM35Metric } from "../game/render/m35Telemetry";
import { computeAutoPar, computeHoleDistanceTiles } from "../game/sim/holeMetrics";
import { getBiomeDefinition } from "../game/models/biomes";
import type { ArchitectureReferencePlan } from "../game/architecture/referencePlan";
import { AUTOTILE_DIRECTIONS, autotileFeatures, rotateAutotileMask } from "../game/render/autotile";
import {
  TERRAIN_KINDS,
  getTerrainMaterial,
  mowingShadeAt,
  pickTerrainBaseFrame,
  terrainBoundaryFor,
  terrainTransitionFrame,
  waterShimmerPhase,
} from "../game/render/terrainMaterials";
import { deriveGroundCover, visibleGroundCoverTier } from "../game/render/groundCover";
import type { ParklandComposableDiagnostics } from "../game/render/parklandComposable";
import type { ParklandOrderedRelief, ParklandOrderedSelection } from "../game/render/parklandOrderedSelection";
import { deriveTerrainDetail } from "../game/render/terrainDetails";
import {
  seasonalTerrainTreatment,
  type SeasonalTerrainTreatment,
} from "../game/render/seasonalTerrainPresentation";
import {
  hillReliefStrength,
  terrainReliefStyle,
  terrainSurfaceInsetPx,
  type TerrainReliefStyle,
} from "../game/render/terrainRelief";
import {
  buildVisualHeightfield,
  createLandscapeComponentCache,
  sameTerrainTiles,
  joinPondMargins,
  maintainedChunkUnderlay,
  sampleLandscapeSurfaceHeight,
  sampleVisualHeight,
  shouldRenderLegacyElevationFace,
  type LandscapeComponent,
} from "../game/render/landscapeGeometry";
import { createWasteAreaFieldCache } from "../game/render/wasteAreaField";
import { puttingDirection, puttingPixel, puttingPlot, puttingUv } from "../game/render/puttingCut";
import { bankAllowances, bankPatches, shoreCanopy, shoreCover } from "../game/render/pondFringe";
import { addPondReflections, bankWeathering, createBankRamp, paintBankPatch, paintShoreCover, pondSurface, withMarshPatches } from "./renderer/scenes/pondShore";
import { bunkerContactRings, bunkerDepthAtWorld } from "../game/render/bunkerContact";
import { BANK_RAMP_SIZE, bankExposure, parklandBunkerRamp, pondFloor, sunlitBunkerFloor } from "../game/render/parklandBankFinish";
import { buildHazardBankFacePlan, hazardChunkUnderlay, hazardDepthProfile, isInteriorBankFacingViewer } from "../game/render/hazardDepth";
import { buildLandscapeBoundaryRuns } from "../game/render/landscapeEdges";
import { buildSignedContourRibbons, shouldProjectContourRibbon } from "../game/render/contourRibbons";
import {
  buildHazardVisualRings,
  classifyBunkerVisualType,
} from "../game/render/bunkerShapes";
import { prepareLandform } from "../game/render/prepareLandform";
import { createLandformLightingCache, macroLandformTiles } from "../game/render/macroLandform";
import { createMacroLandformMeshCache } from "../game/render/macroLandformMesh";
import { buildLandformLevels } from "../game/render/landformGeometry";
import { isMaintained } from "../game/render/materialFields";
import type { TerrainPresentationDiagnostics } from "../game/render/terrainPresentationPolicy";
import { buildContinuousPathPlan } from "../game/paths/continuousPathPlan";
import {
  buildPathMaterialScenePlan,
  continuousPathGroundHeight,
  createContinuousPathContactSampler,
  pathMaterialLayerMesh,
  pathUnderlayForRenderer,
} from "./renderer/scenes/pathMaterialScene";
import { drawPathVerge, drawVergeClump, pathPlanting } from "./renderer/scenes/pathVerge";
import { createPathLayerOwnership } from "./renderer/scenes/pathLayerOwnership";
import {
  pickNaturalProp,
} from "../game/render/naturalProps";
import {
  seasonalPlantClimate,
  seasonalPlantPresentation,
  seasonalPlantSceneSignature,
} from "../game/render/seasonalPlants";
import { T } from "../i18n/T";
import type { ArchitectureWarning } from "../game/architecture/architecture";
import type { ArchitectureOverlayRender } from "../game/architecture/reviewTypes";
import {
  SCENIC_CAMERA_MARGIN_TILES,
  SCENIC_GENERATION_BLEED_TILES,
  SCENIC_PLANE_TILES,
  clampScenicCameraCenter,
  generateScenicSurround,
  isScenicOceanPoint,
  scenicNaturalTerrain,
  type CoastEdge,
  type ScenicPatchKind,
} from "../game/render/scenicSurround";
import type { PaceAdvisorFinding } from "../game/live/paceHistory";
import {
  courseWithEffectiveSurfaces,
  normalizeSurfaceCareState,
  surfaceCarePresentationSignature,
  surfaceCareTopology,
  surfaceCareVisualSignatures,
} from "../game/conditions/surfaceCare";
import {
  type SurfaceEditorTerrainPreview,
  createSurfacePathPreviewResolver,
  RenderRevisionTracker,
  architectureOverlayRevisionDependencies,
  habitatFieldRevisionDependencies,
  holeMarkersRevisionDependencies,
  mobilityEntitiesRevisionDependencies,
  playerProCollectionRevisionDependencies,
  propertyAssetsRevisionDependencies,
  structuresPropsRevisionDependencies,
  surfaceEditorRevisionDependencies,
  terrainQuoteInstructionKey,
  terrainWaterRevisionDependencies,
  type RenderSnapshot,
} from "../game/render/renderSnapshot";
import { SceneSystemHost } from "./renderer/SceneSystemHost";
import { createSceneCompositionForSync, type SourceSceneComposition } from "./renderer/scenes/projectedSceneComposition";
import { createOpeningPreviewSceneSystem, type OpeningSubject } from "./renderer/scenes/openingPreviewScene";
import type { AtmosphereSceneSystem } from "./renderer/scenes/atmosphereScene";
import {
  createSurfaceCareSceneSystem,
  type SurfaceCareWorkerSprite,
} from "./renderer/scenes/surfaceCareScene";
import type { StructuresPropsSceneSystem, StableSceneDecalLayers } from "./renderer/scenes/structuresPropsScene";
import type { NaturalPropsSceneSystem } from "./renderer/scenes/naturalPropsScene";
import type { HabitatFieldSceneSystem } from "./renderer/scenes/habitatFieldScene";
import type { PlayerProCollectionSceneSystem } from "./renderer/scenes/playerProCollectionScene";
import type { HoleMarkersSceneSystem } from "./renderer/scenes/holeMarkersScene";
import type { OverlaysDiagnosticsSceneSystem } from "./renderer/scenes/overlaysDiagnosticsScene";
import { createEstateSurveySceneSystem } from "./renderer/scenes/estateSurveyScene";
import { routeDestinationHierarchy } from "./renderer/scenes/routeDestinationHierarchy";
import type { ParkingClock } from "./renderer/scenes/parkingVisits";
import type { PropertyAssetsSceneSystem } from "./renderer/scenes/propertyAssetsScene";
import { createSurfaceEditorSceneSystem } from "./renderer/scenes/surfaceEditorScene";
import type { MobilityEntitiesSceneSystem } from "./renderer/scenes/mobilityEntitiesScene";
import type { LiveEntitiesSceneSystem, LiveEntityPopulation } from "./renderer/scenes/liveEntitiesScene";
import type {
  TerrainWaterChunk,
  TerrainWaterSceneSystem,
} from "./renderer/scenes/terrainWaterScene";
import type {
  ViewportInputController,
  ViewportInputConfig,
} from "./renderer/viewportInputController";

type DeferredWorldScenes = typeof import("./renderer/scenes/deferredWorldScenes");
type ViewportInputControllerModule = typeof import("./renderer/viewportInputController");
type DeriveCourseSceneComposition = typeof import("../game/render/courseSceneComposition")["deriveEditorSceneComposition"];
type DeriveCourseSceneCamera = typeof import("../game/render/courseSceneCamera")["deriveCourseSceneCamera"];

const TERRAIN_LABEL_KEYS: Record<Terrain, MessageKey> = {
  fairway: "designDock.terrain.fairway",
  rough: "designDock.terrain.rough",
  deep_rough: "designDock.terrain.deepRough",
  sand: "designDock.terrain.sand",
  waste_area: "designDock.terrain.wasteArea",
  water: "designDock.terrain.water",
  wetland: "designDock.terrain.wetland",
  green: "designDock.terrain.green",
  tee: "designDock.terrain.tee",
  path: "designDock.terrain.path",
};

const idleGraphicsPoolApi = {
  BigPool: PIXI.BigPool,
  Batcher: PIXI.Batcher,
  GraphicsContextRenderData: PIXI.GraphicsContextRenderData,
  BatchableGraphics: PIXI.BatchableGraphics,
};

const BIOME_LABEL_KEYS: Record<
  NonNullable<Course["theme"]>,
  MessageKey
> = {
  parkland: "designDock.biome.parkland",
  links: "designDock.biome.links",
  desert: "designDock.biome.desert",
};

/**
 * PixiStage — the isometric WebGL renderer for the course (ZKU-138/139).
 *
 * Layer architecture (draw order back → front):
 *
 *   stage
 *   ├─ world                ← camera transform (pan/zoom) is applied HERE and
 *   │  │                      nowhere else; all world-space content lives below
 *   │  ├─ surround          ← deterministic, non-interactive regional scenery
 *   │  ├─ terrain           ← one diamond sprite per tile (chunked in ZKU-142)
 *   │  ├─ estateSeam        ← natural full-property boundary treatment
 *   │  ├─ terrainDecals     ← tee/green markers, route/corridor overlays,
 *   │  │                      hover highlight
 *   │  ├─ objects           ← obstacles, buildings, props (depth-sorted via
 *   │  │                      zIndex = isoDepth of the ground anchor)
 *   │  └─ fx                ← live golfers/balls (dot pass — sprites in M11),
 *   │                         transient effects
 *   └─ screenOverlay        ← screen-space UI (wizard distance line);
 *                             does NOT move with the camera
 *
 * Projection: 2:1 dimetric via src/game/render/iso.ts. World-space pixel
 * coordinates inside `world` are iso projections at natural 64×32 scale; the
 * camera fits/zooms that plane to the screen. Pointer input is mapped
 * screen → iso plane → tile via the inverse camera transform + isoToTile, so
 * picking is exact at any pan/zoom.
 *
 * Camera note: with no CameraState (global editing view) the whole course is
 * auto-fitted. With a hole-edit CameraState we honor `center` and fit
 * `bounds`; the flat-renderer `zoom` scalar has different units here, so it
 * is intentionally not reused (free camera control lands in ZKU-141).
 *
 * Camera (ZKU-141): free camera owned by this component — drag-to-pan
 * (middle/right button), wheel zoom-to-cursor, WASD/arrow pan, Q/E cardinal
 * rotation with a short rigid screen-space tween that snaps to the true
 * re-projection on completion. A hole-edit CameraState prop sets the glide
 * target (center + bounds-fit zoom); user input afterwards adjusts freely
 * and reports the new center via onCameraUpdate.
 *
 * Elevation (ZKU-144): tile tops are offset by elevation, tinted by a
 * NW-sun slope shade, and exposed south/east cliff faces are drawn as dirt
 * quads. Picking iterates elevation levels front-to-back so clicking a
 * raised tile selects it, not the tile geometrically behind it.
 */

const COLORS: Record<Terrain, number> = {
  fairway: 0x4fa64f,
  rough: 0x2f7a36,
  deep_rough: 0x1f5f2c,
  sand: 0xd7c48a,
  waste_area: 0x9f8153,
  water: 0x2b7bbb,
  wetland: 0x477b68,
  green: 0x5dbb6a,
  tee: 0x8b6b4f,
  path: 0x8f8f8f,
};

// Legacy/error fallback shading; normal parkland rendering uses authored art.
const EDGE_DARKEN = 0.88;

const ROUTE_LABEL = "route-overlay";
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 8;

const SCENIC_COLORS: Record<NonNullable<Course["theme"]>, {
  base: number;
  ocean: number;
  road: number;
  seam: number;
  hedge: number;
  patches: Record<ScenicPatchKind, number>;
}> = {
  parkland: {
    base: 0x356a3b, ocean: 0x2d769d, road: 0xa39982, seam: 0x496f3f, hedge: 0x244f2c,
    patches: { meadow: 0x427b45, field: 0x71864c, wood: 0x285833, scrub: 0x3b7040, dune: 0xbaa977, wash: 0x6d7550 },
  },
  links: {
    base: 0x65733e, ocean: 0x225782, road: 0x938c78, seam: 0x7d7a44, hedge: 0x46572d,
    patches: { meadow: 0x738047, field: 0x8b8852, wood: 0x44552f, scrub: 0x77763e, dune: 0xcbbd8c, wash: 0x837b55 },
  },
  desert: {
    base: 0xa77e4f, ocean: 0x3a9ec2, road: 0x8c704f, seam: 0x9a7045, hedge: 0x695638,
    patches: { meadow: 0x8c844a, field: 0xa58b58, wood: 0x6d663b, scrub: 0x8d7445, dune: 0xc49a61, wash: 0x8b6243 },
  },
};

// Dev-only logging, quiet by default (ZKU-85 convention).
const DEV_LOG = false;
function devLog(...args: unknown[]) {
  if (import.meta.env.DEV && DEV_LOG) console.log("[PixiStage]", ...args);
}

function darken(color: number, factor: number): number {
  const r = Math.round(((color >> 16) & 0xff) * factor);
  const g = Math.round(((color >> 8) & 0xff) * factor);
  const b = Math.round((color & 0xff) * factor);
  return (r << 16) | (g << 8) | b;
}

/** Shade a color: factor < 1 darkens, factor > 1 lerps toward white. */
function shade(color: number, factor: number): number {
  if (factor <= 1) return darken(color, factor);
  const t = Math.min(1, factor - 1);
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const lerp = (c: number) => Math.round(c + (255 - c) * t);
  return (lerp(r) << 16) | (lerp(g) << 8) | lerp(b);
}

/**
 * Deterministic, seamless world material used by the connected mesh. The
 * canvas is authored at the selected fidelity and repeated every eight world
 * tiles; UVs come from unrotated world coordinates, so camera rotation and
 * chunk rebuilds never move the grain.
 */
function createLandscapeMaterialTexture(
  terrain: Terrain,
  baseColor: number,
  quality: "high" | "medium" | "low",
  showPattern: boolean,
): PIXI.Texture {
  const size = quality === "high" ? 512 : quality === "medium" ? 256 : 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return PIXI.Texture.WHITE;
  context.fillStyle = colorCss(baseColor);
  context.fillRect(0, 0, size, size);

  let state = terrainMaterialSeed(terrain, baseColor);
  const random = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
  const repeatShape = (x: number, y: number, draw: (dx: number, dy: number) => void) => {
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      draw(x + ox, y + oy);
    }
  };

  const organicCount = quality === "high" ? 92 : quality === "medium" ? 52 : 24;
  for (let index = 0; index < organicCount; index++) {
    const x = random() * size;
    const y = random() * size;
    const radiusX = size * (0.035 + random() * 0.12);
    const radiusY = radiusX * (0.45 + random() * 0.9);
    const factor = 0.86 + random() * 0.28;
    context.fillStyle = colorCss(shade(baseColor, factor), 0.08 + random() * 0.12);
    repeatShape(x, y, (dx, dy) => {
      context.beginPath();
      context.ellipse(dx, dy, radiusX, radiusY, random() * Math.PI, 0, Math.PI * 2);
      context.fill();
    });
  }

  if (terrain === "fairway" || terrain === "green" || terrain === "tee") {
    const band = size / 8;
    for (let index = 0; index < 8; index++) {
      context.fillStyle = colorCss(index % 2 === 0 ? 0xffffff : 0x102010, index % 2 === 0 ? 0.035 : 0.025);
      context.fillRect(index * band, 0, band, size);
    }
  } else if (terrain === "water" || terrain === "wetland") {
    context.strokeStyle = colorCss(0xe3f2e8, terrain === "water" ? 0.22 : 0.12);
    context.lineWidth = quality === "high" ? 2 : 1.4;
    for (let index = 0; index < 18; index++) {
      const y = (index + 0.5) / 18 * size;
      context.beginPath();
      context.moveTo(-size * 0.1, y);
      context.bezierCurveTo(size * 0.2, y - 9, size * 0.32, y + 10, size * 0.58, y);
      context.bezierCurveTo(size * 0.76, y - 8, size * 0.9, y + 7, size * 1.1, y - 2);
      context.stroke();
    }
  } else {
    const flecks = quality === "high" ? 260 : quality === "medium" ? 120 : 48;
    for (let index = 0; index < flecks; index++) {
      const x = random() * size;
      const y = random() * size;
      const light = random() > 0.52;
      context.fillStyle = colorCss(light ? 0xffffff : 0x17140f, light ? 0.09 : 0.08);
      context.beginPath();
      context.ellipse(x, y, 0.6 + random() * 1.8, 0.5 + random(), random() * Math.PI, 0, Math.PI * 2);
      context.fill();
    }
  }

  if (showPattern && terrainPattern(terrain) !== "none") {
    context.strokeStyle = colorCss(0xffffff, 0.2);
    context.fillStyle = colorCss(0xffffff, 0.22);
    context.lineWidth = quality === "high" ? 3 : 2;
    const step = size / 8;
    if (terrainPattern(terrain) === "stripe") {
      for (let offset = -size; offset < size * 2; offset += step) {
        context.beginPath();
        context.moveTo(offset, 0);
        context.lineTo(offset + size, size);
        context.stroke();
      }
    } else if (terrainPattern(terrain) === "crosshatch") {
      for (let offset = -size; offset < size * 2; offset += step) {
        context.beginPath();
        context.moveTo(offset, 0);
        context.lineTo(offset + size, size);
        context.moveTo(offset + size, 0);
        context.lineTo(offset, size);
        context.stroke();
      }
    } else {
      for (let y = step / 2; y < size; y += step) for (let x = step / 2; x < size; x += step) {
        context.beginPath();
        context.arc(x, y, quality === "high" ? 3 : 2.2, 0, Math.PI * 2);
        context.fill();
      }
    }
  }

  const texture = new PIXI.Texture({ source: new PIXI.CanvasSource({ resource: canvas }) });
  texture.source.style.addressMode = "repeat";
  texture.source.style.scaleMode = "linear";
  return texture;
}

function createCompactedPathCoreTexture(
  baseColor: number,
  quality: "high" | "medium" | "low",
): PIXI.Texture {
  const size = compactedPathSize(quality);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return PIXI.Texture.WHITE;
  const pixels = baseColor === PARKLAND_PATH_COLOR ? preparedParklandPath(quality) : undefined;
  if (pixels) context.putImageData(new ImageData(pixels, size, size), 0, 0);
  else paintCompactedPath(context, baseColor, quality);
  const texture = new PIXI.Texture({ source: new PIXI.CanvasSource({ resource: canvas }) });
  texture.source.style.addressMode = "repeat";
  texture.source.style.scaleMode = "linear";
  return texture;
}

// Cliff face colors (exposed earth), lit by the fixed NW sun: the SW-facing
// (screen lower-left) face sits in shadow, the SE-facing face catches more.

export interface PixiStageProps {
  reviewedTree?: GreenTreeHighlight | null;
  firstFairway?: boolean;
  placement?: PlacementContext;
  placementReceipt?: { current: PlacementReceipt | null };
  course: Course;
  holes: Hole[];
  obstacles: Obstacle[];
  activeHoleIndex: number;
  /** Route geometry and destination markers have distinct simulation authority. */
  activeShotRoute?: ShotRoutePresentation | null;
  selectedTeeSet?: TeeSet;
  tileSize: number;
  showGridOverlays: boolean;
  surveyMode?: boolean;
  selectedParcelId?: string | null;
  architectureWarnings?: ArchitectureWarning[];
  architectureOverlay?: ArchitectureOverlayRender | null;
  onArchitectureHoleSelect?: (point: Point, holeId: string) => void;
  paceBottlenecks?: PaceAdvisorFinding[];
  /** A deliberate 1× follow retains live character poses even when the
   * adaptive graphics tier sheds environmental animation. */
  animateFollow?: boolean;
  animationsEnabled: boolean;
  graphicsQuality: "high" | "medium" | "low";
  /** Current club-calendar season; omitted legacy callers remain base-only. */
  season?: SeasonName;
  /** Transient M53 presentation inputs; independent of camera/quality state. */
  seasonalVisualState?: SeasonalVisualState;
  /** Existing accessibility setting; seasonal dressing keeps its geometry still. */
  reducedMotion?: boolean;
  /** Feeds sustained frame telemetry to the Auto quality controller. */
  onFrameTime?: (frameMs: number) => void;
  ambienceFx: boolean;
  waterAnimation: boolean;
  treeSway: boolean;
  resolutionScale: number;
  worldSeed: number;
  cameraSmoothing: boolean;
  edgeScroll: boolean;
  edgeScrollSpeed: number;
  colorVision: ColorVisionMode;
  terrainPatterns: boolean;
  keybindings: Keybindings;
  flyoverNonce: number;
  showShotPlan: boolean;
  editorMode: "PAINT" | "HOLE_WIZARD" | "OBSTACLE" | "SCULPT" | "BUILDING" | "DECOR";
  selectedBuildingType: ConcessionType;
  selectedDecorationKind?: DecorationKind;
  decorationAction: "place" | "rotate" | "remove";
  decorationRotation?: DecorationRotation;
  decorationSpan?: number;
  sculptRadius?: number;
  fineGreenBrush?: FineGreenBrush;
  fineGreenRadius?: FineGreenRadius;
  wizardStep: "TEE" | "GREEN" | "CONFIRM" | "MOVE_TEE" | "MOVE_GREEN";
  draftTee: Point | null;
  draftGreen: Point | null;
  onClickTile: (x: number, y: number) => void;
  onPreviewTerrainStroke?: (points: Point[]) => SurfaceEditorTerrainPreview;
  fullPaintQuote?: boolean;
  onCommitTerrainStroke?: (points: Point[]) => void;
  terrainTool?: TerrainAuthoringTool;
  onPreviewSurfaceFeatureEdit?: (feature: SurfaceFeature) => SurfaceEditorTerrainPreview | null;
  surfaceWidthPreview?: SurfaceEditorTerrainPreview | null;
  onSurfaceFeatureSelectionChange?: (featureId: string | null, dragging: boolean) => void;
  onCommitSurfaceFeatureEdit?: (feature: SurfaceFeature) => void;
  onPreviewFineGreenStroke?: (points: Point[]) => FineGreenSculptPreview;
  onCommitFineGreenStroke?: (points: Point[]) => void;
  selectedTerrain?: Terrain;
  worldCash?: number;
  flagColor?: string;
  cameraState?: CameraState | null;
  showFixOverlay?: boolean;
  failingCorridorSegments?: Point[];
  onCameraUpdate?: (camera: CameraState) => void;
  /** Saved active cup and selected tee in canvas-relative CSS pixels; may be offscreen. */
  onFlagAnchorChange?: (point: FlagCanvasAnchor | null) => void;
  /** Debounced world-space center used by camera-aware systems such as audio. */
  onCameraCenter?: (center: Point) => void;
  /** Throttled pan/zoom/rotation telemetry for the north-up minimap. */
  onViewChange?: (view: IsoCameraSnapshot) => void;
  /** Imperative camera destination from minimap click-to-jump. */
  cameraJump?: { center: Point; nonce: number; endpoints?: Point[]; practice?: boolean } | null;
  /** Deterministic M52 reference-camera contract exercised by browser fixtures. */
  referenceCamera?: {
    id: string;
    center: Point;
    zoom: number;
    rotation: 0 | 1 | 2 | 3;
  } | null;
  showObstacles?: boolean;
  showGolfers?: boolean;
  showMarkers?: boolean;
  golfersRef?: React.RefObject<GolferRenderData[]>;
  readLivePopulation?: () => LiveEntityPopulation;
  readParkingClock?: () => ParkingClock | null;
  liveActive?: boolean;
  onPickGolfer?: (id: number | null) => void;
  selectedGolferId?: number | null;
  followSelected?: boolean;
  onGolferFollowCanceled?: () => void;
  /** Live game-clock minute (0..840) driving ambient time-of-day effects. */
  dayMinute?: number;
  resortOperations?: ResortOperations;
  /** M36 direct-play overlay and input seam. */
  playerRound?: PlayerPlayableRound | null;
  playerShotAim?: PlayerProPoint | null;
  practicePaused?: boolean;
  /** Auto detail can reduce scenery while a player is actively watching a guest. */
  keepPracticeSelection?: boolean;
  practiceStaff?: readonly StaffMember[];
  practicePeople?: readonly RegularGolfer[];
  practiceClock?: { current: import("./renderer/scenes/practiceNeighborScene").NeighborClock | null };
  playerShotPlaybackRef?: React.RefObject<PlayerShotPlaybackFrame | null>;
  playerShotFirstPaintRef?: { current: PlayerShotPlaybackFrame | null };
  restoredCamera?: SavedCourseCamera | null;
  cameraSnapshotRef?: React.RefObject<(() => SavedCourseCamera | undefined) | null>;
  /** First normal populated root, after scene, asset and GPU initialization. */
  onFirstCoursePresented?: () => void;
  puttCloseUp?: boolean;
  onPuttCloseUpCanceled?: () => void;
  playerShotPreview?: PlayerShotPreview | null;
  openingMarker?: RenderSnapshot["openingMarker"];
  openingTargets?: RenderSnapshot["openingTargets"];
  openingWatch?: { id: string; points: readonly Point[] } | null;
  openingFollow?: boolean;
  onOpeningFollowCanceled?: () => void;
  playableShotMode?: boolean;
  /** Already-filtered, player-visible inventory dressing near the clubhouse. */
  playerProWorldDisplay?: PlayerProWorldDisplayPresentation | null;
}

interface Layers {
  world: PIXI.Container;
  surround: PIXI.Container;
  terrain: PIXI.Container;
  smoothSurfaces: PIXI.Container;
  seasonalTerrain: PIXI.Container;
  surfaceCare: PIXI.Container;
  estateSeam: PIXI.Container;
  terrainDecals: PIXI.Container;
  sceneDecals: StableSceneDecalLayers;
  surfaceEditor: PIXI.Container;
  objects: PIXI.Container;
  fx: PIXI.Container;
  screenOverlay: PIXI.Container;
}

interface PathMaterialRenderDiagnostics {
  active: boolean;
  mode: "legacy" | "continuous";
  planKey?: string;
  triangleCount?: number;
  widthRange?: { minimum: number; maximum: number };
  quality: "high" | "medium" | "low";
  componentCount: number;
  stripCount: number;
  roles: readonly ("shoulder" | "edge" | "core")[];
  textureIds: readonly string[];
  widths: { shoulder: number; edge: number };
  ownership: readonly string[];
}

interface LandformDepthDiagnostics {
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
}

const emptyLandformDepthDiagnostics = (
  quality: "high" | "medium" | "low",
): LandformDepthDiagnostics => ({
  active: false,
  quality,
  macro: {
    active: false,
    maximumGrade: 0,
    maximumShadowAlpha: 0,
    maximumHighlightAlpha: 0,
  },
  shoulderLevels: [],
  shoulderFaces: 0,
  topSurfaceCrests: 0,
  topSurfaceCrestLevels: [],
  surfaceForm: { mode: "material-field", samples: 0, levels: [] },
  hazards: [],
});

type SharedContourRenderDiagnostics = TerrainPresentationDiagnostics;

const EMPTY_SHARED_CONTOUR_DIAGNOSTICS = {
  authoritativeSingletonDeepRough: 0,
  distinctSingletonDeepRoughFields: 0,
  distinctSingletonDeepRoughBands: 0,
  coalescedSingletonDeepRough: 0,
} as SharedContourRenderDiagnostics;

function landscapeOptionsForQuality(quality: "high" | "medium" | "low") {
  const high = quality === "high";
  return { cornerRadius: high ? 0.4 : 0.32, cornerSegments: high ? 4 : 2 };
}

function effectiveSurfaceTilesForRenderer(
  tiles: Course["tiles"],
  width: number,
  height: number,
  surfaceCare: Course["surfaceCare"],
  surfaceIntent: Course["surfaceIntent"],
  estate: Course["estate"],
): Course["tiles"] {
  return courseWithEffectiveSurfaces({
    tiles,
    width,
    height,
    surfaceCare,
    surfaceIntent,
    estate,
  } as Course).tiles;
}

function visualHeightfieldForRenderer(
  tiles: Course["tiles"],
  elevations: Course["elevations"],
  width: number,
  height: number,
  buildings: Course["buildings"],
  propertyAssets: NonNullable<Course["property"]>["assets"] | undefined,
  theme: Course["theme"],
) {
  return buildVisualHeightfield({
    tiles,
    elevations,
    width,
    height,
    buildings,
    property: propertyAssets ? { assets: propertyAssets } : undefined,
    theme,
  } as Course);
}

/**
 * Chunked terrain (ZKU-142): the map is partitioned into CHUNK_TILES²-tile
 * chunks, each a static container rebuilt only when one of its tiles (or a
 * bordering tile — shading/cliffs read neighbors) changes, and culled when
 * outside the viewport. Chunk containers are added to the terrain layer in
 * back-to-front order for the current rotation.
 *
 * Note: the issue offered RenderTexture baking (cacheAsTexture) as an
 * option; deferred for now — a cached texture goes blurry past its bake
 * resolution at high zoom, and flat-tinted sprites batch into one draw
 * call anyway. Revisit with real numbers in ZKU-160 once the M10 art pass
 * multiplies per-tile sprite count.
 */
const CHUNK_TILES = 16;
const CHUNK_DEBUG = false; // dev flag: chunk borders + rebuild logging
const TERRAIN_EDGES = AUTOTILE_DIRECTIONS
  .filter(({ dx, dy }) => dx === 0 || dy === 0)
  .map(({ dx, dy }) => ({ x: dx, y: dy }));

// Keep the ownership observer on the atlas fixture, outside unrelated E2E heap measurements.
const pathLayerOwnership = import.meta.env.MODE === "e2e"
  && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("m53Fixture") === "1"
  ? createPathLayerOwnership()
  : null;

type AtlasStampedContainer = PIXI.Container & {
  __coursecraftAtlasGeneration?: number;
};

function stampAtlasGeneration(layer: PIXI.Container, generation: number): void {
  (layer as AtlasStampedContainer).__coursecraftAtlasGeneration = generation;
}

function stampedAtlasGeneration(layer: PIXI.Container): number | null {
  return (layer as AtlasStampedContainer).__coursecraftAtlasGeneration ?? null;
}

interface ActivatedRenderContext {
  readonly atlas: AtlasRenderContext;
  readonly seasonalVisualState: SeasonalVisualState | undefined;
  readonly resolutionScale: number;
}

/** Fit zoom for a world-tile bbox projected to the iso plane. */
function fitZoomForTileBounds(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  screenW: number,
  screenH: number,
  rotation: IsoRotation
): number {
  const corners = [
    worldToIso(minX, minY, 0, rotation),
    worldToIso(maxX + 1, minY, 0, rotation),
    worldToIso(maxX + 1, maxY + 1, 0, rotation),
    worldToIso(minX, maxY + 1, 0, rotation),
  ];
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  if (width <= 0 || height <= 0 || screenW <= 0 || screenH <= 0) return 1;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min((screenW * 0.95) / width, (screenH * 0.95) / height)));
}

export function PixiStage(requestedProps: PixiStageProps) {
  const { t } = useI18n();
  const onFirstCoursePresentedRef = useRef(requestedProps.onFirstCoursePresented);
  useEffect(() => { onFirstCoursePresentedRef.current = requestedProps.onFirstCoursePresented; }, [requestedProps.onFirstCoursePresented]);
  const standardPath = useMemo(() => requestedProps.course.theme === "parkland"
    && requestedProps.colorVision === "standard" && !requestedProps.terrainPatterns
    && requestedProps.course.tiles.includes("path"), [
    requestedProps.course.theme, requestedProps.course.tiles, requestedProps.colorVision, requestedProps.terrainPatterns,
  ]);
  const initialRendererConfigRef = useRef({
    resolutionScale: requestedProps.resolutionScale,
    theme: getBiomeDefinition(requestedProps.course.theme).key,
    graphicsQuality: requestedProps.graphicsQuality,
    standardPath,
    resumingPlayerFlight: requestedProps.playerRound?.phase === "flight",
    season: requestedProps.season,
    seasonalVisualState: requestedProps.seasonalVisualState,
  });
  const [renderContext, setRenderContext] = useState<ActivatedRenderContext>(() => ({
    atlas: {
      biome: initialRendererConfigRef.current.theme,
      quality: initialRendererConfigRef.current.graphicsQuality,
      season: initialRendererConfigRef.current.season ?? null,
      bundleKey: `${initialRendererConfigRef.current.theme}:${initialRendererConfigRef.current.graphicsQuality}`,
      overlayKey: null,
      generation: 0,
      requestId: 0,
      status: "activated",
    },
    seasonalVisualState: initialRendererConfigRef.current.seasonalVisualState,
    resolutionScale: initialRendererConfigRef.current.resolutionScale,
  }));
  const atlasContext = renderContext.atlas;
  const renderedCourse = useMemo<Course>(() => (
    requestedProps.course.theme === atlasContext.biome
      ? requestedProps.course
      : { ...requestedProps.course, theme: atlasContext.biome }
  ), [atlasContext.biome, requestedProps.course]);
  const initialCameraCompositionInputRef = useRef<readonly [Course, number]>([
    renderedCourse,
    requestedProps.worldSeed,
  ]);
  // All scene effects consume the last completely activated atlas context.
  // Requested adaptive-quality changes stay off-screen while their bundle is
  // loading, so Pixi never combines a new fallback terrain tier with objects
  // and dressing from the previous generation.
  const props: PixiStageProps = {
    ...requestedProps,
    course: renderedCourse,
    graphicsQuality: atlasContext.quality,
    season: atlasContext.season ?? undefined,
    seasonalVisualState: renderContext.seasonalVisualState,
    resolutionScale: renderContext.resolutionScale,
  };
  const playerShotPlaybackRef = props.playerShotPlaybackRef;
  const playerShotFirstPaintRef = props.playerShotFirstPaintRef;
  const containerRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<PIXI.Application | null>(null);
  const layersRef = useRef<Layers | null>(null);
  const sceneSystemHostRef = useRef<Pick<SceneSystemHost, "sync" | "dispose"> | null>(null);
  const atmosphereSceneRef = useRef<AtmosphereSceneSystem | null>(null);
  const naturalPropsSceneRef = useRef<NaturalPropsSceneSystem | null>(null);
  const structuresPropsSceneRef = useRef<StructuresPropsSceneSystem | null>(null);
  const openingSubjectsRef = useRef<readonly OpeningSubject[]>([]);
  const habitatFieldSceneRef = useRef<HabitatFieldSceneSystem | null>(null);
  const playerProCollectionSceneRef = useRef<PlayerProCollectionSceneSystem | null>(null);
  const holeMarkersSceneRef = useRef<HoleMarkersSceneSystem | null>(null);
  const parkingRef = useRef<PropertyAssetsSceneSystem | null>(null);
  const mobilityEntitiesSceneRef = useRef<MobilityEntitiesSceneSystem | null>(null);
  const liveEntitiesSceneRef = useRef<LiveEntitiesSceneSystem | null>(null);
  const overlaysDiagnosticsSceneRef = useRef<OverlaysDiagnosticsSceneSystem | null>(null);
  const terrainWaterSceneRef = useRef<TerrainWaterSceneSystem | null>(null);
  const deferredWorldScenesRef = useRef<DeferredWorldScenes | null>(null);
  const viewportInputControllerModuleRef = useRef<ViewportInputControllerModule | null>(null);
  const sceneCameraDeriversRef = useRef<readonly [DeriveCourseSceneComposition, DeriveCourseSceneCamera] | null>(null);
  const [courseSceneCompositionEntry, setCourseSceneCompositionEntry] = useState<SourceSceneComposition | null>(null);
  const currentCourseCompositionRef = useRef<SourceSceneComposition | null>(null);
  useLayoutEffect(() => {
    currentCourseCompositionRef.current = courseSceneCompositionEntry;
    return () => { currentCourseCompositionRef.current = null; };
  }, [courseSceneCompositionEntry]);
  const renderRevisionTrackerRef = useRef(new RenderRevisionTracker());
  const [appReady, setAppReady] = useState(false);
  const [rendererPresented, setRendererPresented] = useState(false);
  const firstCourseRenderRef = useRef<FirstCourseRender | null>(null);
  const atlasRevision = atlasContext.generation;
  const seasonalPlantsSignature = seasonalPlantSceneSignature(
    props.seasonalVisualState,
  );
  const hasResortServicePressure =
    (props.resortOperations?.dirtyRooms ?? 0)
    + (props.resortOperations?.outOfOrderRooms ?? 0) > 0;

  const pathMaterialDiagnosticsRef = useRef<PathMaterialRenderDiagnostics>({
    active: false,
    mode: "legacy",
    quality: initialRendererConfigRef.current.graphicsQuality,
    componentCount: 0,
    stripCount: 0,
    roles: ["core"],
    textureIds: ["legacy:path"],
    widths: { shoulder: 0, edge: 0 },
    ownership: [],
  });
  const sharedContourDiagnosticsRef = useRef<SharedContourRenderDiagnostics>(
    EMPTY_SHARED_CONTOUR_DIAGNOSTICS,
  );
  const parklandOrderedSelectionRef = useRef<ParklandOrderedSelection | null>(null);
  const parklandComposableDiagnosticsRef = useRef<ParklandComposableDiagnostics>(
    null as unknown as ParklandComposableDiagnostics,
  );
  const landformDepthDiagnosticsRef = useRef<LandformDepthDiagnostics>(
    emptyLandformDepthDiagnostics(initialRendererConfigRef.current.graphicsQuality),
  );
  const structureSpriteCountRef = useRef(0);
  const surfaceCareWorkersRef = useRef<SurfaceCareWorkerSprite[]>([]);
  const dayMinuteRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    dayMinuteRef.current = props.dayMinute;
  });

  // Free camera (ZKU-141): current values lerp toward targets each frame.
  // Center is in world tile coordinates so it survives rotation changes.
  const [rotation, setRotation] = useState<IsoRotation>(0);
  const viewportInputControllerRef = useRef<ViewportInputController | null>(null);
  const [flyoverCard, setFlyoverCard] = useState<{ hole: number; par: number; yards: number } | null>(null);
  const [rendererError, setRendererError] = useState(false);
  const [controllerTerrainStrokePreview, setTerrainStrokePreview] = useState<SurfaceEditorTerrainPreview | null>(null);
  const paintHover = useRef<{ tile: Point; preview: SurfaceEditorTerrainPreview; quote: typeof props.onPreviewTerrainStroke } | null>(null);
  const terrainStrokePreview = props.surfaceWidthPreview ?? controllerTerrainStrokePreview;
  const [fineGreenStrokePreview, setFineGreenStrokePreview] = useState<FineGreenSculptPreview | null>(null);
  const [clickSplineDraft, setClickSplineDraft] = useState<Point[]>([]);
  const [clickSplineHover, setClickSplineHover] = useState<Point | null>(null);
  const [selectedSurfaceFeatureId, setSelectedSurfaceFeatureId] = useState<string | null>(null);
  const [selectedSurfaceNode, setSelectedSurfaceNode] = useState<number | null>(null);
  const [surfaceEditDraft, setSurfaceEditDraft] = useState<SurfaceFeature | null>(null);

  const {
    course,
    holes,
    obstacles,
    activeHoleIndex,
    activeShotRoute,
    onClickTile,
    onPreviewTerrainStroke,
    onCommitTerrainStroke,
    onPreviewSurfaceFeatureEdit,
    onCommitSurfaceFeatureEdit,
    onSurfaceFeatureSelectionChange,
    onPreviewFineGreenStroke,
    onCommitFineGreenStroke,
    selectedTerrain,
    worldCash,
    editorMode,
    wizardStep,
    draftTee,
    draftGreen,
    cameraState,
    showFixOverlay,
    failingCorridorSegments,
    golfersRef,
    liveActive,
    onPickGolfer,
    onViewChange,
    onCameraCenter,
    selectedTeeSet,
    showGridOverlays,
    worldSeed,
  } = props;
  const [guests, setGuests] = useState<PracticeGolferDetail[]>([]);
  const [inspected, setInspected] = useState<string | null>(null);
  const [followingGuest, setFollowingGuest] = useState(false);
  const watchingGuest = !!inspected && !!props.keepPracticeSelection;
  const guestRound = props.playerRound?.practicePartner && props.showGolfers !== false
    && !props.reducedMotion && (props.animationsEnabled !== false || watchingGuest)
    && (props.playerRound.phase === "flight" || props.playerRound.phase === "awaiting_shot")
    ? props.playerRound.id : null;
  const gallery = useMemo<PracticeGallery>(() => ({ targets: [], selected: null, publish: setGuests,
    roundId: guestRound }), [guestRound]);
  const selectGuest = useCallback((id: string | null) => {
    setInspected(id);
    setFollowingGuest(false);
  }, []);
  const picked = guestRound && guests.some(person => person.id === inspected) ? inspected : null;
  const tracking = followingGuest && !cameraState && !props.referenceCamera ? picked : null;
  useLayoutEffect(() => {
    gallery.selected = picked;
    if (inspected && !picked) selectGuest(null);
  }, [gallery, inspected, picked, selectGuest]);
  useLayoutEffect(() => {
    gallery.targets.length = 0;
    setGuests([]);
    selectGuest(null);
  }, [gallery, guestRound, selectGuest]);

  // A practice guest can putt while the player's round awaits a shot.
  // Keep the design route, pace warnings and aiming bullseye off that green.
  const controlledPlay = Boolean((props.openingMarker && !onCommitTerrainStroke) || (props.playerRound
    && props.playerRound.phase !== "round_complete" && props.playerRound.phase !== "conceded"));
  const watchingPlay = controlledPlay || Boolean(tracking || props.openingMarker
    || (props.followSelected && props.selectedGolferId != null));
  const showShotPlan = props.showShotPlan && !watchingPlay;
  const paceBottlenecks = watchingPlay ? undefined : props.paceBottlenecks;
  const courseSceneComposition = courseSceneCompositionEntry?.[0] === course
    && courseSceneCompositionEntry[1] === worldSeed
    ? courseSceneCompositionEntry[2]
    : null;
  useEffect(() => {
    if (!appReady || courseSceneComposition) return;
    const derivePlan = sceneCameraDeriversRef.current?.[0];
    if (!derivePlan) return;
    const next: SourceSceneComposition = [course, worldSeed, derivePlan({ course, seed: worldSeed }, currentCourseCompositionRef.current)];
    // The scene host runs later in this same effect pass, before React
    // commits the camera state. Give both consumers the plan for this edit.
    currentCourseCompositionRef.current = next;
    setCourseSceneCompositionEntry(next);
  }, [appReady, course, courseSceneComposition, worldSeed]);
  const effectiveTiles = useMemo(() => effectiveSurfaceTilesForRenderer(
    course.tiles,
    course.width,
    course.height,
    course.surfaceCare,
    course.surfaceIntent,
    course.estate,
  ), [
    course.estate,
    course.height,
    course.surfaceCare,
    course.surfaceIntent,
    course.tiles,
    course.width,
  ]);
  const bankTrees = useMemo(() => shoreCanopy(effectiveTiles, course.width, obstacles),
    [effectiveTiles, course.width, obstacles]);
  // Geometry construction is edit-bound, independent of camera, quality,
  // weather, live ticks and material activation. G is the only path authority.
  const continuousPathPlan = useMemo(() => buildContinuousPathPlan({
    tiles: course.tiles, surfaceIntent: course.surfaceIntent,
    width: course.width, height: course.height,
  }), [course.tiles, course.surfaceIntent, course.width, course.height]);
  const pathScenePlan = useMemo(() => buildPathMaterialScenePlan(
    continuousPathPlan, props.graphicsQuality,
  ), [continuousPathPlan, props.graphicsQuality]);
  const pathTerrainTiles = useMemo(() => pathUnderlayForRenderer(effectiveTiles, pathScenePlan), [effectiveTiles, pathScenePlan]);
  const presentationRuntime = getParklandComposableRuntime();
  const terrainPresentation = presentationRuntime?.buildTerrainPresentationMap(
    pathTerrainTiles,
    course.width,
    course.height,
    course.theme,
  );
  const presentationTiles = terrainPresentation?.presentationTiles ?? pathTerrainTiles;
  const careVisualSignatures = useMemo(
    () => surfaceCareVisualSignatures(course),
    [course],
  );
  const carePresentationSignature = useMemo(
    () => surfaceCarePresentationSignature(course),
    [course],
  );
  const terrainTool = props.terrainTool ?? "curve";
  const selectedSurfaceFeature = useMemo(() => (
    surfaceEditDraft
    ?? props.surfaceWidthPreview?.surfaceFeature
    ?? course.surfaceIntent?.features.find((feature) => feature.id === selectedSurfaceFeatureId)
    ?? null
  ), [course.surfaceIntent, props.surfaceWidthPreview, selectedSurfaceFeatureId, surfaceEditDraft]);

  const visualHeightfield = useMemo(() => visualHeightfieldForRenderer(
    course.tiles,
    course.elevations,
    course.width,
    course.height,
    course.buildings,
    course.property?.assets,
    course.theme,
  ), [
    course.buildings,
    course.elevations,
    course.height,
    course.property?.assets,
    course.theme,
    course.tiles,
    course.width,
  ]);
  const playableComponentCacheRef = useRef(createLandscapeComponentCache({ immutableTiles: true, reuseLayoutAcrossTiers: true }));
  const landscapeComponents = useMemo(() => {
    const options = landscapeOptionsForQuality(props.graphicsQuality);
    const snapshot = playableComponentCacheRef.current.update(
      effectiveTiles,
      course.width,
      course.height,
      options,
    );
    return snapshot.components;
  }, [
    course.height,
    effectiveTiles,
    course.width,
    props.graphicsQuality,
  ]);
  const landscapeComponentByCell = useMemo(() => {
    const lookup: Array<LandscapeComponent | null> = new Array(effectiveTiles.length).fill(null);
    for (const component of landscapeComponents) {
      for (const index of component.cells) lookup[index] = component;
    }
    return lookup;
  }, [effectiveTiles.length, landscapeComponents]);
  const pathContactHeightAt = useMemo(() => createContinuousPathContactSampler(
    { layers: pathScenePlan.layers, suppressWholeCellPaths: pathScenePlan.suppressWholeCellPaths }, course.width, course.height,
    (x, y) => sampleVisualHeight(visualHeightfield, x, y),
  ), [pathScenePlan.layers, pathScenePlan.suppressWholeCellPaths, visualHeightfield, course.width, course.height]);
  const surfaceHeightAt = useCallback((x: number, y: number) => {
    const pathHeight = pathContactHeightAt(x, y);
    if (pathHeight !== null) return pathHeight;
    const index = Math.max(0, Math.min(course.height - 1, Math.floor(y))) * course.width
      + Math.max(0, Math.min(course.width - 1, Math.floor(x)));
    const drop = bunkerDepthAtWorld({ width: course.width, height: course.height, tiles: effectiveTiles }, x, y);
    if (drop > 0 || effectiveTiles[index] === "sand") return sampleVisualHeight(visualHeightfield, x, y) - drop;
    if (props.graphicsQuality === "low" && !isMaintained(effectiveTiles[index])) {
      return continuousPathGroundHeight(
        pathScenePlan, effectiveTiles, course.width, course.height, x, y,
        (px, py) => sampleVisualHeight(visualHeightfield, px, py),
      ) ?? course.elevations[index] ?? 0;
    }
    return sampleLandscapeSurfaceHeight(
      visualHeightfield,
      landscapeComponentByCell[index],
      x,
      y,
      true,
    );
  }, [
    course.elevations,
    course.height,
    course.width,
    effectiveTiles,
    landscapeComponentByCell,
    pathContactHeightAt,
    pathScenePlan,
    props.graphicsQuality,
    visualHeightfield,
  ]);

  // ZK-679 first slice: scene systems consume one typed snapshot. Each
  // revision list mirrors only the inputs read by that system, so unrelated
  // React renders no longer imply that every extracted layer must rebuild.
  // Rebuild the ghost only for a valid changed post-edit geometry input.
  // Camera/quality/ticker updates reuse this same accepted G footprint.
  const pathPreviewSource = terrainStrokePreview?.pathSource;
  const pathPreviewMeasurement = useMemo(() => createPathPreviewMeasurement(), []);
  const resolvePathPreview = useMemo(() => createSurfacePathPreviewResolver(undefined, pathPreviewMeasurement.observe), [pathPreviewMeasurement]);
  const pathPreviewResult = useMemo(() => {
    const plan = resolvePathPreview(pathPreviewSource);
    if (!plan) pathPreviewMeasurement.clear();
    // A second same-key calculation (including StrictMode) keeps the first
    // actual build's scalar receipt until that candidate successfully draws.
    return { plan, receipt: plan ? pathPreviewMeasurement.receipt(terrainStrokePreview?.pathQuoteMs) : null };
  }, [pathPreviewMeasurement, pathPreviewSource, resolvePathPreview, terrainStrokePreview?.pathQuoteMs]);
  const pathPreviewPlan = pathPreviewResult.plan;
  const surfaceEditorSnapshot = useMemo(() => ({
    width: course.width,
    height: course.height,
    tiles: course.tiles,
    elevations: course.elevations,
    greenSurface: course.greenSurface,
    previewSurface: fineGreenStrokePreview?.surface,
    editorMode,
    showGridOverlays: props.showGridOverlays,
    graphicsQuality: props.graphicsQuality,
    colorVision: props.colorVision,
    terrainTool,
    splineDraft: clickSplineDraft,
    splineHover: clickSplineHover,
    selectedFeature: selectedSurfaceFeature,
    selectedNode: selectedSurfaceNode,
    pathPreview: pathPreviewPlan,
    pathPreviewAffordable: terrainStrokePreview?.affordable,
    pathPreviewCoverage: terrainStrokePreview?.pathAffectedCoverage,
    pathPreviewReceipt: pathPreviewResult.receipt,
    rotation,
    surfaceHeightAt,
  }), [
    clickSplineDraft,
    clickSplineHover,
    course.elevations,
    course.greenSurface,
    course.height,
    course.tiles,
    course.width,
    editorMode,
    fineGreenStrokePreview?.surface,
    props.colorVision,
    props.graphicsQuality,
    props.showGridOverlays,
    rotation,
    selectedSurfaceFeature,
    selectedSurfaceNode,
    pathPreviewPlan,
    pathPreviewResult.receipt,
    terrainStrokePreview?.affordable,
    terrainStrokePreview?.pathAffectedCoverage,
    surfaceHeightAt,
    terrainTool,
  ]);
  const activeRouteDestinations = useMemo(() => {
    const hole = holes[activeHoleIndex];
    return routeDestinationHierarchy(hole, course.activePinRotation ?? "A", activeShotRoute?.destinations);
  }, [activeHoleIndex, activeShotRoute?.destinations, course.activePinRotation, holes]);
  const propGroundUsesStructures = props.firstFairway || course.theme === "links" || course.theme === "desert";
  const renderRevisions = renderRevisionTrackerRef.current.update({
    terrainWater: terrainWaterRevisionDependencies({
      shoreSignature: bankTrees.signature,
      atlasRevision,
      course,
      effectiveTiles,
      graphicsQuality: props.graphicsQuality,
      colorVision: props.colorVision,
      reducedMotion: Boolean(props.reducedMotion),
      seasonalVisualState: props.seasonalVisualState,
      terrainPatterns: props.terrainPatterns,
      worldSeed: props.worldSeed,
      rotation,
    }),
    atmosphere: [
      atlasRevision,
      course.elevations,
      course.height,
      course.tiles,
      effectiveTiles,
      landscapeComponentByCell,
      course.width,
      draftGreen,
      draftTee,
      holes,
      props.animationsEnabled,
      props.colorVision,
      props.graphicsQuality,
      props.reducedMotion,
      props.seasonalVisualState,
      props.worldSeed,
      rotation,
      visualHeightfield,
    ],
    surfaceCare: [
      atlasRevision,
      carePresentationSignature,
      course,
      props.animationsEnabled,
      props.colorVision,
      props.graphicsQuality,
      props.reducedMotion,
      props.worldSeed,
      rotation,
      surfaceHeightAt,
    ],
    structuresProps: structuresPropsRevisionDependencies({
      atlasRevision,
      firstFairway: props.firstFairway,
      course,
      effectiveTiles,
      graphicsQuality: props.graphicsQuality,
      rotation,
      seasonalPlantsSignature,
    }),
    playerProCollection: playerProCollectionRevisionDependencies({
      atlasRevision,
      course,
      graphicsQuality: props.graphicsQuality,
      rotation,
      surfaceHeightAt,
      worldDisplay: props.playerProWorldDisplay,
    }),
    mobilityEntities: mobilityEntitiesRevisionDependencies({
      course,
      rotation,
      surfaceHeightAt,
    }),
    liveEntities: [course, effectiveTiles, rotation, surfaceHeightAt, props.reducedMotion, props.graphicsQuality],
    naturalProps: [
      atlasRevision,
      props.firstFairway,
      propGroundUsesStructures && course.property?.assets,
      propGroundUsesStructures && course.decorations,
      props.firstFairway && holes,
      course.buildings,
      course.elevations,
      course.height,
      course.theme,
      course.width,
      effectiveTiles,
      obstacles,
      props.graphicsQuality,
      Boolean(props.showObstacles),
      props.worldSeed,
      rotation,
      seasonalPlantsSignature,
      surfaceHeightAt,
    ],
    habitatField: habitatFieldRevisionDependencies({
      atlasRevision,
      course,
      effectiveTiles,
      obstacles,
      holes,
      worldSeed: props.worldSeed,
      graphicsQuality: props.graphicsQuality,
      colorVision: props.colorVision,
      rotation,
      surfaceHeightAt,
    }),
    propertyAssets: propertyAssetsRevisionDependencies({
      surveyMode: props.surveyMode,
      course,
      graphicsQuality: props.graphicsQuality,
      firstFairway: props.firstFairway,
      hasResortServicePressure,
      rotation,
      surfaceHeightAt,
    }),
    holeMarkers: holeMarkersRevisionDependencies({
      course,
      effectiveTiles,
      obstacles,
      activeTeeHoleIndex: activeHoleIndex,
      firstTarget: activeRouteDestinations[0],
      quality: props.graphicsQuality,
      frost: props.seasonalVisualState?.renderer.frost,
      openingFrom: props.openingMarker?.shot.from,
      holes,
      activePinRotation: course.activePinRotation,
      draftTee,
      draftGreen,
      selectedTeeSet: props.playerRound?.teeSet ?? props.selectedTeeSet,
      showMarkers: props.showMarkers,
      rotation,
      surfaceHeightAt,
      flagColor: props.flagColor,
      animationsEnabled: props.animationsEnabled,
      reducedMotion: Boolean(props.reducedMotion),
    }),
    surfaceEditor: surfaceEditorRevisionDependencies(surfaceEditorSnapshot),
    architectureOverlay: architectureOverlayRevisionDependencies({
      activePath: activeShotRoute?.geometry,
      activeShotDestinations: activeRouteDestinations,
      activePinRotation: course.activePinRotation,
      failingCorridorSegments,
      holes,
      architectureOverlay: props.architectureOverlay,
      onArchitectureHoleSelect: props.onArchitectureHoleSelect,
      architectureWarnings: props.architectureWarnings,
      paceBottlenecks,
      showMarkers: props.showMarkers,
      showFixOverlay,
      showShotPlan,
      rotation,
      surfaceHeightAt,
    }),
    overlaysDiagnostics: [
      props.playerRound,
      props.playerShotAim,
      rotation,
      surfaceHeightAt,
    ],
    openingPreview: [props.openingMarker, props.openingTargets, rotation, surfaceHeightAt, atlasRevision, props.reducedMotion, props.graphicsQuality],
    estateSurvey: [
      props.firstFairway,
      surfaceHeightAt,
      course.estate,
      course.height,
      course.width,
      props.colorVision,
      props.selectedParcelId,
      props.surveyMode,
      rotation,
    ],
  });
  const renderSnapshot = useMemo<RenderSnapshot>(() => ({
    course,
    firstFairway: props.firstFairway && course.theme === "parkland",
    obstacles,
    effectiveTiles,
    holes,
    draftTee,
    draftGreen,
    rotation,
    seasonalVisualState: props.seasonalVisualState,
    graphicsQuality: props.graphicsQuality,
    colorVision: props.colorVision,
    reducedMotion: Boolean(props.reducedMotion),
    animationsEnabled: props.animationsEnabled,
    showObstacles: Boolean(props.showObstacles),
    showMarkers: props.showMarkers !== false,
    activeTeeHoleIndex: activeHoleIndex,
    selectedTeeSet: props.selectedTeeSet,
    flagColor: props.flagColor,
    activePath: activeShotRoute?.geometry,
    activeShotDestinations: activeRouteDestinations,
    architectureWarnings: props.architectureWarnings,
    architectureOverlay: props.architectureOverlay,
    onArchitectureHoleSelect: props.onArchitectureHoleSelect,
    paceBottlenecks,
    showFixOverlay,
    failingCorridorSegments,
    showShotPlan,
    hasResortServicePressure,
    atlasRevision,
    playerRound: props.playerRound,
    playerShotAim: props.playerShotAim,
    openingMarker: props.openingMarker,
    openingTargets: props.openingTargets,
    playerProWorldDisplay: props.playerProWorldDisplay,
    surveyMode: Boolean(props.surveyMode),
    selectedParcelId: props.selectedParcelId,
    worldSeed: props.worldSeed,
    surfaceHeightAt,
    surfaceEditor: surfaceEditorSnapshot,
    revisions: renderRevisions,
  }), [
    course,
    draftGreen,
    draftTee,
    effectiveTiles,
    holes,
    obstacles,
    atlasRevision,
    props.animationsEnabled,
    props.colorVision,
    props.graphicsQuality,
    props.firstFairway,
    props.playerRound,
    props.playerShotAim,
    props.openingMarker,
    props.openingTargets,
    props.playerProWorldDisplay,
    props.reducedMotion,
    props.selectedParcelId,
    props.seasonalVisualState,
    props.showObstacles,
    props.showMarkers,
    props.selectedTeeSet,
    props.flagColor,
    activeHoleIndex,
    activeShotRoute,
    activeRouteDestinations,
    props.architectureWarnings,
    props.architectureOverlay,
    props.onArchitectureHoleSelect,
    paceBottlenecks,
    showFixOverlay,
    failingCorridorSegments,
    showShotPlan,
    hasResortServicePressure,
    props.surveyMode,
    props.worldSeed,
    renderRevisions,
    rotation,
    surfaceHeightAt,
    surfaceEditorSnapshot,
  ]);
  const currentRenderSnapshotRef = useRef<RenderSnapshot>(renderSnapshot);
  useLayoutEffect(() => { currentRenderSnapshotRef.current = renderSnapshot; }, [renderSnapshot]);
  // ---------------------------------------------------------------------
  // Camera: world container transform + screen↔world mapping
  // ---------------------------------------------------------------------

  const viewportCamera = useCallback(() => viewportInputControllerRef.current?.cameraSnapshot() ?? {
    cx: 0, cy: 0, zoom: 1, tcx: 0, tcy: 0, tzoom: 1, initialized: false,
  }, []);
  const clampCenter = useCallback((x: number, y: number): Point => {
    const controller = viewportInputControllerRef.current;
    if (!controller) return clampScenicCameraCenter(
      { x, y }, course.width, course.height,
      SCENIC_CAMERA_MARGIN_TILES, SCENIC_CAMERA_MARGIN_TILES,
    );
    return controller.clampTarget({ x, y });
  }, [course.height, course.width]);
  const cullChunks = useCallback(() => viewportInputControllerRef.current?.reconcileCulling(), []);
  const applyCamera = useCallback(() => viewportInputControllerRef.current?.applyCameraNow(), []);
  const minimumZoom = useCallback(() => {
    const app = appRef.current;
    if (!app) return 0.15;
    return Math.max(0.15, Math.min(MAX_ZOOM, fitZoomForTileBounds(
      0, 0, course.width - 1, course.height - 1,
      app.screen.width, app.screen.height, rotation,
    ) * 0.62));
  }, [course.height, course.width, rotation]);
  const fitWholeCourse = useCallback((snap: boolean) => viewportInputControllerRef.current?.fitWholeCourse(snap), []);
  const fitDefaultView = useCallback((snap: boolean) => viewportInputControllerRef.current?.fitDefaultView(snap), []);

  // Flyover trigger: the shared flyoverNonce contract (HUD button, wizard
  // confirm, hole inspector). Needs a complete active hole.
  useEffect(() => {
    if (!appReady || props.flyoverNonce === 0) return;
    let canceled = false;
    const begin = (referencePlan: ArchitectureReferencePlan | null) => {
      if (canceled) return;
      const app = appRef.current;
      // Wizard confirm advances the active hole before this effect runs, so
      // fall back to the previous (just-confirmed) hole when the active one
      // is still empty.
      let holeIndex = activeHoleIndex;
      let hole = holes[holeIndex];
      if ((!referencePlan?.tee || !referencePlan.pin) && (!hole?.tee || !hole.green) && holeIndex > 0) hole = holes[--holeIndex];
      const tee = referencePlan?.tee ?? hole?.tee;
      const green = referencePlan?.pin ?? hole?.green;
      if (!app || !hole || !tee || !green) return;
      const corridor = referencePlan?.segments.map((segment) => segment.to) ?? (activeShotRoute?.destinations ?? []);
      const referencePoints = [tee, ...corridor, green];
      const minX = Math.min(...referencePoints.map((point) => point.x)) - 5;
      const maxX = Math.max(...referencePoints.map((point) => point.x)) + 5;
      const minY = Math.min(...referencePoints.map((point) => point.y)) - 5;
      const maxY = Math.max(...referencePoints.map((point) => point.y)) + 5;
      const wide = fitZoomForTileBounds(minX, minY, maxX, maxY, app.screen.width, app.screen.height, rotation);
      const tight = Math.min(MAX_ZOOM * 0.6, Math.max(wide * 2.4, wide + 0.4));
      viewportInputControllerRef.current?.startFlyover(
        buildFlyoverKeys(tee, green, corridor, wide, tight),
      );
      const distanceTiles = computeHoleDistanceTiles(tee, green);
      const autoPar = computeAutoPar(distanceTiles);
      setFlyoverCard({
        hole: holeIndex + 1,
        par: referencePlan?.selectedPar ?? (hole.parMode === "MANUAL" ? hole.parManual ?? autoPar : autoPar),
        yards: referencePlan?.effectiveYardage || Math.round(distanceTiles * (course.yardsPerTile ?? 10)),
      });
    };
    void import("../game/architecture/referencePlan").then((module) => begin(module.flyoverReferencePlan(course, activeHoleIndex, props.selectedTeeSet ?? "member"))).catch(() => begin(null));
    return () => { canceled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.flyoverNonce, appReady]);

  const screenToTile = useCallback((x: number, y: number) =>
    viewportInputControllerRef.current?.screenToTile(x, y) ?? null, []);
  const screenToWorldPoint = useCallback((x: number, y: number) =>
    viewportInputControllerRef.current?.screenToWorldPoint(x, y) ?? null, []);
  const worldPointToScreen = useCallback((x: number, y: number, elevation = 0) =>
    viewportInputControllerRef.current?.worldPointToScreen(x, y, elevation) ?? { x: 0, y: 0 }, []);

  const flagAnchorCallbackRef = useRef(props.onFlagAnchorChange);
  useLayoutEffect(() => {
    flagAnchorCallbackRef.current = props.onFlagAnchorChange;
  }, [props.onFlagAnchorChange]);
  const flagAnchorEnabled = Boolean(props.onFlagAnchorChange);
  // A new subscription receives its initial position even if the camera did not move.
  const reportFlagAnchor = useMemo(() => flagAnchorEnabled ? createFlagAnchorReporter(
    (point) => flagAnchorCallbackRef.current?.(point),
  ) : null, [flagAnchorEnabled]);
  useEffect(() => {
    if (!reportFlagAnchor) return;
    const app = appRef.current, world = layersRef.current?.world;
    const canvas = app?.canvas;
    if (!appReady || !app || !world || !canvas) {
      reportFlagAnchor([], () => null);
      return;
    }
    const hole = holes[activeHoleIndex];
    const pin = hole && (getPinPosition(hole, course.activePinRotation ?? "A") ?? getPinPosition(hole, "A"));
    const tee = hole && resolveCourseSetup(hole, props.playerRound?.teeSet ?? selectedTeeSet).tee;
    const projectGround = (point: Point) => tileCenterIso(
      point.x, point.y, surfaceHeightAt(point.x + 0.5, point.y + 0.5), rotation,
    );
    const pinIso = pin ? projectGround(pin) : null;
    const teeIso = tee ? projectGround(tee) : null;
    let cssWidth = canvas.clientWidth, cssHeight = canvas.clientHeight;
    const tick = () => reportFlagAnchor([
      pinIso?.x ?? NaN, pinIso?.y ?? NaN, teeIso?.x ?? NaN, teeIso?.y ?? NaN,
      world.position.x, world.position.y, world.pivot.x, world.pivot.y,
      world.scale.x, world.scale.y, world.rotation,
      app.screen.width, app.screen.height, cssWidth, cssHeight,
    ], () => {
      if (!pinIso || !cssWidth || !cssHeight || !app.screen.width || !app.screen.height) return null;
      const camera = {
        x: world.position.x, y: world.position.y,
        pivotX: world.pivot.x, pivotY: world.pivot.y,
        scaleX: world.scale.x, scaleY: world.scale.y, rotation: world.rotation,
      };
      const cssPoint = (point: Point) => {
        const projected = projectCanvasAnchor(point, camera);
        return {
          x: Math.round(projected.x * cssWidth / app.screen.width * 2) / 2,
          y: Math.round(projected.y * cssHeight / app.screen.height * 2) / 2,
        };
      };
      const point: FlagCanvasAnchor = cssPoint(pinIso);
      if (teeIso) point.tee = cssPoint(teeIso);
      return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
    });
    const observer = new ResizeObserver(() => {
      cssWidth = canvas.clientWidth;
      cssHeight = canvas.clientHeight;
      tick();
    });
    observer.observe(canvas);
    // Run after camera movement and scene ticks, before the renderer presents.
    app.ticker.add(tick, undefined, PIXI.UPDATE_PRIORITY.LOW + 1);
    tick();
    return () => {
      observer.disconnect();
      app.ticker?.remove(tick);
    };
  }, [activeHoleIndex, appReady, course.activePinRotation, flagAnchorEnabled, holes,
    props.playerRound?.teeSet, reportFlagAnchor, rotation, selectedTeeSet, surfaceHeightAt]);

  const landingReadoutRef = useRef<HTMLDivElement>(null);
  const updateLandingReadoutRef = useRef<((scene: OverlaysDiagnosticsSceneSystem | null) => void) | null>(null);
  const landingMetrics = useMemo(() => landingReadoutMetrics(props.playerRound, props.playerShotPreview), [props.playerRound, props.playerShotPreview]);
  useEffect(() => {
    const label = landingReadoutRef.current, container = containerRef.current;
    const app = appRef.current, world = layersRef.current?.world;
    if (!appReady || !label || !container || !app || !world || !landingMetrics) return;
    const canvas = app.canvas;
    const pane = container.closest(".cc-course-pane") ?? container.parentElement ?? container;
    const selector = "[data-testid='player-shot-hud'], .cc-workspace-nav, .cc-live-controls, .cc-live-totals, .cc-minimap, .cc-minimap-toggle, .cc-practice, .cc-golfer-inspector, .cc-hole-inspector, .cc-course-pane > [role='dialog']";
    let dirty = true, previous = "";
    let obstacles: ReadoutRect[] = [], width = 0, height = 0, cssWidth = 0, cssHeight = 0, offsetX = 0, offsetY = 0;
    const observed = new Set<Element>();
    const invalidate = () => { dirty = true; };
    const resize = new ResizeObserver(invalidate);
    resize.observe(container); resize.observe(label); resize.observe(pane);
    updateLandingReadoutRef.current = scene => {
      const signature = [world.x, world.y, world.pivot.x, world.pivot.y, world.scale.x, world.scale.y,
        world.rotation, app.screen.width, app.screen.height].join("/");
      if (!dirty && signature === previous) return;
      previous = signature;
      if (dirty) {
        const bounds = container.getBoundingClientRect(), canvasBounds = canvas.getBoundingClientRect();
        width = bounds.width; height = bounds.height;
        cssWidth = canvasBounds.width; cssHeight = canvasBounds.height;
        offsetX = canvasBounds.left - bounds.left; offsetY = canvasBounds.top - bounds.top;
        obstacles = Array.from(pane.querySelectorAll<HTMLElement>(selector)).flatMap(control => {
          if (!observed.has(control)) { resize.observe(control); observed.add(control); }
          const rect = control.getBoundingClientRect(), style = window.getComputedStyle(control);
          return rect.width && rect.height && style.visibility !== "hidden" && style.display !== "none"
            ? [{ left: rect.left - bounds.left, top: rect.top - bounds.top, width: rect.width, height: rect.height }] : [];
        });
        dirty = false;
      }
      const source = scene?.playerShotLanding();
      if (!source) previous = ""; // A newly rebuilt scene publishes its geometry on the next tick.
      const camera = { x: world.x, y: world.y, pivotX: world.pivot.x, pivotY: world.pivot.y,
        scaleX: world.scale.x, scaleY: world.scale.y, rotation: world.rotation };
      const project = (point: Point) => {
        const p = projectCanvasAnchor(point, camera);
        return { x: offsetX + p.x * cssWidth / app.screen.width, y: offsetY + p.y * cssHeight / app.screen.height };
      };
      const geometry = source ? { landing: project(source.landing), from: project(source.from),
        rollEnd: source.rollEnd ? project(source.rollEnd) : null, flight: source.flight.map(project),
        groundFlight: source.groundFlight.map(project),
        groundPath: source.groundPath.map(project) } : null;
      const placement = geometry ? placeLandingReadout({ geometry, viewport: { width, height },
        label: { width: label.offsetWidth, height: label.offsetHeight }, obstacles }) : null;
      label.style.visibility = placement ? "visible" : "hidden";
      if (placement && geometry) {
        label.style.transform = `translate(${placement.left}px, ${placement.top}px)`;
        label.dataset.landingX = geometry.landing.x.toFixed(1); label.dataset.landingY = geometry.landing.y.toFixed(1);
        label.dataset.labelX = String(placement.left); label.dataset.labelY = String(placement.top);
      }
    };
    const mutations = new MutationObserver(records => {
      if (records.some(record => record.target instanceof Element && !label.contains(record.target)
        && (record.type === "childList" || record.target.matches(selector) || record.target.closest(selector)))) invalidate();
    });
    mutations.observe(pane, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    pane.addEventListener("transitionend", invalidate);
    window.addEventListener("resize", invalidate);
    return () => {
      updateLandingReadoutRef.current = null;
      resize.disconnect(); mutations.disconnect();
      pane.removeEventListener("transitionend", invalidate);
      window.removeEventListener("resize", invalidate);
      label.style.visibility = "hidden";
    };
  }, [appReady, props.playerRound, props.playerShotPreview, rotation, landingMetrics]);

  const viewportInputConfig = useMemo<ViewportInputConfig>(() => ({
    course,
    rotation,
    animationsEnabled: props.animationsEnabled,
    cameraSmoothing: props.cameraSmoothing && !props.reducedMotion,
    edgeScroll: props.edgeScroll,
    edgeScrollSpeed: props.edgeScrollSpeed,
    keybindings: props.keybindings,
    graphicsQuality: props.graphicsQuality,
    resolutionScale: props.resolutionScale,
    showGridOverlays,
    cameraState,
    openingWatch: props.openingWatch,
    openingFollow: props.openingFollow,
    openingPair: props.openingMarker?.pair,
    openingFocus: props.openingMarker
      ? props.openingMarker.ball ?? props.openingMarker.golfer
      : null,
    onOpeningFollowCanceled: props.onOpeningFollowCanceled,
    followGolferId: tracking ?? (props.followSelected && !cameraState && !props.referenceCamera ? props.selectedGolferId : null),
    onGolferFollowCanceled: tracking ? () => setFollowingGuest(false) : props.onGolferFollowCanceled,
    puttCloseUp: Boolean(props.puttCloseUp && props.playerRound?.phase === "flight"
      && !props.reducedMotion && !props.referenceCamera && !showGridOverlays),
    onPuttCloseUpCanceled: props.onPuttCloseUpCanceled,
    onRotationCommit: setRotation,
    onCameraUpdate: props.onCameraUpdate,
    onCameraCenter,
    onViewChange,
    onFlyoverEnd: () => setFlyoverCard(null),
    onPrimaryPointer: (event, controller) => {
      if (guestRound && !props.practicePaused) {
        const id = pickPracticeGolfer(gallery.targets, event.global);
        if (id) { selectGuest(id); return; }
        if (tracking) return;
      }
      if (props.showGolfers !== false && onPickGolfer && !cameraState && liveActive && golfersRef?.current?.length) {
        const iso = controller.screenToIsoPlane(event.global.x, event.global.y);
        if (iso) {
          let bestId: number | null = null;
          let bestDistance = TILE_W * 0.45;
          for (const golfer of golfersRef.current) {
            const elevation = surfaceHeightAt(golfer.x + 0.5, golfer.y + 0.5);
            const center = tileCenterIso(golfer.x, golfer.y, elevation, rotation);
            const distance = Math.hypot(iso.x - center.x, (iso.y - center.y) * 2);
            if (distance < bestDistance) { bestDistance = distance; bestId = golfer.id; }
          }
          if (bestId != null) { onPickGolfer(bestId); return; }
        }
      }
      const tile = controller.screenToTile(event.global.x, event.global.y);
      if (!tile) return;
      if (editorMode === "PAINT" && !props.playableShotMode) return;
      if (editorMode === "SCULPT" && !props.playableShotMode
        && course.tiles[tile.y * course.width + tile.x] === "green") return;
      onClickTile(tile.x, tile.y);
    },
    updateCursor: (tile) => {
      const element = containerRef.current;
      if (!element) return;
      let cursor = "crosshair";
      paintHover.current = null;
      if (tile && editorMode === "PAINT" && selectedTerrain && worldCash !== undefined) {
        const preview = onPreviewTerrainStroke?.([tile]);
        if (preview && terrainTool === "curve") paintHover.current = { tile, preview, quote: onPreviewTerrainStroke };
        if (preview && !preview.affordable) cursor = "not-allowed";
      }
      element.style.cursor = cursor;
    },
    editor: {
      mode: editorMode,
      terrainTool,
      playableShotMode: Boolean(props.playableShotMode),
      selectedTerrain,
      worldCash,
      onClickTile,
      onPreviewTerrainStroke,
      onCommitTerrainStroke,
      onPreviewSurfaceFeatureEdit,
      onCommitSurfaceFeatureEdit,
      onPreviewFineGreenStroke,
      onCommitFineGreenStroke,
      onPresentationChange: (presentation) => {
        setTerrainStrokePreview(presentation.terrainPreview);
        setFineGreenStrokePreview(presentation.fineGreenPreview);
        setClickSplineDraft(presentation.splineDraft);
        setClickSplineHover(presentation.splineHover);
        setSelectedSurfaceFeatureId(presentation.selectedFeatureId);
        setSelectedSurfaceNode(presentation.selectedNode);
        setSurfaceEditDraft(presentation.surfaceDraft);
        onSurfaceFeatureSelectionChange?.(presentation.selectedFeatureId, presentation.surfaceDraft !== null);
      },
    },
    deriveFrame: (mode, viewport, nextRotation) => {
      const deriveCamera = sceneCameraDeriversRef.current?.[1];
      if (!courseSceneComposition || !deriveCamera) return null;
      return deriveCamera({ course, composition: courseSceneComposition, activeHoleIndex,
        teeSet: selectedTeeSet, viewport, rotation: nextRotation, mode });
    },
  }), [activeHoleIndex, cameraState, course, courseSceneComposition, editorMode,
    onCameraCenter, onClickTile, onCommitFineGreenStroke, onCommitSurfaceFeatureEdit,
    onCommitTerrainStroke, onPreviewFineGreenStroke, onPreviewSurfaceFeatureEdit,
    onPreviewTerrainStroke, onViewChange, onPickGolfer, props.animationsEnabled, props.cameraSmoothing, props.reducedMotion, props.edgeScroll,
    props.edgeScrollSpeed, props.graphicsQuality, props.keybindings, props.onCameraUpdate,
    tracking, guestRound, props.practicePaused, gallery, selectGuest,
    props.onOpeningFollowCanceled, props.followSelected, props.selectedGolferId, props.referenceCamera, props.onGolferFollowCanceled, onSurfaceFeatureSelectionChange, props.openingWatch, props.openingFollow, props.openingMarker,
    props.puttCloseUp, props.onPuttCloseUpCanceled, props.playerRound?.phase,
    props.playableShotMode, props.resolutionScale, props.showGolfers, rotation,
    selectedTeeSet, selectedTerrain, showGridOverlays, surfaceHeightAt, terrainTool,
    liveActive, golfersRef, worldCash]);
  const viewportInputConfigRef = useRef(viewportInputConfig);
  viewportInputConfigRef.current = viewportInputConfig;

  useEffect(() => {
    if (!appReady) return;
    const app = appRef.current;
    const world = layersRef.current?.world;
    const element = containerRef.current;
    const Controller = viewportInputControllerModuleRef.current?.ViewportInputController;
    if (!app || !world || !element || !Controller) return;
    let measuredInspector: Element | null = null;
    let measuredAt = -Infinity;
    let measuredViewport = "";
    let inspectorBounds: { left: number; top: number; right: number; bottom: number } | null = null;
    let measuredHud: Element | null = null;
    let measuredHudAt = -Infinity;
    let measuredHudViewport = "";
    let hudBounds: { left: number; top: number; right: number; bottom: number } | null = null;
    const controller = new Controller(viewportInputConfigRef.current, {
      app, world, element,
      overlay: () => overlaysDiagnosticsSceneRef.current,
      terrain: () => terrainWaterSceneRef.current,
      surfaceHeightAt: (x, y) => currentRenderSnapshotRef.current.surfaceHeightAt(x, y),
      practiceBounds: () => {
        const stage = element.getBoundingClientRect();
        const frame = element.closest(".cc-course-frame");
        if (!frame || !stage.width || !stage.height) return null;
        const bounds = { left: 0, top: 0, right: app.screen.width, bottom: app.screen.height };
        for (const panel of frame.querySelectorAll<HTMLElement>(
          ".cc-workspace-nav, .cc-live-controls, .cc-live-totals, .cc-design-dock, .cc-practice",
        )) {
          const rect = panel.getBoundingClientRect();
          if (!rect.width || !rect.height || rect.right <= stage.left || rect.left >= stage.right
            || rect.bottom <= stage.top || rect.top >= stage.bottom) continue;
          const top = Math.max(0, (rect.top - stage.top) * app.screen.height / stage.height);
          const bottom = Math.min(app.screen.height, (rect.bottom - stage.top) * app.screen.height / stage.height);
          if ((top + bottom) / 2 < app.screen.height / 2) bounds.top = Math.max(bounds.top, bottom + 6);
          else bounds.bottom = Math.min(bounds.bottom, top - 6);
        }
        const shotPanel = element.closest(".cc-course-pane")?.querySelector('[data-shot-aiming="true"]');
        if (shotPanel) {
          const hud = shotPanel.getBoundingClientRect();
          if (hud.width > stage.width / 2) bounds.bottom = Math.min(bounds.bottom, (hud.top - stage.top) * app.screen.height / stage.height - 8);
          else bounds.right = Math.min(bounds.right, (hud.left - stage.left) * app.screen.width / stage.width - 8);
        }
        return bounds;
      },
      puttCloseUpOcclusion: () => {
        const hud = element.closest(".cc-course-pane")?.querySelector('[data-testid="player-shot-hud"]') ?? null;
        if (!hud) return null;
        const now = performance.now();
        const viewport = `${app.screen.width}:${app.screen.height}`;
        if (hud !== measuredHud || viewport !== measuredHudViewport || now - measuredHudAt >= 250) {
          measuredHud = hud;
          measuredHudViewport = viewport;
          measuredHudAt = now;
          const stage = element.getBoundingClientRect();
          const bounds = hud.getBoundingClientRect();
          hudBounds = stage.width > 0 && stage.height > 0 && bounds.width > 0 && bounds.height > 0
            ? { left: (bounds.left - stage.left) * app.screen.width / stage.width,
              right: (bounds.right - stage.left) * app.screen.width / stage.width,
              top: (bounds.top - stage.top) * app.screen.height / stage.height,
              bottom: (bounds.bottom - stage.top) * app.screen.height / stage.height }
            : null;
        }
        return hudBounds;
      },
      followOcclusion: () => {
        const inspector = element.closest(".cc-course-pane")?.querySelector('.cc-golfer-inspector, .cc-practice-window[data-open="true"]') ?? null;
        if (!inspector) return null;
        const now = performance.now();
        const viewport = `${app.screen.width}:${app.screen.height}`;
        // Layout reads stay out of the per-frame hot path; new/hidden panels and
        // responsive viewport changes are remeasured during active Follow.
        if (inspector !== measuredInspector || viewport !== measuredViewport || now - measuredAt >= 250) {
          measuredInspector = inspector;
          measuredViewport = viewport;
          measuredAt = now;
          const stage = element.getBoundingClientRect();
          const bounds = inspector.getBoundingClientRect();
          inspectorBounds = stage.width > 0 && stage.height > 0 && bounds.width > 0 && bounds.height > 0
            ? { left: (bounds.left - stage.left) * app.screen.width / stage.width,
              right: (bounds.right - stage.left) * app.screen.width / stage.width,
              top: (bounds.top - stage.top) * app.screen.height / stage.height,
              bottom: (bounds.bottom - stage.top) * app.screen.height / stage.height }
            : null;
        }
        return inspectorBounds;
      },
    });
    viewportInputControllerRef.current = controller;
    if (props.cameraSnapshotRef) props.cameraSnapshotRef.current = () => controller.savedCameraSnapshot();
    return () => {
      if (viewportInputControllerRef.current !== controller) return;
      controller.destroy();
      if (props.cameraSnapshotRef) props.cameraSnapshotRef.current = null;
      viewportInputControllerRef.current = null;
    };
  }, [appReady, props.cameraSnapshotRef]);

  useEffect(() => {
    viewportInputControllerRef.current?.update(viewportInputConfig);
  }, [viewportInputConfig]);

  useEffect(() => {
    if (import.meta.env.MODE !== "e2e" || !appReady) return;
    const api = {
      viewportInputState: () => viewportInputControllerRef.current?.snapshot() ?? null,
      practiceTargets: () => gallery.targets,
      fitWholeCourse: () => fitWholeCourse(true),
      fitDefaultView: () => fitDefaultView(true),
      sceneComposition: () => courseSceneComposition ?? null,
      normalFrame: () => {
        const app = appRef.current;
        const deriveCamera = sceneCameraDeriversRef.current?.[1];
        if (!app || !courseSceneComposition || !deriveCamera) return null;
        return deriveCamera({
          course,
          composition: courseSceneComposition,
          activeHoleIndex,
          teeSet: selectedTeeSet,
          viewport: { width: app.screen.width, height: app.screen.height },
          rotation,
          mode: "normal",
        });
      },
      /** Raw applied world transform for E2E evidence; read-only. */
      cameraTransform: () => {
        const world = layersRef.current?.world;
        if (!world) return null;
        const camera = viewportCamera();
        return {
          world: {
            position: { x: world.position.x, y: world.position.y },
            pivot: { x: world.pivot.x, y: world.pivot.y },
            scale: { x: world.scale.x, y: world.scale.y },
          },
          camera: {
            center: { x: camera.cx, y: camera.cy },
            targetCenter: { x: camera.tcx, y: camera.tcy },
            zoom: camera.zoom,
            targetZoom: camera.tzoom,
          },
        };
      },
      viewport: (): { width: number; height: number } | null => {
        const app = appRef.current;
        return app ? { width: app.screen.width, height: app.screen.height } : null;
      },
      tileToScreen: (x: number, y: number): { x: number; y: number } | null => {
        if (x < 0 || y < 0 || x >= course.width || y >= course.height) return null;
        return worldPointToScreen(
          x + 0.5,
          y + 0.5,
          getElevation(course, Math.floor(x), Math.floor(y)),
        );
      },
      activeFlagGeometry: () => {
        const flag = layersRef.current?.objects.children.find((child) => child.label === "hole-pin-flag");
        if (!flag) return null;
        const bounds = flag.getBounds();
        const anchor = flag.getGlobalPosition();
        return {
          anchor: { x: anchor.x, y: anchor.y },
          bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
        };
      },
      activeShotDestinationGeometry: () => layersRef.current?.terrainDecals.children.flatMap((child) => {
        const marker = child as PIXI.Container & {
          __coursecraftShotDestination?: {
            index: number;
            point: { x: number; y: number };
            role: "landing" | "approach" | "pin";
          };
        };
        if (!marker.__coursecraftShotDestination) return [];
        const bounds = marker.getBounds();
        return [{
          ...marker.__coursecraftShotDestination,
          bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
        }];
      }) ?? [],
      openingPreview: (): { targetIds: number[]; outlineCount: number } | null => {
        const graphic = layersRef.current?.fx.children.find((child) => child.label === "opening-preview-markers") as (PIXI.Graphics & {
          __coursecraftOpeningPreview?: { targetIds: number[]; outlineCount: number };
        }) | undefined;
        return graphic?.__coursecraftOpeningPreview ?? null;
      },
      surfaceCareLayer: () => {
        const layers = layersRef.current;
        if (!layers) return null;
        return {
          children: layers.surfaceCare.children.length,
          workers: surfaceCareWorkersRef.current.length,
          index: layers.world.getChildIndex(layers.surfaceCare),
          seasonalIndex: layers.world.getChildIndex(layers.seasonalTerrain),
          markerIndex: layers.world.getChildIndex(layers.terrainDecals),
          objectsIndex: layers.world.getChildIndex(layers.objects),
        };
      },
      terrainPreview: () => overlaysDiagnosticsSceneRef.current?.terrainPreview() ?? null,
      routeOverlay: () => ({
        geometrySamples: activeShotRoute?.geometry.length ?? 0,
        semanticTargets: activeShotRoute?.destinations.length ?? 0,
        fullShotSegments: activeShotRoute?.fullShots ?? 0,
        expectedPutts: activeShotRoute?.expectedPutts ?? 0,
        visibleLayers: layersRef.current?.terrainDecals.children.filter((child) => child.label === ROUTE_LABEL && child.visible).length ?? 0,
      }),
      playerProCollectionDisplay: () => ({
        rebuilds: playerProCollectionSceneRef.current?.rebuildCount() ?? 0,
        items: layersRef.current?.objects.children
          .filter((child) => child.label.startsWith("player-pro-display:"))
          .map((child) => ({
            label: child.label,
            x: child.position.x,
            y: child.position.y,
            zIndex: child.zIndex,
          })) ?? [],
      }),
      ...createRendererResourceSnapshots(() => ({
        app: appRef.current,
        container: containerRef.current,
        world: layersRef.current?.world ?? null,
        fx: layersRef.current?.fx ?? null,
        atmosphere: atmosphereSceneRef.current,
        document,
        documentTimeOrigin: performance.timeOrigin,
      })),
      rendererAtlasState: () => {
        const layers = layersRef.current;
        const world = layers?.world;
        const app = appRef.current;
        const connectedSurfaceOwnership = layers && app?.canvas.isConnected
          && world?.parent === app.stage && layers.smoothSurfaces.parent === world
          && terrainWaterSceneRef.current?.layers.smoothSurfaces === layers.smoothSurfaces
          ? pathLayerOwnership?.read(layers.smoothSurfaces, {
            generation: atlasContext.generation, quality: atlasContext.quality, planKey: pathScenePlan.key,
          }) ?? null
          : null;
        const requestedTheme = getBiomeDefinition(requestedProps.course.theme).key;
        const requestedQuality = requestedProps.graphicsQuality;
        const renderedTier = visibleGroundCoverTier(
          world?.scale.x ?? viewportCamera().zoom,
          renderContext.resolutionScale,
        );
        const coverTier = atlasContext.quality === "high"
          ? renderedTier
          : atlasContext.quality === "medium"
            ? Math.min(1, renderedTier) as 0 | 1
            : 0;
        return {
          requested: {
            biome: requestedTheme,
            quality: requestedQuality,
            season: requestedProps.season ?? null,
            bundleKey: `${requestedTheme}:${requestedQuality}`,
            resolutionScale: requestedProps.resolutionScale,
            seasonalVisualSignature: seasonalPlantSceneSignature(requestedProps.seasonalVisualState),
          },
          rendered: {
            ...atlasContext,
            resolutionScale: renderContext.resolutionScale,
            seasonalVisualSignature: seasonalPlantsSignature,
          },
          activation: atlasActivationSnapshot(),
          residency: atlasResidencySnapshot(),
          fallbacks: atlasFallbackDiagnostics(),
          camera: {
            zoom: viewportCamera().zoom,
            targetZoom: viewportCamera().tzoom,
            groundCoverTier: coverTier,
          },
          pathPreviewCompute: pathPreviewTelemetrySnapshot(),
          pathMaterialCrossSection: {
            ...pathMaterialDiagnosticsRef.current,
            commit: __COMMIT_SHA__,
            camera: {
              rotation,
              zoom: viewportCamera().zoom,
              targetZoom: viewportCamera().tzoom,
            },
          },
          parklandComposable: {
            ...parklandComposableDiagnosticsRef.current,
            camera: {
              rotation,
              zoom: viewportCamera().zoom,
              targetZoom: viewportCamera().tzoom,
            },
          },
          landformDepth: {
            ...landformDepthDiagnosticsRef.current,
            waterSurfaceOwners: {
              chunkSprites: terrainWaterSceneRef.current?.diagnostics().chunkWaterSprites ?? 0,
              chunkFoam: terrainWaterSceneRef.current?.diagnostics().chunkFoamSprites ?? 0,
              joinedMeshes: terrainWaterSceneRef.current?.diagnostics().joinedWaterSprites ?? 0,
            },
            camera: {
              rotation,
              zoom: viewportCamera().zoom,
              targetZoom: viewportCamera().tzoom,
            },
          },
          habitatField: {
            ...(habitatFieldSceneRef.current?.diagnostics() ?? null),
            legacyParklandHabitatCount: course.theme === "parkland"
              ? naturalPropsSceneRef.current?.legacyHabitatCount() ?? 0
              : 0,
          },
          sharedContours: { ...sharedContourDiagnosticsRef.current },
          terrainWater: terrainWaterSceneRef.current?.diagnostics() ?? null,
          layers: layers ? {
            surround: stampedAtlasGeneration(layers.surround),
            terrain: stampedAtlasGeneration(layers.terrain),
            smoothSurfaces: stampedAtlasGeneration(layers.smoothSurfaces),
            seasonalTerrain: stampedAtlasGeneration(layers.seasonalTerrain),
            surfaceCare: stampedAtlasGeneration(layers.surfaceCare),
            estateSeam: stampedAtlasGeneration(layers.estateSeam),
            objects: stampedAtlasGeneration(layers.objects),
          } : null,
          counts: layers ? {
            terrainChunks: terrainWaterSceneRef.current?.diagnostics().chunksTotal ?? 0,
            terrainRebuilds: terrainWaterSceneRef.current?.diagnostics().chunkRebuilds ?? 0,
            connectedSurfaces: layers.smoothSurfaces.children.length,
            connectedSurfaceOwnership,
            structuresAndProps: structureSpriteCountRef.current
              + (naturalPropsSceneRef.current?.contentCount() ?? 0),
            naturalProps: {
              content: naturalPropsSceneRef.current?.contentCount() ?? 0,
              rebuilds: naturalPropsSceneRef.current?.rebuildCount() ?? 0,
              fallbackTextures: naturalPropsSceneRef.current?.fallbackTextureCount() ?? 0,
              habitatMasses: naturalPropsSceneRef.current?.habitatMassDiagnostics().length ?? 0,
              habitatBedLayers: naturalPropsSceneRef.current?.habitatMassDiagnostics()
                .reduce((total, mass) => total + mass.bedLayerCount, 0) ?? 0,
              legacyHabitat: naturalPropsSceneRef.current?.legacyHabitatCount() ?? 0,
            },
            dressing: layers.seasonalTerrain.children.length + layers.surfaceCare.children.length,
          } : null,
        };
      },
      unrelatedObjectCountProbe: () => {
        const layers = layersRef.current;
        const before = structureSpriteCountRef.current
          + (naturalPropsSceneRef.current?.contentCount() ?? 0);
        if (!layers) return { before, after: before };
        const unrelated = new PIXI.Container();
        unrelated.label = "zk674-unrelated-object-probe";
        layers.objects.addChild(unrelated);
        const after = structureSpriteCountRef.current
          + (naturalPropsSceneRef.current?.contentCount() ?? 0);
        unrelated.destroy();
        return { before, after };
      },
      setPathMaterialVisibilityForTest: (visible: boolean) => {
        const layer = layersRef.current?.smoothSurfaces.children.find(
          (child) => child.label === "path-material-cross-section",
        );
        if (!layer) return false;
        layer.visible = visible;
        appRef.current?.render();
        return true;
      },
      setZoomForTest: (zoom: number) => {
        viewportInputControllerRef.current?.setZoomForTest(zoom);
      },
      focusTileForTest: (x: number, y: number, zoom: number) => {
        viewportInputControllerRef.current?.focusTileForTest(x, y, zoom);
      },
      golferGrounding: (id: number) => liveEntitiesSceneRef.current?.golferGrounding(
        id,
        golfersRef?.current ?? [],
      ) ?? null,
      surfaceHeightAt: (x: number, y: number) => surfaceHeightAt(x, y),
      screenToTile,
      screenToWorld: screenToWorldPoint,
      terrainStrokePointerDownCell: () => (
        viewportInputControllerRef.current?.terrainStrokePointerCell() ?? null
      ),
      resetTerrainStrokePointerDownCell: () => {
        viewportInputControllerRef.current?.resetTerrainStrokePointerCell();
      },
    };
    window.__coursecraftPixiTest = api;
    return () => {
      if (window.__coursecraftPixiTest === api) delete window.__coursecraftPixiTest;
    };
  }, [
    activeShotRoute,
    gallery,
    appReady,
    applyCamera,
    atlasContext,
    course,
    courseSceneComposition,
    activeHoleIndex,
    selectedTeeSet,
    fitDefaultView,
    fitWholeCourse,
    minimumZoom,
    pathScenePlan.key,
    requestedProps.course.theme,
    requestedProps.graphicsQuality,
    requestedProps.resolutionScale,
    requestedProps.season,
    requestedProps.seasonalVisualState,
    renderContext.resolutionScale,
    rotation,
    seasonalPlantsSignature,
    screenToTile,
    screenToWorldPoint,
    surfaceHeightAt,
    worldPointToScreen,
    golfersRef,
    viewportCamera,
  ]);

  // ---------------------------------------------------------------------
  // App lifecycle
  // ---------------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    if (!container) return;

    const app = new PIXI.Application();
    const m27Phases = import.meta.env.DEV ? startM27PhaseObservation(app) : null;
    let firstCourseRender: FirstCourseRender | null = null;
    let resumeAtlasRequestId: number | undefined;
    setRendererPresented(false);
    setRendererError(false);

    const init = async () => {
      const width = Math.max(container.clientWidth || 800, 100);
      const height = Math.max(container.clientHeight || 600, 100);

      const { theme, graphicsQuality, season, standardPath, resumingPlayerFlight } = initialRendererConfigRef.current;
      // A restored flight is already in motion. Start the mounted course's
      // required scene and asset loading while its renderer initializes.
      const resumeScenes = resumingPlayerFlight ? loadCourseSceneModules() : undefined;
      const resumeAtlases = resumingPlayerFlight ? loadAtlases(theme, graphicsQuality, season) : undefined;
      const resumePath = resumingPlayerFlight && standardPath ? prepareParklandPath(graphicsQuality) : undefined;
      if (resumeAtlases) resumeAtlasRequestId = atlasActivationSnapshot().pending?.requestId;
      // Init can fail or be cancelled before reaching either await.
      void resumeScenes?.catch(() => {});
      void resumeAtlases?.catch(() => {});
      m27Phases?.stamp("appInitStart");
      await app.init({
        width,
        height,
        backgroundColor: 0xdfe8d8, // soft parchment-green backdrop
        // Avoid presenting empty frames while the scene modules and atlases load.
        autoStart: false,
        antialias: courseAntialias(PIXI.getTestContext),
        resolution: (window.devicePixelRatio || 1) * initialRendererConfigRef.current.resolutionScale,
        autoDensity: true,
      });
      m27Phases?.stamp("appInitEnd");

      if (cancelled) {
        app.stage.removeChildren().forEach(destroySceneSubtree);
        app.destroy({ removeView: true, releaseGlobalResources: false }, { children: true, texture: true });
        releaseIdleGraphicsPools(idleGraphicsPoolApi);
        return;
      }
      m27Phases?.stamp("deferredStart");
      const [deferredWorldScenes, terrainWaterScenes, compositionModule, cameraModule, viewportInputControllerModule] = await (resumeScenes ?? loadCourseSceneModules());
      m27Phases?.stamp("deferredEnd");
      if (cancelled) {
        app.stage.removeChildren().forEach(destroySceneSubtree);
        app.destroy({ removeView: true, releaseGlobalResources: false }, { children: true, texture: true });
        releaseIdleGraphicsPools(idleGraphicsPoolApi);
        return;
      }

      m27Phases?.stamp("atlasStart");
      const [activation] = await Promise.all([
        resumeAtlases ?? loadAtlases(theme, graphicsQuality, season),
        resumePath ?? (standardPath ? prepareParklandPath(graphicsQuality) : undefined),
      ]);
      m27Phases?.stamp("atlasEnd");
      if (cancelled) {
        app.stage.removeChildren().forEach(destroySceneSubtree);
        app.destroy({ removeView: true, releaseGlobalResources: false }, { children: true, texture: true });
        releaseIdleGraphicsPools(idleGraphicsPoolApi);
        return;
      }
      deferredWorldScenesRef.current = deferredWorldScenes;
      viewportInputControllerModuleRef.current = viewportInputControllerModule;
      sceneCameraDeriversRef.current = [
        compositionModule.deriveEditorSceneComposition,
        cameraModule.deriveCourseSceneCamera,
      ];
      const initialCompositionInput = initialCameraCompositionInputRef.current;
      setCourseSceneCompositionEntry([
        initialCompositionInput[0],
        initialCompositionInput[1],
        compositionModule.deriveCourseSceneComposition({
          course: initialCompositionInput[0],
          seed: initialCompositionInput[1],
        }),
      ]);

      app.canvas.style.display = "block";
      app.canvas.style.position = "absolute";
      app.canvas.style.top = "0";
      app.canvas.style.left = "0";
      container.appendChild(app.canvas);
      m27Phases?.attach(app.canvas);

      // Shared white diamond texture, tinted per terrain.
      const g = new PIXI.Graphics();
      g.poly([TILE_W / 2, 0, TILE_W, TILE_H / 2, TILE_W / 2, TILE_H, 0, TILE_H / 2]);
      g.fill(0xffffff);
      g.stroke({ width: 1, color: 0xffffff, alpha: 0.35 });
      const diamondTexture = app.renderer.generateTexture(g);
      g.destroy();

      // Build the layer tree (see header comment for architecture).
      const world = new PIXI.Container();
      const surround = new PIXI.Container();
      const terrain = new PIXI.Container();
      const smoothSurfaces = new PIXI.Container();
      const seasonalTerrain = new PIXI.Container();
      const surfaceCare = new PIXI.Container();
      const estateSeam = new PIXI.Container();
      const terrainDecals = new PIXI.Container();
      const sceneDecals = deferredWorldScenes.createStableSceneDecalLayers(terrainDecals);
      const surfaceEditor = new PIXI.Container();
      const objects = new PIXI.Container();
      objects.sortableChildren = true;
      const fx = new PIXI.Container();
      const screenOverlay = new PIXI.Container();

      world.addChild(surround, terrain, smoothSurfaces, seasonalTerrain, surfaceCare, estateSeam, terrainDecals, surfaceEditor, objects, fx);

      app.stage.addChild(world, screenOverlay);

      app.stage.eventMode = "static";
      // The viewport picks from stage coordinates. Scene children only draw.
      app.stage.interactiveChildren = false;
      app.stage.hitArea = app.screen;

      appRef.current = app;
      layersRef.current = { world, surround, terrain, smoothSurfaces, seasonalTerrain, surfaceCare, estateSeam, terrainDecals, sceneDecals, surfaceEditor, objects, fx, screenOverlay };
      const terrainWaterScene = terrainWaterScenes.createTerrainWaterSceneSystem({
        surround,
        terrain,
        smoothSurfaces,
        estateSeam,
      });
      terrainWaterScene.diamondTexture = terrainWaterScene.ownGeneratedTexture(diamondTexture);
      terrainWaterSceneRef.current = terrainWaterScene;
      if (activation.context) {
        setRenderContext({
          atlas: activation.context,
          seasonalVisualState: initialRendererConfigRef.current.seasonalVisualState,
          resolutionScale: initialRendererConfigRef.current.resolutionScale,
        });
      }
      firstCourseRender = deferredWorldScenes.observeFirstCourseRender(app,
        () => currentRenderSnapshotRef.current,
        () => {
          if (!cancelled && appRef.current === app) {
            // A restored shot already has its own running clock. Keep drawing
            // every frame so an immediate pause displays the exact saved flight.
            if (currentRenderSnapshotRef.current.playerRound?.phase !== "flight") app.stop();
            setRendererPresented(true);
            onFirstCoursePresentedRef.current?.();
            m27Phases?.stamp("firstRootPresented");
          }
        });
      firstCourseRenderRef.current = firstCourseRender;
      setAppReady(true);
      devLog(`initialized ${width}x${height}`);
    };

    void init().catch((error: unknown) => {
      m27Phases?.dispose();
      firstCourseRender?.dispose();
      if (cancelled) {
        terrainWaterSceneRef.current?.destroy();
        terrainWaterSceneRef.current = null;
        try { app.stage.removeChildren().forEach(destroySceneSubtree); app.destroy({ removeView: true, releaseGlobalResources: false }, { children: true, texture: false, textureSource: false }); releaseIdleGraphicsPools(idleGraphicsPoolApi); } catch { /* partial initialization */ }
        return;
      }
      console.error("[PixiStage] Course renderer initialization failed", error);
      if (resumeAtlasRequestId !== undefined && atlasActivationSnapshot().pending?.requestId === resumeAtlasRequestId) {
        supersedePendingAtlasLoad();
      }
      deferredWorldScenesRef.current = null;
      viewportInputControllerModuleRef.current = null;
      sceneCameraDeriversRef.current = null;
      setRendererError(true);
      parklandOrderedSelectionRef.current?.dispose();
      parklandOrderedSelectionRef.current = null;
      terrainWaterSceneRef.current?.destroy();
      terrainWaterSceneRef.current = null;
      try { app.stage.removeChildren().forEach(destroySceneSubtree); app.destroy({ removeView: true, releaseGlobalResources: false }, { children: true, texture: false, textureSource: false }); releaseIdleGraphicsPools(idleGraphicsPoolApi); } catch { /* partially initialized */ }
    });

    return () => {
      cancelled = true;
      m27Phases?.dispose();
      firstCourseRender?.dispose();
      if (firstCourseRenderRef.current === firstCourseRender) firstCourseRenderRef.current = null;
      supersedePendingAtlasLoad();
      setAppReady(false);
      viewportInputControllerRef.current?.destroy();
      viewportInputControllerRef.current = null;
      // Scene-owned display objects and fallback textures must be released
      // before the application recursively tears down the shared layer tree.
      sceneSystemHostRef.current?.dispose();
      sceneSystemHostRef.current = null;
      atmosphereSceneRef.current = null;
      naturalPropsSceneRef.current = null;
      structuresPropsSceneRef.current = null;
      habitatFieldSceneRef.current = null;
      playerProCollectionSceneRef.current = null;
      holeMarkersSceneRef.current = null;
      mobilityEntitiesSceneRef.current = null;
      liveEntitiesSceneRef.current = null;
      overlaysDiagnosticsSceneRef.current = null;
      // Retired renderer diagnostics cannot stand in for the first frame of a
      // restored shot, even when loading the same retained shot identity.
      (window as unknown as { __ccPlayerShotPlayback?: ReturnType<OverlaysDiagnosticsSceneSystem["playerShotPlayback"]> }).__ccPlayerShotPlayback = null;
      parklandOrderedSelectionRef.current?.dispose();
      parklandOrderedSelectionRef.current = null;
      terrainWaterSceneRef.current?.destroy();
      terrainWaterSceneRef.current = null;
      deferredWorldScenesRef.current = null;
      viewportInputControllerModuleRef.current = null;
      layersRef.current = null;
      structureSpriteCountRef.current = 0;
      surfaceCareWorkersRef.current = [];
      if (appRef.current) {
        // Scene systems release generated textures explicitly. Atlas textures
        // are borrowed residency resources and must never be recursively
        // destroyed by the Pixi application.
        appRef.current.stage.removeChildren().forEach(destroySceneSubtree);
        appRef.current.destroy({ removeView: true, releaseGlobalResources: false }, { children: true, texture: false, textureSource: false });
        appRef.current = null;
        releaseIdleGraphicsPools(idleGraphicsPoolApi);
      }
    };
  }, []);

  // Resolution is an adaptive quality setting, not an app-lifecycle setting.
  // Resize the current renderer in place so a quality tier change cannot tear
  // down the canvas, blank the course, or interrupt an editor gesture.
  useEffect(() => {
    if (!appReady) return;
    const app = appRef.current;
    const container = containerRef.current;
    if (!app || !container) return;
    const width = Math.max(container.clientWidth || 100, 100);
    const height = Math.max(container.clientHeight || 100, 100);
    const resolution = (window.devicePixelRatio || 1) * props.resolutionScale;
    if (
      Math.abs(app.renderer.resolution - resolution) < 0.001
      && app.screen.width === width
      && app.screen.height === height
    ) return;
    app.renderer.resize(width, height, resolution);
    app.stage.hitArea = app.screen;
    applyCamera();
  }, [appReady, applyCamera, props.resolutionScale]);

  const buildMacroLandformRaster = useMemo(createLandformLightingCache, []);

  useEffect(() => {
    if (!appReady) return;
    const requestedTheme = getBiomeDefinition(requestedProps.course.theme).key;
    const requestedQuality = requestedProps.graphicsQuality;
    const requestedSeason = requestedProps.season ?? null;
    const requestedBundleKey = `${requestedTheme}:${requestedQuality}`;
    const requestedSeasonalVisualSignature = seasonalPlantSceneSignature(
      requestedProps.seasonalVisualState,
    );
    const identityMatchesRendered = (
      atlasContext.biome === requestedTheme
      && atlasContext.quality === requestedQuality
      && atlasContext.season === requestedSeason
    );
    const activationBefore = atlasActivationSnapshot();
    if (
      activationBefore.pending
      && (
        activationBefore.pending.bundleKey !== requestedBundleKey
        || activationBefore.pending.season !== requestedSeason
      )
    ) supersedePendingAtlasLoad();
    const activation = atlasActivationSnapshot();
    const activeMatchesRendered = (
      activation.requestId === atlasContext.requestId
      && activation.generation === atlasContext.generation
      && (
        atlasContext.status === "fallback"
          ? activation.bundleKey === null && activation.overlayKey === null
          : activation.bundleKey === atlasContext.bundleKey
            && activation.overlayKey === atlasContext.overlayKey
      )
    );
    if (identityMatchesRendered && activeMatchesRendered) {
      setRenderContext((current) => (
        seasonalPlantSceneSignature(current.seasonalVisualState) === requestedSeasonalVisualSignature
        && current.resolutionScale === requestedProps.resolutionScale
          ? current
          : {
            ...current,
            seasonalVisualState: requestedProps.seasonalVisualState,
            resolutionScale: requestedProps.resolutionScale,
          }
      ));
      return;
    }
    const request = new AbortController();
    const activate = async () => {
      if (atlasContext.biome === requestedTheme && atlasContext.quality !== requestedQuality
        && requestedQuality !== "low") {
        // Fetch the next bundle while lighting runs. Only loadAtlases can
        // activate it, and it retains the normal retry and fallback policy.
        void prefetchCourseBaseAtlas(requestedTheme, requestedQuality).catch(() => undefined);
        await buildMacroLandformRaster.prepare(
          requestedQuality === "high" ? 6 : 4, request.signal, prepareLandform,
        );
        if (request.signal.aborted) return;
      }
      const [activation] = await Promise.all([
        loadAtlases(requestedTheme, requestedQuality, requestedSeason),
        standardPath ? prepareParklandPath(requestedQuality) : undefined,
      ]);
      if (!request.signal.aborted && activation.context) {
        setRenderContext({
          atlas: activation.context,
          seasonalVisualState: requestedProps.seasonalVisualState,
          resolutionScale: requestedProps.resolutionScale,
        });
      }
    };
    void activate();
    return () => request.abort();
  }, [
    buildMacroLandformRaster,
    appReady,
    atlasContext.biome,
    atlasContext.bundleKey,
    atlasContext.generation,
    atlasContext.overlayKey,
    atlasContext.quality,
    atlasContext.requestId,
    atlasContext.season,
    atlasContext.status,
    requestedProps.course.theme,
    requestedProps.graphicsQuality,
    requestedProps.resolutionScale,
    requestedProps.season,
    requestedProps.seasonalVisualState,
    standardPath,
  ]);

  // Controller owns resize, initialization, external camera and reporting.
  useEffect(() => {
    if (!appReady || !courseSceneComposition) return;
    const controller = viewportInputControllerRef.current;
    if (!controller) return;
    if (cameraState || props.referenceCamera) {
      controller.initializeDefault();
    } else {
      const signature = [
        course.name, course.width, course.height, activeHoleIndex,
        course.activePinRotation ?? "A", selectedTeeSet ?? "member",
        courseSceneComposition.semanticSeed,
      ].join(":");
      controller.autoFit(signature, props.firstFairway);
    }
    controller.applyReferenceCamera(props.referenceCamera ?? null);
    controller.restoreCamera(props.restoredCamera ?? null);
  }, [
    activeHoleIndex, appReady, cameraState, course.activePinRotation,
    course.height, course.name, course.width, courseSceneComposition,
    props.firstFairway, props.referenceCamera, props.restoredCamera, selectedTeeSet,
  ]);

  useEffect(() => {
    if (appReady && props.cameraJump) viewportInputControllerRef.current?.jump(
      props.cameraJump.center, props.cameraJump.endpoints, props.cameraJump.practice,
    );
  }, [appReady, props.cameraJump]);

  // Frame a new decision once. Club changes and taps must never undo a pan.
  const framedShot = useRef<string | null>(null);
  useEffect(() => {
    const round = props.playerRound;
    if (!round || round.phase !== "awaiting_shot") {
      framedShot.current = null;
      return;
    }
    const path = props.playerShotPreview?.expectedFlight;
    if (!appReady || props.referenceCamera || !path || (props.puttCloseUp && path.groundOnly)
      || (round.kind === "exhibition" && round.course.holes.length === 1)
      || path.from.x !== round.ball.x || path.from.y !== round.ball.y) return;
    const key = [round.id, round.currentHoleIndex, round.ball.x, round.ball.y].join("/");
    if (framedShot.current === key) return;
    framedShot.current = key;
    const finish = path.groundPath?.at(-1) ?? path.landing;
    viewportInputControllerRef.current?.jump(round.ball, [round.ball, path.landing, finish], true);
  }, [appReady, props.playerRound, props.playerShotPreview, props.puttCloseUp, props.referenceCamera]);

  // Wheel, gesture, pan, key, edge-scroll, smoothing and rotation input
  // are attached exactly once by ViewportInputController.

  // ---------------------------------------------------------------------
  // Regional surround — deterministic scenery beyond the playable estate
  // ---------------------------------------------------------------------

  useEffect(() => {
    if (!appReady) return;
    const layers = layersRef.current;
    const terrainScene = terrainWaterSceneRef.current;
    const app = appRef.current;
    if (!layers || !terrainScene || !app) return;
    terrainScene.setRenderer("surround", () => {
    layers.surround.removeChildren().forEach(destroySceneSubtree);
    layers.estateSeam.removeChildren().forEach(destroySceneSubtree);

    const model = generateScenicSurround(course, props.worldSeed);
    const palette = SCENIC_COLORS[getBiomeDefinition(model.theme).content.materials.terrain];
    const ground = new PIXI.Graphics();
    ground.eventMode = "none";
    const quad = (graphics: PIXI.Graphics, x: number, y: number, width: number, height: number) => {
      const corners = [
        worldToIso(x, y, 0, rotation),
        worldToIso(x + width, y, 0, rotation),
        worldToIso(x + width, y + height, 0, rotation),
        worldToIso(x, y + height, 0, rotation),
      ];
      graphics.poly(corners.flatMap((point) => [point.x, point.y]));
    };

    // The solid base covers every legal camera view. Clear to its exact
    // palette color instead of drawing a full-viewport multisampled polygon.
    app.renderer.background.color = palette.base;

    for (const patch of model.patches) {
      quad(ground, patch.x, patch.y, patch.width, patch.height);
      ground.fill({ color: shade(palette.patches[patch.kind], 0.94 + patch.shade * 0.12), alpha: 0.82 });
      quad(ground, patch.x, patch.y, patch.width, patch.height);
      ground.stroke({ width: 1.1, color: darken(palette.patches[patch.kind], 0.72), alpha: 0.38 });
    }

    const drawOcean = (edge: CoastEdge) => {
      const far = SCENIC_PLANE_TILES;
      const first = model.coastline[0];
      const last = model.coastline[model.coastline.length - 1];
      if (!first || !last) return;
      let worldPolygon: Point[];
      if (edge === "north" || edge === "south") {
        const farY = edge === "north" ? -far : course.height + far;
        worldPolygon = [
          { x: -far, y: farY },
          { x: course.width + far, y: farY },
          { x: course.width + far, y: last.y },
          ...model.coastline.slice().reverse(),
          { x: -far, y: first.y },
        ];
      } else {
        const farX = edge === "west" ? -far : course.width + far;
        worldPolygon = [
          { x: farX, y: -far },
          { x: farX, y: course.height + far },
          { x: last.x, y: course.height + far },
          ...model.coastline.slice().reverse(),
          { x: first.x, y: -far },
        ];
      }
      const projected = worldPolygon.map((point) => worldToIso(point.x, point.y, 0, rotation));
      ground.poly(projected.flatMap((point) => [point.x, point.y]));
      ground.fill(palette.ocean);
    };
    if (model.coast) drawOcean(model.coast);

    for (const road of model.roads) {
      const from = worldToIso(road.from.x, road.from.y, 0, rotation);
      const to = worldToIso(road.to.x, road.to.y, 0, rotation);
      ground.moveTo(from.x, from.y); ground.lineTo(to.x, to.y);
      ground.stroke({ width: 8, color: darken(palette.road, 0.72), alpha: 0.45 });
      ground.moveTo(from.x, from.y); ground.lineTo(to.x, to.y);
      ground.stroke({ width: 5.5, color: palette.road, alpha: 0.88 });
    }

    layers.surround.addChild(ground);

    // Continue the exact authored Links water material across the playable
    // boundary, fading it into the regional ocean rather than exposing the
    // estate as a darker, tile-textured triangle offshore.
    if (model.coast) {
      const oceanDetail = new PIXI.Container();
      oceanDetail.eventMode = "none";
      const band = 24;
      const material = getTerrainMaterial(model.theme, "water");
      for (let y = -band; y < course.height + band; y++) for (let x = -band; x < course.width + band; x++) {
        if (x >= 0 && y >= 0 && x < course.width && y < course.height) continue;
        if (!isScenicOceanPoint(model.coast, { x: x + 0.5, y: y + 0.5 }, course.width, course.height, model.coastline)) continue;
        const distance = Math.max(-x, x - course.width + 1, -y, y - course.height + 1, 0);
        if (distance > band) continue;
        const texture = getTerrainFrame(model.theme, props.graphicsQuality, pickTerrainBaseFrame(material, x, y));
        if (!texture) continue;
        terrainScene.borrowTexture(texture);
        const position = worldToIso(x + 0.5, y, 0, rotation);
        const tile = new PIXI.Sprite(texture);
        tile.anchor.set(0.5, 0);
        tile.position.set(position.x, position.y);
        tile.width = TILE_W + 0.75;
        tile.height = TILE_H + 0.5;
        tile.alpha = Math.max(0.08, 1 - distance / (band + 1));
        oceanDetail.addChild(tile);
      }
      layers.surround.addChild(oceanDetail);
    }

    // Sparse wavelets continue the authored Links water language offshore.
    // Their positions are deterministic and stay far from the scenery cap.
    if (model.coast) {
      const waves = new PIXI.Graphics();
      for (let i = 0; i < 180; i++) {
        const a = ((i * 73 + props.worldSeed * 11) >>> 0) % 997 / 997;
        const b = ((i * 151 + props.worldSeed * 7 + 31) >>> 0) % 991 / 991;
        const length = 4 + (i % 7);
        let from: Point;
        let to: Point;
        if (model.coast === "north" || model.coast === "south") {
          const x = -SCENIC_GENERATION_BLEED_TILES + a * (course.width + SCENIC_GENERATION_BLEED_TILES * 2);
          const y = model.coast === "north"
            ? -4 - b * SCENIC_GENERATION_BLEED_TILES
            : course.height + 4 + b * SCENIC_GENERATION_BLEED_TILES;
          from = { x, y }; to = { x: x + length, y };
        } else {
          const x = model.coast === "west"
            ? -4 - b * SCENIC_GENERATION_BLEED_TILES
            : course.width + 4 + b * SCENIC_GENERATION_BLEED_TILES;
          const y = -SCENIC_GENERATION_BLEED_TILES + a * (course.height + SCENIC_GENERATION_BLEED_TILES * 2);
          from = { x, y }; to = { x, y: y + length };
        }
        const p1 = worldToIso(from.x, from.y, 0, rotation);
        const p2 = worldToIso(to.x, to.y, 0, rotation);
        waves.moveTo(p1.x, p1.y); waves.lineTo(p2.x, p2.y);
      }
      waves.stroke({ width: 1.25, color: 0xc9e6ee, alpha: 0.26 });
      waves.eventMode = "none";
      layers.surround.addChild(waves);
    }

    const scenicProps = new PIXI.Container();
    const scenicFoliage = fallbackFoliage();
    scenicProps.once("destroyed", () => scenicFoliage.destroy());
    scenicProps.sortableChildren = true;
    scenicProps.eventMode = "none";
    const scenicTerrain: Terrain = scenicNaturalTerrain(model.theme);
    const seasonalClimate = seasonalPlantClimate(props.seasonalVisualState);
    for (const prop of model.props) {
      const obstacle: Obstacle = { x: Math.round(prop.x), y: Math.round(prop.y), type: prop.type };
      const picked = pickNaturalProp({
        theme: model.theme,
        runSeed: props.worldSeed,
        obstacle,
        terrain: scenicTerrain,
        elevation: 0,
        nearWater: false,
        cultivated: false,
      });
      const seasonal = picked.variant.plantForm === "non-plant"
        ? null
        : seasonalPlantPresentation({
          identity: picked.variant.frame,
          profile: picked.variant.seasonalProfile,
          form: picked.variant.plantForm,
          x: prop.x,
          y: prop.y,
          cultivated: false,
          elevation: 0,
          nearWater: false,
          climate: seasonalClimate,
        });
      const texture = getPropFrame(model.theme, props.graphicsQuality, picked.variant.frame) ?? scenicFoliage.get(picked.variant.frame);
      const position = worldToIso(prop.x, prop.y, 0, rotation);
      if (texture) {
        const sprite = new PIXI.Sprite(texture);
        const anchor = trunkAnchor(picked.variant.frame) ?? picked.variant.anchor;
        sprite.anchor.set(anchor[0], anchor[1]);
        sprite.position.set(position.x, position.y);
        const size = TILE_W * 0.58 * picked.scale * nativeCrownScale(picked.variant.frame);
        sprite.width = size * (seasonal?.scaleX ?? 1);
        sprite.height = size * texture.height / texture.width
          * (seasonal?.scaleY ?? 1);
        sprite.tint = seasonal?.tint ?? 0xffffff;
        sprite.alpha = seasonal?.alpha ?? 1;
        sprite.zIndex = isoDepth(prop.x, prop.y, 0, rotation);
        scenicProps.addChild(sprite);
      } else {
        const marker = new PIXI.Graphics();
        marker.position.set(position.x, position.y);
        marker.zIndex = isoDepth(prop.x, prop.y, 0, rotation);
        if (prop.type === "tree") {
          marker.poly([-5, 0, 0, -14, 5, 0]); marker.fill(darken(palette.base, 0.62));
        } else if (prop.type === "rock") {
          marker.ellipse(0, -2, 5, 3); marker.fill(darken(palette.base, 0.7));
        } else {
          marker.circle(0, -3, 4); marker.fill(darken(palette.base, 0.68));
        }
        scenicProps.addChild(marker);
      }
    }
    scenicProps.sortChildren();
    layers.surround.addChild(scenicProps);

    // A broken landscape seam makes the property limit readable without a
    // glowing rectangular outline. The ocean-facing side deliberately has
    // no seam: the Links sea must remain visually continuous offshore.
    const seam = new PIXI.Graphics();
    const hedge = new PIXI.Graphics();
    const drawEdge = (edge: CoastEdge, length: number) => {
      if (edge === model.coast) return;
      for (let i = 0; i < length; i++) {
        const x = edge === "north" || edge === "south" ? i : edge === "west" ? 0 : course.width - 1;
        const y = edge === "west" || edge === "east" ? i : edge === "north" ? 0 : course.height - 1;
        const elevation = course.elevations[y * course.width + x] ?? 0;
        const a = edge === "north" ? worldToIso(i, 0, elevation, rotation)
          : edge === "south" ? worldToIso(i, course.height, elevation, rotation)
          : edge === "west" ? worldToIso(0, i, elevation, rotation)
          : worldToIso(course.width, i, elevation, rotation);
        const b = edge === "north" ? worldToIso(i + 1, 0, elevation, rotation)
          : edge === "south" ? worldToIso(i + 1, course.height, elevation, rotation)
          : edge === "west" ? worldToIso(0, i + 1, elevation, rotation)
          : worldToIso(course.width, i + 1, elevation, rotation);
        seam.moveTo(a.x, a.y); seam.lineTo(b.x, b.y);
        if (((i * 17 + props.worldSeed + edge.charCodeAt(0)) % 11 + 11) % 11 < 6) {
          hedge.moveTo(a.x, a.y - 1); hedge.lineTo(b.x, b.y - 1);
        }
      }
    };
    drawEdge("north", course.width);
    drawEdge("south", course.width);
    drawEdge("west", course.height);
    drawEdge("east", course.height);
    seam.stroke({ width: 2.2, color: palette.seam, alpha: 0.72 });
    hedge.stroke({ width: 3.4, color: palette.hedge, alpha: 0.78 });
    seam.eventMode = "none"; hedge.eventMode = "none";
    layers.estateSeam.addChild(seam, hedge);
    stampAtlasGeneration(layers.surround, atlasRevision);
    stampAtlasGeneration(layers.estateSeam, atlasRevision);
    });
  }, [
    appReady,
    atlasRevision,
    course,
    props.graphicsQuality,
    props.worldSeed,
    rotation,
    props.seasonalVisualState,
    seasonalPlantsSignature,
  ]);

  // ---------------------------------------------------------------------
  // Terrain layer — tinted diamond sprites, back-to-front
  // ---------------------------------------------------------------------

  useEffect(() => {
    if (!appReady) return;
    const layers = layersRef.current;
    const terrainScene = terrainWaterSceneRef.current;
    const diamond = terrainScene?.diamondTexture;
    if (!layers || !terrainScene || !diamond) return;
    terrainScene.setRenderer("terrain", () => {
    const presentationRenderCourse = { ...course, tiles: presentationTiles };

    const w = course.width;
    const h = course.height;
    const cols = Math.ceil(w / CHUNK_TILES);
    const rows = Math.ceil(h / CHUNK_TILES);
    const elev = (x: number, y: number) => getElevation(course, x, y);
    // The shared path plan replaces path cells with presentation-only turf.
    // Atlas chunks and connected turf therefore cannot leave a whole-cell
    // path diamond beneath the separately rendered narrow ribbon.
    const composableRuntime = presentationRuntime;
    // Composable assets are installed as one atomic bundle, so one field's
    // presence is also the failure-safe readiness signal for its turf cues.
    const composableTurfOwnsTransitions = Boolean(
      getParklandComposableField(course.theme, props.graphicsQuality, "tee"),
    );
    const lowJoinedMaintainedTopReady = props.graphicsQuality === "low"
      && Boolean(composableRuntime)
      && !composableTurfOwnsTransitions;
    const visualTerrainAt = (x: number, y: number): Terrain => {
      const index = y * w + x;
      return presentationTiles[index];
    };
    const careTopology = surfaceCareTopology(course);
    const careState = normalizeSurfaceCareState(course.surfaceCare, course);
    const mowingQualityAt = (index: number): number => {
      const key = careTopology.zoneByTile[index];
      return key ? careState?.records[key]?.mowingQuality ?? 1 : 1;
    };

    const dSE = unrotateWorld(1, 0, rotation); // world offset of screen-lower-right neighbor
    const dSW = unrotateWorld(0, 1, rotation); // world offset of screen-lower-left neighbor
    const edgeCorners = (x: number, y: number, dx: number, dy: number): [Point, Point] => {
      if (dx === 1) return [{ x: x + 1, y }, { x: x + 1, y: y + 1 }];
      if (dx === -1) return [{ x, y }, { x, y: y + 1 }];
      if (dy === 1) return [{ x, y: y + 1 }, { x: x + 1, y: y + 1 }];
      return [{ x, y }, { x: x + 1, y }];
    };

    // Accessibility and legacy-biome tint fallback. Theme/material selection
    // itself is data-driven through the exhaustive terrain material registry.
    const THEMED_COLORS: Record<Terrain, number> = props.colorVision === "standard"
      ? { ...COLORS, ...getBiomeDefinition(course.theme).presentation.tileTints }
      : TERRAIN_PALETTES[props.colorVision];
    const seasonalByTerrain = Object.fromEntries(TERRAIN_KINDS.map((terrain) => [
      terrain,
      props.seasonalVisualState
        ? seasonalTerrainTreatment({
          state: props.seasonalVisualState,
          terrain,
          quality: props.graphicsQuality,
          colorVision: props.colorVision,
          baseColor: THEMED_COLORS[terrain],
          reducedMotion: props.reducedMotion,
        })
        : null,
    ])) as Record<Terrain, SeasonalTerrainTreatment | null>;
    const seasonalTerrainSignature = TERRAIN_KINDS.map((terrain) =>
      seasonalByTerrain[terrain]?.signature ?? `${terrain}:same-biome-base`,
    ).join("|");
    const cliffFaces = getBiomeDefinition(course.theme).presentation.cliffFaces;
    const hillCapEdges = composableTurfOwnsTransitions ? [] : TERRAIN_EDGES;
    const capStrength = hillReliefStrength(course.theme);
    const reliefStyles = Object.fromEntries(TERRAIN_KINDS.map((terrain) => [
      terrain, terrainReliefStyle(course.theme, terrain),
    ])) as Record<Terrain, TerrainReliefStyle | null>;
    const transitionNeighbors = Object.fromEntries(TERRAIN_KINDS.map((terrain) => [
      terrain,
      new Set(TERRAIN_KINDS.filter((neighbor) =>
        terrainBoundaryFor(terrain, neighbor)?.owner === terrain
        && !(composableTurfOwnsTransitions && composableRuntime!.isParklandComposableTransition(terrain, neighbor)),
      )),
    ]));
    // Mow stripes (ZKU-149) use the nearest hole's tee-to-green axis.
    // Every chunk reads the same axes for this course projection.
    const holeAxes = course.holes
      .filter((hole) => hole.tee && hole.green)
      .map((hole) => {
        const ax = hole.tee!.x;
        const ay = hole.tee!.y;
        const dx = hole.green!.x - ax;
        const dy = hole.green!.y - ay;
        const len2 = Math.max(1e-6, dx * dx + dy * dy);
        return { ax, ay, dx, dy, len2 };
      });

    const setChunkBounds = (chunk: TerrainWaterChunk, cx: number, cy: number) => {
      const x0 = cx * CHUNK_TILES;
      const y0 = cy * CHUNK_TILES;
      const x1 = Math.min(w, x0 + CHUNK_TILES);
      const y1 = Math.min(h, y0 + CHUNK_TILES);

      // Culling bounds: projected rect corners + elevation headroom.
      const corners = [
        worldToIso(x0, y0, 0, rotation),
        worldToIso(x1, y0, 0, rotation),
        worldToIso(x1, y1, 0, rotation),
        worldToIso(x0, y1, 0, rotation),
      ];
      chunk.minX = Math.min(...corners.map((c) => c.x)) - TILE_W / 2;
      chunk.maxX = Math.max(...corners.map((c) => c.x)) + TILE_W / 2;
      chunk.minY = Math.min(...corners.map((c) => c.y)) - ELEVATION_MAX * ELEVATION_STEP_PX - TILE_H;
      chunk.maxY = Math.max(...corners.map((c) => c.y)) + TILE_H;
    };

    /** Rebuild one chunk's contents in place (cliffs first, tops in depth order). */
    const buildChunk = (chunk: TerrainWaterChunk, cx: number, cy: number) => {
      const rebuildStartedAt = performance.now();
      const x0 = cx * CHUNK_TILES;
      const y0 = cy * CHUNK_TILES;
      const x1 = Math.min(w, x0 + CHUNK_TILES);
      const y1 = Math.min(h, y0 + CHUNK_TILES);

      chunk.container.removeChildren().forEach(destroySceneSubtree);
      chunk.waterSprites = [];
      chunk.foamSprites = [];
      chunk.groundCoverSprites = [];

      // Cliff faces render behind this chunk's tile tops.
      const cliffs = new PIXI.Graphics();
      chunk.container.addChild(cliffs);
      const reliefBanks = new PIXI.Graphics();
      chunk.container.addChild(reliefBanks);
      const hillCaps = new PIXI.Graphics();
      const face = (x: number, y: number, d: Point, color: number) => {
        const e = elev(x, y);
        const nx = x + d.x;
        const ny = y + d.y;
        // The regional surround continues beyond the course. Treat exterior
        // neighbors as level with the perimeter rather than exposing the old
        // brown "cut slab" face around the whole map.
        const ne = nx < 0 || ny < 0 || nx >= w || ny >= h ? e : elev(nx, ny);
        if (ne >= e || e <= 0) return;
        // Joined maintained turf owns its complete top plane. A legacy dirt
        // face between two cells of that same component would cut a green,
        // tee, or fairway into disconnected slabs beneath the shared mesh.
        if (!shouldRenderLegacyElevationFace(
          visualTerrainAt(x, y),
          visualTerrainAt(nx, ny),
          Boolean(presentationRuntime),
        )) return;
        const [c1, c2] = edgeCorners(x, y, d.x, d.y);
        const a = worldToIso(c1.x, c1.y, e, rotation);
        const b = worldToIso(c2.x, c2.y, e, rotation);
        const drop = (e - ne) * ELEVATION_STEP_PX;
        cliffs.poly([a.x, a.y, b.x, b.y, b.x, b.y + drop, a.x, a.y + drop]);
        cliffs.fill(color);
      };
      const recessedFace = (x: number, y: number, e: number, d: Point, style: TerrainReliefStyle) => {
        const nx = x + d.x;
        const ny = y + d.y;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || elev(nx, ny) !== e) return;
        const neighborInset = terrainSurfaceInsetPx(visualTerrainAt(nx, ny));
        if (neighborInset >= style.surfaceInsetPx) return;
        const [c1, c2] = edgeCorners(x, y, d.x, d.y);
        const a = worldToIso(c1.x, c1.y, e, rotation);
        const b = worldToIso(c2.x, c2.y, e, rotation);
        reliefBanks.poly([
          a.x, a.y + neighborInset,
          b.x, b.y + neighborInset,
          b.x, b.y + style.surfaceInsetPx,
          a.x, a.y + style.surfaceInsetPx,
        ]);
        const isFront =
          (d.x === dSW.x && d.y === dSW.y) ||
          (d.x === dSE.x && d.y === dSE.y);
        reliefBanks.fill(isFront ? style.bankDark : style.bankLight);
      };

      // Depth-ordered tile list within the chunk.
      const order: Array<{ x: number; y: number }> = [];
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) order.push({ x, y });
      order.sort(
        (a, b) => isoDepth(a.x + 0.5, a.y + 0.5, 0, rotation) - isoDepth(b.x + 0.5, b.y + 0.5, 0, rotation)
      );

      for (const { x, y } of order) {
        // The connected Parkland scene already owns these cliffs and bunkers.
        if (!composableTurfOwnsTransitions) {
          face(x, y, dSW, cliffFaces.sw);
          face(x, y, dSE, cliffFaces.se);
        }
        const terrain = visualTerrainAt(x, y);
        if (composableTurfOwnsTransitions && terrain === "sand") continue;
        const style = reliefStyles[terrain];
        if (!style) continue;
        const e = elev(x, y);
        for (const edge of TERRAIN_EDGES) recessedFace(x, y, e, edge, style);
      }
      for (const { x, y } of order) {
        const terrain = visualTerrainAt(x, y);
        const joinedMaintainedTop = lowJoinedMaintainedTopReady && isMaintained(terrain);
        // Joined hazard masks, not whole-cell atlas diamonds/lips, own all
        // visible water. Low already used this exact rough underlay.
        const underlayTerrain = hazardChunkUnderlay(
          maintainedChunkUnderlay(terrain, lowJoinedMaintainedTopReady),
          composableTurfOwnsTransitions,
        );
        const material = getTerrainMaterial(course.theme, underlayTerrain);
        const e = elev(x, y);
        const groundPosition = worldToIso(x + 0.5, y, e, rotation);
        const surfaceInset = terrainSurfaceInsetPx(terrain);
        const p = { x: groundPosition.x, y: groundPosition.y + surfaceInset };
        // NW-sun slope shade from central-difference normals (world-fixed sun).
        const dzdx = (elev(x + 1, y) - elev(x - 1, y)) / 2;
        const dzdy = (elev(x, y + 1) - elev(x, y - 1)) / 2;
        let slopeShade = Math.max(0.8, Math.min(1.12, 1 - 0.07 * (dzdx + dzdy)));
        if (
          isMaintained(underlayTerrain)
          && mowingQualityAt(y * w + x) >= 0.83
        ) {
          slopeShade *= mowingShadeAt(x, y, holeAxes);
        }
        const seasonal = seasonalByTerrain[underlayTerrain];
        const legacyTint = shade(
          darken(seasonal?.color ?? THEMED_COLORS[underlayTerrain], EDGE_DARKEN),
          slopeShade,
        );

        // Authored parkland sources are @2× but remain 64×32 in world space.
        // Other themes intentionally use the safe legacy tint until M21.
        const authored = material.source === "atlas-2x"
          ? getTerrainFrame(course.theme, props.graphicsQuality, pickTerrainBaseFrame(material, x, y))
          : null;
        if (authored) terrainScene.borrowTexture(authored);
        const sprite = new PIXI.Sprite(authored ?? diamond);
        sprite.anchor.set(0.5, 0);
        sprite.position.set(p.x, p.y);
        // A subpixel overlap hides linear-filter alpha hairlines between
        // neighboring @2× diamonds without changing projection or picking.
        sprite.width = authored ? TILE_W + 0.75 : TILE_W;
        sprite.height = authored ? TILE_H + 0.5 : TILE_H;
        sprite.tint = authored && props.colorVision === "standard"
          ? shade(seasonal?.textureTint ?? 0xffffff, slopeShade)
          : legacyTint;
        chunk.container.addChild(sprite);
        if (!joinedMaintainedTop && props.terrainPatterns && terrainPattern(terrain) !== "none") {
          const pattern = new PIXI.Graphics();
          pattern.position.set(p.x, p.y);
          pattern.alpha = 0.38;
          if (terrainPattern(terrain) === "stripe") {
            pattern.moveTo(-22, 12); pattern.lineTo(0, 1);
            pattern.moveTo(-8, 16); pattern.lineTo(15, 5);
            pattern.stroke({ width: 1.5, color: 0xffffff });
          } else if (terrainPattern(terrain) === "crosshatch") {
            pattern.moveTo(-18, 7); pattern.lineTo(0, 16);
            pattern.moveTo(0, 0); pattern.lineTo(18, 9);
            pattern.moveTo(-18, 9); pattern.lineTo(0, 0);
            pattern.moveTo(0, 16); pattern.lineTo(18, 7);
            pattern.stroke({ width: 1.2, color: 0xffffff });
          } else {
            pattern.circle(-12, 8, 1.4); pattern.circle(0, 4, 1.4); pattern.circle(12, 10, 1.4); pattern.circle(0, 14, 1.4);
            pattern.fill(0xffffff);
          }
          chunk.container.addChild(pattern);
        }

        const terrainDetail = deriveTerrainDetail(
          presentationRenderCourse,
          props.worldSeed,
          x,
          y,
        );
        const terrainDetailTexture = terrainDetail
          ? getTerrainDetailFrame(course.theme, props.graphicsQuality, terrainDetail.frame)
          : null;
        if (terrainDetailTexture) terrainScene.borrowTexture(terrainDetailTexture);
        if (terrainDetail && terrainDetailTexture) {
          const detail = new PIXI.Sprite(terrainDetailTexture);
          detail.eventMode = "none";
          detail.anchor.set(0.5, 1);
          detail.position.set(
            p.x + terrainDetail.offsetX,
            p.y + 12 + terrainDetail.offsetY,
          );
          detail.scale.set(terrainDetail.scale);
          chunk.container.addChild(detail);
          chunk.groundCoverSprites.push({ display: detail, tier: terrainDetail.detailTier });
        } else {
          const cover = deriveGroundCover(
            presentationRenderCourse,
            props.worldSeed,
            x,
            y,
          );
          if (cover) {
            const detail = new PIXI.Graphics();
            detail.eventMode = "none";
            detail.position.set(p.x + cover.offsetX, p.y + cover.offsetY);
            detail.alpha = .78;
            if (cover.kind === "native_grass") {
              detail.moveTo(-3, 2); detail.lineTo(-1, -4); detail.moveTo(0, 2); detail.lineTo(1, -5); detail.moveTo(3, 2); detail.lineTo(5, -3);
              detail.stroke({ width: 1.2, color: 0x315f2f });
            } else if (cover.kind === "flowers") {
              detail.circle(-2, 0, 1.3); detail.circle(2, -1, 1.1); detail.fill(0xf4d86b);
            } else if (cover.kind === "reeds") {
              detail.moveTo(-4, 3); detail.lineTo(-4, -7); detail.moveTo(0, 3); detail.lineTo(1, -9); detail.moveTo(4, 3); detail.lineTo(5, -5);
              detail.stroke({ width: 1.35, color: 0x6e7433 });
            } else if (cover.kind === "leaf_litter") {
              detail.ellipse(-3, 0, 2.2, 1); detail.ellipse(2, 2, 1.8, .9); detail.fill(0x795735);
            } else if (cover.kind === "pebbles") {
              detail.circle(-3, 1, 1.4); detail.circle(2, -1, 1.7); detail.fill(0x756b5d);
            } else {
              detail.ellipse(0, 1, 5, 2.2); detail.fill({ color: 0x76563a, alpha: .5 });
            }
            chunk.container.addChild(detail);
            chunk.groundCoverSprites.push({ display: detail, tier: cover.detailTier });
          }
        }

        // Animated water registration (ZKU-150): shimmer phase from position
        // so neighboring tiles never pulse in sync; plus a foam lip along
        // every land edge (drawn on the water side).
        if (underlayTerrain === terrain && (terrain === "water" || terrain === "wetland")) {
          chunk.waterSprites.push({
            sprite,
            baseTint: sprite.tint,
            phase: waterShimmerPhase(x, y),
            gx: x,
            gy: y,
          });
        }

        // True 8-neighbor material boundary. The higher-priority surface owns
        // the seam, so banks/lips never double-render. Elevation joins remain
        // exclusively the cliff layer. Rotation maps all 256 masks into the
        // fixed screen-oriented atlas frame set.
        if (underlayTerrain === terrain && material.source === "atlas-2x") {
          const neighbors = transitionNeighbors[terrain];
          let boundaryMask = 0;
          for (let index = 0; index < AUTOTILE_DIRECTIONS.length; index++) {
            const { dx, dy } = AUTOTILE_DIRECTIONS[index];
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            if (!neighbors.has(visualTerrainAt(nx, ny)) || elev(nx, ny) !== e) continue;
            boundaryMask |= 1 << index;
          }
          if (boundaryMask !== 0) {
            for (const feature of autotileFeatures(rotateAutotileMask(boundaryMask, rotation))) {
              const transitionTexture = getTerrainFrame(course.theme, props.graphicsQuality, terrainTransitionFrame(material, feature));
              if (!transitionTexture) continue;
              terrainScene.borrowTexture(transitionTexture);
              const lip = new PIXI.Sprite(transitionTexture);
              lip.anchor.set(0.5, 0);
              // Recessed hazards keep their lip on the surrounding ground plane;
              // the base material sits below it and the bank face bridges the gap.
              lip.position.set(groundPosition.x, groundPosition.y);
              lip.width = TILE_W;
              lip.height = TILE_H;
              lip.tint = props.colorVision === "standard"
                ? shade(seasonal?.textureTint ?? 0xffffff, slopeShade)
                : legacyTint;
              chunk.container.addChild(lip);
              if ((terrain === "water" || terrain === "wetland") && feature.kind === "edge") {
                chunk.foamSprites.push({ sprite: lip, phase: ((x * 5 + y * 11) % 16) / 16 * Math.PI * 2 });
              }
            }
          }
        }

        // A restrained bevel on the higher tile softens elevation steps into
        // rounded hill caps. Links intentionally carries the strongest cue.
        for (const edge of hillCapEdges) {
          const nx = x + edge.x;
          const ny = y + edge.y;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || elev(nx, ny) >= e) continue;
          if (!shouldRenderLegacyElevationFace(
            terrain,
            visualTerrainAt(nx, ny),
            Boolean(presentationRuntime),
          )) continue;
          const [c1, c2] = edgeCorners(x, y, edge.x, edge.y);
          const a = worldToIso(c1.x, c1.y, e, rotation);
          const b = worldToIso(c2.x, c2.y, e, rotation);
          const isFront =
            (edge.x === dSW.x && edge.y === dSW.y) ||
            (edge.x === dSE.x && edge.y === dSE.y);
          hillCaps.moveTo(a.x, a.y + surfaceInset);
          hillCaps.lineTo(b.x, b.y + surfaceInset);
          hillCaps.stroke({
            width: isFront ? 2.4 : 1.5,
            color: isFront ? 0x263b2d : 0xe8e2af,
            alpha: (isFront ? 0.3 : 0.22) * capStrength,
            cap: "round",
          });
        }
      }
      chunk.container.addChild(hillCaps);

      if (CHUNK_DEBUG) {
        const border = new PIXI.Graphics();
        border.rect(chunk.minX, chunk.minY, chunk.maxX - chunk.minX, chunk.maxY - chunk.minY);
        border.stroke({ width: 1, color: 0xff00ff, alpha: 0.6 });
        chunk.container.addChild(border);
      }
      terrainScene.markChunkRebuild();
      recordM35Metric("chunkRebuild", performance.now() - rebuildStartedAt);
    };

    const chunkIndex = (cx: number, cy: number) => cy * cols + cx;
    const prevTiles = terrainScene.previousTiles;
    const prevCareVisualSignatures = terrainScene.previousCareVisualSignatures;
    const prevElevations = terrainScene.previousElevations;
    const fullRebuild =
      terrainScene.chunks.length !== cols * rows ||
      terrainScene.builtRotation !== rotation ||
      terrainScene.builtAtlasGeneration !== atlasRevision ||
      terrainScene.builtSeasonalTerrainSignature !== seasonalTerrainSignature ||
      !prevTiles ||
      prevTiles.length !== presentationTiles.length ||
      !prevCareVisualSignatures ||
      prevCareVisualSignatures.length !== careVisualSignatures.length;

    terrainScene.setChunkBuilder((chunk, index) => buildChunk(chunk, index % cols, Math.floor(index / cols)));
    if (fullRebuild) {
      // Only build visible chunks when a viewport first attaches or
      // receives a replacement atlas. A seasonal revision still covers
      // the entire course, as do rotation and geometry rebuilds.
      const deferOffscreen = terrainScene.builtAtlasGeneration !== atlasRevision
        && Boolean(viewportInputControllerRef.current);
      layers.terrain.removeChildren();
      terrainScene.chunks.forEach((c) => destroySceneSubtree(c.container));
      terrainScene.chunks = [];
      terrainScene.builtRotation = rotation;
      terrainScene.builtAtlasGeneration = atlasRevision;
      terrainScene.builtSeasonalTerrainSignature = seasonalTerrainSignature;

      // Create chunk containers and add them back-to-front for this rotation.
      const chunkOrder: Array<{ cx: number; cy: number }> = [];
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) chunkOrder.push({ cx, cy });
      chunkOrder.sort((a, b) => {
        const da = isoDepth((a.cx + 0.5) * CHUNK_TILES, (a.cy + 0.5) * CHUNK_TILES, 0, rotation);
        const db = isoDepth((b.cx + 0.5) * CHUNK_TILES, (b.cy + 0.5) * CHUNK_TILES, 0, rotation);
        return da - db;
      });
      const chunks: TerrainWaterChunk[] = new Array(cols * rows);
      for (const { cx, cy } of chunkOrder) {
        const chunk: TerrainWaterChunk = {
          container: new PIXI.Container(),
          minX: 0, minY: 0, maxX: 0, maxY: 0,
          waterSprites: [],
          foamSprites: [],
          groundCoverSprites: [],
        };
        layers.terrain.addChild(chunk.container);
        setChunkBounds(chunk, cx, cy);
        if (deferOffscreen) chunk.container.visible = false;
        else buildChunk(chunk, cx, cy);
        chunks[chunkIndex(cx, cy)] = chunk;
      }
      terrainScene.chunks = chunks;
      terrainScene.resetPendingChunks(deferOffscreen ? chunks : []);
      devLog(`full terrain rebuild: ${cols}x${rows} chunks (rot ${rotation})`);
    } else {
      // Incremental: diff tiles+elevations, mark touched chunks (expanded by
      // one tile — shading and cliff faces read neighboring tiles).
      const dirty = new Set<number>();
      for (let i = 0; i < presentationTiles.length; i++) {
        if (
          presentationTiles[i] === prevTiles[i] &&
          careVisualSignatures[i] === prevCareVisualSignatures[i] &&
          (course.elevations?.[i] ?? 0) === (prevElevations?.[i] ?? 0)
        ) {
          continue;
        }
        const x = i % w;
        const y = Math.floor(i / w);
        const cx0 = Math.max(0, Math.floor((x - 1) / CHUNK_TILES));
        const cx1 = Math.min(cols - 1, Math.floor((x + 1) / CHUNK_TILES));
        const cy0 = Math.max(0, Math.floor((y - 1) / CHUNK_TILES));
        const cy1 = Math.min(rows - 1, Math.floor((y + 1) / CHUNK_TILES));
        for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) dirty.add(chunkIndex(cx, cy));
      }
      dirty.forEach((ci) => {
        // Hidden, unbuilt chunks pick up the current edit on exposure.
        if (!terrainScene.isChunkPending(terrainScene.chunks[ci])) {
          buildChunk(terrainScene.chunks[ci], ci % cols, Math.floor(ci / cols));
        }
      });
      if (dirty.size > 0) devLog(`rebuilt ${dirty.size} dirty chunk(s), total rebuilds ${terrainScene.diagnostics().chunkRebuilds}`);
    }

    terrainScene.previousTiles = presentationTiles;
    terrainScene.previousCareVisualSignatures = careVisualSignatures;
    terrainScene.previousElevations = course.elevations;
    cullChunks();
    stampAtlasGeneration(layers.terrain, atlasRevision);
    });
  }, [
    appReady,
    atlasRevision,
    course,
    careVisualSignatures,
    presentationTiles,
    rotation,
    cullChunks,
    props.colorVision,
    props.graphicsQuality,
    props.reducedMotion,
    props.seasonalVisualState,
    props.terrainPatterns,
    props.worldSeed,
    presentationRuntime,
  ]);

  const projectMacroLandform = useMemo(createMacroLandformMeshCache, []);
  const buildWasteAreaField = useMemo(createWasteAreaFieldCache, []);
  // A path's turf backing can differ from the actual lie. Don't evict the
  // playable surface's immutable layout when drawing its presentation.
  const backingComponentCacheRef = useRef(createLandscapeComponentCache({ immutableTiles: true, reuseLayoutAcrossTiers: true }));

  // Connected landscape presentation. Gameplay remains whole-tile. The
  // original chunk renderer remains the failure fallback, while Low receives
  // the same common turf field without creating connected-surface owners.
  // Medium/High replace the visible top plane with rounded component masks,
  // a shared visual heightfield, and world-anchored repeating materials.
  useEffect(() => {
    if (!appReady) return;
    const rendererLayers = layersRef.current;
    const terrainScene = terrainWaterSceneRef.current;
    const layer = rendererLayers?.smoothSurfaces;
    if (!layer || !rendererLayers || !terrainScene) return;
    terrainScene.setRenderer("connected", (snapshot) => {
    const rebuildStartedAt = performance.now();
    parklandOrderedSelectionRef.current?.dispose();
    parklandOrderedSelectionRef.current = null;
    layer.removeChildren().forEach(destroySceneSubtree);
    terrainScene.surfaceWaterSprites = [];
    const quality = props.graphicsQuality;
    landformDepthDiagnosticsRef.current = emptyLandformDepthDiagnostics(quality);
    const composableRuntime = presentationRuntime;
    terrainScene.lowPresentationLayer = composableRuntime
      ? composableRuntime.destroyParklandPresentationLayer(terrainScene.lowPresentationLayer)
      : null;
    const composableSources = composableRuntime?.resolveParklandComposableSources(
      course.theme,
      quality,
      (role) => getParklandComposableField(course.theme, quality, role),
    ) ?? null;
    const composableActive = Boolean(composableSources);
    if (composableRuntime) {
      parklandComposableDiagnosticsRef.current = composableRuntime.inactiveParklandComposableDiagnostics(quality);
    }
    const subdivisions = quality === "high" ? 4 : quality === "medium" ? 2 : 1;
    const landscapeComponentCacheRef = sameTerrainTiles(effectiveTiles, presentationTiles)
      ? playableComponentCacheRef : backingComponentCacheRef;
    const components = landscapeComponentCacheRef.current.update(
      presentationTiles,
      course.width,
      course.height,
      landscapeOptionsForQuality(quality),
    ).components;
    const heightfield = visualHeightfield;
    const project = (point: Point) => worldToIso(
      point.x,
      point.y,
      sampleVisualHeight(heightfield, point.x, point.y),
      rotation,
    );
    const themedColors: Record<Terrain, number> = props.colorVision === "standard"
      ? { ...COLORS, ...getBiomeDefinition(course.theme).presentation.tileTints }
      : TERRAIN_PALETTES[props.colorVision];
    const seasonalByTerrain = Object.fromEntries(TERRAIN_KINDS.map((terrain) => [
      terrain,
      props.seasonalVisualState
        ? seasonalTerrainTreatment({
          state: props.seasonalVisualState,
          terrain,
          quality,
          colorVision: props.colorVision,
          baseColor: themedColors[terrain],
          reducedMotion: props.reducedMotion,
        })
        : null,
    ])) as Record<Terrain, SeasonalTerrainTreatment | null>;

    const textureFor = (terrain: Terrain, finePathCore = false) => {
      const parklandPath = finePathCore && course.theme === "parkland" && props.colorVision === "standard" && !props.terrainPatterns;
      const sunlitSand = terrain === "sand" && course.theme === "parkland" && props.colorVision === "standard" && !props.terrainPatterns;
      const baseColor = parklandPath ? PARKLAND_PATH_COLOR : sunlitSand ? 0xefe1b7 : themedColors[terrain];
      const authored = quality !== "low" && !finePathCore && props.colorVision === "standard" && !props.terrainPatterns
        ? getLandscapeMaterialField(course.theme, terrain, quality)
        : null;
      const naturalPond = course.theme === "parkland" && (terrain === "water" || terrain === "wetland");
      if (authored && !authored.destroyed && !sunlitSand && !naturalPond) return terrainScene.borrowTexture(authored);
      const key = [
        getBiomeDefinition(course.theme).key,
        terrain,
        quality,
        props.colorVision,
        props.terrainPatterns ? "pattern" : "plain",
        finePathCore ? "fine-compacted-core" : "standard",
        baseColor.toString(16),
        sunlitSand || naturalPond ? authored?.uid : "",
      ].join(":");
      let texture = terrainScene.landscapeMaterialTextures.get(key);
      if (!texture || texture.destroyed) {
        let floor: HTMLCanvasElement | null = null;
        if (authored && !authored.destroyed) {
          const image = authored.source.resource as CanvasImageSource;
          floor = sunlitSand
            ? sunlitBunkerFloor(image, authored.width, authored.height)
            : pondFloor(image, authored.width, authored.height, terrain === "wetland");
        }
        texture = floor ? new PIXI.Texture({ source: new PIXI.CanvasSource({ resource: floor, addressMode: "repeat", scaleMode: "linear" }) })
          : finePathCore ? createCompactedPathCoreTexture(baseColor, quality)
            : createLandscapeMaterialTexture(terrain, baseColor, quality, props.terrainPatterns);
        terrainScene.ownGeneratedTexture(texture);
        terrainScene.landscapeMaterialTextures.set(key, texture);
      }
      return texture;
    };

    const pathMaterialLayer = new PIXI.Container();
    pathMaterialLayer.eventMode = "none";
    pathMaterialLayer.label = "path-material-cross-section";
    let pathCoreTexture: PIXI.Texture | null = null;
    let pathCoreData: ReturnType<typeof pathMaterialLayerMesh> | null = null;
    const pathTextureIds: string[] = [];
    for (const pathLayer of pathScenePlan.layers) {
      if (!pathLayer.indices.length) continue;
      const authored = pathLayer.role !== "core" && props.colorVision === "standard" && !props.terrainPatterns
        ? getPathMaterialField(course.theme, pathLayer.role, quality)
        : null;
      const hasAuthored = Boolean(authored && !authored.destroyed);
      const texture = hasAuthored ? terrainScene.borrowTexture(authored!) : (pathCoreTexture ??= textureFor("path", true));
      const data = pathMaterialLayerMesh(pathLayer, project);
      if (!data.indices.length) continue;
      if (pathLayer.role === "core") pathCoreData = data;
      const mesh = new PIXI.Mesh({ geometry: new PIXI.MeshGeometry({ positions: data.positions, uvs: data.uvs, indices: data.indices }), texture });
      mesh.eventMode = "none";
      mesh.label = `continuous-path:${pathLayer.role}:${pathScenePlan.key}`;
      mesh.tint = texture === PIXI.Texture.WHITE
        ? shade(themedColors.path, pathLayer.role === "edge" ? .82 : pathLayer.role === "shoulder" ? 1.08 : 1)
        : !hasAuthored && pathLayer.role !== "core"
          ? pathLayer.role === "edge" ? 0xc3bfb4 : 0xdbd1b9
          : seasonalByTerrain.path?.textureTint ?? 0xffffff;
      pathMaterialLayer.addChild(mesh);
      pathTextureIds.push(`${getBiomeDefinition(course.theme).key}:${quality}:path-${pathLayer.role}:${hasAuthored ? "authored" : "procedural"}`);
    }
    pathMaterialDiagnosticsRef.current = {
      active: pathMaterialLayer.children.length > 0, mode: pathScenePlan.mode, quality,
      componentCount: pathScenePlan.componentCount, stripCount: pathMaterialLayer.children.length,
      roles: pathScenePlan.roles, textureIds: pathTextureIds,
      widths: { shoulder: pathScenePlan.widths.maximum * .06, edge: pathScenePlan.widths.maximum * .08 },
      ownership: pathScenePlan.suppressWholeCellPaths ? ["accepted-path-coverage"] : [],
      planKey: pathScenePlan.key, triangleCount: pathScenePlan.triangleCount, widthRange: pathScenePlan.widths,
    };
    // The same last-child append serves both Low paths and the connected tiers.
    const observePathRelief = pathLayerOwnership?.observeAttachment(layer, pathMaterialLayer, atlasRevision, pathScenePlan);

    const componentDepth = (component: LandscapeComponent) => {
      let total = 0;
      const step = Math.max(1, Math.floor(component.cells.length / 64));
      let samples = 0;
      for (let cursor = 0; cursor < component.cells.length; cursor += step) {
        const index = component.cells[cursor];
        const x = index % course.width;
        const y = Math.floor(index / course.width);
        total += isoDepth(
          x + 0.5,
          y + 0.5,
          sampleLandscapeSurfaceHeight(heightfield, component, x + 0.5, y + 0.5),
          rotation,
        );
        samples++;
      }
      return total / Math.max(1, samples);
    };

    const waste = buildWasteAreaField(
      composableActive ? presentationTiles : [], course.width, quality, themedColors.waste_area, props.terrainPatterns, props.colorVision === "standard",
    );

    // Links and Desert Low retain the economical chunk renderer for ordinary
    // terrain. Maintained components receive one joined, one-subdivision top
    // plane so their authored elevation can remain visible without exposing
    // the suppressed dirt faces between cells. Keeping this container on the
    // terrain layer preserves Low's existing connected-surface diagnostics.
    const appendPuttingCut = (parent: PIXI.Container) => {
      if (props.terrainPatterns || props.colorVision !== "standard") return;
      const entries = components.flatMap(component => {
        if (component.terrain !== "green") return [];
        const { cells, bounds } = puttingPlot(component, effectiveTiles, course.width);
        const axis = puttingDirection(component.topologyKey, bounds, cells.length);
        return cells.map(cell => ({ cell, axis, component }));
      });
      if (!entries.length) return;
      let texture = terrainScene.landscapeMaterialTextures.get("putting-cut");
      if (!texture || texture.destroyed) {
        const width = 64, height = 32, pixels = new Uint8Array(width * height * 4);
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const [r, g, b, a] = puttingPixel((x + .5) / width, y / (height - 1));
          pixels.set([r * a / 255, g * a / 255, b * a / 255, a], (y * width + x) * 4);
        }
        const source = new PIXI.BufferImageSource({ resource: pixels, width, height, format: "rgba8unorm", alphaMode: "premultiplied-alpha" });
        source.style.addressModeU = "repeat";
        source.style.addressModeV = "clamp-to-edge";
        source.style.scaleMode = "linear";
        texture = terrainScene.ownGeneratedTexture(new PIXI.Texture({ source }));
        terrainScene.landscapeMaterialTextures.set("putting-cut", texture);
      }
      const data = composableRuntime!.buildParklandComposableMeshGeometry(
        entries, course.width, quality === "low" ? 4 : 8, e => e.cell,
        ({ component }, x, y) => worldToIso(x, y, sampleLandscapeSurfaceHeight(heightfield, component, x, y), rotation),
        true, ({ axis }, x, y) => puttingUv(axis, x, y, effectiveTiles, course.width),
      );
      const cut = composableRuntime!.createOwnedTerrainMesh(data, texture);
      cut.label = "putting-surface-mowing";
      cut.eventMode = "none";
      parent.addChild(cut);
    };
    if (quality === "low" && !composableActive) {
      const maintainedLayer = new PIXI.Container();
      maintainedLayer.eventMode = "none";
      maintainedLayer.label = "low-maintained-tier-surfaces";
      rendererLayers.terrain.addChild(maintainedLayer);
      terrainScene.lowPresentationLayer = maintainedLayer;
      const maintained = components
        .filter((component) => isMaintained(component.terrain))
        .sort((a, b) => componentDepth(a) - componentDepth(b));
      for (const component of maintained) {
        const mesh = composableRuntime!.createParklandComposableMesh(
          textureFor(component.terrain),
          component.presentationCells,
          course.width,
          1,
          (cell) => cell,
          (_cell, x, y) => worldToIso(
            x,
            y,
            sampleLandscapeSurfaceHeight(heightfield, component, x, y),
            rotation,
          ),
          true,
        );
        if (!mesh) continue;
        const mask = composableRuntime!.createLandscapeRingMask(component.rings, project);
        mesh.eventMode = "none";
        mesh.label = `low-maintained-tier:${component.terrain}:${component.topologyKey}`;
        mesh.mask = mask;
        maintainedLayer.addChild(mesh, mask);
      }
      appendPuttingCut(maintainedLayer);
      layer.addChild(pathMaterialLayer);
      sharedContourDiagnosticsRef.current = EMPTY_SHARED_CONTOUR_DIAGNOSTICS;
      stampAtlasGeneration(maintainedLayer, atlasRevision);
      stampAtlasGeneration(rendererLayers.terrain, atlasRevision);
      stampAtlasGeneration(layer, atlasRevision);
      recordM35Metric("connectedRebuild", performance.now() - rebuildStartedAt);
      return;
    }

    const bandLayer = new PIXI.Container();
    bandLayer.eventMode = "none";
    bandLayer.sortableChildren = true;

    const pondLayer = new PIXI.Container();
    pondLayer.eventMode = "none";
    const recessedLayer = new PIXI.Container();
    recessedLayer.eventMode = "none";
    const landformLayer = new PIXI.Container();
    landformLayer.eventMode = "none";
    landformLayer.label = "landform-depth";
    const hazardDepthDiagnostics: LandformDepthDiagnostics["hazards"][number][] = [];
    // Boundary motifs are globally bounded. Habitat composition owns only
    // interior clearings, so shoreline reeds/stones have one renderer owner.
    let remainingContourDetails = quality === "high" ? 440 : quality === "medium" ? 220 : 0;
    let weatheringBudget = quality === "high" ? 1050 : 510;
    const fringe = new PIXI.Graphics();
    fringe.eventMode = "none";
    fringe.label = "pond-waterline";
    const dormant = props.seasonalVisualState?.climate.vegetation.dormancy ?? 0;
    const plantBank = (ring: readonly Point[], key: string, wetland: boolean, projectPoint: (p: Point) => Point) => {
      const bankBudget = bankBudgets.get(key);
      if (!bankBudget || props.terrainPatterns) return;
      const patches = bankPatches(ring, key, course.theme ?? "parkland", wetland, bankBudget);
      if (props.colorVision === "standard") {
        const cover = shoreCover(ring, key, effectiveTiles, course.width, bankTrees.cells, Math.min(180, bankBudget * 4));
        for (const patch of cover) paintShoreCover(fringe, project(patch), patch, course.theme === "desert" || dormant > .55);
      }
      for (const patch of patches) paintBankPatch(fringe, projectPoint(ring[patch.index]), patch, dormant);
    };
    const sharedContourDiagnostics = composableRuntime!.buildTerrainPresentationDiagnostics(
      terrainPresentation!,
      landscapeComponents,
      components,
    );
    const componentDepths = new Map<LandscapeComponent, number>();
    const cachedComponentDepth = (component: LandscapeComponent) => {
      if (componentDepths.has(component)) return componentDepths.get(component)!;
      const depth = componentDepth(component);
      componentDepths.set(component, depth);
      return depth;
    };
    const sortedComponents = joinPondMargins(components, course.width, course.height, landscapeOptionsForQuality(quality))
      .sort((a, b) => cachedComponentDepth(a) - cachedComponentDepth(b));
    const bankBudgets = bankAllowances(sortedComponents.flatMap(c =>
      c.terrain === "water" || c.terrain === "wetland" ? c.rings.map((_, i) => c.topologyKey + "/" + i) : []),
      quality === "high" ? 440 : quality === "medium" ? 245 : 110);
    const composableSemanticFields = composableSources && quality !== "low"
      ? composableRuntime!.resolveParklandSemanticFieldSources(
        quality,
        props.colorVision === "standard",
        props.terrainPatterns,
        (semantic) => getLandscapeMaterialField(course.theme, semantic, quality),
      )
      : null;
    const composableTrace = composableRuntime!.createParklandComposableTrace(
      course.theme,
      quality,
      composableSources?.cues,
    );

    // The source phase is canonical world x/8,y/8 for both the authoritative
    // material fields and their fallback backing.
    const canVerifyOpaqueFields = atlasContext.quality === quality
      && layer.parent === rendererLayers.world && rendererLayers.world.parent === appRef.current?.stage;
    const orderedRegistration: { commit?: (relief?: ParklandOrderedRelief) => ParklandOrderedSelection | null } = {};
    const presentationLayer = composableSources
      ? composableRuntime!.appendParklandComposablePresentation(
        quality === "low" ? rendererLayers.terrain : layer,
        composableSources,
        composableSemanticFields,
        sortedComponents,
        course,
        presentationTiles,
        effectiveTiles,
        subdivisions,
        heightfield,
        rotation,
        props.colorVision === "standard",
        themedColors,
        composableTrace,
        canVerifyOpaqueFields
          ? (semantic, texture) => isActiveOpaqueParklandField(atlasContext, semantic, texture)
          : undefined,
        (meshes, meshSubdivisions) => {
          orderedRegistration.commit = (relief) => {
            const app = appRef.current;
            if (!app || layer !== rendererLayers.smoothSurfaces) return null;
            const selection = composableRuntime!.observeParklandOrderedSelection(app, rendererLayers.world, layer,
              () => appRef.current === app && layersRef.current === rendererLayers);
            const terrainRevision = snapshot.revisions.terrainWater;
            const atlasGeneration = snapshot.atlasRevision;
            selection?.register(meshes, meshSubdivisions, () => {
              const current = currentRenderSnapshotRef.current;
              return current.revisions.terrainWater === terrainRevision && current.atlasRevision === atlasGeneration
                && current.graphicsQuality === quality;
            }, relief);
            return selection;
          };
        },
      )
      : layer;
    if (presentationLayer !== layer) terrainScene.lowPresentationLayer = presentationLayer;
    // Dry waste follows the surrounding grade. A single sparse mesh keeps
    // its gravel continuous across painted cells and feathers into the turf.
    let wasteTexture: PIXI.Texture | null = null;
    if (waste) {
      const source = new PIXI.BufferImageSource({
        resource: waste.pixels, width: waste.width, height: waste.height,
        format: "rgba8unorm", alphaMode: "premultiplied-alpha",
      });
      source.style.scaleMode = "linear";
      wasteTexture = terrainScene.ownGeneratedTexture(new PIXI.Texture({ source }));
      const geometry = composableRuntime!.buildParklandComposableMeshGeometry(
        waste.entries, course.width, subdivisions, entry => entry.cell,
        (_, x, y) => project({ x, y }), "within-cell", waste.uv,
      );
      const gravel = new PIXI.Mesh({ geometry: new PIXI.MeshGeometry(geometry), texture: wasteTexture });
      gravel.tint = seasonalByTerrain.waste_area?.textureTint ?? 0xffffff;
      gravel.label = "parkland-waste-gravel";
      gravel.eventMode = "none";
      presentationLayer.addChild(gravel);
    }
    // Low keeps its economical turf/hazard renderer. The shared path meshes
    // are installed above that presentation at every quality tier.
    if (quality === "low" && composableActive) {
      // Every Low biome uses the same accepted ribbon; only turf/hazard
      // material fidelity differs from the connected Medium/High scene.
      // Low uses the same deterministic organic ring authority as the
      // accepted Medium/High hazard floor. The chunk layer beneath has already
      // been neutralized to rough for these cells, so no stepped diamond can
      // remain outside the ring mask.
      for (const hazardComponent of sortedComponents.filter((component) => (
        component.terrain === "water" || component.terrain === "wetland" || component.terrain === "sand"
      ))) {
        const isSand = hazardComponent.terrain === "sand";
        const visualType = isSand
          ? classifyBunkerVisualType(
            hazardComponent.cells,
            presentationTiles,
            course.width,
            course.height,
          )
          : undefined;
        const visualRings = visualType
          ? bunkerContactRings(hazardComponent.cells, course.width, course.height, visualType)
          : buildHazardVisualRings(
            hazardComponent.terrain, hazardComponent.rings, hazardComponent.topologyKey, hazardComponent.cells.length,
          );
        const plans = visualRings.map((ring) => buildHazardBankFacePlan(
          hazardComponent.terrain,
          hazardComponent.cells.length,
          ring,
          isSand,
        ));
        const hazardMesh = composableRuntime!.createParklandComposableMesh(
          textureFor(hazardComponent.terrain),
          hazardComponent.presentationCells,
          course.width,
          1,
          (cell) => cell,
          (_cell, x, y) => worldToIso(
            x,
            y,
            sampleLandscapeSurfaceHeight(heightfield, hazardComponent, x, y),
            rotation,
          ),
          true,
        );
        if (!hazardMesh) continue;
        const mask = composableRuntime!.createLandscapeRingMask(
          visualRings.map((ring, index) => isSand ? ring : plans[index]?.innerRing ?? ring),
          project,
        );
        hazardMesh.eventMode = "none";
        hazardMesh.label = `parkland-low-organic-hazard:${hazardComponent.terrain}:${hazardComponent.topologyKey}`;
        const floor = isSand ? hazardMesh : new PIXI.Container();
        if (!isSand) {
          floor.eventMode = "none";
          floor.addChild(hazardMesh);
          addPondReflections(floor, visualRings.map((ring, index) => plans[index]?.innerRing ?? ring), project, hazardComponent.cells.length);
        }
        const surface = withMarshPatches(floor, hazardComponent, presentationTiles, course.width, project);
        surface.mask = mask;
        presentationLayer.addChild(surface, mask);
        const edge = new PIXI.Graphics();
        edge.eventMode = "none";
        for (const [index, ring] of visualRings.entries()) {
          const points = (isSand ? ring : plans[index]?.innerRing ?? ring).map(project);
          if (points.length < 3) continue;
          edge.moveTo(points[0].x, points[0].y);
          for (let index = 1; index < points.length; index++) edge.lineTo(points[index].x, points[index].y);
          edge.lineTo(points[0].x, points[0].y);
        }
        edge.stroke({
          width: isSand ? 1 : 1.35,
          color: isSand ? shade(themedColors.rough, 1.08) : 0x719da1,
          alpha: isSand ? 0.62 : 0.7,
          join: "round",
          cap: "round",
        });
        presentationLayer.addChild(edge);
        if (!isSand) plans.forEach((plan, index) => {
          if (plan) plantBank(plan.innerRing, hazardComponent.topologyKey + "/" + index, hazardComponent.terrain === "wetland", project);
        });
      }
      appendPuttingCut(presentationLayer);
      presentationLayer.addChild(fringe);
      const diagnostics = composableRuntime!.lowParklandPresentationDiagnostics(composableTrace, components);
      layer.addChild(pathMaterialLayer);
      parklandComposableDiagnosticsRef.current = diagnostics.composable;
      sharedContourDiagnosticsRef.current = sharedContourDiagnostics;
      stampAtlasGeneration(presentationLayer, atlasRevision);
      stampAtlasGeneration(rendererLayers.terrain, atlasRevision);
      stampAtlasGeneration(layer, atlasRevision);
      recordM35Metric("connectedRebuild", performance.now() - rebuildStartedAt);
      return () => terrainScene.releaseGeneratedTexture(wasteTexture);
    }
    const recessedDetails = new PIXI.Graphics();
    recessedDetails.eventMode = "none";
    for (const component of sortedComponents) {
      if (waste && component.terrain === "waste_area") continue;
      const presentationTerrain = component.terrain;
      // Canonical seams may displace slightly beyond authoritative ownership.
      // The render-only halo guarantees that the accepted mask always has
      // source geometry beneath it; paths intentionally expose no halo.
      const exactComposableCue = composableActive
        && composableRuntime!.isParklandComposableSemantic(component.terrain);
      const mesh = exactComposableCue ? null : composableRuntime!.createParklandComposableMesh(
        textureFor(presentationTerrain),
        component.presentationCells,
        course.width,
        subdivisions,
        (cell) => cell,
        (_cell, x, y) => worldToIso(
          x,
          y,
          sampleLandscapeSurfaceHeight(heightfield, component, x, y, true),
          rotation,
        ),
        true,
      );
      if (!exactComposableCue && !mesh) continue;
      const isSand = component.terrain === "sand";
      const bunkerVisualType = isSand
        ? classifyBunkerVisualType(
          component.cells,
          presentationTiles,
          course.width,
          course.height,
        )
        : null;
      // Sand contacts, lip, bank and floor share a quality-independent
      // outline. The whole painted cell remains the edit/pick target.
      const visualRings = bunkerVisualType
        ? bunkerContactRings(component.cells, course.width, course.height, bunkerVisualType)
        : component.terrain === "water" || component.terrain === "wetland"
          ? buildHazardVisualRings(component.terrain, component.rings, component.topologyKey, component.cells.length)
          : component.rings;
      const isPond = component.terrain === "water" || component.terrain === "wetland";
      const sculptedSand = isSand && course.theme === "parkland";
      let bankRamp = terrainScene.landscapeMaterialTextures.get(sculptedSand ? "sand-bank" : "pond-bank");
      if (sculptedSand && (!bankRamp || bankRamp.destroyed)) {
        const source = new PIXI.BufferImageSource({
          resource: parklandBunkerRamp(), width: BANK_RAMP_SIZE, height: BANK_RAMP_SIZE,
          format: "rgba8unorm", alphaMode: "premultiplied-alpha",
        });
        source.style.scaleMode = "linear";
        bankRamp = terrainScene.ownGeneratedTexture(new PIXI.Texture({ source }));
        terrainScene.landscapeMaterialTextures.set("sand-bank", bankRamp);
      }
      if (isPond && (!bankRamp || bankRamp.destroyed)) {
        bankRamp = terrainScene.ownGeneratedTexture(createBankRamp());
        terrainScene.landscapeMaterialTextures.set("pond-bank", bankRamp);
      }
      const hazardPlans = visualRings.map((ring) => (
        buildHazardBankFacePlan(component.terrain, component.cells.length, ring)
      ));
      // Narrow paths are installed separately from these terrain components;
      // editing and picking coverage stays whole-cell.
      if (mesh) {
        mesh.tint = seasonalByTerrain[presentationTerrain]?.textureTint ?? 0xffffff;
        mesh.eventMode = "none";
        const maskRings = hazardPlans.some(Boolean)
          ? visualRings.map((ring, index) => hazardPlans[index]?.innerRing ?? ring)
          : visualRings;
        const projectFloor = (point: Point) => worldToIso(
          point.x, point.y,
          sampleLandscapeSurfaceHeight(heightfield, component, point.x, point.y, true),
          rotation,
        );
        // The entrance contact fixture executes this exact production mask.
        // The shallows sampler above must use the same physical floor.
        const mask = composableRuntime!.createLandscapeRingMask(maskRings, (point) => worldToIso(
          point.x, point.y,
          sampleLandscapeSurfaceHeight(heightfield, component, point.x, point.y, true),
          rotation,
        ));
        if (isPond) maskRings.forEach((ring, index) =>
          plantBank(ring, component.topologyKey + "/" + index, component.terrain === "wetland", projectFloor));
        const floor = isPond && bankRamp
          ? pondSurface(mesh, maskRings, projectFloor, component.cells.length, component.terrain === "wetland", bankRamp)
          : mesh;
        const surface = withMarshPatches(floor, component, presentationTiles, course.width, projectFloor);
        surface.mask = mask;
        (isPond ? pondLayer : layer).addChild(surface, mask);
      }
      if (isPond) {
        const firstCell = component.cells[0];
        const gx = firstCell % course.width;
        const gy = Math.floor(firstCell / course.width);
        terrainScene.surfaceWaterSprites.push({
          sprite: mesh!,
          baseTint: mesh!.tint,
          phase: waterShimmerPhase(gx, gy),
          gx,
          gy,
        });
      }

      const reliefStyle = terrainReliefStyle(course.theme, component.terrain);
      if (reliefStyle) {
        const { bankLight, bankDark } = reliefStyle;
        const projectDepthPoint = (point: { x: number; y: number; height: number }) => worldToIso(
          point.x,
          point.y,
          point.height,
          rotation,
        );
        const depthProfile = hazardDepthProfile(component.terrain, component.cells.length);
        let nearFaces = 0;
        let farFaces = 0;
        const depthDrops: number[] = [];
        let interiorFaceAreaPx = 0;
        // The canonical joined skirt remains the sole geometry owner. Two
        // restrained material passes make its screen-facing half read as a
        // bank at normal scale without turning the far half into a dark ring.
        for (let ringIndex = 0; ringIndex < visualRings.length; ringIndex++) {
          const plan = hazardPlans[ringIndex];
          if (!plan) continue;
          const positions: number[] = [];
          const uvs: number[] = [];
          const gradePoints: Point[] = [];
          const gradePlaneInsetPoints: Point[] = [];
          const floorPoints: Point[] = [];
          const nearIndices: number[] = [];
          const farIndices: number[] = [];
          for (let index = 0; index < plan.outerRing.length; index++) {
            const outer = plan.outerRing[index];
            const inner = plan.innerRing[index];
            const gradeHeight = sampleVisualHeight(heightfield, outer.x, outer.y);
            // No private bank-only forced drop: the floor mesh and its mask
            // use this exact sampler at this exact joined inner-ring vertex.
            const floorHeight = sampleLandscapeSurfaceHeight(heightfield, component, inner.x, inner.y, true);
            const grade = projectDepthPoint({ ...outer, height: gradeHeight });
            const gradePlaneInset = projectDepthPoint({ ...inner, height: gradeHeight });
            const floor = projectDepthPoint({ ...inner, height: floorHeight });
            positions.push(grade.x, grade.y, floor.x, floor.y);
            const light = sculptedSand ? bankExposure(inner.x - outer.x, inner.y - outer.y) : .25;
            uvs.push(light, 0, light, 1);
            gradePoints.push(grade);
            gradePlaneInsetPoints.push(gradePlaneInset);
            floorPoints.push(floor);
            depthDrops.push((gradeHeight - floorHeight) * ELEVATION_STEP_PX);
          }
          if (isPond && weatheringBudget > 0 && !props.terrainPatterns) {
            weatheringBudget -= bankWeathering(recessedDetails, component.topologyKey + "/" + ringIndex, gradePoints, floorPoints, weatheringBudget);
          }
          const lip = new PIXI.Graphics();
          const floorSeam = new PIXI.Graphics();
          for (let index = 0; index < plan.outerRing.length; index++) {
            const next = (index + 1) % plan.outerRing.length;
            // Classify the boundary in the grade plane. Using the lowered
            // floor point here lets a deeper recess flip every edge toward
            // the viewer, erasing the far-side material pass.
            const projectedTowardViewer = isInteriorBankFacingViewer(
              [gradePoints[index], gradePoints[next]],
              [gradePlaneInsetPoints[index], gradePlaneInsetPoints[next]],
            );
            const target = projectedTowardViewer ? nearIndices : farIndices;
            target.push(...plan.stripIndices.slice(index * 6, index * 6 + 6));
            if (projectedTowardViewer) {
              nearFaces++;
              const polygon = [gradePoints[index], gradePoints[next], floorPoints[next], floorPoints[index]];
              interiorFaceAreaPx += Math.abs(polygon.reduce((area, point, vertex) => {
                const after = polygon[(vertex + 1) % polygon.length];
                return area + point.x * after.y - after.x * point.y;
              }, 0)) / 2;
              lip.moveTo(gradePoints[index].x, gradePoints[index].y);
              lip.lineTo(gradePoints[next].x, gradePoints[next].y);
              floorSeam.moveTo(floorPoints[index].x, floorPoints[index].y);
              floorSeam.lineTo(floorPoints[next].x, floorPoints[next].y);
            } else {
              farFaces++;
            }
          }

          const addBankFace = (
            indices: readonly number[],
            tint: number,
            alpha: number,
            label: string,
          ) => {
            if (indices.length === 0) return;
            const bank = new PIXI.Mesh({
              geometry: new PIXI.MeshGeometry({
                positions: new Float32Array(positions),
                uvs: new Float32Array(uvs),
                indices: new Uint32Array(indices),
              }),
              texture: isSand && !(sculptedSand && indices === nearIndices) ? PIXI.Texture.WHITE : bankRamp,
            });
            bank.eventMode = "none";
            bank.label = label;
            bank.tint = tint;
            bank.alpha = alpha;
            recessedLayer.addChild(bank);
          };
          addBankFace(
            farIndices,
            isSand ? shade(themedColors.rough, 0.98) : shade(themedColors.rough, 1.18),
            0.9,
            `hazard-bank-far:${component.terrain}`,
          );
          addBankFace(
            nearIndices,
            sculptedSand ? 0xffffff : isSand ? shade(bankLight, .72) : mixColor(bankLight, 0xcabc80, 0.5),
            1,
            `hazard-bank-near:${component.terrain}`,
          );

          lip.stroke({
            width: sculptedSand ? 2.1 : isSand ? 1.6 : 1.4,
            color: shade(themedColors.rough, 1.15),
            alpha: 0.85,
            cap: "round",
            join: "round",
          });
          recessedLayer.addChild(lip);
          {
            floorSeam.stroke({
              width: sculptedSand ? .85 : isSand ? 1.8 : 1.1,
              color: sculptedSand ? 0xb69a67 : isSand ? shade(bankDark, 0.55) : shade(bankDark, 0.75),
              alpha: 0.7,
              cap: "round",
              join: "round",
            });
            recessedLayer.addChild(floorSeam);
          }
        }
        if (depthProfile && depthDrops.length > 0) {
          hazardDepthDiagnostics.push({
            terrain: depthProfile.terrain,
            topologyKey: component.topologyKey,
            rings: visualRings.length,
            nearFaces,
            farFaces,
            minimumDropPx: Math.min(...depthDrops),
            maximumDropPx: Math.max(...depthDrops),
            floorBoundaryOwner: "shared",
            interiorFaceAreaPx,
          });
        }
      }

      const boundaryRuns = buildLandscapeBoundaryRuns(
        visualRings,
        component.terrain,
        presentationTiles,
        course.width,
        course.height,
      );
      if (component.terrain === "path" && pathScenePlan.suppressWholeCellPaths) continue;
      for (const run of boundaryRuns) {
        // ZK-459 will own authored pair edges. Until then, two composable turf
        // cues meet directly on their shared tile-snapped boundary; retaining
        // the legacy ribbons here creates dark rounded plates and a second
        // same-presentation seam owner. Hazard/path transitions are unchanged.
        if (composableActive && composableTrace.suppressLegacyContour(component.terrain, run.outsideTerrain)) continue;
        const ribbons = buildSignedContourRibbons(
          component.terrain,
          run.outsideTerrain,
          run.points,
          {
            theme: getBiomeDefinition(course.theme).key,
            colorVision: props.colorVision,
            profile: quality,
          },
        );
        // `buildSignedContourRibbons` returns no result unless the profile's
        // semantic owner is this component. That is the single seam authority:
        // the adjacent component never gets a second chance to paint it.
        for (const ribbon of ribbons) {
          // Classified bunker rings are the one continuous presentation owner
          // for sand floor/lip/bank. Suppress the redundant signed quads and
          // their motifs here: they create acute turn fins on organic bunker
          // silhouettes without adding a material read.
          if (!shouldProjectContourRibbon(ribbon, bunkerVisualType != null)) continue;
          const graphics = new PIXI.Graphics();
          graphics.eventMode = "none";
          const projectRibbon = (point: Point) => worldToIso(
            point.x,
            point.y,
            // The current shared heightfield (and its macro geometry) owns
            // every ribbon vertex. Band depth is a restrained visual recess,
            // not an elevation edit or a second terrain mesh.
            sampleVisualHeight(heightfield, point.x, point.y) - ribbon.band.depth * 0.045,
            rotation,
          );
          for (let index = 0; index + 1 < ribbon.outer.length; index++) {
            const outerA = projectRibbon(ribbon.outer[index]);
            const outerB = projectRibbon(ribbon.outer[index + 1]);
            const innerB = projectRibbon(ribbon.inner[index + 1]);
            const innerA = projectRibbon(ribbon.inner[index]);
            graphics.poly([
              outerA.x, outerA.y,
              outerB.x, outerB.y,
              innerB.x, innerB.y,
              innerA.x, innerA.y,
            ]);
            graphics.fill({ color: ribbon.band.color, alpha: ribbon.band.alpha });
          }
          bandLayer.addChild(graphics);

          if (ribbon.details.length > 0 && remainingContourDetails > 0) {
            const motifs = new PIXI.Graphics();
            motifs.eventMode = "none";
            const selected = ribbon.details.slice(0, remainingContourDetails);
            remainingContourDetails -= selected.length;
            for (const detail of selected) {
              const point = projectRibbon({
                x: detail.x + detail.nx * (ribbon.band.offset + ribbon.band.width * 0.5),
                y: detail.y + detail.ny * (ribbon.band.offset + ribbon.band.width * 0.5),
              });
              const scale = detail.scale;
              if (ribbon.band.detail === "reeds" || ribbon.band.detail === "tufts" || ribbon.band.detail === "blades") {
                const strokes = ribbon.band.detail === "reeds" ? 2 : 3;
                for (let stroke = 0; stroke < strokes; stroke++) {
                  const spread = (stroke - (strokes - 1) / 2) * 1.7;
                  motifs.moveTo(point.x + spread, point.y + 1.2);
                  motifs.lineTo(point.x + spread + detail.lean * 5, point.y - (ribbon.band.detail === "reeds" ? 5.5 : 3.5) * scale);
                  motifs.stroke({
                    width: ribbon.band.detail === "reeds" ? 1.2 : 0.9,
                    color: ribbon.band.detail === "reeds" ? 0x65753d : ribbon.band.color,
                    alpha: 0.72,
                    cap: "round",
                  });
                }
              } else {
                const radius = ribbon.band.detail === "stones" ? 2.4 : 1.55;
                motifs.ellipse(point.x, point.y, radius * scale, radius * 0.62 * scale);
                motifs.fill({
                  color: ribbon.band.detail === "stones" ? 0x777064 : ribbon.band.color,
                  alpha: 0.78,
                });
              }
            }
            bandLayer.addChild(motifs);
          }
        }
      }
    }

    // Use the actual cuts, never the rough backing beneath a path. One
    // scene-owned atlas per bearing survives terrain edits and camera moves.
    const grassTheme = course.theme;
    if ((grassTheme === "desert" || grassTheme === "links") && props.colorVision === "standard" && !props.terrainPatterns) {
      const grass = composableRuntime!.standingGrass(effectiveTiles, course.width, heightfield, rotation, grassTheme, () => {
        const key = `blades:${grassTheme}:${rotation}`;
        let texture = terrainScene.landscapeMaterialTextures.get(key);
        if (!texture) {
          texture = terrainScene.ownGeneratedTexture(composableRuntime!.createBladeTexture(rotation, grassTheme));
          terrainScene.landscapeMaterialTextures.set(key, texture);
        }
        return texture;
      });
      if (grass) layer.addChild(grass);
    }

    // Light the continuous turf backing below each organic pond. A square
    // hole in the lighting field would expose the original painted corners.
    // The masked water planes sit above this grade and below their banks.
    const macroRaster = buildMacroLandformRaster(
      heightfield,
      macroLandformTiles(effectiveTiles, Boolean(waste)),
      course.theme,
      quality === "high" ? 6 : 4,
      "parkland-daylight",
    );
    const textureFromRgba = (rgba: Uint8ClampedArray<ArrayBuffer>) => {
      const canvas = document.createElement("canvas");
      canvas.width = macroRaster.width;
      canvas.height = macroRaster.height;
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.putImageData(new ImageData(rgba, macroRaster.width, macroRaster.height), 0, 0);
      // The terrain scene owns each generated canvas texture and releases it on rebuild.
      const texture = new PIXI.Texture({ source: new PIXI.CanvasSource({ resource: canvas }) });
      texture.source.style.scaleMode = "linear";
      return texture;
    };
    const macroData = projectMacroLandform(heightfield, rotation);
    // The opaque narrow core is above turf boundary motifs. Restore the
    // existing macro relief field on that exact clipped geometry, without
    // shading the underlying turf twice or changing structure layer order.
    // The core material already projected this geometry. Relief only needs
    // a different UV stream over the same accepted triangles.
    const pathCoreLayer = pathScenePlan.layers.find((entry) => entry.role === "core");
    const pathMacroData = pathCoreData && pathCoreLayer ? {
      positions: pathCoreData.positions,
      uvs: new Float32Array(pathCoreLayer.positions.length),
      indices: pathCoreData.indices,
    } : null;
    if (pathMacroData && pathCoreLayer) {
      const { uvs } = pathMacroData;
      for (let index = 0; index < uvs.length; index += 2) {
        uvs[index] = pathCoreLayer.positions[index] / course.width;
        uvs[index + 1] = pathCoreLayer.positions[index + 1] / course.height;
      }
    }
    const appendPathRelief = (texture: PIXI.Texture, blendMode: "multiply" | "screen", label: string) => {
      if (!pathMacroData) return;
      const geometry = new PIXI.MeshGeometry(pathMacroData);
      const mesh = new PIXI.Mesh({ geometry, texture });
      mesh.eventMode = "none"; mesh.blendMode = blendMode; mesh.label = label; pathMaterialLayer.addChild(mesh);
      observePathRelief?.(mesh);
    };
    const generatedMacroTextures: PIXI.Texture[] = [];
    const appendMacroRelief = (rgba: Uint8ClampedArray<ArrayBuffer>, blendMode: "multiply" | "screen", role: "shadow" | "highlight") => {
      const texture = textureFromRgba(rgba);
      if (!texture) return null;
      generatedMacroTextures.push(terrainScene.ownGeneratedTexture(texture));
      const mesh = composableRuntime!.groundMesh(macroData, texture, role);
      mesh.eventMode = "none";
      mesh.label = `macro-landform-${role}`;
      mesh.blendMode = blendMode;
      landformLayer.addChild(mesh);
      appendPathRelief(texture, blendMode, `continuous-path-landform-${role}`);
      return mesh;
    };
    const shadow = appendMacroRelief(macroRaster.shadow, "multiply", "shadow");
    const highlight = appendMacroRelief(macroRaster.highlight, "screen", "highlight");

    // Boundaries are provenance only; the broad material field above owns
    // visible relief. Never emit lines, closed rings or shoulder backfaces.
    const landformLevels = buildLandformLevels(heightfield, effectiveTiles, course.elevations);
    appendPuttingCut(layer);
    layer.addChild(landformLayer);
    layer.addChild(pondLayer);
    layer.addChild(recessedLayer);
    layer.addChild(bandLayer, recessedDetails, fringe);
    if (pathCoreData && props.colorVision === "standard" && !props.terrainPatterns && (course.theme ?? "parkland") === "parkland") {
      const verge = new PIXI.Graphics();
      verge.eventMode = "none";
      drawPathVerge(verge, course, continuousPathPlan, project);
      bandLayer.addChild(verge);
      for (const plant of pathPlanting(course, continuousPathPlan, props.worldSeed, props.seasonalVisualState?.climate.calendar.season)) {
        const pos = project(plant);
        if (plant.kind !== "shore_stones" && plant.kind !== "leaf_litter") {
          drawVergeClump(verge, plant, pos);
          continue;
        }
        const texture = getTerrainDetailFrame(course.theme, quality, `parkland_${plant.kind}_${plant.seed & 256 ? 1 : 0}`);
        if (!texture || texture.destroyed) continue;
        const detail = new PIXI.Sprite(terrainScene.borrowTexture(texture));
        detail.eventMode = "none";
        detail.anchor.set(.5, .88);
        detail.position.set(pos.x, pos.y);
        detail.scale.set(plant.scale);
        bandLayer.addChild(detail);
      }
    }
    layer.addChild(pathMaterialLayer);
    if (composableActive) {
      parklandComposableDiagnosticsRef.current = composableTrace.diagnostics(0);
    }
    landformDepthDiagnosticsRef.current = {
      active: generatedMacroTextures.length === 2 || hazardDepthDiagnostics.length > 0,
      quality,
      macro: {
        active: generatedMacroTextures.length === 2,
        maximumGrade: macroRaster.maximumGrade,
        maximumShadowAlpha: macroRaster.maximumShadowAlpha,
        maximumHighlightAlpha: macroRaster.maximumHighlightAlpha,
      },
      shoulderLevels: [],
      shoulderFaces: 0,
      topSurfaceCrests: 0,
      topSurfaceCrestLevels: [],
      surfaceForm: {
        mode: "material-field",
        samples: macroRaster.shadedSamples,
        levels: landformLevels,
      },
      hazards: hazardDepthDiagnostics,
    };
    sharedContourDiagnosticsRef.current = sharedContourDiagnostics;
    stampAtlasGeneration(layer, atlasRevision);
    const orderedSelection = orderedRegistration.commit?.(
      shadow && highlight ? { layer: landformLayer, shadow, highlight } : undefined,
    ) ?? null;
    parklandOrderedSelectionRef.current = orderedSelection;
    recordM35Metric("connectedRebuild", performance.now() - rebuildStartedAt);
    return () => {
      orderedSelection?.dispose();
      if (parklandOrderedSelectionRef.current === orderedSelection) parklandOrderedSelectionRef.current = null;
      for (const texture of generatedMacroTextures) terrainScene.releaseGeneratedTexture(texture);
      terrainScene.releaseGeneratedTexture(wasteTexture);
    };
    });
  }, [
    atlasContext,
    buildMacroLandformRaster,
    projectMacroLandform,
    bankTrees,
    buildWasteAreaField,
    appReady,
    atlasRevision,
    effectiveTiles,
    course,
    course.buildings,
    course.elevations,
    course.width,
    course.height,
    course.holes,
    course.surfaceIntent,
    course.theme,
    landscapeComponents,
    pathScenePlan,
    continuousPathPlan,
    props.worldSeed,
    presentationTiles,
    props.colorVision,
    props.graphicsQuality,
    props.reducedMotion,
    props.seasonalVisualState,
    props.terrainPatterns,
    presentationRuntime,
    rotation,
    terrainPresentation,
    visualHeightfield,
  ]);

  // Extracted scene systems are installed once for the Pixi application and
  // receive new snapshots through the host below. Layer order and ownership
  // remain unchanged; only rebuild policy has moved out of this component.
  useEffect(() => {
    if (!appReady) return;
    const app = appRef.current;
    const layers = layersRef.current;
    const deferredWorldScenes = deferredWorldScenesRef.current;
    const deriveComposition = sceneCameraDeriversRef.current?.[0];
    if (!app || !layers || !deferredWorldScenes || !deriveComposition) {
      console.error("[PixiStage] Renderer became ready without its complete scene host");
      setRendererError(true);
      return;
    }
    firstCourseRenderRef.current?.prepare(null);
    const atmosphere = deferredWorldScenes.createAtmosphereSceneSystem({
      stage: app.stage,
      world: layers.world,
      seasonalTerrain: layers.seasonalTerrain,
      objects: layers.objects,
      fx: layers.fx,
      screenOverlay: layers.screenOverlay,
      screen: () => app.screen,
    });
    const composition = createSceneCompositionForSync(deriveComposition, () => currentCourseCompositionRef.current);
    const naturalProps = deferredWorldScenes.createNaturalPropsSceneSystem(
      layers.objects,
      layers.sceneDecals.naturalProps,
      undefined,
      { readComposition: composition.read },
    );
    const habitatField = deferredWorldScenes.createHabitatFieldSceneSystem(
      layers.sceneDecals.naturalProps,
      { readComposition: composition.read },
    );
    const playerProCollection = deferredWorldScenes.createPlayerProCollectionSceneSystem(layers.objects);
    const holeMarkers = deferredWorldScenes.createHoleMarkersSceneSystem(
      layers.terrainDecals,
      layers.objects,
      { readOpeningMarker: () => currentRenderSnapshotRef.current.openingMarker },
    );
    const propertyAssets = deferredWorldScenes.createPropertyAssetsSceneSystem(layers.objects);
    const mobilityEntities = deferredWorldScenes.createMobilityEntitiesSceneSystem(layers.objects);
    const liveEntities = deferredWorldScenes.createLiveEntitiesSceneSystem({
      objects: layers.objects,
      terrainDecals: layers.terrainDecals,
      fx: layers.fx,
      screenOverlay: layers.screenOverlay,
    }, { readPopulation: props.readLivePopulation });
    const overlaysDiagnostics = deferredWorldScenes.createOverlaysDiagnosticsSceneSystem({
      terrainDecals: layers.terrainDecals,
      fx: layers.fx,
      screenOverlay: layers.screenOverlay,
    });
    const terrainWater = terrainWaterSceneRef.current;
    if (!terrainWater) {
      console.error("[PixiStage] Renderer became ready without its terrain/water scene");
      setRendererError(true);
      return;
    }
    const structuresProps = deferredWorldScenes.createStructuresPropsSceneSystem(
      layers.objects, layers.sceneDecals.structuresProps,
      (count) => { structureSpriteCountRef.current = count; },
    );
    structuresPropsSceneRef.current = structuresProps;
    const systems = new SceneSystemHost([
      terrainWater,
      atmosphere,
      createSurfaceCareSceneSystem(
        layers.surfaceCare,
        (workers) => { surfaceCareWorkersRef.current = workers; },
      ),
      createSurfaceEditorSceneSystem(layers.surfaceEditor),
      structuresProps,
      playerProCollection,
      holeMarkers,
      mobilityEntities,
      liveEntities,
      deferredWorldScenes.createArchitectureOverlaySceneSystem(layers.terrainDecals, () => app.render(), () => app.canvas),
      overlaysDiagnostics,
      createOpeningPreviewSceneSystem(layers.fx, subjects => { openingSubjectsRef.current = subjects; }),
      createEstateSurveySceneSystem(layers.sceneDecals.estateSurvey),
      // Keep host lifecycle order; fixed decal sublayers separately preserve
      // the legacy estate -> natural -> authored-decoration compositing order.
      naturalProps,
      habitatField,
      propertyAssets,
    ]);
    const host = {
      sync: (snapshot: RenderSnapshot) => composition.sync(systems, snapshot),
      dispose: () => systems.dispose(),
    };
    atmosphereSceneRef.current = atmosphere;
    naturalPropsSceneRef.current = naturalProps;
    habitatFieldSceneRef.current = habitatField;
    playerProCollectionSceneRef.current = playerProCollection;
    holeMarkersSceneRef.current = holeMarkers;
    parkingRef.current = propertyAssets;
    mobilityEntitiesSceneRef.current = mobilityEntities;
    liveEntitiesSceneRef.current = liveEntities;
    overlaysDiagnosticsSceneRef.current = overlaysDiagnostics;
    sceneSystemHostRef.current = host;
    return () => {
      if (sceneSystemHostRef.current === host) sceneSystemHostRef.current = null;
      if (atmosphereSceneRef.current === atmosphere) atmosphereSceneRef.current = null;
      if (naturalPropsSceneRef.current === naturalProps) naturalPropsSceneRef.current = null;
      if (structuresPropsSceneRef.current === structuresProps) structuresPropsSceneRef.current = null;
      if (habitatFieldSceneRef.current === habitatField) habitatFieldSceneRef.current = null;
      if (playerProCollectionSceneRef.current === playerProCollection) playerProCollectionSceneRef.current = null;
      if (holeMarkersSceneRef.current === holeMarkers) holeMarkersSceneRef.current = null;
      if (parkingRef.current === propertyAssets) parkingRef.current = null;
      if (mobilityEntitiesSceneRef.current === mobilityEntities) mobilityEntitiesSceneRef.current = null;
      if (liveEntitiesSceneRef.current === liveEntities) liveEntitiesSceneRef.current = null;
      if (overlaysDiagnosticsSceneRef.current === overlaysDiagnostics) overlaysDiagnosticsSceneRef.current = null;
      host.dispose();
    };
  }, [appReady, props.readLivePopulation]);

  useEffect(() => {
    if (!appReady) return;
    firstCourseRenderRef.current?.prepare(null);
    const host = sceneSystemHostRef.current;
    const phaseApp = import.meta.env.DEV && host ? appRef.current : null;
    const m27Phases = phaseApp ? currentM27PhaseObservation(phaseApp) : null;
    const phaseSyncStart = m27Phases?.startSync();
    const renderedScenes = host?.sync(renderSnapshot) ?? [];
    if (m27Phases) {
      if (appRef.current === phaseApp && sceneSystemHostRef.current === host) m27Phases.finishSync(phaseSyncStart);
      else m27Phases.dispose();
    }
    const layers = layersRef.current;
    if (layers) {
      if (renderedScenes.includes("atmosphere")) {
        stampAtlasGeneration(layers.seasonalTerrain, atlasRevision);
      }
      if (renderedScenes.includes("surfaceCare")) {
        stampAtlasGeneration(layers.surfaceCare, atlasRevision);
      }
      if (renderedScenes.includes("structuresProps")) {
        stampAtlasGeneration(layers.objects, atlasRevision);
      }
      if (renderedScenes.includes("playerProCollection")) {
        stampAtlasGeneration(layers.objects, atlasRevision);
      }
      if (renderedScenes.includes("naturalProps")) {
        stampAtlasGeneration(layers.objects, atlasRevision);
      }
      if (renderedScenes.includes("habitatField")) {
        stampAtlasGeneration(layers.sceneDecals.naturalProps, atlasRevision);
      }
    }
    if (host && sceneSystemHostRef.current === host) firstCourseRenderRef.current?.prepare(renderSnapshot);
  }, [appReady, atlasRevision, renderSnapshot]);

  // Tee/cup/draft markers and live pin flags are owned by holeMarkersScene.

  // ---------------------------------------------------------------------
  // Ticker pass — ordered scene ticks and remaining animated world systems
  // ---------------------------------------------------------------------

  const { ambienceFx: tickerAmbienceFx, animationsEnabled: tickerAnimationsEnabled, colorVision: tickerColorVision, decorationRotation: tickerDecorationRotation, decorationSpan: tickerDecorationSpan, followSelected: tickerFollowSelected, graphicsQuality: tickerGraphicsQuality, onFrameTime: tickerOnFrameTime, playerShotPreview: tickerPlayerShotPreview, reducedMotion: tickerReducedMotion, sculptRadius: tickerSculptRadius, seasonalVisualState: tickerSeasonalVisualState, selectedDecorationKind: tickerSelectedDecorationKind, selectedGolferId: tickerSelectedGolferId, showGolfers: tickerShowGolfers, treeSway: tickerTreeSway, waterAnimation: tickerWaterAnimation } = props;
  const { selectedBuildingType, decorationAction, readLivePopulation: tickerReadLivePopulation, readParkingClock: tickerReadParkingClock } = props;

  useEffect(() => {
    if (!appReady) return;
    const app = appRef.current;
    const layers = layersRef.current;
    if (!app || !layers) return;

    const projectEdit = (p: Point) => tileCenterIso(
      p.x, p.y, surfaceHeightAt(p.x + .5, p.y + .5), rotation,
    );
    const strokeMask = props.firstFairway && editorMode === "PAINT" && terrainStrokePreview
      ? indexPaintPreview(terrainStrokePreview.previewKind === "surface-edit"
        ? terrainStrokePreview.tiles : terrainStrokePreview.acceptedTiles, projectEdit)
      : undefined;
    let lastHover: Point | undefined;
    let hoverMask: ReturnType<typeof indexPaintPreview>;

    const tick = (ticker: PIXI.Ticker) => {
      const dtMs = ticker.deltaMS;
      const nowMs = performance.now();
      tickerOnFrameTime?.(dtMs);

      const overlaysDiagnostics = overlaysDiagnosticsSceneRef.current;
      overlaysDiagnostics?.beginFrame(nowMs);
      const controller = viewportInputControllerRef.current;
      if (viewportInputConfigRef.current.puttCloseUp) {
        controller?.followPutt(viewportInputControllerModuleRef.current?.playerPuttCloseUpFocus(
          currentRenderSnapshotRef.current.playerRound, playerShotPlaybackRef?.current, rotation,
        ) ?? null);
      }
      const selectedGolfer = tickerSelectedGolferId == null
        ? null
        : golfersRef?.current?.find((golfer) => golfer.id === tickerSelectedGolferId) ?? null;
      // The camera moves under a stationary pointer during Follow. An idle
      // paint price can otherwise cover the ball. Active strokes keep their quote.
      const hideEditorHover = controlledPlay || (watchingPlay && editorMode === "PAINT" && !terrainStrokePreview);
      const paintTarget = !hideEditorHover && editorMode === "PAINT" && onCommitTerrainStroke && paintHover.current?.quote === onPreviewTerrainStroke
        ? paintHover.current : null;
      if (props.firstFairway && paintTarget?.tile !== lastHover) {
        lastHover = paintTarget?.tile;
        hoverMask = lastHover ? indexPaintPreview([lastHover], projectEdit) : undefined;
      }
      gallery.targets.length = 0;
      overlaysDiagnostics?.tick({
        hideEditorHover,
        viewportSize: app.screen,
        reviewedTree: props.reviewedTree,
        firstFairway: props.firstFairway,
        placement: props.placement,
        placed: props.placementReceipt?.current,
        paintHover: paintTarget,
        animationsEnabled: tickerAnimationsEnabled,
        wizardStep,
        holes,
        activeHoleIndex,
        draftTee,
        worldPointToScreen,
        course,
        effectiveTiles,
        rotation,
        surfaceHeightAt,
        visualHeightfield,
        editorMode,
        selectedTerrain,
        terrainStrokePreview,
        colorVision: tickerColorVision,
        graphicsQuality: tickerGraphicsQuality,
        seasonalVisualState: tickerSeasonalVisualState,
        reducedMotion: tickerReducedMotion,
        sculptRadius: tickerSculptRadius,
        selectedBuildingType,
        selectedDecorationKind: tickerSelectedDecorationKind,
        decorationAction,
        decorationRotation: tickerDecorationRotation,
        decorationSpan: tickerDecorationSpan,
        practice: currentRenderSnapshotRef.current.playerRound?.practicePartner ? {
          dtMs: props.practicePaused || document.hidden || playerShotFirstPaintRef?.current ? 0 : dtMs,
          watchingGuest,
          passers: tickerShowGolfers !== false && !(liveActive && golfersRef?.current?.length),
          zoom: viewportCamera().zoom, t, clock: props.practiceClock, people: props.practicePeople, staff: props.practiceStaff, gallery, following: !!tracking,
        } : undefined,
        playerShotPlayback: playerShotPlaybackRef?.current ?? null,
        playerShotPreview: tickerPlayerShotPreview,
        previewZoom: layers.world.scale.x,
      });
      if (tracking) {
        const actor = gallery.targets.find(p => p.id === tracking);
        if (actor) {
          const point = actor.ball ?? actor.foot;
          const x = point.x + .5, y = point.y + .5;
          controller?.followTarget({ x, y }, { elevation: surfaceHeightAt(x, y), movingBall: !!actor.ball,
            context: actor.serviceContext?.map(p => ({ x: p.x + .5, y: p.y + .5, elevation: surfaceHeightAt(p.x + .5, p.y + .5) })),
          });
        }
      }
      const displayedShot = overlaysDiagnostics?.playerShotPlayback() ?? null;
      if (displayedShot && playerShotFirstPaintRef?.current && playerShotFirstPaintRef.current === playerShotPlaybackRef?.current) {
        playerShotFirstPaintRef.current = null;
      }
      updateLandingReadoutRef.current?.(overlaysDiagnostics);
      (window as unknown as { __ccPlayerShotPlayback?: ReturnType<OverlaysDiagnosticsSceneSystem["playerShotPlayback"]> }).__ccPlayerShotPlayback
        = displayedShot;
      const perfMark = (name: string) => overlaysDiagnostics?.markPerf(name);

      const list = liveActive && tickerShowGolfers !== false ? golfersRef?.current ?? [] : [];
      holeMarkersSceneRef.current?.tick(nowMs, list, overlaysDiagnostics?.tendedHoleId(), overlaysDiagnostics?.practiceBounds());

      perfMark("hover+flags");
      terrainWaterSceneRef.current?.tickWater(
        nowMs,
        tickerAnimationsEnabled && tickerWaterAnimation,
      );

      // Repair workers are shown only when the observed care record reports
      // an active task and sufficient allocated service. Motion is cosmetic,
      // bounded, and snaps to the stable anchor when animation is disabled.
      for (const worker of surfaceCareWorkersRef.current) {
        if (tickerAnimationsEnabled && worker.animated) {
          const phase = nowMs / 520 + worker.phase;
          worker.graphics.position.set(
            worker.baseX + Math.sin(phase) * 1.1,
            worker.baseY + Math.abs(Math.sin(phase * 0.5)) * 0.5,
          );
          worker.graphics.rotation = Math.sin(phase * 0.7) * 0.025;
        } else {
          worker.graphics.position.set(worker.baseX, worker.baseY);
          worker.graphics.rotation = 0;
        }
      }

      // Keep nearby live golfers readable through foreground canopies.
      // The scene tests projected body bounds and actual object depth, so
      // trees behind a golfer retain their normal appearance at every turn.
      const selectedIso = selectedGolfer
        ? tileCenterIso(
            selectedGolfer.x,
            selectedGolfer.y,
            surfaceHeightAt(selectedGolfer.x + 0.5, selectedGolfer.y + 0.5),
            rotation
          )
        : null;
      const visibleGolfers = liveActive && tickerShowGolfers !== false
        ? tickerReadLivePopulation?.().golfers ?? list : [];
      const coversGolfer = naturalPropsSceneRef.current?.tick({
        nowMs,
        animationsEnabled: tickerAnimationsEnabled,
        treeSway: tickerTreeSway,
        focus: selectedIso,
        golfers: openingSubjectsRef.current.length
          ? visibleGolfers.length ? [...visibleGolfers, ...openingSubjectsRef.current] : openingSubjectsRef.current
          : visibleGolfers,
        coversEdit: strokeMask ?? hoverMask,
      });
      structuresPropsSceneRef.current?.tick(coversGolfer ?? null,
        tickerFollowSelected && selectedGolfer && !tickerReducedMotion ? nowMs : undefined);

      perfMark("water+sway");

      atmosphereSceneRef.current?.tick({
        dtMs,
        nowMs,
        dayMinute: dayMinuteRef.current,
        ambienceFx: tickerAmbienceFx,
        golfers: visibleGolfers,
      });

      perfMark("ambient");

      const liveEntities = liveEntitiesSceneRef.current;
      liveEntities?.tickEffects(nowMs, tickerAnimationsEnabled);

      perfMark("fx");

      const terrainPreview = terrainStrokePreview;
      habitatFieldSceneRef.current?.tick({
        golfers: list,
        editorPreviewPoints: [
          draftTee,
          draftGreen,
          ...clickSplineDraft,
          clickSplineHover,
          ...(terrainPreview?.previewKind === "surface-edit"
            ? terrainPreview.tiles
            : terrainPreview?.acceptedTiles ?? []),
        ].filter((point): point is Point => point != null),
      });

      // Preserve the legacy entity culling and tick ordering while the scene
      // owns every golfer, ball, emote, and transient display object.
      let cullL = -Infinity;
      let cullR = Infinity;
      let cullT = -Infinity;
      let cullB = Infinity;
      const worldCull = layers.world;
      if (worldCull.rotation === 0) {
        const margin = 96;
        const halfW = app.screen.width / 2 / worldCull.scale.x;
        const halfH = app.screen.height / 2 / worldCull.scale.y;
        cullL = worldCull.pivot.x - halfW - margin;
        cullR = worldCull.pivot.x + halfW + margin;
        cullT = worldCull.pivot.y - halfH - margin;
        cullB = worldCull.pivot.y + halfH + margin;
      }
      parkingRef.current?.tickParking(tickerReadParkingClock?.() ?? null, Boolean(tickerAnimationsEnabled && !tickerReducedMotion),
        cullL, cullR, cullT, cullB);
      liveEntities?.tickEntities({
        viewportWidth: app.screen.width, viewportHeight: app.screen.height,
        nowMs,
        animationsEnabled: tickerAnimationsEnabled || (props.animateFollow === true && !tickerReducedMotion),
        golfers: list,
        renderGolfers: Boolean(liveActive && tickerShowGolfers !== false),
        selectedGolferId: tickerSelectedGolferId,
        followSelected: tickerFollowSelected,
        cullBounds: { left: cullL, right: cullR, top: cullT, bottom: cullB },
        worldPointToScreen,
        followCamera: (x, y, focus) => {
          const next = clampCenter(x, y);
          viewportInputControllerRef.current?.followTarget(next, focus);
        },
        startleAtmosphere: (point, atMs) => atmosphereSceneRef.current?.startleAt(point, atMs),
        tickMobilityEntities: () => mobilityEntitiesSceneRef.current?.tick({
          golferSpritesReady: golfersAtlasReady(),
          animationsEnabled: tickerAnimationsEnabled && !tickerReducedMotion,
          golfers: list,
          cullBounds: { left: cullL, right: cullR, top: cullT, bottom: cullB },
        }),
      });

      overlaysDiagnostics?.finishFrame(nowMs, dtMs, () => {
        const terrainDiagnostics = terrainWaterSceneRef.current?.diagnostics();
        return {
          ...(liveEntitiesSceneRef.current?.diagnostics() ?? {
            golfers: 0,
            bubbles: 0,
            ripples: 0,
            impacts: 0,
          }),
          ambientObjects: atmosphereSceneRef.current?.objectCount() ?? 0,
          chunksVisible: terrainDiagnostics?.chunksVisible ?? 0,
          chunksTotal: terrainDiagnostics?.chunksTotal ?? 0,
          objects: layers.objects.children.length,
        };
      });
    };

    // Every dependency below can change the material or non-color state of a
    // live ghost. Force the replacement closure to paint on its first tick.
    overlaysDiagnosticsSceneRef.current?.invalidate();
    app.ticker.add(tick);
    return () => {
      app.ticker?.remove(tick);
    };
  }, [tickerReadParkingClock, controlledPlay, watchingPlay, onCommitTerrainStroke, onPreviewTerrainStroke, props.firstFairway, props.placement, props.placementReceipt, props.reviewedTree, appReady, wizardStep, holes, activeHoleIndex, draftTee, draftGreen, worldPointToScreen, golfersRef, liveActive, course, effectiveTiles, rotation, editorMode, selectedTerrain, terrainStrokePreview, clickSplineDraft, clickSplineHover, tickerColorVision, tickerGraphicsQuality, tickerReducedMotion, tickerSeasonalVisualState, tickerSculptRadius, selectedBuildingType, tickerSelectedDecorationKind, decorationAction, tickerDecorationRotation, tickerDecorationSpan, tickerAnimationsEnabled, tickerAmbienceFx, tickerWaterAnimation, tickerTreeSway, props.flagColor, tickerSelectedGolferId, tickerFollowSelected, props.animateFollow, tickerShowGolfers, tickerReadLivePopulation, tickerOnFrameTime, gallery, tracking, watchingGuest, props.practiceStaff, props.practicePeople, props.practiceClock, props.practicePaused, t, viewportCamera, playerShotPlaybackRef, playerShotFirstPaintRef, tickerPlayerShotPreview, clampCenter, surfaceHeightAt, visualHeightfield]);

  useEffect(() => {
    const app = appRef.current;
    if (!appReady || !app) return;
    if (!rendererPresented) {
      app.start();
      return;
    }
    if (app.ticker.started) return;
    // Give the browser one paint to reveal the course before resuming animation.
    const frame = requestAnimationFrame(() => {
      if (appRef.current === app) app.start();
    });
    return () => cancelAnimationFrame(frame);
  }, [appReady, rendererPresented]);

  // Keep the quote on its current side until it covers the cut and the
  // other side is clear. Measure only on a changed quote, never per frame.
  const quoteRef = useRef<HTMLDivElement>(null);
  const [inspectCosts, setInspectCosts] = useState(false);
  const quoting = !!terrainStrokePreview;
  useEffect(() => {
    if (!quoting) return;
    const shift = (event: KeyboardEvent) => {
      if (event.key === "Shift") setInspectCosts(event.shiftKey);
    };
    const clear = () => setInspectCosts(false);
    window.addEventListener("keydown", shift);
    window.addEventListener("keyup", shift);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", shift);
      window.removeEventListener("keyup", shift);
      window.removeEventListener("blur", clear);
      clear();
    };
  }, [quoting]);
  const fullQuote = props.fullPaintQuote || inspectCosts || terrainStrokePreview?.previewKind === "surface-edit";
  useLayoutEffect(() => {
    const quote = quoteRef.current, screen = appRef.current?.screen;
    if (!quote || !screen || !terrainStrokePreview) return;
    if (selectedTerrain !== "fairway" || terrainStrokePreview.previewKind !== "stroke"
        || course.theme !== "parkland") {
      delete quote.dataset.side;
      return;
    }
    const stage = containerRef.current;
    if (!stage || !screen.width || !screen.height) return;
    const width = stage.clientWidth;
    const sx = width / screen.width, sy = stage.clientHeight / screen.height;
    const margin = quote.offsetWidth + 36;
    const bottom = quote.offsetTop + quote.offsetHeight + 20;
    let left = false, right = false;
    for (const { x, y } of terrainStrokePreview.tiles) {
      const point = worldPointToScreen(x + .5, y + .5, getElevation(course, x, y));
      if (point.y * sy > bottom) continue;
      if (point.x * sx < margin) left = true;
      if (point.x * sx > width - margin) right = true;
      if (left && right) return;
    }
    if (right) quote.dataset.side = "left";
    else if (left) delete quote.dataset.side;
  }, [course, fullQuote, rotation, selectedTerrain, terrainStrokePreview, worldPointToScreen]);

  // Camera and editor input listeners are owned by ViewportInputController.

  return (
    <div
      className={`cc-pixi-stage cc-tool-${props.playableShotMode ? "player-shot" : editorMode.toLowerCase()}`}
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div
        ref={containerRef}
        tabIndex={editorMode === "HOLE_WIZARD" ? 0 : undefined}
        aria-label={editorMode === "HOLE_WIZARD" ? t("localHole.hint") : undefined}
        style={{
          width: "100%",
          height: "100%",
          position: "relative",
          overflow: "hidden",
          cursor: "crosshair",
          touchAction: "none",
        }}
      />
      {guestRound && !props.practicePaused && guests.length > 0 && (
        <PracticeGolferInspector bounds={gallery} golfers={guests} selectedId={picked} following={!!tracking}
          onSelect={selectGuest} onFollow={setFollowingGuest} />
      )}
      {!rendererPresented && !rendererError && <LoadingCard embedded label={t("renderer.loading")} />}
      <ShotLandingReadout metrics={landingMetrics} elementRef={landingReadoutRef} />
      {rendererError && (
        <div
          data-testid="course-renderer-error"
          role="alert"
          style={{
            position: "absolute",
            inset: 24,
            display: "grid",
            placeContent: "center",
            padding: 24,
            borderRadius: 14,
            background: "rgba(35, 47, 38, 0.94)",
            color: "#f7f1de",
            textAlign: "center",
            zIndex: 30,
          }}
        >
          <strong style={{ fontSize: 18 }}>{t("renderer.error.title")}</strong>
          <span style={{ marginTop: 8 }}>{t("renderer.error.body")}</span>
        </div>
      )}
      {terrainStrokePreview
        && selectedTerrain
        && (
          terrainStrokePreview.previewKind === "surface-edit"
          || (
            terrainStrokePreview.acceptedTiles[0]?.terrain
            ?? terrainStrokePreview.excludedTiles[0]?.terrain
          ) === selectedTerrain
        )
        && (
        <div
          ref={quoteRef}
          data-testid="terrain-stroke-preview"
          className="cc-stroke-summary"
          role="status"
          aria-live="polite"
          data-affordable={terrainStrokePreview.affordable}
          data-breakdown={fullQuote}
          style={{
            position: "absolute",
            top: 14,
            right: 14,
            minWidth: "min(210px, 85%)",
            maxWidth: "min(280px, 86%)",
            padding: "7px 10px",
            borderRadius: 10,
            pointerEvents: "none",
            color: "#f7f1de",
            background: terrainStrokePreview.affordable ? "rgba(22,30,22,0.94)" : "rgba(92,24,20,0.96)",
            border: `1px solid ${terrainStrokePreview.affordable ? "rgba(242,232,201,0.35)" : "#ff9b86"}`,
            boxShadow: "0 8px 28px rgba(0,0,0,0.42)",
            fontSize: 12,
            lineHeight: 1.45,
            zIndex: 20,
          }}
        >
          <div className="cc-quote-detail" style={{ opacity: 0.72, fontSize: 10, fontWeight: 900, letterSpacing: ".08em", textTransform: "uppercase" }}>
            {t("terrainStroke.precommit")}
          </div>
          <div style={{ fontWeight: 800, fontSize: 14, textTransform: "capitalize" }}>
            {terrainStrokePreview.affordable ? "✓" : "!"}{" "}
            {terrainStrokePreview.previewKind === "surface-edit"
              ? t("terrainStroke.surfaceEditTitle", {
                count: terrainStrokePreview.changedCount,
              })
              : t("terrainStroke.title", {
                terrain: t(TERRAIN_LABEL_KEYS[selectedTerrain]),
                count: terrainStrokePreview.changedCount,
              })}
          </div>
          <div className="cc-quote-detail">
            {t("terrainStroke.constructionDetail", {
              construction: formatQuote(terrainStrokePreview.constructionCost),
              salvage: formatQuote(terrainStrokePreview.terrainSalvage),
            })}
          </div>
          {(terrainStrokePreview.naturalClearingCost > 0 || terrainStrokePreview.naturalSalvage > 0) && (
            <div className="cc-quote-detail">
              {t("terrainStroke.naturalDetail", {
                clearing: formatQuote(terrainStrokePreview.naturalClearingCost),
                salvage: formatQuote(terrainStrokePreview.naturalSalvage),
              })}
            </div>
          )}
          {terrainStrokePreview.earthworkSteps > 0 && (
            <div>
              {t("terrainStroke.earthwork", {
                steps: terrainStrokePreview.earthworkSteps,
                cost: formatQuote(terrainStrokePreview.earthworkCost),
              })}
            </div>
          )}
          {terrainStrokePreview.removedObstacles.length > 0 && (
            <div>
              {t(terrainStrokePreview.removedObstacles.length === 1 ? "terrainStroke.clearsOne" : "terrainStroke.clears", {
                count: terrainStrokePreview.removedObstacles.length,
              })}
            </div>
          )}
          <div className="cc-quote-detail">
            {t("terrainStroke.operationsDetail", {
              upkeep: `${terrainStrokePreview.weeklyUpkeepWeightDelta >= 0 ? "+" : ""}${terrainStrokePreview.weeklyUpkeepWeightDelta.toFixed(2)}`,
              demand: `${terrainStrokePreview.irrigationDemandDelta >= 0 ? "+" : ""}${terrainStrokePreview.irrigationDemandDelta.toFixed(2)}`,
            })}
          </div>
          <div className="cc-quote-detail">
            {t("terrainStroke.irrigationDetail", {
              cost: `${terrainStrokePreview.weeklyIrrigationCostDelta >= 0 ? "+" : "-"}${formatQuote(Math.abs(terrainStrokePreview.weeklyIrrigationCostDelta))}`,
              season: terrainStrokePreview.irrigationMultipliers.seasonal.toFixed(2),
              weather: terrainStrokePreview.irrigationMultipliers.weather.toFixed(2),
              scarcity: terrainStrokePreview.irrigationMultipliers.scarcity.toFixed(2),
              policy: terrainStrokePreview.irrigationMultipliers.policy.toFixed(2),
            })}
          </div>
          <div className="cc-quote-detail">
            {t("terrainStroke.plantCareDetail", {
              cost: `${terrainStrokePreview.weeklyPlantCareCostDelta >= 0 ? "+" : "-"}${formatQuote(Math.abs(terrainStrokePreview.weeklyPlantCareCostDelta))}`,
            })}
          </div>
          {terrainStrokePreview.climateWarnings.map((warning, index) => (
            <div key={`${warning.kind}-${index}`} style={{ marginTop: 2, fontWeight: 700 }}>
              {t("terrainStroke.climateWarning", {
                warning: warning.kind === "water-pressure"
                  ? t("terrainStroke.warning.waterPressure", {
                    biome: t(BIOME_LABEL_KEYS[warning.biome]),
                    season: warning.seasonal.toFixed(2),
                    weather: warning.weather.toFixed(2),
                    scarcity: warning.scarcity.toFixed(2),
                    policy: warning.policy.toFixed(2),
                  })
                  : warning.kind === "saturation-pressure"
                    ? t("terrainStroke.warning.saturation")
                    : t("terrainStroke.warning.heatDrought"),
              })}
            </div>
          ))}
          {terrainStrokePreview.excluded.protected > 0 && (
            <div>
              {terrainStrokePreview.excludedTiles.some((tile) => tile.reason === "protected" && tile.terrain === "fairway")
                ? t("terrainStroke.protectedMarkers", { count: terrainStrokePreview.excluded.protected })
                : t("terrainStroke.protected", { count: terrainStrokePreview.excluded.protected })}
            </div>
          )}
          <div className="cc-stroke-summary__net" style={{ fontWeight: 700 }}>
            {t("terrainStroke.net", { net: terrainStrokePreview.net >= 0 ? formatQuote(terrainStrokePreview.net) : t("terrainStroke.refund", { amount: formatQuote(-terrainStrokePreview.net) }) })}
          </div>
          <div className="cc-stroke-summary__cash">{t("terrainStroke.cash", { cash: formatQuote(terrainStrokePreview.cash), projected: formatQuote(terrainStrokePreview.projectedCash) })}</div>
          {(terrainStrokePreview.excludedCount > 0 || terrainStrokePreview.unchangedCount > 0 || terrainStrokePreview.duplicateCount > 0) && (
            <div className={terrainStrokePreview.excludedCount ? undefined : "cc-quote-detail"} style={{ opacity: 0.88 }}>
              {t("terrainStroke.exclusionsDetailed", {
                count: terrainStrokePreview.excludedCount,
                protected: terrainStrokePreview.excluded.protected,
                unowned: terrainStrokePreview.excluded.unowned,
                locked: terrainStrokePreview.excluded.locked,
                outside: terrainStrokePreview.excluded.outOfBounds,
                unchanged: terrainStrokePreview.unchangedCount,
                duplicate: terrainStrokePreview.duplicateCount,
              })}
            </div>
          )}
          {!fullQuote && !terrainStrokePreview.excludedCount && terrainStrokePreview.unchangedCount > 0 && (
            <div>{t("terrainStroke.kept", { count: terrainStrokePreview.unchangedCount })}</div>
          )}
          {!terrainStrokePreview.affordable && (
            <div style={{ marginTop: 4, fontWeight: 800 }}>
              {t("terrainStroke.insufficient", { shortfall: formatQuote(terrainStrokePreview.shortfall) })}
            </div>
          )}
          <div style={{ opacity: 0.65, marginTop: 3 }}>
            {t(terrainQuoteInstructionKey(terrainStrokePreview))}
            {!fullQuote && <span className="cc-quote-hint">{t("terrainStroke.hold")}</span>}
          </div>
        </div>
      )}
      {fineGreenStrokePreview && (
        <div
          data-testid="fine-green-stroke-preview"
          role="status"
          aria-live="polite"
          style={{
            position: "absolute",
            top: 14,
            right: 14,
            minWidth: 220,
            padding: "11px 13px",
            borderRadius: 10,
            pointerEvents: "none",
            color: "#f7f1de",
            background: fineGreenStrokePreview.netCost <= (props.worldCash ?? 0)
              ? "rgba(22,30,22,0.94)"
              : "rgba(92,24,20,0.96)",
            border: "1px solid rgba(242,232,201,0.35)",
            boxShadow: "0 8px 28px rgba(0,0,0,0.42)",
            fontSize: 12,
            lineHeight: 1.45,
            zIndex: 20,
          }}
        >
          <div style={{ fontWeight: 800, fontSize: 14 }}>
            {t("greenSculpt.previewTitle", { count: fineGreenStrokePreview.changedSamples })}
          </div>
          <div>{t("greenSculpt.previewCost", { cost: formatQuote(fineGreenStrokePreview.netCost) })}</div>
          {fineGreenStrokePreview.clippedPoints > 0 && (
            <div>{t("greenSculpt.previewClipped", { count: fineGreenStrokePreview.clippedPoints })}</div>
          )}
          <div style={{ opacity: 0.72 }}>{t("greenSculpt.previewRelease")}</div>
        </div>
      )}
      {editorMode === "PAINT" && (terrainTool === "spline" || terrainTool === "edit") && (
        <div
          data-testid="surface-authoring-instructions"
          role="status"
          style={{
            position: "absolute",
            left: 14,
            bottom: 86,
            maxWidth: 430,
            padding: "8px 11px",
            borderRadius: 8,
            pointerEvents: "none",
            color: "#f7f1de",
            background: "rgba(22,30,22,0.88)",
            border: "1px solid rgba(242,232,201,0.28)",
            fontSize: 11,
            lineHeight: 1.4,
            zIndex: 18,
          }}
        >
          {terrainTool === "spline"
            ? "Click to place spline nodes. Double-click or press Enter to build; Backspace removes the last node; Escape cancels."
            : selectedSurfaceFeature
              ? "Drag gold nodes to reshape. Drag blue handles to tune tangents (hold Alt to break symmetry). Double-click an edge to add a node; Delete removes the selected node."
              : "Click a persisted curved surface to select and edit its nodes."}
        </div>
      )}
      {flyoverCard && (
        <div
          style={{
            position: "absolute",
            bottom: 118, // clear of the live-controls bar
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(22,30,22,0.86)",
            color: "#f2e8c9",
            padding: "10px 26px",
            borderRadius: 12,
            border: "1px solid rgba(242,232,201,0.25)",
            textAlign: "center",
            pointerEvents: "none",
            letterSpacing: "0.08em",
            fontFamily: "var(--font-heading, Georgia, serif)",
            boxShadow: "0 6px 24px rgba(0,0,0,0.35)",
          }}
        >
          <div style={{ fontSize: 21, fontWeight: 700 }}><T id="auto.ui.pixistage.hole" />{flyoverCard.hole}</div>
          <div style={{ fontSize: 13, opacity: 0.85, marginTop: 2 }}>
            <T id="auto.ui.pixistage.par" />{flyoverCard.par} · {flyoverCard.yards} <T id="auto.ui.pixistage.yds" /></div>
          <div style={{ fontSize: 10, opacity: 0.55, marginTop: 4 }}><T id="auto.ui.pixistage.click.or.esc.to.skip" /></div>
        </div>
      )}
    </div>
  );
}
