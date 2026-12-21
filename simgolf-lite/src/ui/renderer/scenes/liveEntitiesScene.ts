import { ballCover, drawBall, type BallCover } from "./ballCover";
import { drawReliefSpot } from "./reliefSpot";
import { paintStandingBag } from "./standingBagInk";
import { practiceFigure } from "./practiceGolferInk";
import { flagBounds, greenLabel, silhouette, type Box } from "./greenLayout";
import { getPinPosition } from "../../../game/models/courseSetup";
import { createVendorLabels } from "./vendorLabels";
import { arrivalNote, vendorExchange } from "../../courseEncounterNotes";
import { drawGolferRefreshment, golferRefreshmentPose, handoffStep, serviceFrames } from "./golferRefreshment";
import { createVendorScene } from "./refreshmentHandoff";
import { translateCurrent } from "../../../i18n/core";
import { ballTerrainAt } from "../../../game/render/bunkerContact";
import type { BallCourse } from "../../../game/geometry/bunkerContact";
import { greenAddressRenderPoint, greenMotionRenderPoint, greenRenderElevation, greenShotRenderPoint } from "../../../game/render/greenShotAlignment";
import { createGreenRolloutHeightSampler } from "../../../game/greens/greenRollout";
import { crossingSurface } from "../../../game/render/crossingSurface";
import { destroySceneSubtree } from "../../../game/render/destroySceneSubtree";
import * as PIXI from "pixi.js";
import type { GolferRenderData, LiveBallMotionV1 } from "../../../game/live/types";
import { cartPassengers, isCartTravel } from "../../../game/live/mixedCompany";
import type { Terrain } from "../../../game/models/types";
import { ELEVATION_STEP_YARDS } from "../../../game/rules/obstacleCollision";
import type { ShotMotionEventKind } from "../../../game/rules/shotMotion";
import { ballFlightPose, landingBehavior, reboundHeightPx } from "../../../game/render/ballFlight";
import { forgetGolfer, recordEmote } from "../../../game/render/emoteFeed";
import {
  EMOTE_STALL_MS,
  createEmoteScheduler,
  emotePresentation,
  feeEmote,
  hazardEmote,
  holeOutEmote,
  moodEmote,
  pruneEmotes,
  resolveOverlaps,
  tryShowEmote,
  type EmoteKind,
} from "../../../game/render/emotes";
import {
  GOLFER_CONTACT_SHADOW,
  advanceGroundedWalkPhase,
  groundedGolferFrame,
} from "../../../game/render/golferGrounding";
import {
  GOLFER_DISPLAY_W,
  GOLFER_FEET_Y,
  GOLFER_FRAME_H,
  GOLFER_FRAME_W,
  REACTION_SEC,
  WALK_STRIDES_PER_TILE,
  facingOctant,
  golferFrameName,
  golferPose,
  golferTint,
  golferVariant,
  reactionFor,
  type GolferReaction,
} from "../../../game/render/golferSprites";
import { entityDepth } from "../../../game/render/objectPlacement";
import { ELEVATION_STEP_PX, tileCenterIso, type IsoRotation } from "../../../game/render/iso";
import {
  MAX_ACTIVE_IMPACTS,
  MAX_ACTIVE_RIPPLES,
  appendBoundedEffect,
} from "../../../game/render/worldEffects";
import {
  getGolferFrame,
  golfersAtlasReady,
} from "../../../render/atlas";
import type { RenderSnapshot } from "../RenderSnapshot";
import type { RenderSceneSystem } from "../SceneSystemHost";
import type { ViewportFollowFocus } from "../viewportInputController";

function retainedImpactTerrain(motion: LiveBallMotionV1, kind: ShotMotionEventKind): string | null {
  if (kind === "collision") return motion.collisionTerrain;
  if (kind === "first_contact") return motion.contactTerrain;
  if ((kind === "rest" || kind === "hole_out") && (motion.groundRestTerrain === "water" || motion.groundRestTerrain === "wetland")) {
    return motion.groundRestTerrain;
  }
  return null;
}

function golferRenderPoint(course: BallCourse, golfer: GolferRenderData, quality: RenderSnapshot["graphicsQuality"]) {
  const address = golfer.ballMotion
    ? golfer.segKind === "flight" ? golfer.ballMotion.events[0]?.point
      : golfer.ballMotion.pose.reliefPosition ?? golfer.ballMotion.events.at(-1)?.point
    : golfer.ballX != null && golfer.ballY != null ? { x: golfer.ballX, y: golfer.ballY } : null;
  return address ? greenAddressRenderPoint(course, golfer, address, quality) : golfer;
}

interface GolferEntry {
  bag?: PIXI.Graphics;
  greenAside?: { shot: string; line: GolferRenderData["courseRemark"]; hole?: string; until: number };
  remark?: { line: GolferRenderData["courseRemark"]; until: number };
  holder: PIXI.Container;
  ball: PIXI.Graphics;
  ballCover: BallCover;
  ballShadow: PIXI.Graphics;
  lastBall: { x: number; y: number } | null;
  prevBallIso: { x: number; y: number } | null;
  ballLanded: boolean;
  motionShotId: string | null;
  motionEventCursor: number;
  motionLastImpact: string | null;
  reliefMarker: PIXI.Graphics | null;
  emote: {
    lastScored: number;
    prevMood: number;
    feeChecked: boolean;
    lastPos: { x: number; y: number };
    stillSinceMs: number;
  };
  sprite: {
    shadow: PIXI.Graphics;
    ring: PIXI.Graphics;
    base: PIXI.Sprite;
    tintLayer: PIXI.Sprite;
    variant: number;
    tint: number;
    lastFrame: string;
    walkPhase: number;
    lastStrideMs: number;
    lastPos: { x: number; y: number } | null;
    dirX: number;
    dirY: number;
    reaction: GolferReaction | null;
    reactionUntil: number;
    lastScored: number;
  } | null;
  green?: { ink: PIXI.Graphics; figure: ReturnType<typeof practiceFigure> };
  refreshment: { ink: PIXI.Graphics; pose: string } | null;
  dot: {
    body: PIXI.Graphics;
    lastColor: string;
    lastMoodBucket: number;
  } | null;
}

interface LiveEntityAuthority {
  readonly course: RenderSnapshot["course"];
  readonly effectiveTiles: readonly Terrain[];
  readonly rotation: IsoRotation;
  readonly deckHeightAt: RenderSnapshot["surfaceHeightAt"];
  readonly surfaceHeightAt: RenderSnapshot["surfaceHeightAt"];
  readonly physicalHeightAt: (point: { x: number; y: number }) => number;
  readonly reducedMotion: boolean;
  readonly graphicsQuality: RenderSnapshot["graphicsQuality"];
}

export interface LiveEntityLayers {
  readonly objects: PIXI.Container;
  readonly terrainDecals: PIXI.Container;
  readonly fx: PIXI.Container;
  readonly screenOverlay: PIXI.Container;
}

