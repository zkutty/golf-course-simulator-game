import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { clearRetentionEventsForTests, retentionFeed } from "../game/retention/eventBus";
import { DEFAULT_WORLD } from "../game/models/defaults";
import { createPlayerProReferenceCourse } from "../game/testing/referenceCourse";
import { createLiveState, livePresentationState, spawnGolfer } from "../game/live/simulation";
import { restoreLiveSimulation, snapshotLiveSimulation, type LiveSimulationSnapshotV1 } from "../game/live/persistence";
import { createWeekLedger } from "../game/live/weeklyLedger";
import { LIVE, type SpeedName } from "../game/live/liveConfig";
import { CURRENT_SAVE_SCHEMA_VERSION, normalizeLoadedSaveResult } from "../utils/save";
import { useLiveSimulation } from "./useLiveSimulation";

const course = createPlayerProReferenceCourse();
type Clock = ReturnType<typeof useLiveSimulation>;
type Inputs = Parameters<typeof useLiveSimulation>[0];
function mount(snapshot: LiveSimulationSnapshotV1, options: Partial<Inputs> = {}) {
  let world = structuredClone(DEFAULT_WORLD);
  const committed = vi.fn<NonNullable<Inputs["onDayCommitted"]>>();
  const audio = vi.fn<NonNullable<Inputs["onAudioEvent"]>>();
  const clocks: Clock[] = [];
  function Probe() {
    clocks.push(useLiveSimulation({ enabled: true, course, world, followSelected: true,
      setWorld: update => { world = update(world); }, setCourse() {},
      onDayCommitted: committed, onAudioEvent: audio, ...options }));
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const clock = clocks[0];
  expect(clock.restoreSnapshot(snapshot)).toBe(true);
  return { clock, committed, audio, world: () => world };
}

function opening(speed: SpeedName) {
  const state = createLiveState(course, DEFAULT_WORLD, 0);
  state.arrivals = state.arrivals.slice(0, 1);
  return snapshotLiveSimulation({ state, speed, pendingCash: 0, selectedGolferId: null });
}

function startShot(speed: SpeedName) {
  const probe = mount(opening(speed));
  const { clock } = probe;
  expect(clock.startDayAdvance("next-event")).toBe(true);
  for (let i = 0; i < 50 && !clock.golfersRef.current.length; i++) clock.advanceTime(16);
  const actor = clock.golfersRef.current[0];
  expect(actor).toBeDefined();
  clock.selectGolfer(actor.id);
  for (let i = 0; i < 100 && !clock.getWatchedShot(); i++) clock.advanceTime(1000);
  expect(clock.getWatchedShot()).toMatchObject({ phase: "contact", elapsedMs: 0, golferId: actor.id });
  return probe;
}

it.each(["1x", "2x", "4x"] as const)("projects smooth motion at %s without clock debt or repeated payment", speed => {
  const { clock, audio, world } = startShot(speed);
  const cash = world().cash;
  const start = clock.getSnapshot()!;
  const samples = Array.from({ length: 22 }, () => {
    clock.advanceTime(16);
    return clock.getWatchedShot()!;
  });
  expect(new Set(samples.map(frame => frame.dayMinute)).size).toBe(1);
  expect(new Set(samples.filter(frame => frame.phase === "flight").map(frame => frame.x + "," + frame.y)).size).toBeGreaterThan(15);
  expect(clock.getSnapshot()!.state).toEqual(start.state);
  expect(audio.mock.calls.filter(([e]) => e.kind === "shot")).toHaveLength(1);
  clock.setSpeed("paused");
  const saved = clock.getSnapshot()!;
  const frozen = clock.getWatchedShot();
  clock.advanceTime(2000);
  expect(clock.getWatchedShot()).toEqual(frozen);
  const restored = mount(JSON.parse(JSON.stringify(saved)));
  expect(restored.clock.getWatchedShot()).toEqual(frozen);
  restored.clock.skipWatchedShot();
  restored.clock.skipWatchedShot();
  for (let i = 0; i < 10 && restored.clock.getWatchedShot(); i++) restored.clock.advanceTime(16);
  expect(restored.clock.getWatchedShot()).toBeNull();
  const after = restored.clock.getSnapshot()!;
  expect(after.state.golfers[0].segIndex).toBe(saved.state.golfers[0].segIndex + 1);
  expect(after.state.greenFeeCollected).toBe(saved.state.greenFeeCollected);
  expect(after.state.roundsStarted).toBe(saved.state.roundsStarted);
  expect(after.state.dayMinute - saved.state.dayMinute).toBeLessThan(2);
  expect(after.clockRemainderMinutes).toBe(saved.clockRemainderMinutes);
  expect(restored.audio).not.toHaveBeenCalled();
  expect(world().cash).toBe(cash);
});

it("cancels between chunks, preserves pause and rejects duplicate or ineligible requests", () => {
  const snapshot = opening("paused");
  for (const options of [{ controlledRound: true }, { presentationPaused: true }, { enabled: false }]) {
    expect(mount(snapshot, options).clock.startDayAdvance("finish-day")).toBe(false);
  }
  const { clock } = mount(snapshot);
  expect(clock.startDayAdvance("finish-day")).toBe(true);
  expect(clock.startDayAdvance("next-event")).toBe(false);
  clock.advanceTime(16);
  const minute = clock.getSnapshot()!.state.dayMinute;
  expect(minute).toBeGreaterThan(0);
  expect(minute).toBeLessThanOrEqual(12.81);
  clock.cancelDayAdvance();
  clock.advanceTime(2000);
  expect(clock.getSnapshot()).toMatchObject({ speed: "paused", state: { dayMinute: minute } });
});

it("holds Monday through a validated Sunday reload and acknowledges exactly once", () => {
  const state = createLiveState(course, DEFAULT_WORLD, 6);
  state.dayMinute = LIVE.day.closeMinute - .05;
  state.arrivals = [];
  const sunday = mount(snapshotLiveSimulation({ state, pendingCash: 0, selectedGolferId: null, speed: "2x",
    weekLedger: createWeekLedger(DEFAULT_WORLD.week) }));
  expect(sunday.clock.startDayAdvance("finish-day")).toBe(true);
  sunday.clock.advanceTime(16);
  expect(sunday.committed).toHaveBeenCalledOnce();
  const [, live, report] = sunday.committed.mock.calls[0];
  expect(live.weekReportPending).toEqual({ version: 1, week: 1, resumeSpeed: "2x" });
  const save = { schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: 1, course, world: sunday.world(), history: [report!.result], live };
  expect(normalizeLoadedSaveResult(save)).toMatchObject({ ok: true });
  expect(normalizeLoadedSaveResult({ ...save, history: [] })).toMatchObject({ ok: false });
  const restored = mount(live, { world: sunday.world() });
  restored.clock.acknowledgeWeekReport(2);
  restored.clock.setSpeed("4x");
  expect(restored.clock.startDayAdvance("finish-day")).toBe(false);
  restored.clock.advanceTime(2000);
  expect(restored.clock.getSnapshot()).toMatchObject({ speed: "paused", state: { dayIndex: 0, dayMinute: 0 } });
  restored.clock.acknowledgeWeekReport(1);
  restored.clock.setSpeed(report!.resumeSpeed);
  restored.clock.advanceTime(500);
  expect(restored.clock.getSnapshot()?.state.dayMinute).toBeCloseTo(2.8);
  expect(restored.clock.getSnapshot()?.weekReportPending).toBeUndefined();
  expect(restored.committed).not.toHaveBeenCalled();
});

it.each(["classic", "relaxed"] as const)("keeps a golfer selected mid-flight on the saved airborne sample in %s", experienceProfile => {
  const { clock } = startShot("1x");
  const saved = clock.getSnapshot()!;
  // A player chooses Follow while the ordinary, unfocused shot is in flight.
  const joined = mount({ ...saved, focusedShot: undefined }, {
    followWalking: true,
    world: { ...structuredClone(DEFAULT_WORLD), experienceProfile },
  }).clock;
  expect(joined.getWatchedShot()).toBeNull();
  for (let i = 0; i < 3; i++) {
    joined.advanceTime(1);
    const golfer = joined.getSnapshot()!.state.golfers[0];
    const view = joined.golfersRef.current[0];
    expect(view.ballMotion?.active).toBe(true);
    expect(view.segT).toBeCloseTo(golfer.segElapsed / golfer.segments[golfer.segIndex].dur, 7);
    expect(view.ballMotion!.pose.point).toEqual(golfer.ball);
  }
});

it("moves relaxed walkers and cars on the same fractional clock, including pause and reload", () => {
  const options = { world: { ...structuredClone(DEFAULT_WORLD), experienceProfile: "relaxed" as const }, followSelected: false };
  const { clock } = mount(opening("1x"), options);
  expect(clock.startDayAdvance("next-event")).toBe(true);
  for (let i = 0; i < 50 && !clock.golfersRef.current.length; i++) clock.advanceTime(16);
  expect(clock.golfersRef.current[0].segKind).toBe("walk");
  const before = clock.getSnapshot()!;
  const golfer = before.state.golfers[0];
  const walk = golfer.segments[golfer.segIndex];
  const tilesPerMinute = Math.hypot(walk.to.x - walk.from.x, walk.to.y - walk.from.y) / walk.dur;
  const origin = clock.readParkingClock()!.minute;
  const position = () => {
    const { x, y } = clock.golfersRef.current[0];
    return { x, y };
  };
  const start = position();
  for (let i = 1; i <= 6; i++) {
    clock.advanceTime(16);
    expect(clock.readParkingClock()!.minute).toBeCloseTo(origin + .016 * i * LIVE.relaxedMinuteRate, 8);
    expect(Math.hypot(position().x - start.x, position().y - start.y))
      .toBeCloseTo(.016 * i * LIVE.relaxedMinuteRate * tilesPerMinute, 6);
  }
  const frame = position();
  clock.setSpeed("paused");
  const saved = clock.getSnapshot()!;
  expect(saved.state).toEqual(before.state);
  clock.advanceTime(1500);
  expect(position()).toEqual(frame);
  const restored = mount(JSON.parse(JSON.stringify(saved)), options).clock;
  expect(restored.golfersRef.current[0]).toMatchObject(frame);
  expect(restored.readParkingClock()!.minute).toBeCloseTo(clock.readParkingClock()!.minute, 9);
  for (const mult of [1, 2, 4] as const) {
    restored.setSpeed(`${mult}x`);
    const at = restored.readParkingClock()!.minute;
    restored.advanceTime(1000);
    expect(restored.readParkingClock()!.minute - at).toBeCloseTo(mult * LIVE.relaxedMinuteRate, 8);
  }
  expect(restored.getSnapshot()!.state.greenFeeCollected).toBe(before.state.greenFeeCollected);
});

it("rounds path corners without advancing held golfers, scores or purchases", () => {
  const { clock } = mount(opening("1x"));
  clock.startDayAdvance("next-event");
  for (let i = 0; i < 50 && !clock.golfersRef.current.length; i++) clock.advanceTime(16);
  const { state } = restoreLiveSimulation(clock.getSnapshot())!;
  const g = state.golfers[0];
  g.segIndex = 0;
  g.segElapsed = .14;
  g.pos = { x: .14 / .15, y: 0 };
  g.segments = [
    { kind: "walk", from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, holeIndex: 0, dur: .15 },
    { kind: "walk", from: { x: 1, y: 0 }, to: { x: 1, y: 1 }, holeIndex: 0, dur: .15 },
  ];
  const before = structuredClone(g);
  const sample = livePresentationState(state, .04).golfers[0];
  expect(sample.pos.x).toBe(1);
  expect(sample.pos.y).toBeCloseTo(.2);
  expect(g).toEqual(before);
  g.segments[1].holeIndex++;
  expect(livePresentationState(state, .04).golfers[0]).toMatchObject({ segIndex: 0, pos: { x: 1, y: 0 } });
  g.hospitalityDelay = .5;
  expect(livePresentationState(state, .04).golfers[0]).toBe(g);
});

it("reads current rental reservations without serializing the day or retaining stale IDs", () => {
  const day = opening("paused");
  const assignments = day.state.m51!.assignments;
  for (const status of ["active", "reserved", "released", "cancelled"] as const) {
    assignments.push({
      id: "assignment-" + status, groupId: "group", courseId: "course-primary", selectionId: "selection",
      mode: "riding_cart", buildingId: "rental", productId: "rental:riding_cart", fleetUnitIds: ["cart-" + status],
      riders: [], status, routeCacheKey: "route", serviceDelayMinutes: 0, availableUnitsAtSelection: 4,
      actualTravelMinutes: 0, walkingFallbackMinutes: 0, offPathTiles: 0, seed: 51, decisionOrder: assignments.length + 1,
    });
  }
  const { clock } = mount(day);
  const serialize = vi.spyOn(JSON, "stringify");
  try {
    const ids = clock.readReservedFleetUnitIds();
    expect(serialize).not.toHaveBeenCalled();
    expect(ids).toEqual(["cart-active", "cart-reserved"]);
    ids.pop();
    expect(clock.readReservedFleetUnitIds()).toHaveLength(2);
  } finally {
    serialize.mockRestore();
  }
  expect(clock.restoreSnapshot(opening("paused"))).toBe(true);
  expect(clock.readReservedFleetUnitIds()).toEqual([]);
});

function queuedGuests() {
  const day = createLiveState(course, DEFAULT_WORLD, 0);
  const courseId = course.activeCourseId ?? "course-primary";
  day.dayMinute = 70;
  day.golfers = ["front", "visitor"].map(groupId => ({
    ...spawnGolfer(day, course, { groupId, courseId, atMinute: 20, archetype: "casual" }),
    currentHole: 0,
  }));
  day.groups = day.golfers.map((g, i) => ({
    id: g.groupId!, courseId, bookedAt: 20 + i * 10, startedAt: 20 + i * 10,
    finishedAt: null, blocked: i === 1, golferIds: [g.id], waitMinutes: 0, interventions: 0, pickups: 0,
  }));
  return day;
}

it.each([true, false])("saves Follow %s independently of selection while waiting", followSelected => {
  const day = queuedGuests();
  const selectedGolferId = day.golfers[1].id;
  const save = snapshotLiveSimulation({ state: day, speed: "paused", pendingCash: 0, selectedGolferId });
  const { clock } = mount(save, { followSelected });
  const saved = clock.getSnapshot()!;
  expect(saved).toMatchObject({ selectedGolferId, followSelected });
  const restored = mount(JSON.parse(JSON.stringify(saved)), { followSelected: !followSelected }).clock;
  expect(restored.getSnapshot()).toMatchObject({ selectedGolferId, followSelected });
  restored.selectGolfer(null);
  expect(restored.getSnapshot()?.followSelected).toBeUndefined();
});

it("checks a queue jump against live play and forgets the return link on an unrelated selection or reload", () => {
  const day = queuedGuests();
  const [front, visitor] = day.golfers;
  const save = snapshotLiveSimulation({ state: day, speed: "paused", pendingCash: 0, selectedGolferId: visitor.id });
  const { clock } = mount(save);
  const ahead = { kind: "ahead" as const, id: front.id, name: front.name, hole: 1, groups: 1 };
  const back = { kind: "return" as const, id: visitor.id, name: visitor.name, waiting: true };
  expect(clock.followQueue({ ...ahead, hole: 2 })).toBe(false);
  expect(clock.followQueue(ahead)).toBe(true);
  const visiting = clock.getSnapshot()!;
  expect(visiting.selectedGolferId).toBe(front.id);
  expect(clock.followQueue(back)).toBe(true);
  expect(clock.getSnapshot()!.selectedGolferId).toBe(visitor.id);
  expect(clock.followQueue(ahead)).toBe(true);
  clock.selectGolfer(front.id);
  expect(clock.followQueue(back)).toBe(false);
  clock.selectGolfer(visitor.id);
  expect(clock.followQueue(ahead)).toBe(true);
  expect(clock.restoreSnapshot(visiting)).toBe(true);
  expect(clock.followQueue(back)).toBe(false);
  expect(clock.getSnapshot()!.state.dayMinute).toBe(70);
});

it("lands a watched drive before a Relaxed queue can swallow time during shot completion", () => {
  const shot = startShot("1x").clock.getSnapshot()!;
  const player = shot.state.golfers[0];
  const courseId = player.courseId!;
  const ahead = { ...structuredClone(player), id: player.id + 1, groupId: "ahead", name: "Leading player",
    segIndex: 0, segElapsed: 0, ball: null,
    segments: [{ kind: "pause" as const, dur: 16, from: player.pos, to: player.pos, holeIndex: player.currentHole },
      ...player.segments.slice(player.segIndex)] };
  player.groupId = "following";
  shot.state.golfers.push(ahead);
  shot.state.groups = [ahead, player].map((g, i) => ({
    id: g.groupId!, courseId, bookedAt: i, startedAt: i, finishedAt: null, blocked: false,
    golferIds: [g.id], waitMinutes: 0, interventions: 0, pickups: 0,
  }));
  const { clock } = mount(shot, { world: { ...DEFAULT_WORLD, experienceProfile: "relaxed" } });
  expect(clock.getWatchedShot()?.golferId).toBe(player.id);
  clock.skipWatchedShot();
  for (let i = 0; i < 20 && clock.getWatchedShot(); i++) clock.advanceTime(16);
  const landed = clock.getSnapshot()!.state;
  expect(landed.dayMinute - shot.state.dayMinute).toBeLessThan(2);
  expect(landed.golfers[0].segIndex).toBe(player.segIndex + 1);
  clock.advanceTime(500);
  const waiting = clock.getSnapshot()!.state;
  expect(waiting.groups![1].blocked).toBe(true);
  expect(waiting.golfers[0].waitMinutes).toBeGreaterThan(0);
  expect(waiting.golfers[0].segElapsed).toBe(landed.golfers[0].segElapsed);
});

it.each(["selected", "visiting", "unrelated"] as const)("only reports a queue credit for a guest being watched (%s)", mode => {
  clearRetentionEventsForTests();
  const day = queuedGuests();
  day.arrivals = [];
  const [front, visitor] = day.golfers;
  day.perCourse![visitor.courseId!].bookedGreenFee = 65;
  visitor.waitMinutes = 62;
  visitor.mood = 0;
  const { clock } = mount(snapshotLiveSimulation({ state: day, speed: "1x", pendingCash: 0,
    selectedGolferId: mode === "unrelated" ? front.id : visitor.id }));
  if (mode === "visiting") {
    expect(clock.followQueue({ kind: "ahead", id: front.id, name: front.name, hole: 1, groups: 1 })).toBe(true);
  }
  clock.advanceTime(500);
  const after = clock.getSnapshot()!;
  const amount = after.state.pace!.perCourse[visitor.courseId!].credits;
  expect(amount).toBeGreaterThan(0);
  expect(clock.restoreSnapshot(after)).toBe(true);
  clock.advanceTime(500);
  const news = retentionFeed().filter(event => event.type === "queue-departure");
  expect(news).toHaveLength(mode === "unrelated" ? 0 : 1);
  if (mode !== "unrelated") {
    expect(news[0].message).toContain(visitor.name);
    expect(news[0].message).toContain("62 min");
    expect(news[0].message).toContain("$" + amount);
    expect(news[0].message).toContain("credit");
  }
  clearRetentionEventsForTests();
});

it("carries a cancellable ground reminder across a save and settlement without spending or changing play", () => {
  const state = createLiveState(course, DEFAULT_WORLD, 0);
  state.dayMinute = LIVE.day.closeMinute - .05;
  state.arrivals = [];
  const start = snapshotLiveSimulation({ state, pendingCash: 0, selectedGolferId: null, speed: "paused" });
  const { clock } = mount(start);
  const reminder = { x: 115, y: 2, type: "rock" as const, hole: 18, due: false };
  const before = clock.getSnapshot()!;
  clock.setGroundReview(reminder);
  const saved = clock.getSnapshot()!;
  expect(saved).toEqual({ ...before, state: { ...before.state, groundReview: reminder } });
  const restored = mount(JSON.parse(JSON.stringify(saved)));
  for (const run of [restored.clock, clock]) {
    if (run === clock) run.setGroundReview();
    expect(run.startDayAdvance("finish-day")).toBe(true);
    run.advanceTime(16);
  }
  const next = clock.getSnapshot()!;
  expect(next.state.groundReview).toBeUndefined();
  expect(restored.clock.getSnapshot()).toEqual({ ...next, state: { ...next.state, groundReview: { ...reminder, due: true } } });
  restored.clock.setGroundReview();
  expect(restored.clock.getSnapshot()).toEqual(next);
  for (const bad of [{ hole: 0 }, { x: -.5 }, { type: "building" }, { due: "false" }]) {
    const edited = { ...saved, state: { ...saved.state, groundReview: { ...reminder, ...bad } } };
    expect(restoreLiveSimulation(edited)!.state.groundReview).toBeUndefined();
  }
});
