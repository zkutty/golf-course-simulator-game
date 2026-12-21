import { greenAddressRenderPoint, greenMotionRenderPoint, greenRenderElevation, greenShotRenderPoint } from "../../../game/render/greenShotAlignment";
import { ballCover, drawBall } from "./ballCover";
import { drawReliefSpot } from "./reliefSpot";
import { flagBounds, greenLabel, silhouette, type Box } from "./greenLayout";
import { createPracticeNeighborScene, type PracticeInput, type NeighborFrame } from "./practiceNeighborScene";
import { passingPair, practicePath } from "../practicePassers";
import { practiceResponse } from "../practiceConversation";
import type { GreenTreeHighlight } from "../../greenTreeReviewModel";
import { playerPuttReaction } from "../../../game/playerPro/playerPuttReaction";
import { practiceWatcherExit } from "../practiceWatcher";
import { playerGreenStage } from "../playerPuttCloseUp";
import { GOLFER_CONTACT_SHADOW } from "../../../game/render/golferGrounding";
import { fairwayPose, waitingFairwayPair } from "../../../game/playerPro/fairwayWalk";
import { playerWalkSample } from "../../../game/playerPro/playerWalkRoute";
export { playerWalkSample };
import { createTreeReviewScene } from "./treeReviewScene";
import { reboundHeightPx } from "../../../game/render/ballFlight";
import { createPlacementScene } from "./placementScene";
import type { PlacementContext, PlacementReceipt } from "../../../game/render/placementFeedback";
import { treeBeds } from "../../../game/geometry/treeFootprint";
import { destroySceneSubtree } from "../../../game/render/destroySceneSubtree";
import * as PIXI from "pixi.js";
import { TERRAIN_PALETTES, terrainPattern } from "../../../accessibility/terrainPalettes";
import type { ColorVisionMode } from "../../../game/onboarding/profile";
import { effectiveTerrainForPaintPreview } from "../../../game/conditions/surfaceCare";
import { getBiomeDefinition } from "../../../game/models/biomes";
import { buildingAtTile, buildingTiles } from "../../../game/models/buildings";
import { decorationAtTile, decorationTiles, normalizedDecoration } from "../../../game/models/decorations";
import type { TerrainStrokePreview } from "../../../game/models/terrainStroke";
import type {
  ConcessionType,
  Course,
  DecorationKind,
  DecorationRotation,
  Hole,
  Point,
  Terrain,
} from "../../../game/models/types";
import type { SeasonalVisualState } from "../../../game/presentation/seasonalVisualState";
import { classifyBunkerVisualType } from "../../../game/render/bunkerShapes";
import { ballTerrainAt, bunkerContactRings, bunkerDepthAtWorld } from "../../../game/render/bunkerContact";
import { ELEVATION_STEP_PX, TILE_H, TILE_W, worldToIso, type IsoRotation } from "../../../game/render/iso";
import { ELEVATION_STEP_YARDS, sampleAuthoritativeFlightGeometry } from "../../../game/rules/obstacleCollision";
import { isValidRetainedShotMotionV1, sampleRetainedShotMotion } from "../../../game/rules/shotMotion";
import { PLAYER_SHOT_CONTACT_FRACTION, type PlayerShotPlaybackFrame } from "../../../game/playerPro/shotPlayback";
import type { PlayerShotPreview } from "../../../game/playerPro/playerPro";
import type { PlayerRoundCourseSnapshot } from "../../../game/models/playerProTypes";
import { createGreenRolloutSurfaceSampler } from "../../../game/greens/greenRollout";
import { GOLFER_DISPLAY_W, GOLFER_FEET_Y, GOLFER_FRAME_H, GOLFER_FRAME_W, PUTT_CONTACT_FRAME, SWING_CONTACT_FRAME, WALK_STRIDES_PER_TILE, facingOctant, golferFrameName, golferPose } from "../../../game/render/golferSprites";
import { getGolferFrame, golfersAtlasReady } from "../../../render/atlas";
import { buildLandscapeComponents, sampleVisualHeight, type VisualHeightfield } from "../../../game/render/landscapeGeometry";
import { parklandFairwayPreview } from "../../../game/render/parklandFairwayPreview";
import { PerfWindow } from "../../../game/render/perfStats";
import { seasonalTerrainTreatment } from "../../../game/render/seasonalTerrainPresentation";
import type { RenderSnapshot } from "../RenderSnapshot";
import type { RenderSceneSystem } from "../SceneSystemHost";

const PENALTY_COLOR = 0xc84a37;

