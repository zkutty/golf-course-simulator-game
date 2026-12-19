import { indexGolferOcclusion } from "../../../game/render/golferOcclusion";
import { describe, expect, it, vi } from "vitest";
import type * as PIXI from "pixi.js";
import { seasonalVisualState } from "../../../game/presentation/seasonalVisualState";
import type { BedArt } from "../../../game/render/flowerBedArt";
import { DEFAULT_STATE } from "../../../game/gameState";
import type { Course, Decoration, LandTheme, Terrain } from "../../../game/models/types";
import { plantDefinition } from "../../../game/models/plantRegistry";
import { decorationLift } from "./propGround";
import { ISO_ROTATIONS, isoToWorld, TILE_H, TILE_W, worldToIso } from "../../../game/render/iso";
import { DECORATION_KINDS, decorationTiles } from "../../../game/models/decorations";
import {
  seasonalDecorationPlantForm,
  seasonalPlantClimate,
  seasonalPlantPresentation,
} from "../../../game/render/seasonalPlants";
import * as nativeFoliage from "./nativeFoliage";
import type { RenderSnapshot } from "../RenderSnapshot";
import { SceneSystemHost } from "../SceneSystemHost";
import {
  createStableSceneDecalLayers,
  createStructuresPropsSceneSystem,
} from "./structuresPropsScene";

class FakeContainer {
  children: unknown[] = [];

  addChild<T extends { parent?: FakeContainer | null }>(...children: T[]): T {
    for (const child of children) {
      child.parent = this;
      this.children.push(child);
    }
    return children[0];
  }

  removeChild<T extends { parent?: FakeContainer | null }>(child: T): T {
    this.children = this.children.filter((candidate) => candidate !== child);
    child.parent = null;
    return child;
  }
}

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

function fakeTexture() {
  return {
    width: 64,
    height: 48,
    destroy: vi.fn(),
  } as unknown as PIXI.Texture;
}

function fakeSprite(texture: PIXI.Texture) {
  return {
    texture,
    parent: null as FakeContainer | null,
    label: "",
    anchor: point(),
    position: point(),
    scale: point(1, 1),
    width: 0,
    height: 0,
    tint: 0xffffff,
    alpha: 1,
    zIndex: 0,
    eventMode: "auto",
    destroy: vi.fn(),
  } as unknown as PIXI.Sprite;
}

function fakeGraphics() {
  return {
    parent: null as FakeContainer | null,
    position: point(),
    eventMode: "auto",
    ellipse: vi.fn(),
    poly: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    rect: vi.fn(),
    fill: vi.fn(),
    destroy: vi.fn(),
  } as unknown as PIXI.Graphics;
}

const decorations: Decoration[] = [
  { kind: "bench", x: 4, y: 5, rotation: 0, origin: "player" },
  { kind: "bridge", x: 7, y: 8, rotation: 1, span: 3, origin: "player" },
  {
    kind: "flower_bed",
    x: 10,
    y: 11,
    rotation: 0,
    plantId: "parkland-perennial-bed",
    origin: "player",
  },
];

function course(theme: LandTheme = "parkland", authored = decorations): Course {
  const width = DEFAULT_STATE.course.width;
  const tiles = [...DEFAULT_STATE.course.tiles] as Terrain[];
  tiles[11 * width + 11] = "water";
  return {
    ...DEFAULT_STATE.course,
    theme,
    tiles,
    elevations: [...DEFAULT_STATE.course.elevations],
    buildings: [],
    decorations: authored,
  };
}

function snapshot(
  revision = 1,
  overrides: Partial<RenderSnapshot> = {},
): RenderSnapshot {
  const activeCourse = overrides.course ?? course();
  return {
    course: activeCourse,
    obstacles: activeCourse.obstacles,
    effectiveTiles: activeCourse.tiles,
    holes: activeCourse.holes,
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
      structuresProps: revision,
      playerProCollection: 0,
      naturalProps: 0,
      overlaysDiagnostics: 0,
      estateSurvey: 0,
    },
    ...overrides,
  };
}

