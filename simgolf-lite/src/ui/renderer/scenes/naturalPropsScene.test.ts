import { describe, expect, it, vi } from "vitest";
import * as PIXI from "pixi.js";
import { seasonalVisualState } from "../../../game/presentation/seasonalVisualState";
import { treeFloorBeds } from "../../../game/geometry/treeFootprint";
import { importedPlantArt } from "./plantingArt";
import { naturalFootLip } from "./propGround";
import { drawFairwayTreeDetail } from "./fairwayTreeDetail";
import { DEFAULT_STATE } from "../../../game/gameState";
import { createNewGame } from "../../../game/gen/newGame";
import { BIOME_KEYS } from "../../../game/models/biomes";
import type { Terrain } from "../../../game/models/types";
import { deriveHabitatComposition } from "../../../game/render/habitatComposition";
import { deriveCourseSceneComposition } from "../../../game/render/courseSceneComposition";
import { deriveGrovePresentation } from "../../../game/render/grovePresentation";
import { ISO_ROTATIONS, isoToWorld, worldToIso } from "../../../game/render/iso";
import { createParklandVisualReferenceCourse } from "../../../game/testing/referenceCourse";
import { PARKLAND_HABITAT_CATALOGS, PARKLAND_HABITAT_MANIFEST_HASH } from "../../../render/habitatFieldAtlas";
import type { RenderSnapshot } from "../RenderSnapshot";
import { SceneSystemHost } from "../SceneSystemHost";
import { createHabitatFieldSceneSystem } from "./habitatFieldScene";
import {
  createNaturalPropsSceneSystem,
  deriveHabitatMassPlans,
  deriveWetShoreComposition,
  naturalPropFallbackBiome,
} from "./naturalPropsScene";
import { createSceneCompositionForSync, deriveProjectedSceneComposition, type ReadProjectedSceneComposition } from "./projectedSceneComposition";

class FakeContainer {
  children: unknown[] = [];

  addChild<T extends { parent?: FakeContainer | null }>(child: T): T {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  removeChild<T extends { parent?: FakeContainer | null }>(child: T): T {
    this.children = this.children.filter((candidate) => candidate !== child);
    child.parent = null;
    return child;
  }
}

function point() {
  return {
    x: 0,
    y: 0,
    set(x: number, y = x) {
      this.x = x;
      this.y = y;
    },
  };
}

function fakeTexture() {
  return {
    width: 64,
    height: 64,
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
    scale: point(),
    skew: point(),
    width: 0,
    height: 0,
    tint: 0,
    alpha: 1,
    zIndex: 0,
    destroy: vi.fn(),
  } as unknown as PIXI.Sprite;
}

function fakeGraphics() {
  const graphics = {
    parent: null as FakeContainer | null,
    position: point(),
    ellipse: vi.fn(),
    circle: vi.fn(),
    fill: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    destroy: vi.fn(),
  };
  return graphics as unknown as PIXI.Graphics;
}

function fakeHabitatContainer() {
  const container = new FakeContainer() as FakeContainer & {
    label: string;
    eventMode: string;
    position: ReturnType<typeof point>;
    zIndex: number;
    sortableChildren: boolean;
    sortChildren: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
  };
  Object.assign(container, {
    label: "",
    eventMode: "none",
    position: point(),
    zIndex: 0,
    sortableChildren: false,
    sortChildren: vi.fn(),
    destroy: vi.fn(),
  });
  return container as unknown as PIXI.Container;
}

function habitatMemberSprites(children: readonly unknown[]): readonly { label: string; zIndex: number }[] {
  return children.flatMap((child) => {
    const mass = child as { label?: string; children?: readonly { label?: string; zIndex?: number }[] };
    if (!mass.label?.startsWith("habitat-mass:")) return [];
    return (mass.children ?? [])
      .filter((member) => member.label?.startsWith("habitat-composition:"))
      .map((member) => ({ label: member.label ?? "", zIndex: member.zIndex ?? 0 }));
  });
}

function habitatMassBeds(children: readonly unknown[]): readonly string[] {
  return children.flatMap((child) => {
    const mass = child as { children?: readonly { label?: string }[] };
    return (mass.children ?? [])
      .map((member) => member.label ?? "")
      .filter((label) => label.startsWith("habitat-mass-bed:"));
  });
}

function snapshot(overrides: Partial<RenderSnapshot> = {}): RenderSnapshot {
  const course = {
    ...DEFAULT_STATE.course,
    obstacles: [{ x: 8, y: 9, type: "tree" as const }],
  };
  return {
    course,
    obstacles: course.obstacles,
    effectiveTiles: course.tiles,
    holes: course.holes,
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
      naturalProps: 1,
      overlaysDiagnostics: 0,
      estateSurvey: 0,
    },
    ...overrides,
  };
}

