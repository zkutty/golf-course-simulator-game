import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import type { Course, Terrain } from "../models/types";
import { buildingEntranceCandidates } from "../models/buildings";
import { createLiveState, liveRenderData, stepLive } from "./simulation";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";
import { startDetour, stepDetour } from "./refreshmentDetour";
import { tickVendors } from "./vendorPatrol";
import type { LiveState } from "./types";

function setup() {
  const width = 60, height = 24;
  const tiles: Terrain[] = Array(width * height).fill("fairway");
  const holes = [5, 12, 19].map((y, i) => {
    const tee = { x: 4, y }, green = { x: 39, y };
    tiles[y * width + 4] = "tee";
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) tiles[(y + dy) * width + 39 + dx] = "green";
    return { id: "test-" + i, name: "Hole " + i, tee, green, parMode: "AUTO" as const };
  });
  const course: Course = { name: "Heron", width, height, tiles, elevations: Array(width * height).fill(0),
    holes, buildings: [], obstacles: [], yardsPerTile: 10, condition: .8, baseGreenFee: 65 };
  const state = createLiveState(course, { ...DEFAULT_WORLD, runSeed: 1142 }, 0);
  state.arrivals = ["a", "b"].map(personId => ({ personId, name: "Lee K.", groupId: "pair", atMinute: 0, archetype: "casual" as const }));
  state.nextArrivalIdx = state.nextTeeFreeAt = 0;
  stepLive(state, course, .05);
  const [a, b] = state.golfers;
  const menu = { menu: "refreshments", passes: 3, price: 8, alcoholLimit: 1 } as const;
  state.operationsByCourse![a.courseId!].beverage = menu;
  state.beverageCoverageByCourse![a.courseId!] = 1;
  a.needs = { hunger: 10, thirst: 91 };
  a.wallet = 8;
  b.wallet = 0;
  return { state, course, a, b, menu };
}

function save(state: LiveState) {
  return snapshotLiveSimulation({ state, speed: "paused", pendingCash: 0, selectedGolferId: state.golfers[0].id });
}

