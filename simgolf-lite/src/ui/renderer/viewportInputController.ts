import type * as PIXI from "pixi.js";
import type { Keybindings, BindingAction } from "../../accessibility/keybindings";
import { bindingFromEvent } from "../../accessibility/keybindings";
import type { OpeningPair, OpeningStation } from "../../game/onboarding/openingPair";
import type { BoundingBox, CameraState, IsoCameraSnapshot, SavedCourseCamera } from "../../game/render/camera";
import { FLYOVER_DURATION_MS, sampleFlyover, type FlyoverKey } from "../../game/render/flyover";
import {
  ELEVATION_STEP_PX,
  TILE_W,
  isoToTile,
  isoToWorld,
  nextRotation,
  worldToIso,
  type IsoRotation,
} from "../../game/render/iso";
import {
  gestureScaleToWheelDelta,
  nextWheelZoomTarget,
  normalizeWheelDelta,
} from "../../game/render/wheelZoom";
import { ELEVATION_MAX, getElevation } from "../../game/models/elevation";
import type { Course, Point, SurfaceFeature, Terrain, TerrainAuthoringTool } from "../../game/models/types";
import type { TerrainStrokePreview } from "../../game/models/terrainStroke";
import type { FineGreenSculptPreview } from "../../game/greens/fineGreenSculpt";
import { defaultSurfaceTangents, withDefaultSurfaceTangents } from "../../game/models/surfaceIntent";
import {
  SCENIC_CAMERA_MARGIN_TILES,
  clampScenicCameraCenter,
} from "../../game/render/scenicSurround";
export { playerPuttCloseUpFocus } from "./playerPuttCloseUp";

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 8;
const ROTATE_TWEEN_MS = 250;
const KEY_PAN_SPEED = 900;

export interface ViewportInputOverlayPort {
  invalidate(): void;
  setHover(tile: { x: number; y: number } | null): boolean;
}

export interface ViewportInputTerrainPort {
  cull(viewport: {
    rotation: number;
    pivotX: number;
    pivotY: number;
    scale: number;
    screenWidth: number;
    screenHeight: number;
    graphicsQuality: "high" | "medium" | "low";
    resolutionScale: number;
  }): number;
  diagnostics(): unknown;
}

export interface ViewportWorldPort {
  pivot: { x: number; y: number; set(x: number, y: number): void };
  position: { x: number; y: number; set(x: number, y: number): void };
  scale: { x: number; y: number; set(value: number): void };
  rotation: number;
}

export interface ViewportApplicationPort {
  screen: { width: number; height: number };
  renderer: { resize(width: number, height: number): void };
  stage: {
    hitArea?: unknown;
    on(event: string, listener: (event: PIXI.FederatedPointerEvent) => void): void;
    off(event: string, listener: (event: PIXI.FederatedPointerEvent) => void): void;
  };
  ticker: {
    add(listener: (ticker: { deltaMS: number }) => void): void;
    remove(listener: (ticker: { deltaMS: number }) => void): void;
  };
  canvas: HTMLCanvasElement;
}

export interface ViewportInputFrame {
  center: Point;
  zoom: number;
}

export interface ViewportScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ViewportPuttCloseUpFocus {
  id: string;
  /** Live positions for narrow viewports during an opted-in fairway walk. */
  walkers?: readonly (Point & { elevation?: number })[];
  /** World positions including frozen elevation; ball paths, golfer origins and cup. */
  points: readonly (Point & { elevation?: number })[];
}

/** Presentation facts for the live ball; never changes the simulation. */
export interface ViewportFollowFocus {
  elevation?: number;
  movingBall?: boolean;
  walking?: boolean;
  /** Other subjects to retain during a tee-company shot and walk handoff. */
  context?: readonly (Point & { elevation?: number })[];
  /** A long solo shot can begin moving the view before it reaches an edge. */
  lead?: { destination: Point & { elevation?: number }; progress: number };
}

export interface ViewportEditorPresentation {
  terrainPreview: TerrainStrokePreview | null;
  fineGreenPreview: FineGreenSculptPreview | null;
  splineDraft: Point[];
  splineHover: Point | null;
  selectedFeatureId: string | null;
  selectedNode: number | null;
  surfaceDraft: SurfaceFeature | null;
}

export interface ViewportEditorConfig {
  mode: "PAINT" | "HOLE_WIZARD" | "OBSTACLE" | "SCULPT" | "BUILDING" | "DECOR";
  terrainTool: TerrainAuthoringTool;
  playableShotMode: boolean;
  selectedTerrain?: Terrain;
  worldCash?: number;
  onClickTile(x: number, y: number): void;
  onPreviewTerrainStroke?: (points: Point[]) => TerrainStrokePreview;
  onCommitTerrainStroke?: (points: Point[]) => void;
  onPreviewSurfaceFeatureEdit?: (feature: SurfaceFeature) => TerrainStrokePreview | null;
  onCommitSurfaceFeatureEdit?: (feature: SurfaceFeature) => void;
  onPreviewFineGreenStroke?: (points: Point[]) => FineGreenSculptPreview;
  onCommitFineGreenStroke?: (points: Point[]) => void;
  onPresentationChange(presentation: ViewportEditorPresentation): void;
  pickGolfer?(globalX: number, globalY: number, controller: ViewportInputController): boolean;
}

// A short chip can interrupt a run of putts. Frame the two lies at both
// ends of the turn so a change of club alone never changes the scale.
function pairAtGreen(pair?: OpeningPair): boolean {
  if (!pair?.start.length || !pair.end.length) return false;
  // Include the diagonal corners of the same one-tile neighborhood.
  // A chip into a corner and the following putt should share one scale.
  const near = ({ lie }: OpeningStation) => Math.abs(lie.x - pair.pin.x) <= 1 && Math.abs(lie.y - pair.pin.y) <= 1;
  return pair.start.every(near) && pair.end.every(near);
}

export interface ViewportInputConfig {
  course: Course;
  rotation: IsoRotation;
  animationsEnabled: boolean;
  cameraSmoothing: boolean;
  edgeScroll: boolean;
  edgeScrollSpeed: number;
  keybindings: Keybindings;
  graphicsQuality: "high" | "medium" | "low";
  resolutionScale: number;
  showGridOverlays: boolean;
  cameraState?: CameraState | null;
  openingWatch?: { id: string; points: readonly Point[] } | null;
  openingFollow?: boolean;
  openingPair?: OpeningPair;
  openingFocus?: Point | null;
  onOpeningFollowCanceled?: () => void;
  /** Set only after an explicit public-golfer Follow action. */
  followGolferId?: number | string | null;
  onGolferFollowCanceled?: () => void;
  puttCloseUp?: boolean;
  onPuttCloseUpCanceled?: () => void;
  onRotationCommit(rotation: IsoRotation): void;
  onCameraUpdate?: (camera: CameraState) => void;
  /** Receives the initial target center and subsequent coordinate changes. */
  onCameraCenter?: (center: Point) => void;
  /** Receives the initial view and subsequent camera or viewport changes. */
  onViewChange?: (view: IsoCameraSnapshot) => void;
  deriveFrame(mode: "normal" | "overview", viewport: { width: number; height: number }, rotation: IsoRotation): ViewportInputFrame | null;
  onFlyoverEnd?(): void;
  onPrimaryPointer?(event: PIXI.FederatedPointerEvent, controller: ViewportInputController): void;
  onPointerCancel?(event: PIXI.FederatedPointerEvent): void;
  updateCursor?(tile: { x: number; y: number } | null): void;
  editor: ViewportEditorConfig;
}

export interface ViewportInputControllerPorts {
  app: ViewportApplicationPort;
  world: ViewportWorldPort;
  element: HTMLElement;
  overlay(): ViewportInputOverlayPort | null;
  terrain(): ViewportInputTerrainPort | null;
  now?(): number;
  resizeObserver?: typeof ResizeObserver;
  /** Measured overlay bounds in application-screen pixels, when visible. */
  followOcclusion?(): ViewportScreenRect | null;
  puttCloseUpOcclusion?(): ViewportScreenRect | null;
  /** Clear canvas area measured once after an explicit practice start settles. */
  practiceBounds?(): ViewportScreenRect | null;
  surfaceHeightAt?(x: number, y: number): number;
}

export interface ViewportInputState {
  attached: boolean;
  viewport: { width: number; height: number };
  camera: {
    center: Point;
    targetCenter: Point;
    zoom: number;
    targetZoom: number;
    initialized: boolean;
  };
  rotation: { committed: IsoRotation; tweening: boolean; screenRadians: number };
  flyover: { active: boolean; progress: number | null; openingFollow: boolean; saved: { cx: number; cy: number; zoom: number } | null };
  input: {
    heldPanActions: string[];
    panning: boolean;
    panPointerId: number | null;
    edgePointer: Point | null;
    gestureScale: number;
    editorGesture: "terrain" | "fine-green" | "surface" | "spline" | null;
    hover: Point | null;
  };
  counters: {
    appliedTransforms: number;
    culls: number;
    overlayInvalidations: number;
    cameraReports: number;
    viewReports: number;
  };
  terrain: unknown;
}

type CameraValues = {
  cx: number;
  cy: number;
  zoom: number;
  tcx: number;
  tcy: number;
  tzoom: number;
  initialized: boolean;
};

type PanState = { gx: number; gy: number; cx: number; cy: number; pointerId: number };
type StrokeState = { pointerId: number; points: Point[]; last: Point };
type SurfaceDragState = {
  pointerId: number;
  feature: SurfaceFeature;
  nodeIndex: number;
  target: "node" | "in" | "out";
};

export function fitViewportZoomForTileBounds(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  screenW: number,
  screenH: number,
  rotation: IsoRotation,
): number {
  const corners = [
    worldToIso(minX, minY, 0, rotation),
    worldToIso(maxX + 1, minY, 0, rotation),
    worldToIso(maxX + 1, maxY + 1, 0, rotation),
    worldToIso(minX, maxY + 1, 0, rotation),
  ];
  const width = Math.max(...corners.map((point) => point.x)) - Math.min(...corners.map((point) => point.x));
  const height = Math.max(...corners.map((point) => point.y)) - Math.min(...corners.map((point) => point.y));
  if (width <= 0 || height <= 0 || screenW <= 0 || screenH <= 0) return 1;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min((screenW * 0.95) / width, (screenH * 0.95) / height)));
}

function resampleWorldLine(from: Point, to: Point, step = 0.25): Point[] {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  if (distance < 0.04) return [];
  const divisions = Math.max(1, Math.ceil(distance / step));
  return Array.from({ length: divisions }, (_, index) => {
    const progress = (index + 1) / divisions;
    return { x: from.x + (to.x - from.x) * progress, y: from.y + (to.y - from.y) * progress };
  });
}

function surfaceFeaturePoints(feature: SurfaceFeature): Point[] {
  return feature.geometry.kind === "corridor" ? feature.geometry.knots : feature.geometry.ring;
}

function moveSurfaceNode(feature: SurfaceFeature, nodeIndex: number, point: Point): SurfaceFeature {
  const previous = surfaceFeaturePoints(feature)[nodeIndex];
  if (!previous) return feature;
  const dx = point.x - previous.x;
  const dy = point.y - previous.y;
  const tangents = feature.geometry.tangents?.map((handles, index) => index === nodeIndex
    ? { in: { x: handles.in.x + dx, y: handles.in.y + dy }, out: { x: handles.out.x + dx, y: handles.out.y + dy } }
    : handles);
  return feature.geometry.kind === "corridor"
    ? { ...feature, geometry: { ...feature.geometry, knots: feature.geometry.knots.map((node, index) => index === nodeIndex ? point : node), tangents } }
    : { ...feature, geometry: { ...feature.geometry, ring: feature.geometry.ring.map((node, index) => index === nodeIndex ? point : node), tangents } };
}