describe("natural props scene ownership", () => {
  it("keeps unknown, generic, natural and type-mismatched plants on the course's own selection path", () => {
    expect(importedPlantArt("links", { type: "tree" })).toBeUndefined();
    expect(importedPlantArt("links", { type: "tree", plantId: "unknown" as never })).toBeUndefined();
    expect(importedPlantArt("links", { type: "tree", plantId: "parkland-oak", origin: "natural" })).toBeUndefined();
    expect(importedPlantArt("links", { type: "bush", plantId: "parkland-oak" })).toBeUndefined();
    expect(importedPlantArt("links", { kind: "bench", plantId: "parkland-specimen-tree" })).toBeUndefined();
    expect(importedPlantArt("links", { kind: "ornamental_feature" })).toBeUndefined();
  });

  it.each(["low", "high"] as const)("reuses named %s illustrations for old and new plantings while keeping native atlas art", graphicsQuality => {
    const objects = new FakeContainer(), decals = new FakeContainer();
    const getAtlasTexture = vi.fn((..._args: (string | undefined)[]) => fakeTexture());
    const createFallbackTexture = vi.fn(() => ({ texture: fakeTexture(), owned: true }));
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container, decals as unknown as PIXI.Container, undefined,
      { getAtlasTexture, createFallbackTexture, createGraphics: fakeGraphics, createSprite: fakeSprite, createContainer: fakeHabitatContainer },
    );
    const obstacles = [
      { x: 8, y: 9, type: "tree", plantId: "links-hawthorn", origin: "player" },
      { x: 9, y: 9, type: "tree", plantId: "links-hawthorn" },
      { x: 10, y: 9, type: "bush", plantId: "parkland-wild-shrub", origin: "player" },
      { x: 11, y: 9, type: "tree", plantId: "desert-mesquite", origin: "player" },
    ] satisfies RenderSnapshot["course"]["obstacles"];
    const course = { ...DEFAULT_STATE.course, theme: "desert" as const, obstacles };
    scene.update?.(snapshot({ course, obstacles, graphicsQuality }));
    expect(createFallbackTexture.mock.calls).toEqual([
      ["tree", "links_tree_hawthorn"], ["bush", "parkland_bush_wild_shrub"],
    ]);
    expect(getAtlasTexture.mock.calls).toContainEqual(["desert", graphicsQuality, "desert_tree_mesquite"]);
    expect(getAtlasTexture.mock.calls.every(([theme,, frame]) => theme === "desert" && frame?.startsWith("desert_"))).toBe(true);
    const at = (x: number) => (objects.children as PIXI.Sprite[]).find(s => s.label === `structure-prop:natural:${x},9`)!;
    expect(at(8).texture).toBe(at(9).texture);
    expect(at(8).texture).not.toBe(at(10).texture);
    expect(at(8).anchor).toMatchObject({ x: .32, y: .94 });
    expect(at(9).anchor).toMatchObject({ x: .32, y: .94 });
    const painted = at(8).texture;
    scene.destroy?.();
    expect(painted.destroy).toHaveBeenCalledTimes(1);
  });

  it.each(BIOME_KEYS)("roots planted trees, shrubs and stones on their own %s bank, including old saves", theme => {
    const objects = new FakeContainer(), decals = new FakeContainer();
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container, decals as unknown as PIXI.Container, undefined,
      { getAtlasTexture: fakeTexture, createGraphics: fakeGraphics, createSprite: fakeSprite },
    );
    const height = (x: number, y: number) => (x-8)*3 + (y-9);
    const tiles = DEFAULT_STATE.course.tiles.map((): Terrain => "rough");
    tiles[9*DEFAULT_STATE.course.width+9] = "water";
    for (const type of ["tree","bush","rock"] as const) for (const origin of ["player", undefined] as const) {
      const obstacles = [{type, origin, x:8, y:9}];
      const course = { ...DEFAULT_STATE.course, theme, obstacles, tiles };
      for (const rotation of ISO_ROTATIONS) {
        scene.update?.(snapshot({course, obstacles, effectiveTiles:tiles, rotation, surfaceHeightAt:height}));
        const at = worldToIso(8.5,9.5,height(8.5,9.5),rotation);
        const sprite = (objects.children as PIXI.Sprite[]).find(s => s.label === "structure-prop:natural:8,9")!;
        expect(sprite.position.x).toBeCloseTo(at.x);
        expect(sprite.position.y).toBeCloseTo(at.y + (type === "tree" ? 0 : naturalFootLip(sprite.width)), 0);
        expect((decals.children as PIXI.Graphics[]).some(g => g.position.x === at.x && g.position.y === at.y)).toBe(true);
      }
    }
    scene.destroy?.();
  });

  it("keeps detail off a surrounding path at all turns and limits work for dense plantings", () => {
    const tiles = Array<string>(9).fill("path");
    tiles[4] = "fairway";
    const beds = treeFloorBeds({ width: 3, height: 3, tiles, obstacles: [{ type: "tree", x: 1, y: 1 }] });
    const bed = beds.get(4)!;
    for (const rotation of ISO_ROTATIONS) {
      const graphic = fakeGraphics();
      drawFairwayTreeDetail(graphic, snapshot({ rotation }), beds, bed, true);
      const samples = [...vi.mocked(graphic.lineTo).mock.calls];
      for (const [x, y, rx, ry] of vi.mocked(graphic.ellipse).mock.calls) {
        for (let i = 0; i < 16; i++) {
          const t = i * Math.PI / 8;
          samples.push([x + rx * Math.cos(t), y + ry * Math.sin(t)]);
        }
      }
      expect(samples.every(([x, y]) => {
        const offset = isoToWorld(x, y, rotation);
        return Math.max(Math.abs(offset.x), Math.abs(offset.y)) <= .5;
      })).toBe(true);
    }
    const dense = new Map(Array.from({ length: 1000 }, (_, id) => [id, bed] as const));
    const graphic = fakeGraphics();
    drawFairwayTreeDetail(graphic, snapshot(), dense, bed, true);
    expect(vi.mocked(graphic.ellipse).mock.calls.length).toBeLessThan(10);
    expect(vi.mocked(graphic.ellipse).mock.calls.at(-1)).toEqual([0, 0, 6.4, 2]);
  });

  it("drapes a single fairway floor under snapshot trees and frees it when the edit disappears", () => {
    const course = { ...DEFAULT_STATE.course, theme: "parkland" as const, obstacles: [],
      tiles: DEFAULT_STATE.course.tiles.map((): Terrain => "rough") };
    const objects = new FakeContainer(), decals = new FakeContainer();
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container, decals as unknown as PIXI.Container, undefined,
      { getAtlasTexture: fakeTexture, createGraphics: fakeGraphics, createSprite: fakeSprite },
    );
    const tiles = [...course.tiles];
    tiles[9 * course.width + 8] = "fairway";
    const obstacles = [{ x: 8, y: 9, type: "tree" as const }, { x: 9, y: 8, type: "tree" as const }];
    const height = (x: number, y: number) => .25 * (x - 8) ** 2 + .5 * y;
    const frame = snapshot({ course, obstacles, effectiveTiles: tiles, surfaceHeightAt: height });
    const floors = () => (decals.children as PIXI.Mesh[]).filter(item => item.label === "fairway-tree-floor");
    for (const rotation of ISO_ROTATIONS) {
      scene.update?.({ ...frame, rotation, graphicsQuality: rotation === 180 ? "low" : "high" });
      expect(floors()).toHaveLength(1);
      const mesh = floors()[0];
      const texture = mesh.texture;
      const destroy = vi.spyOn(mesh.geometry, "destroy");
      const { positions } = mesh.geometry as PIXI.MeshGeometry;
      for (const { x, y } of obstacles) {
        const p = worldToIso(x + .5, y + .5, height(x + .5, y + .5), rotation);
        const trunk = (objects.children as PIXI.Sprite[]).find(s => s.label === `structure-prop:natural:${x},${y}`);
        expect(trunk?.position).toMatchObject(p);
        expect(positions.some((n, i) => i % 2 === 0 && n === p.x && positions[i + 1] === p.y)).toBe(true);
      }
      expect(scene.legacyHabitatCount()).toBe(0);
      scene.tick({ nowMs: 100, animationsEnabled: true, treeSway: true, focus: null });
      expect(floors()[0]).toBe(mesh);
      scene.update?.({ ...frame, rotation, effectiveTiles: course.tiles });
      expect(floors()).toHaveLength(0);
      expect(texture.destroyed).toBe(true);
      expect(destroy).toHaveBeenCalledTimes(1);
    }
    scene.destroy?.();
    expect(decals.children).toHaveLength(0);
  });

  it("roots the same native shoreline tree on dry ground at every rotation", () => {
    const tree = { x: 8, y: 9, type: "tree" as const, origin: "natural" as const };
    const course = { ...DEFAULT_STATE.course, theme: "parkland" as const, obstacles: [tree],
      tiles: DEFAULT_STATE.course.tiles.map((): Terrain => "rough") };
    course.tiles[9 * course.width + 9] = "water";
    for (const rotation of ISO_ROTATIONS) {
      const objects = new FakeContainer();
      const scene = createNaturalPropsSceneSystem(
        objects as unknown as PIXI.Container, new FakeContainer() as unknown as PIXI.Container, undefined,
        { getAtlasTexture: fakeTexture, createGraphics: fakeGraphics, createSprite: fakeSprite },
      );
      scene.create?.(snapshot({ course, rotation, obstacles: [tree], effectiveTiles: course.tiles, firstFairway: true,
        surfaceHeightAt: (x, y) => x + y }));
      const trunk = (objects.children as PIXI.Sprite[]).find(s => s.label === "structure-prop:natural:8,9");
      expect(trunk?.position).toMatchObject(worldToIso(8.5, 9.5, 18, rotation));
      scene.destroy?.();
    }
  });

  it("projects meadow groups from stable world anchors and releases them on edits and LOD changes", () => {
    const { course } = createNewGame({ mode: "sandbox", theme: "parkland", seed: 424242, courseName: "Meadow", starterWoodland: true });
    const objects = new FakeContainer();
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container, new FakeContainer() as unknown as PIXI.Container, undefined,
      { getAtlasTexture: fakeTexture, createGraphics: fakeGraphics, createSprite: fakeSprite },
    );
    const frame = snapshot({ course, obstacles: course.obstacles, effectiveTiles: course.tiles, holes: course.holes, firstFairway: true });
    const meadow = () => (objects.children as PIXI.Sprite[]).filter(s => s.label.startsWith("meadow:"));
    let ids: string[] | undefined;
    for (const rotation of ISO_ROTATIONS) {
      scene.update?.({ ...frame, rotation });
      const sprites = meadow();
      expect(sprites.length).toBeGreaterThan(0);
      expect(scene.contentCount()).toBeLessThanOrEqual(course.obstacles.length + 160);
      ids ??= sprites.map(s => s.label);
      expect(sprites.map(s => s.label)).toEqual(ids);
      for (const sprite of sprites) {
        const p = isoToWorld(sprite.position.x, sprite.position.y, rotation);
        expect(sprite.label.split(":")[2]).toBe(`${Math.floor(p.x)},${Math.floor(p.y)}`);
        expect(sprite.eventMode).toBe("none");
      }
      scene.tick({ nowMs: 0, animationsEnabled: false, treeSway: false, focus: null, coversEdit: () => true });
      expect(sprites.every(s => s.alpha <= .25)).toBe(true);
    }
    const tiles = [...course.tiles];
    scene.update?.({ ...frame, firstFairway: false });
    expect(meadow().length).toBeGreaterThan(0);
    expect(meadow().length % 5).toBe(0);
    scene.update?.(frame);
    const id = meadow()[0].label;
    const [x, y] = id.split(":")[1].split(",").map(Number);
    tiles[y * course.width + x] = "path";
    scene.update?.({ ...frame, effectiveTiles: tiles });
    expect(meadow().map(s => s.label)).not.toContain(id);
    scene.update?.({ ...frame, graphicsQuality: "low" });
    expect(meadow()).toHaveLength(0);
    scene.destroy?.();
    expect(objects.children).toHaveLength(0);
  });

  it("keeps a planted oak at its preview size and releases the garden when visibility is disabled", () => {
    const objects = new FakeContainer();
    const decals = new FakeContainer();
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container, decals as unknown as PIXI.Container, undefined,
      { getAtlasTexture: fakeTexture, createGraphics: fakeGraphics, createSprite: fakeSprite },
    );
    const course = createParklandVisualReferenceCourse();
    course.obstacles = [{ type: "tree", x: 14, y: 6, origin: "player", plantId: "parkland-oak" }];
    const frame = snapshot({ course, obstacles: course.obstacles, effectiveTiles: course.tiles, holes: course.holes });
    scene.create?.(frame);
    const baseline = objects.children[0] as PIXI.Sprite;
    for (const rotation of ISO_ROTATIONS) {
      scene.update?.({ ...frame, firstFairway: true, rotation });
      const oak = objects.children[0] as PIXI.Sprite;
      expect(oak.width).toBeCloseTo(baseline.width * 1.75);
      expect(oak.eventMode).toBe("none");
      const shadow = decals.children[0] as PIXI.Graphics;
      expect(shadow.position.y).toBeCloseTo(oak.position.y - oak.width / 32);
      expect(shadow.ellipse).toHaveBeenCalledTimes(2);
    }
    scene.update?.({ ...frame, firstFairway: true, showObstacles: false });
    expect(objects.children).toHaveLength(0);
    expect(decals.children).toHaveLength(0);
    scene.destroy?.();
  });

  it("keeps an isolated woodland edge in its rough cells at every rotation", () => {
    const { course } = createNewGame({ mode: "sandbox", theme: "parkland", seed: 424242, courseName: "Woodland" });
    course.obstacles = [{ type: "tree", x: 88, y: 57 }];
    const objects = new FakeContainer();
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container, new FakeContainer() as unknown as PIXI.Container, undefined,
      { getAtlasTexture: fakeTexture, createGraphics: fakeGraphics, createSprite: fakeSprite },
    );
    const input = snapshot({ course, obstacles: course.obstacles, effectiveTiles: course.tiles, holes: course.holes });
    for (const rotation of ISO_ROTATIONS) {
      scene.update?.({ ...input, firstFairway: true, rotation });
      const sprites = objects.children as PIXI.Sprite[];
      const rim = sprites.filter(s => s.label.startsWith("habitat-accent:88,57:"));
      expect(rim).toHaveLength(3);
      for (const sprite of rim) {
        const at = isoToWorld(sprite.position.x, sprite.position.y, rotation);
        expect(sprite.label).toBe(`habitat-accent:88,57:${Math.floor(at.x)},${Math.floor(at.y)}`);
        expect(sprite.eventMode).toBe("none");
      }
      const tree = sprites.filter(s => s.label.startsWith("structure-prop:natural:"));
      expect(tree.map(s => s.label)).toEqual(["structure-prop:natural:88,57"]);
      scene.tick({ nowMs: 0, animationsEnabled: false, treeSway: false, focus: rim[0].position });
      expect(rim[0].alpha).toBe(0.25);
    }
    scene.destroy?.();
    expect(objects.children).toHaveLength(0);
  });

  it("owns and releases the single ground mesh on terrain, visibility and quality changes", () => {
    const { course } = createNewGame({ mode: "sandbox", theme: "parkland", seed: 424242, courseName: "Trees" });
    course.obstacles = [{ type: "tree", x: 88, y: 57 }, { type: "tree", x: 89, y: 57 }];
    const decals = new FakeContainer();
    const scene = createNaturalPropsSceneSystem(
      new FakeContainer() as unknown as PIXI.Container, decals as unknown as PIXI.Container, undefined,
      { getAtlasTexture: fakeTexture, createGraphics: fakeGraphics, createSprite: fakeSprite },
    );
    const frame = snapshot({ course, obstacles: course.obstacles, effectiveTiles: course.tiles, holes: course.holes,
      firstFairway: true });
    const floors = () => (decals.children as PIXI.Mesh[]).filter(item => item.label === "parkland-woodland-floor");
    for (const rotation of ISO_ROTATIONS) {
      scene.update?.({ ...frame, rotation });
      expect(floors()).toHaveLength(1);
      const mesh = floors()[0];
      expect(mesh.eventMode).toBe("none");
      const texture = mesh.texture;
      const destroy = vi.spyOn(mesh.geometry, "destroy");
      const tiles = [...course.tiles];
      tiles[57 * course.width + 88] = "fairway";
      scene.update?.({ ...frame, effectiveTiles: tiles });
      expect(floors()).toHaveLength(0);
      expect(texture.destroyed).toBe(true);
      expect(destroy).toHaveBeenCalledTimes(1);
    }
    scene.update?.({ ...frame, firstFairway: false });
    expect(floors()).toHaveLength(1);
    for (const change of [{ showObstacles: false }, { graphicsQuality: "low" as const }]) {
      scene.update?.({ ...frame, ...change });
      expect(floors()).toHaveLength(0);
    }
    scene.destroy?.();
    expect(decals.children).toHaveLength(0);
  });

  it("borrows one shared crop for spring blossom pockets and leaves the original atlas alive", () => {
    const { course, world } = createNewGame({
      mode: "sandbox", theme: "parkland", seed: 424242, courseName: "Bloom", starterWoodland: true,
    });
    const objects = new FakeContainer();
    const atlas = new PIXI.Texture({ source: new PIXI.BufferImageSource({
      resource: new Uint8Array(128 * 165 * 4), width: 128, height: 165,
    }) });
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container, new FakeContainer() as unknown as PIXI.Container, undefined,
      { getAtlasTexture: () => atlas, createGraphics: fakeGraphics, createSprite: fakeSprite },
    );
    const frame = snapshot({ course, obstacles: course.obstacles, effectiveTiles: course.tiles, holes: course.holes,
      firstFairway: true, seasonalVisualState: seasonalVisualState({ course, world, day: 0 }) });
    scene.create?.(frame);
    const crops = (objects.children as PIXI.Sprite[]).filter(s => s.texture !== atlas);
    expect(crops.length).toBeGreaterThan(15);
    const pockets = new Set(crops.map(s => s.label.split(":")[1]));
    expect(pockets.size).toBeLessThan(crops.length);
    expect(new Set(crops.map(s => s.tint)).size).toBe(2);
    expect(new Set(crops.map(s => s.texture)).size).toBe(1);
    const crop = crops[0].texture;
    expect(crop.source).toBe(atlas.source);
    expect(crop.height).toBeLessThan(atlas.height * 0.7);
    const total = scene.contentCount();
    for (const week of [4, 14, 20, 28]) {
      scene.update?.({ ...frame, seasonalVisualState: seasonalVisualState({ course, world: { ...world, week }, day: 0 }) });
      const blooms = (objects.children as PIXI.Sprite[]).filter(s => s.texture !== atlas);
      if (week === 4) expect(blooms.length).toBeGreaterThan(crops.length);
      else expect(blooms).toHaveLength(0);
      expect(scene.contentCount()).toBe(total);
    }
    scene.destroy?.();
    expect(crop.destroyed).toBe(true);
    expect(atlas.destroyed).toBe(false);
    expect(atlas.source.destroyed).toBe(false);
    atlas.destroy(true);
  });

  it("shares the camera plan only while all scene composition inputs match", () => {
    const input = snapshot();
    const { course } = input;
    const plan = deriveCourseSceneComposition({ course, seed: input.worldSeed });
    const derive = vi.fn(deriveCourseSceneComposition);
    const composition = createSceneCompositionForSync(derive, () => [course, input.worldSeed, plan]);
    const readFromHost = (snapshot: RenderSnapshot) => {
      let result: ReturnType<ReadProjectedSceneComposition> | undefined;
      composition.sync({ sync: (active) => {
        result = composition.read(active);
        return [];
      } }, snapshot);
      return result;
    };
    expect(readFromHost(input)).toBe(plan);
    expect(readFromHost({ ...input, effectiveTiles: [...input.effectiveTiles] })).toBe(plan);
    expect(derive).not.toHaveBeenCalled();

    const effectiveTiles = [...input.effectiveTiles];
    effectiveTiles[0] = effectiveTiles[0] === "water" ? "rough" : "water";
    const changed = [
      { ...input, course: { ...course } },
      { ...input, worldSeed: input.worldSeed + 1 },
      { ...input, effectiveTiles },
      { ...input, obstacles: [] },
      { ...input, holes: [] },
    ];
    for (const snapshot of changed) {
      const result = readFromHost(snapshot);
      expect(result).not.toBe(plan);
      expect(result).toEqual(deriveProjectedSceneComposition(snapshot, deriveCourseSceneComposition));
    }
    expect(derive).toHaveBeenCalledTimes(changed.length);
  });

  it("shares one projected plan with the habitat scene per host update with the same display results", async () => {
    const course = createParklandVisualReferenceCourse();
    const input = snapshot({ course, obstacles: course.obstacles, effectiveTiles: course.tiles, holes: course.holes,
      revisions: { ...snapshot().revisions, habitatField: 1 } });
    const derive = vi.fn(deriveCourseSceneComposition);
    const composition = createSceneCompositionForSync(derive);
    const readComposition = vi.fn(composition.read);
    const texture = fakeTexture();

    const createPair = (readPlan?: ReadProjectedSceneComposition) => {
      const objects = new FakeContainer();
      const decals = new FakeContainer();
      const natural = createNaturalPropsSceneSystem(
        objects as unknown as PIXI.Container,
        decals as unknown as PIXI.Container, undefined, {
          readComposition: readPlan,
          getAtlasTexture: () => texture,
          getHabitatAtlasTexture: () => texture,
          createSprite: fakeSprite,
          createGraphics: fakeGraphics,
          createContainer: fakeHabitatContainer,
        },
      );
      const habitat = createHabitatFieldSceneSystem(decals as unknown as PIXI.Container, {
        readComposition: readPlan,
        loader: {
          load: async (tier, colorMode) => ({
            tier, colorMode, catalog: PARKLAND_HABITAT_CATALOGS[tier],
            manifestHash: PARKLAND_HABITAT_MANIFEST_HASH, frameTexture: () => texture,
          }),
          destroy: vi.fn(),
          residency: () => ["test-atlas"],
        },
        createContainer: fakeHabitatContainer,
        createSprite: (assigned) => {
          const sprite = fakeSprite(assigned);
          sprite.setFromMatrix = (matrix) => { sprite.position.set(matrix.tx, matrix.ty); };
          return sprite;
        },
      });
      return { objects, decals, natural, habitat, host: new SceneSystemHost([natural, habitat]) };
    };
    const shared = createPair(readComposition);
    const original = createPair();
    const readChildren = (children: readonly unknown[]) => (children as Partial<PIXI.Sprite>[]).map((child) => ({
      label: child.label, x: child.position?.x, y: child.position?.y, z: child.zIndex, width: child.width,
    }));
    const readPair = ({ objects, decals, natural, habitat }: ReturnType<typeof createPair>) => ({
      objects: readChildren(objects.children),
      decals: (decals.children as PIXI.Container[]).map((child) => ({ label: child.label, contents: readChildren(child.children ?? []) })),
      natural: natural.contentCount(),
      habitat: habitat.diagnostics(),
    });

    const effectiveTiles = [...input.effectiveTiles];
    effectiveTiles[0] = effectiveTiles[0] === "rough" ? "deep_rough" : "rough";
    const edited: RenderSnapshot = {
      ...input,
      effectiveTiles,
      obstacles: input.obstacles.slice(1),
      holes: input.holes.slice(1),
      worldSeed: input.worldSeed + 1,
      rotation: 90,
      revisions: { ...input.revisions, naturalProps: 2, habitatField: 2 },
    };
    try {
      for (const [index, frame] of [input, edited].entries()) {
        expect(original.host.sync(frame)).toEqual(["naturalProps", "habitatField"]);
        expect(composition.sync(shared.host, frame)).toEqual(["naturalProps", "habitatField"]);
        await Promise.all([shared.habitat.whenSettled(), original.habitat.whenSettled()]);

        expect(readComposition).toHaveBeenCalledTimes((index + 1) * 2);
        expect(readComposition.mock.results[index * 2].value).toBe(readComposition.mock.results[index * 2 + 1].value);
        expect(derive).toHaveBeenCalledTimes(index + 1);
        expect(derive.mock.calls[index][0]).toEqual({
          course: { ...frame.course, tiles: frame.effectiveTiles, holes: frame.holes, obstacles: frame.obstacles },
          seed: frame.worldSeed,
        });
        expect(shared.habitat.diagnostics().renderedCount).toBeGreaterThan(0);
        expect(shared.natural.contentCount()).toBeGreaterThan(0);
        expect(readPair(shared)).toEqual(readPair(original));
      }
      expect(composition.sync(shared.host, edited)).toEqual([]);
      expect(derive).toHaveBeenCalledTimes(2);
    } finally {
      shared.host.dispose();
      original.host.dispose();
    }
  });

  it("releases the shared plan after a failed sync so the same snapshot can retry", () => {
    const derive = vi.fn(deriveCourseSceneComposition);
    const composition = createSceneCompositionForSync(derive);
    const input = snapshot({ revisions: { ...snapshot().revisions, habitatField: 1 } });
    let shouldFail = true;
    const host = new SceneSystemHost([
      { id: "naturalProps", create: (frame) => {
        composition.read(frame);
        if (shouldFail) throw new Error("natural scene build failed");
      } },
      { id: "habitatField", create: (frame) => { composition.read(frame); } },
    ]);

    expect(() => composition.sync(host, input)).toThrow("natural scene build failed");
    expect(derive).toHaveBeenCalledTimes(1);
    expect(composition.read(input)).not.toBe(derive.mock.results[0].value);
    expect(derive).toHaveBeenCalledTimes(2);

    shouldFail = false;
    expect(composition.sync(host, input)).toEqual(["naturalProps", "habitatField"]);
    expect(derive).toHaveBeenCalledTimes(3);
    expect(composition.read(input)).not.toBe(derive.mock.results[2].value);
    expect(derive).toHaveBeenCalledTimes(4);
    host.dispose();
  });

  it("keeps source-tree bijection, anchors, depth and focus fading through every hierarchy rotation", () => {
    const course = createParklandVisualReferenceCourse();
    const before = JSON.stringify(course);
    const plan = deriveCourseSceneComposition({ course, seed: 42 });
    const grove = deriveGrovePresentation(course, plan);
    for (const rotation of ISO_ROTATIONS) {
      const objects = new FakeContainer();
      const decals = new FakeContainer();
      const scene = createNaturalPropsSceneSystem(objects as unknown as PIXI.Container,
        decals as unknown as PIXI.Container, undefined, {
          getAtlasTexture: () => fakeTexture(), createSprite: fakeSprite, createGraphics: fakeGraphics,
        });
      const input = snapshot({ course, obstacles: course.obstacles, effectiveTiles: course.tiles, holes: course.holes, rotation });
      scene.create!({ ...input, graphicsQuality: "low" });
      const baseline = new Map((objects.children as PIXI.Sprite[]).map((sprite) => [sprite.label, {
        x: sprite.position.x, y: sprite.position.y, z: sprite.zIndex, width: sprite.width,
      }]));
      for (const graphicsQuality of ["medium", "high"] as const) {
        scene.update!({ ...input, graphicsQuality });
        const trees = (objects.children as PIXI.Sprite[]).filter((sprite) => sprite.label.startsWith("structure-prop:natural:"));
        expect(trees).toHaveLength(course.obstacles.length);
        expect(new Set(trees.map((sprite) => sprite.label)).size).toBe(course.obstacles.length);
        for (const sprite of trees) {
          const previous = baseline.get(sprite.label)!;
          const key = sprite.label.replace("structure-prop:natural:", "");
          expect({ x: sprite.position.x, y: sprite.position.y, z: sprite.zIndex }).toEqual({ x: previous.x, y: previous.y, z: previous.z });
          expect(sprite.width).toBeCloseTo(previous.width * (grove.trees.get(key) ?? 1));
        }
        const accents = (objects.children as PIXI.Sprite[]).filter((sprite) => sprite.label.startsWith("habitat-accent:"));
        expect(accents).toHaveLength(grove.accents.length);
        expect(accents.every((sprite) => sprite.eventMode === "none")).toBe(true);
        const first = accents[0];
        scene.tick({ nowMs: 0, animationsEnabled: false, treeSway: false, focus: { x: first.position.x, y: first.position.y } });
        expect(first.alpha).toBe(0.25);
        scene.tick({ nowMs: 0, animationsEnabled: false, treeSway: false, focus: null });
        expect(first.alpha).toBe(1);
        // A low foreground shrub can hide the club even when the canopy is clear.
        const behind = isoToWorld(first.position.x, first.position.y - first.height * .4, rotation);
        const live = { nowMs: 100, animationsEnabled: false, treeSway: false, focus: null };
        scene.tick({ ...live, golfers: [{ x: behind.x - .5, y: behind.y - .5, shot: "swing" }] });
        expect(first.alpha).toBeLessThanOrEqual(.25);
        const ahead = isoToWorld(first.position.x, first.position.y + 10, rotation);
        scene.tick({ ...live, golfers: [{ x: ahead.x - .5, y: ahead.y - .5, shot: "swing" }] });
        expect(first.alpha).toBe(1);
        expect(scene.legacyHabitatCount()).toBe(0);
        expect(scene.fallbackTextureCount()).toBe(0);
      }
      scene.destroy!();
      expect(objects.children).toEqual([]);
    }
    expect(JSON.stringify(course)).toBe(before);
  });

  it("keeps grove accents visible through atlas fallback and replaces owned textures on recovery", () => {
    const course = createParklandVisualReferenceCourse();
    const before = JSON.stringify(course);
    const objects = new FakeContainer();
    const ownedFallbacks: PIXI.Texture[] = [];
    const atlasTexture = fakeTexture();
    let atlasReady = false;
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container,
      new FakeContainer() as unknown as PIXI.Container,
      undefined,
      {
        getAtlasTexture: () => atlasReady ? atlasTexture : null,
        createFallbackTexture: () => {
          const texture = fakeTexture();
          ownedFallbacks.push(texture);
          return { texture, owned: true };
        },
        createSprite: fakeSprite,
        createGraphics: fakeGraphics,
      },
    );
    const input = snapshot({
      course,
      obstacles: course.obstacles,
      effectiveTiles: course.tiles,
      holes: course.holes,
      graphicsQuality: "high",
    });

    expect(() => scene.create!(input)).not.toThrow();
    const fallbackAccents = (objects.children as PIXI.Sprite[])
      .filter((sprite) => sprite.label.startsWith("habitat-accent:"))
      .map((sprite) => ({ label: sprite.label, x: sprite.position.x, y: sprite.position.y }));
    expect(fallbackAccents.length).toBeGreaterThan(0);
    expect(scene.fallbackTextureCount()).toBeGreaterThan(0);

    atlasReady = true;
    scene.update!({ ...input, atlasRevision: input.atlasRevision + 1 });
    const atlasAccents = (objects.children as PIXI.Sprite[])
      .filter((sprite) => sprite.label.startsWith("habitat-accent:"))
      .map((sprite) => ({ label: sprite.label, x: sprite.position.x, y: sprite.position.y }));
    expect(atlasAccents).toEqual(fallbackAccents);
    expect(scene.fallbackTextureCount()).toBe(0);
    expect(ownedFallbacks.length).toBeGreaterThan(0);
    expect(ownedFallbacks.every((texture) => vi.mocked(texture.destroy).mock.calls.length === 1)).toBe(true);
    expect(atlasTexture.destroy).not.toHaveBeenCalled();
    expect(JSON.stringify(course)).toBe(before);

    scene.destroy!();
    expect(atlasTexture.destroy).not.toHaveBeenCalled();
  });

  it("groups Parkland wet-bank reeds and stones without entering course surfaces", () => {
    const width = 24;
    const height = 24;
    const tiles: Terrain[] = Array.from({ length: width * height }, () => "rough" as const);
    for (let y = 8; y <= 14; y++) for (let x = 8; x <= 14; x++) tiles[y * width + x] = "water";
    // A maintained route adjacent to the south bank must remain undressed.
    for (let x = 8; x <= 14; x++) tiles[16 * width + x] = "fairway";
    const course = {
      ...DEFAULT_STATE.course,
      width,
      height,
      tiles,
      elevations: Array.from({ length: width * height }, () => 0),
      obstacles: [],
      buildings: [],
      holes: [],
      theme: "parkland" as const,
    };
    const input = { course, tiles, worldSeed: 1202, quality: "high" as const };
    const high = deriveWetShoreComposition(input);
    const medium = deriveWetShoreComposition({ ...input, quality: "medium" });

    expect(high).toEqual(deriveWetShoreComposition(input));
    expect(high).not.toHaveLength(0);
    expect(new Set(high.map((detail) => detail.kind))).toEqual(new Set(["reeds", "shore_stones"]));
    expect(high.every((detail) => tiles[detail.tileY * width + detail.tileX] === "rough")).toBe(true);
    expect(high.every((detail) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const terrain = tiles[(detail.tileY + dy) * width + detail.tileX + dx];
        if (["fairway", "green", "tee", "path", "sand", "waste_area"].includes(terrain)) return false;
      }
      return true;
    })).toBe(true);
    expect([...new Map(high.map((detail) => [detail.massId, detail])).keys()].length).toBeGreaterThan(0);
    expect(medium.map(({ frame: _frame, ...detail }) => detail))
      .toEqual(high.slice(0, medium.length).map(({ frame: _frame, ...detail }) => detail));
    expect(medium.every((detail) => detail.frame.endsWith("_0"))).toBe(true);
    expect(deriveWetShoreComposition({ ...input, quality: "low" })).toEqual([]);
  });

  it("keeps fixed M19 wet-shore detail counts at normal and detail quality", () => {
    const course = createParklandVisualReferenceCourse();
    const high = deriveWetShoreComposition({ course, tiles: course.tiles, worldSeed: 12_160, quality: "high" });
    const medium = deriveWetShoreComposition({ course, tiles: course.tiles, worldSeed: 12_160, quality: "medium" });
    expect({ rendered: medium.length, masses: new Set(medium.map((detail) => detail.massId)).size })
      .toEqual({ rendered: 12, masses: 3 });
    expect({ rendered: high.length, masses: new Set(high.map((detail) => detail.massId)).size })
      .toEqual({ rendered: 12, masses: 3 });
    expect(medium.map(({ frame: _frame, ...detail }) => detail))
      .toEqual(high.slice(0, medium.length).map(({ frame: _frame, ...detail }) => detail));
  });

  it("derives procedural fallback ownership from every registered biome", () => {
    for (const biome of BIOME_KEYS) {
      expect(naturalPropFallbackBiome(`${biome}_tree_registry_probe`)).toBe(biome);
    }
    expect(naturalPropFallbackBiome("unregistered_tree_probe")).toBeNull();
  });

  it("rebuilds and tears down Parkland sprites and shadows without ground pads or shared-texture destruction", () => {
    const objects = new FakeContainer();
    const decals = new FakeContainer();
    const atlasTexture = fakeTexture();
    const sprites: ReturnType<typeof fakeSprite>[] = [];
    const graphics: ReturnType<typeof fakeGraphics>[] = [];
    const counts: number[] = [];
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container,
      decals as unknown as PIXI.Container,
      (count) => counts.push(count),
      {
        getAtlasTexture: () => atlasTexture,
        createSprite: (texture) => {
          const sprite = fakeSprite(texture);
          sprites.push(sprite);
          return sprite;
        },
        createGraphics: () => {
          const item = fakeGraphics();
          graphics.push(item);
          return item;
        },
      },
    );

    scene.create!(snapshot());
    expect(scene.rebuildCount()).toBe(1);
    expect(scene.contentCount()).toBe(1);
    expect(objects.children).toHaveLength(1);
    expect(decals.children).toHaveLength(1);
    expect(scene.legacyHabitatCount()).toBe(0);

    scene.update!(snapshot({ atlasRevision: 2 }));
    expect(scene.rebuildCount()).toBe(2);
    expect(sprites[0].destroy).toHaveBeenCalledTimes(1);
    expect(graphics[0].destroy).toHaveBeenCalledTimes(1);
    expect(atlasTexture.destroy).not.toHaveBeenCalled();
    expect(scene.contentCount()).toBe(1);

    scene.destroy!();
    expect(sprites[1].destroy).toHaveBeenCalledTimes(1);
    expect(atlasTexture.destroy).not.toHaveBeenCalled();
    expect(objects.children).toHaveLength(0);
    expect(decals.children).toHaveLength(0);
    expect(counts).toEqual([0, 1, 0, 1, 0]);
  });

  it("destroys each scene-owned fallback texture on update and final dispose", () => {
    const ownedFallbacks: PIXI.Texture[] = [];
    const scene = createNaturalPropsSceneSystem(
      new FakeContainer() as unknown as PIXI.Container,
      new FakeContainer() as unknown as PIXI.Container,
      undefined,
      {
        getAtlasTexture: () => null,
        createFallbackTexture: () => {
          const texture = fakeTexture();
          ownedFallbacks.push(texture);
          return { texture, owned: true };
        },
        createSprite: fakeSprite,
        createGraphics: fakeGraphics,
      },
    );

    scene.create!(snapshot());
    expect(scene.fallbackTextureCount()).toBe(1);
    scene.update!(snapshot({ atlasRevision: 2 }));
    expect(ownedFallbacks[0].destroy).toHaveBeenCalledWith(true);
    expect(ownedFallbacks[1].destroy).not.toHaveBeenCalled();
    scene.destroy!();
    expect(ownedFallbacks[1].destroy).toHaveBeenCalledWith(true);
  });

  it.each(["medium", "high"] as const)("preserves resident %s tree art and focus visibility after Auto drops to low", (resident) => {
    const texture = { ...fakeTexture(), width: 128, height: 188 } as PIXI.Texture;
    const objects = new FakeContainer();
    const fallback = vi.fn(() => ({ texture: fakeTexture(), owned: true }));
    const atlas = vi.fn((_theme?: unknown, quality?: string) => quality === resident ? texture : null);
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container, new FakeContainer() as unknown as PIXI.Container, undefined,
      { getAtlasTexture: atlas, createFallbackTexture: fallback, createSprite: fakeSprite, createGraphics: fakeGraphics },
    );
    for (const rotation of ISO_ROTATIONS) {
      scene.update!(snapshot({ rotation, graphicsQuality: resident }));
      const before = objects.children[0] as PIXI.Sprite;
      const dimensions = [before.width, before.height, before.position.x, before.position.y, before.zIndex];
      scene.update!(snapshot({ rotation, graphicsQuality: "low", colorVision: "deuteranopia", reducedMotion: true }));
      const tree = objects.children[0] as PIXI.Sprite;
      expect(tree.texture).toBe(texture);
      expect([tree.width, tree.height, tree.position.x, tree.position.y, tree.zIndex]).toEqual(dimensions);
      expect(scene.contentCount()).toBe(1);
      expect(scene.fallbackTextureCount()).toBe(0);
      scene.tick({ nowMs: 1000, animationsEnabled: false, treeSway: false,
        focus: { x: tree.position.x, y: tree.position.y } });
      expect(tree.alpha).toBeLessThanOrEqual(.3);
      expect(tree.skew.x).toBe(0);
      scene.tick({ nowMs: 1100, animationsEnabled: false, treeSway: false, focus: null });
      expect(tree.alpha).toBe(1);
    }
    expect(fallback).not.toHaveBeenCalled();
    scene.destroy!();
    expect(texture.destroy).not.toHaveBeenCalled();
  });

  it("keeps cold low trees on the bounded species fallback when no art is resident", () => {
    const atlas = vi.fn(() => null);
    const fallback = vi.fn(() => ({ texture: fakeTexture(), owned: true }));
    const scene = createNaturalPropsSceneSystem(
      new FakeContainer() as unknown as PIXI.Container, new FakeContainer() as unknown as PIXI.Container, undefined,
      { getAtlasTexture: atlas, createFallbackTexture: fallback, createSprite: fakeSprite, createGraphics: fakeGraphics },
    );
    scene.create!(snapshot({ graphicsQuality: "low" }));
    expect(atlas.mock.calls.map(call => (call as unknown[])[1])).toEqual(["low", "medium", "high"]);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(scene.contentCount()).toBe(1);
    expect(scene.fallbackTextureCount()).toBe(1);
    scene.destroy!();
  });

  it("keeps sway and tall-prop occlusion metadata inside the scene runtime", () => {
    const sprites: ReturnType<typeof fakeSprite>[] = [];
    const scene = createNaturalPropsSceneSystem(
      new FakeContainer() as unknown as PIXI.Container,
      new FakeContainer() as unknown as PIXI.Container,
      undefined,
      {
        getAtlasTexture: () => fakeTexture(),
        createSprite: (texture) => {
          const sprite = fakeSprite(texture);
          sprites.push(sprite);
          return sprite;
        },
        createGraphics: fakeGraphics,
      },
    );
    scene.create!(snapshot());
    const sprite = sprites[0];

    scene.tick({
      nowMs: 1_000,
      animationsEnabled: true,
      treeSway: true,
      focus: { x: sprite.position.x, y: sprite.position.y },
    });
    expect(sprite.skew.x).not.toBe(0);
    expect(sprite.alpha).toBeLessThan(1);

    scene.tick({ nowMs: 1_500, animationsEnabled: false, treeSway: false,
      focus: null, coversEdit: () => true });
    expect(sprite.alpha).toBe(.18);

    scene.tick({
      nowMs: 2_000,
      animationsEnabled: false,
      treeSway: false,
      focus: null,
    });
    expect(sprite.skew.x).toBe(0);
    expect(sprite.alpha).toBe(1);
  });

  it("reveals only foreground trees for live golfers and restores seasonal alpha without rebuilding", () => {
    for (const rotation of ISO_ROTATIONS) {
      const objects = new FakeContainer();
      const scene = createNaturalPropsSceneSystem(
        objects as unknown as PIXI.Container, new FakeContainer() as unknown as PIXI.Container, undefined,
        { getAtlasTexture: () => ({ width: 64, height: 128 } as PIXI.Texture), createSprite: fakeSprite, createGraphics: fakeGraphics },
      );
      scene.create!(snapshot({ rotation, seasonalVisualState: seasonalVisualState({ course: snapshot().course, world: { ...DEFAULT_STATE.world, week: 48 }, day: 0 }) }));
      const sprite = objects.children[0] as PIXI.Sprite;
      const baseAlpha = sprite.alpha;
      expect(baseAlpha).toBeLessThan(1);
      const point = isoToWorld(sprite.position.x, sprite.position.y - sprite.height * .6, rotation);
      const golfers = [{ x: point.x - .5, y: point.y - .5 }];
      const tick = { nowMs: 0, animationsEnabled: false, treeSway: false, focus: null, golfers };
      const rebuilds = scene.rebuildCount();
      scene.tick(tick);
      expect(sprite.alpha).toBeLessThan(baseAlpha);
      expect(sprite.alpha).toBeLessThanOrEqual(.3);
      scene.tick({ ...tick, coversEdit: () => true });
      expect(sprite.alpha).toBeLessThanOrEqual(.18);
      scene.tick({ ...tick, golfers: [] });
      expect(sprite.alpha).toBe(baseAlpha);
      const front = isoToWorld(sprite.position.x, sprite.position.y, rotation);
      scene.tick({ ...tick, focus: { x: sprite.position.x, y: sprite.position.y - sprite.height * .6 },
        golfers: [{ x: front.x - .5, y: front.y - .5 }] });
      expect(sprite.alpha).toBe(baseAlpha);
      expect(scene.rebuildCount()).toBe(rebuilds);
      scene.destroy!();
    }
  });

  it("reveals stacked crowns immediately and eases restoration while retaining edit and motion preferences", () => {
    for (const reducedMotion of [false, true]) {
      const objects = new FakeContainer();
      const scene = createNaturalPropsSceneSystem(
        objects as unknown as PIXI.Container, new FakeContainer() as unknown as PIXI.Container, undefined,
        { getAtlasTexture: () => ({ width: 64, height: 128 } as PIXI.Texture), createSprite: fakeSprite, createGraphics: fakeGraphics },
      );
      const course = { ...snapshot().course, obstacles: [
        { x: 8, y: 9, type: "tree" as const }, { x: 8, y: 10, type: "tree" as const },
      ] };
      scene.create!(snapshot({ course, obstacles: course.obstacles, reducedMotion }));
      const trees = (objects.children as PIXI.Sprite[]).filter(sprite => sprite.label.startsWith("structure-prop:natural:"));
      const source = trees[0];
      // Share one canopy contact, retaining distinct depth ownership.
      trees[1].position.set(source.position.x, source.position.y);
      trees[1].width = source.width; trees[1].height = source.height;
      trees[1].zIndex = source.zIndex + 1;
      const point = isoToWorld(source.position.x, source.position.y - source.height * .6);
      const golfers = [{ x: point.x - .5, y: point.y - .5 }];
      const tick = { nowMs: 1000, animationsEnabled: true, treeSway: false, focus: null, golfers };
      scene.tick(tick);
      expect(trees.map(tree => tree.alpha)).toEqual([.14, .14]);
      scene.tick({ ...tick, nowMs: 1080, golfers: [] });
      if (reducedMotion) expect(trees.map(tree => tree.alpha)).toEqual([1, 1]);
      else for (const tree of trees) expect(tree.alpha).toBeCloseTo(.785);
      scene.tick({ ...tick, nowMs: 1090, golfers: [], coversEdit: () => true });
      expect(trees.map(tree => tree.alpha)).toEqual([.18, .18]);
      scene.tick({ ...tick, nowMs: 1160, golfers: [] });
      expect(trees.map(tree => tree.alpha)).toEqual([1, 1]);
      scene.tick({ ...tick, nowMs: 1200 });
      scene.tick({ ...tick, nowMs: 1210, animationsEnabled: false, golfers: [] });
      expect(trees.map(tree => tree.alpha)).toEqual([1, 1]);
      scene.destroy!();
    }
  });

  it("creates no display objects when natural obstacles are hidden", () => {
    const objects = new FakeContainer();
    const decals = new FakeContainer();
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container,
      decals as unknown as PIXI.Container,
      undefined,
      {
        getAtlasTexture: () => fakeTexture(),
        createSprite: fakeSprite,
        createGraphics: fakeGraphics,
      },
    );

    scene.create!(snapshot({ showObstacles: false }));
    expect(scene.contentCount()).toBe(0);
    expect(objects.children).toHaveLength(0);
    expect(decals.children).toHaveLength(0);
  });

  it("suppresses every legacy Parkland habitat owner while retaining obstacle canopies and shadows", () => {
    const objects = new FakeContainer();
    const decals = new FakeContainer();
    const detailTexture = fakeTexture();
    const trees = [
      { x: 6, y: 6, type: "tree" as const },
      { x: 9, y: 6, type: "tree" as const },
      { x: 7, y: 9, type: "tree" as const },
    ];
    const course = {
      ...DEFAULT_STATE.course,
      width: 16,
      height: 16,
      tiles: Array.from({ length: 16 * 16 }, () => "rough" as const),
      elevations: Array.from({ length: 16 * 16 }, () => 0),
      obstacles: trees,
      buildings: [],
      holes: [],
      theme: "parkland" as const,
    };
    const detailTextures = vi.fn(() => detailTexture);
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container,
      decals as unknown as PIXI.Container,
      undefined,
      {
        getAtlasTexture: () => fakeTexture(),
        getHabitatAtlasTexture: detailTextures,
        createSprite: fakeSprite,
        createGraphics: fakeGraphics,
        createContainer: fakeHabitatContainer,
      },
    );

    scene.create!(snapshot({
      course,
      obstacles: trees,
      effectiveTiles: course.tiles,
      graphicsQuality: "high",
    }));
    const treeSprites = objects.children.filter((child) => (child as PIXI.Sprite).label?.startsWith("structure-prop:natural:"));
    const accentSprites = objects.children.filter((child) => (child as PIXI.Sprite).label?.startsWith("habitat-accent:"));
    expect(treeSprites).toHaveLength(3);
    const rocks = objects.children.filter(child => (child as PIXI.Sprite).label?.startsWith("meadow:"));
    expect(rocks.length % 5).toBe(0);
    expect(scene.contentCount()).toBe(treeSprites.length + accentSprites.length + rocks.length);
    expect(scene.habitatDetailCount()).toBe(0);
    expect(scene.legacyHabitatCount()).toBe(0);
    expect(detailTextures).not.toHaveBeenCalled();
    expect(decals.children.some((child) =>
      (child as { label?: string }).label?.startsWith("habitat-mass:"),
    )).toBe(false);
    expect(habitatMassBeds(decals.children)).toEqual([]);
    expect(scene.habitatMassDiagnostics()).toEqual([]);
    const floors = decals.children.filter(item => (item as PIXI.Mesh).label === "parkland-woodland-floor");
    expect(floors).toHaveLength(1);
    expect(decals.children.filter(item => !floors.includes(item))).toHaveLength(3);

    const firstPlan = habitatMemberSprites(decals.children);
    scene.update!(snapshot({
      course,
      obstacles: trees,
      effectiveTiles: course.tiles,
      graphicsQuality: "high",
      rotation: 180,
      atlasRevision: 2,
    }));
    expect(habitatMemberSprites(decals.children)).toEqual(firstPlan);

    scene.update!(snapshot({
      course,
      obstacles: trees,
      effectiveTiles: course.tiles,
      graphicsQuality: "low",
      atlasRevision: 3,
    }));
    expect(scene.habitatDetailCount()).toBe(0);
    expect(scene.legacyHabitatCount()).toBe(0);
    expect(habitatMassBeds(decals.children)).toHaveLength(0);
    expect(decals.children.some((child) =>
      (child as { label?: string }).label?.startsWith("habitat-mass:"),
    )).toBe(false);
    expect(habitatMemberSprites(decals.children)).toEqual([]);
  });

  it("preserves legacy per-tree habitat presentation outside Parkland", () => {
    const objects = new FakeContainer();
    const decals = new FakeContainer();
    const course = {
      ...DEFAULT_STATE.course,
      theme: "links" as const,
      obstacles: [{ x: 8, y: 9, type: "tree" as const }],
    };
    const scene = createNaturalPropsSceneSystem(
      objects as unknown as PIXI.Container,
      decals as unknown as PIXI.Container,
      undefined,
      {
        getAtlasTexture: () => fakeTexture(),
        createSprite: fakeSprite,
        createGraphics: fakeGraphics,
      },
    );

    scene.create!(snapshot({ course, obstacles: course.obstacles, effectiveTiles: course.tiles }));
    expect(scene.contentCount()).toBe(1);
    expect(scene.legacyHabitatCount()).toBeGreaterThan(0);
    expect(decals.children).toHaveLength(3);
    expect(decals.children).toContainEqual(expect.objectContaining({ label: "native-plant-floor" }));
    scene.destroy?.();
    expect(decals.children).toHaveLength(0);
  });

  it("uses one rotation-invariant compositor per compact M19 mass without leaving member cells", () => {
    const course = createParklandVisualReferenceCourse();
    const medium = deriveHabitatComposition({ course, worldSeed: 12_160, quality: "medium" });
    const high = deriveHabitatComposition({ course, worldSeed: 12_160, quality: "high" });
    const low = deriveHabitatComposition({ course, worldSeed: 12_160, quality: "low" });
    const compact = (plans: ReturnType<typeof deriveHabitatMassPlans>) => plans.filter((plan) => plan.memberCount >= 3);
    const mediumPlans = deriveHabitatMassPlans(medium);
    const highPlans = deriveHabitatMassPlans(high);

    expect({ members: medium.length, compactMasses: compact(mediumPlans).length })
      .toEqual({ members: 84, compactMasses: 22 });
    expect({ members: high.length, compactMasses: compact(highPlans).length })
      .toEqual({ members: 136, compactMasses: 35 });
    expect(deriveHabitatMassPlans(low)).toEqual([]);
    expect(deriveHabitatMassPlans(medium)).toEqual(mediumPlans);
    expect(mediumPlans.reduce((total, plan) => total + plan.bedLobeCount, 0)).toBe(168);
    expect(highPlans.reduce((total, plan) => total + plan.bedLobeCount, 0)).toBe(272);
    for (const plan of [...compact(mediumPlans), ...compact(highPlans)]) {
      expect(plan.retainedMemberCount).toBeGreaterThanOrEqual(3);
      expect(plan.bedLayerCount).toBe(2);
      expect(plan.bedLobeCount).toBe(plan.memberCount * 2);
      expect(plan.order).toHaveLength(plan.memberCount);
      for (const member of plan.members) {
        expect(member.worldX).toBeGreaterThanOrEqual(member.tileX + 0.34);
        expect(member.worldX).toBeLessThanOrEqual(member.tileX + 0.66);
        expect(member.worldY).toBeGreaterThanOrEqual(member.tileY + 0.34);
        expect(member.worldY).toBeLessThanOrEqual(member.tileY + 0.66);
      }
      const reached = new Set([0]);
      while (reached.size < plan.members.length) {
        const before = reached.size;
        for (const index of [...reached]) for (let candidate = 0; candidate < plan.members.length; candidate++) {
          const left = plan.members[index];
          const right = plan.members[candidate];
          if (Math.abs(left.tileX - right.tileX) <= 1 && Math.abs(left.tileY - right.tileY) <= 1) reached.add(candidate);
        }
        if (reached.size === before) break;
      }
      expect(reached.size).toBe(plan.members.length);
    }
  });
});

