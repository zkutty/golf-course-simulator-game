import { describe, expect, it } from "vitest";
import { createNewGame } from "../gen/newGame";
import type { GameSetup } from "../models/setup";
import { encodeTerrainBaseline, isOwnedTile } from "../estate/estate";
import { applyPropertyCommand, entranceRepairPreview, normalizePropertyCourse, propertyAccessCapacity } from "./property";
import { installStarterArrival, planStarterArrival, validateStarterArrival, type StarterArrivalPlan } from "./starterArrival";

function setup(seed: number, theme: GameSetup["theme"]): GameSetup {
  return { mode: "sandbox", courseName: "Arrival Fixture", seed, theme, difficulty: "normal" };
}

function accessCells(plan: StarterArrivalPlan) {
  const footprint = (rect: StarterArrivalPlan["parking"]) => Array.from({ length: rect.width * rect.height }, (_, i) => ({
    x: rect.x + i % rect.width, y: rect.y + Math.floor(i / rect.width),
  }));
  return [...footprint(plan.parking), ...footprint(plan.roadFootprint), ...plan.driveway, ...plan.pedestrianRoute];
}

describe("ZK-775 starter arrival plan", () => {
  it.each(["parkland", "links", "desert"] as const)("builds deterministic connected %s arrivals across difficult seeds", (theme) => {
    for (const seed of [1, 7, 24, 42, 66, 1234, 424242, 99001]) {
      const first = createNewGame(setup(seed, theme));
      const second = createNewGame(setup(seed, theme));
      const validation = validateStarterArrival(first.course);
      expect(validation.ok, `${theme}/${seed}: ${validation.reason}`).toBe(true);
      expect(validation.plan).toBeDefined();
      expect(first.course.property?.assets.slice(0, 2)).toEqual(second.course.property?.assets.slice(0, 2));
      expect(first.world.cash).toBe(second.world.cash);

      const plan = validation.plan!;
      const traversed = [...plan.driveway, ...plan.pedestrianRoute];
      for (const point of traversed) {
        const terrain = first.course.tiles[point.y * first.course.width + point.x];
        expect(isOwnedTile(first.course, point.x, point.y)).toBe(true);
        expect(["water", "wetland"]).not.toContain(terrain);
        expect(first.course.obstacles.some((obstacle) => obstacle.x === point.x && obstacle.y === point.y)).toBe(false);
      }
      expect(plan.driveway.length).toBeGreaterThan(1);
      const entry = plan.driveway.at(-1)!;
      const x = entry.x - plan.parking.x, y = entry.y - plan.parking.y;
      expect((x === 0 || x === 5) ? y === 2 : (x === 2 || x === 3)).toBe(true);
      const walk = new Set(plan.pedestrianRoute.map(p => p.y * first.course.width + p.x));
      expect(plan.driveway.some(p => walk.has(p.y * first.course.width + p.x))).toBe(false);
      expect(accessCells(plan).every(p =>
        ["rough", "deep_rough"].includes(first.course.tiles[p.y * first.course.width + p.x]))).toBe(true);
      expect(plan.pedestrianRoute.at(-1)).toEqual(plan.clubhouseEntrance);
      expect(propertyAccessCapacity(first.course)).toBeGreaterThanOrEqual(40);
    }
  });

  it("round-trips route metadata and rejects a broken authoritative graph", () => {
    const { course } = createNewGame(setup(424242, "parkland"));
    const normalized = { ...course, property: normalizePropertyCourse(JSON.parse(JSON.stringify(course.property))) };
    expect(validateStarterArrival(normalized).ok).toBe(true);

    const assets = normalized.property!.assets.map((asset) => asset.id === "property-road-starter"
      ? { ...asset, route: { ...asset.route!, points: asset.route!.points.slice(0, -1) } }
      : asset);
    const disconnected = { ...normalized, property: { ...normalized.property!, assets } };
    expect(validateStarterArrival(disconnected)).toMatchObject({ ok: false, reason: "driveway does not join clubhouse parking" });
    expect(propertyAccessCapacity(disconnected)).toBe(0);
  });

  it("replaces only canonical starter access and preserves customized property assets", () => {
    const { course } = createNewGame(setup(7, "links"));
    const custom = { ...course.property!.assets[1], id: "custom-overflow", kind: "overflow_parking" as const, name: "Custom overflow" };
    const replanned = installStarterArrival({ ...course, property: { ...course.property!, assets: [...course.property!.assets, custom] } });
    expect(replanned.property?.assets.filter((asset) => asset.id === "property-road-starter")).toHaveLength(1);
    expect(replanned.property?.assets.filter((asset) => asset.id === "property-parking-starter")).toHaveLength(1);
    expect(replanned.property?.assets).toContainEqual(custom);
  });

  it("explains and enforces the access impact of later player edits", () => {
    const run = createNewGame(setup(42, "parkland"));
    const closed = applyPropertyCommand(run.course, run.world, { type: "TOGGLE", assetId: "property-road-starter" });
    expect(closed.ok).toBe(true);
    expect(closed.message).toMatch(/access is disconnected.*arrivals pause/i);
    expect(propertyAccessCapacity(closed.course, closed.world)).toBe(0);

    const removed = applyPropertyCommand(run.course, run.world, { type: "REMOVE", assetId: "property-parking-starter" });
    expect(removed.ok).toBe(true);
    expect(removed.message).toMatch(/access is disconnected.*arrivals pause/i);
    expect(propertyAccessCapacity(removed.course, removed.world)).toBe(0);
  });
});

