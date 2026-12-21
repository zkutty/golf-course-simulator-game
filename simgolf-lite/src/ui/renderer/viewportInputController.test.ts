import { afterEach, describe, expect, it, vi } from "vitest";
import { computeZoomPreset } from "../../game/render/camera";
import { nextRotation, worldToIso, type IsoRotation } from "../../game/render/iso";
import { DEFAULT_COURSE } from "../../game/models/defaults";
import type { Course } from "../../game/models/types";
import { DEFAULT_KEYBINDINGS } from "../../accessibility/keybindings";
import {
  ViewportInputController,
  fitViewportZoomForTileBounds,
  type ViewportApplicationPort,
  type ViewportInputConfig,
  type ViewportWorldPort,
  type ViewportScreenRect,
} from "./viewportInputController";

class FakeEventSurface extends EventTarget {
  clientWidth = 800;
  clientHeight = 600;
  style = { cursor: "crosshair" };
  private captures = new Set<number>();
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON() {} };
  }
  setPointerCapture(pointerId: number) { this.captures.add(pointerId); }
  releasePointerCapture(pointerId: number) { this.captures.delete(pointerId); }
  hasPointerCapture(pointerId: number) { return this.captures.has(pointerId); }
}

const course = {
  width: 40,
  height: 24,
  tiles: Array(40 * 24).fill("rough"),
  elevations: Array(40 * 24).fill(0),
} as unknown as Course;

const editableCourse: Course = { ...course, surfaceIntent: {
  version: 1,
  nextId: 2,
  features: [{
    id: "surface-1", terrain: "fairway", order: 1,
    coverage: [8 * 40 + 12],
    geometry: { kind: "corridor", width: 2,
      knots: [{ x: 12, y: 8 }, { x: 16, y: 8 }, { x: 18, y: 10 }] },
  }],
} };

function harness(overrides: Partial<ViewportInputConfig> = {}, followOcclusion?: () => ViewportScreenRect | null,
  puttCloseUpOcclusion?: () => ViewportScreenRect | null,
  practiceBounds?: () => ViewportScreenRect | null) {
  const element = new FakeEventSurface();
  const windowTarget = new EventTarget();
  vi.stubGlobal("window", windowTarget);
  vi.stubGlobal("HTMLInputElement", class {});
  vi.stubGlobal("HTMLTextAreaElement", class {});
  vi.stubGlobal("HTMLElement", FakeEventSurface);
  let ticker: ((ticker: { deltaMS: number }) => void) | null = null;
  let resizeCallback: ResizeObserverCallback | null = null;
  class FakeResizeObserver {
    constructor(callback: ResizeObserverCallback) { resizeCallback = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const stageListeners = new Map<string, (event: never) => void>();
  const app = {
    screen: { width: 800, height: 600 },
    renderer: { resize: vi.fn((width: number, height: number) => {
      app.screen.width = width;
      app.screen.height = height;
    }) },
    stage: {
      hitArea: null,
      on: vi.fn((name: string, listener: (event: never) => void) => stageListeners.set(name, listener)),
      off: vi.fn((name: string) => stageListeners.delete(name)),
    },
    ticker: {
      add: vi.fn((listener: (value: { deltaMS: number }) => void) => { ticker = listener; }),
      remove: vi.fn(() => { ticker = null; }),
    },
    canvas: { getBoundingClientRect: () => element.getBoundingClientRect() },
  } as unknown as ViewportApplicationPort;
  const world = {
    pivot: { x: 0, y: 0, set(x: number, y: number) { this.x = x; this.y = y; } },
    position: { x: 0, y: 0, set(x: number, y: number) { this.x = x; this.y = y; } },
    scale: { x: 1, y: 1, set(value: number) { this.x = value; this.y = value; } },
    rotation: 0,
  } satisfies ViewportWorldPort;
  const overlay = { invalidate: vi.fn(), setHover: vi.fn(() => true) };
  const terrain = { cull: vi.fn(() => 4), diagnostics: vi.fn(() => ({ chunksVisible: 4 })) };
  let now = 1000;
  const config: ViewportInputConfig = {
    course,
    rotation: 0,
    animationsEnabled: false,
    cameraSmoothing: false,
    edgeScroll: false,
    edgeScrollSpeed: 1,
    keybindings: DEFAULT_KEYBINDINGS,
    graphicsQuality: "high",
    resolutionScale: 1,
    showGridOverlays: false,
    editor: {
      mode: "PAINT", terrainTool: "curve", playableShotMode: false,
      selectedTerrain: "fairway", onClickTile: vi.fn(), onPresentationChange: vi.fn(),
    },
    onRotationCommit: vi.fn(),
    onViewChange: vi.fn(),
    deriveFrame: (mode) => mode === "overview"
      ? { center: { x: 20, y: 12 }, zoom: 0.5 }
      : { center: { x: 12, y: 8 }, zoom: 1.25 },
    ...overrides,
  };
  const controller = new ViewportInputController(config, {
    app,
    world,
    element: element as unknown as HTMLElement,
    overlay: () => overlay,
    terrain: () => terrain,
    now: () => now,
    resizeObserver: FakeResizeObserver as unknown as typeof ResizeObserver,
    followOcclusion,
    puttCloseUpOcclusion,
    practiceBounds,
    surfaceHeightAt: () => 3,
  });
  return {
    app, config, controller, element, overlay, terrain, windowTarget, world, stageListeners,
    advance(ms: number) { now += ms; ticker?.({ deltaMS: ms }); },
    resize(width: number, height: number) {
      element.clientWidth = width;
      element.clientHeight = height;
      resizeCallback?.([], {} as ResizeObserver);
    },
  };
}

function pointerEvent(type: string, values: Record<string, unknown> = {}): Event {
  return Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
    button: 0, pointerId: 7, clientX: 400, clientY: 300,
    detail: 1, altKey: false, ...values,
  });
}

