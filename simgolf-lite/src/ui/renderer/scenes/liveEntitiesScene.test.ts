import { greenShotRenderPoint } from "../../../game/render/greenShotAlignment";
import { bunkerDepthAtWorld } from "../../../game/render/bunkerContact";
import { createRetainedShotMotion, sampleRetainedShotMotion } from "../../../game/rules/shotMotion";
import { resolveObstacleCollision } from "../../../game/rules/obstacleCollision";
import { tileCenterIso, type IsoRotation } from "../../../game/render/iso";
import { describe, expect, it, vi } from "vitest";
import type * as PIXI from "pixi.js";
import type { GolferRenderData } from "../../../game/live/types";
import { DEFAULT_COURSE } from "../../../game/models/defaults";
import type { RenderSnapshot } from "../RenderSnapshot";
import { SceneSystemHost } from "../SceneSystemHost";
import { createLiveEntitiesSceneSystem } from "./liveEntitiesScene";
import * as emoteFeed from "../../../game/render/emoteFeed";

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
  scale = point(1, 1);
  anchor = point();
  visible = true;
  zIndex = 0;
  alpha = 1;
  tint: number | string = 0xffffff;
  texture: unknown = null;
  rotation = 0;
  destroy = vi.fn((_options?: { children?: boolean }) => {});
}

class FakeGraphics extends FakeDisplay {
  rect = vi.fn().mockReturnThis();
  clear = vi.fn().mockReturnThis();
  circle = vi.fn().mockReturnThis();
  ellipse = vi.fn().mockReturnThis();
  stroke = vi.fn().mockReturnThis();
  fill = vi.fn().mockReturnThis();
  moveTo = vi.fn().mockReturnThis();
  lineTo = vi.fn().mockReturnThis();
  roundRect = vi.fn().mockReturnThis();
  star = vi.fn().mockReturnThis();
  arc = vi.fn().mockReturnThis();
  poly = vi.fn().mockReturnThis();
}

class FakeSprite extends FakeDisplay {}

class FakeText extends FakeSprite {
  text = "";
}

class FakeContainer extends FakeDisplay {
  children: FakeDisplay[] = [];
  addLog: string[] | null = null;
  override destroy = vi.fn((options?: { children?: boolean }) => {
    if (!options?.children) return;
    for (const child of this.children) child.destroy(options);
    this.children = [];
  });

  addChild<T extends FakeDisplay>(...children: T[]): T {
    for (const child of children) {
      child.parent = this;
      this.children.push(child);
      this.addLog?.push(this.label);
    }
    return children[0];
  }

  removeChild<T extends FakeDisplay>(child: T): T {
    this.children = this.children.filter((candidate) => candidate !== child);
    child.parent = null;
    return child;
  }
}

function golfer(id = 7, patch: Partial<GolferRenderData> = {}): GolferRenderData {
  return {
    id,
    x: 4,
    y: 6,
    ballX: null,
    ballY: null,
    ballToX: null,
    ballToY: null,
    color: "#f00",
    mood: 0.7,
    thought: null,
    archetype: "casual",
    segKind: "walk",
    segT: 0,
    shot: null,
    dirX: 1,
    dirY: 0,
    scoredHoles: 0,
    lastHoleDelta: 0,
    ...patch,
  };
}

function receipt(): NonNullable<GolferRenderData["refreshment"]> {
  return { id: "cup-7", guestId: 7, guest: "Quinn", courseId: "main", holeId: "h1", hole: 1,
    minute: 1, result: "served", item: "refreshment", amount: 4, vendorId: "a", vendorName: "Robin" };
}

function snapshot(revision = 1, patch: Partial<RenderSnapshot> = {}): RenderSnapshot {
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
    surfaceHeightAt: () => 2,
    revisions: {
      atmosphere: 0,
      surfaceCare: 0,
      structuresProps: 0,
      playerProCollection: 0,
      mobilityEntities: 0,
      liveEntities: revision,
      naturalProps: 0,
      overlaysDiagnostics: 0,
      estateSurvey: 0,
    },
    ...patch,
  };
}

const unbounded = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };

function fixture(options: { missingServiceArt?: boolean; atlasReady?: boolean; addLog?: string[]; readPopulation?: () => { readonly generation: symbol; readonly golfers: readonly GolferRenderData[] } } = {}) {
  const world = new FakeContainer();
  world.scale.set(1);
  const frames: string[] = [];
  const objects = new FakeContainer();
  objects.label = "objects";
  const terrainDecals = new FakeContainer();
  terrainDecals.label = "terrainDecals";
  const fx = new FakeContainer();
  fx.label = "fx";
  const screenOverlay = new FakeContainer();
  screenOverlay.label = "screenOverlay";
  screenOverlay.addLog = options.addLog ?? null;
  world.addChild(objects, terrainDecals, fx);
  const containers: FakeContainer[] = [];
  const graphics: FakeGraphics[] = [];
  const sprites: FakeSprite[] = [];
  const texture = { destroy: vi.fn() };
  const system = createLiveEntitiesSceneSystem(
    {
      objects: objects as unknown as PIXI.Container,
      terrainDecals: terrainDecals as unknown as PIXI.Container,
      fx: fx as unknown as PIXI.Container,
      screenOverlay: screenOverlay as unknown as PIXI.Container,
    },
    {
      ...{ readPopulation: options.readPopulation },
      atlasReady: () => options.atlasReady ?? false,
      golferFrame: name => {
        frames.push(name);
        return options.missingServiceArt && name.includes("_drink") ? undefined : texture as unknown as PIXI.Texture;
      },
      createContainer: () => {
        const container = new FakeContainer();
        containers.push(container);
        return container as unknown as PIXI.Container;
      },
      createGraphics: () => {
        const graphic = new FakeGraphics();
        graphics.push(graphic);
        return graphic as unknown as PIXI.Graphics;
      },
      createSprite: () => {
        const sprite = new FakeSprite();
        sprites.push(sprite);
        return sprite as unknown as PIXI.Sprite;
      },
      createText: () => new FakeText() as unknown as PIXI.Text,
    },
  );
  return { frames, objects, terrainDecals, fx, screenOverlay, containers, graphics, sprites, texture, system };
}

function tick(scene: ReturnType<typeof fixture>, golfers: readonly GolferRenderData[], tickMobilityEntities = vi.fn()) {
  scene.system.tickEffects(1_000, true);
  scene.system.tickEntities({
    nowMs: 1_000,
    animationsEnabled: true,
    golfers,
    cullBounds: unbounded,
    worldPointToScreen: (x, y) => ({ x, y }),
    followCamera: vi.fn(),
    startleAtmosphere: vi.fn(),
    tickMobilityEntities,
  });
  return tickMobilityEntities;
}