describe("Starter entrance recovery", () => {
  it.each(["parkland", "links", "desert"] as const)("rebuilds both starter components on eight %s courses and retains the route through reload", (theme) => {
    for (const seed of [1, 7, 24, 42, 66, 1234, 424242, 99001]) {
      const { course, world } = createNewGame(setup(seed, theme));
      for (const kind of ["road", "parking"] as const) {
        const assetId = `property-${kind}-starter`;
        const retained = course.property!.assets.find((item) => item.id !== assetId)!;
        const removed = applyPropertyCommand(course, world, { type: "REMOVE", assetId });
        expect(removed.ok).toBe(true);
        const rebuilt = applyPropertyCommand(removed.course, removed.world, { type: "BUILD", kind });
        expect(rebuilt.ok, `${theme}/${seed}/${kind}: ${rebuilt.message}`).toBe(true);
        expect(rebuilt.world.cash).toBe(removed.world.cash - (kind === "road" ? 2500 : 3500));
        expect(rebuilt.course.tiles).toBe(course.tiles);
        expect(rebuilt.course.elevations).toBe(course.elevations);
        const loaded = { ...rebuilt.course, property: normalizePropertyCourse(JSON.parse(JSON.stringify(rebuilt.course.property))) };
        expect(validateStarterArrival(loaded).ok).toBe(true);
        expect(propertyAccessCapacity(loaded, rebuilt.world)).toBeGreaterThan(0);
        expect(loaded.property!.assets.find((item) => item.id === retained.id)).toMatchObject({
          x: retained.x, y: retained.y, tier: retained.tier, capacity: retained.capacity, surface: retained.surface,
        });
        const closed = applyPropertyCommand(course, world, { type: "TOGGLE", assetId });
        const reopened = applyPropertyCommand(closed.course, closed.world, { type: "TOGGLE", assetId });
        expect(propertyAccessCapacity(reopened.course)).toBe(propertyAccessCapacity(course));
      }
    }
  }, 30000);

  it("repairs already purchased replacements without charging twice or losing upgrades", () => {
    const { course, world } = createNewGame(setup(42, "parkland"));
    const assets = course.property!.assets.map((asset) => asset.kind === "road" ? {
      ...asset, id: "property-road-2", x: 3, y: 3, route: undefined, name: "Rose Drive", condition: 0.72,
    } : asset);
    const damaged = { ...course, property: { ...course.property!, assets } };
    expect(propertyAccessCapacity(damaged)).toBe(0);
    const result = applyPropertyCommand(damaged, world, { type: "RECONNECT_ENTRANCE", quotedCost: 0 });
    expect(result.ok).toBe(true);
    expect(result.world.cash).toBe(world.cash);
    expect(result.course.property!.assets[0]).toMatchObject({ name: "Rose Drive", tier: 3, surface: "gravel", condition: 0.72 });
    expect(propertyAccessCapacity(result.course)).toBeGreaterThan(0);
    expect(applyPropertyCommand(result.course, world, { type: "RECONNECT_ENTRANCE" }).ok).toBe(false);
  });

  it("charges for a missing pair only after a valid affordable joint quote", () => {
    const { course, world } = createNewGame(setup(7, "desert"));
    const empty = { ...course, property: { ...course.property!, assets: [] } };
    const command = { type: "RECONNECT_ENTRANCE", quotedCost: 6000 } as const;
    const short = { ...world, cash: 5999 };
    expect(applyPropertyCommand(empty, short, command)).toMatchObject({ ok: false, world: short });
    expect(applyPropertyCommand(empty, world, { ...command, quotedCost: 0 }).ok).toBe(false);
    expect(applyPropertyCommand(empty, world, { type: "BUILD", kind: "parking" }).ok).toBe(false);
    const rebuilt = applyPropertyCommand(empty, world, command);
    expect(rebuilt.ok).toBe(true);
    expect(rebuilt.world.cash).toBe(world.cash - 6000);
    expect(validateStarterArrival(rebuilt.course).ok).toBe(true);
    const flooded = { ...empty, tiles: empty.tiles.map(() => "wetland" as const) };
    const failure = applyPropertyCommand(flooded, world, command);
    expect(failure.ok).toBe(false);
    expect(failure.world).toBe(world);
    expect(failure.course).toBe(flooded);
  });

  it("respects intentional closures and reroutes around existing decorations", () => {
    const { course, world } = createNewGame(setup(24, "links"));
    const closed = applyPropertyCommand(course, world, { type: "TOGGLE", assetId: "property-road-starter" });
    expect(applyPropertyCommand(closed.course, world, { type: "RECONNECT_ENTRANCE" }).ok).toBe(false);
    const drive = validateStarterArrival(course).plan!.driveway;
    const point = drive[Math.floor(drive.length / 2)];
    const damaged = { ...course, decorations: [{ ...point, kind: "fence" as const, rotation: 0 as const }] };
    expect(validateStarterArrival(damaged).ok).toBe(false);
    const result = applyPropertyCommand(damaged, world, { type: "RECONNECT_ENTRANCE" });
    expect(result.ok).toBe(true);
    expect(result.course.decorations).toBe(damaged.decorations);
    expect(validateStarterArrival(result.course).plan!.driveway).not.toContainEqual(point);
  });
});

