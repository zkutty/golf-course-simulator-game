import { describe, expect, it, vi } from "vitest";
import * as PIXI from "pixi.js";
import type { RenderSnapshot } from "../RenderSnapshot";
import { createTerrainWaterSceneSystem } from "./terrainWaterScene";

function layers() {
  return {
    surround: new PIXI.Container(),
    terrain: new PIXI.Container(),
    smoothSurfaces: new PIXI.Container(),
    estateSeam: new PIXI.Container(),
  };
}

function snapshot(revision: number): RenderSnapshot {
  return { revisions: { terrainWater: revision } } as unknown as RenderSnapshot;
}

describe("TerrainWaterSceneSystem", () => {
  it("does not destroy borrowed atlas textures and destroys generated textures exactly once", () => {
    const scene = createTerrainWaterSceneSystem(layers());
    const generated = { destroyed: false, calls: 0, destroy() { this.destroyed = true; this.calls++; } };
    const borrowed = { destroyed: false, calls: 0, destroy() { this.destroyed = true; this.calls++; } };
    scene.ownGeneratedTexture(generated as unknown as PIXI.Texture);
    scene.borrowTexture(borrowed as unknown as PIXI.Texture);
    scene.destroy();
    scene.destroy();
    expect(generated.calls).toBe(1);
    expect(borrowed.calls).toBe(0);
  });

  it("runs all render phases only when the hosted revision changes", () => {
    const scene = createTerrainWaterSceneSystem(layers());
    const calls: string[] = [];
    scene.setRenderer("surround", () => { calls.push("surround"); });
    scene.setRenderer("terrain", () => { calls.push("terrain"); scene.markChunkRebuild(); });
    scene.setRenderer("connected", () => { calls.push("connected"); });
    scene.create(snapshot(3));
    scene.update(snapshot(3));
    expect(calls).toEqual(["surround", "terrain", "connected"]);
    expect(scene.diagnostics()).toMatchObject({
      revision: 3,
      surroundRebuilds: 1,
      chunkRebuilds: 1,
      connectedRebuilds: 1,
    });
    scene.update(snapshot(4));
    expect(calls).toHaveLength(6);
    scene.destroy();
  });

  it("updates cover only at tier changes, viewport crossings or chunk replacement", () => {
    const scene = createTerrainWaterSceneSystem(layers());
    const cover = new PIXI.Container();
    const writes = vi.spyOn(cover, "visible", "set");
    const chunk = { container: new PIXI.Container(), minX: -10, minY: -10, maxX: 10, maxY: 10,
      waterSprites: [], foamSprites: [], groundCoverSprites: [{ display: cover, tier: 1 as const }] };
    scene.chunks = [chunk];
    const view = { rotation: 0, pivotX: 0, pivotY: 0, scale: 1, screenWidth: 100, screenHeight: 100,
      graphicsQuality: "high" as const, resolutionScale: 1 };
    scene.cull(view);
    scene.cull({ ...view, pivotX: 3 });
    expect(writes).toHaveBeenCalledOnce();
    scene.cull({ ...view, pivotX: 500 });
    expect(cover.visible).toBe(false);
    scene.cull(view);
    expect(cover.visible).toBe(true);
    scene.cull({ ...view, graphicsQuality: "low" });
    expect(cover.visible).toBe(false);
    const replacement = new PIXI.Container();
    chunk.groundCoverSprites = [{ display: replacement, tier: 1 }];
    scene.cull({ ...view, graphicsQuality: "low" });
    expect(replacement.visible).toBe(false);
    scene.destroy();
  });

  it("builds replacement chunks once before exposure and uses edits made while hidden", () => {
    const scene = createTerrainWaterSceneSystem(layers());
    scene.chunks = [0, 500, 900].map((x) => ({
      container: new PIXI.Container(), minX: x, maxX: x + 10, minY: 0, maxY: 10,
      waterSprites: [], foamSprites: [], groundCoverSprites: [],
    }));
    const viewport = {
      rotation: 0, pivotX: 0, pivotY: 0, scale: 1, screenWidth: 100, screenHeight: 100,
      graphicsQuality: "low" as const, resolutionScale: 1,
    };
    const first = vi.fn();
    scene.setChunkBuilder(first);
    scene.resetPendingChunks(scene.chunks);
    expect(scene.cull(viewport)).toBe(1);
    scene.cull(viewport);
    expect(first).toHaveBeenCalledExactlyOnceWith(scene.chunks[0], 0);
    const cover = new PIXI.Container();
    const afterEdit = vi.fn((chunk: typeof scene.chunks[number], index: number) => {
      expect(chunk.container.visible).toBe(false);
      if (index === 1) chunk.groundCoverSprites.push({ display: cover, tier: 1 });
    });
    scene.setChunkBuilder(afterEdit);
    scene.cull({ ...viewport, pivotX: 500 });
    expect(afterEdit).toHaveBeenCalledExactlyOnceWith(scene.chunks[1], 1);
    expect(cover.visible).toBe(false);
    expect(scene.isChunkPending(scene.chunks[2])).toBe(true);
    expect(scene.cull({ ...viewport, rotation: 1 })).toBe(3);
    expect(afterEdit).toHaveBeenCalledTimes(2);
    expect(scene.isChunkPending(scene.chunks[2])).toBe(false);
    scene.resetPendingChunks(scene.chunks);
    scene.resetPendingChunks();
    scene.cull(viewport);
    expect(afterEdit).toHaveBeenCalledTimes(2);
    scene.destroy();
  });

  it("culls chunks and ground cover without rebuilding scene resources", () => {
    const scene = createTerrainWaterSceneSystem(layers());
    const visible = new PIXI.Container();
    const hidden = new PIXI.Container();
    const visibleCover = new PIXI.Container();
    const hiddenCover = new PIXI.Container();
    scene.chunks = [
      { container: visible, minX: -10, minY: -10, maxX: 10, maxY: 10, waterSprites: [], foamSprites: [], groundCoverSprites: [{ display: visibleCover, tier: 1 }] },
      { container: hidden, minX: 500, minY: 500, maxX: 600, maxY: 600, waterSprites: [], foamSprites: [], groundCoverSprites: [{ display: hiddenCover, tier: 1 }] },
    ];
    expect(scene.cull({
      rotation: 0,
      pivotX: 0,
      pivotY: 0,
      scale: 1,
      screenWidth: 100,
      screenHeight: 100,
      graphicsQuality: "high",
      resolutionScale: 1,
    })).toBe(1);
    expect(visible.visible).toBe(true);
    expect(visibleCover.visible).toBe(true);
    expect(hidden.visible).toBe(false);
    expect(hiddenCover.visible).toBe(false);
    expect(scene.diagnostics().chunkRebuilds).toBe(0);
    scene.destroy();
  });
});