function fixture(overrides: {
  getAtlasTexture?: () => PIXI.Texture | null;
  createSprite?: (texture: PIXI.Texture) => PIXI.Sprite;
  createGraphics?: () => PIXI.Graphics;
  createBedTexture?: (art: BedArt) => PIXI.Texture | null;
} = {}) {
  const objects = new FakeContainer();
  const decals = new FakeContainer();
  const texture = fakeTexture();
  const sprites: ReturnType<typeof fakeSprite>[] = [];
  const graphics: ReturnType<typeof fakeGraphics>[] = [];
  const atlasCalls: unknown[][] = [];
  const counts: number[] = [];
  const system = createStructuresPropsSceneSystem(
    objects as unknown as PIXI.Container,
    decals as unknown as PIXI.Container,
    (count) => counts.push(count),
    {
      createBedTexture: overrides.createBedTexture,
      getAtlasTexture: (...args) => {
        atlasCalls.push(args);
        return overrides.getAtlasTexture ? overrides.getAtlasTexture() : texture;
      },
      createSprite: overrides.createSprite ?? ((input) => {
        const sprite = fakeSprite(input);
        sprites.push(sprite);
        return sprite;
      }),
      createGraphics: overrides.createGraphics ?? (() => {
        const graphic = fakeGraphics();
        graphics.push(graphic);
        return graphic;
      }),
    },
  );
  return { objects, decals, texture, sprites, graphics, atlasCalls, counts, system };
}