function moveSurfaceHandle(feature: SurfaceFeature, nodeIndex: number, target: "in" | "out", point: Point, mirror: boolean): SurfaceFeature {
  const editable = withDefaultSurfaceTangents(feature);
  const node = surfaceFeaturePoints(editable)[nodeIndex];
  if (!node || !editable.geometry.tangents) return feature;
  const tangents = editable.geometry.tangents.map((handles, index) => {
    if (index !== nodeIndex) return handles;
    const opposite = { x: node.x * 2 - point.x, y: node.y * 2 - point.y };
    return target === "in" ? { in: point, out: mirror ? opposite : handles.out }
      : { in: mirror ? opposite : handles.in, out: point };
  });
  return { ...editable, geometry: { ...editable.geometry, tangents } } as SurfaceFeature;
}

function deleteSurfaceNode(feature: SurfaceFeature, nodeIndex: number): SurfaceFeature | null {
  const points = surfaceFeaturePoints(feature);
  const minimum = feature.geometry.kind === "corridor" ? 2 : 3;
  if (points.length <= minimum || !points[nodeIndex]) return null;
  if (feature.geometry.kind === "corridor") {
    return {
      ...feature,
      geometry: {
        ...feature.geometry,
        knots: feature.geometry.knots.filter((_, index) => index !== nodeIndex),
        tangents: feature.geometry.tangents?.filter((_, index) => index !== nodeIndex),
      },
    };
  }
  return {
    ...feature,
    geometry: {
      ...feature.geometry,
      ring: feature.geometry.ring.filter((_, index) => index !== nodeIndex),
      tangents: feature.geometry.tangents?.filter((_, index) => index !== nodeIndex),
    },
  };
}

function insertSurfaceNode(feature: SurfaceFeature, afterIndex: number, point: Point): SurfaceFeature {
  const insertIndex = afterIndex + 1;
  if (feature.geometry.kind === "corridor") {
    const knots = [
      ...feature.geometry.knots.slice(0, insertIndex),
      point,
      ...feature.geometry.knots.slice(insertIndex),
    ];
    const tangents = feature.geometry.tangents ? [
      ...feature.geometry.tangents.slice(0, insertIndex),
      defaultSurfaceTangents(knots)[insertIndex],
      ...feature.geometry.tangents.slice(insertIndex),
    ] : undefined;
    return { ...feature, geometry: { ...feature.geometry, knots, tangents } };
  }
  const ring = [
    ...feature.geometry.ring.slice(0, insertIndex),
    point,
    ...feature.geometry.ring.slice(insertIndex),
  ];
  const tangents = feature.geometry.tangents ? [
    ...feature.geometry.tangents.slice(0, insertIndex),
    defaultSurfaceTangents(ring, true)[insertIndex],
    ...feature.geometry.tangents.slice(insertIndex),
  ] : undefined;
  return { ...feature, geometry: { ...feature.geometry, ring, tangents } };
}

function nearestSurfaceSegment(feature: SurfaceFeature, point: Point): { index: number; distance: number } {
  const points = surfaceFeaturePoints(feature);
  const count = feature.geometry.kind === "region" ? points.length : Math.max(0, points.length - 1);
  let best = { index: 0, distance: Number.POSITIVE_INFINITY };
  for (let index = 0; index < count; index++) {
    const start = points[index];
    const end = points[(index + 1) % points.length];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length2 = dx * dx + dy * dy;
    const progress = length2 <= 1e-9 ? 0 : Math.max(0, Math.min(1,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) / length2));
    const distance = Math.hypot(point.x - (start.x + dx * progress), point.y - (start.y + dy * progress));
    if (distance < best.distance) best = { index, distance };
  }
  return best;
}

/**
 * Owns all transient viewport input and camera animation state. React supplies
 * committed scene/configuration state through update(); no listener is
 * reattached when props change.
 */
export class ViewportInputController {
  private config: ViewportInputConfig;
  private readonly ports: ViewportInputControllerPorts;
  private readonly camera: CameraValues = {
    cx: 0, cy: 0, zoom: 1, tcx: 0, tcy: 0, tzoom: 1, initialized: false,
  };
  private rotation: IsoRotation;
  private rotationTween: { start: number; toDeg: number; next: IsoRotation } | null = null;
  private flyover: { keys: FlyoverKey[]; t0: number; saved: { cx: number; cy: number; zoom: number } } | null = null;
  private watchId?: string;
  private watchReturn?: ViewportInputFrame;
  private pendingPracticeFrame: { points: readonly Point[]; after: number } | null = null;
  private followReturn: ViewportInputFrame | null = null;
  private openingSaved: { cx: number; cy: number; zoom: number } | null = null;
  private followedGolferId: number | string | null = null;
  private practiceReturn: ViewportInputFrame | null = null;
  private golferFollowCanceled = false;
  private liveFollowFocus: { point: Point; elevation: number; movingBall: boolean; leading: boolean } | null = null;
  private followPreferredZoom: number | null = null;
  private followContextActive = false;
  private puttReturn: ViewportInputFrame | null = null;
  private puttCloseUpCanceled = false;
  private puttFrameSignature: string | null = null;
  private keys = new Set<BindingAction>();
  private edgePointer: Point | null = null;
  private pan: PanState | null = null;
  private gestureScale = 1;
  private lastAmbientReportAt = 0;
  private lastReportedCenterSubscriber: ViewportInputConfig["onCameraCenter"];
  private lastReportedCenterX: number | null = null;
  private lastReportedCenterY: number | null = null;
  private lastReportedCameraState: CameraState | null = null;
  private lastReportedView: {
    subscriber: NonNullable<ViewportInputConfig["onViewChange"]>;
    cx: number;
    cy: number;
    zoom: number;
    rotation: IsoRotation;
    screenWidth: number;
    screenHeight: number;
    courseWidth: number;
    courseHeight: number;
  } | null = null;
  private lastCameraState: CameraState | null | undefined;
  private responsiveFitBounds?: BoundingBox;
  private lastReferenceId: string | null = null;
  private restoredCamera: SavedCourseCamera | null = null;
  private lastAutoFitSignature: string | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private destroyed = false;
  private terrainStroke: StrokeState | null = null;
  private fineGreenStroke: StrokeState | null = null;
  private splineDraft: Point[] = [];
  private splineHover: Point | null = null;
  private selectedFeatureId: string | null = null;
  private selectedNode: number | null = null;
  private surfaceDraft: SurfaceFeature | null = null;
  private surfaceDrag: SurfaceDragState | null = null;
  private terrainPreview: TerrainStrokePreview | null = null;
  private fineGreenPreview: FineGreenSculptPreview | null = null;
  private terrainStrokePointerDownCell: Point | null = null;
  private hover: Point | null = null;
  private counters = { appliedTransforms: 0, culls: 0, overlayInvalidations: 0, cameraReports: 0, viewReports: 0 };

  constructor(config: ViewportInputConfig, ports: ViewportInputControllerPorts) {
    this.config = config;
    this.rotation = config.rotation;
    this.ports = ports;
    this.attach();
    this.resize();
  }

  update(config: ViewportInputConfig): void {
    const previousToolRotation = this.config.rotation;
    if (config.puttCloseUp !== this.config.puttCloseUp) {
      if (!config.puttCloseUp) this.endPuttCloseUp();
      this.puttCloseUpCanceled = false;
    }
    if (config.cameraState || config.openingWatch || config.openingFollow || config.followGolferId != null) this.endPuttCloseUp();
    if (config.followGolferId !== this.config.followGolferId) {
      // Practice shares the viewport with a playable shot. Closing Follow
      // restores its framing unless the player deliberately took the camera.
      if (typeof config.followGolferId === "string") {
        this.hover = null;
        this.ports.overlay()?.setHover(null);
        this.config.updateCursor?.(null);
        this.practiceReturn ??= { center: { x: this.camera.cx, y: this.camera.cy }, zoom: this.camera.zoom };
      } else if (this.practiceReturn) {
        if (!config.cameraState && !config.openingWatch && !this.golferFollowCanceled) this.setFrame(this.practiceReturn, true, true);
        this.practiceReturn = null;
      } else if (config.followGolferId == null && this.followReturn && !config.cameraState && !config.openingWatch) {
        this.setFrame(this.followReturn, !config.cameraSmoothing, false);
      }
      if (config.followGolferId == null) this.followReturn = null;
      this.followedGolferId = null;
      this.liveFollowFocus = null;
      this.followPreferredZoom = null;
      this.followContextActive = false;
      this.golferFollowCanceled = false;
      if (config.followGolferId != null) {
        this.edgePointer = null;
        this.keys.clear();
      }
    }
    const previouslyFollowing = Boolean(this.config.openingFollow && this.config.openingFocus);
    const previousTerrainTool = this.config.editor.terrainTool;
    const changedMaterial = this.config.editor.selectedTerrain !== config.editor.selectedTerrain
      || this.config.editor.mode !== config.editor.mode;
    this.config = config;
    if (!this.rotationTween && previousToolRotation !== config.rotation && this.rotation !== config.rotation) {
      this.rotation = config.rotation;
      this.applyCamera();
    }
    const following = Boolean(config.openingFollow && config.openingFocus);
    if (following && !previouslyFollowing && !this.openingSaved) {
      this.openingSaved = { cx: this.camera.tcx, cy: this.camera.tcy, zoom: this.camera.tzoom };
    } else if (!following && previouslyFollowing && this.openingSaved) {
      this.camera.tcx = this.openingSaved.cx;
      this.camera.tcy = this.openingSaved.cy;
      this.camera.tzoom = this.openingSaved.zoom;
      this.openingSaved = null;
      this.invalidateOverlay();
    }
    if (changedMaterial || previousTerrainTool !== config.editor.terrainTool) {
      this.cancelTouchMarker();
      const capture = this.terrainStroke?.pointerId ?? this.fineGreenStroke?.pointerId ?? this.surfaceDrag?.pointerId;
      if (capture !== undefined && this.ports.element.hasPointerCapture?.(capture)) {
        this.ports.element.releasePointerCapture(capture);
      }
      this.hover = null;
      this.ports.overlay()?.setHover(null);
      this.config.updateCursor?.(null);
      this.terrainStroke = null;
      this.fineGreenStroke = null;
      this.surfaceDrag = null;
      this.surfaceDraft = null;
      this.terrainPreview = null;
      this.fineGreenPreview = null;
      if (changedMaterial || config.editor.terrainTool !== "spline") {
        this.splineDraft = [];
        this.splineHover = null;
      }
      if (config.editor.terrainTool !== "edit") {
        this.selectSurface(null);
      }
      this.publishEditor();
    }
    if (this.selectedFeatureId
      && !config.course.surfaceIntent?.features.some((feature) => feature.id === this.selectedFeatureId)) {
      this.selectSurface(null);
      this.publishEditor();
    }
    // React can reissue the hole inspector's fit during Watch (for example,
    // after its dock changes width). It must not override the saved frame.
    const watch = config.openingWatch;
    if (!this.watchReturn) this.applyExternalCamera(config.cameraState);
    else this.lastCameraState = config.cameraState;
    // The controls retire Watch at the result, but Follow still owns the
    // green. Keep the visit until release, even if a turn cleared watchReturn.
    const holdResult = !watch && following && config.openingPair?.end.every(p => p.finished);
    if (!holdResult && watch?.id !== this.watchId && this.camera.initialized) {
      this.watchId = watch?.id;
      if (watch) {
        this.handlePointerLeave();
        this.config.updateCursor?.(null);
        this.watchReturn ??= { center: { x: this.camera.tcx, y: this.camera.tcy }, zoom: this.camera.tzoom };
        this.frameWatch();
      } else if (this.watchReturn) {
        const restore = this.watchReturn;
        this.watchReturn = undefined;
        this.openingSaved = null;
        this.setFrame(restore, true, false);
      }
    }
    if (this.camera.initialized && config.onCameraCenter !== this.lastReportedCenterSubscriber) {
      this.reportCameraCenter(this.camera.tcx, this.camera.tcy);
    }
    if (this.camera.initialized && config.onViewChange !== this.lastReportedView?.subscriber) {
      this.reportView();
    }
  }

