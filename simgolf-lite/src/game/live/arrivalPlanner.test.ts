import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import { createM26MultiCourseReferenceCourse } from "../testing/referenceCourse";
import { createPathWalkingRouter } from "../paths/pathMovementAdapter";
import { ArrivalPlanner, type ArrivalJob, type PlannedArrival } from "./arrivalPlanner";
import { createLiveState, stepLive } from "./simulation";
import { snapshotLiveSimulation } from "./persistence";

let runJob: (event: { data: ArrivalJob }) => void;
let deliver: (reply: PlannedArrival) => void;
beforeAll(async () => {
  // Exercise the real worker handler through both structured-clone boundaries.
  const scope = { postMessage: (data: PlannedArrival) => deliver(structuredClone(data)), onmessage: runJob };
  vi.stubGlobal("self", scope);
  await import("./arrivalPlanner.worker");
  runJob = scope.onmessage;
  vi.unstubAllGlobals();
});
afterEach(() => vi.unstubAllGlobals());

function setup() {
  const course = createM26MultiCourseReferenceCourse();
  const live = createLiveState(course, DEFAULT_WORLD, 0);
  live.arrivals = [1, 2].map(i => ({ courseId: "north", groupId: "pair", atMinute: 1, archetype: "casual", personId: "p" + i }));
  live.nextArrivalIdx = 0;
  live.nextTeeFreeAtByCourse = {};
  const route = createPathWalkingRouter(course, live.walkCache);
  route({ x: 4, y: 4 }, { x: 4.2, y: 4.1 });
  const planner = new ArrivalPlanner();
  let scheduled!: ArrivalJob;
  const terminate = vi.fn();
  class TestWorker {
    terminate = terminate;
    onmessage!: (event: { data: PlannedArrival }) => void;
    postMessage(job: ArrivalJob) {
      scheduled = structuredClone(job);
      deliver = data => this.onmessage({ data });
    }
  }
  vi.stubGlobal("Worker", TestWorker);
  return { course, live, planner, terminate, run: () => runJob({ data: scheduled }) };
}

describe("1× public arrival planning", () => {
  it("keeps charges, routes, turns, seeded results and the actual start minute identical", () => {
    const direct = setup();
    const { course, live, planner, run } = setup();
    const before = snapshotLiveSimulation({ state: live, speed: "1x", pendingCash: 0, selectedGolferId: null });
    planner.prepare(live, course);
    run();
    expect(snapshotLiveSimulation({ state: live, speed: "1x", pendingCash: 0, selectedGolferId: null })).toEqual(before);
    const take = vi.spyOn(planner, "take");
    const expected = stepLive(direct.live, direct.course, 1.25, DEFAULT_WORLD);
    expect(stepLive(live, course, 1.25, DEFAULT_WORLD, planner)).toEqual(expected);
    expect(take.mock.results[0].value).toHaveLength(2);
    expect(live.golfers[0].groupStartedAt).toBe(1.25);
    expect(live.golfers.map(g => g.needsUpdatedAt)).toEqual([1.25, 1.25]);
    expect(live.greenFeeCollected).toBeGreaterThan(0);
    expect(live.walkCache).toEqual(direct.live.walkCache);
    expect(JSON.stringify(live)).toBe(JSON.stringify(direct.live));
    planner.dispose();
  });
  it("keeps an immediate first Watch cancellable while a cold worker plans the opening", () => {
    const { live, course, planner, run } = setup();
    for (const a of live.arrivals) a.atMinute = 45;
    expect(planner.waitForOpening(live, course, 100)).toBe(true);
    expect(planner.waitForOpening(live, course, 900)).toBe(true);
    expect(live.nextGolferId).toBe(1);
    expect(live.dayMinute).toBe(0);
    run();
    expect(planner.waitForOpening(live, course, 1000)).toBe(false);
    stepLive(live, course, 45, DEFAULT_WORLD, planner);
    expect(live.golfers.map(g => g.groupStartedAt)).toEqual([45, 45]);
    expect(live.golfers.map(g => g.needsUpdatedAt)).toEqual([45, 45]);
    expect(planner.waitForOpening(live, course, 1001)).toBe(false);
    planner.dispose();
  });
  it("releases the first Watch if a worker never replies", () => {
    const { live, course, planner, terminate } = setup();
    expect(planner.waitForOpening(live, course, 100)).toBe(true);
    expect(planner.waitForOpening(live, course, 2600)).toBe(false);
    stepLive(live, course, 1, DEFAULT_WORLD, planner);
    expect(terminate).toHaveBeenCalledOnce();
    expect(live.roundsStarted).toBe(2);
  });
  it("never admits a stale plan after a course or booking change", () => {
    for (const changeCourse of [true, false]) {
      const { course, live, planner, run, terminate } = setup();
      planner.prepare(live, course);
      run();
      if (!changeCourse) live.arrivals[0].name = "Updated booking";
      expect(planner.take(live, changeCourse ? { ...course } : course, 0, live.arrivals)).toBeUndefined();
      expect(terminate).toHaveBeenCalledOnce();
      expect(live.nextGolferId).toBe(1);
    }
  });
  it("falls back once if work is late, cancelled, blocked or unavailable", () => {
    for (const mode of ["late", "cancelled", "blocked", "unavailable"]) {
      const { live, course, planner, run } = setup();
      if (mode === "blocked") vi.stubGlobal("Worker", class { constructor() { throw Error("disabled"); } });
      if (mode === "unavailable") vi.stubGlobal("Worker", undefined);
      planner.prepare(live, course);
      if (mode === "cancelled") planner.dispose();
      stepLive(live, course, 1, DEFAULT_WORLD, planner);
      if (mode === "late" || mode === "cancelled") run();
      expect(live.golfers.map(g => g.id)).toEqual([1, 2]);
      expect(live.roundsStarted).toBe(2);
      expect(live.nextGolferId).toBe(3);
      planner.dispose();
    }
  });
});