const TERRAIN_COLORS: Record<Terrain, number> = {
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

export interface TerrainPreviewRenderDiagnostics {
  revision: number;
  previewKind: TerrainStrokePreview["previewKind"];
  selectedTerrain: Terrain | null;
  materials: Terrain[];
  colors: Partial<Record<Terrain, number>>;
  fairwayCurve?: {
    changedCells: number;
    acceptedCells: number;
    excludedCells: number;
    affordable: boolean;
    edgeSamples: number;
    hover: boolean;
  };
}

export interface OverlayTickInput {
  readonly hideEditorHover?: boolean;
  readonly practice?: PracticeInput;
  readonly viewportSize?: { width: number; height: number };
  reviewedTree?: GreenTreeHighlight | null;
  firstFairway?: boolean;
  placement?: PlacementContext;
  paintHover?: { tile: Point; preview: TerrainStrokePreview } | null;
  placed?: PlacementReceipt | null;
  animationsEnabled?: boolean;
  readonly wizardStep: "TEE" | "GREEN" | "CONFIRM" | "MOVE_TEE" | "MOVE_GREEN";
  readonly holes: readonly Hole[];
  readonly activeHoleIndex: number;
  readonly draftTee: Point | null;
  readonly worldPointToScreen: (x: number, y: number, elevation?: number) => { x: number; y: number };
  readonly course: Course;
  readonly effectiveTiles: readonly Terrain[];
  readonly visualHeightfield?: VisualHeightfield;
  readonly rotation: IsoRotation;
  readonly surfaceHeightAt: RenderSnapshot["surfaceHeightAt"];
  readonly editorMode: "PAINT" | "HOLE_WIZARD" | "OBSTACLE" | "SCULPT" | "BUILDING" | "DECOR";
  readonly selectedTerrain?: Terrain;
  readonly terrainStrokePreview: TerrainStrokePreview | null;
  readonly colorVision: ColorVisionMode;
  readonly graphicsQuality: "high" | "medium" | "low";
  readonly seasonalVisualState?: SeasonalVisualState;
  readonly reducedMotion?: boolean;
  readonly sculptRadius?: number;
  readonly selectedBuildingType: ConcessionType;
  readonly selectedDecorationKind?: DecorationKind;
  readonly decorationAction: "place" | "rotate" | "remove";
  readonly decorationRotation?: DecorationRotation;
  readonly decorationSpan?: number;
  readonly playerShotPlayback?: PlayerShotPlaybackFrame | null;
  readonly previewZoom?: number;
  readonly playerShotPreview?: PlayerShotPreview | null;
}

export interface PlayerShotRenderDiagnostics {
  shotId: string;
  progress: number;
  motionProgress: number;
  phase: string;
  point: Point;
  heightYards: number;
  ball: Point;
  shadow: Point;
  golferFrame: string | null;
  golferPoint?: Point;
  passers?: Point[];
  neighbors?: NeighborFrame[];
  response?: string;
  relief?: Point;
  watcher?: { point: Point; frame: string; walking: boolean };
  outcome?: NonNullable<PlayerShotPlaybackFrame["outcome"]>["kind"];
}

export function playerShotGolferPose(frame: PlayerShotPlaybackFrame, club: string, direction: Point, rotation: IsoRotation) {
  const contactFrame = club === "Putter" ? PUTT_CONTACT_FRAME : SWING_CONTACT_FRAME;
  const atContact = !frame.addressing && frame.motionProgress < .03;
  const segment = frame.addressing || atContact ? "pause" : "flight";
  const progress = frame.addressing ? (frame.strokeProgress ?? frame.progress) / PLAYER_SHOT_CONTACT_FRACTION * contactFrame / (contactFrame + 1) * .999999
    : atContact ? 1 : frame.motionProgress;
  return golferPose({ segKind: segment, segT: progress, shot: club === "Putter" ? "putt" : "swing",
    facingOct: facingOctant(direction.x, direction.y, rotation), walkPhase: 0, timeSec: 0, reaction: null });
}

export interface PerfHudFrameDiagnostics {
  readonly golfers: number;
  readonly bubbles: number;
  readonly ripples: number;
  readonly impacts: number;
  readonly ambientObjects: number;
  readonly chunksVisible: number;
  readonly chunksTotal: number;
  readonly objects: number;
}

/** Frozen-surface iso coordinates shared by the guide and its screen readout. */
export interface PlayerShotLandingProjection {
  landing: Point;
  from: Point;
  rollEnd: Point | null;
  flight: readonly Point[];
  groundFlight: readonly Point[];
  groundPath: readonly Point[];
}

export interface OverlaysDiagnosticsSceneSystem extends RenderSceneSystem {
  readonly id: "overlaysDiagnostics";
  invalidate(): void;
  setHover(tile: Point | null): boolean;
  tick(input: OverlayTickInput): void;
  beginFrame(nowMs: number): void;
  markPerf(name: string): void;
  finishFrame(nowMs: number, dtMs: number, diagnostics: () => PerfHudFrameDiagnostics): void;
  terrainPreview(): TerrainPreviewRenderDiagnostics | null;
  practiceBounds(): readonly Box[];
  tendedHoleId(): string | undefined;
  playerShotPlayback(): PlayerShotRenderDiagnostics | null;
  playerShotLanding(): PlayerShotLandingProjection | null;
}

export interface OverlaysDiagnosticsLayers {
  readonly terrainDecals: PIXI.Container;
  readonly fx: PIXI.Container;
  readonly screenOverlay: PIXI.Container;
}

export interface OverlaysDiagnosticsDependencies {
  readonly createContainer?: () => PIXI.Container;
  readonly createGraphics?: () => PIXI.Graphics;
  readonly createText?: (options: PIXI.TextOptions) => PIXI.Text;
  readonly readPerfEnabled?: () => boolean;
  readonly now?: () => number;
  readonly publishPerf?: (diagnostics: object) => void;
  readonly createSprite?: () => PIXI.Sprite;
  readonly atlasReady?: () => boolean;
  readonly golferFrame?: typeof getGolferFrame;
}

/** Owns the player-shot, editor-hover, wizard-line, preview, and perf diagnostic displays. */
export function createOverlaysDiagnosticsSceneSystem(
  layers: OverlaysDiagnosticsLayers,
  dependencies: OverlaysDiagnosticsDependencies = {},
): OverlaysDiagnosticsSceneSystem {
  const createContainer = dependencies.createContainer ?? (() => new PIXI.Container());
  const createGraphics = dependencies.createGraphics ?? (() => new PIXI.Graphics());
  const createText = dependencies.createText ?? ((options) => new PIXI.Text(options));
  const readPerfEnabled = dependencies.readPerfEnabled
    ?? (() => localStorage.getItem("coursecraft_perfhud") === "on");
  const now = dependencies.now ?? (() => performance.now());
  const publishPerf = dependencies.publishPerf
    ?? ((diagnostics) => { (window as unknown as { __ccPerf?: object }).__ccPerf = diagnostics; });

  let playerShotOverlay: PIXI.Container | null = null;
  let playerAimGuide: PIXI.Graphics | null = null;
  let landingProjection: PlayerShotLandingProjection | null = null;
  let authority: RenderSnapshot | null = null;
  let frozenCourse: PlayerRoundCourseSnapshot | null = null;
  let frozenHeightAt: ((point: Point) => number) | null = null;
  let movingOverlay: PIXI.Container | null = null;
  let movingBall: PIXI.Graphics | null = null;
  let movingShadow: PIXI.Graphics | null = null;
  let contactEffect: PIXI.Graphics | null = null;
  let expectedOverlay: PIXI.Graphics | null = null;
  type GolferDisplay = { base: PIXI.Sprite; tint: PIXI.Sprite; shadow: PIXI.Graphics; frame: string };
  let striker: GolferDisplay | undefined;
  const neighbors = createPracticeNeighborScene(layers.fx, layers.screenOverlay, createGraphics, createText);
  let neighborFrames: NeighborFrame[] | undefined;
  let company: PIXI.Container | undefined;
  let passers: GolferDisplay[] = [];
  let path: ReturnType<typeof practicePath>;
  let pathKey: string | undefined;
  let pathSeconds = 0;
  let speech: PIXI.Text | undefined;
  let waiting: GolferDisplay | undefined;
  let lastExpected: PlayerShotPreview | null | undefined;
  let lastPreviewScale = 1;
  let lastExpectedRotation: IsoRotation | null = null;
  let playerDiagnostics: PlayerShotRenderDiagnostics | null = null;
  let treeReviewScene: ReturnType<typeof createTreeReviewScene> | undefined;
  let placementScene: ReturnType<typeof createPlacementScene> | undefined;
  let hoverHighlight: PIXI.Graphics | null = null;
  let hoverLine: PIXI.Graphics | null = null;
  let hoveredTile: Point | null = null;
  let hoverHidden = false;
  let dirty = true;
  let previewDiagnostics: TerrainPreviewRenderDiagnostics | null = null;
  const perf = {
    win: new PerfWindow(180),
    enabled: false,
    lastPollMs: 0,
    lastHudMs: 0,
    text: null as PIXI.Text | null,
    sections: {} as Record<string, number>,
    lastMarkMs: 0,
  };

  const clearPlayerShot = () => {
    playerShotOverlay?.parent?.removeChild(playerShotOverlay);
    destroySceneSubtree(playerShotOverlay);
    playerShotOverlay = null;
    playerAimGuide = null;
  };

  let restingPair: ReturnType<typeof waitingFairwayPair>;
  const renderPlayerShot = (snapshot: RenderSnapshot) => {
    authority = snapshot;
    lastExpected = undefined;
    landingProjection = null;
    clearPlayerShot();
    const round = snapshot.playerRound;
    restingPair = round?.practicePartner?.status === "waiting" ? waitingFairwayPair(round) : undefined;
    // Gameplay checkpoints clone the course. Its identity changes several
    // times per swing, but a path belongs to the whole frozen round.
    const key = round?.practicePartner && round.course
      ? JSON.stringify([round.id, round.course.courseId, round.course.geometryVersion, round.currentHoleIndex]) : undefined;
    if (key !== pathKey) {
      neighbors.reset();
      pathKey = key;
      pathSeconds = 0;
      path = key && round ? practicePath(round.course, round.currentHoleIndex) : undefined;
    }
    if (!round) return;
    if (round.course && frozenCourse !== round.course) {
      frozenCourse = round.course;
      const course = { width: round.course.width, height: round.course.height, tiles: round.course.tiles as Terrain[],
        elevations: round.course.elevations, greenSurface: round.course.greenSnapshot?.surface,
        holes: round.course.holes.map((hole) => ({ id: hole.id, green: hole.pin })) };
      const sample = createGreenRolloutSurfaceSampler(course, course.greenSurface);
      frozenHeightAt = (point) => sample(point).height - bunkerDepthAtWorld(course, point.x + .5, point.y + .5);
    }

    const next = createContainer();
    next.label = "player-pro-shot-overlay";
    const graphics = createGraphics();
    const lastShot = round.pendingShot ?? round.shots[round.shots.length - 1];
    const hole = round.course?.holes[round.currentHoleIndex];
    const trace = !hole || lastShot?.holeId === hole.id ? lastShot : undefined;
    const retained = isValidRetainedShotMotionV1(trace?.sharedOutcome?.motion) ? trace.sharedOutcome.motion : null;
    const moving = round.phase === "flight" && retained;
    const settled = retained && round.phase !== "flight" ? retained.physicalRest : null;
    const ballPoint = settled?.point ?? round.ball;
    const ballElevation = settled
      ? settled.heightYards / ELEVATION_STEP_YARDS - (round.course ? bunkerDepthAtWorld(round.course, ballPoint.x + .5, ballPoint.y + .5) : 0)
      : snapshot.surfaceHeightAt(ballPoint.x + 0.5, ballPoint.y + 0.5);
    const lieCourse = round.course ?? { ...snapshot.course, tiles: snapshot.effectiveTiles };
    const renderPoint = (point: Point, time?: number) => time != null && retained
      ? greenMotionRenderPoint(lieCourse, retained.events, point, time, snapshot.graphicsQuality)
      : greenShotRenderPoint(lieCourse, point, snapshot.graphicsQuality);
    const renderedBall = renderPoint(ballPoint, settled ? 1 : undefined);
    const groundAt = (x: number, y: number) => frozenHeightAt?.({ x: x - .5, y: y - .5 }) ?? snapshot.surfaceHeightAt(x, y);
    const renderHeight = (point: Point, adjusted: Point, elevation: number, physicalGround = groundAt(point.x + .5, point.y + .5)) =>
      greenRenderElevation(point, adjusted, elevation, snapshot.surfaceHeightAt, physicalGround);
    const renderedBallElevation = renderHeight(ballPoint, renderedBall, ballElevation, ballElevation);
    const ball = worldToIso(renderedBall.x + 0.5, renderedBall.y + 0.5, renderedBallElevation, snapshot.rotation);
    // Keep the other ball visible when a practice partner takes their turn.
    const partner = round.practicePartner;
    if (partner && (partner.status === "waiting" || partner.status === "playing")) {
      const otherBall = partner.status === "playing"
        ? (round.scorecard[0].complete ? null : round.ball)
        : partner.shots.at(-1)?.rest ?? round.course.holes[0].tee;
      if (otherBall && (moving || otherBall.x !== ballPoint.x || otherBall.y !== ballPoint.y)) {
        const height = frozenHeightAt?.(otherBall) ?? snapshot.surfaceHeightAt(otherBall.x + .5, otherBall.y + .5);
        const adjusted = renderPoint(otherBall);
        const point = worldToIso(adjusted.x + .5, adjusted.y + .5, renderHeight(otherBall, adjusted, height), snapshot.rotation);
        const cover = round.course ? ballCover(ballTerrainAt(round.course, otherBall)) : null;
        drawBall(graphics, point.x, point.y, cover, partner.status === "playing" ? "waiting-player" : "waiting-partner");
      }
    }

    let playableBall = ball;
    const reliefPoint = settled ? retained?.reliefPosition : null;
    if (reliefPoint) {
      const p = reliefPoint;
      const relief = worldToIso(p.x + .5, p.y + .5, frozenHeightAt?.(p) ?? snapshot.surfaceHeightAt(p.x + .5, p.y + .5), snapshot.rotation);
      playableBall = relief;
      drawReliefSpot(graphics, relief.x, relief.y);
    }

    if (snapshot.playerShotAim && round.phase === "awaiting_shot") {
      const aimElevation = snapshot.surfaceHeightAt(snapshot.playerShotAim.x + 0.5, snapshot.playerShotAim.y + 0.5);
      const aim = worldToIso(snapshot.playerShotAim.x + 0.5, snapshot.playerShotAim.y + 0.5, aimElevation, snapshot.rotation);
      // Keep the straight aim reference independent of the target marker so a
      // blocked expected path can stop at contact without a phantom continuation.
      playerAimGuide = createGraphics();
      playerAimGuide.label = "player-pro-aim-reference";
      playerAimGuide.moveTo(playableBall.x, playableBall.y - 7);
      playerAimGuide.lineTo(aim.x, aim.y - 5);
      playerAimGuide.stroke({ width: 2.2, color: 0xffe27a, alpha: 0.9 });
      next.addChild(playerAimGuide);
      graphics.ellipse(aim.x, aim.y - 5, TILE_W * 1.4, TILE_H * 1.1);
      graphics.fill({ color: 0xffd25b, alpha: 0.13 });
      graphics.stroke({ width: 2, color: 0x6f4e16, alpha: 0.9 });
      graphics.circle(aim.x, aim.y - 5, 3.5);
      graphics.fill({ color: 0xffffff, alpha: 0.95 });
    }

    if (trace && !moving) {
      const renderedFrom = renderPoint(trace.from, 0);
      const from = worldToIso(renderedFrom.x + 0.5, renderedFrom.y + 0.5, renderHeight(trace.from, renderedFrom, snapshot.surfaceHeightAt(trace.from.x + 0.5, trace.from.y + 0.5)), snapshot.rotation);
      const restPoint = retained?.physicalRest.point ?? trace.rest;
      const renderedRest = renderPoint(restPoint, 1);
      const rest = worldToIso(renderedRest.x + 0.5, renderedRest.y + 0.5, retained ? renderedBallElevation
        : renderHeight(restPoint, renderedRest, snapshot.surfaceHeightAt(restPoint.x + 0.5, restPoint.y + 0.5)), snapshot.rotation);
      graphics.moveTo(from.x, from.y - 5);
      if (retained) {
        const append = (point: Point, heightYards: number, time: number, grounded = false) => {
          const adjusted = renderPoint(point, time);
          const projected = worldToIso(adjusted.x + .5, adjusted.y + .5, renderHeight(point, adjusted, heightYards / ELEVATION_STEP_YARDS, grounded ? heightYards / ELEVATION_STEP_YARDS : undefined), snapshot.rotation);
          graphics.lineTo(projected.x, projected.y - 5);
        };
        if (retained.flight) for (let index = 1; index <= 24; index += 1) {
          const sample = sampleAuthoritativeFlightGeometry(retained.flight.geometry, index / 24 * retained.flight.endSampleIndex / retained.flight.sampleDivisions);
          append(sample.point, sample.pathHeightYards, index / 24 * retained.flight.endTime);
        }
        for (const vertex of retained.postCollisionPath) append(vertex.point, vertex.heightYards, vertex.time);
        for (const vertex of retained.groundPath) {
          const drop = round.course ? bunkerDepthAtWorld(round.course, vertex.point.x + .5, vertex.point.y + .5) : 0;
          append(vertex.point, vertex.heightYards - drop * ELEVATION_STEP_YARDS, vertex.time, true);
        }
      } else if (trace.greenRollout?.path.length) {
        const renderedLanding = renderPoint(trace.greenRollout.landing);
        const landing = worldToIso(renderedLanding.x + .5, renderedLanding.y + .5,
          snapshot.surfaceHeightAt(renderedLanding.x + .5, renderedLanding.y + .5), snapshot.rotation);
        graphics.lineTo(landing.x, landing.y - 5);
        for (const point of trace.greenRollout.path.slice(1)) {
          const adjusted = renderPoint(point);
          const projected = worldToIso(adjusted.x + .5, adjusted.y + .5,
            snapshot.surfaceHeightAt(adjusted.x + .5, adjusted.y + .5), snapshot.rotation);
          graphics.lineTo(projected.x, projected.y - 5);
        }
      } else {
        graphics.lineTo(rest.x, rest.y - 5);
      }
      graphics.stroke({ width: 2.5, color: trace.penaltyStrokes > 0 ? PENALTY_COLOR : 0xf7f0c2, alpha: 0.78 });
    }
    // Keep the physical stop readable as a hollow mark after relief. Draw
    // the single playable ball on top of the trace and leave a holed cup clear.
    if (!moving && !trace?.holed && retained?.events.at(-1)?.kind !== "hole_out") {
      if (reliefPoint) {
        graphics.circle(ball.x, ball.y - 2, 3);
        graphics.stroke((trace?.penaltyStrokes ?? 0) > 0
          ? { width: 2, color: PENALTY_COLOR }
          : { width: 1, color: 0x253c2b, alpha: .65 });
      }
      const cover = round.course ? ballCover(ballTerrainAt(round.course, reliefPoint ?? ballPoint)) : null;
      graphics.ellipse(playableBall.x + .6, playableBall.y, 3.4, 1.5);
      graphics.fill({ color: 0x101b13, alpha: cover ? .19 : .45 });
      drawBall(graphics, playableBall.x, playableBall.y, cover, "player");
    }
    next.addChild(graphics);
    layers.fx.addChild(next);
    playerShotOverlay = next;
  };

  const createGolfer = (container: PIXI.Container): GolferDisplay => {
    const shadow = createGraphics();
    shadow.label = "player-pro-contact-shadow";
    const { x, y, radiusX, radiusY, alpha } = GOLFER_CONTACT_SHADOW;
    shadow.ellipse(x, y, radiusX, radiusY);
    shadow.fill({ color: 0x000000, alpha });
    container.addChild(shadow);
    const makeSprite = dependencies.createSprite ?? (() => new PIXI.Sprite());
    const pair: [PIXI.Sprite, PIXI.Sprite] = [makeSprite(), makeSprite()];
    for (const sprite of pair) {
      sprite.anchor.set(.5, GOLFER_FEET_Y / GOLFER_FRAME_H);
      sprite.scale.set(GOLFER_DISPLAY_W / GOLFER_FRAME_W);
      container.addChild(sprite);
    }
    if (movingBall && container === movingOverlay) container.addChild(movingBall);
    return { base: pair[0], tint: pair[1], shadow, frame: "" };
  };

  const ensurePlayerGolferDisplays = () => {
    if (!movingOverlay || striker || !(dependencies.atlasReady ?? golfersAtlasReady)()) return;
    striker = createGolfer(movingOverlay);
  };

  const poseGolfer = (display: GolferDisplay, partner: boolean, pose: ReturnType<typeof golferPose>, origin: Point, size = 1, visitor?: number) => {
    const { base, tint, shadow } = display;
    shadow.visible = true;
    shadow.position.set(origin.x - 5, origin.y);
    const variant = visitor === undefined ? (partner ? 1 : 0) : visitor === 0 ? 2 : 1;
    tint.tint = visitor === undefined ? (partner ? 0x236b9a : 0x467449) : visitor === 0 ? 0xb34d37 : 0xc69739;
    const frameName = golferFrameName(variant, pose, false);
    if (frameName !== display.frame) {
      display.frame = frameName;
      const getFrame = dependencies.golferFrame ?? getGolferFrame;
      const body = getFrame(frameName), shirt = getFrame(golferFrameName(variant, pose, true));
      if (body) base.texture = body;
      if (shirt) tint.texture = shirt;
    }
    for (const sprite of [base, tint]) {
      sprite.visible = true;
      sprite.position.set(origin.x - 5, origin.y);
      sprite.scale.y = size * GOLFER_DISPLAY_W / GOLFER_FRAME_W;
      sprite.scale.x = sprite.scale.y * (pose.mirror ? -1 : 1);
    }
    return frameName;
  };

  const ensurePlayerMotionDisplays = () => {
    if (movingOverlay) { ensurePlayerGolferDisplays(); return; }
    movingOverlay = createContainer(); movingOverlay.label = "player-pro-retained-motion";
    movingShadow = createGraphics(); movingShadow.label = "player-pro-ball-shadow";
    movingShadow.ellipse(0, 0, 3.4, 1.5); movingShadow.fill({ color: 0x101b13, alpha: .45 });
    contactEffect = createGraphics(); contactEffect.label = "player-pro-contact-effect";
    movingBall = createGraphics(); movingBall.label = "player-pro-moving-ball";
    movingBall.circle(0, -2, 2.8); movingBall.fill({ color: 0xffffff, alpha: 1 });
    movingBall.stroke({ color: 0x283d2e, width: 1.1, alpha: 1 });
    movingOverlay.addChild(movingShadow, contactEffect);
    movingOverlay.addChild(movingBall);
    ensurePlayerGolferDisplays();
    layers.fx.addChild(movingOverlay);
    expectedOverlay = createGraphics(); expectedOverlay.label = "player-pro-expected-envelope";
    layers.fx.addChild(expectedOverlay);
  };

  function tickPath(input: OverlayTickInput) {
    neighbors.hide();
    neighborFrames = undefined;
    if (company) company.visible = false;
    const round = authority?.playerRound, practice = input.practice;
    if (!practice?.passers || input.reducedMotion || (input.animationsEnabled === false && !practice.watchingGuest)
      || round?.kind !== "exhibition" || !round.practicePartner || !round.opponent
      || (round.phase !== "flight" && round.phase !== "awaiting_shot")
      || !(dependencies.atlasReady ?? golfersAtlasReady)()) return;
    if (authority && !authority.openingMarker) {
      neighborFrames = neighbors.tick(authority, practice, input.viewportSize);
      if (neighborFrames) return;
    }
    if (!path) return;
    if (!company) {
      company = createContainer();
      company.label = "practice-path-walkers";
      layers.fx.addChild(company);
      passers = [createGolfer(company), createGolfer(company)];
    }
    company.visible = true;
    pathSeconds += Math.max(0, Math.min(100, practice.dtMs)) / 1000;
    const pair = passingPair(path, pathSeconds);
    return pair.map(({ point, walking, dx, dy, distance }, index) => {
      const height = input.surfaceHeightAt(point.x + .5, point.y + .5);
      const pose = golferPose({ segKind: walking ? "walk" : null, segT: 0, shot: null, reaction: null,
        facingOct: facingOctant(dx, dy, input.rotation), walkPhase: distance * WALK_STRIDES_PER_TILE, timeSec: pathSeconds + index });
      poseGolfer(passers[index]!, false, pose, worldToIso(point.x + .5, point.y + .5, height, input.rotation), .94, index);
      return point;
    });
  }

  let tendedHole: string | undefined;
  const tickPlayerMotion = (input: OverlayTickInput) => {
    tendedHole = undefined;
    if (speech) speech.visible = false;
    const background = tickPath(input);
    if (playerShotOverlay) playerShotOverlay.visible = !input.practice?.following;
    const size = input.practice ? Math.min(1.4, Math.max(1, .94 / input.practice.zoom)) : 1;
    const round = authority?.playerRound;
    const pending = round?.phase === "flight" ? round.pendingShot : null;
    const frame = input.playerShotPlayback;
    const strokeIndex = frame?.strokeIndex ?? 0;
    const motion = strokeIndex ? pending?.greenPutting?.strokes?.[strokeIndex - 1] : pending?.sharedOutcome?.motion;
    const active = pending && frame?.shotId === pending.id && isValidRetainedShotMotionV1(motion);
    const expected = !input.practice?.following && round?.phase === "awaiting_shot" && input.playerShotPreview?.available
      ? input.playerShotPreview : null;
    if (playerAimGuide) playerAimGuide.visible = !input.practice?.following && expected?.expectedFlight?.blockedAt == null;
    const physicalHeightAt = (point: Point) => frozenHeightAt?.(point) ?? input.surfaceHeightAt(point.x + .5, point.y + .5);
    if (!active && !restingPair && !expected?.expectedFlight && !movingOverlay) return;
    ensurePlayerMotionDisplays();
    // Keep the aiming guide legible at course-fit zoom without growing its
    // markers over the ball when the player zooms in. Quantize while panning.
    const scale = Math.max(.65, Math.min(4, Math.round(10 / (input.previewZoom || 1)) / 10));
    if (expectedOverlay && (expected !== lastExpected || input.rotation !== lastExpectedRotation || (expected && scale !== lastPreviewScale))) {
      lastPreviewScale = scale;
      lastExpected = expected; lastExpectedRotation = input.rotation;
      expectedOverlay.clear();
      landingProjection = null;
      const path = expected?.expectedFlight;
      if (path) {
        const envelope = path.envelope.map((point) => worldToIso(point.x + .5, point.y + .5, physicalHeightAt(point), input.rotation));
        if (path.blockedAt == null && envelope.length >= 3) {
          expectedOverlay.poly(envelope.flatMap((point) => [point.x, point.y]));
          expectedOverlay.fill({ color: 0xffdc74, alpha: .1 }); expectedOverlay.stroke({ color: 0xffdc74, width: 1.3 * scale, alpha: .7 });
        }
        const overlay = expectedOverlay;
        const ground = (point: Point) => worldToIso(point.x + .5, point.y + .5, physicalHeightAt(point), input.rotation);
        if (!path.groundOnly) {
          const geometry = { version: 1 as const, from: path.from, to: path.landing,
            startHeightYards: physicalHeightAt(path.from) * ELEVATION_STEP_YARDS,
            endHeightYards: physicalHeightAt(path.landing) * ELEVATION_STEP_YARDS,
            apexHeightYards: path.apexHeightYards, apexFraction: path.apexFraction, curve: { kind: "lateral_quadratic_v1" as const, lateralOffsetTiles: path.curveOffsetTiles } };
          // Sample the same curve and contact fraction as flight playback. Never
          // continue through the trunk to an unreachable landing or roll marker.
          const samples = Array.from({ length: 33 }, (_, index) =>
            sampleAuthoritativeFlightGeometry(geometry, (path.blockedAt ?? 1) * index / 32));
          if (path.apexHeightYards > 0) {
            const contactTrace = samples.map(({ point }) => ground(point));
            // A narrow light core on a dark casing reads on both foliage and
            // pale terrain. Project every sample onto the surface, not a flat
            // line between the endpoints of an uphill or downhill shot.
            for (const [width, color, alpha] of [[3.6, 0x1c3029, .82], [1.3, 0xf5e9bd, .8]]) {
              for (const [index, iso] of contactTrace.entries()) {
                if (index === 0) overlay.moveTo(iso.x, iso.y); else overlay.lineTo(iso.x, iso.y);
              }
              overlay.stroke({ color, width: width * scale, alpha });
            }
          }
          const arc = samples.map(source => worldToIso(source.point.x + .5, source.point.y + .5,
            source.pathHeightYards / ELEVATION_STEP_YARDS, input.rotation));
          for (const [width, color, alpha] of [[4.8, 0x1c3029, .9], [2.2, 0xfff2be, .98]]) {
            for (const [index, iso] of arc.entries()) {
              if (index === 0) overlay.moveTo(iso.x, iso.y - 2); else overlay.lineTo(iso.x, iso.y - 2);
            }
            overlay.stroke({ color, width: width * scale, alpha });
          }
          const end = arc[arc.length - 1];
          if (path.blockedAt != null) {
            for (const [width, color] of [[6, 0x4c2919], [3, 0xff974c]]) {
              overlay.moveTo(end.x - 6 * scale, end.y - 2 - 6 * scale); overlay.lineTo(end.x + 6 * scale, end.y - 2 + 6 * scale);
              overlay.moveTo(end.x - 6 * scale, end.y - 2 + 6 * scale); overlay.lineTo(end.x + 6 * scale, end.y - 2 - 6 * scale);
              overlay.stroke({ color, width: width * scale });
            }
          } else {
            for (const [width, color] of [[4, 0x1c3029], [2, 0xfff2be]]) {
              overlay.ellipse(end.x, end.y, 5 * scale, 3 * scale);
              overlay.stroke({ color, width: width * scale, alpha: .98 });
            }
            const groundPath = path.groundPath?.map(ground) ?? [];
            landingProjection = { landing: ground(path.landing), from: ground(path.from),
              rollEnd: groundPath.at(-1) ?? null, groundPath,
              groundFlight: path.apexHeightYards > 0 ? samples.map(({ point }) => ground(point)) : [],
              flight: arc.map(({ x, y }) => ({ x, y: y - 2 })) };
          }
        }
        if (path.groundPath?.length && path.blockedAt == null) {
          // Space dots by projected distance, independent of the solver's
          // temporal sample rate. This follows slopes even as the ball slows.
          const points = path.groundPath.map(ground);
          const dots: Point[] = [];
          let gap = 6 * scale;
          for (let i = 1; i < points.length; i++) {
            const a = points[i - 1], b = points[i];
            const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
            for (; gap < length; gap += 7 * scale) {
              dots.push({ x: a.x + dx * gap / length, y: a.y + dy * gap / length - 1 });
            }
            gap -= length;
          }
          // Case each dot separately from the hollow stop ring: the surface
          // contact stays visible without covering a pin or another target.
          const stop = points[points.length - 1];
          const clearDots = dots.filter(dot => Math.hypot(dot.x - stop.x, dot.y - (stop.y - 1)) > 7 * scale);
          for (const [radius, color] of [[2.7, 0x123b36], [1.5, 0x73ffec]]) {
            for (const dot of clearDots) overlay.circle(dot.x, dot.y, radius * scale);
            overlay.fill({ color });
          }
          for (const [width, color] of [[3.8, 0x123b36], [1.8, 0x73ffec]]) {
            overlay.circle(stop.x, stop.y - 1, 4 * scale);
            overlay.stroke({ color, width: width * scale });
          }
        }
      }
    }
    if (!movingOverlay || !movingBall || !movingShadow || !contactEffect) return;
    movingOverlay.visible = Boolean(active);
    if (waiting) waiting.base.visible = waiting.tint.visible = waiting.shadow.visible = false;
    if (!active || !motion || !frame || !pending) {
      playerDiagnostics = null;
      if (round?.phase === "awaiting_shot" && restingPair && striker) {
        movingOverlay.visible = true;
        movingBall.visible = movingShadow.visible = false;
        contactEffect.clear();
        waiting ??= createGolfer(movingOverlay);
        const pin = round.course.holes[round.currentHoleIndex]!.pin;
        for (const [display, point, partner] of [[striker, restingPair.player, false], [waiting, restingPair.partner, true]] as const) {
          const facingOct = facingOctant(pin.x - point.x, pin.y - point.y, input.rotation);
          poseGolfer(display, partner, golferPose({ segKind: null, segT: 0, shot: null, reaction: null,
            walkPhase: 0, facingOct, watchingPartner: partner, timeSec: 0 }),
          worldToIso(point.x + .5, point.y + .5, physicalHeightAt(point), input.rotation), size);
        }
      }
      return;
    }
    const pose = sampleRetainedShotMotion(motion, frame.motionProgress);
    if (!pose) return;
    // A retained approach can hand off to several putts within the same shot.
    if (motion.identity.club === "Putter") tendedHole = motion.identity.holeId;
    const lieCourse = round?.course ?? { ...authority!.course, tiles: authority!.effectiveTiles };
    const quality = authority!.graphicsQuality;
    const renderedPose = greenMotionRenderPoint(lieCourse, motion.events, pose.point, pose.time, quality);
    const shifted = renderedPose.x !== pose.point.x || renderedPose.y !== pose.point.y;
    const groundHeight = shifted ? input.surfaceHeightAt(renderedPose.x + .5, renderedPose.y + .5) : physicalHeightAt(pose.point);
    const grounded = ["launch", "first_contact", "rollout", "rest"].includes(pose.phase);
    const shadow = worldToIso(renderedPose.x + .5, renderedPose.y + .5, groundHeight, input.rotation);
    const ball = worldToIso(renderedPose.x + .5, renderedPose.y + .5,
      greenRenderElevation(pose.point, renderedPose, pose.heightYards / ELEVATION_STEP_YARDS, input.surfaceHeightAt,
        grounded ? pose.heightYards / ELEVATION_STEP_YARDS : physicalHeightAt(pose.point)), input.rotation);
    if (round?.course && (pose.phase === "launch" || pose.phase === "first_contact" || pose.phase === "rest" || pose.phase === "rollout")) {
      ball.y += bunkerDepthAtWorld(round.course, pose.point.x + .5, pose.point.y + .5) * ELEVATION_STEP_PX;
    }
    if (pose.reboundYards) ball.y = shadow.y - reboundHeightPx(pose.reboundYards);
    movingBall.visible = movingShadow.visible = pose.phase !== "hole_out";
    movingBall.position.set(ball.x, ball.y); movingShadow.position.set(shadow.x, shadow.y);
    let golferFrame: string | null = null;
    let response: string | undefined;
    let watcher: PlayerShotRenderDiagnostics["watcher"];
    let golferPoint = motion.from.point;
    if (striker) {
      const stage = round?.practicePartner ? playerGreenStage(round, pending, input.rotation) : undefined;
      const travel = !input.reducedMotion && strokeIndex === 0 && stage?.timeline.pair
        ? fairwayPose(stage.timeline.pair, frame.fairway?.elapsedMs ?? 0) : undefined;
      const moving = frame.fairway && travel?.striker;
      const aim = strokeIndex ? motion.physicalRest.point : pending.aim;
      let spritePose = playerShotGolferPose(frame, motion.identity.club,
        { x: aim.x - motion.from.point.x, y: aim.y - motion.from.point.y }, input.rotation);
      const reaction = playerPuttReaction(frame.outcome, { reducedMotion: input.reducedMotion, complete: frame.complete });
      if (reaction) {
        spritePose = golferPose({ segKind: null, segT: 0, shot: null, walkPhase: 0, timeSec: 0,
          facingOct: facingOctant(aim.x - golferPoint.x, aim.y - golferPoint.y, input.rotation), ...reaction });
      }
      const transition = frame.transition;
      const previous = transition && (transition.fromStrokeIndex
        ? pending.greenPutting?.strokes?.[transition.fromStrokeIndex - 1] : pending.sharedOutcome?.motion);
      if (transition && previous && !input.reducedMotion) {
        const from = previous.from.point, to = motion.from.point;
        const walk = transition.route && playerWalkSample(transition.route, transition.walkProgress);
        golferPoint = walk?.point ?? { x: from.x + (to.x - from.x) * transition.walkProgress,
          y: from.y + (to.y - from.y) * transition.walkProgress };
        const walkFacing = facingOctant(walk?.dx ?? to.x - from.x, walk?.dy ?? to.y - from.y, input.rotation);
        const puttFacing = facingOctant(aim.x - to.x, aim.y - to.y, input.rotation);
        const turn = ((puttFacing - walkFacing + 12) % 8) - 4;
        const facing = (walkFacing + Math.round(turn * transition.turnProgress) + 8) % 8;
        spritePose = golferPose({ segKind: transition.phase === "walk" ? "walk" : null, segT: 0,
          shot: null, facingOct: facing, walkPhase: (walk?.distance ??
            Math.hypot(to.x - from.x, to.y - from.y) * transition.walkProgress) * WALK_STRIDES_PER_TILE, timeSec: 0, reaction: null });
      }
      if (moving) {
        golferPoint = moving.point;
        spritePose = golferPose({ segKind: moving.walking ? "walk" : null, segT: 0, shot: null, reaction: null,
          facingOct: facingOctant(moving.dx, moving.dy, input.rotation), walkPhase: moving.distance * WALK_STRIDES_PER_TILE, timeSec: 0 });
      }
      const drop = round?.course ? bunkerDepthAtWorld(round.course, golferPoint.x + .5, golferPoint.y + .5) : 0;
      // Locomotion follows the frozen green surface, including its fine slopes.
      const elevation = (moving || transition) && !input.reducedMotion ? physicalHeightAt(golferPoint)
        : motion.from.heightYards / ELEVATION_STEP_YARDS - drop;
      const renderedGolfer = greenAddressRenderPoint(lieCourse, golferPoint, motion.from.point, quality);
      const origin = worldToIso(renderedGolfer.x + .5, renderedGolfer.y + .5, greenRenderElevation(golferPoint, renderedGolfer, elevation, input.surfaceHeightAt, elevation), input.rotation);
      const playingPartner = round?.practicePartner?.status === "playing";
      golferFrame = poseGolfer(striker, playingPartner, spritePose, origin, size);

      if (round?.practicePartner && stage && !frame.complete) {
        // Keep the previous putter at the real last stance during the approach.
        // If no continuous exit is safe, use only the proven stationary spot on the green.
        const exit = stage.watcher && practiceWatcherExit(round, input.rotation, stage.timeline, frame.progress, input.reducedMotion);
        const walker = travel?.companion;
        const waitingPoint = !strokeIndex && (restingPair?.partner ?? (!walker && stage.tee));
        const other = waitingPoint ? { point: waitingPoint, elevation: physicalHeightAt(waitingPoint), partner: !playingPartner }
          : walker ? {
          point: walker.point, elevation: physicalHeightAt(walker.point), partner: false,
        } : exit ?? (motion.identity.club === "Putter" ? stage.watcher : null);
        if (other) {
          const { point, elevation, partner } = other;
          waiting ??= createGolfer(movingOverlay);
          const walking = walker?.walking ?? (exit?.walking === true);
          const direction = walker?.walking ? { x: walker.dx, y: walker.dy } : exit?.walking ? exit.direction
            : { x: pose.point.x - point.x, y: pose.point.y - point.y };
          const previousLie = playingPartner ? round.shots.at(-1) : round.practicePartner.shots.at(-1);
          const reply = !walking && !input.reducedMotion && input.practice && practiceResponse(frame.outcome,
            previousLie?.holeId === pending.holeId && previousLie?.lieAfter === "sand", partner ? round.opponent?.skill : undefined);
          if (reply && input.practice && input.viewportSize) {
            response = input.practice.t(reply.line);
            speech ??= layers.screenOverlay.addChild(createText({ style: { fontFamily: "Georgia, serif",
              fontSize: 16, fontWeight: "bold", fill: 0xfff5cc, stroke: { color: 0x163a30, width: 4, join: "round" } } }));
            speech.text = response;
            const screen = input.worldPointToScreen(point.x + .5, point.y + .5, elevation);
            const zoom = input.practice.zoom;
            const pin = round.course.holes[round.currentHoleIndex]!.pin;
            const project = (p: Point) => input.worldPointToScreen(p.x + .5, p.y + .5, physicalHeightAt(p));
            const blocked = [silhouette(screen, size * zoom), silhouette(project(golferPoint), size * zoom),
              flagBounds(project(pin), zoom)];
            const box = greenLabel({ x: screen.x, y: screen.y - 42 * size * zoom }, speech,
              input.viewportSize, blocked, input.practice.gallery?.panel, screen.y + 6 * size * zoom);
            speech.visible = !!box;
            if (box) speech.position.set(box.x, box.y);
          }
          const watching = golferPose({ ...(reply && reply.pose), segKind: walking ? "walk" : null, segT: 0, shot: null, reaction: null,
            walkPhase: walking ? (walker?.distance ?? exit!.distance) * WALK_STRIDES_PER_TILE : 0,
            facingOct: reply ? facingOctant(golferPoint.x - point.x, golferPoint.y - point.y, input.rotation)
              : facingOctant(direction.x, direction.y, input.rotation),
            watchingPartner: !walking, timeSec: input.reducedMotion ? 0 : stage.timeline.elapsedAt(frame.progress) / 1000 });
          const watchFrame = poseGolfer(waiting, partner, watching,
            worldToIso(point.x + .5, point.y + .5, elevation, input.rotation), size);
          watcher = { point, frame: watchFrame, walking };
        }
      }
    }
    contactEffect.clear();
    let contact: typeof motion.events[number] | undefined;
    for (let index = motion.events.length - 1; index >= 0; index -= 1) {
      const event = motion.events[index]!;
      if ((event.kind === "first_contact" || event.kind === "collision") && event.time <= frame.motionProgress) { contact = event; break; }
    }
    if (contact && motion.identity.club !== "Putter" && frame.motionProgress - contact.time < .08 && !input.reducedMotion) {
      const drop = round?.course ? bunkerDepthAtWorld(round.course, contact.point.x + .5, contact.point.y + .5) : 0;
      const renderedContact = greenMotionRenderPoint(lieCourse, motion.events, contact.point, contact.time, quality);
      const at = worldToIso(renderedContact.x + .5, renderedContact.y + .5,
        greenRenderElevation(contact.point, renderedContact, contact.heightYards / ELEVATION_STEP_YARDS - drop, input.surfaceHeightAt,
          contact.kind === "first_contact" ? contact.heightYards / ELEVATION_STEP_YARDS - drop : physicalHeightAt(contact.point)), input.rotation);
      const fade = 1 - (frame.motionProgress - contact.time) / .08;
      contactEffect.ellipse(at.x, at.y, 5 + (1 - fade) * 8, 2 + (1 - fade) * 3);
      contactEffect.stroke({ color: 0xfff2bf, width: 1.5, alpha: fade * .7 });
    }
    // Show the ruling separately from the physical stop. Never draw a
    // second flight, and do not disclose a drop until after the ball rests.
    const beat = frame.outcome;
    const ruling = pending.sharedOutcome?.relief;
    const relief = ruling?.status === "resolved" && ruling.finalPosition && motion.reliefPosition
      && Math.hypot(ruling.finalPosition.x - motion.reliefPosition.x, ruling.finalPosition.y - motion.reliefPosition.y) < .001
      ? motion.reliefPosition : null;
    const showRelief = relief && (frame.fairway || (beat && (beat.kind === "penalty_area" || beat.kind === "out_of_bounds")
      && beat.progress >= .32));
    if (showRelief) {
      const spot = worldToIso(relief.x + .5, relief.y + .5, physicalHeightAt(relief), input.rotation);
      const fade = beat ? Math.min(1, (beat.progress - .32) * 4) : 1;
      movingBall.alpha = movingShadow.alpha = 1 - fade;
      contactEffect.circle(spot.x, spot.y - 2, 10 + 6 * (1 - fade));
      contactEffect.stroke({ color: 0xffcf67, width: 2, alpha: fade });
      contactEffect.circle(spot.x, spot.y - 2, 3);
      contactEffect.fill({ color: 0xffffff, alpha: fade });
      contactEffect.stroke({ color: 0x253c2b, width: 2, alpha: fade });
    } else movingBall.alpha = movingShadow.alpha = 1;
    playerDiagnostics = { ...(neighborFrames && { neighbors: neighborFrames }), ...(background && { passers: background.map(p => ({ ...p })) }), ...(response && { response }),
      ...(showRelief && { relief: { ...relief } }), shotId: motion.identity.shotId, progress: frame.progress, motionProgress: frame.motionProgress, phase: frame.fairway ? "fairway_walk" : frame.transition?.phase ?? (frame.addressing ? "address" : pose.phase),
      ...(frame.outcome && { outcome: frame.outcome.kind }),
      point: { ...pose.point }, heightYards: pose.heightYards, ball, shadow, golferFrame, golferPoint: { ...golferPoint }, ...(watcher && { watcher }) };
  };

  const ensureDynamicDisplays = () => {
    if (!hoverHighlight) {
      hoverHighlight = createGraphics();
      hoverHighlight.label = "hover-terrain-diagnostics";
      layers.terrainDecals.addChild(hoverHighlight);
    }
    if (!hoverLine) {
      hoverLine = createGraphics();
      hoverLine.label = "hover-wizard-line";
      layers.screenOverlay.addChild(hoverLine);
    }
  };

  const tick = (input: OverlayTickInput) => {
    tickPlayerMotion(input);
    ensureDynamicDisplays();
    const hidden = Boolean(input.hideEditorHover);
    if (hidden !== hoverHidden) dirty = true;
    hoverHidden = hidden;
    const hover = hidden ? null : hoveredTile;
    if (!placementScene && (input.placement || input.placed || input.paintHover
      || (hover && treeBeds(input.course).has(hover.y * input.course.width + hover.x)))) {
      placementScene = createPlacementScene(layers);
    }
    placementScene?.tick(input, hover, dirty);
    if (!treeReviewScene && input.reviewedTree) treeReviewScene = createTreeReviewScene(layers, dependencies);
    treeReviewScene?.tick(input);
    if (!dirty || !hoverHighlight || !hoverLine) return;
    dirty = false;
    const previewRevision = (previewDiagnostics?.revision ?? 0) + 1;
    previewDiagnostics = null;

    const {
      course,
      effectiveTiles,
      rotation,
      surfaceHeightAt,
      selectedTerrain,
    } = input;
    const highlight = hoverHighlight;
    highlight.clear();
    if (hover) {
      const tileDiamond = (tx: number, ty: number) => {
        const center = worldToIso(tx + 0.5, ty + 0.5, surfaceHeightAt(tx + 0.5, ty + 0.5), rotation);
        const top = { x: center.x, y: center.y - TILE_H / 2 };
        return [
          top.x, top.y,
          top.x + TILE_W / 2, top.y + TILE_H / 2,
          top.x, top.y + TILE_H,
          top.x - TILE_W / 2, top.y + TILE_H / 2,
        ];
      };
      const outlineTile = (tx: number, ty: number, alpha: number) => {
        highlight.poly(tileDiamond(tx, ty));
        highlight.stroke({ width: 2, color: 0xffffff, alpha });
      };
      const outlinePlaceableFootprint = (tiles: readonly Point[], alpha: number) => {
        for (const { x, y } of tiles) {
          if (x < 0 || y < 0 || x >= course.width || y >= course.height) continue;
          const corners = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]];
          highlight.poly(corners.flatMap(([cx, cy]) => {
            const point = worldToIso(cx, cy, surfaceHeightAt(cx, cy), rotation);
            return [point.x, point.y];
          }));
          highlight.stroke({ width: 2, color: 0xffffff, alpha });
        }
      };
      const markTileState = (
        tx: number,
        ty: number,
        state: "accepted" | "unaffordable" | "protected" | "excluded",
        color: number,
        pattern: ReturnType<typeof terrainPattern>,
      ) => {
        const diamond = tileDiamond(tx, ty);
        highlight.poly(diamond);
        highlight.fill({ color, alpha: state === "accepted" ? 0.26 : 0.2 });
        highlight.stroke({
          width: state === "accepted" ? 2 : 2.8,
          color: state === "accepted" ? 0xffffff : 0xffe2b0,
          alpha: 0.96,
        });
        const centerX = diamond[0];
        const centerY = diamond[1] + TILE_H / 2;
        if (pattern === "stripe" || pattern === "crosshatch") {
          highlight.moveTo(centerX - 13, centerY + 2);
          highlight.lineTo(centerX + 5, centerY - 7);
          highlight.moveTo(centerX - 5, centerY + 7);
          highlight.lineTo(centerX + 13, centerY - 2);
          highlight.stroke({ width: 1.3, color: 0xffffff, alpha: 0.72 });
        }
        if (pattern === "crosshatch") {
          highlight.moveTo(centerX - 12, centerY - 3);
          highlight.lineTo(centerX + 6, centerY + 6);
          highlight.stroke({ width: 1.2, color: 0x223024, alpha: 0.7 });
        } else if (pattern === "dots") {
          for (const offset of [-8, 0, 8]) {
            highlight.circle(centerX + offset, centerY, 1.5);
            highlight.fill({ color: 0xffffff, alpha: 0.85 });
          }
        }
        if (state !== "accepted") {
          highlight.moveTo(centerX - 8, centerY - 5);
          highlight.lineTo(centerX + 8, centerY + 5);
          highlight.moveTo(centerX + 8, centerY - 5);
          highlight.lineTo(centerX - 8, centerY + 5);
          highlight.stroke({ width: 2.4, color: 0xffffff, alpha: 0.98 });
          if (state === "protected") {
            highlight.circle(centerX, centerY, 8.5);
            highlight.stroke({ width: 1.8, color: 0xffffff, alpha: 0.98 });
          }
        }
      };
      const fairwayHover = selectedTerrain === "fairway" && (course.theme ?? "parkland") === "parkland"
        && input.paintHover?.tile.x === hover.x && input.paintHover.tile.y === hover.y
        ? input.paintHover.preview : null;
      const terrainStrokePreview = input.terrainStrokePreview ?? fairwayHover;
      const strokeMaterial = terrainStrokePreview?.acceptedTiles[0]?.terrain
        ?? terrainStrokePreview?.excludedTiles[0]?.terrain;
      const currentStrokePreview = terrainStrokePreview?.previewKind === "surface-edit"
        || strokeMaterial == null
        || strokeMaterial === selectedTerrain;
      if (input.editorMode === "PAINT" && terrainStrokePreview && currentStrokePreview) {
        const themedColors: Record<Terrain, number> = input.colorVision === "standard"
          ? { ...TERRAIN_COLORS, ...getBiomeDefinition(course.theme).presentation.tileTints }
          : TERRAIN_PALETTES[input.colorVision];
        const previewColor = (terrain: Terrain) => input.seasonalVisualState
          ? seasonalTerrainTreatment({
            state: input.seasonalVisualState,
            terrain,
            quality: input.graphicsQuality,
            colorVision: input.colorVision,
            baseColor: themedColors[terrain],
            reducedMotion: input.reducedMotion,
          }).color
          : themedColors[terrain];
        const previewTiles = terrainStrokePreview.previewKind === "surface-edit"
          ? terrainStrokePreview.tiles
          : terrainStrokePreview.acceptedTiles;
        const previewMaterials = [...new Set(previewTiles.map((tile) => tile.terrain))];
        if (input.terrainStrokePreview) previewDiagnostics = {
          revision: previewRevision,
          previewKind: terrainStrokePreview.previewKind,
          selectedTerrain: selectedTerrain ?? null,
          materials: previewMaterials,
          colors: Object.fromEntries(previewMaterials.map((terrain) => [terrain, previewColor(terrain)])),
        };
        const curvedFairway = terrainStrokePreview.previewKind === "stroke" && selectedTerrain === "fairway"
          && (course.theme ?? "parkland") === "parkland";
        if (curvedFairway) {
          const { affordable, tiles, excludedTiles } = terrainStrokePreview;
          const project = (x: number, y: number) => worldToIso(x, y, input.visualHeightfield
            ? sampleVisualHeight(input.visualHeightfield, x, y) : surfaceHeightAt(x, y), rotation);
          const { fills, outlines } = parklandFairwayPreview(
            effectiveTiles, course.width, course.height, previewTiles, tiles, project,
          );
          if (previewDiagnostics) previewDiagnostics.fairwayCurve = {
            changedCells: tiles.length, acceptedCells: previewTiles.length, excludedCells: excludedTiles.length,
            affordable, edgeSamples: outlines.reduce((n, line) => n + line.length / 2, 0), hover: false,
          };
          for (const points of fills) highlight.poly(points);
          if (fills.length) highlight.fill(tiles.length
            ? { color: affordable ? previewColor("fairway") : 0x8f3528, alpha: .58 }
            : { color: 0xfff5c3, alpha: .16 });
          for (const line of outlines) highlight.poly(line, false);
          if (outlines.length) highlight.stroke({
            color: affordable ? 0xfff5c3 : 0xffaa91, width: 2.2, alpha: .96, join: "round", cap: "round",
          });
          // A small mowing tick identifies each billed cell. Existing turf
          // can join the brush footprint without looking like another charge.
          for (const tile of tiles) {
            const { x, y } = project(tile.x + .5, tile.y + .5);
            const r = affordable ? 4.5 : 6;
            highlight.moveTo(x - r, y + r * .6);
            highlight.lineTo(x + r, y - r * .6);
            if (!affordable) {
              highlight.moveTo(x - r, y - r * .6);
              highlight.lineTo(x + r, y + r * .6);
            }
          }
          if (tiles.length) highlight.stroke({
            color: affordable ? 0xfff9cd : 0xffe2b0, width: affordable ? 2 : 2.5, alpha: .97, cap: "round",
          });
        } else for (const tile of previewTiles) {
          markTileState(
            tile.x,
            tile.y,
            terrainStrokePreview.affordable ? "accepted" : "unaffordable",
            terrainStrokePreview.affordable ? previewColor(tile.terrain) : 0x8f3528,
            terrainPattern(tile.terrain),
          );
        }
        for (const tile of terrainStrokePreview.excludedTiles) {
          if (tile.x < 0 || tile.y < 0 || tile.x >= course.width || tile.y >= course.height) continue;
          markTileState(
            tile.x,
            tile.y,
            tile.reason === "protected" ? "protected" : "excluded",
            tile.reason === "protected" ? 0x6d5a2e : 0x555b60,
            "crosshatch",
          );
        }
        if (
          !curvedFairway
          && terrainStrokePreview.previewKind === "stroke"
          && input.graphicsQuality !== "low"
          && selectedTerrain
          && terrainStrokePreview.acceptedTiles.length > 0
        ) {
          const accepted = new Set(terrainStrokePreview.acceptedTiles.map((tile) => `${tile.x},${tile.y}`));
          const minX = Math.max(0, Math.min(...terrainStrokePreview.acceptedTiles.map((tile) => tile.x)) - 2);
          const minY = Math.max(0, Math.min(...terrainStrokePreview.acceptedTiles.map((tile) => tile.y)) - 2);
          const maxX = Math.min(course.width, Math.max(...terrainStrokePreview.acceptedTiles.map((tile) => tile.x)) + 3);
          const maxY = Math.min(course.height, Math.max(...terrainStrokePreview.acceptedTiles.map((tile) => tile.y)) + 3);
          const localWidth = maxX - minX;
          const localHeight = maxY - minY;
          const localTiles: Terrain[] = [];
          for (let ty = minY; ty < maxY; ty++) {
            for (let tx = minX; tx < maxX; tx++) localTiles.push(effectiveTiles[ty * course.width + tx]);
          }
          for (const tile of terrainStrokePreview.acceptedTiles) {
            const index = tile.y * course.width + tile.x;
            localTiles[(tile.y - minY) * localWidth + tile.x - minX] = effectiveTerrainForPaintPreview(course, index, tile.terrain);
          }
          const high = input.graphicsQuality === "high";
          const previewComponents = buildLandscapeComponents(
            localTiles,
            localWidth,
            localHeight,
            { cornerRadius: high ? 0.4 : 0.32, cornerSegments: high ? 4 : 2 },
          ).filter((component) => component.terrain === selectedTerrain && component.cells.some((index) => {
            const x = index % localWidth + minX;
            const y = Math.floor(index / localWidth) + minY;
            return accepted.has(`${x},${y}`);
          }));
          for (const component of previewComponents) {
            const bunkerType = selectedTerrain === "sand"
              ? classifyBunkerVisualType(component.cells, localTiles, localWidth, localHeight)
              : null;
            const rings = bunkerType
              ? bunkerContactRings(component.cells, localWidth, localHeight, bunkerType)
              : component.rings;
            for (const ring of rings) {
              const points = ring.map((point) => {
                const worldX = point.x + minX;
                const worldY = point.y + minY;
                return worldToIso(worldX, worldY, surfaceHeightAt(worldX, worldY), rotation);
              });
              if (points.length < 3) continue;
              highlight.poly(points.flatMap((point) => [point.x, point.y]));
              highlight.fill({
                color: terrainStrokePreview.affordable ? previewColor(selectedTerrain) : 0x8f3528,
                alpha: 0.16,
              });
              highlight.stroke({
                width: 2.4,
                color: terrainStrokePreview.affordable ? 0xffffff : 0xffd7c7,
                alpha: 0.88,
                join: "round",
                cap: "round",
              });
            }
          }
        }
      } else if (input.editorMode === "SCULPT" && input.sculptRadius && input.sculptRadius > 1) {
        const radius = input.sculptRadius - 0.5;
        for (let ty = hover.y - input.sculptRadius; ty <= hover.y + input.sculptRadius; ty++) {
          for (let tx = hover.x - input.sculptRadius; tx <= hover.x + input.sculptRadius; tx++) {
            if (tx < 0 || ty < 0 || tx >= course.width || ty >= course.height) continue;
            const distanceSquared = (tx - hover.x) ** 2 + (ty - hover.y) ** 2;
            if (distanceSquared <= radius * radius + 1e-9) outlineTile(tx, ty, tx === hover.x && ty === hover.y ? 0.9 : 0.45);
          }
        }
      } else if (input.editorMode === "DECOR") {
        if (input.decorationAction !== "place") {
          const existing = decorationAtTile(course, hover.x, hover.y);
          if (existing) outlinePlaceableFootprint(decorationTiles(existing), 0.75);
        } else if (input.selectedDecorationKind) {
          const preview = normalizedDecoration({
            ...hover,
            kind: input.selectedDecorationKind,
            rotation: input.decorationRotation ?? 0,
            ...((input.selectedDecorationKind === "bridge" || input.selectedDecorationKind === "boardwalk")
              ? { span: input.decorationSpan ?? 3 }
              : {}),
          });
          outlinePlaceableFootprint(decorationTiles(preview), 0.75);
        } else {
          outlinePlaceableFootprint([hover], 0.9);
        }
      } else if (input.editorMode === "BUILDING") {
        const existing = buildingAtTile(course, hover.x, hover.y);
        outlinePlaceableFootprint(buildingTiles(existing ?? { ...hover, type: input.selectedBuildingType }), 0.9);
      } else if (input.editorMode === "OBSTACLE") {
        outlinePlaceableFootprint([hover], 0.9);
      } else {
        outlineTile(hover.x, hover.y, 0.9);
      }
    }

    hoverLine.clear();
    const isGreenPlacement = input.wizardStep === "GREEN" || input.wizardStep === "MOVE_GREEN";
    if (isGreenPlacement && hover) {
      const hole = input.holes[input.activeHoleIndex];
      const fromPoint = hole?.tee || input.draftTee;
      if (fromPoint) {
        const from = input.worldPointToScreen(
          fromPoint.x + 0.5,
          fromPoint.y + 0.5,
          surfaceHeightAt(fromPoint.x + 0.5, fromPoint.y + 0.5),
        );
        const to = input.worldPointToScreen(
          hover.x + 0.5,
          hover.y + 0.5,
          surfaceHeightAt(hover.x + 0.5, hover.y + 0.5),
        );
        hoverLine.moveTo(from.x, from.y);
        hoverLine.lineTo(to.x, to.y);
        hoverLine.stroke({ width: 2, color: 0x6496ff, alpha: 0.6 });
      }
    }
  };

  const beginFrame = (nowMs: number) => {
    if (nowMs - perf.lastPollMs > 1000) {
      perf.lastPollMs = nowMs;
      perf.enabled = readPerfEnabled();
      if (perf.enabled && !perf.text) {
        const text = createText({
          text: "",
          style: {
            fontFamily: "monospace",
            fontSize: 11,
            fill: 0xffffff,
            stroke: { color: 0x000000, width: 3 },
            lineHeight: 15,
          },
        });
        text.position.set(8, 8);
        layers.screenOverlay.addChild(text);
        perf.text = text;
      } else if (!perf.enabled && perf.text) {
        perf.text.parent?.removeChild(perf.text);
        perf.text.destroy();
        perf.text = null;
        perf.win.reset();
      }
    }
    if (perf.enabled) perf.sections = {};
    perf.lastMarkMs = perf.enabled ? now() : 0;
  };

  const markPerf = (name: string) => {
    if (!perf.enabled) return;
    const mark = now();
    perf.sections[name] = (perf.sections[name] ?? 0) + (mark - perf.lastMarkMs);
    perf.lastMarkMs = mark;
  };

  const finishFrame = (nowMs: number, dtMs: number, diagnosticsSource: () => PerfHudFrameDiagnostics) => {
    if (!perf.enabled) return;
    markPerf("golfers+emotes");
    perf.win.push({ totalMs: dtMs, sections: perf.sections });
    if (nowMs - perf.lastHudMs <= 250) return;
    perf.lastHudMs = nowMs;
    const diagnostics = diagnosticsSource();
    const summary = perf.win.summary();
    let workMs = 0;
    for (const value of Object.values(summary.sections)) workMs += value;
    const info = {
      fps: summary.fps,
      meanMs: summary.meanMs,
      p95Ms: summary.p95Ms,
      maxMs: summary.maxMs,
      workMs,
      sections: summary.sections,
      ...diagnostics,
    };
    publishPerf(info);
    if (perf.text) {
      const sections = Object.entries(summary.sections)
        .sort((a, b) => b[1] - a[1])
        .map(([name, value]) => `${name} ${value.toFixed(2)}`)
        .join("  ");
      perf.text.text =
        `${summary.fps.toFixed(0)} fps  mean ${summary.meanMs.toFixed(2)}ms  p95 ${summary.p95Ms.toFixed(2)}ms  max ${summary.maxMs.toFixed(1)}ms\n`
        + `tick work ${workMs.toFixed(2)}ms  chunks ${diagnostics.chunksVisible}/${diagnostics.chunksTotal}  golfers ${diagnostics.golfers}  bubbles ${diagnostics.bubbles}  objects ${diagnostics.objects}\n`
        + sections;
    }
  };

  const destroy = () => {
    clearPlayerShot();
    neighbors.destroy();
    company?.parent?.removeChild(company);
    destroySceneSubtree(company ?? null);
    company = undefined; passers = []; path = undefined; pathKey = undefined; pathSeconds = 0;
    speech?.parent?.removeChild(speech);
    speech?.destroy(); speech = undefined;
    movingOverlay?.parent?.removeChild(movingOverlay); destroySceneSubtree(movingOverlay);
    expectedOverlay?.parent?.removeChild(expectedOverlay); expectedOverlay?.destroy();
    movingOverlay = null; movingBall = null; movingShadow = null; contactEffect = null;
    waiting = undefined; striker = undefined; expectedOverlay = null; authority = null;
    frozenCourse = null; frozenHeightAt = null;
    lastExpected = undefined; lastExpectedRotation = null; playerDiagnostics = null; landingProjection = null;
    treeReviewScene?.destroy();
    treeReviewScene = undefined;
    placementScene?.destroy();
    placementScene = undefined;
    hoverHighlight?.parent?.removeChild(hoverHighlight);
    hoverHighlight?.destroy();
    hoverHighlight = null;
    hoverLine?.parent?.removeChild(hoverLine);
    hoverLine?.destroy();
    hoverLine = null;
    perf.text?.parent?.removeChild(perf.text);
    perf.text?.destroy();
    perf.text = null;
    perf.win.reset();
    perf.enabled = false;
    perf.sections = {};
    hoveredTile = null;
    hoverHidden = false;
    dirty = true;
    previewDiagnostics = null;
  };

  return {
    id: "overlaysDiagnostics",
    create(snapshot) {
      ensureDynamicDisplays();
      renderPlayerShot(snapshot);
      dirty = true;
    },
    update: renderPlayerShot,
    destroy,
    invalidate() {
      dirty = true;
    },
    setHover(tile) {
      const changed = hoveredTile?.x !== tile?.x || hoveredTile?.y !== tile?.y;
      hoveredTile = tile ? { x: tile.x, y: tile.y } : null;
      if (changed) dirty = true;
      return changed;
    },
    tick,
    beginFrame,
    markPerf,
    finishFrame,
    practiceBounds: () => neighbors.bounds,
    tendedHoleId: () => tendedHole,
    playerShotLanding: () => landingProjection ? { landing: { ...landingProjection.landing }, from: { ...landingProjection.from },
      rollEnd: landingProjection.rollEnd ? { ...landingProjection.rollEnd } : null,
      flight: landingProjection.flight.map(point => ({ ...point })), groundFlight: landingProjection.groundFlight.map(point => ({ ...point })), groundPath: landingProjection.groundPath.map(point => ({ ...point })) } : null,
    playerShotPlayback: () => playerDiagnostics ? { ...playerDiagnostics, point: { ...playerDiagnostics.point }, ball: { ...playerDiagnostics.ball }, shadow: { ...playerDiagnostics.shadow }, ...(playerDiagnostics.golferPoint && { golferPoint: { ...playerDiagnostics.golferPoint } }),
      ...(playerDiagnostics.watcher && { watcher: { ...playerDiagnostics.watcher, point: { ...playerDiagnostics.watcher.point } } }) } : null,
    terrainPreview: () => previewDiagnostics
      ? {
        ...previewDiagnostics,
        materials: [...previewDiagnostics.materials],
        colors: { ...previewDiagnostics.colors },
        ...(previewDiagnostics.fairwayCurve && { fairwayCurve: { ...previewDiagnostics.fairwayCurve } }),
      }
      : null,
  };
}
