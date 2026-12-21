import { describe, expect, it, vi } from "vitest";
import type * as PIXI from "pixi.js";
import { DEFAULT_STATE } from "../../../game/gameState";
import { getPinPosition } from "../../../game/models/courseSetup";
import type { Hole, Point } from "../../../game/models/types";
import { deriveCourseSceneCamera } from "../../../game/render/courseSceneCamera";
import { deriveCourseSceneComposition } from "../../../game/render/courseSceneComposition";
import { tileCenterIso, unrotateWorld } from "../../../game/render/iso";
import { entityDepth } from "../../../game/render/objectPlacement";
import { createM23CourseSetupReferenceCourse } from "../../../game/testing/referenceCourse";
import type { RenderSnapshot } from "../RenderSnapshot";
import { createHoleMarkersSceneSystem } from "./holeMarkersScene";
import { teeWalkClearance } from "./teeDecks";

interface FakeDisplay {
  parent: FakeContainer | null;
  destroyed: boolean;
  visible: boolean;
}

interface FakeContainer extends FakeDisplay {
  children: FakeDisplay[];
  label?: string;
  addChild: (...children: FakeDisplay[]) => void;
  removeChild: (child: FakeDisplay) => void;
  destroy: ReturnType<typeof vi.fn>;
}

function container(): FakeContainer {
  const value: FakeContainer = {
    parent: null,
    destroyed: false,
    visible: true,
    children: [],
    addChild: (...children) => {
      for (const child of children) {
        child.parent?.removeChild(child);
        child.parent = value;
        value.children.push(child);
      }
    },
    removeChild: (child) => {
      value.children = value.children.filter((candidate) => candidate !== child);
      if (child.parent === value) child.parent = null;
    },
    destroy: vi.fn(() => { value.destroyed = true; }),
  };
  return value;
}

function graphics() {
  const value = {
    parent: null as FakeContainer | null,
    destroyed: false,
    visible: true,
    label: "",
    zIndex: 0,
    position: { x: 0, y: 0, set: vi.fn(function (this: Point, x: number, y: number) { this.x = x; this.y = y; }) },
    clear: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    circle: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    poly: vi.fn(),
    destroy: vi.fn(() => { value.destroyed = true; }),
  };
  return value;
}

const HOLE: Hole = {
  id: "hole-1",
  tee: { x: 2, y: 3 },
  green: { x: 8, y: 9 },
  teeBoxes: {
    forward: { x: 1, y: 3 },
    member: { x: 2, y: 3 },
    championship: { x: 3, y: 3 },
  },
  pinPositions: {
    A: { x: 8, y: 9 },
    B: { x: 9, y: 9 },
    C: { x: 8, y: 10 },
  },
  parMode: "AUTO",
};

function snapshot(overrides: Partial<RenderSnapshot> = {}): RenderSnapshot {
  const course = { ...DEFAULT_STATE.course, holes: [HOLE], activePinRotation: "B" as const };
  return {
    course,
    obstacles: course.obstacles,
    effectiveTiles: course.tiles,
    holes: course.holes,
    draftTee: { x: 4, y: 5 },
    draftGreen: { x: 6, y: 7 },
    rotation: 0,
    graphicsQuality: "high",
    colorVision: "standard",
    reducedMotion: false,
    animationsEnabled: true,
    showObstacles: true,
    showMarkers: true,
    selectedTeeSet: "member",
    flagColor: "#d9534f",
    atlasRevision: 1,
    surveyMode: false,
    worldSeed: 42,
    surfaceHeightAt: () => 0,
    revisions: {
      atmosphere: 0,
      surfaceCare: 0,
      structuresProps: 0,
      playerProCollection: 0,
      naturalProps: 0,
      holeMarkers: 1,
      overlaysDiagnostics: 0,
      estateSurvey: 0,
    },
    ...overrides,
  };
}