describe("live golfer, ball, emote, and transient scene ownership", () => {
  it("anchors the offer to the reserved employee and turns off the voice on release", () => {
    const guest = golfer(7, { x: 3, y: 4, speaker: "Quinn", detour: "outbound", detourKind: "cart", vendorId: "a",
      vendorOffer: { phase: "offer", progress: .2, result: "satisfied" } });
    const vendor = { id: "a", name: "Robin", courseId: "main", x: 4, y: 4, dx: 1, dy: 0, distance: 0, guestId: 7 };
    const population = { generation: Symbol(), golfers: [guest], vendors: [vendor] };
    const scene = fixture({ readPopulation: () => population });
    new SceneSystemHost([scene.system]).sync(snapshot(1));
    const draw = () => scene.system.tickEntities({
      viewportWidth: 720, viewportHeight: 600, nowMs: 1_000, animationsEnabled: true, golfers: [], cullBounds: unbounded,
      worldPointToScreen: (x, y) => ({ x: x * 64, y: y * 64 }), followCamera: vi.fn(),
      startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn(),
    });
    draw();
    const line = scene.screenOverlay.children.find(c => c.label === "course-encounter") as FakeText;
    expect(line.position.x).toBe(288);
    expect(line.text).toMatch(/^Robin · .+\?$/);
    guest.detour = "service";
    guest.vendorOffer = undefined;
    guest.segKind = "pause";
    guest.handoffProgress = .1;
    guest.refreshment = receipt();
    draw();
    expect(line.text).toBe("Robin · Here you go, Quinn!");
    guest.handoffProgress = .49;
    draw();
    expect(line.text).toBe("Robin · Here you go, Quinn!");
    // The speaker steps in with the cup, moving the caption with them.
    expect(line.position.x).toBe(245);
    guest.handoffProgress = .5;
    draw();
    expect(line.text).toMatch(/^Quinn · /);
    expect(line.position.x).toBe(224);
    vendor.guestId = 8;
    draw();
    expect(line.visible).toBe(false);
    guest.detour = "return";
    population.vendors.length = 0;
    draw();
    expect(scene.screenOverlay.children.every(c => c.label !== "beverage-staff-label" || !c.visible)).toBe(true);
  });

  it("keeps a quick reply readable on departure, then yields to play or expires", () => {
    const guest = golfer(7, { x: 3, y: 4, speaker: "Quinn", segKind: "pause", vendorId: "a",
      vendorOffer: { phase: "reply", progress: .7, result: "cost" },
      refreshment: { ...receipt(), result: "cost", amount: 0 } });
    const population = { generation: Symbol(), golfers: [guest], vendors: [
      { id: "a", name: "Robin", courseId: "main", x: 5, y: 4, dx: -1, dy: 0, distance: 0, guestId: 7 },
    ] };
    const scene = fixture({ readPopulation: () => population });
    scene.system.create!(snapshot());
    const draw = (nowMs: number) => scene.system.tickEntities({
      viewportWidth: 720, viewportHeight: 600, nowMs, animationsEnabled: true, golfers: [], cullBounds: unbounded,
      worldPointToScreen: (x, y) => ({ x: x * 64, y: y * 64 }), followCamera: vi.fn(),
      startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn(),
    });
    draw(1000);
    const line = scene.screenOverlay.children.find(c => c.label === "course-encounter") as FakeText;
    const answer = line.text;
    guest.vendorOffer = undefined;
    guest.vendorId = undefined;
    guest.x++;
    draw(1250);
    expect(line.visible).toBe(true);
    expect(line.text).toBe(answer);
    expect(line.position.x).toBe(288);
    draw(2801);
    expect(line.visible).toBe(false);
    scene.system.destroy!();
  });

  it("keeps the same shirt, feet and sprites throughout the handoff and uses an empty-hand refusal", () => {
    const guest = golfer(7, { x: 3, y: 4, segKind: "pause", detour: "service", detourKind: "cart",
      handoffProgress: .18, vendorId: "a", refreshment: { ...receipt(), reaction: "chuckle" } });
    const population = { generation: Symbol(), golfers: [guest], vendors: [
      { id: "a", courseId: "main", x: 4, y: 4, dx: -1, dy: 0, distance: 0, guestId: 7 },
    ] };
    const scene = fixture({ atlasReady: true, readPopulation: () => population });
    scene.system.create!(snapshot());
    tick(scene, []);
    const original = [...scene.sprites];
    const shirt = scene.frames.at(-1)!.split("_")[0];
    for (const [p, col] of [[.18, 2], [.30, 4], [.64, 8], [.93, 15]]) {
      guest.handoffProgress = p;
      tick(scene, []);
      expect(scene.frames.at(-1)).toBe(shirt + "_drink_t_0_" + col);
      expect(scene.sprites).toEqual(original);
      expect(scene.sprites.every(s => s.visible)).toBe(true);
      expect(scene.system.golferGrounding(7, [guest])!.holder).toMatchObject({ visible: true });
    }
    guest.detour = "return";
    tick(scene, []);
    expect(scene.frames.at(-1)).not.toContain("drink");
    guest.detour = undefined;
    guest.vendorOffer = { phase: "reply", progress: .5, result: "cost" };
    guest.refreshment = { ...receipt(), result: "cost", amount: 0, reaction: "doubleTake" };
    tick(scene, []);
    expect(scene.frames.at(-1)).toBe(shirt + "_drink_t_0_17");
    scene.system.destroy!();
  });

  it("uses fallback art for timed refusals and late service replies to the actual guest and retires their captions", () => {
    const guest = golfer(7, { x: 3, y: 4, speaker: "Quinn", segKind: "pause", vendorId: "a",
      vendorOffer: { phase: "reply", progress: .7, result: "cost" },
      refreshment: { ...receipt(), result: "cost", amount: 0, reaction: "doubleTake" } });
    const population = { generation: Symbol(), golfers: [guest], vendors: [
      { id: "a", name: "Robin", courseId: "main", x: 5, y: 4, dx: -1, dy: 0, distance: 0, guestId: 7 },
    ] };
    const scene = fixture({ atlasReady: true, missingServiceArt: true, readPopulation: () => population });
    scene.system.create!(snapshot());
    scene.system.tickEntities({ viewportWidth: 720, viewportHeight: 600, nowMs: 1000, animationsEnabled: true,
      golfers: [], cullBounds: unbounded, worldPointToScreen: (x, y) => ({ x: x * 64, y: y * 64 }),
      followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() });
    const line = scene.screenOverlay.children.find(c => c.label === "course-encounter") as FakeText;
    expect(line.position.x).toBe(224);
    expect(line.text).toMatch(/^Quinn · /);
    expect(line.text).not.toContain("Here you go");
    const replyActor = scene.graphics.find(g => g.label === "golfer-refreshment-7")!;
    expect(replyActor.visible).toBe(true);
    // The refusal is body language only; cup graphics are never painted.
    expect(replyActor.poly).toHaveBeenCalledTimes(1);
    guest.vendorOffer = undefined;
    tick(scene, []);
    expect(line.visible).toBe(false);
    expect(replyActor.visible).toBe(false);
  });

  it("renders a grounded fallback cup only at committed service and restores the golfer on departure", () => {
    const guest = golfer(7, { x: 3, y: 4, segKind: "pause", detour: "service", detourKind: "cart",
      handoffProgress: .64, vendorId: "a", refreshment: receipt() });
    const population = { generation: Symbol(), golfers: [guest], vendors: [
      { id: "a", courseId: "main", x: 4, y: 4, dx: -1, dy: 0, distance: 0, guestId: 7 },
    ] };
    const scene = fixture({ atlasReady: true, missingServiceArt: true, readPopulation: () => population });
    scene.system.create!(snapshot());
    tick(scene, []);
    const cupActor = scene.graphics.find(g => g.label === "golfer-refreshment-7")!;
    const vendor = scene.graphics.find(g => g.label === "beverage-vendor-a")!;
    expect(cupActor.visible).toBe(true);
    expect(scene.sprites.every(s => !s.visible)).toBe(true);
    expect(scene.system.golferGrounding(7, [guest])!.holder).toMatchObject({ visible: true });
    const drawn = cupActor.clear.mock.calls.length;
    tick(scene, []);
    expect(cupActor.clear).toHaveBeenCalledTimes(drawn);
    expect(vendor.clear).toHaveBeenCalledOnce();
    guest.handoffProgress = .82;
    tick(scene, []);
    expect(cupActor.clear).toHaveBeenCalledTimes(drawn + 1);
    guest.detour = "return";
    tick(scene, []);
    expect(cupActor.visible).toBe(false);
    expect(scene.sprites.every(s => s.visible)).toBe(true);
    guest.detour = "service";
    guest.shot = "swing";
    tick(scene, []);
    expect(cupActor.visible).toBe(false);
    guest.shot = null;
    population.vendors.length = 0;
    tick(scene, []);
    expect(cupActor.visible).toBe(false);
    scene.system.destroy!();
    expect(cupActor.destroy).toHaveBeenCalledOnce();
  });

  it("keeps one roaming vendor between tee times and retires the actor when the shift ends", () => {
    const vendor = { id: "robin", courseId: "main", x: 6, y: 3, dx: 1, dy: 0, distance: 0 };
    const population = { generation: Symbol(), golfers: [], vendors: [vendor] };
    const scene = fixture({ readPopulation: () => population });
    new SceneSystemHost([scene.system]).sync(snapshot(1));
    tick(scene, []);
    const actor = scene.graphics.find(g => g.label === "beverage-vendor-robin")!;
    expect(actor.parent).toBe(scene.objects);
    const x = actor.position.x;
    tick(scene, []);
    expect(actor.clear).toHaveBeenCalledOnce();
    vendor.x += .25;
    vendor.distance += .25;
    tick(scene, []);
    expect(actor.position.x).not.toBe(x);
    expect(actor.clear).toHaveBeenCalledTimes(2);
    expect(scene.objects.children).toEqual([actor]);
    population.vendors.length = 0;
    tick(scene, []);
    expect(actor.destroy).toHaveBeenCalledOnce();
    expect(scene.objects.children).toHaveLength(0);
  });

  it("keeps pooled display identity across revision updates and tears down only owned resources", () => {
    const scene = fixture();
    const host = new SceneSystemHost([scene.system]);
    const first = snapshot(1);
    expect(host.sync(first)).toEqual(["liveEntities"]);
    tick(scene, [golfer()]);

    expect(scene.system.diagnostics().golfers).toBe(1);
    expect(scene.objects.children).toHaveLength(2);
    expect(scene.terrainDecals.children).toHaveLength(1);
    expect(scene.fx.children).toHaveLength(1);
    const ownedObjects = [...scene.objects.children];

    expect(host.sync(first)).toEqual([]);
    expect(host.sync(snapshot(2, { rotation: 90 }))).toEqual(["liveEntities"]);
    tick(scene, [golfer()]);
    expect(scene.objects.children).toEqual(ownedObjects);

    host.dispose();
    expect(scene.objects.children).toEqual([]);
    expect(scene.terrainDecals.children).toEqual([]);
    expect(scene.fx.children).toEqual([]);
    expect(scene.screenOverlay.children).toEqual([]);
    expect(scene.system.diagnostics()).toEqual({ golfers: 0, bubbles: 0, ripples: 0, impacts: 0 });
  });

  it("retires departed golfers before the M51 mobility callback and then places emotes", () => {
    const order: string[] = [];
    const scene = fixture({ addLog: order });
    scene.system.create!(snapshot());
    const mobility = vi.fn(() => order.push("mobility"));
    tick(scene, [golfer()], mobility);

    expect(mobility).toHaveBeenCalledOnce();
    expect(scene.system.diagnostics().golfers).toBe(1);
    expect(order[0]).toBe("mobility");
    expect(order.slice(1)).toContain("screenOverlay");

    const retiredBeforeMobility = vi.fn(() => {
      expect(scene.system.diagnostics().golfers).toBe(0);
    });
    tick(scene, [], retiredBeforeMobility);
    expect(retiredBeforeMobility).toHaveBeenCalledOnce();

    const emptyCourseMobility = tick(scene, []);
    expect(emptyCourseMobility).toHaveBeenCalledOnce();
    expect(scene.system.diagnostics()).toEqual({ golfers: 0, bubbles: 0, ripples: 0, impacts: 0 });
  });

  it("borrows atlas textures while destroying its sprites and containers idempotently", () => {
    const scene = fixture({ atlasReady: true });
    scene.system.create!(snapshot());
    tick(scene, [golfer()]);
    expect(scene.sprites).toHaveLength(2);
    expect(scene.sprites.every((sprite) => sprite.texture === scene.texture)).toBe(true);

    scene.system.destroy!();
    scene.system.destroy!();
    expect(scene.texture.destroy).not.toHaveBeenCalled();
    expect(scene.sprites.every((sprite) => sprite.destroy.mock.calls.length === 1)).toBe(true);
    expect(scene.graphics.some((graphic) => graphic.destroy.mock.calls.length > 0)).toBe(true);
  });

  it("keeps camera follow and M51 ordering as callbacks without taking gameplay authority", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    const followCamera = vi.fn();
    const mobility = vi.fn();
    scene.system.tickEntities({
      nowMs: 1_000,
      animationsEnabled: false,
      golfers: [golfer(3, { x: 11, y: 12 })],
      selectedGolferId: 3,
      followSelected: true,
      cullBounds: unbounded,
      worldPointToScreen: (x, y) => ({ x, y }),
      followCamera,
      startleAtmosphere: vi.fn(),
      tickMobilityEntities: mobility,
    });

    expect(followCamera).toHaveBeenCalledWith(11, 12);
    expect(mobility).toHaveBeenCalledOnce();
  });

  it.each([0, 90, 180, 270].flatMap(rotation => [-4, 0, 4].map(slope => [rotation, slope] as const)))("aligns both green lies at %s degrees on slope %s", (rotationValue, slope) => {
    const rotation = rotationValue as 0 | 90 | 180 | 270;
    const scene = fixture();
    const tiles = DEFAULT_COURSE.tiles.map(() => "rough" as const);
    const greenTiles = [...tiles] as typeof DEFAULT_COURSE.tiles;
    greenTiles[6 * DEFAULT_COURSE.width + 4] = "green";
    const course = { ...DEFAULT_COURSE, tiles: greenTiles };
    const surfaceHeightAt = (x: number, y: number) => 2 + slope * (x - 4.5) + slope / 2 * (y - 6.5);
    scene.system.create!(snapshot(1, { rotation, effectiveTiles: greenTiles, course, surfaceHeightAt }));
    const input = { nowMs: 1000, animationsEnabled: true, selectedGolferId: 3, followSelected: true,
      cullBounds: unbounded, worldPointToScreen: (x: number, y: number) => ({ x, y }),
      followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() };
    for (const followSelected of [true, false]) {
      for (const x of [4.941, 3.941]) {
        const point = { x, y: 6.03 };
        scene.system.tickEntities({ ...input, followSelected, golfers: [golfer(3, { ballX: x, ballY: point.y })] });
        const render = greenShotRenderPoint(course, point);
        const expected = tileCenterIso(render.x, render.y, surfaceHeightAt(render.x + .5, render.y + .5), rotation);
        expect(scene.objects.children[1].position).toMatchObject(expected);
        expect(scene.terrainDecals.children[0].position).toMatchObject(expected);
        expect(render.x).toBeLessThan(x);
      }
    }
    expect(scene.screenOverlay.children.some(child => child.label === "watched-green-edge-lie")).toBe(false);
    scene.system.destroy!();
  });

  it("frames a paid walk only in Follow and captions its confirmed payment once", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    const followCamera = vi.fn();
    const arrival = { stage: "paid" as const, leader: true, lead: "Lee", partySize: 2, total: 122,
      entrance: { x: 5, y: 7 }, tee: { x: 14, y: 12 } };
    const input = { nowMs: 1000, animationsEnabled: true, selectedGolferId: 3, followSelected: false,
      golfers: [golfer(3, { x: 5, y: 7, arrival }), golfer(4, { arrival: { ...arrival, leader: false } })],
      cullBounds: unbounded, worldPointToScreen: (x: number, y: number) => ({ x, y }),
      followCamera, startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() };
    scene.system.tickEntities(input);
    expect(followCamera).not.toHaveBeenCalled();
    scene.system.tickEntities({ ...input, followSelected: true });
    expect(followCamera).toHaveBeenCalledExactlyOnceWith(5, 7, { elevation: 2, context: [
      { ...arrival.entrance, elevation: 2 }, { ...arrival.tee, elevation: 2 },
    ] });
    const captions = scene.screenOverlay.children.filter(child => child.label === "course-encounter");
    expect(captions).toHaveLength(1);
    expect(captions[0]).toMatchObject({ text: "Lee +1 · $122 paid" });
    scene.system.destroy!();
  });

  it("holds the last green instead of following the accelerated exit walk", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    const followCamera = vi.fn();
    scene.system.tickEntities({
      nowMs: 1_000, animationsEnabled: true, selectedGolferId: 3, followSelected: true,
      golfers: [golfer(3, { segKind: "walk", leavingCourse: true })], cullBounds: unbounded,
      worldPointToScreen: (x, y) => ({ x, y }), followCamera,
      startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn(),
    });
    expect(followCamera).not.toHaveBeenCalled();
    scene.system.destroy!();
  });

  it.each([false, true])("respects reduced motion %s when choosing the public Follow target during ball flight", (reducedMotion) => {
    const scene = fixture();
    scene.system.create!(snapshot(1, { reducedMotion }));
    const followCamera = vi.fn();
    scene.system.tickEntities({
      nowMs: 1_000,
      animationsEnabled: !reducedMotion,
      golfers: [golfer(3, { x: 11, y: 12, segKind: "flight", ballX: 20, ballY: 22, ballUsesResolvedRollout: true })],
      selectedGolferId: 3,
      followSelected: true,
      cullBounds: unbounded,
      worldPointToScreen: (x, y) => ({ x, y }),
      followCamera,
      startleAtmosphere: vi.fn(),
      tickMobilityEntities: vi.fn(),
    });
    if (reducedMotion) expect(followCamera).toHaveBeenCalledExactlyOnceWith(11, 12);
    else expect(followCamera).toHaveBeenCalledExactlyOnceWith(20, 22, expect.objectContaining({ elevation: 2, movingBall: true }));
    scene.system.destroy!();
  });

  it("holds the landing through flight-to-walk and resumes the golfer as they arrive", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    const followCamera = vi.fn();
    const input = { nowMs: 1000, animationsEnabled: true, selectedGolferId: 3, followSelected: true,
      cullBounds: unbounded, worldPointToScreen: (x: number, y: number) => ({ x, y }), followCamera,
      startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() };
    const value = golfer(3, { x: 4, y: 6, segKind: "flight", segT: 1, shot: "swing",
      ballX: 20, ballY: 12, ballToX: 20, ballToY: 12, ballUsesResolvedRollout: true, currentHoleId: "one" });
    scene.system.tickEntities({ ...input, golfers: [value] });
    expect(followCamera).toHaveBeenLastCalledWith(20, 12, { elevation: 2, movingBall: true,
      lead: { destination: { x: 20, y: 12, elevation: 2 }, progress: 1 } });
    const walking = { ...value, segKind: "walk" as const, shot: null, ballX: null, ballY: null };
    for (const x of [4, 10, 17]) {
      scene.system.tickEntities({ ...input, golfers: [{ ...walking, x }] });
      expect(followCamera).toHaveBeenLastCalledWith(20, 12, { elevation: 2 });
    }
    scene.system.tickEntities({ ...input, golfers: [{ ...walking, x: 19.5, y: 12 }] });
    expect(followCamera).toHaveBeenLastCalledWith(19.5, 12);
    scene.system.tickEntities({ ...input, golfers: [{ ...walking, x: 22, y: 12 }] });
    expect(followCamera).toHaveBeenLastCalledWith(22, 12);
    scene.system.destroy!();
  });

  it("clears a retained landing when Follow stops or the golfer changes holes", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    const followCamera = vi.fn();
    const input = { nowMs: 1000, animationsEnabled: true, selectedGolferId: 3, followSelected: true,
      cullBounds: unbounded, worldPointToScreen: (x: number, y: number) => ({ x, y }), followCamera,
      startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() };
    const flight = golfer(3, { segKind: "flight", segT: 1, ballX: 20, ballY: 12, ballToX: 20, ballToY: 12, currentHoleId: "one" });
    const walking = golfer(3, { x: 9, y: 8, currentHoleId: "one" });
    scene.system.tickEntities({ ...input, golfers: [flight] });
    scene.system.tickEntities({ ...input, followSelected: false, golfers: [walking] });
    scene.system.tickEntities({ ...input, golfers: [walking] });
    expect(followCamera).toHaveBeenLastCalledWith(9, 8);
    scene.system.tickEntities({ ...input, golfers: [flight] });
    scene.system.tickEntities({ ...input, golfers: [{ ...walking, currentHoleId: "two" }] });
    expect(followCamera).toHaveBeenLastCalledWith(9, 8);
    scene.system.destroy!();
  });

  it("retains tee-company context through the selected drive, pause and following walk", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    const followCamera = vi.fn();
    const input = { nowMs: 1000, animationsEnabled: true, selectedGolferId: 3, followSelected: true,
      cullBounds: unbounded, worldPointToScreen: (x: number, y: number) => ({ x, y }), followCamera,
      startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() };
    const flight = golfer(3, { x: 8, y: 7, segKind: "flight", segT: 1, waitingAfterDrive: true,
      ballX: 30, ballY: 12, ballToX: 30, ballToY: 12, ballUsesResolvedRollout: true });
    // A partner stepping on deck has no groupAttention; company framing is
    // based on the staged itinerary flag rather than transient gaze.
    const partner = golfer(4, { x: 7, y: 8, segKind: "pause", teeCompany: { role: "approaching", moving: true } });
    scene.system.tickEntities({ ...input, golfers: [flight, partner] });
    expect(followCamera.mock.lastCall?.[2]).toMatchObject({ movingBall: true,
      context: [{ x: 8, y: 7, elevation: 2 }, { x: 30, y: 12, elevation: 2 }] });
    scene.system.tickEntities({ ...input, golfers: [{ ...flight, waitingAfterDrive: false }, partner] });
    expect(followCamera.mock.lastCall?.[2]?.context).toHaveLength(2);
    expect(followCamera.mock.lastCall?.[2]?.lead).toBeUndefined();
    const pause = golfer(3, { x: 8, y: 7, segKind: "pause", teeCompany: { role: "clearing", moving: false } });
    scene.system.tickEntities({ ...input, golfers: [pause, { ...partner, groupAttention: undefined }] });
    expect(followCamera).toHaveBeenLastCalledWith(30, 12, { elevation: 2,
      context: [{ x: 8, y: 7, elevation: 2 }] });
    scene.system.tickEntities({ ...input, golfers: [golfer(3, { x: 20, y: 9 }), partner] });
    expect(followCamera).toHaveBeenLastCalledWith(30, 12, { elevation: 2,
      context: [{ x: 20, y: 9, elevation: 2 }] });
    scene.system.destroy!();
  });
});