  initializeDefault(): void {
    if (this.camera.initialized) return;
    this.camera.initialized = true;
    this.fitDefaultView(true);
  }

  autoFit(signature: string, firstFairway = false): void {
    if (this.config.cameraState || this.lastAutoFitSignature === signature || this.watchReturn || this.puttReturn) return;
    const arrival = firstFairway && !this.lastAutoFitSignature && !this.config.showGridOverlays && !this.config.course.holes.some(hole => hole.tee || hole.green)
      ? this.config.course.buildings?.find(building => building.type === "clubhouse") : undefined;
    this.lastAutoFitSignature = signature;
    if (arrival) {
      const zoom = Math.min(1, Math.max(.62, this.ports.app.screen.width / 960));
      const center = this.clampCenter(arrival.x + 1, arrival.y + 2, zoom);
      this.camera.cx = this.camera.tcx = center.x;
      this.camera.cy = this.camera.tcy = center.y;
      this.camera.zoom = this.camera.tzoom = zoom;
      this.camera.initialized = true;
      this.applyCamera();
      this.reportView();
      return;
    }
    this.camera.initialized = true;
    this.fitDefaultView(true);
  }

  applyReferenceCamera(reference: { id: string; center: Point; zoom: number; rotation: 0 | 1 | 2 | 3 } | null): void {
    if (!reference || this.lastReferenceId === reference.id) return;
    // A pending fit from the previous view must not overwrite the bookmark.
    this.pendingPracticeFrame = null;
    this.endPuttCloseUp();
    this.lastReferenceId = reference.id;
    this.rotation = (reference.rotation * 90) as IsoRotation;
    const center = this.clampCenter(reference.center.x, reference.center.y, reference.zoom);
    this.camera.cx = this.camera.tcx = center.x;
    this.camera.cy = this.camera.tcy = center.y;
    this.camera.zoom = this.camera.tzoom = Math.max(this.minimumZoom(), Math.min(MAX_ZOOM, reference.zoom));
    this.camera.initialized = true;
    this.applyCamera();
    this.config.onRotationCommit(this.rotation);
    this.reportView();
  }

  /** Synchronous persistence boundary; overlay telemetry is deliberately throttled. */
  savedCameraSnapshot(): SavedCourseCamera | undefined {
    if (!this.camera.initialized || this.destroyed) return undefined;
    return { center: { x: this.camera.cx, y: this.camera.cy }, zoom: this.camera.zoom,
      rotation: this.rotation, viewport: { width: this.ports.app.screen.width, height: this.ports.app.screen.height } };
  }

  restoreCamera(saved: SavedCourseCamera | null): void {
    if (!saved || saved === this.restoredCamera) return;
    this.restoredCamera = saved;
    this.pendingPracticeFrame = null;
    this.responsiveFitBounds = undefined;
    const { width, height } = this.ports.app.screen;
    this.rotation = saved.rotation;
    const zoom = Math.max(this.minimumZoom(), Math.min(MAX_ZOOM,
      saved.zoom * Math.min(width / saved.viewport.width, height / saved.viewport.height)));
    this.rotationTween = null;
    this.ports.world.rotation = 0;
    const center = this.clampCenter(saved.center.x, saved.center.y, zoom);
    this.camera.cx = this.camera.tcx = center.x;
    this.camera.cy = this.camera.tcy = center.y;
    this.camera.zoom = this.camera.tzoom = zoom;
    this.camera.initialized = true;
    this.config.onRotationCommit(saved.rotation);
    this.applyCamera();
    this.reportView();
  }

  jump(center: Point, endpoints?: Point[], practice = false): void {
    this.responsiveFitBounds = undefined;
    this.cancelGolferFollow();
    if (endpoints?.length) {
      if (practice) {
        // Opening the session changes the compact canvas, clock and design tray.
        // Wait for their layout before measuring occlusion; this is a one-off fit.
        this.pendingPracticeFrame = { points: endpoints, after: this.now() + 120 };
        return;
      }
      this.framePoints(endpoints);
      return;
    }
    const next = this.clampCenter(center.x, center.y);
    this.camera.tcx = next.x;
    this.camera.tcy = next.y;
  }

  startFlyover(keys: FlyoverKey[]): void {
    if (keys.length === 0) return;
    this.endPuttCloseUp();
    this.flyover = {
      keys,
      t0: this.now(),
      saved: this.flyover?.saved ?? { cx: this.camera.tcx, cy: this.camera.tcy, zoom: this.camera.tzoom },
    };
  }

  endFlyover(): void {
    if (!this.flyover) return;
    this.camera.tcx = this.flyover.saved.cx;
    this.camera.tcy = this.flyover.saved.cy;
    this.camera.tzoom = this.flyover.saved.zoom;
    this.flyover = null;
    this.config.onFlyoverEnd?.();
  }

  followTarget(point: Point, options: ViewportFollowFocus = {}): void {
    const id = this.config.followGolferId;
    if (id == null || this.golferFollowCanceled || this.flyover || this.config.openingWatch || this.config.cameraState || this.puttReturn) return;
    const elevation = options.elevation ?? 0;
    if (![point.x, point.y, elevation].every(Number.isFinite)) return;
    this.liveFollowFocus = { point: { ...point }, elevation, movingBall: options.movingBall === true, leading: !!options.lead };
    if (this.followedGolferId !== id) {
      if (typeof id === "number") {
        this.followReturn ??= { center: { x: this.camera.tcx, y: this.camera.tcy }, zoom: this.camera.tzoom };
      }
      this.followedGolferId = id;
      // A whole-course fit leaves golfers too small to watch. Raise the zoom
      // once per explicit Follow; retain a closer view the player chose.
      const { width, height } = this.viewport();
      const playZoom = Math.min(2, Math.max(1.2, Math.min(width, height) / 300));
      const zoom = Math.max(this.camera.tzoom, playZoom);
      this.followPreferredZoom = zoom;
      const quiet = this.followQuietBounds();
      const focus = worldToIso(point.x, point.y, elevation, this.rotation);
      const center = isoToWorld(
        focus.x - ((quiet.left + quiet.right) / 2 - width / 2) / zoom,
        focus.y - ((quiet.top + quiet.bottom) / 2 - height / 2) / zoom,
        this.rotation,
      );
      this.setFrame({ center, zoom }, !this.config.cameraSmoothing, true);
      if (!options.context?.length) return;
    }
    if (options.context?.length) {
      const projected = [worldToIso(point.x, point.y, elevation, this.rotation),
        ...options.context.map((subject) => worldToIso(subject.x, subject.y, subject.elevation ?? 0, this.rotation))];
      const left = Math.min(...projected.map((subject) => subject.x));
      const right = Math.max(...projected.map((subject) => subject.x));
      const top = Math.min(...projected.map((subject) => subject.y));
      const bottom = Math.max(...projected.map((subject) => subject.y));
      const safe = this.followQuietBounds(.14);
      const zoom = Math.max(this.minimumZoom(), Math.min(this.followPreferredZoom ?? this.camera.tzoom,
        (safe.right - safe.left) / (right - left + 64), (safe.bottom - safe.top) / (bottom - top + 64)));
      const { width, height } = this.viewport();
      const center = isoToWorld((left + right) / 2 - ((safe.left + safe.right) / 2 - width / 2) / zoom,
        // Make room for both walkers above the lower-right map, including
        // the player who overtakes the followed golfer on a diagonal.
        (top + bottom) / 2 - ((safe.top + safe.bottom) / 2 - height / 2
          - (options.walking ? (safe.bottom - safe.top) * .18 : 0)) / zoom, this.rotation);
      const next = this.clampCenter(center.x, center.y, zoom);
      this.camera.tcx = next.x;
      this.camera.tcy = next.y;
      this.camera.tzoom = zoom;
      this.followContextActive = true;
      return;
    }
    if (this.followContextActive) {
      this.camera.tzoom = this.followPreferredZoom ?? this.camera.tzoom;
      this.followContextActive = false;
    }
    if (options.lead && this.config.cameraSmoothing) {
      const focus = worldToIso(point.x, point.y, elevation, this.rotation);
      const destination = options.lead.destination;
      const landing = worldToIso(destination.x, destination.y, destination.elevation ?? 0, this.rotation);
      const dx = landing.x - focus.x;
      const dy = landing.y - focus.y;
      const remaining = Math.hypot(dx, dy);
      const { width, height } = this.viewport();
      const quiet = this.followQuietBounds();
      const ramp = Math.max(0, Math.min(1, options.lead.progress / .12));
      const ease = ramp * (2 - ramp);
      // Ramp from zero rather than jumping toward the distant green on the
      // contact frame. Remaining distance naturally brings the lead to zero
      // at rest, leaving the landing centered without an arrival correction.
      const lead = Math.min(remaining * .44, Math.min(width, height) * .36 / this.camera.tzoom) * ease;
      const fraction = remaining > 0 ? lead / remaining : 0;
      const center = isoToWorld(
        focus.x + dx * fraction - ((quiet.left + quiet.right) / 2 - width / 2) / this.camera.tzoom,
        focus.y + dy * fraction - ((quiet.top + quiet.bottom) / 2 - height / 2) / this.camera.tzoom,
        this.rotation,
      );
      const next = this.clampCenter(center.x, center.y);
      this.camera.tcx = next.x;
      this.camera.tcy = next.y;
      return;
    }
    // Keep a quiet central area instead of moving the course for each step or
    // ball update. Measure against the target so smoothing cannot add drift.
    const focus = worldToIso(point.x, point.y, elevation, this.rotation);
    const center = worldToIso(this.camera.tcx, this.camera.tcy, 0, this.rotation);
    const { width, height } = this.viewport();
    // A paced walker can spend seconds against the lower-right edge of
    // the quiet area, behind the minimap. Keep a smaller dead zone for feet.
    const quiet = this.followQuietBounds(options.walking ? .47 : undefined);
    const screenX = width / 2 + (focus.x - center.x) * this.camera.tzoom;
    const screenY = height / 2 + (focus.y - center.y) * this.camera.tzoom;
    const visibleX = Math.max(quiet.left, Math.min(quiet.right, screenX));
    const visibleY = Math.max(quiet.top, Math.min(quiet.bottom, screenY));
    if (screenX === visibleX && screenY === visibleY) return;
    const target = isoToWorld(
      focus.x - (visibleX - width / 2) / this.camera.tzoom,
      focus.y - (visibleY - height / 2) / this.camera.tzoom,
      this.rotation,
    );
    const next = this.clampCenter(target.x, target.y);
    this.camera.tcx = next.x;
    this.camera.tcy = next.y;
  }