describe("hole marker scene ownership", () => {
  it("keeps the B/C live flag, active cup, and normal route on the same authored pin", () => {
    const decals = container();
    const objects = container();
    const scene = createHoleMarkersSceneSystem(
      decals as unknown as PIXI.Container,
      objects as unknown as PIXI.Container,
      { createGraphics: () => graphics() as unknown as PIXI.Graphics },
    );
    const source = createM23CourseSetupReferenceCourse();
    const composition = deriveCourseSceneComposition({ course: source, seed: 1202 });
    for (const activePinRotation of ["B", "C"] as const) {
      vi.clearAllMocks();
      const course = { ...source, activePinRotation };
      const render = snapshot({
        course,
        holes: course.holes,
        draftTee: null,
        draftGreen: null,
        rotation: 90,
        surfaceHeightAt: () => 2,
      });
      scene.update?.(render);
      const pin = getPinPosition(course.holes[0], activePinRotation)!;
      const center = tileCenterIso(pin.x, pin.y, 2, render.rotation);
      const flag = objects.children[0] as ReturnType<typeof graphics>;
      expect(flag.position.set).toHaveBeenCalledWith(center.x, center.y);
      expect(flag.zIndex).toBeCloseTo(entityDepth(pin.x + 0.5, pin.y + 0.5, 2, render.rotation) + 0.05);

      const activeCup = (decals.children as ReturnType<typeof graphics>[]).find((marker) => marker.fill.mock.calls
        .some(([fill]) => typeof fill === "object" && fill.color === 0x112e25 && fill.alpha === 1));
      expect(activeCup).toBeDefined();
      expect(activeCup!.ellipse).toHaveBeenCalledWith(center.x, center.y, 3.2, 1.6);
      const frame = deriveCourseSceneCamera({
        course,
        composition,
        activeHoleIndex: 0,
        viewport: { width: 800, height: 500 },
        rotation: 90,
        mode: "normal",
      });
      expect(frame.route.at(-1)).toEqual(pin);
    }
  });

  it("tends the active flag through the close stroke, then restores it without touching the cup", () => {
    const decals = container(), objects = container();
    const scene = createHoleMarkersSceneSystem(decals as unknown as PIXI.Container, objects as unknown as PIXI.Container,
      { createGraphics: () => graphics() as unknown as PIXI.Graphics });
    const from = { x: 9.8, y: 9 }, rest = { x: 9, y: 9 };
    scene.create?.(snapshot({ openingMarker: {
      previewId: "preview", golferId: "first", golferName: "Lee", shotId: "chip",
      shot: { shotNumber: 2, club: "Chip", intent: "approach", from, landing: rest, rest, lieAfter: "cup", penaltyStrokes: 0 },
      index: 1, total: 2, progress: .2, golfer: from, ball: from, landing: rest, rest, complete: false,
    } }));
    const flag = objects.children[0] as ReturnType<typeof graphics>;
    scene.tick(120);
    expect(flag.ellipse).not.toHaveBeenCalled();
    expect(flag.poly).not.toHaveBeenCalled();
    scene.update?.(snapshot());
    expect(flag.poly).toHaveBeenCalled();
    expect(scene.flagCount()).toBe(1);
    scene.destroy?.();
  });

  it.each([0, 90, 180, 270] as const)("tends only the practice flag behind a bag at %i° and restores it on departure", rotation => {
    const decals = container(), objects = container();
    const scene = createHoleMarkersSceneSystem(decals as unknown as PIXI.Container, objects as unknown as PIXI.Container,
      { createGraphics: () => graphics() as unknown as PIXI.Graphics });
    const green = { x: 12, y: 9 };
    scene.create?.(snapshot({ rotation, showMarkers: false, animationsEnabled: false, holes: [
      { ...HOLE, pinPositions: { B: green } }, { ...HOLE, id: "neighbor", pinPositions: { B: { x: 16, y: 9 } } },
    ] }));
    const [flag, other] = objects.children as ReturnType<typeof graphics>[];
    const cup = decals.children[0] as ReturnType<typeof graphics>;
    const pin = tileCenterIso(green.x, green.y, 0, rotation);
    const bag = { x: pin.x - 5, y: pin.y - 22, width: 11, height: 18 };
    flag.lineTo.mockClear();
    flag.poly.mockClear();
    other.poly.mockClear();
    scene.tick(10, [], undefined, [bag]);
    expect(flag.lineTo).not.toHaveBeenCalled();
    expect(flag.poly).not.toHaveBeenCalled();
    expect(flag.circle).not.toHaveBeenCalled();
    expect(cup.visible).toBe(true);
    expect(cup.ellipse).toHaveBeenCalledWith(pin.x, pin.y, 3.2, 1.6);
    expect(other.poly).toHaveBeenCalled();
    scene.tick(20, [], undefined, []);
    expect(flag.lineTo).toHaveBeenCalledWith(0, -46);
    expect(flag.poly).toHaveBeenCalled();
    expect(decals.children[0]).toBe(cup);
    expect(cup.clear).toHaveBeenCalledTimes(1);
    expect(scene.rebuildCount()).toBe(1);
    scene.destroy?.();
  });

  it.each([0, 90, 180, 270] as const)("lifts the pin once as the pair walks into a close stroke at %i°", rotation => {
    const decals = container(), objects = container();
    const pin = { x: 9, y: 9 }, from = { x: 1, y: 9 }, rest = { x: 8.5, y: 9 };
    const next = { golferId: "second", lie: rest, aim: pin, finished: false };
    const frame = {
      previewId: "visit", golferId: "first", golferName: "Lee", shotId: "drive",
      shot: { shotNumber: 1, club: "7 Iron", intent: "approach" as const, from, landing: rest, rest,
        lieAfter: "rough" as const, penaltyStrokes: 0 },
      index: 1, total: 4, progress: 1, golfer: from, ball: rest, landing: rest, rest, complete: false,
      pair: { pin, start: [], end: [next] }, transferDurationMs: 14000, transferProgress: .2,
    };
    const scene = createHoleMarkersSceneSystem(decals as unknown as PIXI.Container, objects as unknown as PIXI.Container,
      { createGraphics: () => graphics() as unknown as PIXI.Graphics, readOpeningMarker: () => frame });
    const view = snapshot({ rotation, showMarkers: false, openingMarker: { ...frame },
      holes: [HOLE, { ...HOLE, id: "other", pinPositions: { B: { x: 12, y: 9 } } }] });
    scene.create?.(view);
    const [flag, other] = objects.children as ReturnType<typeof graphics>[];
    const cup = decals.children[0] as ReturnType<typeof graphics>;
    const center = tileCenterIso(pin.x, pin.y, 0, rotation);
    expect(cup.ellipse).toHaveBeenCalledWith(center.x, center.y, 3.2, 1.6);
    const sample = (progress: number) => {
      frame.transferProgress = progress;
      vi.clearAllMocks();
      scene.tick(10);
      expect(other.poly).toHaveBeenCalled();
      expect(decals.children[0]).toBe(cup);
      expect(cup.visible).toBe(true);
      expect(cup.clear).not.toHaveBeenCalled();
      expect(flag.ellipse).not.toHaveBeenCalled();
      const cloth = flag.fill.mock.calls.find(([ink]) => ink.color === "#d9534f");
      return cloth?.[0].alpha ?? 0;
    };
    expect(sample(.2)).toBe(1);
    expect(sample(.75)).toBeGreaterThan(0);
    expect(sample(.75)).toBeLessThan(1);
    for (const t of [.8, .9, 1]) expect(sample(t)).toBe(0);
    expect(sample(.4)).toBe(1);
    frame.progress = .95;
    expect(sample(.95)).toBe(1);
    frame.progress = 1;
    next.lie = from;
    expect(sample(.95)).toBe(1);
    next.lie = rest;
    frame.transferDurationMs = 1800;
    expect(sample(.59)).toBe(1);
    expect(sample(.75)).toBe(0);
    expect(scene.rebuildCount()).toBe(1);
    scene.update?.({ ...view, reducedMotion: true });
    expect(sample(.95)).toBe(1);
    scene.destroy?.();
  });

  it("leaves a bare cup only on the Pro putting hole and restores the flag on the next tick", () => {
    const objects = container();
    const scene = createHoleMarkersSceneSystem(container() as unknown as PIXI.Container, objects as unknown as PIXI.Container,
      { createGraphics: () => graphics() as unknown as PIXI.Graphics });
    scene.create?.(snapshot({ showMarkers: false, animationsEnabled: false, holes: [HOLE, { ...HOLE, id: "neighbor" }] }));
    const [flag, neighbor] = objects.children as ReturnType<typeof graphics>[];
    flag.poly.mockClear();
    neighbor.poly.mockClear();
    scene.tick(10, [], HOLE.id);
    expect(flag.ellipse).not.toHaveBeenCalled();
    expect(flag.poly).not.toHaveBeenCalled();
    expect(neighbor.poly).toHaveBeenCalled();
    scene.tick(20, []);
    expect(flag.poly).toHaveBeenCalled();
    expect(scene.rebuildCount()).toBe(1);
    scene.destroy?.();
  });

  it.each([0, 90, 180, 270] as const)("keeps a clear live pin until retrieval in rotation %s", rotation => {
    const decals = container(), objects = container();
    const scene = createHoleMarkersSceneSystem(decals as unknown as PIXI.Container, objects as unknown as PIXI.Container,
      { createGraphics: () => graphics() as unknown as PIXI.Graphics });
    scene.create?.(snapshot({ rotation, showMarkers: false, animationsEnabled: false }));
    const flag = objects.children[0] as ReturnType<typeof graphics>;
    const cup = decals.children[0] as ReturnType<typeof graphics>;
    const clear = unrotateWorld(.8, 0, rotation);
    const golfer = { x: 9 + clear.x, y: 9 + clear.y, currentHoleId: HOLE.id, shot: "putt" as const };
    flag.poly.mockClear();
    scene.tick(10, [golfer]);
    expect(flag.poly).toHaveBeenCalled();
    flag.poly.mockClear();
    const behind = unrotateWorld(-.6, -.6, rotation);
    scene.tick(15, [{ ...golfer, x: 9 + behind.x, y: 9 + behind.y }]);
    expect(flag.poly).not.toHaveBeenCalled();
    scene.tick(20, [{ ...golfer, shot: null, greenAction: { kind: "pickup" } }]);
    expect(flag.poly).not.toHaveBeenCalled();
    expect(flag.ellipse).not.toHaveBeenCalled();
    expect(cup.visible).toBe(true);
    expect(cup.clear).toHaveBeenCalledOnce();
    scene.tick(30, [{ ...golfer, shot: null, currentHoleId: "other" }]);
    expect(flag.poly).toHaveBeenCalled();
    scene.destroy?.();
  });

  it("tends a live group's flag while the golfer is by the cup and restores it on departure", () => {
    const decals = container(), objects = container();
    const scene = createHoleMarkersSceneSystem(decals as unknown as PIXI.Container, objects as unknown as PIXI.Container,
      { createGraphics: () => graphics() as unknown as PIXI.Graphics });
    scene.create?.(snapshot({ animationsEnabled: false }));
    const flag = objects.children[0] as ReturnType<typeof graphics>;
    const golfer = { x: 9.8, y: 9, currentHoleId: HOLE.id };
    flag.poly.mockClear();
    scene.tick(10, [golfer]);
    scene.tick(20, [{ ...golfer, x: 9 }]);
    expect(flag.poly).not.toHaveBeenCalled();
    expect(flag.ellipse).not.toHaveBeenCalled();
    const leaving = { ...golfer, currentHoleId: "other",
      ballMotion: { identity: { holeId: HOLE.id! }, events: [{ kind: "hole_out" }] } };
    scene.tick(25, [leaving]);
    expect(flag.poly).not.toHaveBeenCalled();
    scene.tick(26, [{ ...leaving, x: 14 }]);
    expect(flag.poly).toHaveBeenCalled();
    flag.poly.mockClear();
    scene.tick(30, [{ ...golfer, currentHoleId: "other" }]);
    expect(flag.poly).toHaveBeenCalled();
    flag.poly.mockClear();
    scene.tick(40, []);
    expect(flag.poly).toHaveBeenCalled();
    expect(scene.rebuildCount()).toBe(1);
    scene.destroy?.();
  });

  it("tends only an overlapping foreground pennant beyond the usual cup radius", () => {
    const decals = container(), objects = container();
    const scene = createHoleMarkersSceneSystem(decals as unknown as PIXI.Container, objects as unknown as PIXI.Container,
      { createGraphics: () => graphics() as unknown as PIXI.Graphics });
    const behind = { x: 10.03, y: 10.24, currentHoleId: HOLE.id };
    scene.create?.(snapshot({ rotation: 180 }));
    const flag = objects.children[0] as ReturnType<typeof graphics>;
    flag.poly.mockClear();
    scene.tick(10, [behind]);
    expect(flag.poly).not.toHaveBeenCalled();
    expect(flag.ellipse).not.toHaveBeenCalled();
    scene.tick(20, [{ ...behind, currentHoleId: "other" }]);
    expect(flag.poly).toHaveBeenCalled();
    flag.poly.mockClear();
    scene.tick(30, [{ ...behind, x: 11.5 }]);
    expect(flag.poly).toHaveBeenCalled();
    flag.poly.mockClear();
    scene.tick(40, [{ ...behind, x: 8, y: 8 }]);
    expect(flag.poly).toHaveBeenCalled();
    scene.destroy?.();
  });

  it("pools marker graphics, retains flags, and removes stale holes", () => {
    const decals = container();
    const objects = container();
    const created: ReturnType<typeof graphics>[] = [];
    const scene = createHoleMarkersSceneSystem(
      decals as unknown as PIXI.Container,
      objects as unknown as PIXI.Container,
      {
        createGraphics: () => {
          const value = graphics();
          created.push(value);
          return value as unknown as PIXI.Graphics;
        },
      },
    );

    scene.create?.(snapshot());
    expect(scene.markerCount()).toBe(8);
    expect(scene.flagCount()).toBe(1);
    expect(decals.children).toHaveLength(8);
    const createdAfterFirstRender = created.length;

    const routeOverlay = graphics();
    decals.addChild(routeOverlay);

    scene.update?.(snapshot({ selectedTeeSet: "forward" }));
    expect(scene.markerCount()).toBe(8);
    expect(scene.flagCount()).toBe(1);
    expect(created).toHaveLength(createdAfterFirstRender);
    expect(decals.children[0]).toBe(routeOverlay);

    scene.update?.(snapshot({ holes: [], draftTee: null, draftGreen: null }));
    expect(scene.markerCount()).toBe(0);
    expect(scene.flagCount()).toBe(0);
    expect(objects.children).toHaveLength(0);
  });

  it("keeps flags independent of marker visibility and destroys all ownership", () => {
    const decals = container();
    const objects = container();
    const created: ReturnType<typeof graphics>[] = [];
    const scene = createHoleMarkersSceneSystem(
      decals as unknown as PIXI.Container,
      objects as unknown as PIXI.Container,
      {
        createGraphics: () => {
          const value = graphics();
          created.push(value);
          return value as unknown as PIXI.Graphics;
        },
      },
    );

    scene.create?.(snapshot({ showMarkers: false, animationsEnabled: false }));
    expect(scene.markerCount()).toBe(1);
    expect(decals.children).toHaveLength(1);
    const cup = decals.children[0] as ReturnType<typeof graphics>;
    expect(cup.ellipse).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 3.2, 1.6);
    expect(cup.stroke).toHaveBeenCalledWith({ width: .65, color: 0xfff8d9, alpha: .6 });
    expect(scene.flagCount()).toBe(1);
    const flag = created.at(-1)!;
    expect(flag.ellipse).not.toHaveBeenCalled();
    expect(flag.circle).not.toHaveBeenCalled();
    expect(flag.lineTo).toHaveBeenCalledWith(0, -46);
    expect(flag.poly).toHaveBeenCalledWith(expect.arrayContaining([18, expect.any(Number), 23]));
    scene.tick(2_000);
    expect(flag.clear).toHaveBeenCalledTimes(2);

    scene.destroy?.();
    expect(decals.children).toHaveLength(0);
    expect(objects.children).toHaveLength(0);
    expect(created.every((display) => display.destroyed)).toBe(true);
  });
});

