import { createElement, useState, type EffectCallback, type DependencyList } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_WORLD } from "../game/models/defaults";
import type { Course, Terrain } from "../game/models/types";
import { advanceGolfer } from "../game/live/golfer";
import { acquireFocusedShot, snapshotFocusedShot } from "../game/live/focusedShot";
import { advanceShotPacingCursor } from "../game/live/shotPacing";
import { createLiveState, spawnGolfer } from "../game/live/simulation";
import { snapshotLiveSimulation } from "../game/live/persistence";
import { useLiveSimulation } from "./useLiveSimulation";

const probe = vi.hoisted(() => ({ effects: [] as EffectCallback[] }));
vi.mock("react", async importOriginal => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, useEffect: (setup: EffectCallback, inputs?: DependencyList) => {
    probe.effects.push(setup); actual.useEffect(setup, inputs);
  } };
});

afterEach(() => vi.unstubAllGlobals());

it.each([false, true])("keeps the watched shot through a disruptive edit and save (pending worker %s)", pending => {
  const posted = vi.fn(), terminated = vi.fn();
  if (pending) vi.stubGlobal("Worker", class {
    postMessage = posted;
    terminate = terminated;
  });
  const width = 60, height = 24, tiles: Terrain[] = Array(width * height).fill("fairway");
  const tee = { x: 4, y: 12 }, green = { x: 50, y: 12 };
  tiles[tee.y * width + tee.x] = "tee";
  for (let y = 10; y <= 14; y++) for (let x = 48; x <= 52; x++) tiles[y * width + x] = "green";
  const empty: Course = { name: "Hook edit proof", width, height, tiles, elevations: Array(width * height).fill(0),
    holes: [{ id: "one", tee, green, parMode: "AUTO" }], obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 40, condition: .8 };
  const world = { ...DEFAULT_WORLD, runSeed: 1708 };
  const live = createLiveState(empty, world, 0);
  live.arrivals = [];
  live.golfers = ["affected", "watched"].map(groupId => spawnGolfer(live, empty, { atMinute: 0, archetype: "casual", groupId }));
  const watched = live.golfers[1];
  let steps = 0;
  while (!watched.segments[watched.segIndex]?.motion && steps++ < 10000) advanceGolfer(watched, .025, empty.condition);
  const owner = acquireFocusedShot(live, world, watched.id)!;
  for (let i = 0; i < 10; i++) owner.cursor = advanceShotPacingCursor(owner.plan, owner.cursor, 100)!;
  const shop = { id: "removed", type: "snack_bar" as const, x: 2, y: 2 };
  // Nine slots enable background planning, with only the first hole open.
  const holes = empty.holes.slice();
  if (pending) for (let i = 1; i < 9; i++) holes.push({ id: "draft-" + i, tee: null, green: null, parMode: "AUTO" });
  const before = { ...empty, holes, buildings: [shop] };
  const affected = live.golfers[0];
  affected.segments.push({ kind: "pause", from: { x: 2, y: 2 }, to: { x: 2, y: 2 }, dur: 1, holeIndex: -1,
    concession: { buildingId: shop.id, buildingType: shop.type, buildingX: shop.x, buildingY: shop.y, item: "Tea", amount: 4 } });
  const saved = snapshotLiveSimulation({ state: live, pendingCash: 0, speed: "1x", selectedGolferId: watched.id, focusedShot: snapshotFocusedShot(owner) });
  const reloadCourse = { ...before, decorations: [] };
  const after = { ...reloadCourse, buildings: [] };
  const inputs = [before, reloadCourse, after];
  const renders: { clock: ReturnType<typeof useLiveSimulation>; effects: EffectCallback[] }[] = [];
  function Probe() {
    const [index, setIndex] = useState(0);
    const start = probe.effects.length;
    const clock = useLiveSimulation({ enabled: true, course: inputs[index], world, followSelected: true, setWorld() {}, setCourse() {} });
    renders.push({ clock, effects: probe.effects.splice(start) });
    if (index + 1 < inputs.length) setIndex(index + 1);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const clock = renders[2].clock;
  expect(clock.restoreSnapshot(saved)).toBe(true);
  // Consume the ordinary load reconciliation before applying the actual edit.
  renders[1].effects[0](); renders[1].effects[1]();
  const start = clock.getSnapshot()!;
  const shot = clock.getWatchedShot()!;
  renders[2].effects[0](); renders[2].effects[1]();
  if (pending) {
    expect(posted).toHaveBeenCalledOnce();
    clock.advanceTime(16);
    expect(terminated).not.toHaveBeenCalled();
  }
  const latest = clock.getWatchedShot()!;
  expect(latest.elapsedMs).toBe(shot.elapsedMs + (pending ? 16 : 0));
  const edited = clock.getSnapshot()!;
  if (pending) expect(terminated).toHaveBeenCalledOnce();
  expect(edited.state.reconcileEpoch).toBe(start.state.reconcileEpoch + 1);
  expect(edited.state.golfers[0].segments).not.toEqual(start.state.golfers[0].segments);
  expect(edited.state.golfers[0].segments.some(s => s.concession?.buildingId === shop.id)).toBe(false);
  expect(edited.state.golfers[1]).toEqual(start.state.golfers[1]);
  expect(clock.getWatchedShot()).toMatchObject({ golferId: watched.id, elapsedMs: latest.elapsedMs, phase: latest.phase, x: latest.x, y: latest.y });
  expect(edited.focusedShot?.cursor.elapsedMs).toBe(latest.elapsedMs);
  clock.advanceTime(16);
  expect(clock.getWatchedShot()!.elapsedMs).toBe(latest.elapsedMs + 16);
  expect(clock.getSnapshot()!.state.dayMinute).toBe(start.state.dayMinute);
});