function retainedGolfer(progress: number, terrain = "fairway", active = true, groundRestTerrain?: string): GolferRenderData {
  const at = (x: number, y: number) => ({ point: { x, y }, heightYards: 5 });
  const flight = resolveObstacleCollision({ from: { x: 1, y: 5 }, to: { x: 11, y: 5 },
    flight: { profile: "standard", apexHeightYards: 4, curve: { kind: "lateral_quadratic_v1", lateralOffsetTiles: 2 } },
    width: 16, height: 16, yardsPerTile: 10, elevations: Array(256).fill(2), obstacles: [], retainGeometry: true }).retained!;
  const motion = createRetainedShotMotion({ identity: { shotId: "retained", holeId: "one", shotNumber: 1, seed: 42, club: "7 Iron", style: "straight_run", modelVersion: "club_styles_v1" },
    yardsPerTile: 10, from: at(1, 5), landing: at(11, 5), physicalRest: at(12, 6), flight,
    rollPath: [at(11, 5), at(12, 6)], reliefPosition: { x: 2, y: 3 }, holed: false,
    ...(groundRestTerrain === undefined ? {} : { rollTiming: { version: 1, steps: [0, 1] }, groundRestTerrain }),
  })!;
  const pose = sampleRetainedShotMotion(motion, progress)!;
  return golfer(7, { x: 1, y: 5, ballX: active ? pose.point.x : null, ballY: active ? pose.point.y : null,
    ballToX: 12, ballToY: 6, segKind: active ? "flight" : "walk", shot: "swing", segT: progress,
    ballMotion: { identity: motion.identity, pose, events: motion.events, contactTerrain: terrain, collisionTerrain: null, groundRestTerrain: motion.groundRestTerrain, active } });
}