function keyEvent(key: string, code: string): Event {
  return Object.assign(new Event("keydown", { cancelable: true }), {
    key, code, repeat: false,
    ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("Practice camera framing", () => {
  it.each(([0, 90, 180, 270] as const).flatMap(rotation => [[344, 275], [912, 760]].map(
    ([width, height]) => ({ rotation, width, height }),
  )))('frames a practice tee, golfer and flag in the measured clear area at $rotation in $width×$height', ({ rotation, width, height }) => {
    const safe = { left: 0, top: width < 560 ? 62 : 175, right: width, bottom: height - 68 };
    const { controller, resize, advance } = harness({ rotation }, undefined, undefined, () => safe);
    controller.initializeDefault();
    resize(width, height);
    const endpoints = [{ x: 12, y: 6 }, { x: 30, y: 17 }];
    controller.jump(endpoints[0], endpoints, true);
    advance(130);
    const zoom = controller.cameraSnapshot().zoom;
    for (const point of endpoints) {
      const screen = controller.worldPointToScreen(point.x + .5, point.y + .5, 3);
      expect(screen.x - 28 * zoom).toBeGreaterThan(safe.left);
      expect(screen.x + 28 * zoom).toBeLessThan(safe.right);
      expect(screen.y - 54 * zoom).toBeGreaterThan(safe.top);
      expect(screen.y + 22 * zoom).toBeLessThan(safe.bottom);
    }
    const framed = controller.cameraSnapshot();
    advance(1000);
    expect(controller.cameraSnapshot()).toEqual(framed);
  });

  it('waits for the practice layout to settle and never reapplies the fit on a later resize', () => {
    const measure = vi.fn(() => ({ left: 0, top: 60, right: 344, bottom: 210 }));
    const { controller, resize, advance } = harness({}, undefined, undefined, measure);
    controller.initializeDefault();
    controller.jump({ x: 20, y: 12 }, [{ x: 12, y: 6 }, { x: 30, y: 17 }], true);
    advance(80);
    resize(344, 275);
    advance(80);
    expect(measure).not.toHaveBeenCalled();
    advance(50);
    expect(measure).toHaveBeenCalledTimes(1);
    resize(390, 300);
    advance(500);
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending practice frame when the user manually pans', () => {
    const measure = vi.fn(() => null);
    const { controller, element, advance } = harness({}, undefined, undefined, measure);
    controller.initializeDefault();
    controller.jump({ x: 20, y: 12 }, [{ x: 12, y: 6 }, { x: 30, y: 17 }], true);
    element.dispatchEvent(pointerEvent('pointerdown', { button: 1 }));
    element.dispatchEvent(pointerEvent('pointermove', { clientX: 430 }));
    element.dispatchEvent(pointerEvent('pointerup', { button: 1, clientX: 430 }));
    advance(500);
    expect(measure).not.toHaveBeenCalled();
  });
});

describe("ViewportInputController", () => {
  it("returns to the player's framing after following a practice guest", () => {
    const { config, controller, advance } = harness({ cameraSmoothing: false });
    controller.initializeDefault();
    const start = controller.cameraSnapshot();
    controller.update({ ...config, followGolferId: "regular-4" });
    controller.followTarget({ x: 8, y: 7 });
    advance(16);
    expect(controller.cameraSnapshot()).not.toEqual(start);
    controller.update(config);
    expect(controller.cameraSnapshot()).toEqual(start);
  });
  const puttFocus = { id: "putt-1", points: [
    { x: 18.5, y: 11.5, elevation: 0 }, { x: 20.5, y: 12.5, elevation: 0 },
  ] };

  it.each(([0, 90, 180, 270] as const).flatMap(rotation => [[1280, 800], [390, 720], [342, 350]].map(
    ([width, height]) => ({ rotation, width, height }),
  )))("fits golfer, cup and putt above the HUD at $rotation in $width×$height", ({ rotation, width, height }) => {
    const hud = { left: Math.max(14, width - 384), top: height - 144, right: width - 14, bottom: height - 12 };
    const { controller, config, resize, advance } = harness({ rotation }, undefined, () => hud);
    controller.initializeDefault();
    resize(width, height);
    const before = controller.cameraSnapshot();
    controller.update({ ...config, puttCloseUp: true });
    controller.followPutt(puttFocus);
    advance(16);
    for (const subject of puttFocus.points) {
      const screen = controller.worldPointToScreen(subject.x, subject.y, subject.elevation);
      expect(screen.x).toBeGreaterThan(24);
      expect(screen.x).toBeLessThan(width - 24);
      expect(screen.y - controller.cameraSnapshot().zoom * 50).toBeGreaterThan(54);
      expect(screen.y + controller.cameraSnapshot().zoom * 14).toBeLessThan(hud.top - 12);
    }
    const steady = controller.cameraSnapshot();
    controller.followPutt(puttFocus);
    advance(16);
    expect(controller.cameraSnapshot()).toEqual(steady);
    controller.followPutt(null);
    expect(controller.cameraSnapshot()).toEqual(before);
  });

  it("tracks two moving golfers on a phone and restores the original camera after arrival", () => {
    const { controller, config, resize, advance } = harness({ cameraSmoothing: true }, undefined,
      () => ({ top: 224, bottom: 350, left: 10, right: 332 }));
    controller.initializeDefault();
    resize(342, 350);
    const initial = controller.cameraSnapshot();
    controller.update({ ...config, puttCloseUp: true });
    for (let x = 8; x <= 24; x += .125) {
      const walkers = [{ x, y: 10 }, { x: x - 2, y: 11 }];
      controller.followPutt({ id: "paired", points: [{ x: 6, y: 10 }, { x: 24, y: 11 }], walkers });
      advance(24);
      if (x < 12) continue;
      for (const point of walkers) {
        const screen = controller.worldPointToScreen(point.x, point.y);
        expect(screen.x).toBeGreaterThan(18);
        expect(screen.x).toBeLessThan(324);
        expect(screen.y).toBeLessThan(216);
        expect(screen.y).toBeGreaterThan(88);
      }
    }
    expect(controller.cameraSnapshot().zoom).toBeGreaterThan(.8);
    controller.followPutt(null);
    expect(controller.cameraSnapshot()).toEqual(initial);
  });

  it("reframes for a late or resized HUD without changing the saved return frame", () => {
    let hud: ViewportScreenRect | null = null;
    const { controller, config } = harness({}, undefined, () => hud);
    controller.initializeDefault();
    const before = controller.cameraSnapshot();
    controller.update({ ...config, puttCloseUp: true });
    controller.followPutt(puttFocus);
    for (const top of [420, 320]) {
      hud = { left: 416, right: 786, top, bottom: 586 };
      controller.followPutt(puttFocus);
      expect(controller.worldPointToScreen(20.5, 12.5).y).toBeLessThan(top - 24);
    }
    controller.followPutt(null);
    expect(controller.cameraSnapshot()).toEqual(before);
  });

  it.each(["pan", "wheel", "gesture", "key", "rotate", "jump", "fit"])("latches %s takeover during a smoothed close-up until explicitly reenabled", (input) => {
    const onPuttCloseUpCanceled = vi.fn();
    const { controller, config, element, windowTarget, advance } = harness({ cameraSmoothing: true, onPuttCloseUpCanceled });
    controller.initializeDefault();
    controller.update({ ...config, puttCloseUp: true });
    controller.followPutt(puttFocus);
    advance(16);
    if (input === "pan") {
      element.dispatchEvent(pointerEvent("pointerdown", { button: 2 }));
      element.dispatchEvent(pointerEvent("pointermove", { clientX: 450 }));
      element.dispatchEvent(pointerEvent("pointerup", { button: 2 }));
    } else if (input === "wheel") {
      element.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), { deltaY: -20, deltaMode: 0, clientX: 400, clientY: 300 }));
    } else if (input === "gesture") {
      element.dispatchEvent(Object.assign(new Event("gesturestart", { cancelable: true }), { scale: 1 }));
    } else if (input === "key") {
      windowTarget.dispatchEvent(keyEvent("d", "KeyD"));
      windowTarget.dispatchEvent(Object.assign(new Event("keyup"), { code: "KeyD" }));
    } else if (input === "rotate") {
      windowTarget.dispatchEvent(keyEvent("e", "KeyE"));
    } else if (input === "jump") controller.jump({ x: 14, y: 6 });
    else controller.fitWholeCourse(false);
    const manual = controller.cameraSnapshot();
    controller.followPutt(puttFocus);
    controller.followPutt(null);
    expect(controller.cameraSnapshot()).toEqual(manual);
    expect(onPuttCloseUpCanceled).toHaveBeenCalledTimes(1);
    controller.update({ ...config, puttCloseUp: false });
    expect(controller.cameraSnapshot()).toEqual(manual);
    controller.update({ ...config, puttCloseUp: true });
    controller.followPutt(puttFocus);
    expect(controller.cameraSnapshot().tzoom).not.toBe(manual.tzoom);
  });

  it("restores on toggle-off/skip and yields to existing camera modes", () => {
    const { controller, config } = harness();
    controller.initializeDefault();
    const before = controller.cameraSnapshot();
    controller.update({ ...config, puttCloseUp: true });
    controller.followPutt(puttFocus);
    controller.update({ ...config, puttCloseUp: false });
    expect(controller.cameraSnapshot()).toEqual(before);
    controller.update({ ...config, puttCloseUp: true, followGolferId: 3 });
    controller.followPutt(puttFocus);
    expect(controller.cameraSnapshot()).toEqual(before);
    controller.update({ ...config, puttCloseUp: true, openingWatch: { id: "watch", points: [{ x: 2, y: 2 }] } });
    const watch = controller.cameraSnapshot();
    controller.followPutt(puttFocus);
    expect(controller.cameraSnapshot()).toEqual(watch);
  });

  it.each(["OBSTACLE", "DECOR"] as const)("holds a narrow %s placement still until the mouse reaches the edge", (mode) => {
    const { config, controller, resize, element, advance } = harness({ edgeScroll: true });
    controller.initializeDefault();
    resize(342, 350);
    controller.update({ ...config, editor: { ...config.editor, mode } });
    controller.focusTileForTest(18, 12, 1.5);
    advance(16);
    const start = controller.cameraSnapshot();
    for (const [clientX, pointerType] of [[331, "mouse"], [341, "touch"]] as const) {
      element.dispatchEvent(pointerEvent("pointermove", { clientX, clientY: 170, pointerType }));
      advance(32);
      expect(controller.cameraSnapshot()).toEqual(start);
    }
    element.dispatchEvent(pointerEvent("pointermove", { clientX: 341, clientY: 170, pointerType: "mouse" }));
    advance(32);
    expect(controller.cameraSnapshot()).not.toEqual(start);
  });

  it.each([0, 90, 180, 270] as const)("keeps the followed golfer clear of the measured inspector at rotation %s", (rotation) => {
    const panel = { left: 14, top: 58, right: 318, bottom: 590 };
    const { config, controller, advance } = harness({ rotation }, () => panel);
    controller.initializeDefault();
    controller.fitWholeCourse(true);
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 8, y: 7 });
    advance(16);
    const first = controller.worldPointToScreen(8, 7);
    expect(first.x).toBeGreaterThan(panel.right + 24);
    expect(first.x).toBeLessThan(800 - 24);
    const initial = controller.cameraSnapshot();
    controller.followTarget({ x: 8.05, y: 7.05 });
    expect(controller.cameraSnapshot()).toEqual(initial);

    // Walk in both directions, including the left edge that used to pass
    // behind the inspector after a whole-course fit.
    for (const x of [2, 16, 8]) {
      controller.followTarget({ x, y: 7 });
      advance(16);
      const point = controller.worldPointToScreen(x, 7);
      expect(point.x).toBeGreaterThan(panel.right + 24);
      expect(point.x).toBeLessThan(800 - 24);
      expect(point.y).toBeGreaterThan(24);
      expect(point.y).toBeLessThan(600 - 24);
      const framed = controller.cameraSnapshot();
      controller.followTarget({ x, y: 7 });
      expect(controller.cameraSnapshot().tcx).toBeCloseTo(framed.tcx, 10);
      expect(controller.cameraSnapshot().tcy).toBeCloseTo(framed.tcy, 10);
    }
    controller.destroy();
  });

  it("responds to a late or resized inspector only while Follow is active and preserves manual takeover", () => {
    let panel: ViewportScreenRect | null = null;
    const onGolferFollowCanceled = vi.fn();
    const { config, controller, element, advance } = harness({ onGolferFollowCanceled }, () => panel);
    controller.initializeDefault();
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 8, y: 7 });
    expect(controller.worldPointToScreen(8, 7)).toEqual({ x: 400, y: 300 });
    panel = { left: 14, top: 58, right: 500, bottom: 590 };
    controller.followTarget({ x: 8, y: 7 });
    advance(16);
    expect(controller.worldPointToScreen(8, 7).x).toBeGreaterThan(500 + 24);

    element.dispatchEvent(pointerEvent("pointerdown", { button: 2 }));
    element.dispatchEvent(pointerEvent("pointermove", { clientX: 450 }));
    element.dispatchEvent(pointerEvent("pointerup", { button: 2 }));
    const manual = controller.cameraSnapshot();
    panel = { ...panel, right: 700 };
    controller.followTarget({ x: 20, y: 18 });
    advance(16);
    expect(controller.cameraSnapshot()).toEqual(manual);
    expect(onGolferFollowCanceled).toHaveBeenCalledOnce();
    controller.destroy();
  });

  it("leaves a selected golfer passive, then frames an explicit Follow at a readable play zoom", () => {
    const { config, controller, advance } = harness();
    controller.initializeDefault();
    controller.fitWholeCourse(true);
    const fitted = controller.cameraSnapshot();
    controller.followTarget({ x: 8, y: 7 });
    expect(controller.cameraSnapshot()).toEqual(fitted);

    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 8, y: 7 });
    advance(16);
    expect(controller.cameraSnapshot()).toMatchObject({ cx: 8, cy: 7, zoom: 2 });
    expect(controller.worldPointToScreen(8, 7)).toEqual({ x: 400, y: 300 });
    controller.update({ ...config, followGolferId: null });
    expect(controller.cameraSnapshot()).toEqual(fitted);
    controller.destroy();
  });

  it("holds small golfer movements inside a quiet frame and keeps a moving target in view without rezooming", () => {
    const { config, controller, advance } = harness();
    controller.initializeDefault();
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 8, y: 7 });
    const initial = controller.cameraSnapshot();
    controller.followTarget({ x: 8.2, y: 7.1 });
    expect(controller.cameraSnapshot()).toEqual(initial);

    controller.followTarget({ x: 14, y: 7 });
    advance(16);
    const point = controller.worldPointToScreen(14, 7);
    expect(Math.abs(point.x - 400)).toBeLessThanOrEqual(800 * 0.16 + 0.001);
    expect(Math.abs(point.y - 300)).toBeLessThanOrEqual(600 * 0.16 + 0.001);
    expect(controller.cameraSnapshot().zoom).toBe(initial.zoom);
    controller.followTarget({ x: 14, y: 7 }, { walking: true });
    advance(16);
    const walking = controller.worldPointToScreen(14, 7);
    expect(Math.abs(walking.x - 400)).toBeLessThanOrEqual(24.01);
    expect(Math.abs(walking.y - 300)).toBeLessThanOrEqual(18.01);
    controller.destroy();
  });

  it("preserves a closer player zoom and reframes once when explicitly following another golfer", () => {
    const { config, controller } = harness();
    controller.initializeDefault();
    controller.setZoomForTest(3);
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 8, y: 7 });
    controller.update({ ...config, followGolferId: 4 });
    controller.followTarget({ x: 16, y: 14 });
    expect(controller.cameraSnapshot()).toMatchObject({ cx: 16, cy: 14, zoom: 3, tzoom: 3 });
    controller.destroy();
  });

  it("uses the existing camera smoothing for Follow and snaps when smoothing is disabled", () => {
    const { config, controller, advance } = harness({ cameraSmoothing: true });
    controller.initializeDefault();
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 8, y: 7 });
    expect(controller.cameraSnapshot()).toMatchObject({ cx: 12, cy: 8, tcx: 8, tcy: 7, tzoom: 2 });
    advance(16);
    expect(controller.cameraSnapshot().cx).toBeGreaterThan(8);
    expect(controller.cameraSnapshot().cx).toBeLessThan(12);
    controller.update({ ...config, cameraSmoothing: false, followGolferId: 4 });
    controller.followTarget({ x: 16, y: 14 });
    expect(controller.cameraSnapshot()).toMatchObject({ cx: 16, cy: 14, zoom: 2 });
    controller.destroy();
  });

  it.each([0, 90, 180, 270] as const)("keeps a fast elevated ball visible during eased Follow at rotation %s", (rotation) => {
    const panel = { left: 14, top: 58, right: 318, bottom: 590 };
    const { config, controller, advance } = harness({ rotation, cameraSmoothing: true }, () => panel);
    controller.initializeDefault();
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 8, y: 7 });
    advance(2000);
    for (const [x, y, elevation] of [[10, 7, 4], [18, 9, 12], [29, 13, 16], [35, 20, 2]] as const) {
      controller.followTarget({ x, y }, { elevation, movingBall: true });
      advance(16);
      const ball = controller.worldPointToScreen(x, y, elevation);
      expect(ball.x).toBeGreaterThanOrEqual(318 + (800 - 318) * .12 - .001);
      expect(ball.x).toBeLessThanOrEqual(800 - (800 - 318) * .12 + .001);
      expect(ball.y).toBeGreaterThanOrEqual(600 * .12 - .001);
      expect(ball.y).toBeLessThanOrEqual(600 * .88 + .001);
      expect(controller.cameraSnapshot().zoom).toBeCloseTo(2, 4);
    }
    controller.destroy();
  });

  it("eases walking without moving the view for small stationary target noise", () => {
    const { config, controller, advance } = harness({ cameraSmoothing: true });
    controller.initializeDefault();
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 8, y: 7 });
    advance(2000);
    const quiet = controller.cameraSnapshot();
    for (let frame = 0; frame < 60; frame++) {
      controller.followTarget({ x: 8 + Math.sin(frame) * .06, y: 7 });
      advance(16);
    }
    expect(controller.cameraSnapshot().tcx).toBe(quiet.tcx);
    expect(controller.cameraSnapshot().tcy).toBe(quiet.tcy);
    let previous = controller.cameraSnapshot().cx;
    for (let frame = 0; frame < 40; frame++) {
      controller.followTarget({ x: 8 + frame * .12, y: 7 });
      advance(16);
      const current = controller.cameraSnapshot().cx;
      expect(current).toBeGreaterThanOrEqual(previous - .0001);
      expect(current - previous).toBeLessThan(.15);
      previous = current;
    }
    controller.destroy();
  });

  it("lets manual takeover clear the fast-ball visibility correction immediately", () => {
    const { config, controller, element, advance } = harness({ cameraSmoothing: true });
    controller.initializeDefault();
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 32, y: 20 }, { elevation: 12, movingBall: true });
    advance(16);
    element.dispatchEvent(pointerEvent("pointerdown", { button: 2 }));
    element.dispatchEvent(pointerEvent("pointermove", { clientX: 460 }));
    element.dispatchEvent(pointerEvent("pointerup", { button: 2 }));
    const manual = controller.cameraSnapshot();
    controller.followTarget({ x: 2, y: 2 }, { elevation: 20, movingBall: true });
    advance(1000);
    expect(controller.cameraSnapshot()).toEqual(manual);
    controller.destroy();
  });

  it.each([0, 90, 180, 270] as const)("frames tee company and landing together, then restores Follow zoom at rotation %s", (rotation) => {
    const { config, controller, advance } = harness({ rotation, cameraSmoothing: true },
      () => ({ left: 14, top: 58, right: 318, bottom: 590 }));
    controller.initializeDefault();
    controller.setZoomForTest(2.5);
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 8, y: 7 });
    advance(2000);
    controller.followTarget({ x: 32, y: 12 }, { context: [{ x: 8, y: 7 }] });
    advance(2000);
    const wideZoom = controller.cameraSnapshot().zoom;
    expect(wideZoom).toBeLessThan(2.5);
    for (const [x, y] of [[8, 7], [32, 12]]) {
      const visible = controller.worldPointToScreen(x, y);
      expect(visible.x).toBeGreaterThan(318 + 24);
      expect(visible.x).toBeLessThan(800 - 24);
      expect(visible.y).toBeGreaterThan(24);
      expect(visible.y).toBeLessThan(600 - 24);
    }
    controller.followTarget({ x: 32, y: 12 }, { context: [{ x: 20, y: 10 }] });
    advance(2000);
    expect(controller.cameraSnapshot().zoom).toBeGreaterThan(wideZoom);
    controller.followTarget({ x: 32, y: 12 });
    advance(2000);
    expect(controller.cameraSnapshot().zoom).toBeCloseTo(2.5, 4);
    controller.destroy();
  });

  it("retains a player's wheel zoom after manual takeover of a wide tee-company frame", () => {
    const { config, controller, element, advance } = harness({ cameraSmoothing: true });
    controller.initializeDefault();
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 32, y: 12 }, { context: [{ x: 8, y: 7 }] });
    advance(500);
    element.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }),
      { deltaY: -120, deltaMode: 0, clientX: 400, clientY: 300 }));
    const zoom = controller.cameraSnapshot().tzoom;
    controller.followTarget({ x: 32, y: 12 });
    advance(2000);
    expect(controller.cameraSnapshot().tzoom).toBe(zoom);
    expect(controller.cameraSnapshot().zoom).toBeCloseTo(zoom, 4);
    controller.destroy();
  });

  it.each([1, -1])("leads a long solo drive gradually at its chosen zoom and centers the finish (direction %s)", (direction) => {
    const startX = direction > 0 ? 8 : 32;
    const destination = { x: direction > 0 ? 32 : 8, y: 10, elevation: 0 };
    const { config, controller, advance } = harness({ cameraSmoothing: true });
    controller.initializeDefault();
    controller.setZoomForTest(2.5);
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: startX, y: 10 });
    advance(2000);
    const initial = controller.cameraSnapshot();
    controller.followTarget({ x: startX, y: 10 }, { movingBall: true,
      lead: { destination, progress: 0 } });
    advance(16);
    expect(controller.cameraSnapshot().cx).toBeCloseTo(initial.cx, 4);
    expect(controller.cameraSnapshot().cy).toBeCloseTo(initial.cy, 4);
    let last = controller.cameraSnapshot();
    for (let frame = 1; frame <= 24; frame++) {
      const progress = frame / 24;
      const x = startX + (destination.x - startX) * progress;
      const elevation = Math.sin(progress * Math.PI) * 6;
      controller.followTarget({ x, y: 10 }, { movingBall: true, elevation,
        lead: { destination, progress } });
      advance(16);
      const current = controller.cameraSnapshot();
      expect((current.cx - last.cx) * direction).toBeGreaterThanOrEqual(-.001);
      expect(current.zoom).toBe(2.5);
      const ball = controller.worldPointToScreen(x, 10, elevation);
      expect(ball.x).toBeGreaterThanOrEqual(800 * .12 - .001);
      expect(ball.x).toBeLessThanOrEqual(800 * .88 + .001);
      last = current;
    }
    advance(2000);
    expect(controller.worldPointToScreen(destination.x, destination.y)).toMatchObject({ x: expect.closeTo(400, 2), y: expect.closeTo(300, 2) });
    controller.destroy();
  });

  it("keeps anticipatory lead off when camera smoothing is disabled", () => {
    const { config, controller, advance } = harness();
    controller.initializeDefault();
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 8, y: 7 });
    const initial = controller.cameraSnapshot();
    controller.followTarget({ x: 8, y: 7 }, { movingBall: true,
      lead: { destination: { x: 32, y: 12 }, progress: .1 } });
    advance(16);
    expect(controller.cameraSnapshot()).toEqual(initial);
    controller.destroy();
  });

  it.each([1, -1])("reduces the largest camera step on a compressed long drive (direction %s)", (direction) => {
    const peakStep = (withLead: boolean) => {
      const { config, controller, advance, resize } = harness({ cameraSmoothing: true });
      controller.initializeDefault();
      resize(640, 468);
      const origin = { x: direction > 0 ? 9 : 31, y: 10 };
      const destination = { x: direction > 0 ? 30 : 10, y: 10 };
      controller.update({ ...config, followGolferId: 3 });
      controller.followTarget(origin);
      advance(2000);
      let previous = worldToIso(controller.cameraSnapshot().cx, controller.cameraSnapshot().cy);
      let peak = 0;
      // A short flight with one repeated fixed-step sample followed by a
      // slower rollout, like the live accelerated shot handoff.
      for (const progress of [.043, .105, .166, .227, .227, .289, .35, .412, .473, .535, .596, .657, .719, .78, .842, .903, .965, 1]) {
        const ground = progress < .72 ? progress / .72 * .9
          : .9 + .1 * (1 - ((1 - progress) / .28) ** 2);
        const point = { x: origin.x + (destination.x - origin.x) * ground, y: 10 };
        const elevation = progress < .72 ? Math.sin(progress / .72 * Math.PI) * 12 : 0;
        controller.followTarget(point, { elevation, movingBall: true,
          ...(withLead ? { lead: { destination, progress } } : {}) });
        advance(16.67);
        const camera = controller.cameraSnapshot();
        const current = worldToIso(camera.cx, camera.cy);
        peak = Math.max(peak, Math.hypot(current.x - previous.x, current.y - previous.y) * camera.zoom);
        previous = current;
      }
      controller.destroy();
      return peak;
    };
    expect(peakStep(true)).toBeLessThan(peakStep(false));
  });

  it("stops an unfinished Follow transition at the current view when manual navigation takes over", () => {
    const { config, controller, element, advance } = harness({ cameraSmoothing: true });
    controller.initializeDefault();
    controller.update({ ...config, followGolferId: 3 });
    controller.followTarget({ x: 8, y: 7 });
    advance(16);
    const current = controller.cameraSnapshot();
    element.dispatchEvent(Object.assign(new Event("gesturestart", { cancelable: true }), { scale: 1 }));
    controller.followTarget({ x: 20, y: 18 });
    advance(500);
    expect(controller.cameraSnapshot()).toMatchObject({
      cx: current.cx, cy: current.cy, zoom: current.zoom,
      tcx: current.cx, tcy: current.cy, tzoom: current.zoom,
    });
    controller.destroy();
  });

  it.each(["drag", "key", "wheel", "gesture", "jump", "fit", "edge"] as const)(
    "lets manual %s cancel Follow immediately, including before React receives the cancellation",
    (input) => {
      const onGolferFollowCanceled = vi.fn();
      const { config, controller, element, windowTarget, advance } = harness({ onGolferFollowCanceled, edgeScroll: input === "edge" });
      controller.initializeDefault();
      const follow = { ...config, followGolferId: 3 };
      controller.update(follow);
      controller.followTarget({ x: 8, y: 7 });
      if (input === "drag") {
        element.dispatchEvent(pointerEvent("pointerdown", { button: 2 }));
        element.dispatchEvent(pointerEvent("pointermove", { clientX: 460 }));
        element.dispatchEvent(pointerEvent("pointerup", { button: 2 }));
      } else if (input === "key") {
        windowTarget.dispatchEvent(keyEvent("d", "KeyD"));
        advance(16);
        windowTarget.dispatchEvent(Object.assign(new Event("keyup"), { code: "KeyD" }));
      } else if (input === "wheel") {
        element.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), { deltaY: 120, deltaMode: 0, clientX: 400, clientY: 300 }));
      } else if (input === "gesture") {
        element.dispatchEvent(Object.assign(new Event("gesturestart", { cancelable: true }), { scale: 1 }));
      } else if (input === "jump") controller.jump({ x: 20, y: 12 });
      else if (input === "fit") controller.fitWholeCourse(true);
      else {
        element.dispatchEvent(pointerEvent("pointermove", { clientX: 799 }));
        advance(16);
      }
      const manual = controller.cameraSnapshot();
      controller.followTarget({ x: 30, y: 20 });
      controller.followTarget({ x: 32, y: 20 });
      expect(controller.cameraSnapshot()).toEqual(manual);
      expect(onGolferFollowCanceled).toHaveBeenCalledOnce();

      controller.update({ ...config, followGolferId: null });
      controller.update(follow);
      controller.followTarget({ x: 18, y: 15 });
      expect(controller.cameraSnapshot()).toMatchObject({ tcx: 18, tcy: 15 });
      controller.destroy();
    },
  );

  it("fits the same tile bounds deterministically at every cardinal rotation", () => {
    const results = ([0, 90, 180, 270] as const).map((rotation) =>
      fitViewportZoomForTileBounds(0, 0, 39, 23, 800, 600, rotation));
    expect(results[0]).toBeCloseTo(results[2], 12);
    expect(results[1]).toBeCloseTo(results[3], 12);
    expect(results.every((zoom) => zoom > 0.15 && zoom < 8)).toBe(true);
  });

  it("owns one listener/ticker lifecycle and applies/culls its initialized frame", () => {
    const { app, config, controller, terrain, world } = harness();
    expect(app.ticker.add).toHaveBeenCalledTimes(1);
    expect(app.stage.on).toHaveBeenCalledTimes(3);
    expect(vi.mocked(app.stage.on).mock.calls.map(([name]) => name).sort()).toEqual(
      ["pointercancel", "pointerdown", "pointermove"]);

    controller.initializeDefault();
    expect(controller.cameraSnapshot()).toMatchObject({ cx: 12, cy: 8, tcx: 12, tcy: 8, zoom: 1.25, tzoom: 1.25, initialized: true });
    expect(world.position).toMatchObject({ x: 400, y: 300 });
    expect(terrain.cull).toHaveBeenCalled();
    expect(config.onViewChange).toHaveBeenCalledWith(expect.objectContaining({ zoom: 1.25 }));

    controller.destroy();
    expect(app.ticker.remove).toHaveBeenCalledTimes(1);
    expect(app.stage.off).toHaveBeenCalledTimes(3);
    expect(vi.mocked(app.stage.off).mock.calls).toEqual(vi.mocked(app.stage.on).mock.calls);
    expect(controller.snapshot().attached).toBe(false);
  });

  it("routes touch to the shot while a tee or pin tool is still selected", () => {
    const onPrimaryPointer = vi.fn();
    const { config, controller, stageListeners } = harness({ onPrimaryPointer });
    controller.initializeDefault();
    const touch = { button: 0, pointerType: "touch", global: { x: 400, y: 300 } };
    for (const playableShotMode of [false, true, false]) {
      controller.update({ ...config, editor: { ...config.editor, mode: "HOLE_WIZARD", playableShotMode } });
      stageListeners.get("pointerdown")?.(touch as never);
    }
    expect(onPrimaryPointer).toHaveBeenCalledExactlyOnceWith(touch, controller);
    controller.destroy();
  });

  it("previews touch placement before release and discards canceled markers", () => {
    const onClickTile = vi.fn();
    const { config, controller, element, overlay } = harness();
    controller.update({ ...config, editor: { ...config.editor, mode: "HOLE_WIZARD", onClickTile } });
    controller.initializeDefault();
    const send = (name: string, clientX = 400) => element.dispatchEvent(pointerEvent(name, { pointerType: "touch", clientX }));
    send("pointerdown");
    expect(overlay.setHover).toHaveBeenCalledWith(expect.objectContaining({ x: 12, y: 8 }));
    expect(onClickTile).not.toHaveBeenCalled();
    send("pointercancel");
    send("pointerup");
    send("pointerdown");
    send("pointerup", -5);
    expect(onClickTile).not.toHaveBeenCalled();
    send("pointerdown");
    send("pointerup");
    send("pointerup");
    expect(onClickTile).toHaveBeenCalledTimes(1);
    expect(onClickTile).toHaveBeenCalledWith(12, 8);
    controller.destroy();
  });

  it("does not repeat camera-center reports during a stationary rotation", () => {
    const onCameraCenter = vi.fn();
    const { config, controller, terrain, advance } = harness({ animationsEnabled: true, onCameraCenter });
    controller.initializeDefault();
    expect(onCameraCenter).toHaveBeenCalledExactlyOnceWith({ x: 12, y: 8 });
    terrain.cull.mockClear();

    window.dispatchEvent(keyEvent("e", "KeyE"));
    advance(125);
    advance(125);

    expect(config.onRotationCommit).toHaveBeenCalledExactlyOnceWith(90);
    expect(config.onViewChange).toHaveBeenLastCalledWith(expect.objectContaining({ rotation: 90 }));
    expect(terrain.cull).toHaveBeenCalled();
    expect(onCameraCenter).toHaveBeenCalledTimes(1);
    controller.destroy();
  });

  it("reports a zoom change to the editor and reports only changed coordinates to the center subscriber", () => {
    const onCameraCenter = vi.fn();
    const onCameraUpdate = vi.fn();
    const cameraState = { mode: "hole" as const, center: { x: 12, y: 8 }, zoom: 1.25, rotationDeg: 0 };
    const { config, controller, element } = harness({ cameraState, onCameraCenter, onCameraUpdate });
    controller.initializeDefault();
    controller.update(config);

    element.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), {
      deltaY: -120, deltaMode: 0, clientX: 400, clientY: 300,
    }));
    const zoomed = controller.cameraSnapshot();
    expect(zoomed.tzoom).toBeGreaterThan(cameraState.zoom);
    expect(onCameraUpdate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ zoom: zoomed.tzoom }));
    expect(onCameraCenter).toHaveBeenCalledExactlyOnceWith(cameraState.center);

    element.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), {
      deltaY: -120, deltaMode: 0, clientX: 480, clientY: 350,
    }));
    const panned = controller.cameraSnapshot();
    expect(onCameraCenter).toHaveBeenCalledTimes(2);
    expect(onCameraCenter).toHaveBeenLastCalledWith({ x: panned.tcx, y: panned.tcy });
    expect({ x: panned.tcx, y: panned.tcy }).not.toEqual(cameraState.center);
    controller.destroy();
  });

  it("reports changed opening targets and initializes a replacement center subscriber", () => {
    const onCameraCenter = vi.fn();
    const { config, controller, advance } = harness({ onCameraCenter });
    const openingFocus = { x: 14, y: 9 };
    const follow = { ...config, openingFollow: true, openingFocus };
    controller.initializeDefault();
    controller.update(follow);
    advance(250);
    advance(250);

    expect(onCameraCenter.mock.calls).toEqual([[{ x: 12, y: 8 }], [openingFocus]]);

    const replacement = vi.fn();
    controller.update({ ...follow, onCameraCenter: replacement });
    expect(replacement).toHaveBeenCalledExactlyOnceWith(openingFocus);
    advance(250);
    expect(replacement).toHaveBeenCalledTimes(1);

    const movedFocus = { ...openingFocus, y: 10 };
    controller.update({ ...follow, openingFocus: movedFocus, onCameraCenter: replacement });
    advance(250);
    expect(replacement).toHaveBeenLastCalledWith(movedFocus);

    const stationary: ViewportInputConfig = { ...config, onCameraCenter: replacement };
    controller.update(stationary);
    advance(250);
    expect(replacement.mock.calls).toEqual([[openingFocus], [movedFocus], [{ x: 12, y: 8 }]]);

    stationary.onCameraCenter = undefined;
    controller.update(stationary);
    stationary.onCameraCenter = replacement;
    controller.update(stationary);
    expect(replacement).toHaveBeenCalledTimes(4);
    expect(replacement).toHaveBeenLastCalledWith({ x: 12, y: 8 });
    controller.destroy();
  });

  it("publishes the final smoothed camera position even between ambient reports", () => {
    const { config, controller, advance } = harness({ cameraSmoothing: true });
    const views = vi.mocked(config.onViewChange!);
    controller.initializeDefault();
    controller.jump({ x: 18, y: 10 });
    for (let i = 0; i < 80; i++) advance(16);
    const camera = controller.snapshot().camera;
    expect(camera.center).toEqual({ x: 18, y: 10 });
    expect(views.mock.lastCall![0].center).toEqual(camera.center);
    const count = views.mock.calls.length;
    for (let i = 0; i < 20; i++) advance(16);
    expect(views).toHaveBeenCalledTimes(count);
    controller.destroy();
  });

  it("deduplicates identical camera fits and delivers the view to a replacement subscriber", () => {
    const { config, controller } = harness();
    const viewChange = vi.mocked(config.onViewChange!);
    controller.initializeDefault();
    const initial = viewChange.mock.lastCall![0];
    controller.autoFit("first scene");
    controller.fitDefaultView(true);

    expect(viewChange).toHaveBeenCalledExactlyOnceWith(initial);

    const replacement = vi.fn();
    controller.update({ ...config, onViewChange: replacement });
    expect(replacement).toHaveBeenCalledExactlyOnceWith(initial);
    controller.fitDefaultView(true);
    expect(replacement).toHaveBeenCalledTimes(1);

    controller.update({ ...config, onViewChange: undefined });
    controller.update({ ...config, onViewChange: replacement });
    expect(replacement.mock.calls).toEqual([[initial], [initial]]);
    controller.destroy();
  });

  it("fits the default camera once when a scene arrives and again when its key changes", () => {
    const deriveFrame = vi.fn(() => ({ center: { x: 12, y: 8 }, zoom: 1.25 }));
    const { config, controller, terrain } = harness({ deriveFrame });
    terrain.cull.mockClear();

    controller.autoFit("first scene");
    expect({ fits: deriveFrame.mock.calls.length, culls: terrain.cull.mock.calls.length }).toEqual({ fits: 1, culls: 1 });
    expect(deriveFrame).toHaveBeenCalledExactlyOnceWith("normal", { width: 800, height: 600 }, 0);
    expect(config.onViewChange).toHaveBeenCalledTimes(1);

    controller.autoFit("first scene");
    expect(deriveFrame).toHaveBeenCalledTimes(1);
    expect(terrain.cull).toHaveBeenCalledTimes(1);

    deriveFrame.mockReturnValue({ center: { x: 14, y: 9 }, zoom: 1.5 });
    controller.autoFit("second scene");
    expect(deriveFrame).toHaveBeenCalledTimes(2);
    expect(terrain.cull).toHaveBeenCalledTimes(2);
    expect(config.onViewChange).toHaveBeenCalledTimes(2);
    expect(config.onViewChange).toHaveBeenLastCalledWith(expect.objectContaining({ center: { x: 14, y: 9 }, zoom: 1.5 }));
    controller.destroy();
  });

  it("only reports changed settled-follow views, including resized and course-clipped bounds", () => {
    const { config, controller, advance, resize } = harness();
    const viewChange = vi.mocked(config.onViewChange!);
    const openingFocus = { x: 14, y: 9 };
    const follow = { ...config, openingFollow: true, openingFocus };
    controller.initializeDefault();
    controller.update(follow);
    advance(250);
    const followed = viewChange.mock.lastCall![0];
    expect(followed.center).toEqual(openingFocus);

    advance(250);
    expect(viewChange).toHaveBeenCalledTimes(2);

    resize(640, 360);
    expect(viewChange).toHaveBeenCalledTimes(2);
    advance(250);
    const resized = viewChange.mock.lastCall![0];
    expect(viewChange).toHaveBeenCalledTimes(3);
    expect(resized).toMatchObject({ center: followed.center, zoom: followed.zoom, rotation: followed.rotation });
    expect(resized.bounds).not.toEqual(followed.bounds);

    const narrower = { ...config.course, width: 19 };
    controller.update({ ...follow, course: narrower });
    advance(250);
    expect(viewChange).toHaveBeenCalledTimes(4);
    expect(viewChange).toHaveBeenLastCalledWith(expect.objectContaining({
      center: openingFocus,
      bounds: expect.objectContaining({ maxX: 18 }),
    }));

    controller.update({ ...config, course: narrower });
    window.dispatchEvent(keyEvent("d", "KeyD"));
    advance(250);
    expect(viewChange).toHaveBeenCalledTimes(5);
    expect(viewChange.mock.lastCall![0].center).toEqual(controller.snapshot().camera.center);
    expect(viewChange.mock.lastCall![0].center).not.toEqual(openingFocus);
    controller.destroy();
  });

  it("preserves the pre-flyover camera and restores it after a skip", () => {
    const { controller, advance } = harness();
    controller.initializeDefault();
    const before = controller.cameraSnapshot();
    controller.startFlyover([
      { at: 0, x: 4, y: 4, zoom: 1 },
      { at: 1, x: 30, y: 18, zoom: 2 },
    ]);
    advance(1000);
    expect(controller.snapshot().flyover.active).toBe(true);
    controller.endFlyover();
    expect(controller.cameraSnapshot()).toMatchObject({ tcx: before.tcx, tcy: before.tcy, tzoom: before.tzoom });
    expect(controller.snapshot().flyover.active).toBe(false);
    controller.destroy();
  });

  it("owns captured terrain gestures through final-point commit and teardown", () => {
    const { config, controller, element } = harness();
    const commit = vi.fn();
    config.editor.onPreviewTerrainStroke = (points) => ({ affordable: true, acceptedTiles: points } as never);
    config.editor.onCommitTerrainStroke = commit;
    controller.update(config);
    controller.initializeDefault();
    element.dispatchEvent(pointerEvent("pointerdown"));
    element.dispatchEvent(pointerEvent("pointermove", { clientX: 420 }));
    element.dispatchEvent(pointerEvent("pointerup", { clientX: 440 }));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit.mock.calls[0][0].length).toBeGreaterThan(2);
    expect(controller.snapshot().input.editorGesture).toBeNull();
    controller.destroy();
    element.dispatchEvent(pointerEvent("pointerdown"));
    element.dispatchEvent(pointerEvent("pointerup", { clientX: 450 }));
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("cancels a captured stroke without a debit when the material changes", () => {
    const { config, controller, element } = harness();
    const commit = vi.fn();
    config.editor.onPreviewTerrainStroke = (points) => ({ affordable: true, acceptedTiles: points } as never);
    config.editor.onCommitTerrainStroke = commit;
    controller.update(config);
    controller.initializeDefault();
    element.dispatchEvent(pointerEvent("pointerdown"));
    element.dispatchEvent(pointerEvent("pointermove", { clientX: 420 }));
    controller.update({ ...config, editor: { ...config.editor, selectedTerrain: "green" } });
    expect(element.hasPointerCapture(7)).toBe(false);
    element.dispatchEvent(pointerEvent("pointerup", { clientX: 440 }));
    expect(commit).not.toHaveBeenCalled();
    controller.destroy();
  });

  it("gives flyover skip priority over editor Escape", () => {
    const { controller } = harness();
    controller.initializeDefault();
    controller.startFlyover([
      { at: 0, x: 4, y: 4, zoom: 1 },
      { at: 1, x: 8, y: 8, zoom: 1 },
    ]);
    window.dispatchEvent(keyEvent("Escape", "Escape"));
    expect(controller.snapshot().flyover.active).toBe(false);
    controller.destroy();
  });

  it("consumes Escape only while it owns an editor gesture", () => {
    const { config, controller, element, windowTarget } = harness();
    const downstream = vi.fn();
    windowTarget.addEventListener("keydown", downstream);
    config.editor.onPreviewTerrainStroke = (points) => ({ affordable: true, acceptedTiles: points } as never);
    config.editor.onCommitTerrainStroke = vi.fn();
    controller.update(config);
    controller.initializeDefault();
    const idleEscape = keyEvent("Escape", "Escape");
    windowTarget.dispatchEvent(idleEscape);
    expect(downstream).toHaveBeenCalledTimes(1);
    expect(idleEscape.defaultPrevented).toBe(false);
    element.dispatchEvent(pointerEvent("pointerdown"));
    expect(controller.snapshot().input.editorGesture).toBe("terrain");
    const ownedEscape = keyEvent("Escape", "Escape");
    windowTarget.dispatchEvent(ownedEscape);
    expect(ownedEscape.defaultPrevented).toBe(true);
    expect(controller.snapshot().input.editorGesture).toBeNull();
    controller.destroy();
  });

  it("owns fine-green strokes through final-point commit", () => {
    const { config, controller, element } = harness();
    const tiles = config.course.tiles.slice();
    tiles[8 * config.course.width + 12] = "green";
    config.course = { ...config.course, tiles };
    config.editor.mode = "SCULPT";
    config.editor.onPreviewFineGreenStroke = () => ({ surface: {} } as never);
    const commit = vi.fn();
    config.editor.onCommitFineGreenStroke = commit;
    controller.update(config);
    controller.initializeDefault();
    element.dispatchEvent(pointerEvent("pointerdown"));
    element.dispatchEvent(pointerEvent("pointerup", { clientX: 430 }));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit.mock.calls[0][0].length).toBeGreaterThan(1);
    controller.destroy();
  });

  it("owns spline draft and keyboard commit", () => {
    const { config, controller, element } = harness();
    config.editor.terrainTool = "spline";
    config.editor.onPreviewTerrainStroke = (points) => ({ affordable: true, acceptedTiles: points } as never);
    const commit = vi.fn();
    config.editor.onCommitTerrainStroke = commit;
    controller.update(config);
    controller.initializeDefault();
    element.dispatchEvent(pointerEvent("pointerdown"));
    element.dispatchEvent(pointerEvent("pointerdown", { clientX: 430 }));
    window.dispatchEvent(keyEvent("Enter", "Enter"));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(controller.editorPresentation().splineDraft).toEqual([]);
    controller.destroy();
  });

  it("owns surface node drag and affordability-gated delete", () => {
    const { config, controller, element } = harness({ course: editableCourse });
    config.editor.terrainTool = "edit";
    config.editor.onPreviewSurfaceFeatureEdit = () => ({ affordable: true } as never);
    const commit = vi.fn();
    config.editor.onCommitSurfaceFeatureEdit = commit;
    controller.update(config);
    controller.initializeDefault();
    element.dispatchEvent(pointerEvent("pointerdown"));
    element.dispatchEvent(pointerEvent("pointermove", { clientX: 430 }));
    element.dispatchEvent(pointerEvent("pointerup", { clientX: 440 }));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(controller.editorPresentation()).toMatchObject({
      selectedFeatureId: "surface-1", selectedNode: 0, surfaceDraft: null,
    });
    window.dispatchEvent(keyEvent("Delete", "Delete"));
    expect(commit).toHaveBeenCalledTimes(2);
    controller.destroy();
  });

  it.each([
    ["material", { selectedTerrain: "green" }],
    ["mode", { mode: "SCULPT" }],
  ] as const)("cancels a captured surface drag when the %s changes with Edit still selected", (_, changes) => {
    const { config, controller, element } = harness({ course: editableCourse });
    const commit = vi.fn();
    config.editor.terrainTool = "edit";
    config.editor.onPreviewSurfaceFeatureEdit = () => ({ affordable: true } as never);
    config.editor.onCommitSurfaceFeatureEdit = commit;
    controller.update(config);
    controller.initializeDefault();

    element.dispatchEvent(pointerEvent("pointerdown"));
    element.dispatchEvent(pointerEvent("pointermove", { clientX: 430 }));
    expect(element.hasPointerCapture(7)).toBe(true);
    expect(controller.snapshot().input.editorGesture).toBe("surface");
    expect(controller.editorPresentation().surfaceDraft).not.toBeNull();

    controller.update({ ...config, editor: { ...config.editor, ...changes } });
    const afterSwitch = controller.editorPresentation();
    const gestureAfterSwitch = controller.snapshot().input.editorGesture;
    expect(element.hasPointerCapture(7)).toBe(false);
    element.dispatchEvent(pointerEvent("pointermove", { clientX: 435 }));
    element.dispatchEvent(pointerEvent("pointerup", { clientX: 440 }));

    expect(commit).not.toHaveBeenCalled();
    expect(gestureAfterSwitch).toBeNull();
    expect(afterSwitch).toMatchObject({
      selectedFeatureId: "surface-1", selectedNode: 0, surfaceDraft: null, terrainPreview: null,
    });
    controller.destroy();
  });

  it("owns wheel, pan, rotation and stage hover/click arbitration", () => {
    const { config, controller, element, overlay, stageListeners } = harness();
    const primary = vi.fn();
    config.onPrimaryPointer = primary;
    controller.update(config);
    controller.initializeDefault();
    const before = controller.cameraSnapshot();
    element.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), {
      deltaY: -120, deltaMode: 0, clientX: 400, clientY: 300,
    }));
    expect(controller.cameraSnapshot().tzoom).toBeGreaterThan(before.tzoom);
    element.dispatchEvent(pointerEvent("pointerdown", { button: 2 }));
    element.dispatchEvent(pointerEvent("pointermove", { button: 2, clientX: 440 }));
    element.dispatchEvent(pointerEvent("pointerup", { button: 2, clientX: 440 }));
    expect(controller.snapshot().input.panning).toBe(false);
    window.dispatchEvent(keyEvent("e", "KeyE"));
    expect(config.onRotationCommit).toHaveBeenCalledWith(90);
    stageListeners.get("pointermove")?.({ global: { x: 400, y: 300 } } as never);
    expect(overlay.setHover).toHaveBeenCalled();
    stageListeners.get("pointerdown")?.({ button: 0, global: { x: 400, y: 300 } } as never);
    expect(primary).toHaveBeenCalled();
    controller.destroy();
  });

  it("resizes, clears held keys on blur, and tears down active captures", () => {
    const running = harness();
    running.controller.initializeDefault();
    running.resize(640, 360);
    expect(running.controller.viewport()).toEqual({ width: 640, height: 360 });
    window.dispatchEvent(keyEvent("w", "KeyW"));
    expect(running.controller.snapshot().input.heldPanActions).toEqual(["panUp"]);
    window.dispatchEvent(new Event("blur"));
    expect(running.controller.snapshot().input.heldPanActions).toEqual([]);
    running.element.dispatchEvent(pointerEvent("pointerdown", { button: 2 }));
    expect(running.controller.snapshot().input.panning).toBe(true);
    running.controller.destroy();
    expect(running.controller.snapshot().input.panning).toBe(false);

    const editing = harness();
    editing.config.editor.onPreviewTerrainStroke = () => ({ affordable: true } as never);
    editing.config.editor.onCommitTerrainStroke = vi.fn();
    editing.controller.update(editing.config);
    editing.controller.initializeDefault();
    editing.element.dispatchEvent(pointerEvent("pointerdown"));
    expect(editing.controller.snapshot().input.editorGesture).toBe("terrain");
    editing.controller.destroy();
    expect(editing.controller.snapshot().input.editorGesture).toBeNull();
  });
});


