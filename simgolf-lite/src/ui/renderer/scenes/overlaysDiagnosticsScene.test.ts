import { playerPuttCloseUpFocus } from "../playerPuttCloseUp";
import { greenShotRenderPoint } from "../../../game/render/greenShotAlignment";
import { describe, expect, it, vi } from "vitest";
import type * as PIXI from "pixi.js";
import { DEFAULT_COURSE } from "../../../game/models/defaults";
import type { TerrainStrokePreview } from "../../../game/models/terrainStroke";
import type { RenderSnapshot } from "../RenderSnapshot";
import { SceneSystemHost } from "../SceneSystemHost";
import { createOverlaysDiagnosticsSceneSystem, playerShotGolferPose, playerWalkSample, type OverlayTickInput } from "./overlaysDiagnosticsScene";
import { createRetainedShotMotion } from "../../../game/rules/shotMotion";
import { ELEVATION_STEP_YARDS, resolveObstacleCollision, sampleAuthoritativeFlightGeometry } from "../../../game/rules/obstacleCollision";
import { playerShotPlaybackFrame, playerStrokeTimeline } from "../../../game/playerPro/shotPlayback";
import type { PlayerPlayableRound, PlayerShotTrace } from "../../../game/models/playerProTypes";
import { ISO_ROTATIONS, worldToIso } from "../../../game/render/iso";
import { createPlayerShotPlaybackDriver } from "../../playerPro/usePlayerShotPlayback";
import { createGreenRolloutSurfaceSampler } from "../../../game/greens/greenRollout";
import type { PlayerShotPreview } from "../../../game/playerPro/playerPro";

function point(x = 0, y = 0) {
  return {
    x,
    y,
    set(nextX: number, nextY = nextX) {
      this.x = nextX;
      this.y = nextY;
    },
  };
}

class FakeDisplay {
  parent: FakeContainer | null = null;
  label = "";
  position = point();
  visible = true;
  destroy = vi.fn((_options?: { children?: boolean }) => {});
}

function playerShot(reliefPosition: { x: number; y: number } | null = { x: 2, y: 2 }) {
  const flight = resolveObstacleCollision({ from: { x: 1, y: 5 }, to: { x: 11, y: 5 }, flight: { profile: "standard", apexHeightYards: 10,
    curve: { kind: "lateral_quadratic_v1", lateralOffsetTiles: 2 } }, width: 16, height: 16, yardsPerTile: 10,
    endpointHeightsYards: { from: 5, to: 5 }, obstacles: [], retainGeometry: true }).retained!;
  const at = (x: number, y: number) => ({ point: { x, y }, heightYards: 5 });
  const motion = createRetainedShotMotion({ identity: { shotId: "s1", holeId: "h1", shotNumber: 1, seed: 1, club: "7 Iron", style: "fade", modelVersion: "club_styles_v1" },
    yardsPerTile: 10, from: at(1, 5), landing: at(11, 5), physicalRest: at(12, 6), flight,
    rollPath: [at(11, 5), at(12, 5), at(12, 6)], holed: false, reliefPosition })!;
  const shot = { id: "s1", from: { x: 1, y: 5 }, aim: { x: 11, y: 5 }, rest: reliefPosition ?? motion.physicalRest.point, club: "7 Iron", penaltyStrokes: reliefPosition ? 1 : 0,
    sharedOutcome: { motion }, greenRollout: { landing: { x: 11, y: 5 }, path: [{ x: 11, y: 5 }, { x: 12, y: 6 }] } } as unknown as PlayerShotTrace;
  const round = { id: "r1", phase: "flight", pendingShot: shot, shots: [], ball: shot.from } as unknown as PlayerPlayableRound;
  return { shot, round, motion };
}

class FakeGraphics extends FakeDisplay {
  setFillStyle = vi.fn();
  texture = vi.fn();
  clear = vi.fn();
  circle = vi.fn();
  ellipse = vi.fn();
  stroke = vi.fn();
  fill = vi.fn();
  moveTo = vi.fn();
  lineTo = vi.fn();
  poly = vi.fn();
}

class FakeText extends FakeDisplay {
  text = "";
}

class FakeSprite extends FakeDisplay {
  anchor = point();
  scale = point(1, 1);
  texture: unknown;
  tint = 0xffffff;
}

class FakeContainer extends FakeDisplay {
  children: FakeDisplay[] = [];
  override destroy = vi.fn((options?: { children?: boolean }) => {
    if (!options?.children) return;
    for (const child of this.children) child.destroy(options);
    this.children = [];
  });

  addChild<T extends FakeDisplay>(...children: T[]): T {
    for (const child of children) {
      if (child.parent === this) this.children = this.children.filter((entry) => entry !== child);
      child.parent = this;
      this.children.push(child);
    }
    return children[0];
  }

  removeChild<T extends FakeDisplay>(child: T): T {
    this.children = this.children.filter((candidate) => candidate !== child);
    child.parent = null;
    return child;
  }
}

function snapshot(revision = 1): RenderSnapshot {
  return {
    course: DEFAULT_COURSE,
    obstacles: DEFAULT_COURSE.obstacles,
    effectiveTiles: DEFAULT_COURSE.tiles,
    holes: DEFAULT_COURSE.holes,
    draftTee: null,
    draftGreen: null,
    rotation: 0,
    graphicsQuality: "high",
    colorVision: "standard",
    reducedMotion: false,
    animationsEnabled: true,
    showObstacles: true,
    atlasRevision: 1,
    surveyMode: false,
    worldSeed: 42,
    surfaceHeightAt: () => 0,
    revisions: {
      atmosphere: 0,
      surfaceCare: 0,
      structuresProps: 0,
      playerProCollection: 0,
      mobilityEntities: 0,
      liveEntities: 0,
      naturalProps: 0,
      overlaysDiagnostics: revision,
      estateSurvey: 0,
    },
  };
}

function fixture(options: { perfEnabled?: boolean; atlasReady?: () => boolean } = {}) {
  const terrainDecals = new FakeContainer();
  const fx = new FakeContainer();
  const screenOverlay = new FakeContainer();
  const graphics: FakeGraphics[] = [];
  const texts: FakeText[] = [];
  const sprites: FakeSprite[] = [];
  const published = vi.fn();
  let clock = 10;
  const system = createOverlaysDiagnosticsSceneSystem(
    {
      terrainDecals: terrainDecals as unknown as PIXI.Container,
      fx: fx as unknown as PIXI.Container,
      screenOverlay: screenOverlay as unknown as PIXI.Container,
    },
    {
      createContainer: () => new FakeContainer() as unknown as PIXI.Container,
      createGraphics: () => {
        const graphic = new FakeGraphics();
        graphics.push(graphic);
        return graphic as unknown as PIXI.Graphics;
      },
      createText: () => {
        const text = new FakeText();
        texts.push(text);
        return text as unknown as PIXI.Text;
      },
      readPerfEnabled: () => options.perfEnabled ?? false,
      atlasReady: options.atlasReady ?? (() => false),
      golferFrame: () => null,
      createSprite: () => {
        const sprite = new FakeSprite(); sprites.push(sprite);
        return sprite as unknown as PIXI.Sprite;
      },
      now: () => ++clock,
      publishPerf: published,
    },
  );
  return { terrainDecals, fx, screenOverlay, graphics, texts, sprites, published, system };
}