export interface LiveEntityCullBounds {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface LiveEntityPopulation {
  readonly generation: symbol;
  readonly vendors?: readonly import("../../../game/live/vendorPatrol").VendorFrame[];
  readonly golfers: readonly GolferRenderData[];
}

export interface LiveEntityTickInput {
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
  readonly nowMs: number;
  readonly animationsEnabled: boolean;
  readonly golfers: readonly GolferRenderData[];
  /** Visibility only; matching population data comes from readPopulation when supplied. */
  readonly renderGolfers?: boolean;
  readonly selectedGolferId?: number | null;
  readonly followSelected?: boolean;
  readonly cullBounds: LiveEntityCullBounds;
  readonly worldPointToScreen: (x: number, y: number, elevation?: number) => { x: number; y: number };
  readonly followCamera: (x: number, y: number, focus?: ViewportFollowFocus) => void;
  readonly startleAtmosphere: (point: { x: number; y: number }, nowMs: number) => void;
  /** Preserves the legacy ordering: golfer retirement -> M51 mobility -> emotes. */
  readonly tickMobilityEntities: () => void;
}

export interface LiveEntityDiagnostics {
  readonly golfers: number;
  readonly bubbles: number;
  readonly ripples: number;
  readonly impacts: number;
}

export interface GolferGroundingDiagnostics {
  readonly golfer: Pick<GolferRenderData, "x" | "y" | "segKind" | "segT">;
  readonly sample: { x: number; y: number; elevation: number };
  readonly expected: { x: number; y: number; depth: number };
  readonly holder: { x: number; y: number; depth: number; visible: boolean };
  readonly feet: { x: number; y: number; anchorY: number } | null;
  readonly shadow: { label: string; x: number; y: number; alpha: number } | null;
  readonly sprite: { walkPhase: number; frame: string } | null;
  readonly poolCount: number;
  readonly activeEffects: number;
}

export interface LiveEntitiesSceneSystem extends RenderSceneSystem {
  readonly id: "liveEntities";
  tickEffects(nowMs: number, animationsEnabled: boolean): void;
  tickEntities(input: LiveEntityTickInput): void;
  diagnostics(): LiveEntityDiagnostics;
  golferGrounding(id: number, golfers: readonly GolferRenderData[]): GolferGroundingDiagnostics | null;
}

export interface LiveEntitiesSceneDependencies {
  readonly readPopulation?: () => LiveEntityPopulation;
  readonly atlasReady?: () => boolean;
  readonly golferFrame?: (frame: string) => PIXI.Texture | undefined;
  readonly createContainer?: () => PIXI.Container;
  readonly createGraphics?: () => PIXI.Graphics;
  readonly createSprite?: () => PIXI.Sprite;
  readonly createText?: (options: PIXI.TextOptions) => PIXI.Text;
}

function buildEmoteBubble(
  kind: EmoteKind,
  dependencies: Required<Pick<LiveEntitiesSceneDependencies, "createContainer" | "createGraphics" | "createText">>,
): PIXI.Container {
  const container = dependencies.createContainer();
  const graphic = dependencies.createGraphics();
  graphic.circle(-5, -2, 1.6);
  graphic.fill({ color: 0xffffff, alpha: 0.95 });
  graphic.stroke({ width: 1, color: 0x4a4a40, alpha: 0.9 });
  graphic.circle(-8, -7, 2.4);
  graphic.fill({ color: 0xffffff, alpha: 0.95 });
  graphic.stroke({ width: 1, color: 0x4a4a40, alpha: 0.9 });
  graphic.roundRect(-16, -38, 32, 26, 9);
  graphic.fill({ color: 0xffffff, alpha: 0.96 });
  graphic.stroke({ width: 1.5, color: 0x4a4a40, alpha: 0.95 });
  container.addChild(graphic);

  const icon = dependencies.createGraphics();
  const centerY = -25;
  switch (kind) {
    case "star":
      icon.star(0, centerY, 5, 9, 4.2);
      icon.fill(0xe8c15a);
      icon.stroke({ width: 1, color: 0x8a6d2a });
      break;
    case "happy":
    case "angry": {
      icon.circle(0, centerY, 8);
      icon.fill(kind === "happy" ? 0xffd75e : 0xef8354);
      icon.stroke({ width: 1, color: 0x8a6d2a });
      icon.circle(-2.8, centerY - 2, 1.2);
      icon.circle(2.8, centerY - 2, 1.2);
      icon.fill(0x4a3b1e);
      if (kind === "happy") {
        const start = Math.PI * 0.15;
        icon.moveTo(4.2 * Math.cos(start), centerY + 0.5 + 4.2 * Math.sin(start));
        icon.arc(0, centerY + 0.5, 4.2, start, Math.PI * 0.85);
      } else {
        const start = Math.PI * 1.2;
        icon.moveTo(4.2 * Math.cos(start), centerY + 6 + 4.2 * Math.sin(start));
        icon.arc(0, centerY + 6, 4.2, start, Math.PI * 1.8);
      }
      icon.stroke({ width: 1.4, color: 0x4a3b1e });
      break;
    }
    case "storm":
      icon.circle(-4, centerY - 1, 4.4);
      icon.circle(1.5, centerY - 3, 5);
      icon.circle(5.5, centerY, 3.6);
      icon.fill(0x6b7280);
      icon.stroke({ width: 1, color: 0x3f4650 });
      icon.poly([1.5, centerY + 2, -1.5, centerY + 7, 0.5, centerY + 7, -1.5, centerY + 12, 3.5, centerY + 6, 1.5, centerY + 6, 3.5, centerY + 2]);
      icon.fill(0xffd75e);
      break;
    default: {
      const text = dependencies.createText({
        text: kind === "zzz" ? "Zz" : kind === "alert" ? "!" : "$",
        style: {
          fontFamily: "Arial, sans-serif",
          fontWeight: "900",
          fontSize: kind === "zzz" ? 13 : 16,
          fill: kind === "cashGood" ? 0x2f8a4a : kind === "cashBad" || kind === "alert" ? 0xc0392b : 0x4a5568,
        },
      });
      text.anchor.set(0.5);
      text.position.set(0, centerY);
      container.addChild(text);
      break;
    }
  }
  container.addChild(icon);
  return container;
}

/** Owns the live golfer, ball, emote, and bounded transient Pixi resources. */
export function createLiveEntitiesSceneSystem(
  layers: LiveEntityLayers,
  dependencies: LiveEntitiesSceneDependencies = {},
): LiveEntitiesSceneSystem {
  const atlasReady = dependencies.atlasReady ?? golfersAtlasReady;
  const golferFrame = dependencies.golferFrame ?? getGolferFrame;
  const createContainer = dependencies.createContainer ?? (() => new PIXI.Container());
  const createGraphics = dependencies.createGraphics ?? (() => new PIXI.Graphics());
  const createSprite = dependencies.createSprite ?? (() => new PIXI.Sprite());
  const createText = dependencies.createText ?? ((options) => new PIXI.Text(options));
  const bubbleDependencies = { createContainer, createGraphics, createText };
  const readPopulation = dependencies.readPopulation;
  const initialPopulation = readPopulation?.();
  let populationGeneration = initialPopulation?.generation;
  // Fee processing follows the current unfiltered population, independently of visibility.
  const feeProcessedIds = new Set(initialPopulation?.golfers.map((golfer) => golfer.id));

  let authority: LiveEntityAuthority | null = null;
  const pool = new Map<number, GolferEntry>();
  let followLanding: { id: number; holeId: string | undefined; x: number; y: number; company: boolean; launch?: { x: number; y: number } } | null = null;
  const bubbles = new Map<number, PIXI.Container>();
  // A single display caption. Score/hazard icons have priority, and the
  // speaker always comes from a witnessed action or committed sale.
  let caption: PIXI.Text | undefined;
  let reply: { id: number; receipt: string; until: number } | undefined;
  const vendorLabels = createVendorLabels(layers.screenOverlay, createText);
  const vendors = createVendorScene(layers.objects, createGraphics, 1.65);
  let scheduler = createEmoteScheduler();
  let simMovingAt = 0;
  let ripples: Array<{ x: number; y: number; t0: number; e?: number }> = [];
  let impacts: Array<{ kind: "sand" | "grass" | "check"; x: number; y: number; e: number; t0: number }> = [];
  let effectGraphics: PIXI.Graphics | null = null;

  let physicalCourse: RenderSnapshot["course"] | null = null;
  let physicalSurface: ReturnType<typeof createGreenRolloutHeightSampler> | null = null;
  const cacheAuthority = (snapshot: RenderSnapshot) => {
    if (physicalCourse !== snapshot.course) { physicalCourse = snapshot.course; physicalSurface = null; }
    authority = {
      course: snapshot.course,
      effectiveTiles: snapshot.effectiveTiles,
      rotation: snapshot.rotation,
      deckHeightAt: crossingSurface(snapshot.course, snapshot.surfaceHeightAt),
      surfaceHeightAt: snapshot.surfaceHeightAt,
      physicalHeightAt: point => {
        physicalSurface ??= createGreenRolloutHeightSampler(snapshot.course, snapshot.course.greenSurface);
        return physicalSurface(point);
      },
      reducedMotion: snapshot.reducedMotion,
      graphicsQuality: snapshot.graphicsQuality,
    };
  };

  const destroyEntry = (id: number, entry: GolferEntry, recordDeparture: boolean) => {
    entry.holder.parent?.removeChild(entry.holder);
    entry.ball.parent?.removeChild(entry.ball);
    entry.ballShadow.parent?.removeChild(entry.ballShadow);
    entry.bag?.parent?.removeChild(entry.bag);
    entry.bag?.destroy();
    entry.green?.figure.destroy();
    destroySceneSubtree(entry.holder);
    entry.ball.destroy();
    entry.ballShadow.destroy();
    entry.reliefMarker?.parent?.removeChild(entry.reliefMarker);
    entry.reliefMarker?.destroy();
    pool.delete(id);
    if (recordDeparture) forgetGolfer(id);
  };

  const clearPopulation = (recordDeparture = false) => {
    for (const [id, entry] of pool) destroyEntry(id, entry, recordDeparture);
    for (const container of bubbles.values()) {
      container.parent?.removeChild(container);
      destroySceneSubtree(container);
    }
    bubbles.clear();
    vendors.reset();
    vendorLabels.reset();
    reply = undefined;
    if (caption) {
      caption.parent?.removeChild(caption);
      caption.destroy();
      caption = undefined;
    }
    effectGraphics?.clear();
    scheduler = createEmoteScheduler();
    simMovingAt = 0;
    ripples = [];
    impacts = [];
    followLanding = null;
  };

  const clear = () => {
    clearPopulation();
    feeProcessedIds.clear();
    effectGraphics?.parent?.removeChild(effectGraphics);
    effectGraphics?.destroy();
    effectGraphics = null;
    authority = null;
  };

  const ensureEffects = () => {
    if (effectGraphics) return effectGraphics;
    effectGraphics = createGraphics();
    layers.fx.addChild(effectGraphics);
    return effectGraphics;
  };

  const tickEffects = (nowMs: number, animationsEnabled: boolean) => {
    if (!authority) return;
    const { rotation } = authority;
    const graphic = ensureEffects();
    graphic.clear();
    if (ripples.length > 0) {
      ripples = ripples.filter((ripple) => nowMs - ripple.t0 < 750);
      for (const ripple of ripples) {
        const progress = animationsEnabled ? (nowMs - ripple.t0) / 750 : 0.45;
        const center = tileCenterIso(ripple.x, ripple.y, ripple.e ?? 0, rotation);
        const radius = 4 + progress * 12;
        graphic.ellipse(center.x, center.y, radius, radius / 2);
        graphic.stroke({ width: 1.5 * (1 - progress) + 0.5, color: 0xe9f4ff, alpha: 0.8 * (1 - progress) });
        if (progress < 0.3) {
          graphic.circle(center.x, center.y - 2, 2.5 * (1 - progress / 0.3));
          graphic.fill({ color: 0xffffff, alpha: 0.7 });
        }
      }
    }
    if (impacts.length > 0) {
      impacts = impacts.filter((impact) => nowMs - impact.t0 < 600);
      for (const impact of impacts) {
        const progress = (nowMs - impact.t0) / 600;
        const center = tileCenterIso(impact.x, impact.y, impact.e, rotation);
        const fade = 1 - progress;
        if (impact.kind === "sand") {
          for (let index = 0; index < 6; index++) {
            const angle = (index / 6) * Math.PI * 2 + 0.5;
            const radius = 2 + progress * 9;
            graphic.circle(center.x + Math.cos(angle) * radius, center.y - 2 - progress * 7 + Math.sin(angle) * radius * 0.4, 1.6 * fade + 0.4);
            graphic.fill({ color: 0xd7c48a, alpha: 0.85 * fade });
          }
        } else if (impact.kind === "grass") {
          for (let index = 0; index < 4; index++) {
            const angle = (index / 4) * Math.PI * 2 + 1.1;
            const radius = 1.5 + progress * 6;
            graphic.circle(center.x + Math.cos(angle) * radius, center.y - 1 - progress * 5 + Math.sin(angle) * radius * 0.4, 1.1 * fade + 0.3);
            graphic.fill({ color: 0x3e8a44, alpha: 0.8 * fade });
          }
        } else {
          // A white impact ring on the green reads as a second cup.
          // Let a pair of short grass flecks disperse clear of the ball.
          const spread = 2.5 + progress * 4;
          graphic.circle(center.x - spread, center.y - 1 - progress * 3, 0.85 * fade);
          graphic.circle(center.x + spread, center.y - 2 - progress * 4, 0.65 * fade);
          graphic.fill({ color: 0xb6d784, alpha: 0.65 * fade });
        }
      }
    }
  };

  const tickEntities = (input: LiveEntityTickInput) => {
    if (!authority) return;
    const population = readPopulation?.();
    if (population && population.generation !== populationGeneration) {
      clearPopulation(true);
      feeProcessedIds.clear();
      populationGeneration = population.generation;
    }
    if (population && feeProcessedIds.size) {
      const present = new Set(population.golfers.map((golfer) => golfer.id));
      for (const id of feeProcessedIds) if (!present.has(id)) feeProcessedIds.delete(id);
    }
    const golfers = population
      ? input.renderGolfers === false ? [] : population.golfers
      : input.golfers;
    // A shift continues between tee times, even with an empty golfer pool.
    const staff = input.renderGolfers === false ? [] : population?.vendors ?? [];
    const stationary = authority.reducedMotion || !input.animationsEnabled;
    const frames = staff.map(frame => {
      const guest = frame.guestId == null ? undefined : golfers.find(g => g.id === frame.guestId);
      if (!guest) return frame;
      const progress = guest.handoffProgress;
      const foot = progress == null ? frame : handoffStep(frame, guest, authority!.rotation, stationary ? .5 : progress);
      const vendorFoot = groundedGolferFrame(foot.x, foot.y, authority!.rotation, authority!.deckHeightAt).screen;
      const guestFoot = groundedGolferFrame(guest.x, guest.y, authority!.rotation, authority!.deckHeightAt).screen;
      return { ...frame, x: foot.x, y: foot.y, dx: guest.x - foot.x, dy: guest.y - foot.y,
        handoffProgress: guest.handoffProgress, moving: false,
        contact: { x: (guestFoot.x - vendorFoot.x) / 2, y: (guestFoot.y - vendorFoot.y) / 2 - 19 } };
    });
    vendors.tick(frames, authority.rotation, authority.deckHeightAt, stationary, input.cullBounds, input.nowMs);
    if (frames.length && input.viewportWidth && input.viewportHeight) {
      const project = (p: { x: number; y: number }) =>
        input.worldPointToScreen(p.x + .5, p.y + .5, authority!.deckHeightAt(p.x + .5, p.y + .5));
      const protectedPoints = golfers.flatMap(g => {
        const foot = project(g);
        const points = [foot, { x: foot.x, y: foot.y - 30 * layers.objects.parent!.scale.x }];
        if (g.ballX != null && g.ballY != null) points.push(project({ x: g.ballX, y: g.ballY }));
        return points;
      });
      vendorLabels.tick(frames, project, translateCurrent, { width: input.viewportWidth, height: input.viewportHeight },
        input.selectedGolferId == null ? undefined : { right: 320, bottom: input.viewportHeight }, protectedPoints);
    } else vendorLabels.hide();
    if (golfers.length === 0 && pool.size === 0 && bubbles.size === 0 && scheduler.active.length === 0) {
      input.tickMobilityEntities();
      return;
    }
    tickGolferEntities(input, authority, golfers, population != null, frames);
  };

  function tickGolferEntities(
    input: LiveEntityTickInput,
    { course, effectiveTiles, rotation, surfaceHeightAt, deckHeightAt, physicalHeightAt, reducedMotion, graphicsQuality }: LiveEntityAuthority,
    golfers: readonly GolferRenderData[],
    trackPopulation: boolean,
    staff: NonNullable<LiveEntityPopulation["vendors"]>,
  ) {
    const {
      nowMs,
      animationsEnabled,
      selectedGolferId,
      followSelected,
      cullBounds,
      worldPointToScreen,
      followCamera,
      startleAtmosphere,
      tickMobilityEntities,
    } = input;
    if (!followSelected || reducedMotion || !golfers.some((golfer) => golfer.id === selectedGolferId && !golfer.leavingCourse)) {
      followLanding = null;
    }
    const lieCourse = { width: course.width, height: course.height, tiles: effectiveTiles, obstacles: course.obstacles };
    const seen = new Set<number>();
    let speaker: GolferRenderData | undefined;
    let attendant: (typeof staff)[number] | undefined;
    const golferById = new Map<number, GolferRenderData>();
    const cartGroups = new Map<string, GolferRenderData[]>();
    for (const golfer of golfers) if (golfer.mobilityUnitId && golfer.mobilityUnitMode === "riding_cart") {
      const riders = cartGroups.get(golfer.mobilityUnitId) ?? [];
      riders.push(golfer); cartGroups.set(golfer.mobilityUnitId, riders);
    }
    const seated = new Set([...cartGroups.values()].flatMap(riders => cartPassengers(riders).map(rider => rider.id)));
    if (animationsEnabled && !reducedMotion) {
      for (const g of golfers) if (g.cartTransfer) seated.add(g.id);
    }
    for (const golfer of golfers) {
      seen.add(golfer.id);
      let entry = pool.get(golfer.id);
      if (!entry) {
        const holder = createContainer();
        const ball = createGraphics();
        drawBall(ball, 0, 0, null);
        ball.visible = false;
        const ballShadow = createGraphics();
        ballShadow.ellipse(0, 0, 3.2, 1.5);
        ballShadow.fill({ color: 0x000000, alpha: 0.4 });
        ballShadow.visible = false;
        layers.terrainDecals.addChild(ballShadow);
        layers.objects.addChild(holder, ball);
        entry = {
          holder,
          ball,
          ballShadow,
          ballCover: null,
          lastBall: null,
          prevBallIso: null,
          ballLanded: false,
          motionShotId: null, motionEventCursor: 0, motionLastImpact: null, reliefMarker: null,
          emote: {
            lastScored: golfer.scoredHoles,
            prevMood: golfer.mood,
            feeChecked: feeProcessedIds.has(golfer.id),
            lastPos: { x: golfer.x, y: golfer.y },
            stillSinceMs: nowMs,
          },
          sprite: null,
          refreshment: null,
          dot: null,
        };
        if (atlasReady()) {
          const shadow = createGraphics();
          shadow.label = "golfer-contact-shadow";
          shadow.position.set(GOLFER_CONTACT_SHADOW.x, GOLFER_CONTACT_SHADOW.y);
          shadow.ellipse(0, 0, GOLFER_CONTACT_SHADOW.radiusX, GOLFER_CONTACT_SHADOW.radiusY);
          shadow.fill({ color: 0x000000, alpha: GOLFER_CONTACT_SHADOW.alpha });
          const ring = createGraphics();
          ring.ellipse(0, 0, 10, 4.5);
          ring.stroke({ width: 1, color: 0xffffff, alpha: 0.42 });
          ring.visible = false;
          const scale = GOLFER_DISPLAY_W / GOLFER_FRAME_W;
          const base = createSprite();
          base.anchor.set(0.5, GOLFER_FEET_Y / GOLFER_FRAME_H);
          base.scale.set(scale);
          const tintLayer = createSprite();
          tintLayer.anchor.set(0.5, GOLFER_FEET_Y / GOLFER_FRAME_H);
          tintLayer.scale.set(scale);
          tintLayer.tint = golferTint(golfer.color, golfer.id);
          holder.addChild(shadow, ring, base, tintLayer);
          entry.sprite = {
            shadow,
            ring,
            base,
            tintLayer,
            variant: golferVariant(golfer.archetype, golfer.id),
            tint: tintLayer.tint,
            lastFrame: "",
            walkPhase: 0,
            lastStrideMs: nowMs,
            lastPos: null,
            dirX: golfer.dirX,
            dirY: golfer.dirY,
            reaction: null,
            reactionUntil: 0,
            lastScored: golfer.scoredHoles,
          };
        } else {
          const body = createGraphics();
          holder.addChild(body);
          entry.dot = { body, lastColor: "", lastMoodBucket: -1 };
        }
        pool.set(golfer.id, entry);
      }
      golferById.set(golfer.id, golfer);

      const emote = entry.emote;
      const selected = selectedGolferId === golfer.id;
      const showEmote = (kind: EmoteKind | null) => {
        if (kind && tryShowEmote(scheduler, golfer.id, kind, nowMs, selected)) {
          recordEmote(golfer.id, kind, nowMs);
        }
      };
      if (Math.hypot(golfer.x - emote.lastPos.x, golfer.y - emote.lastPos.y) > 1e-4) {
        emote.lastPos = { x: golfer.x, y: golfer.y };
        emote.stillSinceMs = nowMs;
        simMovingAt = nowMs;
      }
      if (golfer.scoredHoles > emote.lastScored) {
        emote.lastScored = golfer.scoredHoles;
        // A train of identical par bubbles can cover the waiting pair.
        // Retain the selected player's result and all non-par scores.
        if (!golfer.greenExit || selected || golfer.lastHoleDelta !== 0) {
          showEmote(holeOutEmote(golfer.lastHoleDelta));
        }
      }
      showEmote(moodEmote(emote.prevMood, golfer.mood));
      emote.prevMood = golfer.mood;
      if (!emote.feeChecked) {
        emote.feeChecked = true;
        if (trackPopulation) feeProcessedIds.add(golfer.id);
        if (!golfer.arrival && golfer.scoredHoles === 0) showEmote(feeEmote(course.baseGreenFee, golfer.id));
      }
      if (
        golfer.segKind !== "flight"
        && !golfer.detour && !golfer.greenExit && !golfer.socialPose && !golfer.groupAttention
        && !golfer.shot
        && nowMs - emote.stillSinceMs > EMOTE_STALL_MS
        && nowMs - simMovingAt < 400
      ) {
        emote.stillSinceMs = nowMs;
        showEmote("zzz");
      }

      const renderedGolfer = golferRenderPoint(lieCourse, golfer, graphicsQuality);
      const grounded = groundedGolferFrame(renderedGolfer.x, renderedGolfer.y, rotation, deckHeightAt);
      const center = grounded.screen;
      entry.holder.position.set(center.x, center.y);
      const offscreen = center.x < cullBounds.left || center.x > cullBounds.right || center.y < cullBounds.top || center.y > cullBounds.bottom;
      entry.holder.visible = !offscreen;
      if (entry.bag) entry.bag.visible = false;
      if (entry.refreshment) entry.refreshment.ink.visible = false;
      if (entry.green) entry.green.ink.visible = false;
      const serviceHost = golfer.detourKind === "cart" && golfer.detour === "service"
        && golfer.handoffProgress != null && golfer.refreshment?.result === "served"
        && (!golfer.refreshment.vendorId || golfer.refreshment.vendorId === golfer.vendorId)
        && !golfer.shot && golfer.segKind === "pause"
        ? staff.find(v => v.guestId === golfer.id && v.id === golfer.vendorId) : undefined;
      const replyReaction = golfer.vendorOffer?.phase === "reply" && golfer.refreshment?.result !== "served"
        && (golfer.refreshment?.reaction === "doubleTake" || golfer.refreshment?.reaction === "chuckle");
      const gestureHost = serviceHost ?? (replyReaction && !golfer.shot && golfer.segKind === "pause"
        ? staff.find(v => v.guestId === golfer.id && v.id === golfer.vendorId) : undefined);
      // A short aside should not linger for half a fairway in walking time.
      if (entry.remark?.line !== golfer.courseRemark) {
        entry.remark = golfer.courseRemark ? { line: golfer.courseRemark, until: nowMs + 3100 } : undefined;
      }
      // Let a short gesture finish while the spectator's words are still
      // readable. Never delay the next player or carry a line to a new hole.
      const reaction = golfer.greenResponse;
      if (offscreen || golfer.shot || golfer.detour || golfer.vendorOffer || golfer.leavingCourse
        || golfer.courseRemark || entry.greenAside?.hole !== golfer.currentHoleId) entry.greenAside = undefined;
      if (!offscreen && reaction?.remark && reaction.shotId !== entry.greenAside?.shot) {
        entry.greenAside = { shot: reaction.shotId, line: reaction.remark, hole: golfer.currentHoleId, until: nowMs + 1950 };
      }
      const aside = entry.greenAside && nowMs < entry.greenAside.until ? entry.greenAside.line : undefined;
      const speaking = aside || golfer.courseRemark && (!followSelected || nowMs < (entry.remark?.until ?? 0));
      if (!offscreen && !golfer.shot && (!speaker || selected || (speaker.id !== selectedGolferId && !attendant))) {
        const host = golfer.vendorOffer || serviceHost
          ? staff.find(v => v.guestId === golfer.id && v.id === golfer.vendorId) : undefined;
        if (host || (!speaker || selected) && (speaking || golfer.arrival?.leader)) {
          speaker = aside && !host ? { ...golfer, courseRemark: aside } : golfer;
          attendant = host;
        }
      }
      if (!offscreen && entry.holder.zIndex !== grounded.depth) entry.holder.zIndex = grounded.depth;

      if (offscreen && entry.sprite) {
        // A later reveal is a fresh pose, not catch-up gait or a replay of a score.
        entry.sprite.lastPos = null;
        entry.sprite.reaction = null;
        entry.sprite.lastScored = golfer.scoredHoles;
      }
      let atlasGesture = false;
      if (!offscreen && entry.sprite) {
        const sprite = entry.sprite;
        sprite.base.visible = sprite.tintLayer.visible = sprite.shadow.visible = !seated.has(golfer.id);
        if (golfer.scoredHoles > sprite.lastScored) {
          sprite.lastScored = golfer.scoredHoles;
          const reaction = reactionFor(golfer.lastHoleDelta);
          if (reaction) {
            sprite.reaction = reaction;
            sprite.reactionUntil = nowMs + REACTION_SEC * 1000;
          }
        }
        if (!animationsEnabled || golfer.shot || golfer.segKind === "walk" || nowMs >= sprite.reactionUntil) sprite.reaction = null;
        const riding = isCartTravel(golfer);
        const teeTransition = golfer.teeCompany?.role === "approaching" || golfer.teeCompany?.role === "clearing";
        const displayWalking = golfer.steppingAside || (teeTransition && golfer.teeCompany?.moving);
        const waiting = golfer.bridgeWaiting || golfer.heldForGroup || golfer.greenExit?.phase === "waiting";
        const response = animationsEnabled && !reducedMotion ? golfer.followReaction : undefined;
        const poseSegment = waiting || response ? "pause" : displayWalking ? "walk" : golfer.segKind;
        const previousPhase = sprite.walkPhase;
        sprite.walkPhase = advanceGroundedWalkPhase(
          sprite.walkPhase,
          sprite.lastPos,
          golfer,
          riding || !animationsEnabled ? null : poseSegment,
          WALK_STRIDES_PER_TILE / (golfer.gait?.stride ?? 1),
          nowMs - sprite.lastStrideMs,
        );
        // The simulation publishes at a fixed rate. Frames between updates
        // must not consume the next step's time on high-refresh displays.
        if (sprite.walkPhase !== previousPhase || !sprite.lastPos || riding
          || !animationsEnabled || poseSegment !== "walk") sprite.lastStrideMs = nowMs;
        sprite.lastPos = { x: golfer.x, y: golfer.y };
        const preShotPose = animationsEnabled && !displayWalking && !golfer.shot && poseSegment === "pause"
          ? (golfer.bridgeWaiting ? "lean" : golfer.preShotPose) : undefined;
        const socialPose = response && response.kind !== "cheer" ? response.kind :
          animationsEnabled && !reducedMotion && !golfer.shot && !riding
            && poseSegment === "pause" && !displayWalking ? golfer.socialPose : undefined;
        const sighting = preShotPose === "read" || preShotPose === "sight" || socialPose
          || golfer.socialPartnerId != null;
        const attention = animationsEnabled && !sighting && !displayWalking && !golfer.shot ? golfer.groupAttention : undefined;
        const dirX = attention ? attention.targetX - golfer.x : golfer.dirX;
        const dirY = attention ? attention.targetY - golfer.y : golfer.dirY;
        if (dirX !== 0 || dirY !== 0) {
          sprite.dirX = dirX;
          sprite.dirY = dirY;
        }
        // Count-only automatic finishes have no retained putt motion. Never
        // wind up for an inferred stroke or reuse the previous motion owner.
        const retainedPutt = golfer.addressingPutt || golfer.ballMotion?.active && golfer.ballMotion.identity.club === "Putter";
        const shot = teeTransition || golfer.shot === "putt" && !retainedPutt ? null : golfer.shot;
        const pose = golferPose({
          segKind: riding || !animationsEnabled ? null : poseSegment,
          segT: golfer.ballMotion?.followThroughT ?? golfer.teeCompany?.addressT ?? golfer.fairwayAddressT ?? golfer.segT,
          segDurationMinutes: golfer.segDurationMinutes,
          shot: animationsEnabled ? shot : null,
          facingOct: facingOctant(sprite.dirX, sprite.dirY, rotation),
          walkPhase: animationsEnabled ? sprite.walkPhase : 0,
          timeSec: animationsEnabled && !riding
            ? (golfer.presentationMinute ?? nowMs / 1000) + (golfer.id % 17) * .17 : 0,
          easyStride: !!golfer.gait && (golfer.gait.speed < .94 || golfer.gait.fatigue >= .58),
          talking: !reducedMotion && golfer.walkTalk,
          clubProgress: animationsEnabled && !reducedMotion ? golfer.clubProgress : undefined,
          compactSwing: golfer.compactSwing,
          shortWalk: displayWalking || golfer.greenExit?.phase === "clearing" || golfer.shortWalk,
          watchingPartner: attention != null,
          patience: !reducedMotion && !riding && !gestureHost && !golfer.detour && !golfer.vendorOffer
            && !golfer.greenAction && !golfer.courseRemark && !waiting ? golfer.patience : undefined,
          resting: (golfer.gait?.fatigue ?? 0) > .62,
          preShotPose,
          socialPose,
          socialProgress: response?.progress ?? golfer.socialProgress,
          reaction: response?.kind === "cheer" ? "cheer" : sprite.reaction,
          reactionProgress: response?.progress ?? 1 - (sprite.reactionUntil - nowMs) / (REACTION_SEC * 1000),
        });
        if (gestureHost && !seated.has(golfer.id)) {
          const host = groundedGolferFrame(gestureHost.x, gestureHost.y, rotation, deckHeightAt).screen;
          const still = reducedMotion || !animationsEnabled;
          const progress = golfer.vendorOffer?.progress ?? 0;
          const col = serviceHost
            ? serviceFrames(golfer.handoffProgress!, still, golfer.refreshment?.reaction).drink
            : still || progress < .2 || progress > .78 ? 16 : golfer.refreshment?.reaction === "chuckle" ? 18 : 17;
          const gesture = { anim: "drink" as const, col, row: 0, mirror: host.x > center.x };
          if (golferFrame(golferFrameName(sprite.variant, gesture, false))
            && golferFrame(golferFrameName(sprite.variant, gesture, true))) {
            Object.assign(pose, gesture);
            atlasGesture = true;
          }
        }
        // The selection and long-stride frames already include the clubs.
        if (golfer.standingBag && !gestureHost && !riding && !seated.has(golfer.id)
          && !["choose", "walk", "stroll", "chat"].includes(pose.anim)) {
          if (!entry.bag) {
            entry.bag = createGraphics();
            paintStandingBag(entry.bag);
            layers.objects.addChild(entry.bag);
          }
          const foot = groundedGolferFrame(golfer.standingBag.x, golfer.standingBag.y, rotation, deckHeightAt);
          entry.bag.position.set(foot.screen.x, foot.screen.y);
          entry.bag.zIndex = foot.depth;
          entry.bag.visible = true;
        }
        const frame = golferFrameName(sprite.variant, pose, false);
        if (frame !== sprite.lastFrame) {
          sprite.lastFrame = frame;
          const baseTexture = golferFrame(frame);
          const tintTexture = golferFrame(golferFrameName(sprite.variant, pose, true));
          if (baseTexture) sprite.base.texture = baseTexture;
          if (tintTexture) sprite.tintLayer.texture = tintTexture;
        }
        const flip = pose.mirror ? -1 : 1;
        if (Math.sign(sprite.base.scale.x) !== flip) {
          sprite.base.scale.x = Math.abs(sprite.base.scale.x) * flip;
          sprite.tintLayer.scale.x = Math.abs(sprite.tintLayer.scale.x) * flip;
        }
        // Follow already centers the subject. Keep only one steady selection
        // cue when inspecting someone without following their round.
        sprite.ring.visible = selected && !followSelected;
      } else if (!offscreen && entry.dot) {
        const dot = entry.dot;
        dot.body.visible = !seated.has(golfer.id);
        const moodBucket = Math.round(Math.max(0, Math.min(1, golfer.mood)) * 10);
        if (dot.lastColor !== golfer.color || dot.lastMoodBucket !== moodBucket) {
          dot.lastColor = golfer.color;
          dot.lastMoodBucket = moodBucket;
          dot.body.clear();
          dot.body.ellipse(0, 0, 7, 3.2);
          dot.body.fill({ color: 0x000000, alpha: 0.2 });
          dot.body.circle(0, -7, 5.5);
          dot.body.fill(golfer.color);
          dot.body.stroke({ width: 1.5, color: `hsl(${moodBucket * 12}, 80%, 45%)` });
        }
      }

      const retainedMotion = golfer.ballMotion;
      if (retainedMotion) {
        if (entry.motionShotId !== retainedMotion.identity.shotId) {
          entry.motionShotId = retainedMotion.identity.shotId;
          entry.motionEventCursor = 0;
          entry.motionLastImpact = null;
        }
        // Consume retained contact events exactly once even when a frame skips
        // over contact or the simulation has just left its flight segment.
        while (entry.motionEventCursor < retainedMotion.events.length
          && retainedMotion.events[entry.motionEventCursor].time <= retainedMotion.pose.time) {
          const event = retainedMotion.events[entry.motionEventCursor++];
          if (event.kind === "first_contact" && retainedMotion.identity.club === "Putter") continue;
          const terrain = retainedImpactTerrain(retainedMotion, event.kind);
          if (terrain === null) continue;
          const fx = landingBehavior(terrain as Terrain | null).fx;
          const renderedContact = greenMotionRenderPoint(lieCourse, retainedMotion.events, event.point, event.time, graphicsQuality);
          const key = `${event.point.x}:${event.point.y}:${fx}`;
          if (!fx || entry.motionLastImpact === key) continue;
          entry.motionLastImpact = key;
          if (!animationsEnabled) continue;
          if (fx === "splash") appendBoundedEffect(ripples, { x: renderedContact.x, y: renderedContact.y, e: greenRenderElevation(event.point, renderedContact, event.heightYards / ELEVATION_STEP_YARDS, surfaceHeightAt, event.heightYards / ELEVATION_STEP_YARDS), t0: nowMs }, MAX_ACTIVE_RIPPLES);
          else appendBoundedEffect(impacts, {
            kind: fx, x: renderedContact.x, y: renderedContact.y,
            e: terrain === "sand" ? surfaceHeightAt(renderedContact.x + .5, renderedContact.y + .5)
              : greenRenderElevation(event.point, renderedContact, event.heightYards / ELEVATION_STEP_YARDS, surfaceHeightAt, event.heightYards / ELEVATION_STEP_YARDS),
            t0: nowMs,
          }, MAX_ACTIVE_IMPACTS);
          showEmote(hazardEmote(fx));
          startleAtmosphere(event.point, nowMs);
        }
        const relief = retainedMotion.pose.reliefPosition;
        const reliefEvent = retainedMotion.groundRestTerrain === undefined
          ? retainedMotion.events.find((event) => event.kind === "first_contact")
          : retainedMotion.events.at(-1);
        const showRelief = relief != null && reliefEvent != null && retainedMotion.pose.time >= reliefEvent.time;
        if (showRelief && !entry.reliefMarker) {
          entry.reliefMarker = createGraphics();
          entry.reliefMarker.label = "live-shot-relief-marker";
          drawReliefSpot(entry.reliefMarker, 0, 0);
          layers.terrainDecals.addChild(entry.reliefMarker);
        }
        if (entry.reliefMarker) {
          entry.reliefMarker.visible = showRelief;
          if (showRelief) {
            const marker = tileCenterIso(relief.x, relief.y, surfaceHeightAt(relief.x + .5, relief.y + .5), rotation);
            entry.reliefMarker.position.set(marker.x, marker.y);
          }
        }
      } else if (entry.reliefMarker) entry.reliefMarker.visible = false;

      let ballFocus: { x: number; y: number; elevation: number } | null = null;
      if (golfer.ballX != null && golfer.ballY != null) {
        const from = { x: golfer.x, y: golfer.y };
        const to = golfer.ballToX != null && golfer.ballToY != null
          ? { x: golfer.ballToX, y: golfer.ballToY }
          : { x: golfer.ballX, y: golfer.ballY };
        const distanceTiles = Math.hypot(to.x - from.x, to.y - from.y);
        const impact = golfer.ballLandingX != null && golfer.ballLandingY != null
          ? { x: golfer.ballLandingX, y: golfer.ballLandingY }
          : to;
        const restX = Math.floor(impact.x + 0.5);
        const restY = Math.floor(impact.y + 0.5);
        const nearest = restX >= 0 && restY >= 0 && restX < course.width && restY < course.height
          ? effectiveTiles[restY * course.width + restX] : null;
        const contact = ballTerrainAt(lieCourse, impact);
        const restTerrain = nearest === "sand" || contact === "sand" ? contact as Terrain : nearest;
        const behavior = landingBehavior(restTerrain);
        const shot = golfer.shot ?? "swing";
        let x = golfer.ballX;
        let y = golfer.ballY;
        let heightPx = 0;
        let shadowScale = 1;
        let hidden = false;
        if (retainedMotion?.active) {
          x = retainedMotion.pose.point.x;
          y = retainedMotion.pose.point.y;
          const sink = retainedMotion.events.find((event) => {
            const terrain = retainedImpactTerrain(retainedMotion, event.kind);
            return terrain === "water" || terrain === "wetland";
          });
          hidden = (sink != null && retainedMotion.pose.time >= sink.time)
            || (retainedMotion.pose.time >= 1 && retainedMotion.events.at(-1)?.kind === "hole_out");
        } else if (animationsEnabled && golfer.segKind === "flight") {
          const pose = ballFlightPose(golfer.segT, distanceTiles, shot, behavior);
          if (!golfer.ballUsesResolvedRollout) {
            x = from.x + (to.x - from.x) * pose.groundFrac;
            y = from.y + (to.y - from.y) * pose.groundFrac;
          }
          heightPx = pose.heightPx;
          shadowScale = pose.shadow;
          hidden = pose.hidden;
          const landed = golfer.ballUsesResolvedRollout
            ? golfer.segT >= (golfer.ballRolloutStartT ?? (shot === "putt" ? 0 : 0.72))
            : pose.landed;
          if (landed && !entry.ballLanded) {
            entry.ballLanded = true;
            if (behavior.fx === "splash") {
              appendBoundedEffect(ripples, { x: impact.x, y: impact.y, t0: nowMs }, MAX_ACTIVE_RIPPLES);
            } else if (behavior.fx) {
              appendBoundedEffect(impacts, { kind: behavior.fx, x, y, e: surfaceHeightAt(x + 0.5, y + 0.5), t0: nowMs }, MAX_ACTIVE_IMPACTS);
            }
            showEmote(hazardEmote(behavior.fx));
            startleAtmosphere(impact, nowMs);
          }
        }
        const renderedBall = retainedMotion?.active
          ? greenMotionRenderPoint(lieCourse, retainedMotion.events, { x, y }, retainedMotion.pose.time, graphicsQuality)
          : greenShotRenderPoint(lieCourse, { x, y }, graphicsQuality);
        const elevation = surfaceHeightAt(renderedBall.x + .5, renderedBall.y + .5);
        const ground = tileCenterIso(renderedBall.x, renderedBall.y, elevation, rotation);
        const ballPosition = retainedMotion?.active
          ? tileCenterIso(renderedBall.x, renderedBall.y,
            greenRenderElevation({ x, y }, renderedBall, retainedMotion.pose.heightYards / ELEVATION_STEP_YARDS, surfaceHeightAt,
              ["launch", "first_contact", "rollout", "rest"].includes(retainedMotion.pose.phase)
                ? retainedMotion.pose.heightYards / ELEVATION_STEP_YARDS : physicalHeightAt({ x, y })), rotation)
          : { x: ground.x, y: ground.y - heightPx };
        if (retainedMotion?.active) {
          const phase = retainedMotion.pose.phase;
          if ((phase === "first_contact" || phase === "rollout" || phase === "rest")
            && ballTerrainAt(lieCourse, { x, y }) === "sand") {
            ballPosition.y = ground.y;
          }
          if (retainedMotion.pose.reboundYards) ballPosition.y = ground.y - reboundHeightPx(retainedMotion.pose.reboundYards);
          heightPx = ground.y - ballPosition.y;
          shadowScale = Math.max(.2, 1 - Math.max(0, heightPx) / 160);
        }
        ballFocus = { ...renderedBall, elevation: elevation + heightPx / ELEVATION_STEP_PX };
        // Resolve the actual resting point, which may be well beyond first contact.
        // Never attach a moving tuft to a bounce or to a ball rolling across a cut.
        const settled = retainedMotion?.active ? retainedMotion.pose.phase === "rest"
          : golfer.segKind !== "flight" || golfer.segT >= 1;
        const lie = settled && !hidden
          ? x === impact.x && y === impact.y ? contact : ballTerrainAt(lieCourse, { x, y })
          : null;
        const cover = lie ? ballCover(lie) : null;
        if (entry.ballCover !== cover) {
          entry.ball.clear();
          drawBall(entry.ball, 0, 0, cover);
          entry.ballCover = cover;
        }
        entry.ball.position.set(ballPosition.x, ballPosition.y);
        const depth = Math.round(entityDepth(renderedBall.x, renderedBall.y, elevation, rotation) * 10) / 10;
        if (entry.ball.zIndex !== depth) entry.ball.zIndex = depth;
        // The display slot can be reused by another player next tick.
        const marked = !!golfer.ballMarked && !retainedMotion?.active && golfer.segKind !== "flight";
        entry.ball.scale.set(1, marked ? .4 : 1);
        entry.ball.tint = marked ? 0xffd36b : 0xffffff;
        entry.ball.visible = !hidden;
        entry.ballShadow.position.set(ground.x, ground.y);
        entry.ballShadow.scale.set(0.55 + 0.45 * shadowScale);
        entry.ballShadow.alpha = cover ? .42 : 0.45 + 0.55 * shadowScale;
        entry.ballShadow.visible = !hidden && heightPx >= 0 && shadowScale > 0;
        if (animationsEnabled && heightPx > 2 && entry.prevBallIso && effectGraphics) {
          effectGraphics.moveTo(entry.prevBallIso.x, entry.prevBallIso.y);
          effectGraphics.lineTo(ground.x, ground.y - heightPx);
          effectGraphics.stroke({ width: 1.2, color: 0xffffff, alpha: 0.3 });
        }
        entry.prevBallIso = heightPx > 2 ? { x: ground.x, y: ground.y - heightPx } : null;
        entry.lastBall = { x: golfer.ballX, y: golfer.ballY };
      } else {
        if (entry.lastBall) {
          if (!animationsEnabled && !retainedMotion) {
            const x = Math.floor(entry.lastBall.x + 0.5);
            const y = Math.floor(entry.lastBall.y + 0.5);
            if (
              x >= 0 && y >= 0 && x < course.width && y < course.height
              && (effectiveTiles[y * course.width + x] === "water" || effectiveTiles[y * course.width + x] === "wetland")
            ) appendBoundedEffect(ripples, { x: entry.lastBall.x, y: entry.lastBall.y, t0: performance.now() }, MAX_ACTIVE_RIPPLES);
          }
          entry.lastBall = null;
        }
        entry.ballLanded = false;
        entry.prevBallIso = null;
        entry.ball.visible = false;
        entry.ballShadow.visible = false;
      }
      if (!atlasGesture && !offscreen && gestureHost && !seated.has(golfer.id)) {
        if (!entry.refreshment) {
          const ink = createGraphics();
          ink.label = "golfer-refreshment-" + golfer.id;
          ink.eventMode = "none";
          entry.holder.addChild(ink);
          entry.refreshment = { ink, pose: "" };
        }
        const hostFoot = groundedGolferFrame(gestureHost.x, gestureHost.y, rotation, deckHeightAt).screen;
        const dx = hostFoot.x - center.x;
        const facing = dx < 0 ? -1 : 1;
        const contact = { x: Math.abs(dx) / 2, y: (hostFoot.y - center.y) / 2 - 19 };
        const reaction = golfer.refreshment?.reaction;
        const replyProgress = golfer.vendorOffer?.progress ?? 0;
        const progress = serviceHost ? golfer.handoffProgress! : .88 + .12 * replyProgress;
        const pose = golferRefreshmentPose(progress, golfer.id, reducedMotion || !animationsEnabled, reaction, contact);
        if (!serviceHost) pose.ownsCup = false;
        const away = hostFoot.y < center.y;
        const key = JSON.stringify([pose, away]);
        if (entry.refreshment.pose !== key) {
          drawGolferRefreshment(entry.refreshment.ink, pose, entry.sprite?.variant ?? golferVariant(golfer.archetype, golfer.id),
            entry.sprite?.tint ?? golferTint(golfer.color, golfer.id), away);
          entry.refreshment.pose = key;
        }
        entry.refreshment.ink.scale.set(facing, 1);
        entry.refreshment.ink.visible = true;
        if (entry.sprite) entry.sprite.base.visible = entry.sprite.tintLayer.visible = false;
        if (entry.dot) entry.dot.body.visible = false;
      }
      if (!offscreen && entry.sprite && (golfer.greenAction || golfer.greenResponse || golfer.bagPickup) && animationsEnabled && !reducedMotion && !gestureHost && !seated.has(golfer.id)) {
        if (!entry.green) {
          const ink = entry.holder.addChild(createGraphics());
          ink.label = "golfer-green-" + golfer.id;
          ink.eventMode = "none";
          entry.green = { ink, figure: practiceFigure() };
        }
        const target = golfer.greenAction?.target ?? golfer.greenResponse?.target ?? golfer.bagPickup!.base;
        const at = groundedGolferFrame(target.x, target.y, rotation, deckHeightAt).screen;
        const contact = { x: at.x - center.x, y: at.y - center.y };
        if (golfer.greenAction) {
          entry.green.figure.drawGreen(entry.green.ink, golfer.greenAction, contact, entry.sprite.variant, entry.sprite.tint);
        } else if (golfer.greenResponse) {
          entry.green.figure.respond(entry.green.ink, golfer.greenResponse.kind, golfer.greenResponse.progress, contact, entry.sprite.variant, entry.sprite.tint);
        } else {
          entry.green.figure.shoulderBag(entry.green.ink, contact, golfer.bagPickup!.progress, entry.sprite.variant, entry.sprite.tint);
        }
        entry.green.ink.visible = true;
        entry.sprite.base.visible = entry.sprite.tintLayer.visible = false;
      }
      // Keep the finishing green in view during the compressed walk to the gate.
      if (followSelected && selectedGolferId === golfer.id && !golfer.leavingCourse) {
        if (followLanding?.id !== golfer.id || followLanding.holeId !== golfer.currentHoleId) followLanding = null;
        // On a retained carry keep both ends in frame through the first
        // stride, then close in as the player actually covers ground.
        const launch = followLanding?.launch;
        const travel = launch ? Math.hypot(golfer.x - launch.x, golfer.y - launch.y) : 0;
        if ((golfer.followStep && !launch) || travel >= 4) followLanding = null;
        if (golfer.detour && golfer.detourKind === "cart" && !reducedMotion) {
          followLanding = null;
          const host = staff.find(v => v.id === golfer.vendorId && v.guestId === golfer.id);
          const context = [];
          if (host) context.push({ x: host.x, y: host.y, elevation: deckHeightAt(host.x + .5, host.y + .5) });
          if (ballFocus) context.push(ballFocus);
          followCamera(golfer.x, golfer.y, { elevation: deckHeightAt(golfer.x + .5, golfer.y + .5), context });
        } else if (!reducedMotion && golfer.carryFocus && golfer.segKind === "pause" && golfer.shot === "swing"
          && !golfer.teeCompany?.moving && !golfer.heldForGroup && golfer.clubProgress == null) {
          // Open the view during address. Keep the ball on its lie until
          // actual contact and finish framing before the downswing.
          followLanding = null;
          const t = Math.max(0, Math.min(1, golfer.segT / .84));
          const weight = t * t * (3 - 2 * t);
          const x = golfer.x + (golfer.carryFocus.x - golfer.x) * weight;
          const y = golfer.y + (golfer.carryFocus.y - golfer.y) * weight;
          followCamera(golfer.x, golfer.y, { elevation: deckHeightAt(golfer.x + .5, golfer.y + .5),
            context: [{ x, y, elevation: surfaceHeightAt(x + .5, y + .5) }] });
        } else if (!reducedMotion && golfer.segKind === "flight" && ballFocus) {
          const x = golfer.ballToX ?? ballFocus.x, y = golfer.ballToY ?? ballFocus.y;
          const wide = retainedMotion?.active && !retainedMotion.pose.reliefPosition && golfer.shot === "swing" && Math.hypot(x - golfer.x, y - golfer.y) >= 8;
          followLanding = { id: golfer.id, holeId: golfer.currentHoleId, x, y,
            company: golfer.waitingAfterDrive === true || followLanding?.company === true,
            launch: wide ? { x: golfer.x, y: golfer.y } : undefined };
          const context = wide || followLanding.company ? [
            { x: golfer.x, y: golfer.y, elevation: surfaceHeightAt(golfer.x + .5, golfer.y + .5) },
            { x: followLanding.x, y: followLanding.y, elevation: surfaceHeightAt(followLanding.x + .5, followLanding.y + .5) },
          ] : undefined;
          const lead = !context && golfer.shot !== "putt"
            && Math.hypot(followLanding.x - golfer.x, followLanding.y - golfer.y) > 6
            ? { destination: { x: followLanding.x, y: followLanding.y,
              elevation: surfaceHeightAt(followLanding.x + .5, followLanding.y + .5) },
              progress: retainedMotion?.active ? retainedMotion.pose.time : golfer.segT } : undefined;
          followCamera(ballFocus.x, ballFocus.y, { elevation: ballFocus.elevation, movingBall: true,
            ...(context ? { context } : {}), ...(lead ? { lead } : {}) });
        } else if (!reducedMotion && followLanding && !golfer.shot) {
          // The walker is still back at the shot origin when flight ends.
          // Retain the actual rest/landing until they arrive instead of
          // dragging the view back through the entire woodland corridor.
          if (retainedMotion && !retainedMotion.active) {
            const rest = retainedMotion.pose.reliefPosition ?? retainedMotion.pose.point;
            followLanding.x = rest.x;
            followLanding.y = rest.y;
          }
          if (launch) {
            const t = Math.min(1, Math.max(0, (travel - .65) / 3.35));
            const weight = 1 - t * t * (3 - 2 * t);
            const elevation = deckHeightAt(golfer.x + .5, golfer.y + .5);
            const height = surfaceHeightAt(followLanding.x + .5, followLanding.y + .5);
            followCamera(golfer.x, golfer.y, { elevation, context: [{
              x: golfer.x + (followLanding.x - golfer.x) * weight,
              y: golfer.y + (followLanding.y - golfer.y) * weight,
              elevation: elevation + (height - elevation) * weight,
            }] });
          } else if (Math.hypot(golfer.x - followLanding.x, golfer.y - followLanding.y) > 1.25) {
            followCamera(followLanding.x, followLanding.y,
              { elevation: surfaceHeightAt(followLanding.x + .5, followLanding.y + .5),
                ...(followLanding.company ? { context: [
                  { x: golfer.x, y: golfer.y, elevation: surfaceHeightAt(golfer.x + .5, golfer.y + .5) },
                ] } : {}) });
          } else {
            followLanding = null;
            followCamera(golfer.x, golfer.y);
          }
        } else {
          followLanding = null;
          const visit = golfer.arrival;
          if (visit?.entrance) {
            const context = (visit.stage === "tee" ? [visit.tee] : [visit.entrance, visit.tee]).map(p => ({ x: p.x, y: p.y, elevation: surfaceHeightAt(p.x + .5, p.y + .5) }));
            followCamera(golfer.x, golfer.y, { context, elevation: surfaceHeightAt(golfer.x + .5, golfer.y + .5) });
          } else if (golfer.followStep) {
            const companion = golfer.walkPartnerId == null ? undefined : golfers.find(r => r.id === golfer.walkPartnerId);
            followCamera(golfer.x, golfer.y, { walking: true, elevation: deckHeightAt(golfer.x + .5, golfer.y + .5),
              ...(companion ? { context: [{ x: companion.x, y: companion.y,
                elevation: deckHeightAt(companion.x + .5, companion.y + .5) }] } : {}) });
          } else followCamera(golfer.x, golfer.y);
        }
      }
    }

    for (const [id, entry] of pool) if (!seen.has(id)) destroyEntry(id, entry, true);
    tickMobilityEntities();

    pruneEmotes(scheduler, nowMs, seen);
    for (const [id, container] of bubbles) {
      if (!scheduler.active.some((emote) => emote.golferId === id)) {
        container.parent?.removeChild(container);
        destroySceneSubtree(container);
        bubbles.delete(id);
      }
    }
    if (caption) caption.visible = false;
    // At fast-forward the simulation can finish a transaction in a few
    // frames. Let the last observed reply follow its owner out of the stop.
    // Never extend a vendor's reservation, a pose, or a gameplay clock.
    const owner = reply && golferById.get(reply.id);
    if (reply && (!owner || (reply.until <= nowMs && !attendant) || owner.refreshment?.id !== reply.receipt
      || owner.shot || owner.leavingCourse || !pool.get(owner.id)?.holder.visible
      || (selectedGolferId != null && selectedGolferId !== owner.id)
      || (speaker && speaker !== owner))) reply = undefined;
    const keepReply = reply && owner && !attendant && !owner.vendorOffer
      && (owner.detour === "return" || (!owner.detour && !owner.vendorId && !owner.courseRemark));
    if (keepReply) speaker = owner;
    const viewport = input.viewportWidth && input.viewportHeight
      ? { width: input.viewportWidth, height: input.viewportHeight } : undefined;
    const panel = selectedGolferId != null && viewport ? { right: 320, bottom: viewport.height } : undefined;
    const occupied: Box[] = [];
    const zoom = layers.objects.parent!.scale.x;
    if (viewport && (speaker || scheduler.active.length)) {
      const project = (x: number, y: number) => worldPointToScreen(x + .5, y + .5, deckHeightAt(x + .5, y + .5));
      for (const g of golfers) {
        if (!pool.get(g.id)?.holder.visible) continue;
        occupied.push(silhouette(project(g.x, g.y), zoom));
        if (g.ballX != null && g.ballY != null) {
          const ball = project(g.ballX, g.ballY);
          occupied.push({ x: ball.x - 5 * zoom, y: ball.y - 9 * zoom, width: 10 * zoom, height: 12 * zoom });
        }
      }
      for (const hole of course.holes) {
        const pin = getPinPosition(hole, course.activePinRotation ?? "A") ?? hole.green;
        if (pin) occupied.push(flagBounds(project(pin.x, pin.y), zoom));
      }
    }
    if (speaker && (speaker.courseRemark || speaker.arrival || attendant || keepReply)) {
      const world = (g: { x: number; y: number }) => worldPointToScreen(g.x + .5, g.y + .5, deckHeightAt(g.x + .5, g.y + .5));
      const guestSpeaking = speaker.vendorOffer?.phase === "reply" || (speaker.handoffProgress ?? 0) >= .5;
      const person = world(speaker);
      const host = attendant && worldPointToScreen(attendant.x + .5, attendant.y + .5,
        deckHeightAt(attendant.x + .5, attendant.y + .5));
      const at = host && !guestSpeaking ? host : person;
      // Keep the line clear of the 19rem inspector and the viewport edges.
      const right = (input.viewportWidth ?? Infinity) - 104;
      const left = selectedGolferId != null && right >= 430 ? 430 : 104;
      const labelX = Math.max(left, Math.min(right, at.x));
      const ownResult = scheduler.active.some(e => e.golferId === speaker.id);
      const above = host && !guestSpeaking ? Math.min(host.y, person.y) : person.y;
      const y = above - Math.max(36, 36 * layers.objects.parent!.scale.x + 14) - (ownResult ? 30 : 0);
      const crowded = scheduler.active.some(e => {
        if (e.golferId === speaker.id) return false;
        const actor = golferById.get(e.golferId);
        if (!actor) return false;
        const other = world(actor);
        return Math.abs(other.x - labelX) < 110 && Math.abs(other.y - at.y) < 66;
      }) || golfers.some(g => {
        if (g.ballX == null || g.ballY == null || !g.ballMotion?.active) return false;
        const ball = worldPointToScreen(g.ballX + .5, g.ballY + .5, surfaceHeightAt(g.ballX + .5, g.ballY + .5));
        return (Math.abs(ball.x - labelX) < 110 || Math.abs(ball.x - at.x) < 40) && ball.y >= y - 25 && ball.y <= y + 120;
      });
      if (!crowded && ((!attendant && !keepReply) || (at.x > 0 && at.x < (input.viewportWidth ?? Infinity)
        && y > 60 && at.y < (input.viewportHeight ?? Infinity)))) {
        if (!caption) {
          caption = createText({ text: "", style: {
            fontFamily: "Arial, sans-serif", fontWeight: "bold", fontSize: 13,
            fill: 0xfff9d9, stroke: { color: 0x18392d, width: 4, join: "round" },
          } });
          caption.label = "course-encounter";
          caption.eventMode = "none";
          caption.anchor.set(.5, 1);
          layers.screenOverlay.addChild(caption);
        }
        if (attendant) {
          const phase = speaker.vendorOffer?.phase ?? ((speaker.handoffProgress ?? 0) >= .5 ? "reaction" : "service");
          const call = vendorExchange(attendant.id, attendant.name, speaker.speaker ?? "",
            speaker.id + speaker.scoredHoles, phase, translateCurrent, speaker.refreshment);
          caption.text = call.name + " · " + call.text;
          if (guestSpeaking && speaker.refreshment && reply?.receipt !== speaker.refreshment.id) {
            reply = { id: speaker.id, receipt: speaker.refreshment.id, until: nowMs + 1800 };
          } else if (!guestSpeaking) reply = undefined;
        } else if (keepReply && speaker.refreshment?.vendorId) {
          const stop = speaker.refreshment;
          const call = vendorExchange(speaker.refreshment.vendorId, stop.vendorName, stop.guest,
            0, stop.result === "served" ? "reaction" : "reply", translateCurrent, stop);
          caption.text = call.name + " · " + call.text;
        } else if (speaker.arrival) {
          caption.text = arrivalNote(speaker.arrival);
        } else if (speaker.courseRemark) {
          const line = translateCurrent(`live.remark.${speaker.courseRemark}`, { guest: speaker.speaker ?? "" });
          caption.text = speaker.courseRemark === "served" ? line : [speaker.speaker, line].filter(Boolean).join(" · ");
        }
        if (viewport && caption.width) {
          const box = greenLabel({ x: at.x, y }, caption, viewport, occupied, panel);
          if (box) {
            caption.position.set(box.x + box.width / 2, box.y + box.height);
            caption.visible = true;
            occupied.push(box);
          }
        } else {
          caption.position.set(Math.round(labelX), Math.round(y));
          caption.visible = true;
        }
      }
    }
    if (scheduler.active.length > 0) {
      const anchors = scheduler.active.map((emote) => {
        const golfer = golferById.get(emote.golferId);
        if (!golfer) return { x: -9999, y: -9999 };
        const elevation = surfaceHeightAt(golfer.x + 0.5, golfer.y + 0.5);
        const point = worldPointToScreen(golfer.x + 0.5, golfer.y + 0.5, elevation);
        return { x: point.x, y: point.y - Math.max(16, Math.min(64, 42 * layers.objects.parent!.scale.x)) };
      });
      const offsets = viewport ? undefined : resolveOverlaps(anchors);
      // Reserve the maximum pop and rise even while the icon is still
      // growing. The selected golfer has first choice in a tight cluster.
      const order = scheduler.active.map((_, index) => index);
      if (selectedGolferId != null) order.sort((a, b) => Number(scheduler.active[b].golferId === selectedGolferId)
        - Number(scheduler.active[a].golferId === selectedGolferId));
      for (const index of order) {
        const emote = scheduler.active[index];
        let container = bubbles.get(emote.golferId);
        if (!container) {
          container = buildEmoteBubble(emote.kind, bubbleDependencies);
          layers.screenOverlay.addChild(container);
          bubbles.set(emote.golferId, container);
        }
        const presentation = animationsEnabled ? emotePresentation(nowMs - emote.t0) : { scale: 1, alpha: 1, rise: 0 };
        const anchor = anchors[index];
        const box = viewport && greenLabel(anchor, { width: 40, height: 51 }, viewport, occupied, panel);
        if (box) occupied.push(box);
        container.position.set(box ? box.x + 20 : anchor.x + (offsets?.[index] ?? 0),
          (box ? box.y + 51 : anchor.y) - presentation.rise);
        container.scale.set(presentation.scale);
        container.alpha = presentation.alpha;
        container.visible = viewport ? !!box : anchor.x > -9000;
      }
    }
  }

  return {
    id: "liveEntities",
    create: cacheAuthority,
    update: cacheAuthority,
    destroy: clear,
    tickEffects,
    tickEntities,
    diagnostics: () => ({
      golfers: pool.size,
      bubbles: bubbles.size,
      ripples: ripples.length,
      impacts: impacts.length,
    }),
    golferGrounding: (id, golfers) => {
      if (!authority) return null;
      const golfer = golfers.find((candidate) => candidate.id === id);
      const entry = pool.get(id);
      if (!golfer || !entry) return null;
      const renderedGolfer = golferRenderPoint({ ...authority.course, tiles: authority.effectiveTiles }, golfer, authority.graphicsQuality);
      const frame = groundedGolferFrame(renderedGolfer.x, renderedGolfer.y, authority.rotation, authority.deckHeightAt);
      return {
        golfer: { x: golfer.x, y: golfer.y, segKind: golfer.segKind, segT: golfer.segT },
        sample: { x: renderedGolfer.x + 0.5, y: renderedGolfer.y + 0.5, elevation: frame.elevation },
        expected: { x: frame.screen.x, y: frame.screen.y, depth: frame.depth },
        holder: { x: entry.holder.position.x, y: entry.holder.position.y, depth: entry.holder.zIndex, visible: entry.holder.visible },
        feet: entry.sprite ? { x: entry.sprite.base.position.x, y: entry.sprite.base.position.y, anchorY: entry.sprite.base.anchor.y } : null,
        shadow: entry.sprite ? { label: entry.sprite.shadow.label, x: entry.sprite.shadow.position.x, y: entry.sprite.shadow.position.y, alpha: entry.sprite.shadow.alpha } : null,
        sprite: entry.sprite ? { walkPhase: entry.sprite.walkPhase, frame: entry.sprite.lastFrame } : null,
        poolCount: pool.size,
        activeEffects: impacts.length + ripples.length,
      };
    },
  };
}
