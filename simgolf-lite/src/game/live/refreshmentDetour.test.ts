import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import type { Course, Terrain } from "../models/types";
import { buildingEntranceCandidates } from "../models/buildings";
import { createLiveState, liveRenderData, stepLive } from "./simulation";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";
import { cancelVendorOffer, repairServiceWalk, startDetour, startMidHoleDetour, stepDetour, stepVendorOffer } from "./refreshmentDetour";
import { patrolLength, patrolRoute, samplePatrol, tickVendors } from "./vendorPatrol";
import { courseRemark, refreshmentChoice } from "./courseEncounters";
import type { LiveState } from "./types";

function setup(midHole = false) {
  const width = 60, height = 24;
  const tiles: Terrain[] = Array(width * height).fill("fairway");
  const holes = [5, 12, 19].map((y, i) => {
    const tee = { x: 4, y }, green = midHole && i === 1 ? { x: 23, y: 5 } : { x: 39, y };
    tiles[y * width + 4] = "tee";
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) tiles[(green.y + dy) * width + green.x + dx] = "green";
    return { id: "test-" + i, name: "Hole " + i, tee, green, parMode: "AUTO" as const };
  });
  const course: Course = { name: "Heron", width, height, tiles, elevations: Array(width * height).fill(0),
    holes, buildings: [], obstacles: [], yardsPerTile: 10, condition: .8, baseGreenFee: 65 };
  const state = createLiveState(course, { ...DEFAULT_WORLD, runSeed: 1142 }, 0);
  state.arrivals = ["a", "b"].map(personId => ({ personId, name: "Lee K.", groupId: "pair", atMinute: 0, archetype: "casual" as const }));
  state.nextArrivalIdx = state.nextTeeFreeAt = 0;
  stepLive(state, course, .05);
  // Retain the original shot fixture, but use willing drink buyers for these
  // route/receipt tests. Appetite distribution has its own population tests.
  state.seed = 1240;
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
        if (frame.vendorOffer) expect(frame.vendorOffer.phase).toBe("offer");
        else expect(frame.handoffProgress).toBeGreaterThanOrEqual(0);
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

/** Use the native retained first swing, fractional lie and staged partner wait.
 * Put an attendant on a real patrol waypoint near that lie. */
function midSetup(atLie = true) {
  const f = setup(true);
  const { a, state, course } = f;
  const flightIndex = a.segments.findIndex(s => s.kind === "flight" && s.motion?.identity.shotNumber === 1);
  let addressIndex = flightIndex + 1;
  while (a.segments[addressIndex]?.kind !== "walk") addressIndex++;
  while (a.segments[addressIndex]?.kind === "walk") addressIndex++;
  const walkIndex = addressIndex - 1;
  const walk = a.segments[walkIndex];
  const arrivalMinutes = a.segments.slice(a.segIndex, addressIndex).reduce((sum, s) => sum + s.dur, 0) - a.segElapsed;
  if (atLie) {
    a.segIndex = walkIndex;
    a.segElapsed = walk.dur - .001;
    a.pos = { ...walk.to };
    a.ball = null;
    a.currentHole = 0;
    a.currentHoleId = a.holeIds![0];
    a.lastMotionSegmentIndex = flightIndex;
  }
  tickVendors(state, course);
  const route = patrolRoute(course, course.holes.map(h => h.green!));
  const vendor = state.vendors![0];
  vendor.name = "Sam";
  let best = Infinity;
  for (let d = 0; d < patrolLength(route); d += .1) {
    const p = samplePatrol(route, d)!;
    const dist = Math.hypot(p.x - walk.to.x, p.y - walk.to.y);
    if (dist < best) { best = dist; vendor.distance = d; }
  }
  if (!atLie) vendor.distance = (vendor.distance - arrivalMinutes * 1.6 + 100 * patrolLength(route)) % patrolLength(route);
  tickVendors(state, course);
  return { ...f, addressIndex, flightIndex };
}