function tickInput(patch: Partial<OverlayTickInput> = {}): OverlayTickInput {
  return {
    wizardStep: "TEE",
    holes: DEFAULT_COURSE.holes,
    activeHoleIndex: 0,
    draftTee: null,
    worldPointToScreen: (x, y) => ({ x, y }),
    course: DEFAULT_COURSE,
    effectiveTiles: DEFAULT_COURSE.tiles,
    rotation: 0,
    surfaceHeightAt: () => 0,
    editorMode: "PAINT",
    selectedBuildingType: "snack_bar",
    decorationAction: "place",
    terrainStrokePreview: null,
    colorVision: "standard",
    graphicsQuality: "low",
    ...patch,
  };
}

describe("overlay and diagnostics scene ownership", () => {
  it("uses the sole overlaysDiagnostics host ID and preserves dynamic display identity across updates", () => {
    const scene = fixture();
    const host = new SceneSystemHost([scene.system]);
    expect(host.sync(snapshot(1))).toEqual(["overlaysDiagnostics"]);
    expect(scene.terrainDecals.children).toHaveLength(1);
    expect(scene.screenOverlay.children).toHaveLength(1);
    const highlight = scene.terrainDecals.children[0];
    const line = scene.screenOverlay.children[0];

    expect(host.sync(snapshot(1))).toEqual([]);
    expect(host.sync(snapshot(2))).toEqual(["overlaysDiagnostics"]);
    expect(scene.terrainDecals.children[0]).toBe(highlight);
    expect(scene.screenOverlay.children[0]).toBe(line);

    host.dispose();
    expect(scene.terrainDecals.children).toEqual([]);
    expect(scene.fx.children).toEqual([]);
    expect(scene.screenOverlay.children).toEqual([]);
    expect(highlight.destroy).toHaveBeenCalledOnce();
    expect(line.destroy).toHaveBeenCalledOnce();
  });

  it("redraws only through explicit hover and invalidation seams", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    const highlight = scene.graphics[0];
    scene.system.tick(tickInput());
    expect(highlight.clear).toHaveBeenCalledOnce();

    scene.system.tick(tickInput());
    expect(highlight.clear).toHaveBeenCalledOnce();
    expect(scene.system.setHover({ x: 3, y: 4 })).toBe(true);
    scene.system.tick(tickInput());
    expect(highlight.clear).toHaveBeenCalledTimes(2);
    expect(highlight.poly).toHaveBeenCalled();

    expect(scene.system.setHover({ x: 3, y: 4 })).toBe(false);
    scene.system.tick(tickInput());
    expect(highlight.clear).toHaveBeenCalledTimes(2);
    scene.system.invalidate();
    scene.system.tick(tickInput());
    expect(highlight.clear).toHaveBeenCalledTimes(3);
  });

  it("hides a stale editor diamond during play and restores the pointer when editing resumes", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    scene.system.setHover({ x: 3, y: 4 });
    scene.system.tick(tickInput());
    const highlight = scene.graphics[0];
    expect(highlight.poly).toHaveBeenCalledTimes(1);
    highlight.poly.mockClear();
    scene.system.tick(tickInput({ hideEditorHover: true }));
    expect(highlight.clear).toHaveBeenCalledTimes(2);
    scene.system.setHover({ x: 4, y: 5 });
    scene.system.tick(tickInput({ hideEditorHover: true }));
    expect(highlight.poly).not.toHaveBeenCalled();
    scene.system.tick(tickInput());
    expect(highlight.poly).toHaveBeenCalledTimes(1);
    scene.system.destroy!();
  });

  it.each(ISO_ROTATIONS)("projects placeable footprints onto sloped tile corners at rotation %i", (rotation) => {
    const scene = fixture();
    const surfaceHeightAt = (x: number, y: number) => x / 4 + y / 2;
    const projectedTile = (x: number, y: number) => [
      [x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1],
    ].flatMap(([px, py]) => {
      const point = worldToIso(px, py, surfaceHeightAt(px, py), rotation);
      return [point.x, point.y];
    });
    const input = tickInput({ rotation, surfaceHeightAt, selectedDecorationKind: "bin", selectedBuildingType: "pro_shop" });
    scene.system.create!(snapshot());
    scene.system.setHover({ x: 3, y: 4 });
    const { poly } = scene.graphics[0];
    for (const editorMode of ["DECOR", "OBSTACLE"] as const) {
      scene.system.invalidate();
      scene.system.tick({ ...input, editorMode });
      expect(poly.mock.calls).toEqual([[projectedTile(3, 4)]]);
      poly.mockClear();
    }

    scene.system.invalidate();
    scene.system.tick({ ...input, editorMode: "BUILDING" });
    expect(poly.mock.calls).toEqual([
      [projectedTile(3, 4)], [projectedTile(4, 4)],
      [projectedTile(3, 5)], [projectedTile(4, 5)],
    ]);
  });

  it("anchors a building removal highlight on the existing footprint and clips placement at the map edge", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    const { poly } = scene.graphics[0];
    const course = { ...DEFAULT_COURSE, buildings: [{ type: "pro_shop" as const, x: 3, y: 4 }] };
    const input = tickInput({ course, editorMode: "BUILDING", selectedBuildingType: "cart_rental" });
    scene.system.setHover({ x: 3, y: 4 });
    scene.system.tick(input);
    expect(poly).toHaveBeenCalledTimes(4);
    const anchorFootprint = [...poly.mock.calls];
    poly.mockClear();

    scene.system.setHover({ x: 4, y: 5 });
    scene.system.tick(input);
    expect(poly.mock.calls).toEqual(anchorFootprint);
    poly.mockClear();

    scene.system.setHover({ x: course.width - 1, y: course.height - 2 });
    scene.system.tick(input);
    expect(poly).toHaveBeenCalledTimes(2);
  });

  it("uses the existing decorative footprint for removal and rotation targets", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    const { poly } = scene.graphics[0];
    const course = { ...DEFAULT_COURSE, decorations: [{ kind: "bridge" as const, x: 3, y: 4, rotation: 0 as const, span: 2 }] };
    const input = tickInput({ course, editorMode: "DECOR", selectedDecorationKind: "bin" });
    scene.system.setHover({ x: 4, y: 4 });
    scene.system.tick({ ...input, decorationAction: "remove" });
    expect(poly).toHaveBeenCalledTimes(4);
    const targetFootprint = [...poly.mock.calls];
    poly.mockClear();

    scene.system.invalidate();
    scene.system.tick({ ...input, decorationAction: "rotate" });
    expect(poly.mock.calls).toEqual(targetFootprint);
    poly.mockClear();

    scene.system.setHover({ x: 8, y: 8 });
    scene.system.tick({ ...input, decorationAction: "remove" });
    expect(poly).not.toHaveBeenCalled();
  });

  it("shows a curved Parkland drag with billed ticks, excluded warnings and no idle redraws", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    scene.system.setHover({ x: 3, y: 2 });
    const tiles = Array(64).fill("rough");
    tiles[2 * 8 + 2] = "fairway";
    const course = { ...DEFAULT_COURSE, theme: "parkland" as const, width: 8, height: 8, tiles };
    const preview = {
      previewKind: "stroke",
      tiles: [{ x: 3, y: 2, terrain: "fairway" }],
      acceptedTiles: [{ x: 2, y: 2, terrain: "fairway" }, { x: 3, y: 2, terrain: "fairway" }],
      excludedTiles: [{ x: 4, y: 2, terrain: "fairway", reason: "protected" }],
      affordable: true, net: 123,
    } as unknown as TerrainStrokePreview;
    const input = tickInput({ course, effectiveTiles: tiles, selectedTerrain: "fairway", terrainStrokePreview: preview,
      visualHeightfield: { width: 8, height: 8, vertices: new Float32Array(81).fill(3) } });
    const highlight = scene.terrainDecals.children[0] as FakeGraphics;
    scene.system.tick(input);
    const curve = scene.system.terrainPreview()!.fairwayCurve!;
    expect(curve).toMatchObject({ changedCells: 1, acceptedCells: 2, excludedCells: 1, affordable: true, hover: false });
    expect(curve.edgeSamples).toBe(25);
    expect(highlight.poly.mock.calls.map(([points]) => points.length)).toEqual([32, 50, 8]);
    expect(highlight.circle).toHaveBeenCalledOnce();
    const center = worldToIso(3.5, 2.5, 3, 0);
    expect(highlight.moveTo).toHaveBeenNthCalledWith(1, center.x - 4.5, center.y + 4.5 * .6);
    expect(preview.net).toBe(123);
    scene.system.tick(input);
    expect(highlight.clear).toHaveBeenCalledOnce();
    scene.system.invalidate();
    scene.system.tick({ ...input, terrainStrokePreview: { ...preview, affordable: false } });
    expect(scene.system.terrainPreview()!.fairwayCurve!.affordable).toBe(false);
    expect(highlight.fill).toHaveBeenCalledWith(expect.objectContaining({ color: 0x8f3528 }));
    scene.system.invalidate();
    scene.system.tick({ ...input, terrainStrokePreview: null });
    expect(scene.system.terrainPreview()).toBeNull();
  });

  it("retains cloned E2E terrain-preview diagnostics across dirty redraws", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    scene.system.setHover({ x: 2, y: 2 });
    const preview = {
      previewKind: "stroke",
      tiles: [{ x: 2, y: 2, terrain: "green" }],
      acceptedTiles: [{ x: 2, y: 2, terrain: "green" }],
      excludedTiles: [],
      affordable: true,
    } as unknown as TerrainStrokePreview;
    const input = tickInput({ selectedTerrain: "green", terrainStrokePreview: preview });
    scene.system.tick(input);
    const first = scene.system.terrainPreview();
    expect(first).toMatchObject({ revision: 1, previewKind: "stroke", selectedTerrain: "green", materials: ["green"] });
    first!.materials.push("sand");
    expect(scene.system.terrainPreview()?.materials).toEqual(["green"]);

    scene.system.invalidate();
    scene.system.tick(input);
    expect(scene.system.terrainPreview()?.revision).toBe(2);
  });

  it("creates, publishes, and tears down the perf HUD through its scene lifecycle", () => {
    const scene = fixture({ perfEnabled: true });
    scene.system.create!(snapshot());
    scene.system.beginFrame(1_500);
    scene.system.markPerf("hover+flags");
    scene.system.finishFrame(1_500, 16, () => ({
      golfers: 24,
      bubbles: 2,
      ripples: 1,
      impacts: 3,
      ambientObjects: 4,
      chunksVisible: 5,
      chunksTotal: 6,
      objects: 30,
    }));

    expect(scene.texts).toHaveLength(1);
    expect(scene.texts[0].text).toContain("golfers 24");
    expect(scene.published).toHaveBeenCalledOnce();
    expect(scene.published.mock.calls[0][0]).toMatchObject({ golfers: 24, chunksVisible: 5, objects: 30 });

    scene.system.destroy!();
    expect(scene.texts[0].destroy).toHaveBeenCalledOnce();
    expect(scene.screenOverlay.children).toEqual([]);
  });

  it("uses the active stroke to tend the Pro flag, including automatic putts, and clears stale playback", () => {
    const scene = fixture();
    const { round, shot, motion } = playerShot();
    const putt = { ...motion, identity: { ...motion.identity, club: "Putter" } };
    const approach = { ...shot, greenPutting: { strokes: [putt] } } as unknown as PlayerShotTrace;
    scene.system.create!({ ...snapshot(), playerRound: { ...round, pendingShot: approach } });
    const frame = playerShotPlaybackFrame("s1", .1);
    scene.system.tick(tickInput({ playerShotPlayback: frame }));
    expect(scene.system.tendedHoleId()).toBeUndefined();
    scene.system.tick(tickInput({ playerShotPlayback: { ...frame, strokeIndex: 1 } }));
    expect(scene.system.tendedHoleId()).toBe("h1");
    scene.system.tick(tickInput({ playerShotPlayback: { ...frame, shotId: "stale", strokeIndex: 1 } }));
    expect(scene.system.tendedHoleId()).toBeUndefined();
    scene.system.destroy!();
  });

  it("moves the light ball through frozen XYZ geometry while preserving pooled displays and hiding the future trace", () => {
    const scene = fixture();
    const { round } = playerShot();
    scene.system.create!({ ...snapshot(), playerRound: round });
    const staticTrace = scene.graphics.at(-1)!;
    expect(staticTrace.lineTo).not.toHaveBeenCalled();
    scene.system.tick(tickInput({ surfaceHeightAt: () => 2, playerShotPlayback: playerShotPlaybackFrame("s1", .1) }));
    expect(scene.system.playerShotPlayback()).toMatchObject({ phase: "address", point: { x: 1, y: 5 }, heightYards: 5 });
    const count = scene.graphics.length;
    scene.system.tick(tickInput({ surfaceHeightAt: () => 2, playerShotPlayback: playerShotPlaybackFrame("s1", .18 + .82 * .36) }));
    const frame = scene.system.playerShotPlayback()!;
    expect(frame.point).toEqual({ x: 6, y: 7 });
    expect(frame.heightYards).toBe(15);
    expect(frame.ball).toEqual(worldToIso(6.5, 7.5, 6, 0));
    expect(frame.shadow).toEqual(worldToIso(6.5, 7.5, 2, 0));
    expect(frame.ball.y).toBeLessThan(frame.shadow.y);
    for (let index = 0; index < 100; index += 1) scene.system.tick(tickInput({ playerShotPlayback: playerShotPlaybackFrame("s1", .2 + index * .005) }));
    expect(scene.graphics).toHaveLength(count);
    expect(staticTrace.lineTo).not.toHaveBeenCalled();
    scene.system.tick(tickInput({ playerShotPlayback: playerShotPlaybackFrame("other-shot", .5) }));
    expect(scene.system.playerShotPlayback()).toBeNull();
    scene.system.destroy!();
    expect(scene.fx.children).toHaveLength(0);
  });

  it("grounds one unboxed Pro ball on the tee and clears it after a holed shot", () => {
    const scene = fixture();
    const { round, shot } = playerShot();
    const tee = worldToIso(round.ball.x + .5, round.ball.y + .5, 0, 0);
    scene.system.create!({ ...snapshot(), playerRound: { ...round, phase: "awaiting_shot", pendingShot: null } });
    const graphics = scene.graphics.at(-1)!;
    expect(graphics.circle.mock.calls).toEqual([[tee.x, tee.y - 2, 3]]);
    expect(graphics.ellipse).toHaveBeenCalledWith(tee.x + .6, tee.y, 3.4, 1.5);
    scene.system.update!({ ...snapshot(2), playerRound: { ...round, phase: "hole_complete", pendingShot: null,
      shots: [{ ...shot, holed: true, penaltyStrokes: 0, sharedOutcome: undefined }] } });
    expect(scene.graphics.at(-1)!.circle).not.toHaveBeenCalled();
    scene.system.destroy!();
  });

  it("uses frozen grass at the Pro ball's playable rest", () => {
    const scene = fixture();
    const { round, shot } = playerShot(null);
    const tiles = Array(256).fill("fairway");
    tiles[6 * 16 + 12] = "deep_rough";
    round.course = { width: 16, height: 16, elevations: Array(256).fill(2), tiles, holes: [] } as unknown as PlayerPlayableRound["course"];
    scene.system.create!({ ...snapshot(), playerRound: { ...round, phase: "awaiting_shot", pendingShot: null,
      shots: [shot], ball: shot.rest } });
    const graphics = scene.graphics.at(-1)!;
    const rest = worldToIso(12.5, 6.5, 2, 0);
    expect(graphics.circle.mock.lastCall![0]).toBe(rest.x);
    expect(graphics.circle.mock.lastCall![1]).toBeGreaterThan(rest.y - 2);
    expect(graphics.poly).toHaveBeenCalledTimes(2);
    scene.system.destroy!();
  });

  it.each(ISO_ROTATIONS.flatMap(rotation => [-4, 0, 4].map(slope => [rotation, slope] as const)))("grounds Pro rest, trace and next putt at %s degrees on slope %s", (rotation, slope) => {
    const scene = fixture({ atlasReady: () => true });
    const { round, shot, motion: original } = playerShot();
    const rest = { x: 12.941, y: 6.03 }, cup = { x: 12, y: 6 };
    const tiles = Array(256).fill("rough");
    tiles[6 * 16 + 12] = "green";
    round.course = { width: 16, height: 16, elevations: Array.from({ length: 256 }, (_, index) => 2 + slope * (index % 16 - 12)), tiles, holes: [] } as unknown as PlayerPlayableRound["course"];
    const surface = createGreenRolloutSurfaceSampler({ ...round.course, holes: [] }, undefined);
    const surfaceHeightAt = (x: number, y: number) => 3 + slope * (x - 12.5) + slope / 2 * (y - 6.5);
    const at = (point: { x: number; y: number }) => ({ point, heightYards: surface(point).height * ELEVATION_STEP_YARDS });
    const motion = createRetainedShotMotion({ identity: original.identity, yardsPerTile: 10,
      from: original.from, landing: original.landing, physicalRest: at(rest), flight: { geometry: original.flight!.geometry, sampleDivisions: original.flight!.sampleDivisions,
        endSampleIndex: original.flight!.endSampleIndex, collision: original.flight!.collision },
      rollPath: [original.landing, at(rest)], holed: false })!;
    const pending = { ...shot, rest, penaltyStrokes: 0, sharedOutcome: { motion } } as PlayerShotTrace;
    const adjusted = greenShotRenderPoint(round.course, rest);
    const expected = worldToIso(adjusted.x + .5, adjusted.y + .5, surfaceHeightAt(adjusted.x + .5, adjusted.y + .5), rotation);
    scene.system.create!({ ...snapshot(), rotation, surfaceHeightAt, playerRound: { ...round, pendingShot: pending } });
    scene.system.tick(tickInput({ rotation, surfaceHeightAt, playerShotPlayback: playerShotPlaybackFrame("s1", 1) }));
    expect(scene.system.playerShotPlayback()!.ball).toEqual(expected);
    expect(scene.system.playerShotPlayback()!.shadow).toEqual(expected);
    scene.system.update!({ ...snapshot(2), rotation, surfaceHeightAt, playerRound: { ...round, phase: "awaiting_shot", pendingShot: null, shots: [pending], ball: rest } });
    const ink = scene.graphics.at(-1)!;
    expect(ink.circle).toHaveBeenCalledWith(expected.x, expected.y - 2, 3);
    expect(ink.lineTo).toHaveBeenLastCalledWith(expected.x, expected.y - 5);
    const putt = createRetainedShotMotion({ identity: { ...motion.identity, club: "Putter" }, yardsPerTile: 10,
      from: at(rest), landing: at(rest), physicalRest: at(cup), flight: null,
      rollPath: [at(rest), at(cup)], holed: true })!;
    scene.system.update!({ ...snapshot(3), rotation, surfaceHeightAt, playerRound: { ...round,
      pendingShot: { ...pending, from: rest, sharedOutcome: { motion: putt } } as PlayerShotTrace } });
    scene.system.tick(tickInput({ rotation, surfaceHeightAt, playerShotPlayback: playerShotPlaybackFrame("s1", 0) }));
    expect(scene.system.playerShotPlayback()!.ball).toEqual(expected);
    expect(scene.sprites[0].position).toMatchObject({ x: expected.x - 5, y: expected.y });
    scene.system.tick(tickInput({ rotation, surfaceHeightAt, playerShotPlayback: playerShotPlaybackFrame("s1", 1) }));
    expect(scene.system.playerShotPlayback()!.ball).toEqual(worldToIso(cup.x + .5, cup.y + .5, surface(cup).height, rotation));
    expect(motion.physicalRest.point).toEqual(rest);
    scene.system.destroy!();
  });

  it("keeps settled physical rest and the legal relief marker separate", () => {
    const scene = fixture();
    const { round, shot } = playerShot();
    scene.system.create!({ ...snapshot(), surfaceHeightAt: () => 2, playerRound: { ...round, phase: "awaiting_shot", pendingShot: null, shots: [shot], ball: { x: 2, y: 2 } } });
    const graphics = scene.graphics.at(-1)!;
    const rest = worldToIso(12.5, 6.5, 2, 0);
    const relief = worldToIso(2.5, 2.5, 2, 0);
    expect(graphics.circle).toHaveBeenCalledWith(rest.x, rest.y - 2, 3);
    const physicalRestRing = graphics.circle.mock.invocationCallOrder[0]!;
    const ringStroke = graphics.stroke.mock.invocationCallOrder.findIndex(order => order > physicalRestRing);
    expect(graphics.stroke.mock.calls[ringStroke]?.[0]).toEqual({ width: 2, color: 0xc84a37 });
    expect(graphics.circle).toHaveBeenCalledWith(relief.x, relief.y - 2, 3);
    expect(graphics.circle).toHaveBeenCalledTimes(2);
    expect(graphics.fill.mock.calls.filter(([fill]) => fill === 0xffffff)).toHaveLength(1);
    expect(graphics.moveTo).toHaveBeenCalledWith(relief.x - 4, relief.y);
    expect(graphics.lineTo).toHaveBeenCalledWith(relief.x + 4, relief.y);
    expect(graphics.lineTo).not.toHaveBeenCalledWith(relief.x, relief.y);
    expect(graphics.lineTo).not.toHaveBeenCalledWith(relief.x, relief.y - 2);
    scene.system.update!({ ...snapshot(2), surfaceHeightAt: () => 2, playerShotAim: { x: 9, y: 2 },
      playerRound: { ...round, phase: "awaiting_shot", pendingShot: null, shots: [shot], ball: { x: 2, y: 2 } } });
    const fresh = scene.fx.children.find(item => item.label === "player-pro-shot-overlay") as FakeContainer;
    const [aiming, trace] = fresh.children as FakeGraphics[];
    expect(aiming.label).toBe("player-pro-aim-reference");
    const target = worldToIso(9.5, 2.5, 2, 0);
    expect(aiming.moveTo).toHaveBeenCalledWith(relief.x, relief.y - 7);
    expect(aiming.moveTo).not.toHaveBeenCalledWith(rest.x, rest.y - 7);
    expect(aiming.lineTo).toHaveBeenCalledExactlyOnceWith(target.x, target.y - 5);
    expect(trace.lineTo).toHaveBeenCalledWith(rest.x, rest.y - 5);
    const blocked: PlayerShotPreview = {
      available: true, blocker: null, carryYards: 70, targetYards: 70, dispersionTiles: .5,
      expectedPenalty: 0, landingTerrain: "fairway", risk: "high", recommended: false,
      flightProfile: "standard", sharedOutcome: null, greenRollout: null,
      automaticPuttingEstimate: null, shotSlope: null,
      expectedFlight: { from: { x: 2, y: 2 }, landing: { x: 9, y: 2 },
        apexHeightYards: 10, curveOffsetTiles: 0, envelope: [], blockedAt: .4 },
    };
    scene.system.tick(tickInput({ playerShotPreview: blocked }));
    expect(aiming.visible).toBe(false);
    expect(trace.visible).toBe(true);
    expect(scene.system.playerShotLanding()).toBeNull();
  });

  it("reaches the existing swing/putt contact frames exactly when retained motion starts", () => {
    for (const [club, contact] of [["Driver", 5], ["Putter", 2]] as const) {
      expect(playerShotGolferPose(playerShotPlaybackFrame("s1", .17999), club, { x: 1, y: 0 }, 0).col).toBeLessThan(contact);
      expect(playerShotGolferPose(playerShotPlaybackFrame("s1", .18), club, { x: 1, y: 0 }, 0).col).toBe(contact);
      expect(playerShotGolferPose(playerShotPlaybackFrame("s1", .5), club, { x: 1, y: 0 }, 90).col).toBeGreaterThan(contact);
    }
  });

  it("keeps the shadow on the frozen round surface when the editable course changes", () => {
    const scene = fixture();
    const { round } = playerShot();
    round.course = { width: 16, height: 16, elevations: Array(256).fill(2), tiles: Array(256).fill("fairway"), holes: [] } as unknown as PlayerPlayableRound["course"];
    scene.system.create!({ ...snapshot(), playerRound: round, surfaceHeightAt: () => 999 });
    const input = tickInput({ surfaceHeightAt: () => 999, playerShotPlayback: playerShotPlaybackFrame("s1", .18 + .82 * .36) });
    scene.system.tick(input);
    const frame = scene.system.playerShotPlayback()!;
    expect(frame.shadow).toEqual(worldToIso(frame.point.x + .5, frame.point.y + .5, 2));
    scene.system.tick({ ...input, surfaceHeightAt: () => -999 });
    expect(scene.system.playerShotPlayback()).toEqual(frame);
  });

  it("updates the expected arc, ground trace and landing only when its selection payload changes", () => {
    const scene = fixture();
    const { round } = playerShot();
    scene.system.create!({ ...snapshot(), playerRound: { ...round, phase: "awaiting_shot", pendingShot: null } });
    const preview = { available: true, expectedFlight: { from: { x: 1, y: 5 }, landing: { x: 11, y: 5 }, apexHeightYards: 10, curveOffsetTiles: 2,
      envelope: [{ x: 10, y: 4 }, { x: 12, y: 4 }, { x: 12, y: 6 }, { x: 10, y: 6 }] } } as PlayerShotPreview;
    scene.system.tick(tickInput({ playerShotPreview: preview }));
    const arc = scene.graphics.at(-1)!;
    expect(arc.poly).toHaveBeenCalledOnce();
    expect(arc.lineTo).toHaveBeenCalledTimes(128);
    const expectedLanding = worldToIso(11.5, 5.5, 0, 0);
    expect(arc.ellipse).toHaveBeenCalledWith(expectedLanding.x, expectedLanding.y, 5, 3);
    scene.system.tick(tickInput({ playerShotPreview: preview }));
    expect(arc.clear).toHaveBeenCalledOnce();
    scene.system.tick(tickInput({ playerShotPreview: { ...preview, expectedFlight: { ...preview.expectedFlight!, curveOffsetTiles: -2 } } }));
    expect(arc.clear).toHaveBeenCalledTimes(2);
    expect(arc.lineTo).toHaveBeenCalledTimes(256);
    const path = { ...preview.expectedFlight!, groundPath: [{ x: 11, y: 5 }, { x: 12, y: 5 }, { x: 13, y: 6 }] };
    scene.system.tick(tickInput({ playerShotPreview: { ...preview, expectedFlight: path }, previewZoom: .5 }));
    const finish = worldToIso(13.5, 6.5, 0, 0);
    expect(arc.circle).toHaveBeenCalledWith(finish.x, finish.y - 1, 8);
    const dots = arc.circle.mock.calls.length;
    const landings = arc.ellipse.mock.calls.length;
    scene.system.tick(tickInput({ playerShotPreview: { ...preview,
      expectedFlight: { ...path, blockedAt: .5, envelope: [] } } }));
    expect(arc.circle).toHaveBeenCalledTimes(dots);
    expect(arc.ellipse).toHaveBeenCalledTimes(landings);
    expect(arc.stroke).toHaveBeenCalledWith({ color: 0xff974c, width: 3 });
    expect(scene.system.playerShotPlayback()).toBeNull();
  });

  it.each(ISO_ROTATIONS)("keeps the cased preview and readout on frozen slope geometry at rotation %i", (rotation) => {
    const scene = fixture();
    const { round } = playerShot();
    const course = { width: 16, height: 16, elevations: Array.from({ length: 256 }, (_, i) => i % 16 / 3 + Math.floor(i / 16) / 7),
      tiles: Array(256).fill("fairway"), holes: [], obstacles: [] } as unknown as PlayerPlayableRound["course"];
    const surface = createGreenRolloutSurfaceSampler({ ...course, holes: [] }, undefined);
    const path = { from: { x: 1, y: 5 }, landing: { x: 11, y: 5 }, apexHeightYards: 10, curveOffsetTiles: 2,
      envelope: [], groundPath: [{ x: 11, y: 5 }, { x: 12, y: 5 }, { x: 13, y: 6 }] };
    const preview = { available: true, expectedFlight: path } as unknown as PlayerShotPreview;
    scene.system.create!({ ...snapshot(), rotation, surfaceHeightAt: () => 999,
      playerRound: { ...round, course, phase: "awaiting_shot", pendingShot: null } });
    const input = tickInput({ rotation, surfaceHeightAt: () => -999, playerShotPreview: preview, previewZoom: .5 });
    scene.system.tick(input);
    const overlay = scene.graphics.at(-1)!;
    const ground = (point: { x: number; y: number }) => worldToIso(point.x + .5, point.y + .5, surface(point).height, rotation);
    const geometry = { version: 1 as const, from: path.from, to: path.landing,
      startHeightYards: surface(path.from).height * ELEVATION_STEP_YARDS,
      endHeightYards: surface(path.landing).height * ELEVATION_STEP_YARDS,
      apexHeightYards: 10, curve: { kind: "lateral_quadratic_v1" as const, lateralOffsetTiles: 2 } };
    const samples = Array.from({ length: 33 }, (_, i) => sampleAuthoritativeFlightGeometry(geometry, i / 32));
    const projectedFlight = samples.map(sample => {
      const point = worldToIso(sample.point.x + .5, sample.point.y + .5, sample.pathHeightYards / ELEVATION_STEP_YARDS, rotation);
      return { x: point.x, y: point.y - 2 };
    });
    // Both contrast passes use the same surface samples and elevated flight.
    const groundLines = samples.slice(1).map(sample => { const p = ground(sample.point); return [p.x, p.y]; });
    const arcLines = projectedFlight.slice(1).map(point => [point.x, point.y]);
    expect(overlay.lineTo.mock.calls).toEqual([...groundLines, ...groundLines, ...arcLines, ...arcLines]);
    expect(overlay.stroke).toHaveBeenCalledWith({ color: 0x1c3029, width: 7.2, alpha: .82 });
    expect(overlay.stroke).toHaveBeenCalledWith({ color: 0xf5e9bd, width: 2.6, alpha: .8 });
    expect(overlay.stroke).toHaveBeenCalledWith({ color: 0x1c3029, width: 9.6, alpha: .9 });
    const projection = scene.system.playerShotLanding()!;
    expect(projection).toEqual({ from: ground(path.from), landing: ground(path.landing), rollEnd: ground(path.groundPath[2]),
      groundPath: path.groundPath.map(ground), groundFlight: samples.map(({ point }) => ground(point)), flight: projectedFlight });
    // Hollow contact markers retain a dark edge on sand and a bright edge in trees.
    expect(overlay.stroke).toHaveBeenCalledWith({ color: 0x123b36, width: 7.6 });
    expect(overlay.stroke).toHaveBeenCalledWith({ color: 0x73ffec, width: 3.6 });
    expect(overlay.fill).toHaveBeenCalledWith({ color: 0x123b36 });
    expect(overlay.fill).toHaveBeenCalledWith({ color: 0x73ffec });
    const stop = ground(path.groundPath[2]);
    for (const [x, y, radius] of overlay.circle.mock.calls) {
      if (radius === 4 * 2) continue;
      expect(Math.hypot(x - stop.x, y - (stop.y - 1))).toBeGreaterThan(7 * 2);
    }
    projection.landing.x = -500;
    (projection.flight[0] as { x: number }).x = -500;
    expect(scene.system.playerShotLanding()!.landing).toEqual(ground(path.landing));
    expect(scene.system.playerShotLanding()!.flight[0]).toEqual(projectedFlight[0]);
    scene.system.tick(input);
    expect(overlay.clear).toHaveBeenCalledOnce();
    scene.system.tick({ ...input, previewZoom: 2 });
    expect(overlay.clear).toHaveBeenCalledTimes(2);
    expect(overlay.stroke).toHaveBeenCalledWith({ color: 0x1c3029, width: 4.8 * .65, alpha: .9 });
    const raisedCourse = { ...course, elevations: course.elevations.map(height => height + 2) };
    scene.system.update!({ ...snapshot(2), rotation, playerRound: { ...round, course: raisedCourse, phase: "awaiting_shot", pendingShot: null } });
    expect(scene.system.playerShotLanding()).toBeNull();
    scene.system.tick(input);
    expect(scene.system.playerShotLanding()!.landing).toEqual(worldToIso(path.landing.x + .5, path.landing.y + .5,
      surface(path.landing).height + 2, rotation));
    scene.system.destroy!();
    expect(scene.system.playerShotLanding()).toBeNull();
  });

  it("ends at tree contact without a continuing reference, envelope, landing or roll", () => {
    const scene = fixture();
    const { round } = playerShot();
    const path = { from: { x: 1, y: 5 }, landing: { x: 11, y: 5 }, apexHeightYards: 10, curveOffsetTiles: 2,
      envelope: [{ x: 10, y: 4 }, { x: 12, y: 4 }, { x: 11, y: 6 }],
      groundPath: [{ x: 11, y: 5 }, { x: 13, y: 6 }], blockedAt: .375 };
    scene.system.create!({ ...snapshot(), playerShotAim: path.landing,
      playerRound: { ...round, phase: "awaiting_shot", pendingShot: null } });
    const aim = scene.graphics.find(item => item.label === "player-pro-aim-reference")!;
    const marker = scene.fx.children.find(item => item.label === "player-pro-shot-overlay") as FakeContainer;
    const target = marker.children.at(-1) as FakeGraphics;
    const preview = { available: true, expectedFlight: path } as unknown as PlayerShotPreview;
    scene.system.tick(tickInput({ playerShotPreview: preview }));
    const overlay = scene.graphics.at(-1)!;
    expect(aim.visible).toBe(false);
    expect(target.visible).toBe(true);
    expect(target.circle).toHaveBeenCalled();
    expect(overlay.poly).not.toHaveBeenCalled();
    expect(overlay.ellipse).not.toHaveBeenCalled();
    expect(overlay.circle).not.toHaveBeenCalled();
    expect(scene.system.playerShotLanding()).toBeNull();
    const contact = sampleAuthoritativeFlightGeometry({ version: 1, from: path.from, to: path.landing,
      startHeightYards: 0, endHeightYards: 0, apexHeightYards: 10,
      curve: { kind: "lateral_quadratic_v1", lateralOffsetTiles: 2 } }, path.blockedAt);
    const at = worldToIso(contact.point.x + .5, contact.point.y + .5, contact.pathHeightYards / ELEVATION_STEP_YARDS);
    // Four trace passes end at contact; only the small obstruction cross follows.
    expect(overlay.lineTo.mock.calls[127]).toEqual([at.x, at.y - 2]);
    expect(overlay.lineTo.mock.calls).toHaveLength(132);
    expect(overlay.stroke).toHaveBeenCalledWith({ color: 0xff974c, width: 3 });
    const clear = { ...preview, expectedFlight: { ...path, blockedAt: undefined } };
    scene.system.tick(tickInput({ playerShotPreview: clear }));
    expect(aim.visible).toBe(true);
    expect(scene.system.playerShotLanding()).not.toBeNull();
    scene.system.tick(tickInput({ playerShotPreview: clear,
      practice: { dtMs: 0, zoom: 1, passers: false, t: key => key, following: true } }));
    expect(marker.visible).toBe(false);
    expect(aim.visible).toBe(false);
    expect(scene.system.playerShotLanding()).toBeNull();
    scene.system.tick(tickInput({ playerShotPreview: clear }));
    expect(marker.visible).toBe(true);
    expect(aim.visible).toBe(true);
    expect(scene.system.playerShotLanding()).not.toBeNull();
    scene.system.tick(tickInput({ playerShotPreview: { ...preview, available: false } }));
    expect(scene.system.playerShotLanding()).toBeNull();
    scene.system.tick(tickInput({ playerShotPreview: { ...preview, expectedFlight: { ...path, blockedAt: undefined, groundOnly: true } } }));
    expect(scene.system.playerShotLanding()).toBeNull();
    scene.system.tick(tickInput());
    expect(aim.visible).toBe(true);
    scene.system.update!({ ...snapshot(2), playerRound: { ...round, phase: "flight" } });
    scene.system.tick(tickInput({ playerShotPreview: { ...preview, expectedFlight: { ...path, blockedAt: undefined } } }));
    expect(scene.system.playerShotLanding()).toBeNull();
  });

  it("adds the existing golfer sprites when their atlas becomes ready after the first playback tick", () => {
    let ready = false;
    const scene = fixture({ atlasReady: () => ready });
    scene.system.create!({ ...snapshot(), playerRound: playerShot().round });
    const input = tickInput({ playerShotPlayback: playerShotPlaybackFrame("s1", .18) });
    scene.system.tick(input);
    expect(scene.sprites).toHaveLength(0);
    ready = true;
    scene.system.tick(input);
    expect(scene.sprites).toHaveLength(2);
    expect(scene.system.playerShotPlayback()!.golferFrame).toMatch(/_swing_\d_5$/);
    scene.system.tick(input);
    expect(scene.sprites).toHaveLength(2);
    scene.system.destroy!();
    scene.sprites.forEach((sprite) => expect(sprite.destroy).toHaveBeenCalledOnce());
  });
});