describe("structures and authored props scene ownership", () => {
  it.each(["low", "medium", "high"] as const)("shares named bed art on %s without adding hit targets or changing the atlas", graphicsQuality => {
    const native = fakeTexture();
    const createBedTexture = vi.fn(() => native);
    const scene = fixture({ createBedTexture });
    const authored = course("parkland", [decorations[2], { ...decorations[2], x: 15 }]);
    const state = seasonalVisualState({ course: authored, world: DEFAULT_STATE.world, day: 0 });
    for (const rotation of [0, 90, 180, 270] as const) {
      scene.system.update!(snapshot(1, { course: authored, rotation, graphicsQuality, seasonalVisualState: state }));
      expect(scene.objects.children).toHaveLength(2);
      expect(scene.decals.children).toHaveLength(2);
      expect(scene.sprites.at(-1)).toMatchObject({ texture: native, eventMode: "none" });
      // A golfer can cover just one of two beds sharing the same texture.
      const [first, second] = scene.sprites.slice(-2);
      const original = first.alpha;
      scene.system.tick(prop => prop.x === first.position.x && prop.y === first.position.y);
      expect(first.alpha).toBe(.14);
      expect(second.alpha).toBe(original);
      scene.system.tick(null);
      expect(first.alpha).toBe(original);
    }
    expect(createBedTexture).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ plant: "parkland-perennial-bed" }));
    expect(scene.atlasCalls).toHaveLength(0);
    expect(native.destroy).not.toHaveBeenCalled();
    scene.system.destroy!();
    expect(native.destroy).toHaveBeenCalledExactlyOnceWith(true);
    expect(scene.texture.destroy).not.toHaveBeenCalled();
  });

  it.each(["parkland", "links", "desert"] as const)("retains imported species and resolves unnamed %s plantings without changing their save", theme => {
    const placed: Decoration[] = [
      { kind:"flower_bed", x:5, y:6, rotation:0, plantId:"links-heather-bed" },
      { kind:"flower_bed", x:6, y:6, rotation:0, plantId:"desert-xeric-bed" },
      { kind:"planter", x:7, y:6, rotation:0, plantId:"links-coastal-planter" },
      { kind:"planter", x:8, y:6, rotation:1, plantId:"desert-succulent-planter" },
      { kind:"flower_bed", x:9, y:6, rotation:0 },
      { kind:"planter", x:10, y:6, rotation:0 },
    ];
    const original = structuredClone(placed);
    const authored = course(theme, placed);
    const createBedTexture = vi.fn((_art: BedArt) => fakeTexture());
    const scene = fixture({ createBedTexture });
    const seasonal = seasonalVisualState({ course:authored, world:DEFAULT_STATE.world, day:0 });
    scene.system.create!(snapshot(1, { course:authored, seasonalVisualState:seasonal }));
    expect(scene.sprites).toHaveLength(6);
    expect(scene.sprites[3].scale.x).toBe(-1);
    const ids = createBedTexture.mock.calls.map(([art]) => art.plant);
    expect(ids.slice(0, 4)).toEqual(placed.slice(0, 4).map(item => item.plantId));
    if (theme === "parkland") {
      expect(ids.at(-1)).toBe("parkland-perennial-bed");
      expect(scene.atlasCalls).toEqual([["parkland","high","parkland_planter"]]);
    } else {
      expect(scene.atlasCalls).toHaveLength(0);
      for (const index of [4, 5]) {
        const source = createBedTexture.mock.results.findIndex(result => result.value === scene.sprites[index].texture);
        expect(ids[source]).toBe(placed[(theme === "links" ? 0 : 1) + (index - 4) * 2].plantId);
      }
    }
    scene.system.destroy!();
    for (const result of createBedTexture.mock.results) expect(result.value.destroy).toHaveBeenCalledExactlyOnceWith(true);
    expect(placed).toEqual(original);
  });

  it("keeps the original atlas selectable for native beds", () => {
    const authored = course("parkland", [decorations[2]]);
    const scene = fixture({ createBedTexture: () => null });
    scene.system.create!(snapshot(1, { course: authored,
      seasonalVisualState: seasonalVisualState({ course: authored, world: DEFAULT_STATE.world, day: 0 }) }));
    expect(scene.atlasCalls).toEqual([["parkland", "high", "parkland_flower_bed"]]);
    scene.system.destroy!();
    expect(scene.texture.destroy).not.toHaveBeenCalled();
  });

  it("casts Parkland foundations to the southeast and retains the original placement anchors", () => {
    const authored = course("parkland", decorations.slice(0, 1));
    authored.buildings = [{ id: "club", type: "clubhouse", x: 12, y: 5 }];
    for (const rotation of [0, 90, 180, 270] as const) {
      const scene = fixture();
      const frame = snapshot(1, { course: authored, rotation });
      scene.system.create!(frame);
      const original = scene.sprites.map((sprite) => [sprite.position.x, sprite.position.y, sprite.width, sprite.zIndex]);
      scene.system.update!({ ...frame, firstFairway: true });
      expect(scene.sprites.slice(2).map((sprite) => [sprite.position.x, sprite.position.y, sprite.width, sprite.zIndex])).toEqual(original);
      const shadow = scene.graphics[3];
      expect(shadow.ellipse).not.toHaveBeenCalled();
      expect(shadow.poly).toHaveBeenCalledTimes(2);
      const [outer, inner] = vi.mocked(shadow.poly).mock.calls.map(([points]) => points as number[]);
      expect(outer[0]).toBeGreaterThan(inner[0]);
      expect(outer[1]).toBeGreaterThan(inner[1]);
      expect(scene.graphics[5].ellipse).toHaveBeenCalledTimes(2);
      scene.system.destroy?.();
    }
  });

  it.each([
    ["parkland", "high", 0],
    ["links", "medium", 90],
    ["desert", "low", 270],
  ] as const)("grounds multi-tile tiered buildings for %s/%s at rotation %i without sprite deformation", (theme, quality, rotation) => {
    const authored = course(theme, []);
    authored.buildings = [
      { id: "club", type: "clubhouse", x: 4, y: 4, siteGrade: { version: 1, supportElevation: 0, cutSteps: 0, fillSteps: 0, earthworkCost: 0, foundationCost: 0, totalSiteCost: 0 } },
      { id: "shop", type: "pro_shop", x: 9, y: 9, tier: 3, price: 35, siteGrade: { version: 1, supportElevation: 0, cutSteps: 1, fillSteps: 2, earthworkCost: 300, foundationCost: 200, totalSiteCost: 500 } },
    ];
    const scene = fixture();
    scene.system.create!(snapshot(1, { course: authored, effectiveTiles: authored.tiles, graphicsQuality: quality, rotation }));
    expect(scene.atlasCalls.slice(0, 2)).toEqual([
      [theme, quality, `${theme}_clubhouse_t1`],
      [theme, quality, `${theme}_pro_shop_t3`],
    ]);
    expect(scene.sprites.map((sprite) => sprite.width)).toEqual([3 * TILE_W, 2 * TILE_W]);
    expect(scene.sprites.every((sprite) => sprite.anchor.x === 0.5 && sprite.anchor.y === 1)).toBe(true);
    expect(scene.sprites.every((sprite) => sprite.scale.x === 1 && sprite.scale.y === 1)).toBe(true);
    expect(scene.sprites.every((sprite) => sprite.eventMode === "none")).toBe(true);
    expect(scene.decals.children).toHaveLength(4);
  });

  it("grounds compact lamps without enlarging their shadow or changing the rotation anchor", () => {
    for (const rotation of ISO_ROTATIONS) {
      const scene = fixture();
      const authored = course("parkland", [{ kind: "lamp", x: 7, y: 8, rotation: 0, origin: "player" }]);
      scene.system.create!(snapshot(1, { course: authored, rotation }));
      expect(scene.sprites[0].width).toBeCloseTo(TILE_W * .48);
      expect(scene.graphics[0].ellipse).toHaveBeenCalledWith(0, 0, 6, 3);
      expect(scene.sprites[0].anchor.y).toBe(1);
      scene.system.destroy!();
    }
  });

  it("preserves decoration atlas, anchor, footprint, rotation, depth, scale, and shadow presentation", () => {
    const scene = fixture();
    scene.system.create!(snapshot());

    expect(scene.system.contentCount()).toBe(3);
    expect(scene.objects.children).toHaveLength(3);
    expect(scene.decals.children).toHaveLength(3);
    expect(scene.atlasCalls).toEqual([
      ["parkland", "high", "parkland_bench"],
      ["parkland", "high", "parkland_flower_bed"],
    ]);

    const [bench, flower] = scene.sprites;
    expect([bench.anchor.x, bench.anchor.y]).toEqual([0.5, 1]);
    expect(bench.width).toBeCloseTo(TILE_W * .62);
    expect(scene.graphics[0].ellipse).toHaveBeenCalledWith(0, 0, 12, 5);
    expect(bench.height).toBeCloseTo(bench.width * 0.75);
    expect(bench.zIndex % 1).toBeCloseTo(0.05);
    expect(bench.eventMode).toBe("none");
    const flowerPlant = plantDefinition("parkland-perennial-bed");
    const flowerSeasonal = seasonalPlantPresentation({
      identity: flowerPlant.id,
      profile: flowerPlant.seasonalProfile,
      form: seasonalDecorationPlantForm("flower_bed", flowerPlant.seasonalProfile),
      x: 10,
      y: 11,
      cultivated: true,
      elevation: 0,
      nearWater: true,
      ecologicalFit: flowerPlant.ecologicalFit.parkland,
      climate: seasonalPlantClimate(undefined),
    });
    expect(flower.width).toBeCloseTo(TILE_W * 0.95 * flowerSeasonal.scaleX);
    expect(flower.tint).toBe(flowerSeasonal.tint);
    expect(flower.alpha).toBe(flowerSeasonal.alpha);

    const [, deck, bridgeShadow, flowerShadow] = scene.graphics;
    expect(deck.poly).toHaveBeenCalled();
    expect(bridgeShadow.poly).toHaveBeenCalledTimes(1);
    expect(bridgeShadow.eventMode).toBe("none");
    expect(flowerShadow.ellipse).toHaveBeenCalledWith(
      0,
      0,
      15 * flowerSeasonal.shadowScale,
      5 * flowerSeasonal.shadowScale,
    );
  });

  it("is a host-level no-op for an unchanged revision and replaces ownership once on update", () => {
    const scene = fixture();
    const host = new SceneSystemHost([scene.system]);
    expect(host.sync(snapshot(1))).toEqual(["structuresProps"]);
    expect(host.sync(snapshot(1, { course: { ...course() } }))).toEqual([]);
    expect(scene.system.rebuildCount()).toBe(1);

    expect(host.sync(snapshot(2, { rotation: 180 }))).toEqual(["structuresProps"]);
    expect(scene.system.rebuildCount()).toBe(2);
    expect(scene.sprites.slice(0, 2).every((sprite) => vi.mocked(sprite.destroy).mock.calls.length === 1)).toBe(true);
    expect(scene.graphics.slice(0, 4).every((graphic) => vi.mocked(graphic.destroy).mock.calls.length === 1)).toBe(true);
    expect(scene.texture.destroy).not.toHaveBeenCalled();
    expect(scene.objects.children).toHaveLength(3);
    expect(scene.decals.children).toHaveLength(3);

    host.dispose();
    host.dispose();
    expect(scene.objects.children).toHaveLength(0);
    expect(scene.decals.children).toHaveLength(0);
    expect(scene.texture.destroy).not.toHaveBeenCalled();
    expect(scene.counts).toEqual([0, 3, 0, 3, 0]);
  });

  it("keeps estate, natural, and decoration-shadow order stable across atlas and authored-only rebuilds", () => {
    const terrainDecals = new FakeContainer();
    const decalLayers = createStableSceneDecalLayers(
      terrainDecals as unknown as PIXI.Container,
      () => new FakeContainer() as unknown as PIXI.Container,
    );
    const estateMarker = fakeGraphics();
    const naturalMarker = fakeGraphics();
    decalLayers.estateSurvey.addChild(estateMarker);
    decalLayers.naturalProps.addChild(naturalMarker);

    const objects = new FakeContainer();
    const shadows: ReturnType<typeof fakeGraphics>[] = [];
    const scene = createStructuresPropsSceneSystem(
      objects as unknown as PIXI.Container,
      decalLayers.structuresProps,
      () => {},
      {
        getAtlasTexture: () => fakeTexture(),
        createSprite: (texture) => fakeSprite(texture),
        createGraphics: () => {
          const shadow = fakeGraphics();
          shadows.push(shadow);
          return shadow;
        },
      },
    );
    const host = new SceneSystemHost([scene]);
    const stableLayerOrder = [...terrainDecals.children];

    expect(stableLayerOrder).toEqual([
      decalLayers.estateSurvey,
      decalLayers.naturalProps,
      decalLayers.structuresProps,
    ]);
    expect(host.sync(snapshot(1))).toEqual(["structuresProps"]);
    expect(terrainDecals.children).toEqual(stableLayerOrder);
    expect(decalLayers.estateSurvey.children).toEqual([estateMarker]);
    expect(decalLayers.naturalProps.children).toEqual([naturalMarker]);
    expect(decalLayers.structuresProps.children).toHaveLength(3);

    expect(host.sync(snapshot(2, { atlasRevision: 2 }))).toEqual(["structuresProps"]);
    expect(terrainDecals.children).toEqual(stableLayerOrder);
    expect(decalLayers.estateSurvey.children).toEqual([estateMarker]);
    expect(decalLayers.naturalProps.children).toEqual([naturalMarker]);
    expect(decalLayers.structuresProps.children).toHaveLength(3);

    const authoredCourse = course("parkland", decorations.slice(0, 2));
    expect(host.sync(snapshot(3, {
      atlasRevision: 2,
      course: authoredCourse,
      effectiveTiles: authoredCourse.tiles,
    }))).toEqual(["structuresProps"]);
    expect(terrainDecals.children).toEqual(stableLayerOrder);
    expect(decalLayers.estateSurvey.children).toEqual([estateMarker]);
    expect(decalLayers.naturalProps.children).toEqual([naturalMarker]);
    expect(decalLayers.structuresProps.children).toHaveLength(2);
    expect(shadows.slice(0, 8).every((shadow) => (
      vi.mocked(shadow.destroy).mock.calls.length === 1
    ))).toBe(true);

    host.dispose();
    expect(terrainDecals.children).toEqual(stableLayerOrder);
    expect(decalLayers.estateSurvey.children).toEqual([estateMarker]);
    expect(decalLayers.naturalProps.children).toEqual([naturalMarker]);
    expect(decalLayers.structuresProps.children).toHaveLength(0);
  });

  it("keeps the timber crossing when billboard textures are unavailable", () => {
    const scene = fixture({ getAtlasTexture: () => null });
    scene.system.create!(snapshot());
    expect(scene.system.contentCount()).toBe(1);
    expect(scene.objects.children).toEqual([scene.graphics[0]]);
    expect(scene.decals.children).toEqual([scene.graphics[1]]);
  });

  it("cleans partial ownership after failure and allows the host to retry the same revision", () => {
    let calls = 0;
    const scene = fixture({
      createGraphics: () => {
        calls++;
        if (calls === 1) throw new Error("graphics unavailable");
        return fakeGraphics();
      },
    });
    const host = new SceneSystemHost([scene.system]);

    expect(() => host.sync(snapshot(1))).toThrow("graphics unavailable");
    expect(scene.objects.children).toHaveLength(0);
    expect(scene.decals.children).toHaveLength(0);
    expect(scene.sprites[0].destroy).toHaveBeenCalledTimes(1);
    expect(scene.texture.destroy).not.toHaveBeenCalled();

    expect(host.sync(snapshot(1))).toEqual(["structuresProps"]);
    expect(scene.system.rebuildCount()).toBe(2);
    expect(scene.objects.children).toHaveLength(3);
    expect(scene.decals.children).toHaveLength(3);
    host.dispose();
  });

  it.each([
    ["parkland", "high", 0],
    ["links", "medium", 90],
    ["desert", "low", 180],
    ["parkland", "high", 270],
  ] as const)("uses the %s biome, %s quality, and rotation %i without cross-atlas fallback", (theme, quality, rotation) => {
    const authored: Decoration[] = [{ kind: "bench", x: 4, y: 5, rotation: 1, origin: "player" }];
    const scene = fixture();
    scene.system.create!(snapshot(1, {
      course: course(theme, authored),
      effectiveTiles: course(theme, authored).tiles,
      graphicsQuality: quality,
      rotation,
    }));
    expect(scene.atlasCalls).toEqual([[theme, quality, `${theme}_bench`]]);
    expect(scene.sprites[0].scale.x).toBe(-1);
  });
});