it("roots named plantings through turns, sheds oak leaves in autumn and respects motion and surface edits", () => {
  const { course, world } = createNewGame({ seed: 424242, theme: "parkland", mode: "sandbox", courseName: "Oak and pine" });
  course.obstacles = [
    { type: "tree", origin: "player", plantId: "parkland-oak", x: 67, y: 55 },
    { type: "tree", origin: "player", plantId: "parkland-white-pine", x: 72, y: 55 },
  ];
  for (let x = 65; x <= 74; x++) for (let y = 54; y <= 56; y++) course.tiles[y * course.width + x] = "rough";
  const objects = new FakeContainer(), decals = new FakeContainer();
  const scene = createNaturalPropsSceneSystem(
    objects as unknown as PIXI.Container, decals as unknown as PIXI.Container, undefined,
    { getAtlasTexture: fakeTexture, createGraphics: fakeGraphics, createSprite: fakeSprite },
  );
  const frame = snapshot({ course, holes: course.holes, obstacles: course.obstacles, effectiveTiles: course.tiles, surfaceHeightAt: () => 0,
    seasonalVisualState: seasonalVisualState({ course, world: { ...world, week: 20 }, day: 0 }) });
  const leaves = () => (objects.children as PIXI.Graphics[]).filter(g => g.label === "oak-leaf");
  for (const rotation of ISO_ROTATIONS) {
    scene.update!({ ...frame, rotation });
    expect(leaves()).toHaveLength(1);
    const oak = objects.children[0] as PIXI.Sprite;
    const center = worldToIso(67.5, 55.5, 0, rotation);
    expect([oak.position.x, oak.position.y]).toEqual([center.x, center.y]);
    const [oakBase, pineBase] = decals.children as PIXI.Graphics[];
    expect(vi.mocked(oakBase.ellipse).mock.calls.length).toBeGreaterThan(vi.mocked(pineBase.ellipse).mock.calls.length);
    scene.tick({ nowMs: 2000, animationsEnabled: false, treeSway: true, focus: null });
    expect(leaves()[0].visible).toBe(false);
  }
  const leaf = leaves()[0];
  scene.update!({ ...frame, reducedMotion: true });
  expect(leaf.destroy).toHaveBeenCalledOnce();
  expect(leaves()).toHaveLength(0);
  scene.update!({ ...frame, effectiveTiles: course.tiles.map(() => "sand") });
  expect(leaves()).toHaveLength(0);
  scene.destroy!();
  expect(objects.children).toHaveLength(0);
});

