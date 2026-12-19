import { describe, expect, it, vi } from "vitest";
import type * as PIXI from "pixi.js";
import { DEFAULT_STATE, type GameState } from "../../../game/gameState";
import type { PropertyAsset, ResidentialUnit } from "../../../game/property/types";
import { isoDepth, worldToIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";
import { SceneSystemHost } from "../SceneSystemHost";
import { createPropertyAssetsSceneSystem } from "./propertyAssetsScene";
import { propertyBuildings } from "./propertyGround";
import { arrivalSections } from "./arrivalPaving";
import { drawFirstFairwayArrival, drawClubhouseWalk } from "./firstFairwayArrival";

interface FakeDisplay {
  parent: FakeContainer | null;
  destroyed: boolean;
}

interface FakeContainer extends FakeDisplay {
  children: FakeDisplay[];
  addChild: (...children: FakeDisplay[]) => void;
  removeChild: (child: FakeDisplay) => void;
}

type Operation = readonly [string, ...unknown[]];

interface FakeGraphics extends FakeDisplay {
  zIndex: number;
  operations: Operation[];
  poly: ReturnType<typeof vi.fn>;
  fill: ReturnType<typeof vi.fn>;
  stroke: ReturnType<typeof vi.fn>;
  roundRect: ReturnType<typeof vi.fn>;
  rect: ReturnType<typeof vi.fn>;
  circle: ReturnType<typeof vi.fn>;
  moveTo: ReturnType<typeof vi.fn>;
  lineTo: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

function container(): FakeContainer {
  const value: FakeContainer = {
    parent: null,
    destroyed: false,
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
  };
  return value;
}

function graphics(): FakeGraphics {
  const operations: Operation[] = [];
  const value: FakeGraphics = {
    parent: null,
    destroyed: false,
    zIndex: 0,
    operations,
    poly: vi.fn((...args: unknown[]) => { operations.push(["poly", ...args]); return value; }),
    fill: vi.fn((...args: unknown[]) => { operations.push(["fill", ...args]); return value; }),
    stroke: vi.fn((...args: unknown[]) => { operations.push(["stroke", ...args]); return value; }),
    roundRect: vi.fn((...args: unknown[]) => { operations.push(["roundRect", ...args]); return value; }),
    rect: vi.fn((...args: unknown[]) => { operations.push(["rect", ...args]); return value; }),
    circle: vi.fn((...args: unknown[]) => { operations.push(["circle", ...args]); return value; }),
    moveTo: vi.fn((...args: unknown[]) => { operations.push(["moveTo", ...args]); return value; }),
    lineTo: vi.fn((...args: unknown[]) => { operations.push(["lineTo", ...args]); return value; }),
    destroy: vi.fn(() => { value.destroyed = true; }),
  };
  return value;
}

function asset(
  id: string,
  kind: PropertyAsset["kind"],
  category: PropertyAsset["category"],
  x: number,
  overrides: Partial<PropertyAsset> = {},
): PropertyAsset {
  return {
    id,
    kind,
    name: id,
    category,
    tier: 2,
    x,
    y: 1,
    width: 4,
    height: 4,
    capacity: 8,
    condition: 0.75,
    price: 10,
    enabled: true,
    ...overrides,
  };
}

const ASSETS: PropertyAsset[] = [
  asset("homes", "houses", "community", 1, { tenure: "sold" }),
  asset("closed-lodge", "lodge", "resort", 10, { enabled: false }),
  asset("open-hotel", "hotel", "resort", 20),
  asset("shuttle", "shuttle", "access", 30),
  asset("practice", "driving_range", "practice", 40, {
    route: { id: "route", points: [{ x: 40, y: 1 }, { x: 42, y: 2 }] },
    stations: [
      { id: "target", kind: "target", x: 41, y: 1, capacity: 1 },
      { id: "tee", kind: "tee", x: 42, y: 2, capacity: 1 },
    ],
    constructionDaysRemaining: 2,
  }),
  asset("parking", "parking", "access", 50),
  asset("netting", "netting", "safety", 60, { tier: 3 }),
  asset("screening", "screening", "safety", 70, { coverageHeight: 9 }),
  asset("fence", "safety_fence", "safety", 80),
  asset("berm", "berm", "safety", 90),
  asset("sign", "warning_signage", "safety", 100),
];

const UNITS: ResidentialUnit[] = [
  {
    id: "occupied",
    developmentId: "development",
    assetId: "homes",
    lotNumber: 1,
    type: "detached_home",
    status: "sold",
    tenure: "private",
    householdId: "household",
    marketValue: 100,
  },
  {
    id: "vacant",
    developmentId: "development",
    assetId: "homes",
    lotNumber: 2,
    type: "detached_home",
    status: "vacant",
    tenure: "private",
    marketValue: 100,
  },
];

function snapshot(
  revision: number,
  assets: PropertyAsset[] = ASSETS,
  surfaceHeightAt: RenderSnapshot["surfaceHeightAt"] = (x, y) => x + y,
): RenderSnapshot {
  const property = DEFAULT_STATE.course.property!;
  const course = {
    ...DEFAULT_STATE.course,
    property: { ...property, assets, units: UNITS },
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
    surfaceHeightAt,
    hasResortServicePressure: true,
    revisions: {
      atmosphere: 0,
      surfaceCare: 0,
      structuresProps: 0,
      playerProCollection: 0,
      naturalProps: 0,
      propertyAssets: revision,
      overlaysDiagnostics: 0,
      estateSurvey: 0,
    },
  };
}

function hasOperation(graphic: FakeGraphics, name: string, argument: unknown): boolean {
  return graphic.operations.some(([operation, first]) => operation === name && expect.objectContaining(argument as object).asymmetricMatch(first));
}

describe("property asset scene ownership", () => {
  it("grounds existing parking on every theme and preserves walk coordinates through rotation", () => {
    const objects = container();
    const scene = createPropertyAssetsSceneSystem(objects as unknown as PIXI.Container, {
      createGraphics: () => graphics() as unknown as PIXI.Graphics,
    });
    const parking = asset("property-parking-starter", "parking", "access", 3, {
      surface: "gravel", width: 6, height: 5,
      pedestrianRoute: { id: "starter-arrival-pedestrian", points: [{ x: 5, y: 1 }, { x: 5, y: 0 }] },
    });
    const frame = snapshot(1, [parking], () => 0);
    const course = { ...frame.course, theme: "parkland" as const };
    const baseline = { ...frame, course };
    scene.create?.(baseline);
    const baselineOps = (objects.children[0] as FakeGraphics).operations;
    for (const rotation of [0, 90, 180, 270] as const) {
      scene.update?.({ ...baseline, firstFairway: true, rotation });
      expect(objects.children).toHaveLength(1);
      const graphic = objects.children[0] as FakeGraphics;
      expect(graphic.zIndex).toBeLessThan(-course.width - course.height);
      // The walk ends exactly on the kerb, and the last interior paver marks its aisle.
      expect(graphic.operations).toContainEqual(["poly", [
        ...Object.values(worldToIso(5.11, 1, 0, rotation)),
        ...Object.values(worldToIso(5.11, .5, 0, rotation)),
        ...Object.values(worldToIso(5.89, .5, 0, rotation)),
        ...Object.values(worldToIso(5.89, 1, 0, rotation)),
      ]]);
      expect(hasOperation(graphic, "fill", { color: 0xdcc39e })).toBe(true);
      expect(hasOperation(graphic, "fill", { color: 0xca9364 })).toBe(true);
    }
    scene.update?.({ ...baseline, firstFairway: false, course: { ...course, property: { ...course.property!, arrivalVersion: 1 } } });
    expect((objects.children[0] as FakeGraphics).zIndex).toBeLessThan(-course.width - course.height);
    for (const theme of ["links","desert"] as const) {
      scene.update?.({ ...baseline, course: { ...course, theme } });
      const g = objects.children[0] as FakeGraphics;
      expect(g.zIndex).toBeLessThan(-course.width-course.height);
      expect(hasOperation(g,"fill",{color:theme==="links" ? 0x938f7d : 0xb59876})).toBe(true);
    }
    scene.update?.(baseline);
    expect((objects.children[0] as FakeGraphics).operations).toEqual(baselineOps);
    scene.destroy?.();
    expect(objects.children).toHaveLength(0);
  });

  it("preserves every representative M31-M33 drawing branch and asset order", () => {
    const objects = container();
    const created: FakeGraphics[] = [];
    const surfaceHeightAt = vi.fn((x: number, y: number) => x + y);
    const scene = createPropertyAssetsSceneSystem(
      objects as unknown as PIXI.Container,
      { createGraphics: () => {
        const value = graphics();
        created.push(value);
        return value as unknown as PIXI.Graphics;
      } },
    );

    scene.create?.({...snapshot(1, ASSETS, surfaceHeightAt), surveyMode:true});

    expect(scene.contentCount()).toBe(ASSETS.length);
    expect(objects.children).toEqual(created);
    const sites = propertyBuildings(ASSETS[0]);
    const ground = -(DEFAULT_STATE.course.width + DEFAULT_STATE.course.height + 1);
    expect(created.map((graphic) => graphic.zIndex)).toEqual([
      ground, ...sites.map(({u,v})=>isoDepth(1+u,1+v,6,0)),
      ...ASSETS.slice(1).map(({ x, y, width, height, kind }) => kind === "parking"
        ? ground : isoDepth(x+width/2,y+height/2,x+y+(width+height)/2,0)),
    ]);

    const homes = created[0];
    const buildings = created.slice(1,sites.length+1);
    const [closedLodge, hotel, shuttle, practice, parking, netting, screening, fence, berm, sign] = created.slice(1+sites.length);
    expect(buildings.filter(g=>hasOperation(g, "fill", { color: 0xf4d77b, alpha: 0.95 }))).toHaveLength(3);
    expect(buildings.filter(g=>hasOperation(g, "fill", { color: 0x6f817d, alpha: 0.72 }))).toHaveLength(2);
    expect(hasOperation(homes, "fill", { color: 0xefe2c7, alpha: 0.95 })).toBe(true);
    expect(hasOperation(closedLodge, "stroke", { width: 3, color: 0xf3eee2, alpha: 0.95 })).toBe(true);
    expect(hasOperation(hotel, "stroke", { width: 2, color: 0xfff2c4, alpha: 0.95 })).toBe(true);

    const hotelCenter = worldToIso(22, 3, 25, 0);
    expect(shuttle.lineTo).toHaveBeenCalledWith(hotelCenter.x, hotelCenter.y - 5);
    expect(surfaceHeightAt.mock.calls.filter(([x, y]) => x === 22 && y === 3)).toHaveLength(2);

    expect(hasOperation(practice, "stroke", { width: 2.8, color: 0xf7e9a8, alpha: 0.9 })).toBe(true);
    expect(practice.circle.mock.calls.some(([, , radius]) => radius === 4)).toBe(true);
    expect(practice.circle.mock.calls.some(([, , radius]) => radius === 3)).toBe(true);
    expect(hasOperation(practice, "stroke", { width: 4, color: 0xe0a32f, alpha: 0.9 })).toBe(true);
    expect(parking.roundRect).not.toHaveBeenCalled();
    expect(parking.poly).toHaveBeenCalled();
    expect(hasOperation(netting, "stroke", { width: 2, color: 0x355c3d, alpha: 0.75 })).toBe(true);
    expect(hasOperation(screening, "fill", { color: 0x2f663d, alpha: 0.75 })).toBe(true);
    expect(hasOperation(fence, "stroke", { width: 2, color: 0x5c5d57, alpha: 0.75 })).toBe(true);
    expect(hasOperation(berm, "stroke", { width: 7, color: 0x806a42, alpha: 0.75 })).toBe(true);
    expect(hasOperation(sign, "fill", { color: 0xe6b942, alpha: 0.75 })).toBe(true);
  });

  it("rebuilds only owned graphics, clears empty state, and disposes twice safely", () => {
    const objects = container();
    const siblingBefore = graphics();
    const siblingAfter = graphics();
    objects.addChild(siblingBefore);
    const created: FakeGraphics[] = [];
    const scene = createPropertyAssetsSceneSystem(
      objects as unknown as PIXI.Container,
      { createGraphics: () => {
        const value = graphics();
        created.push(value);
        return value as unknown as PIXI.Graphics;
      } },
    );
    const host = new SceneSystemHost([scene]);

    expect(host.sync(snapshot(1, ASSETS.slice(0, 2)))).toEqual(["propertyAssets"]);
    const firstOwned = [...created];
    objects.addChild(siblingAfter);
    expect(host.sync(snapshot(1, ASSETS.slice(0, 2)))).toEqual([]);
    expect(objects.children).toEqual([siblingBefore, ...firstOwned, siblingAfter]);

    expect(host.sync(snapshot(2, ASSETS.slice(0, 1)))).toEqual(["propertyAssets"]);
    expect(firstOwned.every((graphic) => graphic.destroyed)).toBe(true);
    const rebuilt = created.slice(firstOwned.length);
    expect(rebuilt).toHaveLength(1+propertyBuildings(ASSETS[0]).length);
    expect(objects.children).toEqual([siblingBefore, siblingAfter, ...rebuilt]);

    expect(host.sync(snapshot(3, []))).toEqual(["propertyAssets"]);
    expect(scene.contentCount()).toBe(0);
    expect(rebuilt.every(graphic => graphic.destroyed)).toBe(true);
    expect(objects.children).toEqual([siblingBefore, siblingAfter]);

    host.dispose();
    host.dispose();
    expect(objects.children).toEqual([siblingBefore, siblingAfter]);
    expect(siblingBefore.destroyed).toBe(false);
    expect(siblingAfter.destroyed).toBe(false);
  });

  it("renders the authoritative starter driveway and pedestrian connection as finished joined routes", () => {
    const objects = container();
    const created: FakeGraphics[] = [];
    const road = asset("property-road-starter", "road", "access", 2, {
      surface: "gravel",
      route: { id: "starter-arrival-driveway", points: [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }] },
    });
    const parking = asset("property-parking-starter", "parking", "access", 4, {
      surface: "gravel",
      pedestrianRoute: { id: "starter-arrival-pedestrian", points: [{ x: 4, y: 4 }, { x: 4, y: 5 }] },
    });
    const scene = createPropertyAssetsSceneSystem(objects as unknown as PIXI.Container, { createGraphics: () => {
      const value = graphics();
      created.push(value);
      return value as unknown as PIXI.Graphics;
    } });

    scene.create?.(snapshot(1, [road, parking]));

    expect(hasOperation(created[0],"fill",{color:0xc1aa85})).toBe(true);
    expect(hasOperation(created[1],"fill",{color:0x9d9079})).toBe(true);
    expect(hasOperation(created[1],"stroke",{color:0x806749})).toBe(true);
  });
});

describe("arrival character", () => {
  it("varies the finish and entrance markers with services while preserving the real entrance route", () => {
    const objects = container();
    const scene = createPropertyAssetsSceneSystem(objects as unknown as PIXI.Container, { createGraphics: () => graphics() as unknown as PIXI.Graphics });
    const parking = asset("property-parking-starter","parking","access",3,{
      surface:"gravel", width:6, height:5, pedestrianRoute:{ id:"walk", points:[{x:5,y:1},{x:5,y:0}] },
    });
    const frame = snapshot(1,[parking],()=>0);
    const before = JSON.stringify(parking);
    const services = ["clubhouse","pro_shop","snack_bar","cart_rental"] as const;
    for (const [size, finish] of [[1,0xdcc39e],[3,0xc98865],[4,0xffe2a6]] as const) {
      const buildings = services.slice(0,size).map((type,x)=>({ type,x,y:12 }));
      scene.update?.({...frame, firstFairway:true, course:{...frame.course, buildings, theme:"parkland"}});
      const g = objects.children[0] as FakeGraphics;
      expect(hasOperation(g,"fill",{color:finish})).toBe(true);
      expect(g.operations).toContainEqual(["moveTo",...Object.values(worldToIso(5.164,1,0,0))]);
      expect(g.operations.some(([op,color])=>op === "fill" && color === 0x226866)).toBe(size===4);
    }
    expect(JSON.stringify(parking)).toBe(before);
    scene.destroy?.();
  });

  it.each([0, 90, 180, 270] as const)("keeps the entrance silhouette on the saved walk at %i degrees", (rotation) => {
    const objects = container();
    const scene = createPropertyAssetsSceneSystem(objects as unknown as PIXI.Container, {
      createGraphics: () => graphics() as unknown as PIXI.Graphics,
    });
    const parking = asset("property-parking-starter", "parking", "access", 3, {
      surface: "gravel", width: 6, height: 5,
      pedestrianRoute: { id: "walk", points: [{ x: 5, y: 1 }, { x: 5, y: 0 }] },
    });
    const frame = snapshot(1, [parking], () => 1);
    const types = ["clubhouse", "pro_shop", "snack_bar", "cart_rental"] as const;
    const draw = (size: number, fee = 35, quality: "high" | "low" = "low") => {
      const buildings = types.slice(0, size).map((type, x) => ({ type, x, y: 12 }));
      const course = { ...frame.course, theme: "parkland" as const, buildings, baseGreenFee: fee };
      scene.update?.({ ...frame, course, rotation, graphicsQuality: quality, firstFairway: true });
      return (objects.children[0] as FakeGraphics).operations;
    };
    const arrival = draw(1);
    const club = draw(3);
    const resort = draw(4);
    // Aggregate detail varies with quality, service silhouettes do not.
    const markers = (ops: Operation[]) => ops.filter(([op]) => op === "circle");
    expect(markers(draw(3, 145, "high"))).toEqual(markers(club));
    expect(markers(draw(4, 145, "high"))).toEqual(markers(resort));
    expect(draw(1, 145)).toEqual(arrival);
    const roof = worldToIso(5.5, 1.805, 1, rotation);
    expect(resort).toContainEqual(["circle", expect.closeTo(roof.x, 7), expect.closeTo(roof.y - 61, 7), 3.4]);
    for (const x of [4.85, 6.15]) {
      const post = worldToIso(x, 1.805, 1, rotation);
      expect(club).toContainEqual(["circle", expect.closeTo(post.x, 7), expect.closeTo(post.y - 35, 7), 6]);
    }
    for (const ops of [club, resort]) {
      const markers = ops.findIndex(([kind]) => kind === "circle");
      const joints = ops.findIndex(([kind, arg]) => kind === "stroke" && (arg as { color: number }).color === 0x806749);
      expect(joints).toBeGreaterThan(-1);
      expect(markers).toBeGreaterThan(joints);
    }
    expect(arrival.some(([kind]) => kind === "circle")).toBe(false);
    // A redirected walk must not have a post across its new path.
    parking.pedestrianRoute!.points[1] = { x: 6, y: 1 };
    expect(draw(4).some(([kind]) => kind === "circle")).toBe(false);
    scene.destroy?.();
  });
});

describe("parkland access ground", () => {
  it("bends through saved centres, keeps square ends, and never flips a turn", () => {
    const points = arrivalSections([{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 2 }]);
    expect(points[0]).toEqual({ x: 0, y: 0, dx: 0, dy: 1, distance: 0 });
    expect(points.at(-1)).toMatchObject({ x: 1, y: 2, dx: 0, dy: 1 });
    for (const [i,p] of points.entries()) {
      expect(Math.hypot(p.dx,p.dy)).toBeCloseTo(1, 9);
      if (i) expect(p.distance).toBeGreaterThan(points[i-1].distance);
    }
  });

  it.each([0, 90, 180, 270] as const)("stops the graded drive at the parking edge at %i° and yields to edited fairways", rotation => {
    const road = asset("property-road-starter", "road", "access", 2, {
      y: 9, width: 8, height: 2, surface: "gravel",
      route: { id: "drive", points: Array.from({length:6}, (_,i) => ({x:6, y:10-i})) },
    });
    const lot = asset("property-parking-starter", "parking", "access", 3, {
      width:6, height:5, surface:"gravel",
    });
    const frame = snapshot(1, [road, lot], (_x, y) => y/3);
    const site = { ...frame.course, obstacles: [], decorations: [], buildings: [], tiles: frame.course.tiles.map((): GameState["course"]["tiles"][number] =>"rough") };
    const draw = () => {
      const g = graphics();
      drawFirstFairwayArrival(g as unknown as PIXI.Graphics, {...frame, course: site, rotation}, road, 0);
      return g;
    };
    const rendered = draw();
    const entry = [worldToIso(6.5 - .54,6,3.5/3,rotation),worldToIso(6.5 + .54,6,3.5/3,rotation)];
    const edges = rendered.operations.filter(op=>op[0] === "poly").map(op=>op[1] as number[]);
    expect(edges.some(pts=>entry.every(p=>pts.some((x,i)=>x===p.x && pts[i+1]===p.y)))).toBe(true);
    expect(hasOperation(rendered,"fill",{color:0xffdb86})).toBe(true);
    expect(hasOperation(rendered,"fill",{color:0x1b4033})).toBe(true);
    expect(rendered.operations.some(([op,style])=>op==="stroke" && (style as {cap?:string}).cap==="round")).toBe(false);
    site.tiles.fill("fairway");
    const edited = draw();
    expect(hasOperation(edited,"fill",{color:0xffdb86})).toBe(false);
    expect(hasOperation(edited,"fill",{color:0x1b4033})).toBe(false);
    expect(hasOperation(edited,"fill",{color:0xc1aa85})).toBe(false);
  });

  it("connects the clubhouse landing to its saved walk while leaving an adjacent green bare", () => {
    const lot = asset("property-parking-starter", "parking", "access", 3, {
      y: 8, width: 6, height: 5, surface:"gravel",
      pedestrianRoute: { id: "walk", points: [{x:5,y:8},{x:5,y:7},{x:5,y:6}] },
    });
    const frame = snapshot(1, [lot], () => 0);
    const course = { ...frame.course, obstacles: [], decorations: [], tiles: frame.course.tiles.map((): GameState["course"]["tiles"][number] => "rough"),
      buildings: [{id:"club",type:"clubhouse" as const,x:4,y:3}] };
    const draw = () => {
      const g = graphics();
      drawClubhouseWalk(g as unknown as PIXI.Graphics, { ...frame, course }, lot, 0);
      return g.operations.filter(([kind]) => kind === "poly").length;
    };
    const full = draw();
    expect(full).toBeGreaterThan(60);
    course.tiles[3 + 3*course.width] = "green";
    expect(draw()).toBe(full-4);
  });
});

it("keeps service markers outside a through-aisle and omits them if a site edit blocks the walk edges", () => {
  const road = asset("property-road-starter", "road", "access", 2, {
    y:16, width:8, height:2, surface:"gravel",
    route:{id:"drive",points:[{x:5,y:16},{x:5,y:15},{x:5,y:14},{x:5,y:13},{x:5,y:12}]},
  });
  const lot = asset("property-parking-starter", "parking", "access", 3, {
    y:8,width:6,height:5,surface:"gravel",
    pedestrianRoute:{id:"walk",points:[{x:5,y:8},{x:5,y:7},{x:5,y:6}]},
  });
  const frame = snapshot(1, [road,lot], ()=>0);
  const course = { ...frame.course, obstacles:[],decorations:[],tiles:frame.course.tiles.map((): GameState["course"]["tiles"][number]=>"rough"),
    buildings: [{id:"club",type:"clubhouse" as const,x:4,y:3},{id:"shop",type:"pro_shop" as const,x:12,y:12},{id:"snack",type:"snack_bar" as const,x:12,y:16}]};
  const draw = () => {
    const g = graphics();
    drawClubhouseWalk(g as unknown as PIXI.Graphics, {...frame,course}, lot, 0);
    return g.operations.filter(([kind,,,r])=>kind==="circle" && r===6);
  };
  const lamps = draw();
  expect(lamps).toHaveLength(2);
  for (const x of [4.85,6.15]) {
    const p = worldToIso(x,7.27,0,0);
    expect(lamps).toContainEqual(["circle",expect.closeTo(p.x,7),expect.closeTo(p.y-35,7),6]);
  }
  course.tiles[6+7*course.width]="green";
  expect(draw()).toEqual([]);
});

describe("access finishes on existing saves", () => {
  it.each(["parkland","links","desert"] as const)("renders independent road and lot upgrades on %s", theme => {
    const surfaces = ["grass","dirt","gravel","asphalt","paver"] as const;
    const road = asset("original-road","road","access",1,{y:8,width:8,height:2,
      route:{id:"drive",points:Array.from({length:7},(_,i)=>({x:1+i,y:8}))}});
    const lot = asset("original-lot","parking","access",7,{y:6,width:6,height:5,
      pedestrianRoute:{id:"walk",points:[{x:12,y:10},{x:12,y:11}]}});
    const frame = snapshot(1,[road,lot],()=>0);
    const course = {...frame.course,theme,buildings:[],obstacles:[],decorations:[],tiles:frame.course.tiles.map(()=>"rough" as const)};
    const objects = container();
    const scene = createPropertyAssetsSceneSystem(objects as unknown as PIXI.Container,{createGraphics:()=>graphics() as unknown as PIXI.Graphics});
    const roadColors = new Set<number>(), lotColors = new Set<number>();
    for (const surface of surfaces) {
      road.surface = surface;
      lot.surface = surfaces[(surfaces.indexOf(surface)+1)%5];
      const saved = JSON.stringify([road,lot]);
      scene.update?.({...frame,course});
      const [r,l] = objects.children as FakeGraphics[];
      const fills = (g:FakeGraphics) => g.operations.filter(([op])=>op==="fill").map(([,style])=>(style as {color:number}).color);
      roadColors.add(fills(r)[1]);
      lotColors.add(fills(l)[0]);
      expect(hasOperation(l,"stroke",{color:0x806749})).toBe(true);
      expect(JSON.stringify([road,lot])).toBe(saved);
    }
    expect(roadColors.size).toBe(5);
    expect(lotColors.size).toBe(5);
    scene.destroy?.();
  });
});
