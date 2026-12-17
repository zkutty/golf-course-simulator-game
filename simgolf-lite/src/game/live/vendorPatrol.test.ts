import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import type { Course, Terrain } from "../models/types";
import { staffFromLevel } from "./pace";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";
import { createLiveState, stepLive } from "./simulation";
import { patrolLength, patrolRoute, releaseVendor, reserveVendor, samplePatrol, tickVendors, vendorFrames, vendorWaiting } from "./vendorPatrol";
import { walkPathAuthority } from "./walkPath";

function course(): Course {
  const width = 56, height = 32;
  const tiles: Terrain[] = Array(width * height).fill("fairway");
  const holes = [6, 15, 24].map((y, i) => {
    const tee = { x: 4, y }, green = { x: 39, y };
    tiles[y * width + tee.x] = "tee";
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) tiles[(y + b) * width + green.x + a] = "green";
    return { id: "pin-" + i, name: "Green " + i, tee, green, parMode: "AUTO" as const };
  });
  return { name: "Bend", width, height, tiles, holes, obstacles: [], buildings: [], yardsPerTile: 10,
    condition: .8, baseGreenFee: 65, elevations: Array(width * height).fill(0) };
}

function setup() {
  const field = course();
  const courseId = "course-primary";
  const world = { ...DEFAULT_WORLD, runSeed: 51, staffLevel: 2, staffRoster: staffFromLevel(2, courseId) };
  const live = createLiveState(field, world, 0);
  live.arrivals = [];
  live.operationsByCourse![courseId].beverage = { menu: "refreshments", passes: 2, price: 8, alcoholLimit: 1 };
  return { field, world, live, courseId };
}