describe("retained live ball rendering", () => {
  it.each([-4, 4])("preserves retained airborne lift over the adjusted shadow on slope %s", slope => {
    const scene = fixture();
    const tiles = DEFAULT_COURSE.tiles.map(() => "rough" as const) as typeof DEFAULT_COURSE.tiles;
    tiles[6 * DEFAULT_COURSE.width + 4] = "green";
    const course = { ...DEFAULT_COURSE, tiles, elevations: tiles.map(() => 2) };
    const surfaceHeightAt = (x: number, y: number) => 2 + slope * (x - 4.5) + slope / 2 * (y - 6.5);
    const point = { x: 4.941, y: 6.03 };
    const adjusted = greenShotRenderPoint(course, point);
    const original = retainedGolfer(.36);
    for (const rotation of [0, 90, 180, 270] as const) {
      scene.system.update!(snapshot(rotation + 1, { rotation, course, effectiveTiles: tiles, surfaceHeightAt }));
      for (const lift of [0, 6]) {
        const motion = { ...original.ballMotion!,
          events: original.ballMotion!.events.map(event => ({ ...event, point })),
          pose: { ...original.ballMotion!.pose, point, heightYards: (2 + lift) * 2.5 } };
        const value = { ...original, ballX: point.x, ballY: point.y, ballMotion: motion };
        const saved = structuredClone(value);
        tick(scene, [value]);
        const ground = surfaceHeightAt(adjusted.x + .5, adjusted.y + .5);
        expect(scene.terrainDecals.children[0].position).toMatchObject(tileCenterIso(adjusted.x, adjusted.y, ground, rotation));
        const expectedBall = tileCenterIso(adjusted.x, adjusted.y, ground + lift, rotation);
        expect(scene.objects.children[1].position.x).toBeCloseTo(expectedBall.x);
        expect(scene.objects.children[1].position.y).toBeCloseTo(expectedBall.y);
        expect(value).toEqual(saved);
      }
    }
    scene.system.destroy!();
  });

  it("seats only a stopped ball in the current cut and clears the pooled ink on takeoff", () => {
    const scene = fixture();
    const tiles = DEFAULT_COURSE.tiles.slice();
    tiles[5 * DEFAULT_COURSE.width + 11] = "fairway";
    tiles[6 * DEFAULT_COURSE.width + 12] = "rough";
    tiles[6 * DEFAULT_COURSE.width + 13] = "deep_rough";
    scene.system.create!(snapshot(1, { effectiveTiles: tiles }));
    const rest = retainedGolfer(1);
    rest.ballLandingX = 11;
    rest.ballLandingY = 5;
    tick(scene, [rest]);
    const ball = scene.objects.children[1] as FakeGraphics;
    const shadow = scene.terrainDecals.children[0];
    const roughY = ball.circle.mock.lastCall![1];
    expect(roughY).toBeGreaterThan(-2);
    expect(ball.position).toMatchObject(tileCenterIso(12, 6, 2, 0));
    expect(ball.poly).toHaveBeenCalledTimes(2);
    expect(shadow.alpha).toBeLessThan(1);
    tick(scene, [golfer(7, { ballX: 12, ballY: 6 })]);
    expect(ball.clear).toHaveBeenCalledOnce();
    tick(scene, [golfer(7, { ballX: 13, ballY: 6 })]);
    expect(ball.circle.mock.lastCall![1]).toBeGreaterThan(roughY);
    ball.poly.mockClear();
    tick(scene, [retainedGolfer(.35, "rough")]);
    expect(ball.circle).toHaveBeenLastCalledWith(0, -2, 2.2);
    tick(scene, [retainedGolfer(.98, "rough")]);
    tick(scene, [golfer(7, { ballX: 11, ballY: 5 })]);
    expect(ball.poly).not.toHaveBeenCalled();
    expect(shadow.alpha).toBe(1);
    scene.system.destroy!();
  });

  it("keeps green contact free of a second white target around the ball shadow", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    try {
      tick(scene, [retainedGolfer(1, "green", true, "green")]);
      scene.system.tickEffects(1050, true);
      const fx = scene.fx.children[0] as FakeGraphics;
      expect(fx.circle).toHaveBeenCalled();
      expect(fx.ellipse).not.toHaveBeenCalled();
      const shadow = scene.terrainDecals.children[0] as FakeGraphics;
      expect(shadow.ellipse).toHaveBeenCalledOnce();
      expect(shadow.stroke).not.toHaveBeenCalled();
    } finally { scene.system.destroy!(); }
  });

  it.each([0, 90, 180, 270] as IsoRotation[])("rests the ball and its shadow at the inset sand floor at %s degrees", rotation => {
    const scene = fixture();
    const host = new SceneSystemHost([scene.system]);
    const tiles = DEFAULT_COURSE.tiles.slice();
    tiles[6 * DEFAULT_COURSE.width + 12] = "sand";
    const course = { ...DEFAULT_COURSE, tiles };
    host.sync(snapshot(1, { rotation, course, effectiveTiles: tiles,
      surfaceHeightAt: (x, y) => 2 - bunkerDepthAtWorld(course, x, y) }));
    const value = retainedGolfer(1, "fairway", true, "sand");
    tick(scene, [value]);
    const expected = tileCenterIso(12, 6, 2 - .7, rotation);
    expect(scene.objects.children[1].position).toMatchObject(expected);
    expect(scene.terrainDecals.children[0].position).toMatchObject(expected);
    host.dispose();
  });

  it("follows the same retained pose and altitude as the visible ball rather than stale legacy coordinates", () => {
    const scene = fixture();
    scene.system.create!(snapshot());
    const value = retainedGolfer(.35);
    value.ballX = 1;
    value.ballY = 5;
    const followCamera = vi.fn();
    const input = { nowMs: 1000, animationsEnabled: true, selectedGolferId: value.id, followSelected: true,
      cullBounds: unbounded, worldPointToScreen: (x: number, y: number) => ({ x, y }), followCamera,
      startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() };
    scene.system.tickEntities({ ...input, golfers: [value] });
    const pose = value.ballMotion!.pose;
    expect(followCamera).toHaveBeenLastCalledWith(pose.point.x, pose.point.y,
      { elevation: pose.heightYards / 2.5, movingBall: true,
        lead: { destination: { x: 12, y: 6, elevation: 2 }, progress: .35 } });
    // A completed hazardous shot may walk to a relief position instead of
    // its physical rest. The camera handoff must follow that destination.
    const rest = retainedGolfer(1, "fairway", false);
    rest.shot = null;
    scene.system.tickEntities({ ...input, golfers: [rest] });
    const relief = rest.ballMotion!.pose.reliefPosition!;
    expect(followCamera).toHaveBeenLastCalledWith(relief.x, relief.y, { elevation: 2 });
    scene.system.tickEntities({ ...input, golfers: [{ ...rest, segKind: "walk", followStep: true }] });
    expect(followCamera).toHaveBeenLastCalledWith(rest.x, rest.y, { walking: true, elevation: 2 });
    scene.system.destroy!();
  });

  it("draws the ordinary AI ball with its authored fill and an outside stroke", () => {
    const scene = fixture();
    const host = new SceneSystemHost([scene.system]);
    try {
      host.sync(snapshot());
      tick(scene, [retainedGolfer(.36)]);
      const ball = scene.objects.children[1];
      if (!(ball instanceof FakeGraphics)) throw new Error("The ordinary AI ball must be owned graphics");
      expect(ball.visible).toBe(true);
      expect(ball.alpha).toBe(1);
      expect(ball.circle.mock.calls).toEqual([[0, -2, 2.2]]);
      expect(ball.fill.mock.calls).toEqual([[0xffffff]]);
      expect(ball.stroke.mock.calls).toEqual([[{ width: 0.8, color: 0x555555, alignment: 0 }]]);
      expect(ball.circle.mock.invocationCallOrder[0]).toBeLessThan(ball.fill.mock.invocationCallOrder[0]);
      expect(ball.fill.mock.invocationCallOrder[0]).toBeLessThan(ball.stroke.mock.invocationCallOrder[0]);

      tick(scene, [retainedGolfer(.54)]);
      expect(scene.objects.children[1]).toBe(ball);
      expect(ball.circle).toHaveBeenCalledOnce();
      expect(ball.fill).toHaveBeenCalledOnce();
      expect(ball.stroke).toHaveBeenCalledOnce();
    } finally {
      host.dispose();
    }
  });

  it.each([0, 90, 180, 270] as IsoRotation[])("projects absolute committed heights and curved points at rotation %s without generated bounces", (rotation) => {
    const scene = fixture();
    const host = new SceneSystemHost([scene.system]);
    host.sync(snapshot(1, { rotation }));
    for (const progress of [.36, .8, .92]) {
      const value = retainedGolfer(progress);
      tick(scene, [value]);
      const pose = value.ballMotion!.pose;
      const ball = scene.objects.children[1];
      expect(ball.position).toMatchObject(tileCenterIso(pose.point.x, pose.point.y, pose.heightYards / 2.5, rotation));
      expect(scene.terrainDecals.children[0].position).toMatchObject(tileCenterIso(pose.point.x, pose.point.y, 2, rotation));
    }
    const value = retainedGolfer(.36);
    host.sync(snapshot(2, { rotation, surfaceHeightAt: () => 17 }));
    tick(scene, [value]);
    expect(scene.objects.children[1].position).toMatchObject(tileCenterIso(value.ballX!, value.ballY!, value.ballMotion!.pose.heightYards / 2.5, rotation));
    host.dispose();
  });

  it.each(["water", "wetland"])("splashes once on a retained roll into %s, at rest before relief", (terrain) => {
    const scene = fixture();
    const host = new SceneSystemHost([scene.system]);
    host.sync(snapshot());
    const startle = vi.fn();
    const input = { nowMs: 1000, animationsEnabled: true, golfers: [retainedGolfer(.9, "green", true, terrain)], cullBounds: unbounded,
      worldPointToScreen: (x: number, y: number) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: startle, tickMobilityEntities: vi.fn() };
    scene.system.tickEntities(input);
    expect(scene.system.diagnostics().ripples).toBe(0);
    expect(scene.objects.children[1].visible).toBe(true);
    expect(scene.terrainDecals.children.some((child) => child.label === "live-shot-relief-marker")).toBe(false);

    const stopped = retainedGolfer(1, "green", false, terrain);
    for (let frame = 0; frame < 3; frame++) scene.system.tickEntities({ ...input, golfers: [stopped] });
    expect(scene.system.diagnostics().ripples).toBe(1);
    expect(startle.mock.calls.map(([position]) => position)).toEqual([{ x: 11, y: 5 }, { x: 12, y: 6 }]);
    expect(scene.objects.children[1].visible).toBe(false);
    const relief = scene.terrainDecals.children.find((child) => child.label === "live-shot-relief-marker")!;
    expect(relief.position).toMatchObject(tileCenterIso(2, 3, 2, 0));
    host.dispose();
  });

  it("emits one contact splash across skipped frames and keeps relief a bounded static marker", () => {
    const scene = fixture();
    const host = new SceneSystemHost([scene.system]);
    host.sync(snapshot());
    const startle = vi.fn();
    const value = retainedGolfer(.9, "water");
    const input = { nowMs: 1000, animationsEnabled: true, golfers: [value], cullBounds: unbounded,
      worldPointToScreen: (x: number, y: number) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: startle, tickMobilityEntities: vi.fn() };
    scene.system.tickEntities(input);
    expect(scene.system.diagnostics().ripples).toBe(1);
    expect(startle).toHaveBeenCalledTimes(1);
    expect(scene.objects.children[1].visible).toBe(false);
    const marker = scene.terrainDecals.children.find((child) => child.label === "live-shot-relief-marker")!;
    expect(marker.position).toMatchObject(tileCenterIso(2, 3, 2, 0));
    expect((marker as FakeGraphics).poly).not.toHaveBeenCalled();
    expect((marker as FakeGraphics).lineTo).toHaveBeenCalledWith(4, 0);
    const graphicsCount = scene.graphics.length;
    for (let i = 0; i < 20; i++) scene.system.tickEntities({ ...input, golfers: [retainedGolfer(1, "water", false)] });
    expect(startle).toHaveBeenCalledTimes(1);
    expect(scene.graphics).toHaveLength(graphicsCount);
    expect(scene.system.diagnostics().ripples).toBe(1);
    expect(marker.position).toMatchObject(tileCenterIso(2, 3, 2, 0));
    host.dispose();
    expect(marker.destroy).toHaveBeenCalledTimes(1);
  });
});