it.each(ISO_ROTATIONS)("walks both Pro identities with grounded feet and a stationary retained ball at rotation %i", (rotation) => {
  for (const partner of [false, true]) {
    const scene = fixture({ atlasReady: () => true });
    const course = { width: 16, height: 16, yardsPerTile: 5, tiles: Array(256).fill("green"),
      elevations: Array.from({ length: 256 }, (_, index) => index % 16 / 4 + Math.floor(index / 16) / 8),
      holes: [], obstacles: [] } as unknown as PlayerPlayableRound["course"];
    const surface = createGreenRolloutSurfaceSampler({ ...course, holes: [] }, undefined);
    const at = (x: number) => ({ point: { x, y: 5 }, heightYards: surface({ x, y: 5 }).height * ELEVATION_STEP_YARDS });
    const putt = (from: number, to: number, holed: boolean) => createRetainedShotMotion({
      identity: { shotId: `p${from}`, holeId: "h1", shotNumber: from, seed: 1, club: "Putter", style: "putt", modelVersion: "test" },
      yardsPerTile: 5, from: at(from), landing: at(from), physicalRest: at(to), flight: null, rollPath: [at(from), at(to)], holed,
    })!;
    const first = putt(2, 4, false), second = putt(4, 5, true);
    const shot = { id: "putts", club: "Putter", carryYards: 0, from: first.from.point, aim: second.physicalRest.point,
      sharedOutcome: { motion: first }, greenPutting: { strokes: [second] } } as unknown as PlayerShotTrace;
    const round = { id: "r1", phase: "flight", pendingShot: shot, shots: [], ball: shot.from, course,
      ...(partner && { practicePartner: { status: "playing" } }) } as unknown as PlayerPlayableRound;
    // Static overlay also accesses the other ball; mark the user's hole complete.
    if (partner) round.scorecard = [{ complete: true }] as PlayerPlayableRound["scorecard"];
    scene.system.create!({ ...snapshot(), playerRound: round });
    const timeline = playerStrokeTimeline(shot, course), span = timeline.spans[1]!;
    for (const [phase, elapsed] of [["walk", span.elapsedStart + 425],
      ["turn", timeline.elapsedAt(span.strokeStart) - 250], ["settle", timeline.elapsedAt(span.strokeStart) - 100]] as const) {
      const progress = timeline.progressAt(elapsed);
      const frame = createPlayerShotPlaybackDriver(shot, { version: 1, shotId: shot.id, progress }, course).frame();
      scene.system.tick(tickInput({ rotation, playerShotPlayback: frame }));
      const diagnostics = scene.system.playerShotPlayback()!;
      expect(diagnostics.phase).toBe(phase);
      expect(diagnostics.point).toEqual(second.from.point);
      expect(diagnostics.ball).toEqual(worldToIso(4.5, 5.5, second.from.heightYards / ELEVATION_STEP_YARDS, rotation));
      expect(scene.system.tendedHoleId()).toBe("h1");
      expect(diagnostics.golferFrame).toContain(`golfer${partner ? 1 : 0}_${phase === "walk" ? "walk" : "idle"}_`);
      const point = diagnostics.golferPoint!;
      const feet = worldToIso(point.x + .5, point.y + .5, surface(point).height, rotation);
      for (const sprite of scene.sprites) {
        expect(sprite.position).toMatchObject({ x: feet.x - 5, y: feet.y });
        expect(sprite.anchor.y).toBe(69 / 72);
      }
      if (phase === "walk") expect(point.x).toBeGreaterThan(2);
      else expect(point).toEqual(second.from.point);
    }
    scene.system.destroy!();
  }
});