describe("public mid-hole vendor breaks", () => {
  it("returns around a new fence without losing the paid drink or the frozen address", () => {
    const { state, course, a, addressIndex, menu } = midSetup();
    stepLive(state, course, .01);
    expect(a.detour?.phase).toBe("outbound");
    const departure = { ...a.detour!.path[0] };
    const address = a.segments[addressIndex];
    const strokes = a.strokes;
    const oldRoute = a.detour!.path;
    for (let n = 0; a.detour?.phase === "outbound" && n < 400; n++) stepLive(state, course, .025);
    expect(a.detour?.phase).toBe("service");
    expect(a.wallet).toBe(0);
    const served = a.detour!;
    stepDetour(state, course, a, menu, served.pause - served.elapsed + .025);
    const pivot = { ...a.pos };
    expect(a.detour?.phase).toBe("return");
    expect([pivot.x, pivot.y].every(Number.isInteger)).toBe(false);
    expect(repairServiceWalk(state, course, a)).toBe("intact");
    expect(a.detour).toBe(served);
    const obstacle = oldRoute.find((p, i) => i > 0 && i < oldRoute.length - 1 &&
      Math.hypot(p.x - departure.x, p.y - departure.y) > .6);
    expect(obstacle, JSON.stringify(oldRoute)).toBeDefined();
    const edited = { ...course, decorations: [{ kind: "fence" as const, ...obstacle!, rotation: 0 as const }] };
    expect(repairServiceWalk(state, edited, a)).toBe("rerouted");
    expect(a.detour?.phase).toBe("return");
    expect(a.detour?.path).not.toContainEqual(obstacle);
    expect(a.detour?.path.at(-1)).toEqual(pivot);
    expect(a.pos).toEqual(pivot);
    expect(a.segments[addressIndex]).toBe(address);
    expect(a.strokes).toBe(strokes);
    expect(state.vendors?.every(v => v.guestId !== a.id)).toBe(true);
    const restored = restoreLiveSimulation(save(state))!.state;
    const returned = restored.golfers[0];
    for (let n = 0; returned.detour && n < 400; n++) {
      expect(stepDetour(restored, edited, returned, menu, .05)).toBe(0);
    }
    expect(returned.detour).toBeUndefined();
    expect(returned.pos).toEqual(departure);
    expect(returned.segIndex).toBe(addressIndex);
    expect(returned.strokes).toBe(strokes);
    expect(restored.concessionTransactions).toHaveLength(1);
    expect(returned.wallet).toBe(0);
  });

  it("notices a nearby attendant at a settled lie, retains its ball and resumes each saved phase exactly once", () => {
    const { state, course, a, b, addressIndex, flightIndex } = midSetup();
    const planned = structuredClone(a.segments), strokes = a.strokes, partner = { ...b.pos };
    const origin = { ...a.segments[addressIndex].from };
    stepLive(state, course, .01);
    expect(a.detour).toMatchObject({ phase: "outbound", hole: 1,
      midHole: { segmentIndex: addressIndex, shotSegmentIndex: flightIndex, shotNumber: 1 } });
    expect(a.scoredHoles).toBe(0);
    expect(a.segElapsed).toBe(0);
    const phases = new Set<string>();
    let cash = 0;
    for (let n = 0; a.detour && n < 400; n++) {
      const d = a.detour;
      const render = liveRenderData(state, [], course).find(frame => frame.id === a.id)!;
      expect(render).toMatchObject({ ballX: origin.x, ballY: origin.y, shot: null });
      expect(render.ballMotion?.active).toBe(false);
      expect(render.ballMotion?.identity.shotNumber).toBe(1);
      expect(a.segIndex).toBe(addressIndex);
      expect(a.segElapsed).toBe(0);
      expect(a.strokes).toBe(strokes);
      expect(a.segments).toEqual(planned);
      for (const p of d.path) expect(course.tiles[Math.round(p.y) * course.width + Math.round(p.x)]).not.toMatch(/green|tee/);
      if (!phases.has(d.phase)) {
        const snapshot = save(state);
        const restored = restoreLiveSimulation(snapshot);
        expect(restored).not.toBeNull();
        const copy = restored!.state;
        for (let j = 0; copy.golfers[0].detour && j < 400; j++) stepLive(copy, course, .025);
        expect(copy.golfers[0].pos).toEqual(origin);
        expect(copy.golfers[0].segIndex).toBe(addressIndex);
        expect(copy.concessionTransactions.filter(t => t.golferId === a.id)).toHaveLength(1);
        expect(copy.golfers[0].lastDrink).toMatchObject({ hole: 1, holeId: a.holeIds![0], shotNumber: 1, vendorName: "Sam" });
        expect(copy.golfers[0].wallet).toBe(0);
        expect(copy.pace!.beverageRevenue).toBe(8);
        const malformed = structuredClone(snapshot);
        malformed.state.golfers[0].detour!.midHole!.shotNumber++;
        expect(restoreLiveSimulation(malformed)).toBeNull();
        phases.add(d.phase);
      }
      if (d.phase === "return") expect(courseRemark(a, state.dayMinute)).toBe("thanks");
      cash += stepLive(state, course, .025).cashDelta;
    }
    expect(phases).toEqual(new Set(["outbound", "service", "return"]));
    expect(cash).toBe(8);
    expect(a.pos).toEqual(origin);
    expect(b.pos).not.toEqual(partner);
    expect(b.serviceWait?.hole).toBe(1);
    expect(courseRemark(a, state.dayMinute)).toBeUndefined();
    expect(state.concessionCollected).toBe(8);
    stepLive(state, course, .05);
    expect(a.detour).toBeUndefined();
    expect(a.segElapsed).toBeGreaterThan(0);
    expect(a.strokes).toBe(strokes);
    // The same pass cannot charge again, including its later walk-off check,
    // even if thirst, money and elapsed time would otherwise permit a sale.
    a.wallet = 8;
    a.needs = { hunger: 10, thirst: 95 };
    a.lastRefreshmentAt = state.dayMinute - 29;
    expect(refreshmentChoice(state, a, state.operationsByCourse![a.courseId!].beverage, 1)).toBeUndefined();
    for (let i = 0; a.scoredHoles === 0 && i < 2000; i++) stepLive(state, course, .025);
    expect(a.scoredHoles).toBe(1);
    expect(a.detour).toBeUndefined();
    expect(a.wallet).toBe(8);
    expect(state.concessionTransactions.filter(t => t.golferId === a.id)).toHaveLength(1);
  });

  it.each(["flight", "address", "putt", "tournament", "unavailable", "busy", "cost", "green", "tee", "blocked route"])(
    "keeps playing when the opportunity is %s", reason => {
      const { state, course, a, b, menu, addressIndex, flightIndex } = midSetup();
      a.segIndex = addressIndex;
      a.segElapsed = 0;
      a.pos = { ...a.segments[addressIndex].from };
      if (reason === "flight") { a.segIndex = flightIndex; a.ball = a.pos; }
      if (reason === "address") a.segElapsed = .001;
      if (reason === "putt") {
        let i = addressIndex;
        while (a.segments[i].kind !== "flight") i++;
        a.segments[i].shot = "putt";
      }
      if (reason === "tournament") a.tournamentId = "event";
      if (reason === "unavailable") state.vendors = [];
      if (reason === "busy") state.vendors![0].guestId = b.id;
      if (reason === "cost") a.wallet = 0;
      const x = Math.round(a.pos.x), y = Math.round(a.pos.y);
      if (reason === "green" || reason === "tee") course.tiles[y * course.width + x] = reason;
      if (reason === "blocked route") {
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++)
          if ((dx || dy) && y + dy >= 0) course.tiles[(y + dy) * course.width + x + dx] = "water";
      }
      expect(startMidHoleDetour(state, course, a, menu)).toBe(false);
      expect(a.detour).toBeUndefined();
      expect(a.refreshment).toBeUndefined();
      expect(state.concessionCollected).toBe(0);
      expect(state.vendors?.some(v => v.guestId === a.id)).toBe(false);
    });

  it("keeps natural partners' addresses and flights separate after a mid-hole service shifts their turns", () => {
    const { state, course, a } = midSetup(false);
    let sawStop = false, sawResume = false;
    for (let i = 0; state.golfers.includes(a) && a.scoredHoles === 0 && i < 5000; i++) {
      const hadStop = !!a.detour;
      stepLive(state, course, .025);
      sawStop ||= !!a.detour?.midHole;
      sawResume ||= hadStop && !a.detour;
      const playing = state.golfers.filter(g => {
        if (g.detour) return false;
        const s = g.segments[g.segIndex];
        return s?.holeIndex === 0 && (s.kind === "flight" || s.kind === "pause" && g.segElapsed > 0
          && g.segments[g.segIndex + 1]?.kind === "flight");
      });
      expect(playing.length).toBeLessThanOrEqual(1);
    }
    expect(sawStop).toBe(true);
    expect(sawResume).toBe(true);
    expect(a.scoredHoles).toBe(1);
    expect(a.lastDrink?.shotNumber).toBe(1);
  });

  it("preserves the safe break when a catch-up tick spans the next address and swing", () => {
    const { state, course, a, addressIndex } = midSetup();
    stepLive(state, course, .5);
    expect(a.detour?.midHole?.segmentIndex).toBe(addressIndex);
    expect(a.segIndex).toBe(addressIndex);
    expect(a.segElapsed).toBe(0);
    expect(a.ball).toBeNull();
    expect(a.strokes).toBe(0);
  });

  it.each(["funds", "menu"])("rechecks %s at mid-hole arrival without an incorrect charge", reason => {
    const { state, course, a, addressIndex } = midSetup();
    stepLive(state, course, .01);
    const origin = { ...a.pos };
    if (reason === "funds") a.wallet = 0;
    else state.operationsByCourse![a.courseId!].beverage.price = 50;
    for (let i = 0; a.detour && i < 400; i++) stepLive(state, course, .025);
    expect(a.pos).toEqual(origin);
    expect(a.segIndex).toBe(addressIndex);
    expect(a.lastDrink).toBeUndefined();
    expect(a.refreshment).toMatchObject({ result: "cost", hole: 1, holeId: a.holeIds![0], shotNumber: 1 });
    expect(state.concessionCollected).toBe(0);
    expect(restoreLiveSimulation(save(state))).not.toBeNull();
  });

  it("keeps a short legacy paid pause on reload without recharging or stretching its service", () => {
    const { state, course, a } = midSetup();
    stepLive(state, course, .01);
    // Old days stored the actual pause length, which remains authoritative.
    a.detour!.pause = .9;
    for (let n = 0; a.detour?.phase === "outbound" && n < 100; n++) stepLive(state, course, .025);
    expect(a.detour?.phase).toBe("service");
    const restored = restoreLiveSimulation(save(state))!.state;
    const guest = restored.golfers[0];
    expect(guest.detour!.pause).toBe(.9);
    expect(liveRenderData(restored, [], course)[0].handoffProgress).toBeCloseTo(guest.detour!.elapsed / .9);
    for (let n = 0; guest.detour && n < 200; n++) stepLive(restored, course, .025);
    expect(restored.concessionTransactions.filter(t => t.golferId === a.id)).toHaveLength(1);
    expect(guest.wallet).toBe(0);
    expect(guest.detour).toBeUndefined();
  });

  it("gives an arrival refusal real reply time, persists it, and never animates a handoff", () => {
    const { state, course, a } = midSetup();
    stepLive(state, course, .01);
    a.wallet = 0;
    for (let n = 0; a.detour?.phase === "outbound" && n < 100; n++) stepLive(state, course, .025);
    expect(a.detour).toMatchObject({ phase: "service", refused: true, pause: 5.6 });
    const frame = liveRenderData(state, [], course)[0];
    expect(frame.vendorOffer).toMatchObject({ phase: "reply", result: "cost", vendorName: "Sam" });
    expect(frame.handoffProgress).toBeUndefined();
    const restored = restoreLiveSimulation(save(state));
    expect(restored).not.toBeNull();
    const copy = restored!.state;
    for (let n = 0; copy.golfers[0].detour && n < 400; n++) stepLive(copy, course, .025);
    expect(copy.concessionTransactions).toHaveLength(0);
    expect(copy.golfers[0].refreshment).toMatchObject({ result: "cost", amount: 0 });
  });

  it("returns continuously to the exact lie when the attendant's shift ends without losing a stroke", () => {
    const { state, course, a, addressIndex } = midSetup();
    stepLive(state, course, .01);
    const origin = { ...a.detour!.path[0] }, planned = structuredClone(a.segments);
    stepLive(state, course, .05);
    const pivot = { ...a.pos };
    state.beverageCoverageByCourse![a.courseId!] = 0;
    stepLive(state, course, .025);
    expect(a.detour?.phase).toBe("return");
    expect(Math.hypot(a.pos.x - pivot.x, a.pos.y - pivot.y)).toBeLessThan(.2);
    expect(restoreLiveSimulation(save(state))).not.toBeNull();
    for (let i = 0; a.detour && i < 300; i++) stepLive(state, course, .025);
    expect(a.pos).toEqual(origin);
    expect(a.segIndex).toBe(addressIndex);
    expect(a.segments).toEqual(planned);
    expect(a.scoredHoles).toBe(0);
    expect(a.strokes).toBe(0);
    expect(a.wallet).toBe(8);
    expect(a.lastDrink).toBeUndefined();
  });
});