describe("bridge and boardwalk camera span orientation", () => {
  it.each(["bridge", "boardwalk"] as const)("joins both %s banks at path width in each orientation", kind => {
    for (const span of [1, 3, 6]) for (const axis of [0, 1, 2, 3] as const) for (const rotation of [0, 90, 180, 270] as const) {
      const authored: Decoration = { kind, x: 7, y: 8, rotation: axis, span, origin: "player" };
      const active = course("parkland", [authored]), before = JSON.stringify(active), scene = fixture();
      scene.system.create!(snapshot(1, { course: active, effectiveTiles: active.tiles, rotation }));
      const [deck, shadow] = scene.graphics;
      const tiles = decorationTiles(authored);
      const ends = [tiles[0], tiles.at(-1)!].map(p => worldToIso(p.x + .5, p.y + .5, 2, rotation)).sort((a,b) => a.y - b.y);
      const boards = vi.mocked(deck.poly).mock.calls.map(p => p[0] as number[]).filter(p => p.length === 8 && Math.abs(p[6]-p[0]) > 15);
      const first = boards[0], last = boards.at(-1)!;
      for (const [k, board] of [first, last].entries()) {
        const i = k*2, j = 6-i;
        expect((board[i]+board[j])/2).toBeCloseTo(ends[k].x);
        expect((board[i+1]+board[j+1])/2).toBeCloseTo(ends[k].y);
        expect(Math.abs(board[i]-board[j])/32).toBeCloseTo(.6);
      }
      expect(Math.max(...boards.map(p => Math.abs(p[6]-p[0])/32))).toBeCloseTo(.8);
      expect(deck.zIndex).toBeLessThan(ends[0].y / 16 + 1);
      expect(shadow.poly).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(active)).toBe(before);
      scene.system.destroy!();
      expect(deck.destroy).toHaveBeenCalledOnce();
    }
  });
  it.each(DECORATION_KINDS.filter(kind => kind !== "bridge" && kind !== "boardwalk"))("retains every existing %s billboard flip across all decoration and camera rotations", (kind) => {
    for (const decorationRotation of [0, 1, 2, 3] as const) for (const rotation of [0, 90, 180, 270] as const) {
      const authored: Decoration = { kind, x: 7, y: 8, rotation: decorationRotation, origin: "player" };
      const active = course("parkland", [authored]), scene = fixture();
      try {
        scene.system.create!(snapshot(1, { course: active, effectiveTiles: active.tiles, rotation }));
        expect(scene.sprites).toHaveLength(1);
        // Preserve the prior nonstructure policy exactly; only the camera
        // term for the two spanning structures is being corrected.
        expect(scene.sprites[0].scale.x).toBe((decorationRotation + rotation) % 2 === 1 ? -1 : 1);
        expect(scene.sprites[0].scale.y).toBe(1);
      } finally { scene.system.destroy!(); }
      expect(scene.texture.destroy).not.toHaveBeenCalled();
    }
  });
});

