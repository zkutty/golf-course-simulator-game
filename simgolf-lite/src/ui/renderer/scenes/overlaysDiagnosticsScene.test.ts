import { describe, expect, it, vi } from "vitest";
import type * as PIXI from "pixi.js";
import { DEFAULT_COURSE } from "../../../game/models/defaults";
import type { TerrainStrokePreview } from "../../../game/models/terrainStroke";
import type { RenderSnapshot } from "../RenderSnapshot";
import { SceneSystemHost } from "../SceneSystemHost";
import { createOverlaysDiagnosticsSceneSystem, playerShotGolferPose, type OverlayTickInput } from "./overlaysDiagnosticsScene";
import { createRetainedShotMotion } from "../../../game/rules/shotMotion";
import { ELEVATION_STEP_YARDS, resolveObstacleCollision } from "../../../game/rules/obstacleCollision";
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

function playerShot() {
  const flight = resolveObstacleCollision({ from: { x: 1, y: 5 }, to: { x: 11, y: 5 }, flight: { profile: "standard", apexHeightYards: 10,
    curve: { kind: "lateral_quadratic_v1", lateralOffsetTiles: 2 } }, width: 16, height: 16, yardsPerTile: 10,
    endpointHeightsYards: { from: 5, to: 5 }, obstacles: [], retainGeometry: true }).retained!;
  const at = (x: number, y: number) => ({ point: { x, y }, heightYards: 5 });
  const motion = createRetainedShotMotion({ identity: { shotId: "s1", holeId: "h1", shotNumber: 1, seed: 1, club: "7 Iron", style: "fade", modelVersion: "club_styles_v1" },
    yardsPerTile: 10, from: at(1, 5), landing: at(11, 5), physicalRest: at(12, 6), flight,
    rollPath: [at(11, 5), at(12, 5), at(12, 6)], holed: false, reliefPosition: { x: 2, y: 2 } })!;
  const shot = { id: "s1", from: { x: 1, y: 5 }, aim: { x: 11, y: 5 }, rest: { x: 2, y: 2 }, club: "7 Iron", penaltyStrokes: 1,
    sharedOutcome: { motion }, greenRollout: { landing: { x: 11, y: 5 }, path: [{ x: 11, y: 5 }, { x: 12, y: 6 }] } } as unknown as PlayerShotTrace;
  const round = { id: "r1", phase: "flight", pendingShot: shot, shots: [], ball: shot.from } as unknown as PlayerPlayableRound;
  return { shot, round, motion };
}

class FakeGraphics extends FakeDisplay {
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

  it("keeps settled physical rest and the legal relief marker separate", () => {
    const scene = fixture();
    const { round, shot } = playerShot();
    scene.system.create!({ ...snapshot(), surfaceHeightAt: () => 2, playerRound: { ...round, phase: "awaiting_shot", pendingShot: null, shots: [shot], ball: { x: 2, y: 2 } } });
    const graphics = scene.graphics.at(-1)!;
    const rest = worldToIso(12.5, 6.5, 2, 0);
    const relief = worldToIso(2.5, 2.5, 2, 0);
    expect(graphics.circle).toHaveBeenCalledWith(rest.x, rest.y - 2, 3);
    expect(graphics.circle).toHaveBeenCalledWith(relief.x, relief.y - 2, 9);
    expect(graphics.lineTo).not.toHaveBeenCalledWith(relief.x, relief.y - 2);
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
    expect(arc.lineTo).toHaveBeenCalledTimes(64);
    const expectedLanding = worldToIso(11.5, 5.5, 0, 0);
    expect(arc.ellipse).toHaveBeenCalledWith(expectedLanding.x, expectedLanding.y, 4, 2.5);
    scene.system.tick(tickInput({ playerShotPreview: preview }));
    expect(arc.clear).toHaveBeenCalledOnce();
    scene.system.tick(tickInput({ playerShotPreview: { ...preview, expectedFlight: { ...preview.expectedFlight!, curveOffsetTiles: -2 } } }));
    expect(arc.clear).toHaveBeenCalledTimes(2);
    expect(arc.lineTo).toHaveBeenCalledTimes(128);
    expect(scene.system.playerShotPlayback()).toBeNull();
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
