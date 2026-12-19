import { describe, expect, it } from "vitest";
import { normalizeLivingClub } from "../livingClub/livingClub";
import { DEFAULT_STATE } from "../gameState";
import { applyAction } from "../../core/reducer";
import type { PlayerPlayableRound } from "../models/playerProTypes";
import { advanceNeighbors, startNeighbors } from "./practiceNeighbors";
import { drinkStroke, midHoleDrinkEligible, neighborChoice, neighborNeeds } from "./neighborLife";
import { practiceDetours, practiceVendors } from "./neighborDetours";
import { staffFromLevel } from "../live/pace";
import { normalizeOperations } from "../models/courseOperations";
import { walkPathAuthority } from "../live/walkPath";
import { validNeighbor } from "./neighborCursor";
import { snapshotNeighbors } from "../../ui/playerPro/usePlayerShotPlayback";
import type { SavePayload } from "../../utils/save";

function threeHoles(rows = [20, 10, 30], greenX = 31) {
  let state = structuredClone(DEFAULT_STATE);
  const { course } = state;
  course.tiles.fill("rough");
  course.elevations.fill(0);
  course.obstacles = [];
  course.buildings = [];
  for (const [i, y] of rows.entries()) {
    state = applyAction(state, { type: "PLACE_HOLE", holeIndex: i, tee: { x: 12, y }, green: { x: greenX, y } });
  }
  const layout = state.course.layouts![0]!;
  layout.state = "open";
  layout.publishedHoleIds = state.course.holes.map(h => h.id!);
  const home = state.course.holes[0]!;
  const round = { id: "practice-neighbors", kind: "exhibition", opponent: { id: "other" },
    phase: "awaiting_shot", currentHoleIndex: 0, practicePartner: { version: 1, shots: [], status: "waiting" },
    course: { courseId: layout.id, holes: [{ ...home, pin: home.green }] } } as unknown as PlayerPlayableRound;
  return { course: state.course, round, layout };
}