describe("live people behind authored structures", () => {
  it("reveals foreground buildings and lamps using projected bounds and restores them without rebuilding", () => {
    for (const rotation of ISO_ROTATIONS) for (const building of [false, true]) {
      const objects = new FakeContainer();
      const scene = createStructuresPropsSceneSystem(
        objects as unknown as PIXI.Container, new FakeContainer() as unknown as PIXI.Container, undefined,
        { getAtlasTexture: () => ({ width: 20, height: 80 } as PIXI.Texture), createSprite: fakeSprite, createGraphics: fakeGraphics },
      );
      const authored = course("parkland", building ? [] : [{ kind: "lamp", x: 8, y: 9, rotation: 0, origin: "player" }]);
      if (building) authored.buildings = [{ id: "club", type: "clubhouse", x: 8, y: 9 }];
      scene.create!(snapshot(1, { rotation, course: authored }));
      const lamp = objects.children[0] as PIXI.Sprite;
      const baseAlpha = lamp.alpha;
      if (building) {
        const above = isoToWorld(lamp.position.x, lamp.position.y - lamp.height * .83, rotation);
        scene.tick(indexGolferOcclusion([{ x: above.x - .5, y: above.y - .5 }], rotation, () => 0));
        expect(lamp.alpha).toBe(baseAlpha);
      }
      const point = isoToWorld(lamp.position.x, lamp.position.y - lamp.height * .6, rotation);
      const cover = indexGolferOcclusion([{ x: point.x - .5, y: point.y - .5 }], rotation, () => 0);
      scene.tick(cover);
      expect(lamp.alpha).toBe(.14);
      const rebuilds = scene.rebuildCount();
      scene.tick(null);
      expect(lamp.alpha).toBe(baseAlpha);
      expect(scene.rebuildCount()).toBe(rebuilds);
      scene.destroy!();
    }
  });

  it.each(ISO_ROTATIONS)("eases the clubhouse fade for a followed golfer's companion at %i°", rotation => {
    const authored = course("parkland", []);
    authored.buildings = [{ id: "club", type: "clubhouse", x: 12, y: 5 }];
    const scene = fixture({ getAtlasTexture: () => ({ width: 20, height: 80 } as PIXI.Texture) });
    scene.system.create!(snapshot(1, { course: authored, rotation, surfaceHeightAt: () => 0 }));
    const house = scene.sprites[0];
    const followedPoint = isoToWorld(house.position.x, house.position.y + house.height * .2, rotation);
    const companionPoint = isoToWorld(house.position.x, house.position.y - house.height * .6, rotation);
    const [followed, companion] = [followedPoint, companionPoint].map(p => ({ x: p.x - .5, y: p.y - .5 }));
    const clear = indexGolferOcclusion([followed], rotation, () => 0);
    const blocked = indexGolferOcclusion([followed, companion], rotation, () => 0);
    scene.system.tick(clear, 100);
    expect(house.alpha).toBe(1);
    scene.system.tick(blocked, 175);
    expect(house.alpha).toBeGreaterThan(.14);
    expect(house.alpha).toBeLessThan(.5);
    scene.system.tick(blocked, 1_000);
    expect(house.alpha).toBeCloseTo(.14);
    scene.system.tick(clear, 1_080);
    expect(house.alpha).toBeGreaterThan(.14);
    expect(house.alpha).toBeLessThan(1);
    scene.system.tick(clear, 3_000);
    expect(house.alpha).toBeCloseTo(1);
    scene.system.tick(blocked);
    expect(house.alpha).toBe(.14);
    scene.system.tick(clear);
    expect(house.alpha).toBe(1);
    expect(scene.system.rebuildCount()).toBe(1);
    scene.system.destroy!();
  });
});