describe("attendant invitations and courteous refusals", () => {
  function opportunity(result: "satisfied" | "cost" | "limit") {
    const f = midSetup();
    const { a, state, addressIndex } = f;
    a.segIndex = addressIndex;
    a.segElapsed = 0;
    a.pos = { ...a.segments[addressIndex].from };
    // This fixture's independent patrol is several tiles away. Use a real
    // local staff cursor for the stationary conversation, without moving the
    // golfer, its retained ball or any itinerary points.
    const vendor = state.vendors![0];
    vendor.pos = { x: a.pos.x + 1.5, y: a.pos.y };
    a.wallet = result === "cost" ? 0 : 50;
    a.needs = { hunger: 5, thirst: result === "satisfied" ? 5 : 100 };
    const menu = result === "limit" ? { ...f.menu, menu: "beer_wine" as const } : f.menu;
    if (result === "limit") a.alcoholUnits = 1;
    return { ...f, menu, vendor };
  }

  it.each(["satisfied", "cost", "limit"] as const)("shows an unsolicited %s exchange with present staff, saves both phases and never charges", result => {
    const { a, state, course, menu, vendor, addressIndex } = opportunity(result);
    const planned = structuredClone(a.segments), origin = { ...a.pos }, wallet = a.wallet;
    expect(startMidHoleDetour(state, course, a, menu)).toBe(true);
    expect(a.detour).toBeUndefined();
    expect(a.refreshment).toBeUndefined();
    expect(vendor.guestId).toBe(a.id);
    expect(liveRenderData(state, [], course)[0]).toMatchObject({ vendorId: vendor.id, shot: null,
      vendorOffer: { phase: "offer", result, vendorName: "Sam" } });
    for (const elapsed of [2, 1]) {
      state.dayMinute += elapsed;
      stepVendorOffer(state, a, elapsed);
      expect(restoreLiveSimulation(save(state))).not.toBeNull();
      const bad = save(state);
      bad.state.golfers[0].vendorOffer!.elapsed = 6;
      expect(restoreLiveSimulation(bad)).toBeNull();
    }
    expect(a.refreshment).toMatchObject({ result, amount: 0, hole: 1, shotNumber: 1, vendorId: vendor.id, vendorName: "Sam" });
    expect(liveRenderData(state, [], course)[0].vendorOffer?.phase).toBe("reply");
    const copy = restoreLiveSimulation(save(state))!.state;
    stepVendorOffer(copy, copy.golfers[0], 3);
    expect(copy.refreshments).toHaveLength(1);
    stepVendorOffer(state, a, 3);
    expect(a.vendorOffer).toBeUndefined();
    expect(vendor.guestId).toBeUndefined();
    expect(a.wallet).toBe(wallet);
    expect(a.pos).toEqual(origin);
    expect(a.segIndex).toBe(addressIndex);
    expect(a.segElapsed).toBe(0);
    expect(a.segments).toEqual(planned);
    expect(state.concessionTransactions).toEqual([]);
    expect(startMidHoleDetour(state, course, a, menu)).toBe(false);
  });

  it.each(["distant", "busy", "missing", "water", "address", "flight", "tournament"] as const)("does not invent an exchange when staff or the pause is %s", reason => {
    const { a, b, state, course, menu, vendor, flightIndex } = opportunity("cost");
    if (reason === "distant") vendor.pos.x = a.pos.x + 4;
    if (reason === "busy") vendor.guestId = b.id;
    if (reason === "missing") state.vendors = [];
    if (reason === "water") for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++)
      if (dx || dy) course.tiles[(Math.round(a.pos.y) + dy) * course.width + Math.round(a.pos.x) + dx] = "water";
    if (reason === "address") a.segElapsed = .01;
    if (reason === "flight") { a.segIndex = flightIndex; a.ball = a.pos; }
    if (reason === "tournament") a.tournamentEntrantId = "entrant";
    expect(startMidHoleDetour(state, course, a, menu)).toBe(false);
    expect(a.vendorOffer).toBeUndefined();
    expect(a.refreshment).toBeUndefined();
    expect(state.concessionCollected).toBe(0);
  });

  it("cancels before the reply when the attendant leaves, without a phantom refusal", () => {
    const { a, state, course, menu } = opportunity("cost");
    expect(startMidHoleDetour(state, course, a, menu)).toBe(true);
    state.vendors = [];
    stepVendorOffer(state, a, 1);
    expect(a.vendorOffer).toBeUndefined();
    expect(a.refreshment).toBeUndefined();
    expect(state.refreshments ?? []).toEqual([]);
    expect(restoreLiveSimulation(save(state))).not.toBeNull();
    cancelVendorOffer(state, a);
  });
});