describe("neighboring practice groups", () => {
  it("plays committed strokes, holds for a clear tee and carries both scores with the same players", () => {
    const { course, round } = threeHoles();
    const original = JSON.stringify({ course, round });
    const groups = startNeighbors(course, round, 995463);
    expect(groups).toHaveLength(2);
    const ids = groups.map(group => group.roster.map(player => player.id));
    expect(new Set(ids.flat()).size).toBe(4);
    const holes = groups.map(group => group.cursor.holeId);
    const firstPlans = groups.map(group => group.plan);
    const played = [new Set<string>(), new Set<string>()];
    const finishes = new Map<number, number>();
    const first = advanceNeighbors(groups, 65);
    expect(first[0]?.marker).toBeDefined();
    expect(first[1]).toBeUndefined();
    let held = false;
    for (let elapsed = 0; elapsed < 150000; elapsed += 80) {
      const states = advanceNeighbors(groups, 80);
      expect(groups[0]!.cursor.holeId).not.toBe(groups[1]!.cursor.holeId);
      if (states[0]?.transfer) break;
      states.forEach((frame, slot) => {
        if (!frame) return;
        if (frame.scores) {
          if (!finishes.has(slot)) finishes.set(slot, elapsed);
          expect(frame.marker.complete).toBe(true);
          expect(frame.scores.map(s => s.strokes)).toEqual(firstPlans[slot]!.evidence.group.map(g => g.strokes));
          expect(frame.scores.every(s => s.holed)).toBe(true);
          if (finishes.size === 1) held = true;
        }
        if (frame.marker.progress === 1) played[slot]!.add(frame.marker.golferId + "/" + frame.marker.shotId);
      });
    }
    expect(held).toBe(true);
    expect(finishes.size).toBe(2);
    expect(finishes.get(0)).not.toBe(finishes.get(1));
    expect(groups.map(g => g.cursor.holeId)).toEqual([...holes].reverse());
    const transfers = advanceNeighbors(groups, 100);
    for (const [i, group] of groups.entries()) {
      expect([...played[i]!]).toEqual(firstPlans[i]!.shots.map(s => s.golferId + "/" + s.shotId));
      expect(firstPlans[i]!.shots.some(s => s.shot.club === "Putter")).toBe(true);
      expect(group.plan.evidence.group.map(player => player.id)).toEqual(ids[i]);
      expect(group.cursor.card).toEqual([{ holeId: holes[i], index: firstPlans[i]!.evidence.holeIndex,
        par: firstPlans[i]!.evidence.group[0]!.par, strokes: firstPlans[i]!.scores.map(s => s.strokes) }]);
      expect(transfers[i]?.transfer?.from).toEqual(firstPlans[i]!.evidence.playback?.pin);
      expect(transfers[i]?.transfer?.to).toEqual(course.holes[group.index]!.tee);
      expect(transfers[i]?.transfer?.progress).toBeGreaterThan(0);
    }
    const completed = new Set<number>();
    for (let i = 0; i < 1500 && groups[0]!.cursor.visit === 1; i++) {
      const frames = advanceNeighbors(groups, 100);
      frames.forEach((f, slot) => {
        if (!f?.scores) return;
        const group = groups[slot]!;
        expect(group.cursor.card?.map(row => row.holeId)).toEqual([holes[slot], holes[1 - slot]]);
        expect(group.cursor.card?.[1]?.strokes).toEqual(f.scores.map(s => s.holed ? s.strokes : null));
        completed.add(slot);
      });
    }
    expect(completed.size).toBe(2);
    const next = advanceNeighbors(groups, 50);
    expect(next[0]?.marker).toBeDefined();
    expect(next[1]).toBeUndefined();
    for (const group of groups) {
      expect(group.cursor.visit).toBe(2);
      expect(group.cursor.card).toEqual([]);
      expect(group.roster.every(p => !ids.flat().includes(p.id))).toBe(true);
    }
    expect(JSON.stringify({ course, round })).toBe(original);
  });

  it("uses the next vacant hole in published order while another group still plays", () => {
    const { course, round, layout } = threeHoles([20, 10, 30, 40]);
    // Slot zero plays 2 then 4, while slot one plays 3 then 2.
    const [one, two, three, four] = layout.publishedHoleIds;
    layout.publishedHoleIds = [one!, two!, four!, three!];
    const groups = startNeighbors(course, round, 21);
    const [first, second] = groups;
    first!.cursor.turn = first!.plan.shots.length - 1;
    first!.cursor.phase = 1;
    for (let i = 0; i < 55; i++) advanceNeighbors(groups, 100);
    expect(first!.cursor.holeId).toBe(four);
    expect(first!.cursor.transferProgress).toBeGreaterThan(0);
    const trip = advanceNeighbors(groups, 0)[0]!.transfer!;
    const direct = Math.hypot(trip.from.x - trip.to.x, trip.from.y - trip.to.y);
    expect(trip.durationMs).toBeGreaterThanOrEqual((direct - 4) * 1000);
    const saved = structuredClone(groups.map(g => g.cursor));
    const restored = startNeighbors(course, { ...round, neighbors: saved }, 21);
    expect(advanceNeighbors(restored, 0)[0]?.transfer).toEqual(trip);
    expect(second!.cursor.holeId).toBe(three);
    expect(second!.cursor.card).toEqual([]);
    for (let i = 0; i < 4200; i++) {
      advanceNeighbors(groups, 100);
      expect(new Set(groups.map(g => g.cursor.holeId)).size).toBe(2);
      if (groups.every(g => g.cursor.visit === 2)) break;
    }
    expect(groups.map(g => g.cursor.visit)).toEqual([2, 2]);
  });

  it("freezes independent clocks and restores both at the same lie without writing into a prior save", () => {
    const { course, round } = threeHoles();
    const groups = startNeighbors(course, round, 777);
    for (let i = 0; i < 220; i++) advanceNeighbors(groups, 55);
    const before = advanceNeighbors(groups, 0);
    const payload = { world: { playerPro: { activeRound: round } } } as unknown as SavePayload;
    const clock = { roundId: round.id, cursors: groups.map(g => g.cursor) };
    expect(snapshotNeighbors(payload, { ...clock, roundId: "stale" })).toBe(payload);
    const saved = snapshotNeighbors(payload, clock);
    const restored = JSON.parse(JSON.stringify(saved.world.playerPro!.activeRound!));
    const resumed = startNeighbors(course, restored, 777);
    expect(advanceNeighbors(resumed, 0)).toEqual(before);
    expect(advanceNeighbors(groups, 83)).toEqual(advanceNeighbors(resumed, 83));
    expect(saved.world.playerPro!.activeRound!.neighbors).toEqual(restored.neighbors);
    expect(round.neighbors).toBeUndefined();
    expect(validNeighbor({ ...groups[0]!.cursor, phase: NaN })).toBeFalsy();
  });

  it("restores the same uniforms, scores and destination on a different hole, even in mid-transfer", () => {
    const { course, round } = threeHoles();
    const groups = startNeighbors(course, round, 42);
    for (let i = 0; i < 1500 && groups[0]!.cursor.transferProgress === undefined; i++) advanceNeighbors(groups, 100);
    for (const ticks of [8, 98]) {
      for (let t = 0; t < ticks; t++) advanceNeighbors(groups, 100);
      const cursors = JSON.parse(JSON.stringify(groups.map(g => g.cursor)));
      expect(cursors.every(validNeighbor)).toBe(true);
      expect(cursors[0].card).toHaveLength(1);
      const loaded = startNeighbors(course, { ...round, neighbors: cursors.reverse() }, 42);
      expect(loaded.map(g => g.cursor)).toEqual(groups.map(g => g.cursor));
      expect(advanceNeighbors(loaded, 0)).toEqual(advanceNeighbors(groups, 0));
      expect(advanceNeighbors(loaded, 60)).toEqual(advanceNeighbors(groups, 60));
      expect(validNeighbor({ ...cursors[0], transferProgress: Infinity })).toBe(false);
      expect(validNeighbor({ ...cursors[0], card: [null] })).toBe(false);
      const invalid = startNeighbors(course, { ...round, neighbors: [cursors[0], cursors[0]] }, 42);
      expect(invalid.map(g => g.cursor.card)).toEqual([[], []]);
    }
  });

  it("keeps a member with their own card after a save and a roster reorder", () => {
    const { course, round } = threeHoles();
    const regulars = normalizeLivingClub({ regulars: [
      { id: "other", name: "Opponent", archetype: "casual" },
      { id: "member", name: "Taylor", member: true, archetype: "lowHandicap" },
      { id: "regular", name: "Pat", archetype: "senior" },
    ] }).regulars;
    const prior = structuredClone(regulars);
    const groups = startNeighbors(course, round, 73, regulars);
    const member = groups[0]!.roster.findIndex(p => p.id === "member");
    expect(member).toBeGreaterThanOrEqual(0);
    const score = groups[0]!.plan.scores[member]!;
    for (let i = 0; i < 1600 && groups[0]!.cursor.transferProgress === undefined; i++) advanceNeighbors(groups, 100);
    const loaded = startNeighbors(course, { ...round, neighbors: groups.map(g => structuredClone(g.cursor)) }, 73, [...regulars].reverse());
    expect(loaded[0]!.roster[member]).toMatchObject({ id: "member", status: "member", name: "Taylor" });
    expect(loaded[0]!.cursor.card?.[0]?.strokes[member]).toBe(score.holed ? score.strokes : null);
    expect(loaded[0]!.plan.evidence.group[member]!.id).toBe("member");
    expect(loaded.flatMap(group => group.roster).some(p => p.id === "other")).toBe(false);
    expect(regulars).toEqual(prior);
  });

  it("replaces a pair only after completing the entire available circuit", () => {
    const { course, round } = threeHoles([20, 10]);
    const groups = startNeighbors(course, round, 91);
    expect(groups).toHaveLength(1);
    const first = groups[0]!.cursor.golferIds;
    for (let i = 0; i < 1500 && groups[0]!.cursor.visit === 1; i++) advanceNeighbors(groups, 100);
    expect(groups[0]!.cursor).toMatchObject({ visit: 2, turn: 0, card: [] });
    expect(groups[0]!.cursor.golferIds).not.toEqual(first);
    expect(groups[0]!.cursor.transferProgress).toBeUndefined();
  });

  it("keeps legacy visitors for the rest of their round", () => {
    const { course, round, layout } = threeHoles();
    const old = layout.publishedHoleIds.slice(1, 3).map(holeId => ({ holeId, visit: 3, turn: 1, phase: .31, waitMs: 0 }));
    const groups = startNeighbors(course, { ...round, neighbors: old }, 44);
    const original = groups.map(group => group.cursor.golferIds);
    expect(original.flat().every(id => id?.startsWith("neighbor-"))).toBe(true);
    for (let i = 0; i < 1500 && groups[0]!.cursor.transferProgress === undefined; i++) advanceNeighbors(groups, 100);
    expect(groups[0]!.cursor.transferProgress).toBe(0);
    expect(groups.map(g => g.plan.evidence.group.map(person => person.id))).toEqual(original);
    const resumed = startNeighbors(course, { ...round, neighbors: groups.map(g => g.cursor) }, 44);
    expect(advanceNeighbors(resumed, 0)).toEqual(advanceNeighbors(groups, 0));
  });

  it("excludes closed, unpublished, duplicate and unplayable holes", () => {
    const { course, round, layout } = threeHoles();
    const start = () => startNeighbors(course, round, 7);
    expect(startNeighbors(course, { ...round, practicePartner: undefined }, 7)).toEqual([]);
    layout.state = "closed";
    expect(start()).toEqual([]);
    layout.state = "open";
    layout.publishedHoleIds = [course.holes[0]!.id!];
    expect(start()).toEqual([]);
    layout.publishedHoleIds = course.holes.map(h => h.id!);
    course.holes[1] = { ...course.holes[0]!, id: course.holes[1]!.id };
    course.holes[2]!.green = null;
    expect(start()).toEqual([]);
  });
});