  /** Keep a stable shot frame until the phase ends or manual input takes over. */
  followPutt(focus: ViewportPuttCloseUpFocus | null): void {
    if (!focus || !this.config.puttCloseUp || this.config.cameraState || this.config.openingWatch
      || this.config.openingFollow || this.config.followGolferId != null || this.flyover) {
      this.endPuttCloseUp();
      return;
    }
    if (this.puttCloseUpCanceled || !this.camera.initialized || this.rotationTween || !focus.points.length) return;
    const { width, height } = this.viewport();
    const panel = this.ports.puttCloseUpOcclusion?.();
    // The HUD is docked at bottom right. Reserve its full vertical band so
    // the same composition works when the phone HUD spans almost all width.
    const bottom = panel && panel.right > 0 && panel.left < width && panel.top < height && panel.bottom > 0
      ? Math.min(height - 24, Math.max(80, panel.top - 24)) : height - (width <= 560 ? 176 : 150);
    const signature = `${focus.id}:${width}:${height}:${bottom}:${this.rotation}`;
    // A whole drive can shrink golfers to ten pixels on a phone. On the
    // walk only, follow their midpoint at a capped zoom, allowing more room
    // when their routes diverge. Keep the fixed view without smoothing.
    const walkers = width <= 560 && this.config.cameraSmoothing && focus.walkers?.length === 2 ? focus.walkers : null;
    const continuing = signature === this.puttFrameSignature;
    if (continuing && !walkers) return;
    const projected = (walkers ?? focus.points).map(point => worldToIso(point.x, point.y, point.elevation ?? 0, this.rotation));
    if (!projected.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) return;
    const left = Math.min(...projected.map(point => point.x));
    const right = Math.max(...projected.map(point => point.x));
    const top = Math.min(...projected.map(point => point.y));
    const base = Math.max(...projected.map(point => point.y));
    const safe = { left: 28, right: width - 28, top: 66, bottom };
    // Space above each origin includes the full golfer, putter and pin. World
    // margins also bound the magnification on tiny tap-ins.
    const zoom = Math.max(this.minimumZoom(), Math.min(walkers ? .95 : 3.2,
      (safe.right - safe.left) / (right - left + 72),
      Math.max(40, safe.bottom - safe.top) / (base - top + 94)));
    const center = isoToWorld((left + right) / 2 - ((safe.left + safe.right) / 2 - width / 2) / zoom,
      (top + base - 42) / 2 - ((safe.top + safe.bottom) / 2 - height / 2) / zoom, this.rotation);
    if (continuing && walkers) {
      const target = this.clampCenter(center.x, center.y, zoom);
      this.camera.tcx = target.x;
      this.camera.tcy = target.y;
      this.camera.tzoom = zoom;
      return;
    }
    this.puttReturn ??= { center: { x: this.camera.tcx, y: this.camera.tcy }, zoom: this.camera.tzoom };
    this.puttFrameSignature = signature;
    this.edgePointer = null;
    this.setFrame({ center, zoom }, !this.config.cameraSmoothing, true);
  }

  private endPuttCloseUp(): void {
    const restore = this.puttReturn;
    this.puttReturn = null;
    this.puttFrameSignature = null;
    if (restore) this.setFrame(restore, true, false);
  }

  private cancelPuttCloseUp(): void {
    if (!this.puttReturn) return;
    this.puttCloseUpCanceled = true;
    this.puttReturn = null;
    this.puttFrameSignature = null;
    this.camera.tcx = this.camera.cx;
    this.camera.tcy = this.camera.cy;
    this.camera.tzoom = this.camera.zoom;
    this.config.onPuttCloseUpCanceled?.();
  }

  fitWholeCourse(snap: boolean): void {
    this.cancelOpeningFollow();
    this.cancelGolferFollow();
    const frame = this.config.deriveFrame("overview", this.viewport(), this.rotation);
    if (!frame) return;
    this.responsiveFitBounds = undefined;
    this.setFrame(frame, snap, false);
  }

  fitDefaultView(snap: boolean): void {
    if (this.config.showGridOverlays) {
      this.fitWholeCourse(snap);
      return;
    }
    const frame = this.config.deriveFrame("normal", this.viewport(), this.rotation);
    if (!frame) return;
    this.setFrame(frame, snap, true);
  }

  setZoomForTest(zoom: number): void {
    const next = Math.max(this.minimumZoom(), Math.min(MAX_ZOOM, zoom));
    this.camera.zoom = this.camera.tzoom = next;
    this.applyCamera();
  }

  focusTileForTest(x: number, y: number, zoom: number): void {
    const next = Math.max(this.minimumZoom(), Math.min(MAX_ZOOM, zoom));
    this.camera.cx = this.camera.tcx = x;
    this.camera.cy = this.camera.tcy = y;
    this.camera.zoom = this.camera.tzoom = next;
    this.camera.initialized = true;
    this.applyCamera();
  }

  viewport(): { width: number; height: number } {
    return { width: this.ports.app.screen.width, height: this.ports.app.screen.height };
  }

  cameraTransform() {
    const world = this.ports.world;
    return {
      world: {
        position: { x: world.position.x, y: world.position.y },
        pivot: { x: world.pivot.x, y: world.pivot.y },
        scale: { x: world.scale.x, y: world.scale.y },
      },
      camera: {
        center: { x: this.camera.cx, y: this.camera.cy },
        targetCenter: { x: this.camera.tcx, y: this.camera.tcy },
        zoom: this.camera.zoom,
        targetZoom: this.camera.tzoom,
      },
    };
  }

  cameraSnapshot(): Readonly<CameraValues> {
    return { ...this.camera };
  }

  clampTarget(point: Point, zoom = this.camera.tzoom): Point {
    return this.clampCenter(point.x, point.y, zoom);
  }

  applyCameraNow(): void {
    this.applyCamera();
  }

  editorPresentation(): ViewportEditorPresentation {
    return {
      terrainPreview: this.terrainPreview,
      fineGreenPreview: this.fineGreenPreview,
      splineDraft: this.splineDraft.map((point) => ({ ...point })),
      splineHover: this.splineHover ? { ...this.splineHover } : null,
      selectedFeatureId: this.selectedFeatureId,
      selectedNode: this.selectedNode,
      surfaceDraft: this.surfaceDraft,
    };
  }

  terrainStrokePointerCell(): Point | null {
    return this.terrainStrokePointerDownCell ? { ...this.terrainStrokePointerDownCell } : null;
  }

  resetTerrainStrokePointerCell(): void {
    this.terrainStrokePointerDownCell = null;
  }

  rotationSnapshot(): IsoRotation {
    return this.rotation;
  }

  screenToIsoPlane(globalX: number, globalY: number): Point | null {
    const world = this.ports.world;
    if (world.scale.x <= 0 || world.scale.y <= 0) return null;
    return {
      x: (globalX - world.position.x) / world.scale.x + world.pivot.x,
      y: (globalY - world.position.y) / world.scale.y + world.pivot.y,
    };
  }

  screenToTile(globalX: number, globalY: number): { x: number; y: number } | null {
    const iso = this.screenToIsoPlane(globalX, globalY);
    if (!iso) return null;
    const course = this.config.course;
    for (let elevation = ELEVATION_MAX; elevation >= 0; elevation--) {
      const tile = isoToTile(iso.x, iso.y + elevation * ELEVATION_STEP_PX, this.rotation);
      if (tile.x < 0 || tile.y < 0 || tile.x >= course.width || tile.y >= course.height) continue;
      if (getElevation(course, tile.x, tile.y) === elevation) return tile;
    }
    return null;
  }

  screenToWorldPoint(globalX: number, globalY: number): Point | null {
    const iso = this.screenToIsoPlane(globalX, globalY);
    const tile = this.screenToTile(globalX, globalY);
    if (!iso || !tile) return null;
    const course = this.config.course;
    const elevation = getElevation(course, tile.x, tile.y);
    const point = isoToWorld(iso.x, iso.y + elevation * ELEVATION_STEP_PX, this.rotation);
    return {
      x: Math.max(0, Math.min(course.width - 1e-6, point.x)),
      y: Math.max(0, Math.min(course.height - 1e-6, point.y)),
    };
  }

  worldPointToScreen(wx: number, wy: number, elevation = 0): Point {
    const world = this.ports.world;
    const point = worldToIso(wx, wy, elevation, this.rotation);
    return {
      x: world.position.x + (point.x - world.pivot.x) * world.scale.x,
      y: world.position.y + (point.y - world.pivot.y) * world.scale.y,
    };
  }

  reconcileCulling(): void {
    const terrain = this.ports.terrain();
    if (!terrain) return;
    const world = this.ports.world;
    terrain.cull({
      rotation: world.rotation,
      pivotX: world.pivot.x,
      pivotY: world.pivot.y,
      scale: world.scale.x,
      screenWidth: this.ports.app.screen.width,
      screenHeight: this.ports.app.screen.height,
      graphicsQuality: this.config.graphicsQuality,
      resolutionScale: this.config.resolutionScale,
    });
    this.counters.culls++;
  }

  snapshot(): ViewportInputState {
    return {
      attached: !this.destroyed,
      viewport: this.viewport(),
      camera: {
        center: { x: this.camera.cx, y: this.camera.cy },
        targetCenter: { x: this.camera.tcx, y: this.camera.tcy },
        zoom: this.camera.zoom,
        targetZoom: this.camera.tzoom,
        initialized: this.camera.initialized,
      },
      rotation: { committed: this.rotation, tweening: this.rotationTween !== null, screenRadians: this.ports.world.rotation },
      flyover: {
        active: this.flyover !== null,
        progress: this.flyover ? (this.now() - this.flyover.t0) / FLYOVER_DURATION_MS : null,
        openingFollow: this.openingSaved !== null,
        saved: this.flyover ? { ...this.flyover.saved } : null,
      },
      input: {
        heldPanActions: [...this.keys].sort(),
        panning: this.pan !== null,
        panPointerId: this.pan?.pointerId ?? null,
        edgePointer: this.edgePointer ? { ...this.edgePointer } : null,
        gestureScale: this.gestureScale,
        editorGesture: this.terrainStroke ? "terrain" : this.fineGreenStroke ? "fine-green" : this.surfaceDrag ? "surface" : this.splineDraft.length ? "spline" : null,
        hover: this.hover ? { ...this.hover } : null,
      },
      counters: { ...this.counters },
      terrain: this.ports.terrain()?.diagnostics() ?? null,
    };
  }

