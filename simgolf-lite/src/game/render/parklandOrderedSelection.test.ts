import { afterEach, describe, expect, test, vi } from "vitest";
import {
  Buffer, Container, GlBackBufferSystem, GlRenderTargetSystem, Mesh, MeshGeometry,
  RenderGroupSystem, SystemRunner, Texture, WebGLRenderer,
} from "pixi.js";
import type { Application } from "pixi.js";
import { buildParklandComposableMeshGeometry } from "./parklandComposable";
import { observeParklandOrderedSelection, orderedRangeOutside } from "./parklandOrderedSelection";
import type { OrderedRange, ParklandOrderedRelief } from "./parklandOrderedSelection";

const projection = { width: 256, height: 256, scale: 1, tx: 0, ty: 0 };
const box = (minX: number, maxX: number, minY = 20, maxY = 30): OrderedRange => ({
  start: 0, end: 6, minX, maxX, minY, maxY,
});

describe("conditional packed clip envelope", () => {
  test("keeps strict boundaries, straddlers, and values inside the error envelope", () => {
    expect(orderedRangeOutside(projection, box(288, 310))).toBe(false);
    expect(orderedRangeOutside(projection, box(287, 400))).toBe(false);
    expect(orderedRangeOutside(projection, box(Math.fround(288.00006), 310))).toBe(false);
    expect(orderedRangeOutside(projection, box(288.25, 310))).toBe(true);
    expect(orderedRangeOutside(projection, box(-41, -32))).toBe(false);
    expect(orderedRangeOutside(projection, box(-41, -32.25))).toBe(true);
    expect(orderedRangeOutside(projection, box(20, 30, 288.25, 310))).toBe(true);
  });

  test("accepts only finite supported domains, even when the other axis excludes", () => {
    expect(orderedRangeOutside(projection, box(330, 340, Number.NaN))).toBeNull();
    expect(orderedRangeOutside(projection, box(340, 330))).toBeNull();
    expect(orderedRangeOutside(projection, box(330, 32769))).toBeNull();
    for (const change of [{ scale: -1 }, { scale: 0 }, { scale: 4.01 }, { tx: 65537 }, { width: 255 }, { height: 8193 }]) {
      expect(orderedRangeOutside({ ...projection, ...change }, box(330, 340))).toBeNull();
    }
    expect(orderedRangeOutside({ ...projection, scale: 4, tx: -65536 }, box(16384, 16384))).toBe(false);
  });

  test("excluded Float32 corners remain beyond clip for reordered and fused affine chains", () => {
    const f = Math.fround;
    for (const quadrant of [0, 1, 2, 3]) {
      const turn = (x: number, y: number): [number, number] => [
        x * [1, 0, -1, 0][quadrant] - y * [0, 1, 0, -1][quadrant],
        x * [0, 1, 0, -1][quadrant] + y * [1, 0, -1, 0][quadrant],
      ];
      for (const anchor of [20, 80, 1024, 16215, 32760]) {
        const [x, y] = turn(f(anchor), f(20.125));
        const range = box(x, f(x + 0.25), y, f(y + 0.125));
        for (const scale of [1 / 256, 0.27087962962962964, 4]) {
          const current = { width: 8192, height: 256, scale, tx: -65536, ty: 33.325 };
          const outside = orderedRangeOutside(current, range);
          expect(outside).not.toBeNull();
          if (!outside) continue;
          const chains = (lo: number, hi: number, span: number, translation: number, sign: number) => {
            const p = f(sign * (1 / span * 2)), s = f(scale), t = f(translation), q = -sign;
            return [lo, hi].flatMap((v) => [
              f(f(p * f(f(s * v) + t)) + q),
              f(f(f(p * s) * v) + f(f(p * t) + q)),
              f(p * f(s * v + t) + q),
              f(f(p * s) * v + f(p * t + q)),
            ]);
          };
          const xs = chains(range.minX, range.maxX, current.width, current.tx, 1);
          const ys = chains(range.minY, range.maxY, current.height, current.ty, -1);
          expect([xs, ys].some((values) => values.every((v) => v < -1) || values.every((v) => v > 1))).toBe(true);
        }
      }
    }
  });
});