describe("visible practice scorecard", () => {
  it("publishes the current club but no future results, and only adds a hole once completed", async () => {
    const { practiceDetails, pickPracticeGolfer } = await import("../../ui/playerPro/practiceGallery");
    const { translateCurrent } = await import("../../i18n/core");
    const { course, round } = threeHoles();
    const groups = startNeighbors(course, round, 995463);
    const group = groups[0]!;
    const first = advanceNeighbors(groups, 0)[0]!;
    const visible = () => practiceDetails(group, advanceNeighbors(groups, 0)[0]!.marker, translateCurrent);
    const initial = visible();
    expect(initial.map(p => p.strokes)).toEqual([0, 0]);
    expect(initial.every(p => !p.thought)).toBe(true);
    expect(initial[0]?.club).toBe(first.marker.shot.club);
    expect(initial[1]?.club).toBeUndefined();
    expect(initial[0]?.color).not.toBe(initial[1]?.color);
    expect(initial.every(p => !p.events?.length && !p.completed.length && !p.finished)).toBe(true);
    for (let i = 0; i < 1400 && !group.cursor.card?.length; i++) advanceNeighbors(groups, 100);
    const scores = visible();
    expect(scores.every(p => p.finished)).toBe(true);
    expect(scores.map(p => p.thought)).toEqual(group.plan.evidence.group.map(p => p.thought));
    expect(scores.map(p => p.strokes)).toEqual(group.plan.scores.map(score => score.strokes));
    for (let i = 0; i < 1400 && group.cursor.transferProgress == null; i++) advanceNeighbors(groups, 100);
    expect(visible().map(p => p.id)).toEqual(initial.map(p => p.id));
    expect(visible().map(p => p.events)).toEqual(scores.map(p => p.events));
    expect(visible().map(p => p.thought)).toEqual(scores.map(p => p.thought));
    const loaded = startNeighbors(course, { ...round, neighbors: groups.map(g => structuredClone(g.cursor)) }, 995463);
    expect(practiceDetails(loaded[0]!, advanceNeighbors(loaded, 0)[0]!.marker, translateCurrent)).toEqual(visible());
    expect(visible().map(p => p.completed[0]?.strokes)).toEqual(scores.map(p => p.strokes));
    expect(visible().every(p => p.strokes === 0 && !p.club && p.walkingToTee)).toBe(true);
    const bodies = initial.map(({ id }, i) => ({ id, head: { x: i * 14, y: 20 }, base: { x: i * 14, y: 60 }, foot: { x: 0, y: 0 } }));
    expect(pickPracticeGolfer(bodies, { x: 10, y: 35 })).toBe(initial[1]?.id);
    expect(pickPracticeGolfer(bodies, { x: 1, y: 20 })).toBe(initial[0]?.id);
    expect(pickPracticeGolfer(bodies, { x: 80, y: 55 })).toBeUndefined();
  });
});