describe("saved camera continuity", () => {
  const saved = { center: { x: 20, y: 12 }, zoom: .8, rotation: 90 as const, viewport: { width: 800, height: 600 } };
  it("restores the actual view once, including bearing, and permits later navigation", () => {
    const { controller, config, advance } = harness();
    controller.initializeDefault();
    controller.restoreCamera(saved);
    expect(controller.savedCameraSnapshot()).toEqual(saved);
    expect(controller.snapshot().camera).toMatchObject({ center: saved.center, targetCenter: saved.center, zoom: .8, targetZoom: .8 });
    expect(config.onRotationCommit).toHaveBeenLastCalledWith(90);
    controller.jump({ x: 18, y: 10 });
    advance(1000);
    const moved = controller.snapshot().camera;
    controller.restoreCamera(saved);
    expect(controller.snapshot().camera).toEqual(moved);
    controller.destroy();
  });
  it("fits a saved view from a larger viewport without cropping its original extent", () => {
    const { controller } = harness();
    controller.initializeDefault();
    controller.restoreCamera({ ...saved, viewport: { width: 1600, height: 1200 } });
    expect(controller.snapshot().camera).toMatchObject({ center: saved.center, zoom: .4, targetZoom: .4 });
    controller.destroy();
  });
});

describe("external camera lifecycle", () => {
  const reference = { id: "overview-r0", center: { x: 20, y: 12 }, zoom: 0.5, rotation: 0 as const };

  it("preserves a reference camera across the first initialized update with no external camera", () => {
    const { config, controller, advance } = harness({ cameraState: null });
    controller.initializeDefault();
    controller.applyReferenceCamera(reference);
    const expected = controller.snapshot().camera;

    controller.update({ ...config });
    advance(1);

    expect(controller.snapshot().camera).toEqual(expected);
    expect(config.onViewChange).toHaveBeenLastCalledWith(expect.objectContaining({ center: reference.center, zoom: reference.zoom }));
    controller.destroy();
  });

  it("keeps a reference bookmark in control when a delayed gameplay frame was queued first", () => {
    const measure = vi.fn(() => ({ left: 0, top: 60, right: 344, bottom: 210 }));
    const { controller, advance } = harness({ cameraState: null }, undefined, undefined, measure);
    controller.initializeDefault();
    const endpoints = [{ x: 12, y: 6 }, { x: 30, y: 17 }];
    controller.jump(endpoints[0], endpoints, true);
    controller.applyReferenceCamera({ ...reference, id: "direct-play-r0", zoom: 1.8 });
    const expected = controller.snapshot().camera;
    expect(expected.zoom).toBe(1.8);

    advance(130);

    expect(measure).not.toHaveBeenCalled();
    expect(controller.snapshot().camera).toEqual(expected);
    controller.destroy();
  });

  it("treats null and undefined as the same absence of an external camera", () => {
    const { config, controller, advance } = harness({ cameraState: null });
    controller.initializeDefault();
    controller.update({ ...config });
    controller.applyReferenceCamera(reference);
    const expected = controller.snapshot().camera;

    for (const cameraState of [undefined, null]) {
      controller.update({ ...config, cameraState });
      advance(1);
      expect(controller.snapshot().camera).toEqual(expected);
    }
    controller.destroy();
  });

  it("restores the default frame when an actual external camera is cleared", () => {
    const external = { mode: "hole" as const, center: { x: 20, y: 12 }, zoom: 2, rotationDeg: 0 };
    const { config, controller, advance } = harness({ cameraState: external });
    controller.initializeDefault();
    controller.update({ ...config });
    advance(1);
    expect(controller.snapshot().camera).toMatchObject({ center: external.center, zoom: external.zoom });

    controller.update({ ...config, cameraState: null });
    advance(1);

    expect(controller.snapshot().camera).toMatchObject({ center: { x: 12, y: 8 }, targetCenter: { x: 12, y: 8 }, zoom: 1.25, targetZoom: 1.25 });
    controller.destroy();
  });

  it("fits the whole Classic hole and its downrange redesign targets, even after a narrower resize", () => {
    // The seed 415001 browser trace put all four targets outside an 836px canvas.
    const tee = { x: 59, y: 40 };
    const green = { x: 69, y: 40 };
    const targets = [8214, 8434, 8215, 8213].map(id => ({ x: id % 220, y: Math.floor(id / 220) }));
    const hole = { ...DEFAULT_COURSE.holes[0], tee, green };
    const openingCourse: Course = {
      ...DEFAULT_COURSE, width: 220, height: 140, holes: [hole], obstacles: [],
      tiles: Array(220 * 140).fill("rough"), elevations: Array(220 * 140).fill(0),
    };
    const { config, controller, element, resize, advance } = harness({ course: openingCourse });
    controller.initializeDefault();
    resize(836, 670);
    const originalBounds = computeZoomPreset("fit", openingCourse, hole, 0, 836, 670, 4)!.bounds!;
    const cameraState = computeZoomPreset("fit", openingCourse, hole, 0, 836, 670, 4, targets);
    expect(cameraState!.bounds!.minX).toBeLessThanOrEqual(originalBounds.minX);
    expect(cameraState!.bounds!.minY).toBeLessThanOrEqual(originalBounds.minY);
    expect(cameraState!.bounds!.maxX).toBeGreaterThanOrEqual(originalBounds.maxX);
    expect(cameraState!.bounds!.maxY).toBeGreaterThanOrEqual(originalBounds.maxY);
    controller.update({ ...config, cameraState });
    advance(17);

    const expectVisible = () => {
      const { width, height } = controller.viewport();
      for (const { x, y } of [tee, green, ...targets]) {
        const screen = controller.worldPointToScreen(x + .5, y + .5);
        expect(screen.x, `tile (${x}, ${y}) must be inside the course canvas`).toBeGreaterThan(8);
        expect(screen.x, `tile (${x}, ${y}) must be inside the course canvas`).toBeLessThan(width - 8);
        expect(screen.y).toBeGreaterThan(8);
        expect(screen.y).toBeLessThan(height - 8);
        expect(controller.screenToTile(screen.x, screen.y)).toEqual({ x, y });
      }
    };
    expectVisible();
    resize(390, 844);
    advance(17);
    expectVisible();
    for (const rotation of [90, 180, 270, 0]) {
      window.dispatchEvent(keyEvent("e", "KeyE"));
      expect(controller.snapshot().rotation.committed).toBe(rotation);
      expectVisible();
    }

    element.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), {
      deltaY: -120, deltaMode: 0, clientX: 195, clientY: 422,
    }));
    const manualZoom = controller.snapshot().camera.targetZoom;
    resize(836, 670);
    advance(17);
    expect(controller.snapshot().camera.targetZoom).toBe(manualZoom);
    controller.destroy();
  });
});