function scene(options: { outsideLast?: boolean; unqualifiedFormat?: boolean; capacityFixture?: boolean; boundaryFixture?: boolean } = {}) {
  const stage = new Container();
  const world = stage.addChild(new Container());
  const layer = world.addChild(new Container());
  stage.enableRenderGroup();
  const pre = new SystemRunner("prerender");
  const ctx = new SystemRunner("contextChange");
  const start = new SystemRunner("renderStart");
  const render = new SystemRunner("render");
  const backBuffer = Object.assign(Object.create(GlBackBufferSystem.prototype), { useBackBuffer: false });
  const renderTarget = Object.create(GlRenderTargetSystem.prototype);
  const renderGroup = Object.create(RenderGroupSystem.prototype);
  start.add(backBuffer).add(renderTarget);
  render.add(renderGroup);
  const document = {};
  vi.stubGlobal("document", document);
  const canvas = { ownerDocument: document, isConnected: true, width: 256, height: 256 };
  const source = { pixelWidth: 256, pixelHeight: 256, resolution: 1 };
  const target = { isRoot: true, colorTexture: source };
  const context = { webGLVersion: 2, isLost: false };
  const renderer = Object.create(WebGLRenderer.prototype) as WebGLRenderer;
  Object.defineProperties(renderer, {
    view: { value: { renderTarget: target } },
    context: { value: context },
    gl: { value: { getShaderPrecisionFormat: () => ({ precision: options.unqualifiedFormat ? 10 : 23, rangeMin: 127, rangeMax: 127 }) } },
    backBuffer: { value: backBuffer },
    renderTarget: { value: renderTarget },
    renderGroup: { value: renderGroup },
    runners: { value: { prerender: pre, contextChange: ctx, renderStart: start, render } },
  });
  const app = { renderer, canvas, stage } as unknown as Application;
  let current = true;
  let generationCurrent = true;
  const earlier = { prerender() { /* Existing read-only observer. */ } };
  pre.add(earlier);
  const selection = observeParklandOrderedSelection(app, world, layer, () => current);
  const capacityCells = 3600;
  const meshes = Array.from({ length: 10 }, (_, index) => {
    const cells = options.capacityFixture
      ? Array.from({ length: capacityCells }, (_, cell) => cell)
      : [0, 1, 2, 3, 4, 5];
    const geometry = new MeshGeometry(buildParklandComposableMeshGeometry(cells, 90, 4, (entry) => entry,
      (entry, x, y) => ({
        x: x + ((options.capacityFixture ? entry >= capacityCells - 16 : entry % 2 || (index === 9 && options.outsideLast)) ? 400 : 20),
        y: y + 20,
      }), "within-cell"));
    const mesh = layer.addChild(new Mesh({ geometry, texture: Texture.WHITE }));
    return { mesh, original: geometry.indices, index: geometry.indexBuffer,
      componentCells: options.capacityFixture ? [capacityCells] : options.boundaryFixture ? [6] : [1, 1, 1, 1, 1, 1] };
  });
  const register = (relief?: ParklandOrderedRelief) => selection?.register(meshes, 4, () => generationCurrent, relief);
  const draw = (changes: Record<string, unknown> = {}) => pre.emit({
    container: stage, transform: stage.localTransform, target, ...changes,
  });
  return {
    canvas, source, stage, world, layer, selection, meshes, register, draw, pre, ctx, context, start, render, earlier,
    invalidateOwner: () => { current = false; },
    invalidateGeneration: () => { generationCurrent = false; },
  };
}
afterEach(() => vi.unstubAllGlobals());

function expectFull(s: ReturnType<typeof scene>) {
  for (const { mesh, original } of s.meshes) expect(mesh.geometry.indices).toBe(original);
}