describe("independent service walks", () => {
  it("takes a real walk before collecting money, resumes each phase once and rejoins the unchanged plan", () => {
    const { state, course, a, b } = setup();
    for (let i = 0; !a.detour && i < 500; i++) stepLive(state, course, .05);
    expect(a.detour?.phase).toBe("outbound");
    const vendor = state.vendors!.find(v => v.guestId === a.id)!;
    const origin = { ...a.pos }, partner = { ...b.pos };
    const planned = structuredClone(a.segments);
    expect(a.lastDrink).toBeUndefined();
    const seen = new Set<string>();
    const frames = liveRenderData(state, [], course);
    let cash = 0, prior = origin;
    for (let i = 0; a.detour && i < 200; i++) {
      const { phase } = a.detour;
      const frame = liveRenderData(state, frames, course)[0];
      expect(frame).toMatchObject({ x: a.pos.x, y: a.pos.y, detour: phase, vendorId: vendor.id,
        detourKind: "cart", segKind: phase === "service" ? "pause" : "walk", shot: null });
      expect(Math.hypot(prior.x - a.pos.x, prior.y - a.pos.y)).toBeLessThan(.4);
      prior = { ...a.pos };
      if (phase === "outbound") expect(a.wallet).toBe(8);
      if (phase === "service") {
        expect(a.wallet).toBe(0);
        expect(Math.hypot(a.pos.x - vendor.pos.x, a.pos.y - vendor.pos.y)).toBeLessThanOrEqual(1.5);
        expect(frame.socialPose).toBe("ack");
        const dx = vendor.pos.x - a.pos.x, dy = vendor.pos.y - a.pos.y;
        expect(frame.dirX * dx + frame.dirY * dy).toBeCloseTo(Math.hypot(dx, dy));
        expect(frame.handoffProgress).toBeGreaterThanOrEqual(0);
      }
      if (!seen.has(phase)) {
        const snapshot = save(state);
        const copy = restoreLiveSimulation(snapshot)!.state;
        expect(copy.golfers[0].detour).toEqual(a.detour);
        for (let n = 0; copy.golfers[0].detour && n < 200; n++) stepLive(copy, course, .05);
        expect(copy.golfers[0].pos).toEqual(origin);
        expect(copy.golfers[0].wallet).toBe(0);
        expect(copy.concessionTransactions).toHaveLength(1);
        if (phase !== "return") {
          const orphan = structuredClone(snapshot);
          orphan.state.vendors = [];
          expect(restoreLiveSimulation(orphan)).toBeNull();
        }
        snapshot.state.golfers[0].detour!.elapsed = -1;
        expect(restoreLiveSimulation(snapshot)).toBeNull();
        seen.add(phase);
      }
      cash += stepLive(state, course, .05).cashDelta;
    }
    expect(seen).toEqual(new Set(["outbound", "service", "return"]));
    expect(b.pos).not.toEqual(partner);
    expect(a.pos).toEqual(origin);
    expect(a.segments).toEqual(planned);
    expect(cash).toBe(8);
    expect(state.vendors![0].guestId).toBeUndefined();
    expect(liveRenderData(state, frames, course)[0].detour).toBeUndefined();
  });

  it.each(["staff", "funds", "price"] as const)("rechecks %s at arrival and returns without a sale", reason => {
    const { state, course, a } = setup();
    for (let i = 0; !a.detour && i < 500; i++) stepLive(state, course, .05);
    expect(a.detour?.phase).toBe("outbound");
    const origin = { ...a.pos };
    if (reason === "staff") {
      stepLive(state, course, .05);
      const pivot = { ...a.pos };
      state.beverageCoverageByCourse![a.courseId!] = 0;
      stepLive(state, course, .025);
      expect(a.detour?.phase).toBe("return");
      expect(Math.hypot(a.pos.x - pivot.x, a.pos.y - pivot.y)).toBeLessThan(.2);
      expect(restoreLiveSimulation(save(state))).not.toBeNull();
    }
    if (reason === "funds") a.wallet = 0;
    if (reason === "price") state.operationsByCourse![a.courseId!].beverage = {
      ...state.operationsByCourse![a.courseId!].beverage, price: 50,
    };
    for (let n = 0; a.detour && n < 200; n++) stepLive(state, course, .05);
    expect(a.pos).toEqual(origin);
    expect(a.lastDrink).toBeUndefined();
    expect(state.concessionCollected).toBe(0);
  });

  it.each(["open", "gone", "cut off"] as const)("routes a spontaneous snack trip with the counter %s", condition => {
    const { state, course, a, menu } = setup();
    a.needs = { hunger: 90, thirst: 15 };
    a.scoredHoles = 1;
    a.pos = { x: 39, y: 5 };
    const counter = { type: "snack_bar" as const, x: 45, y: 4, price: 6, id: "counter" };
    course.buildings.push(counter);
    for (let y = 0; y < course.height; y++) if (condition === "cut off" || y !== 7) course.tiles[y * course.width + 42] = "water";
    startDetour(state, course, a, menu);
    if (condition === "cut off") {
      expect(a.detour).toBeUndefined();
      return;
    }
    expect(a.detour?.kind).toBe("snack");
    expect(a.detour?.path).toContainEqual({ x: 42, y: 7 });
    const entrances = buildingEntranceCandidates(course, counter);
    if (condition === "gone") course.buildings = [];
    for (let n = 0; a.detour && n < 250; n++) {
      state.dayMinute += .05;
      const paid = stepDetour(state, course, a, menu, .05);
      expect(course.tiles[Math.round(a.pos.y) * course.width + Math.round(a.pos.x)]).not.toBe("water");
      if (paid) expect(entrances).toContainEqual(a.pos);
    }
    expect(state.concessionCollected).toBe(condition === "open" ? 6 : 0);
    expect(a.pos).toEqual({ x: 39, y: 5 });
    expect(a.wallet).toBe(condition === "open" ? 2 : 8);
    expect(a.snack?.amount).toBe(condition === "open" ? 6 : undefined);
  });

  it("releases a vendor when a water barrier cuts off the golfer", () => {
    const { state, course, a, menu } = setup();
    tickVendors(state, course);
    a.scoredHoles = 1;
    const vendor = state.vendors![0];
    a.pos = { x: Math.round(vendor.pos.x) - 5, y: Math.round(vendor.pos.y) };
    for (let y = 0; y < course.height; y++) course.tiles[y * course.width + a.pos.x + 2] = "water";
    startDetour(state, course, a, menu);
    expect(a.detour).toBeUndefined();
    expect(vendor.guestId).toBeUndefined();
    expect(a.wallet).toBe(8);
  });
});