it.each(["parkland", "links", "desert"] as const)("keeps single-tile %s props and shadows on the same sloping ground", theme => {
  const height = (x: number, y: number) => (x - 7) * 3 + y - 8;
  for (const kind of DECORATION_KINDS) {
    if (kind === "bridge" || kind === "boardwalk") continue;
    const active = course(theme, [{ kind, x: 7, y: 8, rotation: 0 }]);
    for (const rotation of ISO_ROTATIONS) {
      const scene = fixture();
      scene.system.create!(snapshot(1, { course: active, rotation, surfaceHeightAt: height }));
      const at = worldToIso(7.5, 8.5, height(7.5, 8.5), rotation);
      const footY = at.y + TILE_H / 2 - decorationLift(kind);
      expect(scene.sprites[0].position).toMatchObject({ x: at.x, y: footY });
      const shadowY = kind === "lamp" ? footY - 3 : kind === "bench" ? footY - 5 : at.y + 2;
      expect(scene.graphics[0].position).toMatchObject({ x: at.x + 3, y: shadowY });
      scene.system.destroy?.();
    }
  }
});

it.each(["parkland", "links", "desert"] as const)("distinguishes named trees and cacti from the %s fountain", theme => {
  for (const plantId of ["parkland-specimen-tree", "links-windbreak", "desert-sculptural-cactus", undefined] as const) {
    const item: Decoration = {kind:"ornamental_feature", x:7, y:8, rotation:0, origin:"player", plantId};
    const scene = fixture();
    scene.system.create!(snapshot(1, {course:course(theme,[item])}));
    expect(scene.system.contentCount()).toBe(1);
    if (!plantId) {
      expect(scene.atlasCalls).toEqual([[theme,"high",theme+"_ornamental_feature"]]);
    } else if (theme !== "desert" && plantId === "desert-sculptural-cactus") {
      expect(scene.atlasCalls).toHaveLength(0);
      expect(scene.graphics[0].stroke).toHaveBeenCalled();
    } else {
      expect(scene.atlasCalls[0][2]).toMatch(new RegExp("^"+theme+"_tree_"));
      expect(scene.sprites[0].position).toMatchObject(worldToIso(7.5,8.5,2,0));
      if (plantId === "links-windbreak" && theme === "links") expect(scene.sprites[0].anchor.x).toBeCloseTo(.1);
    }
    scene.system.destroy?.();
    expect(scene.objects.children).toHaveLength(0);
    expect(scene.decals.children).toHaveLength(0);
  }
});

it("installs illustrated specimens at the painted trunk without looking up another biome", () => {
  const get = vi.fn(() => fakeTexture());
  const destroy = vi.fn();
  const cache = vi.spyOn(nativeFoliage, "fallbackFoliage").mockReturnValue({ get, destroy });
  try {
    const scene = fixture();
    const active = course("parkland", [
      { kind: "ornamental_feature", x: 7, y: 8, rotation: 0, plantId: "links-windbreak" },
      { kind: "ornamental_feature", x: 8, y: 8, rotation: 0, plantId: "desert-sculptural-cactus" },
    ]);
    scene.system.create!(snapshot(1, { course: active }));
    expect(get.mock.calls).toEqual([["links_tree_wind_pine"], ["desert_tree_saguaro"]]);
    expect(scene.atlasCalls).toHaveLength(0);
    expect(scene.sprites[0].anchor).toMatchObject({ x: .1, y: .96 });
    expect(scene.sprites[1].anchor).toMatchObject({ x: .5, y: .975 });
    expect(scene.sprites[0].position).toMatchObject(worldToIso(7.5, 8.5, 2, 0));
    scene.system.destroy?.();
    expect(destroy).toHaveBeenCalledTimes(1);
  } finally {
    cache.mockRestore();
  }
});