describe("stock runner and MeshGeometry Buffer ownership", () => {
  function addRelief(parent: Container) {
    const layer = parent.addChild(new Container());
    const data = buildParklandComposableMeshGeometry(Array.from({ length: 64 }, (_, cell) => cell), 8, 1,
      (entry) => entry, (entry, x, y) => ({ x: x + (entry < 32 ? 20 : 400), y: y + 20 }), "within-cell");
    const shadow = layer.addChild(new Mesh({ geometry: new MeshGeometry(data), texture: Texture.WHITE }));
    shadow.blendMode = "multiply";
    const highlight = layer.addChild(new Mesh({ geometry: new MeshGeometry(data), texture: Texture.WHITE }));
    highlight.blendMode = "screen";
    return { layer, shadow, highlight, original: data.indices };
  }

  test("clips the ordered relief pair and restores both passes before a changed layer can draw", () => {
    const s = scene();
    const { layer, shadow, highlight, original } = addRelief(s.layer);
    s.register({ layer, shadow, highlight });
    s.draw();
    expect(shadow.geometry.indices).toEqual(original.subarray(0, 32 * 6));
    expect(highlight.geometry.indices).toBe(shadow.geometry.indices);
    expect(highlight.geometry.indexBuffer).not.toBe(shadow.geometry.indexBuffer);
    layer.x = -380;
    s.draw();
    expect(shadow.geometry.indices).toBe(original);
    expect(highlight.geometry.indices).toBe(original);
    expectFull(s);
    s.selection?.dispose();
  });

  test("an unqualified relief pass keeps both grids intact and leaves terrain selection available", () => {
    const s = scene();
    const { layer, shadow, highlight, original } = addRelief(s.layer);
    highlight.blendMode = "add";
    s.register({ layer, shadow, highlight });
    s.draw();
    expect(highlight.geometry.indices).toBe(original);
    expect(shadow.geometry.indices).toBe(original);
    expect(s.meshes[0].index.data).not.toBe(s.meshes[0].original);
    s.selection?.dispose();
  });

  test.each([false, true])("publishes ordered original spans once with coarse boundary refinement %s", (boundaryFixture) => {
    const s = scene({ outsideLast: true, boundaryFixture });
    s.register();
    s.draw();
    const { mesh, original, index } = s.meshes[0];
    const kept = mesh.geometry.indices;
    expect(mesh.geometry.indexBuffer).toBe(index);
    expect(kept).not.toBe(original);
    expect(kept).toEqual(Uint32Array.from([
      ...original.subarray(0, 96), ...original.subarray(192, 288), ...original.subarray(384, 480),
    ]));
    expect(s.meshes[9].index.data).toBe(s.meshes[9].original);
    s.pre.remove(s.earlier);
    s.draw();
    expect(index.data).toBe(kept);
    s.selection?.dispose();
    expectFull(s);
    expect(s.pre.items).toHaveLength(0);
    expect(s.ctx.items).toHaveLength(0);
  });

  test("a refined cell keeps triangles that reference a visible vertex from a neighboring cell", () => {
    const s = scene({ boundaryFixture: true });
    const { original, index } = s.meshes[0];
    original[96] = original[0];
    s.register();
    s.draw();
    expect(index.data).toEqual(Uint32Array.from([
      ...original.subarray(0, 288), ...original.subarray(384, 480),
    ]));
    s.world.position.x = 1;
    s.draw();
    expectFull(s);
    s.selection?.dispose();
  });

  test.each([
    ["camera", (s: ReturnType<typeof scene>) => { s.world.position.x = 1; s.draw(); }],
    ["target", (s: ReturnType<typeof scene>) => { s.draw({ target: {} }); }],
    ["alternate stage", (s: ReturnType<typeof scene>) => { s.draw({ container: new Container() }); }],
    ["resize", (s: ReturnType<typeof scene>) => { s.source.pixelWidth++; s.canvas.width++; s.draw(); }],
    ["context", (s: ReturnType<typeof scene>) => { s.ctx.emit(); }],
    ["context loss", (s: ReturnType<typeof scene>) => { s.context.isLost = true; s.draw(); }],
    ["app", (s: ReturnType<typeof scene>) => { s.invalidateOwner(); s.draw(); }],
    ["scene", (s: ReturnType<typeof scene>) => { s.invalidateGeneration(); s.draw(); }],
    ["position buffer version", (s: ReturnType<typeof scene>) => { s.meshes[1].mesh.geometry.attributes.aPosition.buffer.update(); s.draw(); }],
    ["unknown renderStart writer", (s: ReturnType<typeof scene>) => {
      s.start.add({ renderStart: vi.fn() });
      s.draw();
    }],
    ["unknown render writer", (s: ReturnType<typeof scene>) => {
      s.render.add({ render: vi.fn() });
      s.draw();
    }],
    ["stock renderStart reorder", (s: ReturnType<typeof scene>) => {
      s.start.items.reverse();
      s.draw();
    }],
    ["renderer listener order", (s: ReturnType<typeof scene>) => {
      s.pre.add({ prerender: () => expectFull(s) });
      s.draw();
    }],
  ] as const)("restores full views before %s can submit and retires", (_, invalidate) => {
    const s = scene();
    s.register();
    s.draw();
    expect(s.meshes[0].index.data).not.toBe(s.meshes[0].original);
    invalidate(s);
    expectFull(s);
    s.register();
    s.draw();
    expectFull(s);
    s.selection?.dispose();
  });

  test("a lost context on the first root never rearms that generation", () => {
    const s = scene();
    s.register();
    s.context.isLost = true;
    s.draw();
    expectFull(s);
    s.context.isLost = false;
    s.draw();
    expectFull(s);
    s.selection?.dispose();
  });

  test("keeps foreign geometry/index data untouched while restoring other peers", () => {
    const s = scene();
    s.register();
    s.draw();
    const foreign = new Buffer({ data: new Uint32Array([0, 1, 2]), usage: 0 });
    s.meshes[1].mesh.geometry.addIndex(foreign);
    s.draw();
    expect(s.meshes[1].mesh.geometry.indexBuffer).toBe(foreign);
    expect(s.meshes[1].mesh.geometry.indices).toBe(foreign.data);
    expect(s.meshes[0].index.data).toBe(s.meshes[0].original);
    s.selection?.dispose();
  });

  test.each([false, true])("restores peers on setter failure (changed the view: %s)", (changed) => {
    const s = scene();
    s.register();
    const second = s.meshes[1].index;
    if (changed) second.once("update", () => { throw new Error("after assignment"); });
    else vi.spyOn(second, "setDataWithSize").mockImplementationOnce(() => { throw new Error("before assignment"); });
    s.draw();
    expectFull(s);
    s.draw();
    expectFull(s);
    s.selection?.dispose();
  });

  test("an unresolved rollback throwing undefined blocks the next submission until full", () => {
    const s = scene();
    s.register();
    s.draw();
    const { index, original } = s.meshes[0];
    const setData = index.setDataWithSize;
    const blocked = vi.spyOn(index, "setDataWithSize").mockImplementation((value, length, sync) => {
      if (value === original) throw undefined;
      setData.call(index, value, length, sync);
    });
    s.invalidateGeneration();
    expect(() => s.draw()).toThrow("original index restoration failed");
    expect(index.data).not.toBe(original);
    expect(s.meshes[1].index.data).toBe(s.meshes[1].original);
    expect(() => s.draw()).toThrow("original index restoration failed");
    blocked.mockRestore();
    s.draw();
    expectFull(s);
    s.selection?.dispose();
  });

  test("unqualified precision, malformed partitions and range overflow publish no partial view", () => {
    const badFormat = scene({ unqualifiedFormat: true });
    expect(badFormat.selection).toBeNull();
    const badGeometry = scene();
    badGeometry.meshes[1].original[0] = 25; // Outside its first one-cell component range.
    badGeometry.register();
    badGeometry.draw();
    expectFull(badGeometry);
    badGeometry.selection?.dispose();
    const cap = scene();
    cap.meshes[9].componentCells = [65537];
    cap.register();
    cap.draw();
    expectFull(cap);
    cap.selection?.dispose();
  });

  test("bounded ranges cannot publish more than 12 MiB of selected views", () => {
    const s = scene({ capacityFixture: true });
    s.register();
    s.draw();
    expectFull(s);
    s.selection?.dispose();
  });
});