describe("100-golfer retained scene budget", () => {
  it("keeps display pools stable across all rotations and offscreen culling", () => {
    const scene = fixture();
    const host = new SceneSystemHost([scene.system]);
    const golfers = Array.from({ length: 100 }, (_, index) => {
      const value = retainedGolfer(.36);
      value.id = index + 1;
      value.ballMotion!.identity = { ...value.ballMotion!.identity, shotId: `retained-${index}` };
      return value;
    });
    host.sync(snapshot());
    tick(scene, golfers);
    const owned = [...scene.objects.children];
    const graphics = scene.graphics.length;
    for (const rotation of [0, 90, 180, 270] as const) {
      host.sync(snapshot(rotation + 2, { rotation }));
      scene.system.tickEntities({ nowMs: 1200, animationsEnabled: true, golfers,
        cullBounds: { left: 10000, right: 11000, top: 10000, bottom: 11000 },
        worldPointToScreen: (x, y) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() });
      expect(scene.system.diagnostics().golfers).toBe(100);
      expect(scene.objects.children).toEqual(owned);
      expect(scene.graphics).toHaveLength(graphics);
    }
    host.dispose();
    expect(scene.objects.children).toHaveLength(0);
    expect(scene.terrainDecals.children).toHaveLength(0);
  });
});


type Population = Readonly<{ generation: symbol; golfers: readonly GolferRenderData[] }>;
function populationTick(scene: ReturnType<typeof fixture>, drawn: readonly GolferRenderData[], nowMs = 1_000, renderGolfers = true) {
  scene.system.tickEffects(nowMs, true);
  const input = { nowMs, animationsEnabled: true, golfers: drawn, renderGolfers, cullBounds: unbounded,
    worldPointToScreen: (x: number, y: number) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() };
  scene.system.tickEntities(input);
}