  tick(dtMs: number, at = this.now()): void {
    if (this.destroyed) return;
    if (this.pendingPracticeFrame && at >= this.pendingPracticeFrame.after) {
      const { points } = this.pendingPracticeFrame;
      this.pendingPracticeFrame = null;
      this.framePractice(points);
    }
    const camera = this.camera;
    const world = this.ports.world;
    let moved = false;
    let rotationCommitted = false;
    if (this.flyover) {
      const progress = (at - this.flyover.t0) / FLYOVER_DURATION_MS;
      if (progress >= 1.08) this.endFlyover();
      else {
        const sample = sampleFlyover(this.flyover.keys, progress);
        const center = this.clampCenter(sample.x, sample.y, sample.zoom);
        camera.tcx = center.x;
        camera.tcy = center.y;
        camera.tzoom = Math.max(this.minimumZoom(), Math.min(MAX_ZOOM, sample.zoom));
        moved = true;
      }
    }
    if (!this.flyover && this.config.openingFollow && this.config.openingFocus && !this.rotationTween) {
      if (!this.openingSaved) this.openingSaved = { cx: camera.tcx, cy: camera.tcy, zoom: camera.tzoom };
      // The whole-hole fit can shrink a ball to two pixels on a phone.
      let focus = this.config.openingFocus;
      if (this.config.openingWatch || this.watchId != null) {
        const pair = this.config.openingPair;
        const fit = Math.max(this.openingSaved.zoom, this.minimumZoom());
        camera.tzoom = fit;
        if (pair && fit < 1.35 && this.config.cameraSmoothing && this.viewport().width <= 560 && pairAtGreen(pair)) {
          // The whole exchange fits around the cup. Chasing a short roll
          // can push the waiting player off the opposite edge of a phone.
          camera.tzoom = 1.35;
          // Center the tile horizontally without changing its vertical framing.
          const offset = this.rotation === 90 || this.rotation === 270 ? .5 : 0;
          focus = { x: pair.pin.x + offset, y: pair.pin.y + offset };
        }
      }
      const center = this.clampCenter(focus.x, focus.y);
      camera.tcx = center.x;
      camera.tcy = center.y;
      moved = true;
    }
    if (!this.flyover && this.keys.size > 0 && !this.rotationTween) {
      let dx = 0;
      let dy = 0;
      if (this.keys.has("panLeft")) dx--;
      if (this.keys.has("panRight")) dx++;
      if (this.keys.has("panUp")) dy--;
      if (this.keys.has("panDown")) dy++;
      moved = this.panByScreenDelta(dx, dy, dtMs, 1) || moved;
    }
    if (!this.flyover && this.config.edgeScroll && this.edgePointer && !this.rotationTween) {
      // On a small planting canvas, a 28px band pans under a stationary
      // preview a full tile before the pointer reaches the edge.
      const placing = this.config.editor.mode === "OBSTACLE" || this.config.editor.mode === "DECOR";
      const margin = placing ? Math.min(28, this.ports.element.clientWidth * .02) : 28;
      const dx = this.edgePointer.x < margin ? -1 : this.edgePointer.x > this.ports.element.clientWidth - margin ? 1 : 0;
      const dy = this.edgePointer.y < margin ? -1 : this.edgePointer.y > this.ports.element.clientHeight - margin ? 1 : 0;
      moved = this.panByScreenDelta(dx, dy, dtMs, this.config.edgeScrollSpeed) || moved;
    }
    const followingGolfer = this.liveFollowFocus && !this.golferFollowCanceled
      && this.config.followGolferId != null && !this.flyover && !this.config.cameraState && !this.config.openingWatch;
    // A slower follow settles footsteps and direction changes without making
    // manual navigation feel heavy. The ball guard below bounds shot lag.
    // A drive crosses the viewport much faster than a walking golfer. Start
    // following early enough to avoid a last-frame jump at the viewport edge.
    const responseMs = followingGolfer ? (this.liveFollowFocus?.leading ? 84 : 150) : 90;
    const smoothing = this.config.cameraSmoothing ? 1 - Math.exp(-dtMs / responseMs) : 1;
    const snap = (from: number, to: number) => Math.abs(from - to) < 1e-4 ? to : from + (to - from) * smoothing;
    const nextX = snap(camera.cx, camera.tcx);
    const nextY = snap(camera.cy, camera.tcy);
    const nextZoom = snap(camera.zoom, camera.tzoom);
    const cameraChanged = nextX !== camera.cx || nextY !== camera.cy || nextZoom !== camera.zoom;
    if (cameraChanged) {
      camera.cx = nextX;
      camera.cy = nextY;
      camera.zoom = nextZoom;
      moved = true;
    }
    if (followingGolfer && this.liveFollowFocus?.movingBall) {
      const { point, elevation } = this.liveFollowFocus;
      const focus = worldToIso(point.x, point.y, elevation, this.rotation);
      const center = worldToIso(camera.cx, camera.cy, 0, this.rotation);
      const { width, height } = this.viewport();
      const safe = this.followQuietBounds(0.12);
      const screenX = width / 2 + (focus.x - center.x) * camera.zoom;
      const screenY = height / 2 + (focus.y - center.y) * camera.zoom;
      const visibleX = Math.max(safe.left, Math.min(safe.right, screenX));
      const visibleY = Math.max(safe.top, Math.min(safe.bottom, screenY));
      if (screenX !== visibleX || screenY !== visibleY) {
        // Fast time scales may move a shot farther than the easing can catch
        // in one frame. Correct only enough to retain the visible ball.
        const visibleCenter = isoToWorld(
          focus.x - (visibleX - width / 2) / camera.zoom,
          focus.y - (visibleY - height / 2) / camera.zoom,
          this.rotation,
        );
        const next = this.clampCenter(visibleCenter.x, visibleCenter.y, camera.zoom);
        camera.cx = next.x;
        camera.cy = next.y;
        moved = true;
      }
    }
    if (this.rotationTween) {
      const progress = Math.min(1, (at - this.rotationTween.start) / ROTATE_TWEEN_MS);
      const ease = progress * progress * (3 - 2 * progress);
      world.rotation = this.rotationTween.toDeg * ease * Math.PI / 180;
      if (progress >= 1) {
        const next = this.rotationTween.next;
        this.rotationTween = null;
        world.rotation = 0;
        this.rotation = next;
        this.config.onRotationCommit(next);
        rotationCommitted = true;
      }
      moved = true;
    }
    if (moved) {
      this.applyCamera();
      this.invalidateOverlay();
      // Publish the last frame even if no further movement will trigger the
      // next ambient report. The minimap and text view share this snapshot.
      const settled = this.config.cameraSmoothing && cameraChanged && camera.cx === camera.tcx && camera.cy === camera.tcy && camera.zoom === camera.tzoom;
      if (rotationCommitted || settled) this.reportView();
      if (at - this.lastAmbientReportAt >= 250) {
        this.lastAmbientReportAt = at;
        this.reportCameraCenter(camera.tcx, camera.tcy);
        if (!rotationCommitted && !settled) this.reportView();
      }
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const { element, app } = this.ports;
    element.removeEventListener("wheel", this.handleWheel);
    element.removeEventListener("gesturestart", this.handleGestureStart);
    element.removeEventListener("gesturechange", this.handleGestureChange);
    element.removeEventListener("gestureend", this.handleGestureEnd);
    element.removeEventListener("pointerdown", this.handlePointerDown);
    element.removeEventListener("pointermove", this.handlePointerMove);
    element.removeEventListener("pointerup", this.handlePointerUp);
    element.removeEventListener("pointercancel", this.handlePointerUp);
    element.removeEventListener("pointerleave", this.handlePointerLeave);
    element.removeEventListener("contextmenu", this.handleContextMenu);
    element.removeEventListener("pointerdown", this.handleEditorPointerDown, true);
    element.removeEventListener("pointermove", this.handleEditorPointerMove, true);
    element.removeEventListener("pointerup", this.handleEditorPointerUp, true);
    element.removeEventListener("pointercancel", this.handleEditorPointerCancel, true);
    window.removeEventListener("keydown", this.handleKeyDown, true);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.handleBlur);
    app.stage.off("pointerdown", this.handleStagePointerDown);
    app.stage.off("pointermove", this.handleStagePointerMove);
    app.stage.off("pointercancel", this.handleStagePointerCancel);
    app.ticker.remove(this.tickFromTicker);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.keys.clear();
    this.pan = null;
    this.edgePointer = null;
    this.cancelEditorGesture();
  }

  private now(): number {
    return this.ports.now?.() ?? performance.now();
  }

  private viewportFitZoom(): number {
    const course = this.config.course;
    return fitViewportZoomForTileBounds(0, 0, course.width - 1, course.height - 1, this.ports.app.screen.width, this.ports.app.screen.height, this.rotation);
  }

