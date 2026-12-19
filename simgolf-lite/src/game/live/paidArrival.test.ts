import { describe, expect, it } from "vitest";
import { createNewGame } from "../gen/newGame";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";
import { createLiveState, liveRenderData, stepLive } from "./simulation";
import { validateStarterArrival } from "../property/starterArrival";
import { arrivalNote } from "../../ui/courseEncounterNotes";
import { emptyCourseRecords, recordCompletedRound } from "../retention/records";
import { capturePublicShot, publicShotStatus } from "../retention/publicShot";
import { pickGolferAt } from "./pick";

function opening(fee = 65) {
  const { course, world } = createNewGame({
    mode: "challenge", theme: "parkland", seed: 995458, courseName: "Morning",
    experienceProfile: "relaxed", economicPressure: "friendly",
  });
  const tiles = course.tiles.slice();
  const holes = course.holes.slice();
  for (const [i, [x, y, gx, gy]] of [[110,101,109,75],[102,73,102,56],[95,56,95,85]].entries()) {
    holes[i] = { ...holes[i], tee: { x, y }, green: { x: gx, y: gy } };
    for (let j = 0; j <= Math.abs(gy - y); j++) {
      const center = Math.round(x + (gx - x) * j / Math.abs(gy - y));
      for (let dx = -1; dx <= 1; dx++) tiles[(y + j * Math.sign(gy - y)) * course.width + center + dx] = "fairway";
    }
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) tiles[(gy + dy) * course.width + gx + dx] = "green";
    tiles[y * course.width + x] = "tee";
  }
  const layouts = course.layouts!.map(layout => ({ ...layout, greenFee: fee }));
  return { course: { ...course, holes, tiles, layouts }, world };
}

function arrive(fee = 61) {
  const { course, world } = opening(fee);
  const state = createLiveState(course, world, 0, { tutorialThreeHolePreview: true });
  state.arrivals = ["Lee", "Morgan"].map((name, i) => ({ ...state.arrivals[0], name, personId: "guest-" + i }));
  for (let i = 0; i < 1000 && !state.golfers.length; i++) stepLive(state, course, .05, world);
  return { course, world, state };
}

describe("the opening paid walk", () => {
  it("keeps both guests identifiable through the real entrance, reload and tee handoff", () => {
    const { course, world, state } = arrive();
    const plan = validateStarterArrival(course).plan!;
    const rows = liveRenderData(state, [], course);
    expect(rows[0].arrival).toMatchObject({ stage: "approach", total: 122, partySize: 2, entrance: plan.clubhouseEntrance });
    expect(arrivalNote(rows[0].arrival!)).toContain("Lee +1");
    expect(rows[0].x).toBeCloseTo(plan.pedestrianRoute[0].x, 0);
    const seen = new Set<string>();
    const firstFlights = state.golfers.map(golfer => golfer.segments.find(segment => segment.kind === "flight")!);
    const teeShots = new Set<number>();
    let prior = { x: rows[0].x, y: rows[0].y };
    let restored = false;
    for (let i = 0; i < 500; i++) {
      const [lead, peer] = liveRenderData(state, rows, course);
      const r = lead.arrival;
      if (!teeShots.has(lead.id)) expect(Math.hypot(lead.x - prior.x, lead.y - prior.y)).toBeLessThan(.5);
      prior = { x: lead.x, y: lead.y };
      const onFirstTurn = state.golfers.flatMap((golfer, index) =>
        golfer.segments[golfer.segIndex] === firstFlights[index] ? [index] : []);
      expect(onFirstTurn.length).toBeLessThanOrEqual(1);
      for (const index of onFirstTurn) {
        const row = rows[index];
        expect(row.arrival).toBeUndefined();
        expect(row).toMatchObject(firstFlights[index].from);
        teeShots.add(row.id);
      }
      if (teeShots.size === 2) break;
      if (r) seen.add(r.stage);
      if (r?.stage === "paid" && peer.arrival?.stage === "paid" && !restored) {
        expect(lead).toMatchObject(plan.clubhouseEntrance);
        expect(arrivalNote(r)).toContain("$122 paid");
        for (const row of rows) expect(pickGolferAt(rows, row.x + .5, row.y + .5)).toBe(row.id);
        const saved = snapshotLiveSimulation({ state, pendingCash: 122, selectedGolferId: lead.id, speed: "1x" });
        const loaded = restoreLiveSimulation(JSON.parse(JSON.stringify(saved)))!;
        expect(liveRenderData(loaded.state, [], course)).toEqual(rows);
        expect(stepLive(loaded.state, course, .05, world).cashDelta).toBe(0);
        restored = true;
      }
      stepLive(state, course, .05, world);
    }
    expect(restored).toBe(true);
    expect([...seen]).toEqual(["approach", "paid", "tee"]);
    expect(teeShots).toEqual(new Set(state.golfers.map(golfer => golfer.id)));
    expect(rows[0].arrival).toBeUndefined();
    expect(state.greenFeeCollected).toBe(122);
    expect(state.paidStarts).toBe(2);
    expect(state.receipts).toHaveLength(1);

    // Continue that same public booking through its first record. This
    // opening preview uses a partially built published route.
    for (let i = 0; i < 1200; i++) {
      const completed = stepLive(state, course, .5, world).completedRounds[0];
      if (!completed) continue;
      const { records } = recordCompletedRound(emptyCourseRecords(), completed, world.week, { course, day: 0 });
      expect(records.publicShot?.golfer).toBe(completed.golferName);
      expect(publicShotStatus(course, records.publicShot!)).toBe("ready");
      const shared = completed.sharedShot!;
      const drive = completed.shotOutcomes!.find(s => s.holeId === shared.holeId && s.shotNumber === 1)!;
      const isolated = { ...completed, shotOutcomes: [drive] };
      expect(capturePublicShot(course, isolated, world.week, 0)?.witness)
        .toBe(shared.hitterId === completed.personId ? shared.partner : undefined);
      expect(capturePublicShot(course, { ...isolated, sharedShot: { ...shared, shotId: "elsewhere" } }, world.week, 0)?.witness)
        .toBeUndefined();
      return;
    }
    throw Error("The paid group did not finish");
  });

  it("keeps the actual walk when disconnected, and never manufactures a visit from a name or an old fee", () => {
    const { state, course } = arrive();
    const blocked = { ...course, buildings: [] };
    const before = JSON.stringify(state);
    const original = liveRenderData(state, [], blocked)[0];
    expect(original.arrival).toMatchObject({ stage: "direct", entrance: undefined });
    const shown = liveRenderData(state, [], course);
    expect(shown[0].arrival?.stage).toBe("approach");
    expect(JSON.stringify(state)).toBe(before);
    state.receipts![0].week++;
    const [direct] = liveRenderData(state, shown, blocked);
    expect(direct.arrival).toBeUndefined();
    expect([direct.x, direct.y]).toEqual([original.x, original.y]);
    expect(liveRenderData(arrive(0).state, [], course).some(r => r.arrival)).toBe(false);
  });
});