describe("ZK-1498 coherent population fee feedback", () => {
  it("seeds existing population without replaying walk-in feedback", () => {
    const population: Population = Object.freeze({ generation: Symbol(), golfers: Object.freeze([6, 7, 14, 15, 21].map((id) => Object.freeze(golfer(id)))) });
    const before = JSON.stringify(population.golfers);
    const scene = fixture({ readPopulation: () => population });
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      populationTick(scene, population.golfers);
      expect(scene.system.diagnostics().bubbles).toBe(0);
      expect(scene.screenOverlay.children).toEqual([]);
      expect(JSON.stringify(population.golfers)).toBe(before);
    } finally { scene.system.destroy!(); }
  });

  it("seeds only existing IDs while a new arrival on the same first visible tick gets one fee bubble", () => {
    const generation = Symbol();
    let population: Population = { generation, golfers: [golfer(6)] };
    const scene = fixture({ readPopulation: () => population });
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      population = { generation, golfers: [golfer(6), golfer(7)] };
      populationTick(scene, population.golfers);
      expect(scene.system.diagnostics().bubbles).toBe(1);
      const bubble = scene.screenOverlay.children[0];
      populationTick(scene, population.golfers, 1_100);
      expect(scene.screenOverlay.children).toEqual([bubble]);
    } finally { scene.system.destroy!(); }
  });

  it("uses coherent matching data and drops hidden unobserved seeds on daily ID reuse without an empty observation", () => {
    let population: Population = { generation: Symbol(), golfers: [golfer(6)] };
    const scene = fixture({ readPopulation: () => population });
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      populationTick(scene, [], 1_000, false);
      expect(scene.system.diagnostics().golfers).toBe(0);
      population = { generation: Symbol(), golfers: [golfer(6)] };
      // The compatibility draw list is stale/empty: only the coherent pair is authoritative.
      populationTick(scene, [], 2_000, true);
      expect(scene.system.diagnostics().golfers).toBe(1);
      expect(scene.system.diagnostics().bubbles).toBe(1);
    } finally { scene.system.destroy!(); }
  });
});


describe("ZK-1498 population lifecycle controls", () => {
  it("ZK-1498 correction3 keeps seeded fee processing across visible-hidden-visible ticks", () => {
    const population: Population = { generation: Symbol(), golfers: [golfer(6)] };
    const scene = fixture({ readPopulation: () => population });
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      populationTick(scene, [], 1_000);
      populationTick(scene, [], 2_000, false);
      populationTick(scene, [], 10_000);
      expect(scene.system.diagnostics()).toMatchObject({ golfers: 1, bubbles: 0 });
    } finally { scene.system.destroy!(); }
  });

  it("ZK-1498 correction3 processes an observed genuine arrival once across hide/show beyond cooldown", () => {
    const record = vi.spyOn(emoteFeed, "recordEmote");
    const generation = Symbol();
    let population: Population = { generation, golfers: [] };
    const scene = fixture({ readPopulation: () => population });
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      population = { generation, golfers: [golfer(6)] };
      populationTick(scene, [], 1_000);
      populationTick(scene, [], 2_000, false);
      populationTick(scene, [], 10_000);
      expect(record.mock.calls.filter(([id, kind]) => id === 6 && kind === "cashBad")).toHaveLength(1);
      population = { generation, golfers: [] };
      populationTick(scene, [], 11_000, false);
      population = { generation, golfers: [golfer(6)] };
      populationTick(scene, [], 20_000);
      expect(record.mock.calls.filter(([id, kind]) => id === 6 && kind === "cashBad")).toHaveLength(2);
    } finally { scene.system.destroy!(); record.mockRestore(); }
  });

  it("keeps simultaneous public reactions inside the right edge and above nearby heads", () => {
    const scene = fixture();
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, holes: [], baseGreenFee: 120 } }));
    try {
      scene.system.tickEntities({
        nowMs: 1000, animationsEnabled: true, golfers: [golfer(6), golfer(7)], cullBounds: unbounded,
        viewportWidth: 720, viewportHeight: 600, worldPointToScreen: () => ({ x: 715, y: 340 }),
        followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn(),
      });
      const [a, b] = scene.screenOverlay.children;
      for (const icon of [a, b]) {
        expect(icon.visible).toBe(true);
        expect(icon.position.x + 20).toBeLessThanOrEqual(712);
        expect(icon.position.y).toBeLessThan(301);
      }
      expect(Math.abs(a.position.y - b.position.y)).toBeGreaterThanOrEqual(51);
    } finally { scene.system.destroy!(); }
  });

  it("ZK-1498 correction3 retires recent thoughts on generation replacement but leaves renderer-only disposal unchanged", () => {
    emoteFeed.__resetEmoteFeedForTests();
    const generation = Symbol();
    let population: Population = { generation, golfers: [] };
    const scene = fixture({ readPopulation: () => population });
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      population = { generation, golfers: [golfer(6)] };
      populationTick(scene, [], 1_000);
      expect(emoteFeed.recentEmotes(6).map((event) => event.atMs)).toEqual([1_000]);
      population = { generation: Symbol(), golfers: [golfer(6)] };
      populationTick(scene, [], 2_000);
      expect(emoteFeed.recentEmotes(6).map((event) => event.atMs)).toEqual([2_000]);
      scene.system.destroy!();
      expect(emoteFeed.recentEmotes(6).map((event) => event.atMs)).toEqual([2_000]);
    } finally { scene.system.destroy!(); emoteFeed.__resetEmoteFeedForTests(); }
  });

  it("keeps hidden initial seeds but retires absent unobserved IDs without suppressing future arrivals", () => {
    const generation = Symbol();
    let population: Population = { generation, golfers: [golfer(6)] };
    const scene = fixture({ readPopulation: () => population });
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      populationTick(scene, [], 1_000, false);
      populationTick(scene, [], 1_100, true);
      expect(scene.system.diagnostics()).toMatchObject({ golfers: 1, bubbles: 0 });
      populationTick(scene, [], 1_200, false);
      population = { generation, golfers: [] };
      populationTick(scene, [], 1_300, false);
      population = { generation, golfers: [golfer(7)] };
      populationTick(scene, [], 2_000, true);
      expect(scene.system.diagnostics().bubbles).toBe(1);
    } finally { scene.system.destroy!(); }

    let hidden: Population = { generation, golfers: [golfer(6)] };
    const retired = fixture({ readPopulation: () => hidden });
    retired.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      hidden = { generation, golfers: [] };
      populationTick(retired, [], 1_000, false);
      hidden = { generation, golfers: [golfer(6)] };
      populationTick(retired, [], 2_000, true);
      expect(retired.system.diagnostics().bubbles).toBe(1);
    } finally { retired.system.destroy!(); }
  });

  it("gives a genuinely new eligible arrival exactly one fee event after an empty initial population", () => {
    const record = vi.spyOn(emoteFeed, "recordEmote");
    const generation = Symbol();
    let population: Population = { generation, golfers: [] };
    const scene = fixture({ readPopulation: () => population });
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      populationTick(scene, [], 1_000);
      population = { generation, golfers: [golfer(6)] };
      populationTick(scene, [], 2_000);
      populationTick(scene, [], 2_100);
      expect(record.mock.calls.filter(([id, kind]) => id === 6 && kind === "cashBad")).toHaveLength(1);
      expect(scene.system.diagnostics().bubbles).toBe(1);
    } finally { scene.system.destroy!(); record.mockRestore(); }
  });

  it("releases overlapping old-generation entities and bubbles before reused ID arrival without destroying borrowed textures", () => {
    const generation = Symbol();
    let population: Population = { generation, golfers: [] };
    const scene = fixture({ atlasReady: true, readPopulation: () => population });
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      population = { generation, golfers: [golfer(6)] };
      populationTick(scene, [], 1_000);
      const oldHolder = scene.objects.children[0];
      const oldBubble = scene.screenOverlay.children[0];
      const oldBubbleChildren = [...(oldBubble as FakeContainer).children];
      const effect = scene.fx.children[0];
      population = { generation: Symbol(), golfers: [golfer(6, { x: 20, mood: .3 })] };
      populationTick(scene, [golfer(6)], 2_000);
      expect(oldHolder.destroy).toHaveBeenCalledOnce();
      expect(oldBubble.destroy).toHaveBeenCalledOnce();
      expect(oldBubbleChildren.every((node) => node.destroy.mock.calls.length === 1)).toBe(true);
      expect(scene.objects.children[0]).not.toBe(oldHolder);
      expect(scene.screenOverlay.children[0]).not.toBe(oldBubble);
      expect(scene.system.diagnostics()).toMatchObject({ golfers: 1, bubbles: 1 });
      expect(scene.fx.children).toEqual([effect]);
      expect(scene.texture.destroy).not.toHaveBeenCalled();
    } finally { scene.system.destroy!(); }
  });

  it("preserves mood and hole reactions for seeded golfers with exact expiry and cooldown", () => {
    const record = vi.spyOn(emoteFeed, "recordEmote");
    const generation = Symbol();
    let population: Population = { generation, golfers: [golfer(6)] };
    const scene = fixture({ readPopulation: () => population });
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      populationTick(scene, [], 1_000);
      population = { generation, golfers: [golfer(6, { mood: .9 })] };
      populationTick(scene, [], 2_000);
      const bubble = scene.screenOverlay.children[0];
      populationTick(scene, [], 5_099);
      expect(scene.system.diagnostics().bubbles).toBe(1);
      populationTick(scene, [], 5_100);
      expect(scene.system.diagnostics().bubbles).toBe(0);
      expect(bubble.destroy).toHaveBeenCalledOnce();
      population = { generation, golfers: [golfer(6, { mood: .9, scoredHoles: 1, lastHoleDelta: -1 })] };
      populationTick(scene, [], 8_100);
      expect(record.mock.calls.map(([, kind]) => kind)).toEqual(["happy", "star"]);
    } finally { scene.system.destroy!(); record.mockRestore(); }
  });

  it("preserves retained hazard feedback once for a seeded golfer and destroys it on departure/disposal", () => {
    const record = vi.spyOn(emoteFeed, "recordEmote");
    const generation = Symbol();
    let population: Population = { generation, golfers: [retainedGolfer(.36, "water")] };
    const scene = fixture({ atlasReady: true, readPopulation: () => population });
    scene.system.create!(snapshot(1, { course: { ...DEFAULT_COURSE, baseGreenFee: 120 } }));
    try {
      populationTick(scene, [], 1_000);
      population = { generation, golfers: [retainedGolfer(.9, "water")] };
      populationTick(scene, [], 2_000);
      populationTick(scene, [], 2_100);
      expect(record.mock.calls.map(([, kind]) => kind)).toEqual(["alert"]);
      const bubble = scene.screenOverlay.children[0];
      const children = [...(bubble as FakeContainer).children];
      population = { generation, golfers: [] };
      populationTick(scene, [], 2_200);
      expect(bubble.destroy).toHaveBeenCalledOnce();
      expect(children.every((node) => node.destroy.mock.calls.length === 1)).toBe(true);
      scene.system.destroy!(); scene.system.destroy!();
      expect(scene.screenOverlay.children).toEqual([]);
      expect(scene.texture.destroy).not.toHaveBeenCalled();
    } finally { scene.system.destroy!(); record.mockRestore(); }
  });
});