it("follows the actual bend by distance, including the last leg's facing at rest", () => {
  const route = { points: [{ x: 2, y: 3 }, { x: 2, y: 6 }, { x: 3, y: 6 }], distance: 4 };
  expect(playerWalkSample(route, .5)).toEqual({ point: { x: 2, y: 5 }, dx: 0, dy: 3, distance: 2 });
  expect(playerWalkSample(route, .875)).toEqual({ point: { x: 2.5, y: 6 }, dx: 1, dy: 0, distance: 3.5 });
  expect(playerWalkSample(route, 1)).toEqual({ point: route.points[2], dx: 1, dy: 0, distance: 4 });
});

it.each(ISO_ROTATIONS)("walks the previous golfer clear, then holds the waiting spot and camera through the putt at %i", rotation => {
  const scene = fixture({ atlasReady: () => true });
  const pin = { x: 8, y: 8 };
  const course = { width: 20, height: 20, yardsPerTile: 10, tiles: Array(400).fill("green"),
    elevations: Array(400).fill(2), obstacles: [], holes: [{ id: "h1", tee: { x: 14, y: 8 }, pin }] };
  const at = (x: number) => ({ point: { x, y: 8 }, heightYards: 5 });
  const stroke = (id: string, x: number, to: number, holed: boolean, club = "Putter") => createRetainedShotMotion({
    identity: { shotId: id, holeId: "h1", shotNumber: 1, seed: 1, club, style: "putt", modelVersion: "test" },
    yardsPerTile: 10, from: at(x), landing: at(x), physicalRest: at(to), flight: null,
    rollPath: [at(x), at(to)], holed,
  })!;
  const shot = { id: "s1", club: "Chip", carryYards: 0, holeId: "h1", from: at(14).point, aim: pin,
    sharedOutcome: { motion: stroke("s1", 14, 10, false, "Chip") }, greenPutting: { strokes: [stroke("tap", 10, 8, true)] } };
  const round = { id: "practice-first", kind: "exhibition", phase: "flight", currentHoleIndex: 0, course,
    pendingShot: shot, shots: [], ball: shot.from, opponent: { id: "other" }, scorecard: [{ complete: false }],
    practicePartner: { version: 1, status: "holed", shots: [{ id: "partner-shot-1", holeId: "h1",
      sharedOutcome: { motion: stroke("partner-shot-1", 7, 8, true) } }] } } as unknown as PlayerPlayableRound;
  const timeline = playerStrokeTimeline(round.pendingShot!, round.course);
  const span = timeline.spans[1]!;
  const frameAt = (progress: number) => createPlayerShotPlaybackDriver(round.pendingShot!,
    { version: 1, shotId: shot.id, progress }, round.course).frame();
  const walking = frameAt(timeline.progressAt(span.elapsedStart + 325));
  expect(walking.transition?.phase).toBe("walk");
  const putting = frameAt(span.contact + .01);
  scene.system.create!({ ...snapshot(), rotation, playerRound: round });
  const sceneAt = (frame: typeof walking) => {
    scene.system.tick(tickInput({ rotation, playerShotPlayback: frame }));
    return scene.system.playerShotPlayback()!;
  };
  const previous = sceneAt(frameAt(0)).watcher!;
  expect(previous.point).toEqual(at(7).point);
  expect(previous.walking).toBe(false);
  const crossing = sceneAt(walking).watcher!;
  expect(crossing.walking).toBe(true);
  expect(crossing.frame).toContain("golfer1_walk_");
  expect(crossing.point).not.toEqual(previous.point);
  expect(sceneAt(frameAt(walking.progress)).watcher).toEqual(crossing);
  const watch = sceneAt(putting).watcher!;
  expect(watch.frame).toContain("golfer1_idle_");
  expect(watch.point).not.toEqual(crossing.point);
  const subject = { x: watch.point.x + .5, y: watch.point.y + .5, elevation: 2 };
  const wide = playerPuttCloseUpFocus(round, walking, rotation)!;
  const close = playerPuttCloseUpFocus(round, putting, rotation)!;
  expect(wide.points).toContainEqual(subject);
  expect(wide.points).toContainEqual({ x: 7.5, y: 8.5, elevation: 2 });
  expect(wide.points).toContainEqual({ x: 14.5, y: 8.5, elevation: 2 });
  expect(close.points).toContainEqual(subject);
  expect(close.id).not.toBe(wide.id);
  expect(close.points).not.toContainEqual({ x: 14.5, y: 8.5, elevation: 2 });
  const result = frameAt((span.motionEnd + span.end) / 2);
  expect(result.outcome?.kind).toBe("holed");
  expect(sceneAt(result).golferFrame).toContain("golfer0_ack_");
  expect(sceneAt(result).watcher?.frame).toContain("golfer1_idle_");
  scene.system.tick(tickInput({ rotation, playerShotPlayback: result, reducedMotion: true }));
  expect(scene.system.playerShotPlayback()?.golferFrame).not.toContain("_ack_");
  for (const frame of [putting, result, result]) {
    expect(sceneAt(frame).watcher?.point).toEqual(watch.point);
    const shadows = scene.graphics.filter(item => item.label === "player-pro-contact-shadow");
    expect(shadows).toHaveLength(2);
    expect(scene.sprites).toHaveLength(4);
    for (const [i, shadow] of shadows.entries()) {
      expect(shadow.visible).toBe(true);
      expect(shadow.position.x).toBe(scene.sprites[2 * i]!.position.x);
      expect(shadow.position.y).toBe(scene.sprites[2 * i]!.position.y);
    }
  }
  const solo = { ...round, practicePartner: undefined };
  scene.system.update!({ ...snapshot(2), rotation, playerRound: solo });
  scene.system.tick(tickInput({ rotation, playerShotPlayback: putting }));
  expect(scene.system.playerShotPlayback()!.watcher).toBeUndefined();
  expect(playerPuttCloseUpFocus(solo, putting, rotation)?.points).not.toContainEqual(subject);
  expect(scene.sprites[2]!.visible).toBe(false);
  scene.system.destroy!();
  for (const sprite of scene.sprites) expect(sprite.destroy).toHaveBeenCalledOnce();
});