describe("terrain/water Graphics ownership", () => {
  it("releases populated owned contexts once while a borrowed-context peer stays usable", () => {
    const ownedLayers = layers();
    const scene = createTerrainWaterSceneSystem(ownedLayers);
    const holder = ownedLayers.smoothSurfaces.addChild(new PIXI.Container());
    const graphics = holder.addChild(new PIXI.Graphics().rect(0, 0, 20, 30).fill(0x123456));
    const context = graphics.context;
    const contextDestroy = vi.spyOn(context, "destroy");
    const shared = new PIXI.GraphicsContext().circle(5, 5, 4).fill(0xabcdef);
    holder.addChild(new PIXI.Graphics({ context: shared }));
    const peer = new PIXI.Graphics({ context: shared });
    const sharedDestroy = vi.spyOn(shared, "destroy");
    try {
      expect(context.instructions.length).toBeGreaterThan(0);
      scene.destroy();
      scene.destroy();
      expect(context.instructions).toBeNull();
      expect(contextDestroy).toHaveBeenCalledExactlyOnceWith(undefined);
      expect(sharedDestroy).not.toHaveBeenCalled();
      expect(shared.instructions.length).toBeGreaterThan(0);
      expect(peer.containsPoint(new PIXI.Point(5, 5))).toBe(true);
      peer.rect(10, 10, 2, 3).fill(0xff0000);
      expect(peer.getBounds().width).toBeGreaterThan(8);
      expect(ownedLayers.smoothSurfaces.children).toEqual([]);
    } finally {
      peer.destroy();
      shared.destroy();
      if (contextDestroy.mock.calls.length === 0) context.destroy();
    }
  });
});