describe("live golfer pose authority", () => {
  it("shows seated passengers through the cart while retaining selection and on-foot partners", () => {
    const scene = fixture({ atlasReady: true });
    scene.system.create!(snapshot());
    const riders = [golfer(1, { x: 4, mobilityUnitId: "cart", mobilityUnitMode: "riding_cart", mobilityTravelMode: "riding_cart" }),
      golfer(2, { x: 4.2, mobilityUnitId: "cart", mobilityUnitMode: "riding_cart", mobilityTravelMode: "riding_cart" }),
      golfer(3, { x: 12, mobilityUnitId: "cart", mobilityUnitMode: "riding_cart", mobilityTravelMode: "riding_cart" })];
    const show = () => scene.system.tickEntities({ nowMs: 1000, animationsEnabled: false, golfers: riders,
      selectedGolferId: 1, followSelected: false, cullBounds: unbounded,
      worldPointToScreen: (x, y) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() });
    try {
      show();
      const holders = scene.objects.children.filter(node => (node as FakeContainer).children?.length === 4) as FakeContainer[];
      expect(holders).toHaveLength(3);
      expect(holders.map(holder => holder.children[2].visible)).toEqual([false, false, true]);
      expect(holders[0].children[1].visible).toBe(true);
      riders[0].mobilityTravelMode = "walk";
      riders[1].mobilityTravelMode = "walk";
      show();
      expect(holders.map(holder => holder.children[2].visible)).toEqual([true, true, false]);
      riders[2].segKind = "pause"; riders[2].shot = "swing";
      show();
      expect(holders[2].children[2].visible).toBe(true);
    } finally { scene.system.destroy!(); }
  });

  it("hands the golfer sprite to the boarding pose and keeps a static fallback under reduced motion", () => {
    const scene = fixture({ atlasReady: true });
    scene.system.create!(snapshot());
    const rider = golfer(1, { segKind: "pause", mobilityUnitId: "cart", mobilityUnitMode: "riding_cart",
      mobilityTravelMode: "walk", cartTransfer: { seat: 0, seated: .5, side: -1 } });
    try {
      tick(scene, [rider]);
      const holder = scene.objects.children.find(node => (node as FakeContainer).children?.length === 4) as FakeContainer;
      expect(holder.children[2].visible).toBe(false);
      tick(scene, [{ ...rider, cartTransfer: undefined }]);
      expect(holder.children[2].visible).toBe(true);
      scene.system.update!(snapshot(2, { reducedMotion: true }));
      tick(scene, [rider]);
      expect(holder.children[2].visible).toBe(true);
    } finally { scene.system.destroy!(); }
  });

  it("hides selection in Follow and reuses one quiet outline when inspecting a golfer", () => {
    const scene = fixture({ atlasReady: true });
    scene.system.create!(snapshot());
    const show = (g: GolferRenderData, nowMs: number, followSelected: boolean) => {
      scene.system.tickEntities({
        nowMs, animationsEnabled: true, golfers: [g], selectedGolferId: g.id, followSelected, cullBounds: unbounded,
        worldPointToScreen: (x, y) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn(),
      });
    };
    try {
      const g = golfer(7, { shot: "putt", segKind: "pause", addressingPutt: true });
      show(g, 150, false);
      const ring = (scene.objects.children[0] as FakeContainer).children[1] as FakeGraphics;
      expect(ring.visible).toBe(true);
      expect(ring.stroke).toHaveBeenCalledWith({ width: 1, color: 0xffffff, alpha: .42 });
      show(g, 300, true);
      expect(ring.visible).toBe(false);
      const miss = retainedGolfer(1, "green", false, "green");
      show({ ...miss, id: g.id, ballX: 12, ballY: 6 }, 500, true);
      expect(ring.visible).toBe(false);
      show(golfer(7), 970, false);
      expect(ring.visible).toBe(true);
      expect(ring.ellipse).toHaveBeenCalledExactlyOnceWith(0, 0, 10, 4.5);
      expect(ring.stroke).toHaveBeenCalledOnce();
    } finally { scene.system.destroy!(); }
  });

  it("does not pantomime aggregate putts, walk during a ride, or replay scores after culling", () => {
    const scene = fixture({ atlasReady: true });
    scene.system.create!(snapshot());
    let nowMs = 1_000;
    const sample = (patch: Partial<GolferRenderData>, visible = true, animationsEnabled = true) => {
      const golfers = [golfer(7, { segKind: "pause", ...patch })];
      scene.system.tickEntities({
        nowMs: nowMs += 100, animationsEnabled, golfers,
        cullBounds: visible ? unbounded : { left: 10_000, right: 20_000, top: 10_000, bottom: 20_000 },
        worldPointToScreen: (x, y) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn(),
      });
      return scene.system.golferGrounding(7, golfers)!.sprite!;
    };
    try {
      expect(sample({ shot: "putt", segT: .93 }).frame).toContain("_idle_");
      expect(sample({ shot: "putt", segKind: "flight", segT: .05 }).frame).toContain("_idle_");
      const riding = sample({ segKind: "walk", x: 20, mobilityUnitMode: "riding_cart" });
      expect(riding.frame).toContain("_idle_");
      expect(riding.walkPhase).toBe(0);
      const moving = sample({ segKind: "walk", x: 20.1, mobilityUnitMode: "walk" });
      expect(moving.frame).toContain("_walk_");
      expect(moving.walkPhase).toBeCloseTo(1 / 8); // One pose per world update.
      expect(sample({ segKind: "walk", x: 20.1 }).walkPhase).toBe(moving.walkPhase);
      sample({ scoredHoles: 1, lastHoleDelta: -2 }, false);
      expect(sample({ scoredHoles: 1, lastHoleDelta: -2 }).frame).toContain("_idle_");
      expect(sample({ scoredHoles: 2, lastHoleDelta: 1 }).frame).toContain("_mad_0_0");
      expect(sample({ scoredHoles: 2, lastHoleDelta: 1 }).frame).toContain("_mad_0_0");
      expect(sample({ scoredHoles: 2, lastHoleDelta: 1 }).frame).toContain("_mad_0_1");
      expect(sample({ scoredHoles: 2, lastHoleDelta: 1, shot: "swing", segT: .7 }).frame).toContain("_swing_");
      expect(sample({ scoredHoles: 2, lastHoleDelta: 1 }).frame).toContain("_idle_");
      expect(sample({ scoredHoles: 3, lastHoleDelta: -1 }, true, false).frame).toContain("_idle_");
    } finally { scene.system.destroy!(); }
  });
});

