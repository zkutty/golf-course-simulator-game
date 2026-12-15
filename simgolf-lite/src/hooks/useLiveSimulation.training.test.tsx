import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DEFAULT_STATE } from "../game/gameState";
import { DEFAULT_WORLD } from "../game/models/defaults";
import { createPlayerProReferenceCourse } from "../game/testing/referenceCourse";
import { createDefaultPlayerPro } from "../game/playerPro/playerPro";
import { completePlayerTraining } from "../game/playerPro/playerProPanelAuthority";
import { createLiveState } from "../game/live/simulation";
import { LIVE } from "../game/live/liveConfig";
import { snapshotLiveSimulation } from "../game/live/persistence";
import { appendDayToLedger, createWeekLedger } from "../game/live/weeklyLedger";
import { CURRENT_SAVE_SCHEMA_VERSION, normalizeLoadedSaveResult, type SavePayload } from "../utils/save";
import { __resetSaveStoreForTests, loadSlot, saveToSlot } from "../utils/saveStore";
import { useLiveSimulation } from "./useLiveSimulation";

type Inputs = Parameters<typeof useLiveSimulation>[0];
const settlementId = "training-1-6-1";

function mountClock(dayIndex: number, minute: number, course = createPlayerProReferenceCourse(), enabled = true, week = DEFAULT_WORLD.week) {
  let world = { ...DEFAULT_WORLD, week, cash: 250_000, playerPro: createDefaultPlayerPro({ seed: DEFAULT_WORLD.runSeed }) };
  const day = createLiveState(course, world, dayIndex);
  day.dayMinute = minute;
  day.arrivals = [];
  day.nextArrivalIdx = 0;
  let weekLedger = createWeekLedger(world.week);
  for (let dayIndex = 0; dayIndex < day.dayIndex; dayIndex++) {
    weekLedger = appendDayToLedger(weekLedger, {
      dayIndex, rounds: 4, revenue: 400, costs: 250, profit: 150, avgSatisfaction: 82, reputationDelta: .25,
      conditionDelta: 0, promoters: 3, detractors: 0, willReturnRate: .8,
      revenueBreakdown: { greenFees: 400, concessions: 0, byConcession: {}, transactions: [] },
    });
  }
  const committed: Array<Parameters<NonNullable<Inputs["onDayCommitted"]>>> = [];
  const rendered: Array<ReturnType<typeof useLiveSimulation>> = [];
  function Probe() {
    const clock = useLiveSimulation({
      enabled, course, world, setWorld: (update) => { world = update(world) as typeof world; }, setCourse() {},
      onDayCommitted: (...args) => committed.push(args),
    });
    rendered.push(clock);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const [clock] = rendered;
  expect(clock.restoreSnapshot(snapshotLiveSimulation({ state: day, speed: "paused", selectedGolferId: null, pendingCash: 0, weekLedger }))).toBe(true);
  return { clock, committed, course, readWorld: () => world };
}

it("advances ordinary paid training and carries only the unconsumed time across a weekday close", () => {
  const ordinary = mountClock(3, 400);
  expect(ordinary.clock.startTrainingTime(50, "training-1-3-1")).toBe(true);
  expect(ordinary.clock.getSnapshot()).toMatchObject({ speed: "paused", state: { dayIndex: 3 } });
  expect(ordinary.clock.getSnapshot()?.state.dayMinute).toBeCloseTo(450, 4);
  expect(ordinary.committed).toHaveLength(0);

  const weekday = mountClock(5, LIVE.day.closeMinute - 9.975);
  expect(weekday.clock.startTrainingTime(50, "training-1-5-1")).toBe(true);
  expect(weekday.clock.getSnapshot()).toMatchObject({ speed: "paused", state: { dayIndex: 6 } });
  expect(weekday.clock.getSnapshot()?.state.dayMinute).toBeCloseTo(40, 4);
  expect(weekday.committed).toHaveLength(1);
  expect(weekday.committed[0][2]).toBeUndefined();
  expect(weekday.clock.getSnapshot()?.trainingTime).toBeUndefined();
});

it("preserves the paid remainder until the correct report is acknowledged once", async () => {
  __resetSaveStoreForTests();
  const sunday = mountClock(6, LIVE.day.closeMinute - 9.975);
  const world = sunday.readWorld();
  const trained = completePlayerTraining(world.playerPro, world, {
    id: "range:power", facilityId: "range", facilityName: "Range", tier: 1, skill: "power",
    minutes: 50, cost: 60, available: true, blocker: null,
  }, 6);
  sunday.clock.setSpeed("4x");
  expect(sunday.clock.startTrainingTime(50, settlementId)).toBe(true);
  const [dayResult, daySnapshot, report] = sunday.committed[0];
  expect(report).toMatchObject({ week: 1, resumeSpeed: "4x" });
  expect(report?.result).toMatchObject({ visitors: 24, revenue: 2400, costs: 1500 + dayResult.costs, profit: 900 - dayResult.costs });
  expect(daySnapshot.trainingTime).toEqual({ completedWeek: 1, remainingSteps: 800, resumeSpeed: "4x", settlementId });
  expect(sunday.clock.startTrainingTime(50, settlementId)).toBe(false);
  expect(sunday.clock.acknowledgeTrainingWeek(2)).toBe(false);
  sunday.clock.setSpeed("4x");
  sunday.clock.advanceTime(2_000);
  expect(sunday.clock.getSnapshot()).toMatchObject({ speed: "paused", state: { dayIndex: 0, dayMinute: 0 } });

  const save: SavePayload = {
    course: sunday.course,
    world: { ...sunday.readWorld(), cash: sunday.readWorld().cash - trained.cost, playerPro: trained.career },
    history: [report!.result], live: sunday.clock.getSnapshot(),
  };
  await saveToSlot("training-checkpoint", "manual", "Sunday training", save);
  const loaded = await loadSlot("training-checkpoint");
  expect(loaded?.live?.trainingTime).toEqual(daySnapshot.trainingTime);
  expect(loaded?.world.playerPro?.training.map(({ id }) => id)).toEqual([settlementId]);
  expect(loaded?.world.playerPro?.skillXp.power).toBe(world.playerPro.skillXp.power + 4);
  expect(loaded?.world.cash).toBe(sunday.readWorld().cash - 60);
  for (const corrupt of [
    { ...save, history: [] },
    { ...save, live: { ...save.live!, state: { ...save.live!.state, dayOver: true } } },
    { ...save, world: { ...save.world, playerPro: world.playerPro } },
    {
      ...save,
      world: { ...save.world, playerPro: {
        ...trained.career, settlementLedger: ["training-1-5-1"],
        training: [{ ...trained.career.training[0], day: 5, id: "training-1-5-1" }],
      } },
      live: { ...save.live!, trainingTime: { ...daySnapshot.trainingTime!, settlementId: "training-1-5-1" } },
    },
    { ...save, live: { ...save.live!, trainingTime: { ...daySnapshot.trainingTime!, remainingSteps: 99999 } } },
    { ...save, live: { ...save.live!, trainingTime: { ...daySnapshot.trainingTime!, settlementId: "training-1-6-2" } } },
  ]) {
    expect(normalizeLoadedSaveResult({ schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: 1, ...corrupt })).toMatchObject({ ok: false, error: { code: "INVALID_LIVE_STATE" } });
  }

  const restored = mountClock(0, 0);
  expect(restored.clock.restoreSnapshot(loaded?.live)).toBe(true);
  expect(restored.clock.acknowledgeTrainingWeek(1)).toBe(true);
  expect(restored.clock.acknowledgeTrainingWeek(1)).toBe(false);
  expect(restored.clock.getSnapshot()?.state.dayMinute).toBeCloseTo(40, 4);
  expect(restored.clock.getSnapshot()?.trainingTime).toBeUndefined();
  expect(restored.clock.getSnapshot()?.speed).toBe("4x");
  expect(restored.committed).toHaveLength(0);

  const terminal = mountClock(0, 0, sunday.course, false);
  expect(terminal.clock.restoreSnapshot(loaded?.live)).toBe(true);
  expect(terminal.clock.acknowledgeTrainingWeek(1)).toBe(true);
  expect(terminal.clock.getSnapshot()).toMatchObject({ speed: "paused", state: { dayIndex: 0, dayMinute: 0 } });
  expect(terminal.clock.getSnapshot()?.trainingTime).toBeUndefined();
  expect(terminal.committed).toHaveLength(0);

  const replaced = mountClock(3, 250).clock.getSnapshot();
  expect(sunday.clock.restoreSnapshot(replaced)).toBe(true);
  expect(sunday.clock.acknowledgeTrainingWeek(1)).toBe(false);
  expect(sunday.clock.restoreSnapshot({ ...loaded!.live!, trainingTime: { ...daySnapshot.trainingTime!, remainingSteps: -1 } })).toBe(false);
  sunday.clock.setSpeed("2x");
  sunday.clock.advanceTime(500);
  expect(sunday.clock.getSnapshot()?.state.dayMinute).toBeCloseTo(252.8, 4);

  expect(sunday.clock.restoreSnapshot(undefined)).toBe(true);
  expect(sunday.clock.acknowledgeTrainingWeek(1)).toBe(false);
  sunday.clock.setSpeed("2x");
  sunday.clock.advanceTime(500);
  expect(sunday.clock.getSnapshot()?.speed).toBe("2x");
  expect(sunday.clock.getSnapshot()?.state.dayMinute).toBeCloseTo(2.8, 4);
});

it("keeps the ambient unopened-day hold while charging explicit training its full time", () => {
  const { clock } = mountClock(0, 0, DEFAULT_STATE.course);
  clock.setSpeed("1x");
  clock.advanceTime(2_000);
  expect(clock.getSnapshot()?.state.dayMinute).toBe(0);
  expect(clock.startTrainingTime(50, "training-1-0-1")).toBe(true);
  expect(clock.getSnapshot()?.state.dayMinute).toBeCloseTo(50, 4);
  clock.advanceTime(2_000);
  expect(clock.getSnapshot()?.state.dayMinute).toBeCloseTo(50, 4);
});

it("keeps the incoming empty week-one ledger when loading over a later run", () => {
  const { clock } = mountClock(0, 0, createPlayerProReferenceCourse(), true, 3);
  const incoming = mountClock(0, 0).clock.getSnapshot();
  expect(clock.getSnapshot()?.weekLedger).toEqual(createWeekLedger(3));
  expect(incoming?.weekLedger).toEqual(createWeekLedger(1));

  // The hook still has the outgoing world until React mirrors the restored session.
  expect(clock.restoreSnapshot(incoming, 1)).toBe(true);
  expect(clock.getSnapshot()?.weekLedger).toEqual(createWeekLedger(1));
});

it("binds a legacy snapshot without a ledger to the incoming save's week", () => {
  const { clock } = mountClock(0, 0, createPlayerProReferenceCourse(), true, 3);
  const incoming = mountClock(0, 0).clock.getSnapshot()!;
  const legacy = { ...incoming, version: 1 as const, weekLedger: undefined };

  expect(clock.restoreSnapshot(legacy, 5)).toBe(true);
  expect(clock.getSnapshot()?.weekLedger).toEqual(createWeekLedger(5));
});