describe("Starter access on a developed course", () => {
  it("keeps a saved forecourt open but routes new work around a hole painted across it", () => {
    const { course } = createNewGame(setup(42, "parkland"));
    const original = validateStarterArrival(course).plan!;
    const assets = JSON.stringify(course.property);
    const id = (p: { x: number; y: number }) => p.y * course.width + p.x;
    // A busy test layout added holes on top of an existing drive and lot.
    const cells = accessCells(original);
    for (const [i, point] of cells.entries()) {
      if (id(point) === id(original.clubhouseEntrance)) continue;
      course.tiles[id(point)] = (["sand", "fairway", "green", "tee", "path", "waste_area"] as const)[i % 6];
    }
    expect(validateStarterArrival(course).plan).toEqual(original);
    const revised = planStarterArrival(course)!;
    expect(revised).not.toBeNull();
    expect(accessCells(revised).every(p => ["rough", "deep_rough"].includes(course.tiles[id(p)]))).toBe(true);
    expect(planStarterArrival(course)).toEqual(revised);
    expect(JSON.stringify(course.property)).toBe(assets);
    expect(validateStarterArrival(installStarterArrival(course)).plan).toEqual(revised);
  });

  it("keeps a clear walk square to the steps and respects another facility’s off-site route", () => {
    const { course } = createNewGame(setup(424242, "parkland"));
    const plan = planStarterArrival(course)!;
    const point = plan.driveway[Math.floor(plan.driveway.length / 2)];
    const practice = { ...course.property!.assets[0], kind: "driving_range" as const, id: "range", x: 4, y: 4,
      route: { id: "range-route", points: [point] } };
    course.property!.assets.push(practice);
    const next = planStarterArrival(course)!;
    expect(accessCells(next)).not.toContainEqual(point);
    expect(next.pedestrianRoute.at(-2)).toEqual({ x: next.clubhouseEntrance.x, y: next.clubhouseEntrance.y + 1 });
    for (const p of next.pedestrianRoute.slice(1)) {
      expect(p.x < next.parking.x || p.x >= next.parking.x + next.parking.width
        || p.y < next.parking.y || p.y >= next.parking.y + next.parking.height).toBe(true);
    }
  });

  it("avoids alternating single-cell turns on the rolling Parkland approach", () => {
    const { course } = createNewGame(setup(66, "parkland"));
    const { driveway } = validateStarterArrival(course).plan!;
    const axes = driveway.slice(1).map((p, i) => p.x === driveway[i].x ? "y" : "x");
    expect(axes.slice(1).filter((axis, i) => axis !== axes[i]).length).toBeLessThanOrEqual(4);
    expect(axes[0]).toBe(axes[1]);
    expect(axes.at(-1)).toBe(axes.at(-2));
  });

  it("distinguishes natural desert ground from painted bunkers when there is no rough detour", () => {
    const { course } = createNewGame(setup(7, "desert"));
    course.tiles.fill("sand");
    course.estate!.naturalBaseline.terrainRle = encodeTerrainBaseline(course.tiles);
    expect(planStarterArrival(course)).not.toBeNull();
    course.estate!.naturalBaseline.terrainRle = encodeTerrainBaseline(course.tiles.map(() => "rough" as const));
    expect(planStarterArrival(course)).toBeNull();
  });
});

