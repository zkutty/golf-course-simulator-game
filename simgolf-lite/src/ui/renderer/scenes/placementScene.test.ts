import { Container, Sprite, Texture } from "pixi.js";
import { expect, it, vi } from "vitest";
import { DEFAULT_STATE } from "../../../game/gameState";
import { TILE_W, tileCenterIso } from "../../../game/render/iso";
import { naturalPropScale } from "../../../game/render/naturalProps";
import type { PlacementTool } from "../../../game/render/placementFeedback";
import * as nativeFoliage from "./nativeFoliage";
import { createPlacementScene } from "./placementScene";
import { importedPlantArt } from "./plantingArt";

it("previews the imported species at the installed width and trunk, including mirrored ornaments", () => {
  const get = vi.fn(() => Texture.WHITE);
  const cache = vi.spyOn(nativeFoliage, "fallbackFoliage").mockReturnValue({ get, destroy: vi.fn() });
  const fx = new Container();
  const scene = createPlacementScene({ fx, terrainDecals: new Container(), screenOverlay: new Container() });
  try {
    const course = { ...DEFAULT_STATE.course, theme: "desert" as const, obstacles: [], decorations: [] };
    const tile = { x: 8, y: 9 };
    const seed = 42;
    const preview = (tool: PlacementTool) => {
      scene.tick({
        course, effectiveTiles: course.tiles, graphicsQuality: "high", rotation: 0,
        surfaceHeightAt: () => 2, worldPointToScreen: () => tile,
        wizardStep: "TEE", holes: [], activeHoleIndex: 0, draftTee: null,
        editorMode: tool.kind === "decor" ? "DECOR" : "OBSTACLE",
        terrainStrokePreview: null, colorVision: "standard",
        selectedBuildingType: "snack_bar", decorationAction: "place",
        placement: { tool, seed, reputation: 100, cash: 1e6, multiplier: 1 },
      }, tile, true);
      const sprite = fx.children[0].children.find(child => child instanceof Sprite)!;
      expect(sprite.visible).toBe(true);
      expect(sprite.texture).toBe(Texture.WHITE);
      expect(sprite.position).toMatchObject(tileCenterIso(tile.x, tile.y, 2, 0));
      return sprite;
    };
    const item = { type: "tree", plantId: "links-hawthorn", origin: "player" } as const;
    const tree = preview({ kind: "nature", free: false, item });
    const species = importedPlantArt("desert", item)!;
    expect(get).toHaveBeenLastCalledWith("links_tree_hawthorn");
    expect(tree.anchor).toMatchObject({ x: .32, y: .94 });
    expect(tree.width).toBeCloseTo(.72 * TILE_W * naturalPropScale(species, seed, { ...item, ...tile }) * 2.08);
    const ornament = preview({ kind: "decor", free: false, item: {
      kind: "ornamental_feature", plantId: "links-windbreak", rotation: 1,
    } });
    expect(get).toHaveBeenLastCalledWith("links_tree_wind_pine");
    expect(ornament.anchor).toMatchObject({ x: .1, y: .96 });
    expect(ornament.scale.x).toBeLessThan(0);
  } finally {
    cache.mockRestore();
    scene.destroy();
  }
});