it("keeps path walkers moving through cloned checkpoints and yields to live play", () => {
  const scene = fixture({ atlasReady: () => true });
  const { round, shot } = playerShot();
  const tiles = Array(256).fill("rough");
  for (let x = 1; x <= 14; x++) tiles[x + 10 * 16] = "path";
  const practiceRound = { ...round, kind: "exhibition", currentHoleIndex: 0, scorecard: [{ complete: false }],
    course: { width: 16, height: 16, tiles, elevations: Array(256).fill(2), obstacles: [], yardsPerTile: 10,
      holes: [{ id: "h1", tee: shot.from, pin: { x: 14, y: 5 } }] },
    practicePartner: { status: "waiting", shots: [] }, opponent: { id: "other" },
  } as unknown as PlayerPlayableRound;
  const sample = (dtMs: number, passers = true, reducedMotion = false) => {
    scene.system.tick(tickInput({ playerShotPlayback: playerShotPlaybackFrame(shot.id, .5),
      practice: { dtMs, passers, t: key => key, zoom: 1 }, reducedMotion }));
    return scene.system.playerShotPlayback()?.passers;
  };
  scene.system.create!({ ...snapshot(), playerRound: practiceRound });
  const initial = sample(100)!;
  for (let n = 0; n < 15; n++) {
    scene.system.update!({ ...snapshot(n + 2), playerRound: structuredClone(practiceRound) });
    sample(100);
  }
  const advanced = sample(0)!;
  expect(advanced[0]!.x).toBeGreaterThan(initial[0]!.x + 1);
  expect(sample(0)).toEqual(advanced);
  expect(sample(100, false)).toBeUndefined();
  expect(sample(100, true, true)).toBeUndefined();
  const autoDetail = (watchingGuest: boolean, reducedMotion = false) => {
    scene.system.tick(tickInput({ playerShotPlayback: playerShotPlaybackFrame(shot.id, .5),
      practice: { dtMs: 0, passers: true, watchingGuest, t: key => key, zoom: 1 }, animationsEnabled: false, reducedMotion }));
    return scene.system.playerShotPlayback()?.passers;
  };
  expect(autoDetail(false)).toBeUndefined();
  expect(autoDetail(true)).toEqual(advanced);
  expect(autoDetail(true, true)).toBeUndefined();
  expect(sample(0)).toEqual(advanced);
  scene.system.destroy!();
  expect(scene.fx.children).toHaveLength(0);
});

it("reveals a resolved drop only after physical rest and clears it on the next flight", () => {
  const scene = fixture({ atlasReady: () => true });
  const { shot, round, motion } = playerShot();
  const pending = { ...shot, sharedOutcome: { ...shot.sharedOutcome, relief: { status: "resolved", finalPosition: motion.reliefPosition } } } as PlayerShotTrace;
  scene.system.create!({ ...snapshot(), playerRound: { ...round, pendingShot: pending } });
  const sample = (progress?: number) => {
    scene.system.tick(tickInput({ playerShotPlayback: { ...playerShotPlaybackFrame(shot.id, progress == null ? .4 : .98),
      ...(progress != null && { motionProgress: 1, outcome: { kind: "penalty_area" as const,
        rest: motion.physicalRest, durationMs: 850, strokeIndex: 0, progress } }) } }));
    return scene.system.playerShotPlayback()!;
  };
  expect(sample().relief).toBeUndefined();
  expect(sample(.1).relief).toBeUndefined();
  expect(sample(.7)).toMatchObject({ point: motion.physicalRest.point, relief: motion.reliefPosition });
  expect(sample().relief).toBeUndefined();
});