describe("quiet tee company rendering", () => {
  it("watches a real partner and holds the pose when the simulation minute pauses", () => {
    const scene = fixture({ atlasReady: true });
    scene.system.create!(snapshot());
    const g = golfer(7, { segKind: "pause", presentationMinute: 1,
      groupAttention: { kind: "striker", partnerId: 2, targetX: 4, targetY: 1 } });
    const show = (nowMs: number, animationsEnabled = true) => {
      scene.system.tickEntities({ nowMs, animationsEnabled, golfers: [g], cullBounds: unbounded,
        worldPointToScreen: (x, y) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() });
      return scene.system.golferGrounding(g.id, [g])!.sprite!;
    };
    try {
      const first = show(1000).frame;
      expect(first).toContain("_idle_");
      expect(show(1500).frame).toBe(first);
      expect(show(19000).frame).toBe(first);
      g.groupAttention = { kind: "ball", partnerId: 2, targetX: 20, targetY: 6 };
      expect(show(20000).frame).not.toBe(first);
      const disabled = show(21000, false).frame;
      g.presentationMinute = 7;
      expect(show(25000, false).frame).toBe(disabled);
      expect(scene.system.diagnostics().bubbles).toBe(0);
    } finally { scene.system.destroy!(); }
  });

  it.each(["lean", "read", "sight"] as const)("grounds %s through a pause and releases it on movement", preShotPose => {
    const scene = fixture({ atlasReady: true });
    scene.system.create!(snapshot());
    const g = golfer(7, { segKind: "pause", preShotPose, dirX: 1, dirY: 0 });
    const frame = (animationsEnabled = true) => {
      scene.system.tickEntities({ nowMs: 1000, animationsEnabled, golfers: [g], cullBounds: unbounded,
        worldPointToScreen: (x, y) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() });
      return scene.system.golferGrounding(g.id, [g])!.sprite!.frame;
    };
    try {
      const initial = frame();
      expect(initial).toContain(`_${preShotPose}_`);
      g.groupAttention = { kind: "ball", partnerId: 3, targetX: g.x - 2, targetY: g.y + 2 };
      if (preShotPose !== "lean") expect(frame()).toBe(initial);
      expect(frame(false)).toContain("_idle_");
      g.steppingAside = true;
      expect(frame()).toContain("_step_");
      g.steppingAside = false;
      g.shot = "swing";
      expect(frame()).toContain("_swing_");
      g.shot = null;
      g.segKind = "walk";
      g.preShotPose = undefined;
      g.heldForGroup = true;
      expect(frame()).toContain("_idle_");
    } finally { scene.system.destroy!(); }
  });

  it.each([[0, false, 0], [0, true, 1], [-1, false, 1]] as const)(
    "keeps a shared exit clear for delta %i and selection %s", (lastHoleDelta, selected, expected) => {
      const scene = fixture({ atlasReady: true });
      scene.system.create!(snapshot());
      const g = golfer(3, { scoredHoles: 0, lastHoleDelta, segKind: "walk", greenExit: { phase: "waiting", partnerId: 4 } });
      const draw = (nowMs: number) => scene.system.tickEntities({ nowMs, animationsEnabled: true, golfers: [g],
        selectedGolferId: selected ? g.id : null, cullBounds: unbounded, worldPointToScreen: (x, y) => ({ x, y }),
        followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() });
      try {
        draw(100);
        g.scoredHoles = 1;
        draw(200);
        expect(scene.system.diagnostics().bubbles).toBe(expected);
      } finally { scene.system.destroy!(); }
    },
  );

  it.each(["ack", "miss"] as const)("plays %s once from the simulation cursor and yields to movement and shots", socialPose => {
    const scene = fixture({ atlasReady: true });
    scene.system.create!(snapshot());
    const g = golfer(3, { segKind: "pause", socialPose, socialProgress: .55, dirX: 1, dirY: 0 });
    const draw = (nowMs: number, animationsEnabled = true) => {
      scene.system.tickEntities({ nowMs, animationsEnabled, golfers: [g], cullBounds: unbounded,
        worldPointToScreen: (x, y) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() });
      return scene.system.golferGrounding(g.id, [g])!.sprite!.frame;
    };
    try {
      const key = draw(100);
      expect(key).toContain(`_${socialPose}_`);
      expect(key).toMatch(/_2$/);
      expect(draw(4900)).toBe(key);
      expect(draw(5000, false)).toContain("_idle_");
      g.steppingAside = true;
      expect(draw(5100)).toContain("_step_");
      g.steppingAside = false;
      g.shot = "putt"; g.addressingPutt = true;
      expect(draw(5200)).toContain("_putt_");
      g.shot = null; g.addressingPutt = false;
      g.segKind = "walk"; g.leavingCourse = true;
      g.greenExit = { phase: "waiting", partnerId: 4 };
      expect(draw(5400)).toBe(key);
      g.greenExit.phase = "leaving";
      expect(draw(5500)).toContain("_walk_");
    } finally { scene.system.destroy!(); }
  });

  it("keeps still feet when the party pauses with reduced motion", () => {
    const scene = fixture({ atlasReady: true });
    scene.system.create!(snapshot(1, { reducedMotion: true }));
    const g = golfer(2, { segKind: "walk", greenExit: { phase: "waiting" }, socialPose: "ack", socialProgress: .6 });
    try {
      scene.system.tickEntities({ nowMs: 1000, animationsEnabled: true, golfers: [g], cullBounds: unbounded,
        worldPointToScreen: (x, y) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() });
      expect(scene.system.golferGrounding(g.id, [g])!.sprite!.frame).toContain("_idle_");
    } finally { scene.system.destroy!(); }
  });

  it("takes short grounded steps into address and keeps contact on the real launch", () => {
    const scene = fixture({ atlasReady: true });
    scene.system.create!(snapshot());
    const g = golfer(7, { segKind: "pause", shot: "swing", segT: .5,
      teeCompany: { role: "approaching", moving: true } });
    const show = (nowMs: number, animationsEnabled = true) => {
      scene.system.tickEntities({ nowMs, animationsEnabled, golfers: [g], cullBounds: unbounded,
        worldPointToScreen: (x, y) => ({ x, y }), followCamera: vi.fn(), startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() });
      return scene.system.golferGrounding(g.id, [g])!.sprite!;
    };
    try {
      expect(show(1000).frame).toContain("_step_");
      g.x += .1;
      expect(show(1100).walkPhase).toBeGreaterThan(0);
      expect(show(1200, false).frame).toContain("_idle_");
      g.teeCompany = { role: "addressing", moving: false, addressT: .1 };
      expect(show(1300).frame).toMatch(/_swing_\d_0$/);
      g.teeCompany = undefined;
      g.segKind = "flight";
      g.segT = .01;
      expect(show(1400).frame).toMatch(/_swing_\d_5$/);
      expect(g.shot).toBe("swing");
    } finally { scene.system.destroy!(); }
  });
});

it("grounds one pooled bag, hides it on pickup, and frees it with the golfer", () => {
  const scene = fixture({ atlasReady: true });
  const host = new SceneSystemHost([scene.system]);
  const standing = golfer(1, { segKind: "pause", shot: "swing", standingBag: { x: 4, y: 5 } });
  for (const rotation of [0, 90, 180, 270] as const) {
    host.sync(snapshot(rotation + 1, { rotation }));
    tick(scene, [standing]);
    const bags = scene.objects.children.filter(c => c.label === "standing-golf-bag");
    expect(bags).toHaveLength(1);
    expect(bags[0].visible).toBe(true);
    expect(bags[0].position).toMatchObject(tileCenterIso(4, 5, 2, rotation));
    tick(scene, [{ ...standing, clubProgress: .5 }]);
    expect(bags[0].visible).toBe(false);
  }
  const bag = scene.objects.children.find(c => c.label === "standing-golf-bag")!;
  tick(scene, [golfer(1)]);
  expect(bag.visible).toBe(false);
  tick(scene, []);
  expect(bag.destroy).toHaveBeenCalledTimes(1);
  expect(scene.objects.children).not.toContain(bag);
});

it("frames a retained fairway carry and closes the view only as the walker leaves", () => {
  const scene = fixture();
  scene.system.create!(snapshot());
  const value = retainedGolfer(.45);
  value.ballMotion!.pose = { ...value.ballMotion!.pose, reliefPosition: null };
  const followCamera = vi.fn();
  const show = (golfer: GolferRenderData) => scene.system.tickEntities({ nowMs: 1000, animationsEnabled: true,
    selectedGolferId: golfer.id, followSelected: true, cullBounds: unbounded,
    worldPointToScreen: (x, y) => ({ x, y }), followCamera, golfers: [golfer],
    startleAtmosphere: vi.fn(), tickMobilityEntities: vi.fn() });
  const address = { ...value, ballMotion: null, segKind: "pause" as const, carryFocus: { x: 12, y: 6 } };
  show({ ...address, segT: .42 });
  expect(followCamera.mock.lastCall?.[2].context[0].x).toBeCloseTo(6.5);
  expect(followCamera.mock.lastCall?.[2].movingBall).toBeUndefined();
  show({ ...address, segT: .95 });
  expect(followCamera.mock.lastCall?.[2].context[0].x).toBe(12);
  show(value);
  expect(followCamera.mock.lastCall?.[2]).toMatchObject({ movingBall: true,
    context: [{ x: 1, y: 5 }, { x: 12, y: 6 }] });
  const walking = { ...value, ballMotion: null, shot: null, segKind: "walk" as const, followStep: true };
  show(walking);
  expect(followCamera.mock.lastCall?.[2].context[0].x).toBe(12);
  show({ ...walking, x: 3 });
  const focus = followCamera.mock.lastCall?.[2].context[0].x;
  expect(focus).toBeGreaterThan(3);
  expect(focus).toBeLessThan(12);
  show({ ...walking, x: 5 });
  expect(followCamera.mock.lastCall?.[2]).toEqual({ walking: true, elevation: 2 });
  scene.system.destroy!();
});