describe("roaming refreshment service", () => {
  it("walks around real surfaces and scenery, closes the loop and favors the path by each green", () => {
    const c = course();
    for (const h of c.holes) c.tiles[h.green!.y * c.width + 43] = "path";
    c.tiles[9 * c.width + 43] = "water";
    c.tiles[10 * c.width + 43] = "sand";
    c.buildings.push({ type: "snack_bar", x: 43, y: 11 });
    c.obstacles.push({ type: "tree", x: 43, y: 18 });
    const route = patrolRoute(c, c.holes.map(h => h.green!));
    expect(route[0]).toEqual(route.at(-1));
    for (const y of [6, 15, 24]) expect(route).toContainEqual({ x: 43, y });
    const authority = walkPathAuthority(c);
    const lap = patrolLength(route);
    expect(lap).toBeGreaterThan(36);
    expect(samplePatrol(route, lap)).toEqual(samplePatrol(route, 0));
    for (let i = 0; i < lap; i += .14) {
      const p = samplePatrol(route, i)!;
      const x = Math.round(p.x), y = Math.round(p.y);
      expect(authority.isWalkable(x, y)).toBe(true);
      expect(c.tiles[y * c.width + x]).not.toMatch(/sand|tee|green/);
      expect(x === 43 && y === 18).toBe(false);
      expect(Math.hypot(p.dx, p.dy)).toBeCloseTo(1);
    }
  });

  it("patrols a single fringe, never straight-lines across a disconnected body of water", () => {
    const c = course();
    c.tiles.fill("water", c.width * 12, c.width * 13);
    const [first, last] = [c.holes[0].green!, c.holes[2].green!];
    const local = patrolRoute(c, [first]);
    expect(patrolLength(local)).toBeGreaterThan(0);
    expect(patrolRoute(c, [first, last])).toEqual(local);
    c.tiles.fill("water");
    expect(patrolRoute(c, [first])).toEqual([]);
    expect(samplePatrol([], 5)).toBeUndefined();
  });

  it("crosses the channel only on a bridge and returns on the same protected crossing", () => {
    const c = course();
    c.tiles.fill("water", 11 * c.width, 14 * c.width);
    c.decorations = [{ kind: "bridge", x: 48, y: 10, span: 3, rotation: 1 }];
    const route = patrolRoute(c, [c.holes[0].green!, c.holes[2].green!]);
    expect(route).toContainEqual({ x: 43, y: 24 });
    const crossings = new Set<number>();
    for (let d = 0; d < patrolLength(route); d += .125) {
      const p = samplePatrol(route, d)!;
      const y = Math.round(p.y);
      if (y < 11 || y > 13) continue;
      expect(p.x).toBeCloseTo(48);
      crossings.add(Math.sign(p.dy));
    }
    expect(crossings).toEqual(new Set([-1, 1]));
  });

  it("patrols only the assigned open layout while on duty, including before the first tee time", () => {
    const { live, world, field: original, courseId } = setup();
    const field = { ...original };
    const other = "east";
    field.layouts = [courseId, other].map((id, index) => ({
      id, name: id, draftHoleIds: [], publishedHoleIds: [field.holes[index * 2].id!],
      state: "open", greenFee: 55, roundLength: 9,
    }));
    live.operationsByCourse![other] = live.operationsByCourse![courseId];
    world.staffRoster[1] = { ...world.staffRoster[1], courseId: other, shiftStart: 2, shiftEnd: 4 };
    // Keep a tee time in the future so the public day stays active.
    live.arrivals = [{ atMinute: 30, courseId: other, archetype: "casual" }];
    stepLive(live, field, 1, world);
    expect(vendorFrames(live)).toEqual([]);
    stepLive(live, field, 1, world);
    expect(vendorFrames(live)).toMatchObject([{ name: world.staffRoster[1].name, courseId: other, y: 24 }]);
    const closed = { ...field, layouts: field.layouts.map(l => ({ ...l, state: "closed" as const })) };
    tickVendors(live, closed, world);
    expect(vendorFrames(live)).toEqual([]);
    stepLive(live, field, 1, world);
    expect(vendorFrames(live)).toHaveLength(1);
    stepLive(live, field, 2, world);
    expect(vendorFrames(live)).toEqual([]);
    expect(live.golfers).toEqual([]);
  });

  it("has named, independent motion without a guest and respects menu, staffing and shifts", () => {
    const { live, world, field, courseId } = setup();
    tickVendors(live, field, world);
    const first = vendorFrames(live);
    expect(first).toMatchObject([{ name: world.staffRoster[1].name, courseId }]);
    expect(live.golfers).toHaveLength(0);
    live.dayMinute += 2;
    tickVendors(live, field, world);
    const moving = vendorFrames(live);
    expect(moving[0].distance).toBeGreaterThan(first[0].distance);
    expect(moving[0].id).toBe(first[0].id);
    tickVendors(live, field, world);
    expect(vendorFrames(live)).toEqual(moving);
    const cart = live.operationsByCourse![courseId].beverage;
    cart.menu = "off";
    tickVendors(live, field, world);
    expect(vendorFrames(live)).toEqual([]);
    cart.menu = "refreshments";
    cart.passes = 0;
    tickVendors(live, field, world);
    expect(vendorFrames(live)).toEqual([]);
    cart.passes = 2;
    live.beverageCoverageByCourse![courseId] = 0;
    tickVendors(live, field, world);
    expect(vendorFrames(live)).toEqual([]);
    expect(live.concessionTransactions).toEqual([]);
  });

  it("saves the motion phase between stops, rejects corrupt cursors and loads old days", () => {
    const { live, world, field } = setup();
    live.dayMinute = 32;
    tickVendors(live, field, world);
    const save = snapshotLiveSimulation({ state: live, selectedGolferId: null, pendingCash: 0, speed: "paused" });
    const copy = restoreLiveSimulation(save)!.state;
    expect(vendorFrames(copy)).toEqual(vendorFrames(live));
    for (const day of [copy, live]) { day.dayMinute += 3.5; tickVendors(day, field, world); }
    expect(vendorFrames(copy)).toEqual(vendorFrames(live));
    const v = save.state.vendors![0];
    for (const bad of [{ dx: 20 }, { pos: { x: -5, y: 0 } }, { minute: 45 }, { guestId: 711 }, { distance: null }]) {
      const edit = { ...save, state: { ...save.state, vendors: [{ ...v, ...bad }] } };
      expect(restoreLiveSimulation(edit)).toBeNull();
    }
    save.state.vendors!.push(v);
    expect(restoreLiveSimulation(save)).toBeNull();
    delete save.state.vendors;
    expect(restoreLiveSimulation(save)).not.toBeNull();
  });

  it("holds one vendor at a nearby rendezvous without freezing the rest of the staff", () => {
    const { live, world, field, courseId } = setup();
    live.arrivals = ["a", "b"].map(personId => ({ courseId, personId, name: "Pat", groupId: "duo", atMinute: 0, archetype: "casual" }));
    live.nextArrivalIdx = live.nextTeeFreeAt = 0;
    stepLive(live, field, .05);
    live.beverageCoverageByCourse![courseId] = 2;
    world.staffRoster.push({ ...world.staffRoster[1], id: "second", name: "Toni" });
    tickVendors(live, field, world);
    const [a, b] = live.golfers;
    const first = live.vendors![0];
    expect(reserveVendor(live, field, a)).toBeUndefined();
    a.pos = { x: first.pos.x - 4, y: first.pos.y };
    b.pos = { ...a.pos };
    const held = reserveVendor(live, field, a)!;
    expect(held.id).toBe(first.id);
    expect(Math.hypot(held.rendezvous.x - first.pos.x, held.rendezvous.y - first.pos.y)).toBeLessThanOrEqual(1.5);
    expect(reserveVendor(live, field, a)).toBeUndefined();
    expect(reserveVendor(live, field, b)).toBeUndefined();
    expect(vendorWaiting(live, a.id)).toBe(true);
    const before = vendorFrames(live);
    live.dayMinute += 2;
    tickVendors(live, field, world);
    expect(vendorFrames(live)[0]).toEqual(before[0]);
    expect(vendorFrames(live)[1].distance).toBeGreaterThan(before[1].distance);
    releaseVendor(live, a.id);
    expect(vendorWaiting(live, a.id)).toBe(false);
    live.dayMinute += 1;
    tickVendors(live, field, world);
    expect(vendorFrames(live)[0].distance).toBeGreaterThan(before[0].distance);
  });
});