describe("neighbor service and conversation", () => {
  it("waits for settled shots and gives the partner time to speak before the reply", async () => {
    const { practiceLife } = await import("../../ui/playerPro/practiceLife");
    const { translateCurrent: t } = await import("../../i18n/core");
    const { course, round } = threeHoles();
    const groups = startNeighbors(course, round, 995463);
    const g = groups[0]!;
    const frame = advanceNeighbors(groups, 0)[0]!.marker;
    const start = practiceLife(g, frame, t);
    expect(start.speech).toBeUndefined();
    expect(start.members.every(m => !m.memories.length && !m.served)).toBe(true);
    const call = practiceLife(g, { ...frame, progress: 1, transferProgress: .12 }, t);
    expect(call.speech?.id).toBe(g.roster[1].id);
    expect(call.members[0]!.needs.thirst).toBeGreaterThan(start.members[0]!.needs.thirst);
    const reply = practiceLife(g, { ...frame, progress: 1, transferProgress: .8 }, t);
    expect(reply.speech?.id).toBe(g.roster[0].id);
    expect(reply.members[0]!.memories[0]).toContain(reply.speech!.text);
    expect(call.members[0]!.memories[0]).not.toContain(reply.speech!.text);
    expect(reply.members[0]!.needs).toEqual(call.members[0]!.needs);
    const quiet = practiceLife(g, { ...frame, progress: 1, transferDurationMs: 20000, transferProgress: .6 }, t);
    expect(quiet.speech).toBeUndefined();
    expect(quiet.members[0]!.memories).toEqual(reply.members[0]!.memories);
  });

  function serviceRound(mode: "cart" | "snack" | "closed" | "expensive" | "off" | "far" | "blocked", solo = false) {
    const { course, round, layout } = threeHoles();
    const staff = staffFromLevel(2, layout.id);
    if (mode === "closed") staff[1]!.shiftStart = 300;
    layout.operations = normalizeOperations();
    const counter = mode === "snack" || mode === "far" || mode === "blocked";
    Object.assign(layout.operations.beverage, { price: mode === "expensive" ? 80 : 4,
      menu: mode === "off" || counter ? "off" : "refreshments", passes: 2 });
    if (counter) course.buildings.push({ type: "snack_bar", x: mode === "far" ? 43 : 34, y: 10, price: 4 });
    if (mode === "blocked") {
      for (let j = 0; j < course.height; j++) course.tiles[j * course.width + 33] = "water";
    }
    // This roster has a thirsty first customer under the personal demand curve.
    const groups = startNeighbors(course, round, 995472, [], staff);
    const g = groups[0]!;
    if (solo) {
      g.service.operations.beverage.price = 10;
      g.roster[0].personality.spendPropensity = 1;
      g.roster[1].personality.spendPropensity = 0;
    }
    const initial = JSON.stringify(round);
    const first = practiceVendors(groups);
    if (mode === "cart") expect(first).toHaveLength(1);
    if (mode !== "expensive" && mode !== "cart") expect(first).toEqual([]);
    // This fixture isolates the greenside fallback. Mid-hole reservations have
    // their own coverage below, and can legitimately delay this same cart.
    for (let n = 0; n < 1200 && !g.cursor.card?.length; n++) {
      for (const group of groups) group.cursor.midBreakTurn = group.cursor.turn;
      advanceNeighbors(groups, 80);
    }
    const marker = advanceNeighbors(groups, 0)[0]!.marker;
    expect(marker.complete).toBe(true);
    return { groups, g, initial, round, staff, course, marker, first };
  }

  it("checks shift, price, location and menu before authorizing a walk or a sale", () => {
    const test = (mode: Parameters<typeof serviceRound>[0]) => {
      const { groups, g, marker, round, initial } = serviceRound(mode);
      const strokes = [...g.cursor.card![0]!.strokes];
      const start = neighborNeeds(g, 0, marker);
      for (let i = 0; i < 260 && g.cursor.detour; i++) advanceNeighbors(groups, 80);
      const result = neighborNeeds(g, 0, marker);
      expect(g.cursor.card![0]!.strokes).toEqual(strokes);
      expect(JSON.stringify(round)).toBe(initial);
      return { start, result };
    };
    const served = test("cart");
    expect(served.start.stops).toEqual([]);
    expect(served.result.stops[0]?.kind).toBe("refreshment");
    expect(served.result.needs.thirst).toBeLessThan(served.start.needs.thirst);
    const closed = test("closed").result;
    expect(closed.stops[0]?.kind).toBe("thirsty");
    expect(closed.hint).toBe(closed.needs.thirst >= 50 ? "staff" : undefined);
    expect(test("expensive").result.stops[0]?.kind).toBe("expensive");
    for (const mode of ["off", "far", "blocked"] as const) expect(test(mode).result.needs).toEqual(closed.needs);
    const snack = test("snack");
    expect(snack.result.stops[0]?.kind).toBe("snack");
    expect(snack.result.needs.hunger).toBeLessThan(snack.start.needs.hunger);
  });

  it("lets the vendor ask and the golfer decline without a walk, payment or extra wait", async () => {
    const { practiceLife } = await import("../../ui/playerPro/practiceLife");
    const { translateCurrent: t } = await import("../../i18n/core");
    const { groups, g, course, round, marker, staff } = serviceRound("expensive");
    const visit = g.cursor.invitation!;
    expect(visit).toMatchObject({ seat: 0, result: "cost", vendorId: staff[1]!.id });
    const vendors = practiceVendors(groups);
    expect(vendors[0]?.moving).toBe(false);
    expect(practiceLife(g, marker, t, [], vendors).speech?.id).toBe(visit.vendorId);
    const needs = neighborNeeds(g, 0, marker).needs;
    const score = structuredClone(g.cursor.card);
    for (let i = 0; i < 20; i++) advanceNeighbors(groups, 100);
    const saved = groups.map(group => structuredClone(group.cursor));
    const loaded = startNeighbors(course, { ...round, neighbors: saved }, 995472, [], staff);
    const guest = loaded[0]!;
    expect(guest.cursor.invitation).toEqual(visit);
    expect(practiceLife(guest, marker, t, [], practiceVendors(loaded)).speech).toMatchObject({
      id: guest.roster[0].id, vendor: false, text: t("golfer.vendor.cost"),
    });
    expect(validNeighbor({ ...saved[0]!, invitation: { ...visit, seat: 2 } })).toBe(false);
    expect(startNeighbors(course, { ...round, neighbors: saved }, 995472, [], [staff[0]!])[0]!.cursor.invitation).toBeUndefined();
    for (let i = 0; i < 20; i++) advanceNeighbors(loaded, 100);
    expect(guest.cursor.invitation).toBeUndefined();
    expect(practiceVendors(loaded)[0]?.moving).toBe(true);
    expect(guest.cursor.waitMs).toBe(1200);
    expect(guest.cursor.card).toEqual(score);
    expect(guest.cursor.drinks).toBeUndefined();
    expect(guest.cursor.detour).toBeUndefined();
    expect(neighborNeeds(guest, 0, marker).needs).toEqual(needs);
  });

  it("lets a single shopper leave their partner at the green and rejoin before the transfer", () => {
    const { groups, g, marker } = serviceRound("cart", true);
    expect(practiceDetours(g).map(p => p.id)).toEqual([g.roster[0].id]);
    const partner = neighborNeeds(g, 1, marker);
    for (let i = 0; i < 250 && g.cursor.detour; i++) {
      expect(g.cursor.transferProgress).toBeUndefined();
      advanceNeighbors(groups, 80);
    }
    expect(g.cursor.detour).toBeUndefined();
    expect(neighborNeeds(g, 1, marker)).toEqual(partner);
    expect(neighborNeeds(g, 0, marker).stops[0]?.kind).toBe("refreshment");
  });

  it.each(["cart", "snack"] as const)("walks independently to the %s, restores mid-trip and returns to the same feet", mode => {
    const { groups, g, course, round, staff, marker, first } = serviceRound(mode);
    const start = practiceDetours(g);
    expect(start.length).toBeGreaterThan(0);
    const waiting = practiceVendors(groups);
    if (mode === "cart") {
      expect(waiting[0]?.distance).toBeGreaterThan(first[0]!.distance);
      expect(waiting[0]?.moving).toBe(false);
    }
    const { isWalkable } = walkPathAuthority(course);
    const seen = new Set<string>();
    const paid = new Set<string>();
    const previous = new Map(start.map(p => [p.id, p.point]));
    const quick = groups.map(group => ({ ...group.cursor }));
    const snapshot = JSON.stringify(quick);
    for (let n = 0; n < 300 && g.cursor.detour; n++) {
      const detours = practiceDetours(g);
      const vendor = practiceVendors(groups)[0];
      const stops = detours.filter(d => d.phase === "waiting" || d.phase === "service");
      const x = stops.map(d => d.point.x - d.point.y);
      if (vendor) x.push(vendor.x - vendor.y);
      for (let i = 0; i < x.length; i++) {
        for (const other of x.slice(i + 1)) expect(Math.abs(x[i]! - other)).toBeGreaterThanOrEqual(.7);
      }
      if (vendor?.guestId) {
        const guest = detours.find(d => d.id === vendor.guestId)!;
        expect(guest.phase).toBe("service");
        expect(Math.hypot(guest.point.x - vendor.x, guest.point.y - vendor.y)).toBeLessThanOrEqual(1.5);
      }
      for (const person of detours) {
        const { point, id, phase, sip } = person;
        const prior = previous.get(id)!;
        expect(Math.hypot(point.x - prior.x, point.y - prior.y)).toBeLessThan(.2);
        expect(isWalkable(Math.round(point.x), Math.round(point.y))).toBe(true);
        previous.set(id, point);
        if (sip !== undefined) paid.add(id);
        const seat = g.roster.findIndex(p => p.id === id);
        const history = neighborNeeds(g, seat, marker).stops;
        expect(history.length).toBe(Number(paid.has(id)));
        if (!seen.has(phase)) {
          seen.add(phase);
          const rows = JSON.parse(JSON.stringify(groups.map(a => a.cursor)));
          expect(rows.every(validNeighbor)).toBe(true);
          const restored = startNeighbors(course, { ...round, neighbors: rows.reverse() }, 995472, [], staff);
          expect(practiceDetours(restored[0]!)).toEqual(detours);
          expect(practiceVendors(restored)).toEqual(practiceVendors(groups));
          expect(neighborNeeds(restored[0]!, seat, marker).stops).toEqual(history);
          advanceNeighbors(groups, 0);
          expect(practiceDetours(g)).toEqual(detours);
        }
      }
      advanceNeighbors(groups, 80);
    }
    expect(g.cursor.detour).toBeUndefined();
    expect(paid.size).toBe(start.length);
    for (const p of start) {
      const end = previous.get(p.id)!;
      expect(Math.hypot(end.x - p.point.x, end.y - p.point.y)).toBeLessThan(.2);
    }
    expect([...seen]).toEqual(expect.arrayContaining(["outbound", "service", "return"]));
    expect(JSON.stringify(quick)).toBe(snapshot);
    expect(validNeighbor({ ...quick[0]!, detour: { elapsed: Infinity } })).toBe(false);
    expect(validNeighbor({ ...quick[0]!, patrol: { elapsed: 10, walkers: [{ id: "bad", distance: -1 }] } })).toBe(false);
  });
});