it("preserves existing access over newly painted golf until an explicit free reroute", () => {
  const {course,world} = createNewGame(setup(42,"parkland"));
  const [road,lot] = course.property!.assets;
  lot.surface = "paver";
  lot.tier = 5;
  road.surface = "asphalt";
  road.tier = 4;
  const cell = lot.x + course.width*lot.y;
  const originalCapacity = propertyAccessCapacity(course);
  course.tiles[cell] = "green";
  const before = structuredClone(course);
  expect(propertyAccessCapacity(course)).toBe(originalCapacity);
  const repair = entranceRepairPreview(course);
  expect(repair).toMatchObject({review:true, cost:0});
  expect(repair?.plan).toBeTruthy();
  expect(course).toEqual(before);
  const after = applyPropertyCommand(course,world,{type:"RECONNECT_ENTRANCE",quotedCost:0});
  expect(after.ok).toBe(true);
  expect(after.course.tiles).toEqual(before.tiles);
  expect(after.world.cash).toBe(world.cash);
  expect(after.course.property!.assets[0]).toMatchObject({tier:4,surface:"asphalt"});
  expect(after.course.property!.assets[1]).toMatchObject({tier:5,surface:"paver"});
  expect(entranceRepairPreview(after.course)).toBeNull();
  expect(propertyAccessCapacity(after.course)).toBe(originalCapacity);
});