  private minimumZoom(): number {
    return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.viewportFitZoom() * 0.62));
  }

  private clampCenter(x: number, y: number, zoom = this.camera.tzoom): Point {
    const { course } = this.config;
    if (zoom <= 0) return clampScenicCameraCenter({ x, y }, course.width, course.height, SCENIC_CAMERA_MARGIN_TILES, SCENIC_CAMERA_MARGIN_TILES);
    const centerIso = worldToIso(0, 0, 0, this.rotation);
    const halfWidth = this.ports.app.screen.width / (2 * zoom);
    const halfHeight = this.ports.app.screen.height / (2 * zoom);
    const corners = [
      isoToWorld(centerIso.x - halfWidth, centerIso.y - halfHeight, this.rotation),
      isoToWorld(centerIso.x + halfWidth, centerIso.y - halfHeight, this.rotation),
      isoToWorld(centerIso.x + halfWidth, centerIso.y + halfHeight, this.rotation),
      isoToWorld(centerIso.x - halfWidth, centerIso.y + halfHeight, this.rotation),
    ];
    return clampScenicCameraCenter(
      { x, y }, course.width, course.height,
      Math.max(...corners.map((point) => Math.abs(point.x))) * 0.72,
      Math.max(...corners.map((point) => Math.abs(point.y))) * 0.72,
    );
  }

  private setFrame(frame: ViewportInputFrame, snap: boolean, clamp: boolean): void {
    const zoom = clamp ? Math.min(MAX_ZOOM, Math.max(this.minimumZoom(), frame.zoom)) : frame.zoom;
    const center = clamp ? this.clampCenter(frame.center.x, frame.center.y, zoom) : frame.center;
    this.camera.tcx = center.x;
    this.camera.tcy = center.y;
    this.camera.tzoom = zoom;
    if (snap) {
      this.camera.cx = center.x;
      this.camera.cy = center.y;
      this.camera.zoom = zoom;
    }
    this.applyCamera();
    this.reportCameraCenter(center.x, center.y);
    if (snap) this.reportView();
  }

  private applyCamera(): void {
    const world = this.ports.world;
    const centerIso = worldToIso(this.camera.cx, this.camera.cy, 0, this.rotation);
    world.pivot.set(centerIso.x, centerIso.y);
    world.position.set(this.ports.app.screen.width / 2, this.ports.app.screen.height / 2);
    world.scale.set(this.camera.zoom);
    this.counters.appliedTransforms++;
    this.reconcileCulling();
  }

  private invalidateOverlay(): void {
    this.ports.overlay()?.invalidate();
    this.counters.overlayInvalidations++;
  }

  private reportCameraCenter(x: number, y: number): Point | undefined {
    const onCameraCenter = this.config.onCameraCenter;
    if (onCameraCenter === this.lastReportedCenterSubscriber
      && x === this.lastReportedCenterX && y === this.lastReportedCenterY) return;
    this.lastReportedCenterSubscriber = onCameraCenter;
    if (!onCameraCenter) return;
    this.lastReportedCenterX = x;
    this.lastReportedCenterY = y;
    const center = { x, y };
    onCameraCenter(center);
    return center;
  }

  private reportCamera(): void {
    this.responsiveFitBounds = undefined;
    const { tcx: x, tcy: y } = this.camera;
    const center = this.reportCameraCenter(x, y);
    const cameraState = this.config.cameraState;
    if (cameraState && this.config.onCameraUpdate) {
      const reported = { ...cameraState, center: center ?? { x, y }, zoom: this.camera.tzoom, bounds: undefined };
      this.lastReportedCameraState = reported;
      this.config.onCameraUpdate(reported);
    }
    this.counters.cameraReports++;
  }

  private reportView(): void {
    const { onViewChange, course } = this.config;
    if (!onViewChange) {
      this.lastReportedView = null;
      return;
    }
    const { cx, cy, zoom } = this.camera;
    if (zoom <= 0) return;
    const rotation = this.rotation;
    const { width: screenWidth, height: screenHeight } = this.ports.app.screen;
    const { width: courseWidth, height: courseHeight } = course;
    const previous = this.lastReportedView;
    if (previous?.subscriber === onViewChange
      && previous.cx === cx && previous.cy === cy && previous.zoom === zoom
      && previous.rotation === rotation
      && previous.screenWidth === screenWidth && previous.screenHeight === screenHeight
      && previous.courseWidth === courseWidth && previous.courseHeight === courseHeight) return;

    const centerIso = worldToIso(cx, cy, 0, rotation);
    const halfWidth = screenWidth / (2 * zoom);
    const halfHeight = screenHeight / (2 * zoom);
    const corners = [
      isoToWorld(centerIso.x - halfWidth, centerIso.y - halfHeight, rotation),
      isoToWorld(centerIso.x + halfWidth, centerIso.y - halfHeight, rotation),
      isoToWorld(centerIso.x + halfWidth, centerIso.y + halfHeight, rotation),
      isoToWorld(centerIso.x - halfWidth, centerIso.y + halfHeight, rotation),
    ];
    this.lastReportedView = { subscriber: onViewChange, cx, cy, zoom, rotation, screenWidth, screenHeight, courseWidth, courseHeight };
    onViewChange({
      center: { x: cx, y: cy },
      viewport: { width: screenWidth, height: screenHeight },
      zoom,
      rotation,
      bounds: {
        minX: Math.max(0, Math.min(...corners.map((point) => point.x))),
        minY: Math.max(0, Math.min(...corners.map((point) => point.y))),
        maxX: Math.min(courseWidth - 1, Math.max(...corners.map((point) => point.x))),
        maxY: Math.min(courseHeight - 1, Math.max(...corners.map((point) => point.y))),
      },
    });
    this.counters.viewReports++;
  }

  private applyExternalCamera(cameraState: CameraState | null | undefined): void {
    if (!this.camera.initialized || this.lastCameraState === cameraState) return;
    const previousCameraState = this.lastCameraState;
    this.lastCameraState = cameraState;
    this.responsiveFitBounds = cameraState?.refitOnResize ? cameraState.bounds : undefined;
    if (!cameraState) {
      // An absent camera only restores the default when leaving an actual one.
      if (previousCameraState) this.fitDefaultView(false);
      return;
    }
    if (this.lastReportedCameraState === cameraState) return;
    this.camera.tcx = cameraState.center.x;
    this.camera.tcy = cameraState.center.y;
    if (cameraState.bounds) {
      this.camera.tzoom = this.fitBoundsZoom(cameraState.bounds);
    } else if (Number.isFinite(cameraState.zoom)) {
      this.camera.tzoom = Math.max(this.minimumZoom(), Math.min(MAX_ZOOM, cameraState.zoom));
    }
  }

  private fitBoundsZoom({ minX, minY, maxX, maxY }: BoundingBox): number {
    const { width, height } = this.viewport();
    return fitViewportZoomForTileBounds(minX, minY, maxX, maxY, width, height, this.rotation);
  }

  private panByScreenDelta(dx: number, dy: number, dtMs: number, speed: number): boolean {
    if (!dx && !dy) return false;
    this.responsiveFitBounds = undefined;
    this.cancelGolferFollow();
    const step = KEY_PAN_SPEED * speed * dtMs / 1000 / this.camera.zoom;
    const centerIso = worldToIso(this.camera.tcx, this.camera.tcy, 0, this.rotation);
    const tile = isoToWorld(centerIso.x + dx * step, centerIso.y + dy * step, this.rotation);
    const center = this.clampCenter(tile.x, tile.y);
    this.camera.tcx = center.x;
    this.camera.tcy = center.y;
    return true;
  }

  private resize = (): void => {
    if (this.pendingPracticeFrame) this.pendingPracticeFrame.after = this.now() + 120;
    const width = Math.max(this.ports.element.clientWidth || 100, 100);
    const height = Math.max(this.ports.element.clientHeight || 100, 100);
    this.ports.app.renderer.resize(width, height);
    this.ports.app.stage.hitArea = this.ports.app.screen;
    const minimum = this.minimumZoom();
    if (this.responsiveFitBounds && !this.watchReturn && !this.flyover && !this.pan) {
      this.camera.tzoom = this.fitBoundsZoom(this.responsiveFitBounds);
    }
    this.camera.tzoom = Math.max(minimum, this.camera.tzoom);
    this.camera.zoom = Math.max(minimum, this.camera.zoom);
    const center = this.clampCenter(this.camera.tcx, this.camera.tcy, this.camera.tzoom);
    this.camera.tcx = center.x;
    this.camera.tcy = center.y;
    this.applyCamera();
    if (this.watchReturn && !this.openingSaved) this.frameWatch();
  };

  /** Fit the retained visit above the playback strip, including its wrapped phone controls. */
  private frameWatch(): void {
    const watch = this.config.openingWatch;
    if (watch?.points.length) this.framePoints(watch.points);
  }

  private framePoints(points: readonly Point[]) {
    const { width, height } = this.viewport();
    const projected = points.map(({ x, y }) => worldToIso(x + .5, y + .5,
      getElevation(this.config.course, Math.floor(x), Math.floor(y)), this.rotation));
    const left = Math.min(...projected.map(p => p.x)), right = Math.max(...projected.map(p => p.x));
    const top = Math.min(...projected.map(p => p.y)), bottom = Math.max(...projected.map(p => p.y));
    const strip = width <= 560 ? 152 : width < 920 ? 110 : 80;
    const zoom = Math.min(1.95, Math.max(80, width - 132) / Math.max(1, right - left),
      Math.max(70, height - strip - 148) / Math.max(1, bottom - top));
    const center = isoToWorld((left + right) / 2, (top + bottom) / 2 + (strip / 2 - 14) / zoom, this.rotation);
    this.setFrame({ center, zoom }, true, true);
  }

  private framePractice(points: readonly Point[]): void {
    const { width, height } = this.viewport();
    const visible = this.ports.practiceBounds?.() ?? { left: 0, top: 0, right: width, bottom: height };
    const inset = width <= 560 ? 10 : 24;
    const safe = { left: visible.left + inset, right: visible.right - inset,
      top: visible.top + 8, bottom: visible.bottom - 10 };
    const projected = points.map(({ x, y }) => worldToIso(x + .5, y + .5,
      this.ports.surfaceHeightAt?.(x + .5, y + .5)
        ?? getElevation(this.config.course, Math.floor(x), Math.floor(y)), this.rotation));
    // Include the standing golfer, tee deck and the whole flag above its cup.
    const left = Math.min(...projected.map(point => point.x)) - 28;
    const right = Math.max(...projected.map(point => point.x)) + 28;
    const top = Math.min(...projected.map(point => point.y)) - 54;
    const bottom = Math.max(...projected.map(point => point.y)) + 22;
    const zoom = Math.min(1.8, Math.max(40, safe.right - safe.left) / Math.max(1, right - left),
      Math.max(40, safe.bottom - safe.top) / Math.max(1, bottom - top));
    const center = isoToWorld((left + right) / 2 - ((safe.left + safe.right) / 2 - width / 2) / zoom,
      (top + bottom) / 2 - ((safe.top + safe.bottom) / 2 - height / 2) / zoom, this.rotation);
    this.setFrame({ center, zoom }, true, true);
  }

  private cancelOpeningFollow(): void {
    this.watchReturn = undefined;
    if (!this.openingSaved) return;
    this.openingSaved = null;
    this.config.onOpeningFollowCanceled?.();
  }

  private cancelGolferFollow(): void {
    this.pendingPracticeFrame = null;
    this.cancelPuttCloseUp();
    if (this.config.followGolferId == null || this.golferFollowCanceled) return;
    // Latch immediately: the live renderer may tick before React receives the
    // cancellation, and must not pull a manual pan back to the golfer.
    this.practiceReturn = null;
    this.golferFollowCanceled = true;
    this.followReturn = null;
    this.followedGolferId = null;
    this.liveFollowFocus = null;
    this.followPreferredZoom = null;
    this.followContextActive = false;
    this.camera.tcx = this.camera.cx;
    this.camera.tcy = this.camera.cy;
    this.camera.tzoom = this.camera.zoom;
    this.config.onGolferFollowCanceled?.();
  }

  private followQuietBounds(inset = 0.34): ViewportScreenRect {
    const { width, height } = this.viewport();
    let area = { left: 0, top: 0, right: width, bottom: height };
    const occlusion = this.ports.followOcclusion?.();
    if (occlusion && occlusion.right > 0 && occlusion.bottom > 0 && occlusion.left < width && occlusion.top < height) {
      // Use the largest remaining rectangle. This also handles a docked panel
      // above/below the course without assuming a fixed inspector width.
      const candidates = [
        { ...area, right: Math.max(0, Math.min(width, occlusion.left)) },
        { ...area, left: Math.max(0, Math.min(width, occlusion.right)) },
        { ...area, bottom: Math.max(0, Math.min(height, occlusion.top)) },
        { ...area, top: Math.max(0, Math.min(height, occlusion.bottom)) },
      ];
      area = candidates.reduce((best, candidate) =>
        (candidate.right - candidate.left) * (candidate.bottom - candidate.top)
          > (best.right - best.left) * (best.bottom - best.top) ? candidate : best);
    }
    // The central 32% leaves room for the full sprite/ring and avoids following
    // every footstep. Its asymmetric position keeps the subject off the panel.
    const insetX = (area.right - area.left) * inset;
    const insetY = (area.bottom - area.top) * inset;
    return { left: area.left + insetX, right: area.right - insetX,
      top: area.top + insetY, bottom: area.bottom - insetY };
  }

  private publishEditor(): void {
    this.config.editor.onPresentationChange(this.editorPresentation());
    this.invalidateOverlay();
  }

  private canvasPoint(event: PointerEvent): Point | null {
    const rect = this.ports.app.canvas.getBoundingClientRect();
    return this.screenToWorldPoint(
      (event.clientX - rect.left) * this.ports.app.screen.width / rect.width,
      (event.clientY - rect.top) * this.ports.app.screen.height / rect.height,
    );
  }

  private cancelEditorGesture(): void {
    this.terrainStroke = null;
    this.fineGreenStroke = null;
    this.surfaceDrag = null;
    this.surfaceDraft = null;
    this.terrainPreview = null;
    this.fineGreenPreview = null;
    this.publishEditor();
  }

  private extendStroke(stroke: StrokeState, point: Point): void {
    const next = resampleWorldLine(stroke.last, point);
    if (!next.length) return;
    stroke.points.push(...next);
    if (stroke.points.length > 2_048) stroke.points = stroke.points.filter((_, index) => index % 2 === 0 || index === stroke.points.length - 1);
    stroke.last = point;
  }

  private featureForId(id: string | null): SurfaceFeature | null {
    if (!id) return null;
    return this.surfaceDraft
      ?? this.config.course.surfaceIntent?.features.find((feature) => feature.id === id)
      ?? null;
  }

  private topFeatureAt(point: Point): SurfaceFeature | null {
    const index = Math.floor(point.y) * this.config.course.width + Math.floor(point.x);
    return this.config.course.surfaceIntent?.features
      .slice()
      .sort((left, right) => right.order - left.order)
      .find((feature) => feature.coverage.includes(index)) ?? null;
  }

  private selectSurface(featureId: string | null, nodeIndex: number | null = null): void {
    this.selectedFeatureId = featureId;
    this.selectedNode = nodeIndex;
  }

  private startSurfaceDrag(
    feature: SurfaceFeature,
    nodeIndex: number,
    target: "node" | "in" | "out",
    pointerId: number,
  ): void {
    this.selectSurface(feature.id, nodeIndex);
    this.surfaceDrag = { pointerId, feature, nodeIndex, target };
    this.surfaceDraft = feature;
  }

  private applyZoomInput(deltaPixels: number, clientX: number, clientY: number): void {
    const rect = this.ports.element.getBoundingClientRect();
    const target = nextWheelZoomTarget({
      camera: { cx: this.camera.tcx, cy: this.camera.tcy, zoom: this.camera.tzoom },
      cursor: { x: clientX - rect.left, y: clientY - rect.top },
      viewport: this.viewport(),
      deltaPixels,
      rotation: this.rotation,
      minZoom: this.minimumZoom(),
      maxZoom: MAX_ZOOM,
    });
    const center = this.clampCenter(target.cx, target.cy, target.zoom);
    this.camera.tcx = center.x;
    this.camera.tcy = center.y;
    this.camera.tzoom = target.zoom;
    this.invalidateOverlay();
    this.reportCamera();
  }

  private previewTouchMarker(event: PointerEvent) {
    const rect = this.ports.app.canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    const tile = x >= 0 && x < 1 && y >= 0 && y < 1
      ? this.screenToTile(x * this.ports.app.screen.width, y * this.ports.app.screen.height) : null;
    this.hover = tile;
    if (this.ports.overlay()?.setHover(tile)) this.invalidateOverlay();
    return tile;
  }

  private handleEditorPointerDown = (event: PointerEvent): void => {
    if (this.destroyed) return;
    const editor = this.config.editor;
    if (event.button !== 0 || editor.playableShotMode || this.flyover) return;
    if (editor.mode === "HOLE_WIZARD" && event.pointerType === "touch" && !this.config.openingWatch) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.isPrimary === false) return this.cancelTouchMarker();
      this.touchMarker = event.pointerId;
      this.ports.element.setPointerCapture?.(event.pointerId);
      this.previewTouchMarker(event);
      return;
    }
    const point = this.canvasPoint(event);
    if (!point) return;
    if (editor.mode === "SCULPT") {
      const x = Math.floor(point.x);
      const y = Math.floor(point.y);
      if (x < 0 || y < 0 || x >= this.config.course.width || y >= this.config.course.height
        || this.config.course.tiles[y * this.config.course.width + x] !== "green"
        || !editor.onPreviewFineGreenStroke || !editor.onCommitFineGreenStroke) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.fineGreenStroke = { pointerId: event.pointerId, points: [point], last: point };
      this.fineGreenPreview = editor.onPreviewFineGreenStroke([point]);
      this.ports.element.setPointerCapture?.(event.pointerId);
      this.publishEditor();
      return;
    }
    if (editor.mode !== "PAINT" || !editor.selectedTerrain) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (editor.terrainTool === "spline") {
      if (!editor.onPreviewTerrainStroke || !editor.onCommitTerrainStroke) return;
      if (event.detail >= 2 && this.splineDraft.length) {
        const last = this.splineDraft[this.splineDraft.length - 1];
        const points = Math.hypot(last.x - point.x, last.y - point.y) < 0.2 ? this.splineDraft : [...this.splineDraft, point];
        if (points.length >= 2) editor.onCommitTerrainStroke(points);
        this.splineDraft = [];
        this.splineHover = null;
        this.terrainPreview = null;
      } else {
        this.splineDraft = [...this.splineDraft, point];
        this.splineHover = null;
        this.terrainPreview = editor.onPreviewTerrainStroke(this.splineDraft);
      }
      this.publishEditor();
      return;
    }
    if (editor.terrainTool === "edit" && editor.onPreviewSurfaceFeatureEdit && editor.onCommitSurfaceFeatureEdit) {
      const selected = this.featureForId(this.selectedFeatureId);
      const candidate = selected ?? this.topFeatureAt(point);
      if (!candidate) {
        this.selectSurface(null);
        this.publishEditor();
        return;
      }
      const points = surfaceFeaturePoints(candidate);
      const radius = Math.max(0.18, 10 / Math.max(8, TILE_W * this.camera.zoom));
      if (selected?.id === candidate.id && this.selectedNode != null) {
        const tangents = candidate.geometry.tangents
          ?? defaultSurfaceTangents(points, candidate.geometry.kind === "region");
        const handles = tangents[this.selectedNode];
        if (handles && Math.hypot(handles.in.x - point.x, handles.in.y - point.y) <= radius) {
          this.startSurfaceDrag(candidate, this.selectedNode, "in", event.pointerId);
          this.ports.element.setPointerCapture?.(event.pointerId);
          this.publishEditor();
          return;
        }
        if (handles && Math.hypot(handles.out.x - point.x, handles.out.y - point.y) <= radius) {
          this.startSurfaceDrag(candidate, this.selectedNode, "out", event.pointerId);
          this.ports.element.setPointerCapture?.(event.pointerId);
          this.publishEditor();
          return;
        }
      }
      let nearestNode = 0;
      let nearestDistance = Number.POSITIVE_INFINITY;
      points.forEach((node, index) => {
        const distance = Math.hypot(node.x - point.x, node.y - point.y);
        if (distance < nearestDistance) { nearestNode = index; nearestDistance = distance; }
      });
      if (event.detail >= 2) {
        const segment = nearestSurfaceSegment(candidate, point);
        if (segment.distance <= Math.max(1.25, radius * 4)) {
          const edited = insertSurfaceNode(candidate, segment.index, point);
          this.selectSurface(candidate.id, segment.index + 1);
          this.terrainPreview = editor.onPreviewSurfaceFeatureEdit(edited);
          editor.onCommitSurfaceFeatureEdit(edited);
          this.terrainPreview = null;
          this.publishEditor();
          return;
        }
      }
      this.selectSurface(candidate.id, nearestNode);
      if (nearestDistance <= radius) {
        this.startSurfaceDrag(candidate, nearestNode, "node", event.pointerId);
        this.ports.element.setPointerCapture?.(event.pointerId);
      }
      this.publishEditor();
      return;
    }
    if (!editor.onPreviewTerrainStroke || !editor.onCommitTerrainStroke) return;
    this.terrainStrokePointerDownCell = { x: Math.floor(point.x), y: Math.floor(point.y) };
    this.terrainStroke = { pointerId: event.pointerId, points: [point], last: point };
    this.terrainPreview = editor.onPreviewTerrainStroke([point]);
    this.ports.element.setPointerCapture?.(event.pointerId);
    this.publishEditor();
  };

  private handleEditorPointerMove = (event: PointerEvent): void => {
    if (this.destroyed) return;
    if (this.touchMarker === event.pointerId) {
      event.stopImmediatePropagation();
      this.previewTouchMarker(event);
      return;
    }
    const point = this.canvasPoint(event);
    if (!point) return;
    const editor = this.config.editor;
    if (this.surfaceDrag?.pointerId === event.pointerId && editor.onPreviewSurfaceFeatureEdit) {
      event.preventDefault(); event.stopImmediatePropagation();
      const drag = this.surfaceDrag;
      const edited = drag.target === "node"
        ? moveSurfaceNode(drag.feature, drag.nodeIndex, point)
        : moveSurfaceHandle(drag.feature, drag.nodeIndex, drag.target, point, !event.altKey);
      this.surfaceDraft = edited;
      this.terrainPreview = editor.onPreviewSurfaceFeatureEdit(edited);
      this.publishEditor();
    } else if (this.fineGreenStroke?.pointerId === event.pointerId && editor.onPreviewFineGreenStroke) {
      event.preventDefault(); event.stopImmediatePropagation();
      this.extendStroke(this.fineGreenStroke, point);
      this.fineGreenPreview = editor.onPreviewFineGreenStroke(this.fineGreenStroke.points);
      this.publishEditor();
    } else if (this.terrainStroke?.pointerId === event.pointerId && editor.onPreviewTerrainStroke) {
      event.preventDefault(); event.stopImmediatePropagation();
      this.extendStroke(this.terrainStroke, point);
      this.terrainPreview = editor.onPreviewTerrainStroke(this.terrainStroke.points);
      this.publishEditor();
    } else if (editor.terrainTool === "spline" && this.splineDraft.length && editor.onPreviewTerrainStroke) {
      this.splineHover = point;
      this.terrainPreview = editor.onPreviewTerrainStroke([...this.splineDraft, point]);
      this.publishEditor();
    }
  };

  private handleEditorPointerUp = (event: PointerEvent): void => {
    if (this.destroyed) return;
    const editor = this.config.editor;
    if (this.touchMarker === event.pointerId) {
      this.cancelTouchMarker();
      event.stopImmediatePropagation();
      const tile = this.previewTouchMarker(event);
      if (tile && editor.mode === "HOLE_WIZARD" && !this.config.openingWatch) editor.onClickTile(tile.x, tile.y);
      return;
    }
    if (this.surfaceDrag?.pointerId === event.pointerId) {
      event.preventDefault(); event.stopImmediatePropagation();
      const point = this.canvasPoint(event);
      if (point && editor.onPreviewSurfaceFeatureEdit) {
        const drag = this.surfaceDrag;
        this.surfaceDraft = drag.target === "node"
          ? moveSurfaceNode(drag.feature, drag.nodeIndex, point)
          : moveSurfaceHandle(drag.feature, drag.nodeIndex, drag.target, point, !event.altKey);
        this.terrainPreview = editor.onPreviewSurfaceFeatureEdit(this.surfaceDraft);
      }
      if (this.surfaceDraft) editor.onCommitSurfaceFeatureEdit?.(this.surfaceDraft);
      this.surfaceDrag = null;
      this.surfaceDraft = null;
      this.terrainPreview = null;
    } else if (this.fineGreenStroke?.pointerId === event.pointerId) {
      event.preventDefault(); event.stopImmediatePropagation();
      const point = this.canvasPoint(event);
      if (point) this.extendStroke(this.fineGreenStroke, point);
      editor.onCommitFineGreenStroke?.(this.fineGreenStroke.points);
      this.fineGreenStroke = null;
      this.fineGreenPreview = null;
    } else if (this.terrainStroke?.pointerId === event.pointerId) {
      event.preventDefault(); event.stopImmediatePropagation();
      const point = this.canvasPoint(event);
      if (point) this.extendStroke(this.terrainStroke, point);
      editor.onCommitTerrainStroke?.(this.terrainStroke.points);
      this.terrainStroke = null;
      this.terrainPreview = null;
    } else return;
    if (this.ports.element.hasPointerCapture?.(event.pointerId)) this.ports.element.releasePointerCapture(event.pointerId);
    this.publishEditor();
  };

  private handleEditorPointerCancel = (event: PointerEvent): void => {
    if (this.destroyed) return;
    if (this.touchMarker === event.pointerId) this.cancelTouchMarker();
    if (this.terrainStroke?.pointerId !== event.pointerId && this.fineGreenStroke?.pointerId !== event.pointerId && this.surfaceDrag?.pointerId !== event.pointerId) return;
    event.stopImmediatePropagation();
    this.cancelEditorGesture();
  };

  private handleEditorKeyDown(event: KeyboardEvent): boolean {
    const editor = this.config.editor;
    if (event.key === "Escape") {
      const ownsEscape = Boolean(this.terrainStroke || this.fineGreenStroke || this.surfaceDrag
        || this.surfaceDraft || this.splineDraft.length
        || (editor.terrainTool === "edit" && this.selectedFeatureId));
      if (!ownsEscape) return false;
      this.cancelEditorGesture();
      if (this.splineDraft.length) {
        this.splineDraft = [];
        this.splineHover = null;
        this.terrainPreview = null;
        this.publishEditor();
      } else if (editor.terrainTool === "edit" && this.selectedFeatureId) {
        this.selectedFeatureId = null;
        this.selectedNode = null;
        this.publishEditor();
      }
      return true;
    }
    if (editor.terrainTool === "spline" && event.key === "Enter" && this.splineDraft.length >= 2) {
      event.preventDefault();
      editor.onCommitTerrainStroke?.(this.splineDraft);
      this.splineDraft = [];
      this.splineHover = null;
      this.terrainPreview = null;
      this.publishEditor();
      return true;
    }
    if (editor.terrainTool === "spline" && event.key === "Backspace" && this.splineDraft.length) {
      event.preventDefault();
      this.splineDraft = this.splineDraft.slice(0, -1);
      this.terrainPreview = this.splineDraft.length && editor.onPreviewTerrainStroke
        ? editor.onPreviewTerrainStroke(this.splineHover ? [...this.splineDraft, this.splineHover] : this.splineDraft)
        : null;
      this.publishEditor();
      return true;
    }
    if (editor.terrainTool === "edit" && (event.key === "Delete" || event.key === "Backspace")
      && this.selectedFeatureId && this.selectedNode != null) {
      const feature = this.featureForId(this.selectedFeatureId);
      const edited = feature ? deleteSurfaceNode(feature, this.selectedNode) : null;
      if (!edited) return false;
      event.preventDefault();
      const preview = editor.onPreviewSurfaceFeatureEdit?.(edited) ?? null;
      this.terrainPreview = preview;
      if (preview?.affordable) {
        editor.onCommitSurfaceFeatureEdit?.(edited);
        this.selectSurface(edited.id, Math.min(this.selectedNode, surfaceFeaturePoints(edited).length - 1));
      }
      this.terrainPreview = null;
      this.publishEditor();
      return true;
    }
    return false;
  }

  private handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (this.flyover) return this.endFlyover();
    this.cancelOpeningFollow();
    this.cancelGolferFollow();
    this.applyZoomInput(normalizeWheelDelta(event.deltaY, event.deltaMode, this.ports.app.screen.height), event.clientX, event.clientY);
  };

  private handleGestureStart = (event: Event): void => {
    event.preventDefault();
    const gesture = event as Event & { scale?: number };
    this.gestureScale = Number.isFinite(gesture.scale) && gesture.scale! > 0 ? gesture.scale! : 1;
    if (this.flyover) this.endFlyover();
    this.cancelOpeningFollow();
    this.cancelGolferFollow();
  };

  private handleGestureChange = (event: Event): void => {
    event.preventDefault();
    if (this.flyover) return this.endFlyover();
    this.cancelOpeningFollow();
    this.cancelGolferFollow();
    const gesture = event as Event & { scale?: number; clientX?: number; clientY?: number };
    const nextScale = Number.isFinite(gesture.scale) && gesture.scale! > 0 ? gesture.scale! : this.gestureScale;
    const rect = this.ports.element.getBoundingClientRect();
    this.applyZoomInput(
      gestureScaleToWheelDelta(nextScale / this.gestureScale),
      gesture.clientX ?? rect.left + rect.width / 2,
      gesture.clientY ?? rect.top + rect.height / 2,
    );
    this.gestureScale = nextScale;
  };

  private handleGestureEnd = (event: Event): void => {
    event.preventDefault();
    this.gestureScale = 1;
  };

  private handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 1 && event.button !== 2) return;
    event.preventDefault();
    if (this.flyover) return this.endFlyover();
    this.cancelOpeningFollow();
    this.cancelGolferFollow();
    this.pan = { gx: event.clientX, gy: event.clientY, cx: this.camera.cx, cy: this.camera.cy, pointerId: event.pointerId };
    this.ports.element.setPointerCapture(event.pointerId);
    this.ports.element.style.cursor = "grabbing";
  };

  private handlePointerMove = (event: PointerEvent): void => {
    const rect = this.ports.element.getBoundingClientRect();
    this.edgePointer = event.pointerType === "touch" ? null
      : { x: event.clientX - rect.left, y: event.clientY - rect.top };
    if (!this.pan) return;
    const startIso = worldToIso(this.pan.cx, this.pan.cy, 0, this.rotation);
    const tile = isoToWorld(
      startIso.x - (event.clientX - this.pan.gx) / this.camera.zoom,
      startIso.y - (event.clientY - this.pan.gy) / this.camera.zoom,
      this.rotation,
    );
    const center = this.clampCenter(tile.x, tile.y, this.camera.zoom);
    this.camera.cx = this.camera.tcx = center.x;
    this.camera.cy = this.camera.tcy = center.y;
    this.applyCamera();
    this.invalidateOverlay();
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (!this.pan || this.pan.pointerId !== event.pointerId) return;
    this.pan = null;
    if (this.ports.element.hasPointerCapture?.(event.pointerId)) this.ports.element.releasePointerCapture(event.pointerId);
    this.ports.element.style.cursor = "crosshair";
    this.reportCamera();
  };

  private handlePointerLeave = (): void => {
    this.edgePointer = null;
    this.hover = null;
    if (this.ports.overlay()?.setHover(null)) this.invalidateOverlay();
  };
  private handleContextMenu = (event: MouseEvent): void => event.preventDefault();
  private handleBlur = (): void => this.keys.clear();

  private handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (typeof target?.closest === "function" && target.closest("input, textarea, select, [contenteditable=true]")) return;
    const binding = bindingFromEvent(event);
    const panActions: BindingAction[] = ["panUp", "panDown", "panLeft", "panRight"];
    const panAction = panActions.find((action) => this.config.keybindings[action] === binding);
    if (this.flyover) {
      if (event.code === "Escape" || panAction || binding === this.config.keybindings.rotateLeft || binding === this.config.keybindings.rotateRight) {
        this.endFlyover();
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      return;
    }
    if (this.config.editor.mode === "HOLE_WIZARD" && !this.config.openingWatch
      && target === this.ports.element && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(event.key)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const { width, height } = this.ports.app.screen;
      const tile = this.hover ?? this.screenToTile(width / 2, height / 2);
      if (!tile) return;
      if (event.key === "Enter") {
        if (!event.repeat) this.config.editor.onClickTile(tile.x, tile.y);
        return;
      }
      const x = tile.x + Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
      const y = tile.y + Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
      if (x >= 0 && y >= 0 && x < this.config.course.width && y < this.config.course.height) {
        this.hover = { x, y };
        this.ports.overlay()?.setHover(this.hover);
        this.invalidateOverlay();
      }
      return;
    }
    if (this.handleEditorKeyDown(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (panAction || binding === this.config.keybindings.rotateLeft || binding === this.config.keybindings.rotateRight) {
      this.cancelOpeningFollow();
      this.cancelGolferFollow();
    }
    if (!this.config.cameraState && !event.repeat && event.code === "KeyF") {
      this.fitWholeCourse(false);
      event.preventDefault();
    } else if (panAction) {
      this.keys.add(panAction);
      event.preventDefault();
    } else if (!event.repeat && !this.rotationTween && (binding === this.config.keybindings.rotateLeft || binding === this.config.keybindings.rotateRight)) {
      const right = binding === this.config.keybindings.rotateRight;
      const next = nextRotation(this.rotation, right ? 1 : -1);
      if (!this.config.animationsEnabled) {
        this.rotation = next;
        this.applyCamera();
        this.invalidateOverlay();
        this.config.onRotationCommit(next);
        this.reportView();
      } else {
        this.rotationTween = { start: this.now(), toDeg: right ? -90 : 90, next };
      }
    }
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    for (const action of ["panUp", "panDown", "panLeft", "panRight"] as BindingAction[]) {
      if (this.config.keybindings[action].endsWith(event.code)) this.keys.delete(action);
    }
  };

  private touchMarker: number | null = null;
  private cancelTouchMarker = (): void => { this.touchMarker = null; };

  private handleStagePointerDown = (event: PIXI.FederatedPointerEvent): void => {
    if (event.button !== 0) return;
    if (this.flyover) {
      event.stopImmediatePropagation();
      this.endFlyover();
      return;
    }
    const { mode, playableShotMode } = this.config.editor;
    if (mode === "HOLE_WIZARD" && !playableShotMode && event.pointerType === "touch") {
      // Only editor markers use native touch release. Aiming still uses the stage
      // when the last design tool was a tee or pin.
      return;
    }
    this.config.onPrimaryPointer?.(event, this);
  };

  private handleStagePointerMove = (event: PIXI.FederatedPointerEvent): void => {
    // Do not display an editor quote while watching a shot or guest.
    if (this.config.openingWatch || typeof this.config.followGolferId === "string") return;
    const tile = this.screenToTile(event.global.x, event.global.y);
    this.hover = tile;
    const changed = this.ports.overlay()?.setHover(tile) ?? true;
    if (changed) {
      this.config.updateCursor?.(tile);
      this.invalidateOverlay();
    }
  };

  private handleStagePointerCancel = (event: PIXI.FederatedPointerEvent): void => {
    this.cancelTouchMarker();
    this.config.onPointerCancel?.(event);
  };
  private tickFromTicker = (ticker: { deltaMS: number }): void => this.tick(ticker.deltaMS);

  private attach(): void {
    const { element, app } = this.ports;
    element.addEventListener("wheel", this.handleWheel, { passive: false });
    element.addEventListener("gesturestart", this.handleGestureStart, { passive: false });
    element.addEventListener("gesturechange", this.handleGestureChange, { passive: false });
    element.addEventListener("gestureend", this.handleGestureEnd, { passive: false });
    element.addEventListener("pointerdown", this.handlePointerDown);
    element.addEventListener("pointermove", this.handlePointerMove);
    element.addEventListener("pointerup", this.handlePointerUp);
    element.addEventListener("pointercancel", this.handlePointerUp);
    element.addEventListener("pointerleave", this.handlePointerLeave);
    element.addEventListener("contextmenu", this.handleContextMenu);
    element.addEventListener("pointerdown", this.handleEditorPointerDown, true);
    element.addEventListener("pointermove", this.handleEditorPointerMove, true);
    element.addEventListener("pointerup", this.handleEditorPointerUp, true);
    element.addEventListener("pointercancel", this.handleEditorPointerCancel, true);
    window.addEventListener("keydown", this.handleKeyDown, true);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleBlur);
    app.stage.on("pointerdown", this.handleStagePointerDown);
    app.stage.on("pointermove", this.handleStagePointerMove);
    app.stage.on("pointercancel", this.handleStagePointerCancel);
    app.ticker.add(this.tickFromTicker);
    const Observer = this.ports.resizeObserver ?? globalThis.ResizeObserver;
    if (Observer) {
      this.resizeObserver = new Observer(this.resize);
      this.resizeObserver.observe(element);
    }
  }
}