it.each(["links", "desert"] as const)("anchors %s foliage and its contact shadow to the same elevated point", theme => {
  const objects = new FakeContainer(), decals = new FakeContainer();
  const scene = createNaturalPropsSceneSystem(objects as unknown as PIXI.Container, decals as unknown as PIXI.Container,
    undefined, { getAtlasTexture: fakeTexture, createGraphics: fakeGraphics, createSprite: fakeSprite });
  const obstacles = [{ type:"tree" as const, x:8, y:9, origin:"natural" as const }];
  const course = { ...DEFAULT_STATE.course, theme, obstacles };
  for (const rotation of ISO_ROTATIONS) {
    const input = snapshot({ course, rotation, obstacles, effectiveTiles:course.tiles, surfaceHeightAt:(x,y)=>x+y });
    scene.update!(input);
    const at = worldToIso(8.5,9.5,18,rotation);
    const tree = objects.children[0] as PIXI.Sprite;
    expect(tree.position).toMatchObject(at);
    expect((decals.children.at(-1) as PIXI.Graphics).position).toMatchObject(at);
    expect(tree.anchor.y).toBeLessThan(1);
    scene.tick({ nowMs:425, animationsEnabled:false, treeSway:true, focus:null });
    expect(tree.skew.x).toBe(0);
  }
  scene.destroy?.();
  expect(objects.children).toHaveLength(0);
  expect(decals.children).toHaveLength(0);
});