describe("grounded tee groups", () => {
  it("keeps every tee visible while following the actual set at address without a rebuild", () => {
    const decals = container();
    const scene = createHoleMarkersSceneSystem(decals as unknown as PIXI.Container, container() as unknown as PIXI.Container,
      { createGraphics: () => graphics() as unknown as PIXI.Graphics });
    scene.create?.(snapshot());
    const opacity = () => decals.children.slice(0,3).map(g => (g as unknown as PIXI.Graphics).alpha);
    scene.tick(100, [{x: 3, y: 3, teeSet: "championship", currentHoleId: HOLE.id}]);
    expect(opacity()).toEqual([.73,.73,1]);
    scene.tick(160, [{x: 1, y: 3, teeSet: "forward", currentHoleId: HOLE.id}]);
    expect(opacity()).toEqual([1,.73,.73]);
    scene.tick(220, [{x: 1, y: 3, teeSet: "forward", currentHoleId: "neighbor"}]);
    expect(opacity()).toEqual([1,1,1]);
    expect(scene.rebuildCount()).toBe(1);
    scene.destroy?.();
  });

  it("centres all marker pairs on the real tee and faces the first waypoint at all bearings", () => {
    for (const rotation of [0,90,180,270] as const) {
      const decals = container();
      const scene = createHoleMarkersSceneSystem(decals as unknown as PIXI.Container, container() as unknown as PIXI.Container,
        { createGraphics: () => graphics() as unknown as PIXI.Graphics });
      const hole = { ...HOLE, waypoints: [{x: 8, y: 3}] };
      const frame = snapshot({ holes: [hole], surfaceHeightAt: () => 2, rotation, graphicsQuality: "low" });
      const before = JSON.stringify(frame.holes);
      scene.create?.(frame);
      const member = decals.children[1] as unknown as ReturnType<typeof graphics>;
      const centre = tileCenterIso(2,3,2,rotation);
      const coords = member.poly.mock.calls[1][0] as number[];
      expect((Math.max(...coords.filter((_, i)=>!(i%2))) + Math.min(...coords.filter((_, i)=>!(i%2)))) / 2).toBeCloseTo(centre.x);
      expect((Math.max(...coords.filter((_, i)=>i%2)) + Math.min(...coords.filter((_, i)=>i%2))) / 2).toBeCloseTo(centre.y);
      const [[x1,y1],[x2,y2]] = member.circle.mock.calls;
      expect(Math.abs((x1-x2) / (y1-y2))).toBeCloseTo(2);
      expect(JSON.stringify(frame.holes)).toBe(before);
      scene.destroy?.();
    }
  });
});