describe("committed rotation projection authority", () => {
  for (const animationsEnabled of [false, true]) {
    it(`publishes the completed rotation while the camera is stationary (${animationsEnabled ? "animated" : "instant"})`, () => {
      const { config, controller, advance } = harness();
      controller.update({ ...config, animationsEnabled });
      controller.initializeDefault();
      const camera = controller.snapshot().camera;
      const viewChange = vi.mocked(config.onViewChange!);
      viewChange.mockClear();
      viewChange.mockImplementation((view) => {
        expect(view.rotation).toBe(controller.snapshot().rotation.committed);
        expect(view.center).toEqual(camera.center);
        expect(controller.worldPointToScreen(camera.center.x, camera.center.y)).toEqual({ x: 400, y: 300 });
        expect(controller.screenToTile(400, 300)).toEqual(camera.center);
      });

      window.dispatchEvent(keyEvent("e", "KeyE"));
      if (animationsEnabled) {
        expect(viewChange).not.toHaveBeenCalled();
        advance(125);
        expect(viewChange).not.toHaveBeenCalled();
        // Completion falls inside the 250ms ambient-report interval.
        advance(125);
      }
      expect(controller.snapshot().rotation).toMatchObject({ committed: 90, tweening: false });
      expect(viewChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ rotation: 90 }));
      const reports = controller.snapshot().counters.viewReports;
      advance(250);
      expect(controller.snapshot().counters.viewReports).toBe(reports);
      expect(controller.snapshot().camera).toEqual(camera);
      controller.destroy();
    });
  }

  for (const animationsEnabled of [false, true]) for (const direction of [-1, 1] as const) {
    it(`keeps camera, picking and culling aligned for all bearings (${animationsEnabled ? "animated" : "instant"}, ${direction})`, () => {
      const { config, controller, world, app, overlay, terrain, advance } = harness();
      const nextConfig = { ...config, animationsEnabled };
      controller.update(nextConfig);
      controller.initializeDefault();
      controller.focusTileForTest(12.5, 8.5, .75);
      const initialCamera = controller.snapshot().camera;
      if (!animationsEnabled) {
        vi.mocked(nextConfig.onRotationCommit).mockImplementation((committed) => {
          expect({ x: world.pivot.x, y: world.pivot.y }).toEqual(worldToIso(initialCamera.center.x, initialCamera.center.y, 0, committed));
          expect(controller.worldPointToScreen(initialCamera.center.x, initialCamera.center.y)).toEqual({ x: app.screen.width / 2, y: app.screen.height / 2 });
          expect(controller.screenToTile(app.screen.width / 2, app.screen.height / 2)).toEqual({ x: 12, y: 8 });
        });
      }
      let rotation: IsoRotation = 0;
      for (let turn = 0; turn < 4; turn++) {
        const culls = terrain.cull.mock.calls.length;
        const invalidations = overlay.invalidate.mock.calls.length;
        window.dispatchEvent(keyEvent(direction === 1 ? "e" : "q", direction === 1 ? "KeyE" : "KeyQ"));
        if (animationsEnabled) {
          expect(controller.snapshot().rotation.tweening).toBe(true);
          advance(125);
          expect(world.rotation).not.toBe(0);
          advance(125);
        }
        rotation = nextRotation(rotation, direction);
        expect(nextConfig.onRotationCommit).toHaveBeenLastCalledWith(rotation);
        expect(controller.snapshot().rotation).toMatchObject({ committed: rotation, tweening: false, screenRadians: 0 });
        expect(controller.snapshot().camera).toEqual(initialCamera);
        const pivot = worldToIso(initialCamera.center.x, initialCamera.center.y, 0, rotation);
        expect({ x: world.pivot.x, y: world.pivot.y }).toEqual(pivot);
        expect(controller.worldPointToScreen(initialCamera.center.x, initialCamera.center.y)).toEqual({ x: app.screen.width / 2, y: app.screen.height / 2 });
        expect(controller.screenToTile(app.screen.width / 2, app.screen.height / 2)).toEqual({ x: 12, y: 8 });
        expect(controller.screenToWorldPoint(app.screen.width / 2, app.screen.height / 2)).toEqual(initialCamera.center);
        expect(terrain.cull.mock.calls.length).toBeGreaterThan(culls);
        expect(overlay.invalidate.mock.calls.length).toBeGreaterThan(invalidations);
        expect(terrain.cull).toHaveBeenLastCalledWith(expect.objectContaining({ pivotX: pivot.x, pivotY: pivot.y, scale: initialCamera.zoom, rotation: 0 }));
        const point = controller.worldPointToScreen(14.5, 10.5);
        expect(controller.screenToWorldPoint(point.x, point.y)).toEqual({ x: 14.5, y: 10.5 });
        // React's next config arrives after the immediate commit. It must
        // neither hide a stale pivot nor move the already-correct camera.
        controller.update({ ...nextConfig, rotation });
        expect({ x: world.pivot.x, y: world.pivot.y }).toEqual(pivot);
        expect(controller.worldPointToScreen(initialCamera.center.x, initialCamera.center.y)).toEqual({ x: app.screen.width / 2, y: app.screen.height / 2 });
        expect(controller.snapshot().camera).toEqual(initialCamera);
      }
      controller.destroy();
    });
  }
});

