import { describe, expect, it } from "vitest";
import { normalizeLivingClub } from "../livingClub/livingClub";
import { DEFAULT_STATE } from "../gameState";
import { applyAction } from "../../core/reducer";
import type { PlayerPlayableRound } from "../models/playerProTypes";
import { advanceNeighbors, startNeighbors } from "./practiceNeighbors";
import { validNeighbor } from "./neighborCursor";
import { snapshotNeighbors } from "../../ui/playerPro/usePlayerShotPlayback";
import type { SavePayload } from "../../utils/save";

function threeHoles(rows = [20, 10, 30]) {
  let state = structuredClone(DEFAULT_STATE);
  const { course } = state;
  course.tiles.fill("rough");
  course.elevations.fill(0);
  course.obstacles = [];
  course.buildings = [];
  for (const [i, y] of rows.entries()) {
    state = applyAction(state, { type: "PLACE_HOLE", holeIndex: i, tee: { x: 12, y }, green: { x: 31, y } });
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
    expect(second!.cursor.holeId).toBe(three);
    expect(second!.cursor.card).toEqual([]);
    for (let i = 0; i < 2300; i++) {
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
  });

  it("checks the actual shift, cart price, snack location and menu without changing a score or cash", async () => {
    const { neighborNeeds } = await import("./neighborLife");
    const { staffFromLevel } = await import("../live/pace");
    const { course, round, layout } = threeHoles();
    const staff = staffFromLevel(2, layout.id);
    const groups = startNeighbors(course, round, 995463, [], staff);
    const group = groups[0]!;
    const initial = JSON.stringify(round);
    for (let n = 0; n < 1200 && !group.cursor.card?.length; n++) advanceNeighbors(groups, 100);
    const marker = advanceNeighbors(groups, 0)[0]!.marker;
    expect(marker.complete).toBe(true);
    const receipt = JSON.stringify(group.cursor);
    const person = group.roster[0];
    person.personality.spendPropensity = 1;
    const cart = group.service.operations.beverage;
    Object.assign(cart, { price: 6, menu: "refreshments", passes: 2 });
    const read = () => neighborNeeds(group, 0, marker);
    const service = read();
    expect(service.stops[0]?.kind).toBe("refreshment");
    expect(read()).toEqual(service);
    staff[1]!.shiftStart = 300;
    const closed = read();
    expect(closed.stops[0]?.kind).toBe("thirsty");
    expect(read().hint).toBe(closed.needs.thirst >= 50 ? "staff" : undefined);
    expect(closed.needs.thirst).toBeGreaterThan(service.needs.thirst);
    staff[1]!.shiftStart = 0;
    cart.price = 80;
    expect(read().stops[0]?.kind).toBe("expensive");
    cart.menu = "off";
    expect(read().needs).toEqual(closed.needs);
    const pin = group.route[0]!.pin;
    course.buildings.push({ type: "snack_bar", x: pin.x + 12, y: pin.y, price: 6 });
    expect(read().needs).toEqual(closed.needs);
    course.buildings[0]!.x = pin.x + 3;
    expect(read().stops[0]?.kind).toBe("snack");
    expect(read().needs.hunger).toBeLessThan(closed.needs.hunger);
    expect(JSON.stringify(group.cursor)).toBe(receipt);
    expect(JSON.stringify(round)).toBe(initial);
  });
});
