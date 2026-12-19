import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import { createM26MultiCourseReferenceCourse } from "../testing/referenceCourse";
import { getOriginalWalkPlan } from "../m51/timedItinerary";
import { EditPlanner, type EditJob, type EditReply } from "./editPlanner";
import { createLiveState, reconcileGolfers, spawnGolfer } from "./simulation";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";

let run: (event: { data: EditJob }) => void;
let replies: EditReply[];
beforeAll(async () => {
  const scope = { postMessage: (data: EditReply) => replies.push(structuredClone(data)), onmessage: run };
  vi.stubGlobal("self", scope);
  await import("./editPlanner.worker");
  run = scope.onmessage;
  vi.unstubAllGlobals();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function setup() {
  const before = createM26MultiCourseReferenceCourse();
  const course = { ...before, obstacles: [...before.obstacles, { x: 20, y: 10, type: "tree" as const }] };
  const live = createLiveState(before, DEFAULT_WORLD, 0);
  live.arrivals = [];
  live.golfers = ["first", "first", "other"].map(groupId =>
    spawnGolfer(live, before, { atMinute: 0, archetype: "casual", courseId: "north", groupId }));
  const first = live.golfers[0];
  first.wallet = 7;
  first.spent = 11;
  first.purchasedSegmentIndexes = [5];
  const affected = new Set(live.golfers.slice(0, 2).map(g => g.id));
  const planner = new EditPlanner();
  const workers: TestWorker[] = [];
  class TestWorker {
    constructor() { workers.push(this); }
    terminate = vi.fn();
    onmessage!: (event: { data: EditReply }) => void;
    onerror!: () => void;
    job!: EditJob;
    postMessage(data: EditJob) { this.job = structuredClone(data); }
    compute() {
      replies = [];
      run({ data: this.job });
      return replies;
    }
  }
  vi.stubGlobal("Worker", TestWorker);
  const publish = vi.fn();
  const start = () => {
    expect(planner.start(live, before, course, affected, publish)).toBe(true);
    return workers.at(-1)!;
  };
  return { before, course, live, affected, start, publish, planner };
}

describe("background object edits", () => {
  it("publishes a complete party once with synchronous scores, histories, routes, walk metadata and turn order", () => {
    const { start, live, course, affected, planner, publish } = setup();
    const direct = structuredClone(live);
    reconcileGolfers(direct, course, "geometry", affected);
    const original = live.golfers.map(g => g.segments);
    const worker = start();
    expect(worker.job.players).toHaveLength(2);
    expect(worker.job.players[0]).not.toHaveProperty("segments");
    const [first, last] = worker.compute();
    worker.onmessage({ data: first });
    expect(planner.waiting(live)).toBe(true);
    expect(publish).not.toHaveBeenCalled();
    expect(live.golfers[0].segments).toBe(original[0]);
    worker.onmessage({ data: last });
    expect(planner.waiting(live)).toBe(false);
    expect(publish).toHaveBeenCalledOnce();
    expect(live.golfers[2].segments).toBe(original[2]);
    expect(live.golfers[0]).toMatchObject({ wallet: 7, spent: 11, purchasedSegmentIndexes: [] });
    expect(live.golfers[0].segments.some(s => !!s.concession)).toBe(false);
    expect(live.walkCache).toEqual(direct.walkCache);
    expect(JSON.stringify(live) === JSON.stringify(direct)).toBe(true);
    for (const [i, g] of live.golfers.slice(0, 2).entries()) {
      expect(g.segments.map(getOriginalWalkPlan)).toEqual(direct.golfers[i].segments.map(getOriginalWalkPlan));
    }
    const snapshot = snapshotLiveSimulation({ state: live, speed: "1x", pendingCash: 0, selectedGolferId: null });
    expect(restoreLiveSimulation(snapshot)?.state.golfers[0].wallet).toBe(7);
  });

  it("isolates hole order, tees and pins when reusing a worker job's course views", () => {
    const { start, live, course, affected } = setup();
    const ids = live.golfers[0].holeIds!;
    expect(ids.length).toBeGreaterThan(1);
    live.golfers[1].holeIds = [...ids].reverse();
    live.golfers[1].pinRotation = "B";
    live.golfers[1].teeSet = "forward";
    const direct = structuredClone(live);
    reconcileGolfers(direct, course, "geometry", affected);
    const worker = start();
    for (const data of worker.compute()) worker.onmessage({ data });
    expect(JSON.stringify(live) === JSON.stringify(direct)).toBe(true);
    expect(live.walkCache).toEqual(direct.walkCache);
  });

  it("ignores late replies after cancellation, a replacement edit or a newer reconciliation", () => {
    const { before, live, start, planner, publish } = setup();
    const old = start(), data = old.compute();
    expect(planner.cancel()).toBe(before);
    expect(old.terminate).toHaveBeenCalledOnce();
    const next = start();
    data.forEach(reply => old.onmessage({ data: reply }));
    old.onerror();
    expect(planner.waiting(live)).toBe(true);
    live.reconcileEpoch++;
    data.forEach(reply => next.onmessage({ data: reply }));
    expect(publish).not.toHaveBeenCalled();
    expect(planner.waiting(live)).toBe(false);
  });

  it.each(["save", "error", "timeout", "wrong player"])("uses the synchronous path exactly once on %s", reason => {
    const { start, live, planner, publish } = setup();
    vi.useFakeTimers();
    const worker = start();
    if (reason === "save") planner.flush();
    if (reason === "error") worker.onerror();
    if (reason === "timeout") vi.advanceTimersByTime(5100);
    if (reason === "wrong player") worker.onmessage({ data: { id: -1, plan: { startHole: -1 }, walks: [] } });
    expect(live.reconcileEpoch).toBe(1);
    expect(planner.waiting(live)).toBe(false);
    expect(worker.terminate).toHaveBeenCalledOnce();
    worker.onerror();
    planner.flush();
    expect(publish).toHaveBeenCalledOnce();
  });
});