describe("first fairway camera ownership", () => {
  it("clears the paint diamond during Watch and restores hover after leaving it", () => {
    const { controller, config, stageListeners, overlay } = harness();
    controller.initializeDefault();
    const move = () => stageListeners.get("pointermove")?.({ global: { x: 400, y: 300 } } as never);
    move();
    expect(controller.snapshot().input.hover).not.toBeNull();
    controller.update({ ...config, openingWatch: { id: "visit", points: [{ x: 15, y: 15 }] } });
    move();
    expect(overlay.setHover).toHaveBeenLastCalledWith(null);
    expect(controller.snapshot().input.hover).toBeNull();
    controller.update(config);
    move();
    expect(controller.snapshot().input.hover).not.toBeNull();
    controller.destroy();
  });


  it.each([0, 90, 180, 270] as const)("frames retained play at %i°, tolerates resize and restores the editor", (rotation) => {
    const { config, controller, resize } = harness({ rotation });
    controller.autoFit("builder");
    const original = controller.cameraSnapshot();
    const points = [{x: 8, y: 11}, {x: 23, y: 15}];
    const watching = { ...config, openingWatch: { id: "a", points } };
    controller.update(watching);
    const settled = controller.cameraSnapshot();
    controller.update({ ...watching, cameraState: { mode: "hole", center: { x: 2, y: 2 }, zoom: .25, rotationDeg: 0 } });
    expect(controller.cameraSnapshot()).toEqual(settled);
    for (const [width, height] of [[832, 642], [992, 820], [348, 430]]) {
      resize(width, height);
      const frame = controller.cameraSnapshot();
      const pivot = worldToIso(frame.cx, frame.cy, 0, rotation);
      for (const p of points) {
        const q = worldToIso(p.x + .5, p.y + .5, 0, rotation);
        const x = width / 2 + (q.x - pivot.x) * frame.zoom;
        const y = height / 2 + (q.y - pivot.y) * frame.zoom;
        expect(x).toBeGreaterThan(25);
        expect(x).toBeLessThan(width - 25);
        expect(y).toBeGreaterThan(65);
        expect(y).toBeLessThan(height - 90);
      }
    }
    controller.update(config);
    expect(controller.cameraSnapshot()).toMatchObject({cx: original.cx, cy: original.cy});
    expect(controller.cameraSnapshot().zoom).toEqual(original.zoom);
    controller.destroy();
  });
  function greenPair(pin: { x: number; y: number }) {
    const stations = [
      { golferId: "A", lie: { ...pin, x: pin.x - .5 }, finished: false },
      { golferId: "B", lie: pin, finished: false },
    ];
    return { pin, start: stations, end: stations };
  }

  it("holds a close phone view across greenside turns and restores the saved view", () => {
    const { config, controller, resize, advance } = harness({ cameraSmoothing: true });
    controller.initializeDefault();
    resize(390, 844);
    const points = [{ x: 8, y: 11 }, { x: 23, y: 15 }];
    const watch = { ...config, openingWatch: { id: "a", points } };
    controller.update(watch);
    const original = controller.cameraSnapshot();
    expect(original.zoom).toBeLessThan(1);
    const follow = { ...watch, openingFollow: true, openingFocus: points[1] };
    const pair = greenPair(points[1]);
    const putt = { ...follow, openingPair: pair };
    controller.update(follow);
    advance(50);
    expect(controller.cameraSnapshot().tzoom).toBe(original.zoom);
    controller.update(putt);
    advance(50);
    const first = controller.cameraSnapshot();
    expect(first.tzoom).toBe(1.35);
    expect(first.zoom).toBeGreaterThan(original.zoom);
    expect(first.zoom).toBeLessThan(first.tzoom);
    controller.update({ ...putt, openingFocus: { x: 22.8, y: 15 } });
    advance(50);
    expect(controller.cameraSnapshot().tzoom).toBe(first.tzoom);
    // A short chip between putts stays close. An incoming approach, a distant
    // partner or a shot leaving the green still needs the full frame.
    controller.update({ ...putt, openingPair: greenPair({ x: 22.9, y: 15 }) });
    advance(50);
    expect(controller.cameraSnapshot().tzoom).toBe(first.tzoom);
    const separated = [pair.start[0], { ...pair.start[1], lie: points[0] }];
    for (const other of [follow, { ...putt, cameraSmoothing: false },
      { ...putt, openingPair: { ...pair, start: separated } },
      { ...putt, openingPair: { ...pair, end: separated } }]) {
      controller.update(other);
      advance(50);
      expect(controller.cameraSnapshot().tzoom).toBe(original.zoom);
      controller.update(putt);
      advance(50);
    }
    resize(900, 844);
    advance(50);
    expect(controller.cameraSnapshot().tzoom).toBe(original.zoom);
    resize(390, 844);
    advance(50);
    expect(controller.cameraSnapshot().tzoom).toBe(first.tzoom);
    controller.update(watch);
    advance(50);
    expect(controller.cameraSnapshot()).toMatchObject({ tcx: original.tcx, tcy: original.tcy, tzoom: original.tzoom });
    controller.destroy();
  });

  it("frames a diagonal greenside leave through the chip, putt and change of player", () => {
    const { config, controller, resize, advance } = harness({ cameraSmoothing: true });
    controller.initializeDefault();
    resize(390, 844);
    const pin = { x: 23, y: 15 };
    const watch = { ...config, openingWatch: { id: "diagonal", points: [{ x: 9, y: 15 }, pin] } };
    controller.update(watch);
    const fit = controller.cameraSnapshot().tzoom;
    const pair = greenPair(pin);
    const at = (x: number, y: number) => [pair.start[0], { ...pair.start[1], lie: { x: pin.x + x, y: pin.y + y } }];
    const chip = at(-.828, -.135), putt = at(.704, .784), lip = at(.008, .005);
    const follow = (start: typeof chip, end: typeof chip) => {
      controller.update({ ...watch, openingFollow: true, openingFocus: start[1].lie, openingPair: { pin, start, end } });
      advance(80);
      return controller.cameraSnapshot().tzoom;
    };
    expect(fit).toBeLessThan(1.35);
    expect(follow(at(-3, 0), chip)).toBe(fit);
    expect(follow(chip, putt)).toBe(1.35);
    expect(follow(putt, lip)).toBe(1.35);
    expect(follow(lip, pair.end)).toBe(1.35);
    expect(follow(lip, at(0, 1.1))).toBe(fit);
    expect(follow(at(-1.1, 0), lip)).toBe(fit);
    controller.destroy();
  });

  it.each([0, 90, 180, 270] as const)("holds the cup steady as the ball crosses a narrow phone at %i°", rotation => {
    const { config, controller, resize, advance } = harness({ cameraSmoothing: true, rotation });
    controller.initializeDefault();
    resize(280, 640);
    const pin = { x: 23, y: 15 };
    const watch = { ...config, openingWatch: { id: "portrait", points: [{ x: 9, y: 15 }, pin] } };
    controller.update(watch);
    const pair = greenPair(pin);
    const focus = pair.start[0].lie;
    controller.update({ ...watch, openingFollow: true, openingFocus: focus, openingPair: pair });
    for (let i = 0; i < 20; i++) advance(100);
    const cup = () => controller.worldPointToScreen(pin.x + .5, pin.y + .5);
    expect(cup().x).toBeCloseTo(140, 1);
    const before = cup();
    controller.update({ ...watch, openingFollow: true, openingFocus: { x: pin.x + .7, y: pin.y + .78 }, openingPair: pair });
    advance(100);
    expect(cup()).toEqual(before);
    controller.destroy();
  });

  it.each([0, 90, 180, 270] as const)("holds Follow through the final receipt, then restores the editor at %i°", rotation => {
    const { config, controller, resize, advance } = harness({ cameraSmoothing: true, rotation });
    controller.initializeDefault();
    resize(348, 802);
    const original = controller.cameraSnapshot();
    const pin = { x: 23, y: 15 };
    const watch = { ...config, openingWatch: { id: "last", points: [{ x: 9, y: 15 }, pin] } };
    controller.update(watch);
    const pair = greenPair(pin);
    const final = { ...config, openingFollow: true, openingFocus: pin,
      openingPair: { ...pair, end: pair.end.map(p => ({ ...p, finished: true })) } };
    controller.update({ ...final, openingWatch: watch.openingWatch });
    for (let i = 0; i < 20; i++) advance(100);
    const before = controller.cameraSnapshot();
    expect(before.zoom).toBeCloseTo(1.35);
    // The controls change to Review reactions while Follow is still on.
    controller.update(final);
    expect(controller.cameraSnapshot()).toEqual(before);
    for (let i = 0; i < 20; i++) advance(100);
    expect(controller.cameraSnapshot()).toEqual(before);
    controller.update(config);
    expect(controller.cameraSnapshot()).toMatchObject({ cx: original.tcx, cy: original.tcy, zoom: original.tzoom });
    controller.destroy();
  });

  it("keeps the final cup centered after a player rotates before following", () => {
    const { config, controller, resize, advance } = harness({ cameraSmoothing: true, animationsEnabled: false });
    controller.initializeDefault();
    resize(348, 802);
    const pin = { x: 23, y: 15 };
    const openingWatch = { id: "turn", points: [{ x: 9, y: 15 }, pin] };
    controller.update({ ...config, openingWatch });
    window.dispatchEvent(keyEvent("q", "KeyQ"));
    expect(controller.snapshot().rotation.committed).toBe(270);
    const pair = greenPair(pin);
    const final = { ...config, rotation: 270 as const, openingFollow: true, openingFocus: pin,
      openingPair: { ...pair, end: pair.end.map(p => ({ ...p, finished: true })) } };
    controller.update({ ...final, openingWatch });
    for (let i = 0; i < 20; i++) advance(100);
    const cup = () => controller.worldPointToScreen(pin.x + .5, pin.y + .5);
    const before = cup();
    expect(before.x).toBeCloseTo(174);
    controller.update(final);
    for (let i = 0; i < 20; i++) advance(100);
    expect(cup()).toEqual(before);
    controller.destroy();
  });

  it("keeps a tighter phone view and yields to manual zoom during a putt", () => {
    const onOpeningFollowCanceled = vi.fn();
    const { config, controller, element, resize, advance } = harness({ cameraSmoothing: true, onOpeningFollowCanceled });
    controller.initializeDefault();
    resize(390, 844);
    const openingFocus = { x: 18, y: 12 };
    const watch = { ...config, openingWatch: { id: "short", points: [openingFocus] } };
    controller.update(watch);
    const original = controller.cameraSnapshot().tzoom;
    expect(original).toBeGreaterThan(1.35);
    controller.update({ ...watch, openingPair: greenPair(openingFocus), openingFollow: true, openingFocus });
    advance(100);
    expect(controller.cameraSnapshot().tzoom).toBe(original);
    element.dispatchEvent(pointerEvent("wheel", { deltaY: 120, deltaMode: 0 }));
    expect(onOpeningFollowCanceled).toHaveBeenCalledOnce();
    const manual = controller.cameraSnapshot().tzoom;
    expect(manual).toBeLessThan(original);
    controller.update(watch);
    advance(100);
    expect(controller.cameraSnapshot().tzoom).toBe(manual);
    controller.destroy();
  });

  it("hands the camera to the player immediately after a wheel gesture", () => {
    const { config, controller, element, advance } = harness();
    controller.autoFit("builder");
    const watch = { ...config, openingWatch: { id: "a", points: [{ x: 18, y: 12 }] } };
    controller.update(watch);
    element.dispatchEvent(pointerEvent("wheel", { deltaY: -120, deltaMode: 0 }));
    advance(100);
    const manual = controller.cameraSnapshot();
    controller.update(watch);
    controller.update(config);
    expect(controller.cameraSnapshot()).toEqual(manual);
    controller.destroy();
  });
});