describe("short mown tee walks", () => {
  it("keeps the intervening terrain, another hole, slopes and facilities authoritative", () => {
    const frame = snapshot(), a = { x: 3, y: 4 }, b = { x: 8, y: 4 };
    const course = { ...frame.course, buildings: [], decorations: [], estate: undefined, property: undefined };
    const tiles = Array<"rough"|"sand"|"water"|"tee">(course.width * course.height).fill("rough");
    const walkway = { ...frame, course, effectiveTiles: tiles, obstacles: [], holes: [] };
    expect(teeWalkClearance(walkway)(a,b,0)).toBe(true);
    expect(teeWalkClearance(walkway)(a,{x: 20, y: 4},0)).toBe(false);
    for (const t of ["sand","water"] as const) {
      tiles[course.width * 4 + 5] = t;
      expect(teeWalkClearance(walkway)(a,b,0)).toBe(false);
    }
    tiles[course.width * 4 + 5] = "tee";
    const neighbor = { ...HOLE, teeBoxes: { member: {x:5,y:4} } };
    expect(teeWalkClearance({ ...walkway, holes: [HOLE, neighbor] })(a,b,0)).toBe(false);
    expect(teeWalkClearance({ ...walkway, course: { ...course, buildings: [{x: 5, y: 4, type: "clubhouse"}] } })(a,b,0)).toBe(false);
    expect(teeWalkClearance({ ...walkway, surfaceHeightAt: x => x > 5 ? 2 : 0 })(a,b,0)).toBe(false);
  });
});