describe("practice mid-hole drink breaks", () => {
  it("uses the guest’s own stroke count after a penalty and before the next shot", () => {
    const shots = ["a", "b", "a", "b", "a"].map((golferId, i) => ({ golferId, shot: { penaltyStrokes: i === 0 ? 1 : 0 } }));
    expect(drinkStroke(shots, 2, "a")).toBe(3);
    expect(drinkStroke(shots, 2, "b")).toBe(1);
  });

  function setup() {
    const { course, round, layout } = threeHoles([20, 10, 30], 55);
    const staff = staffFromLevel(2, layout.id);
    staff[1]!.name = "Robin";
    layout.operations = normalizeOperations();
    Object.assign(layout.operations.beverage, { price: 4, menu: "refreshments", passes: 2 });
    const groups = startNeighbors(course, round, 995468, [], staff);
    for (let n = 0; n < 12000; n++) {
      advanceNeighbors(groups, 80);
      const group = groups.find(g => g.cursor.detour?.midHole);
      if (group) return { course, round, staff, groups, group };
    }
    throw new Error("Expected a physical mid-hole cart encounter");
  }

  it("pauses only settled non-putts, reserves one attendant and restores every trip phase exactly", () => {
    const { course, round, staff, groups, group: g } = setup();
    const turn = g.cursor.turn, phase = g.cursor.phase, card = structuredClone(g.cursor.card);
    const frame = advanceNeighbors(groups, 0)[g.slot]!.marker;
    expect(frame.complete).toBe(false);
    expect(frame.progress).toBe(1);
    expect(phase).toBe(1);
    expect(frame.shot.club).not.toBe("Putter");
    expect(g.plan.shots[turn + 1]!.shot.club).not.toBe("Putter");
    const start = practiceDetours(g);
    const waiting = practiceVendors(groups).find(v => v.id === g.excursion!.vendorId)!;
    expect(waiting.moving).toBe(false);
    const before = start.map(w => neighborNeeds(g, g.roster.findIndex(p => p.id === w.id), frame).needs.thirst);
    const frozen = JSON.stringify(groups.map(group => ({ ...group.cursor })));
    for (const w of start) {
      const own = g.plan.shots.slice(0, turn + 1).filter(s => s.golferId === w.id).at(-1)!;
      expect(g.roster.every(p => g.plan.shots.slice(0, turn + 1).some(s => s.golferId === p.id))).toBe(true);
      expect(g.plan.shots[turn]!.pair!.end.find(p => p.golferId === w.id)!.lie).toEqual(own.shot.rest);
      expect(own.shot.club).not.toBe("Putter");
      expect(own.shot.lieAfter).not.toBe("green");
      expect(own.shot.motion!.events.at(-1)!.kind).toBe("rest");
    }
    const observed = new Set<string>();
    while (g.cursor.detour) {
      const walks = practiceDetours(g);
      expect(g.cursor.turn).toBe(turn);
      expect(g.cursor.phase).toBe(phase);
      expect(g.cursor.card).toEqual(card);
      for (const w of walks) {
        const seat = g.roster.findIndex(p => p.id === w.id);
        const receipts = g.cursor.drinks?.filter(r => r.holeId === g.cursor.holeId && r.turn === turn && r.seat === seat) ?? [];
        expect(receipts.length).toBe(Number(w.sip !== undefined || w.phase === "return"));
      }
      // Reload once per phase and compare the very next tick to the
      // uninterrupted pair. A second restored copy can mask a common error.
      const phaseKey = walks.map(w => w.sip != null ? "sip" : w.phase).join("/");
      let loaded: typeof groups | undefined;
      if (!observed.has(phaseKey)) {
        observed.add(phaseKey);
        const saved = JSON.parse(JSON.stringify(groups.map(group => group.cursor)));
        expect(saved.every(validNeighbor)).toBe(true);
        loaded = startNeighbors(course, { ...round, neighbors: saved.reverse() }, 995468, [], staff);
        expect(practiceDetours(loaded[g.slot]!)).toEqual(walks);
        expect(practiceVendors(loaded)).toEqual(practiceVendors(groups));
        for (const seat of [0, 1]) {
          expect(neighborNeeds(loaded[g.slot]!, seat, frame)).toEqual(neighborNeeds(g, seat, frame));
        }
      }
      const uninterrupted = advanceNeighbors(groups, 80);
      if (loaded) expect(advanceNeighbors(loaded, 80)).toEqual(uninterrupted);
    }
    expect(observed.size).toBeGreaterThan(2);
    const receipts = g.cursor.drinks!.filter(r => r.holeId === g.cursor.holeId && r.turn === turn);
    expect(receipts).toHaveLength(start.length);
    expect(receipts.every(r => r.vendorName === "Robin" && r.shot > 0)).toBe(true);
    start.forEach((w, i) => expect(neighborNeeds(g, g.roster.findIndex(p => p.id === w.id), frame).needs.thirst).toBeLessThan(before[i]!));
    const snapshot = groups.map(group => ({ ...group.cursor }));
    advanceNeighbors(groups, 80);
    expect(JSON.stringify(snapshot)).not.toBe(frozen);
    expect(g.cursor.turn).toBe(turn + 1);
    expect(g.cursor.drinks).toEqual(receipts);
  });

  it("rejects address, unarrived stations, changed access and inconsistent saved handoffs", () => {
    const { course, round, staff, groups, group: g } = setup();
    const seat = g.excursion!.walks[0]!.seat;
    expect(midHoleDrinkEligible(g, seat)).toBe(true);
    g.cursor.phase = .99;
    expect(midHoleDrinkEligible(g, seat)).toBe(false);
    g.cursor.phase = 1;
    const station = g.plan.shots[g.cursor.turn]!.pair!.end.find(p => p.golferId === g.roster[seat]!.id)!;
    const oldLie = station.lie;
    station.lie = { x: oldLie.x + 2, y: oldLie.y };
    expect(midHoleDrinkEligible(g, seat)).toBe(false);
    station.lie = oldLie;
    const saved = groups.map(group => structuredClone(group.cursor));
    const restore = (rows = saved, workers = staff, ground = course) => startNeighbors(ground, { ...round, neighbors: rows }, 995468, [], workers);
    expect(restore()[g.slot]!.cursor.detour).toEqual(g.cursor.detour);
    expect(restore(saved, [staff[0]!])[g.slot]!.cursor.detour).toBeUndefined();
    const closed = structuredClone(course);
    closed.layouts![0]!.operations!.beverage.menu = "off";
    expect(restore(saved, staff, closed)[g.slot]!.cursor.detour).toBeUndefined();
    const blocked = structuredClone(course);
    const end = g.excursion!.walks[0]!.path.at(-1)!;
    blocked.tiles[Math.round(end.y) * blocked.width + Math.round(end.x)] = "water";
    expect(restore(saved, staff, blocked)[g.slot]!.cursor.detour).toBeUndefined();
    const inconsistent = structuredClone(saved);
    inconsistent[g.slot]!.detour!.elapsed = g.excursion!.walks[0]!.servedAt + 1;
    expect(restore(inconsistent)[g.slot]!.cursor.detour).toBeUndefined();
    expect(validNeighbor({ ...saved[g.slot]!, detour: { ...saved[g.slot]!.detour!, walks: [] } })).toBe(false);
  });

  it("keeps historical mid-hole purchases separate from a new green offer", () => {
    const { groups, group: g } = setup();
    while (g.cursor.detour) advanceNeighbors(groups, 80);
    const receipts = structuredClone(g.cursor.drinks!);
    const was = g.cursor.turn;
    // Resolve the remaining retained turns; the earned relief must suppress
    // another offer at this green during the same drink cooldown.
    while (!g.cursor.card!.some(row => row.holeId === g.cursor.holeId)) advanceNeighbors(groups, 80);
    for (const receipt of receipts.filter(r => r.turn === was)) {
      expect(neighborChoice(g, receipt.seat)).not.toBe(receipt.item);
    }
    expect(g.cursor.drinks).toEqual(receipts);
  });
});
