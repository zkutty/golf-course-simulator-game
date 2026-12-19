import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DEFAULT_WORLD } from "../game/models/defaults";
import { createPlayerProReferenceCourse } from "../game/testing/referenceCourse";
import { createLiveState, stepLive } from "../game/live/simulation";
import { LIVE } from "../game/live/liveConfig";
import { FIXED_GAME_STEP_MINUTES } from "../game/live/clock";
import { snapshotLiveSimulation } from "../game/live/persistence";
import { createWeekLedger } from "../game/live/weeklyLedger";
import { useLiveSimulation } from "./useLiveSimulation";

it("paces only a followed 1× walk and reaches the same simulation state at equal course time", () => {
  const course = createPlayerProReferenceCourse();
  const world = { ...DEFAULT_WORLD, cash: 250_000 };
  const day = createLiveState(course, world, 0);
  for (let i = 0; i < 2000 && !day.golfers.length; i++) stepLive(day, course, FIXED_GAME_STEP_MINUTES, world);
  const initial = snapshotLiveSimulation({ state: day, speed: "1x", selectedGolferId: day.golfers[0].id,
    pendingCash: 0, weekLedger: createWeekLedger(world.week) });
  function mount(followWalking: boolean) {
    const clocks: ReturnType<typeof useLiveSimulation>[] = [];
    function Probe() {
      clocks.push(useLiveSimulation({ enabled: true, followWalking, course, world, setWorld() {}, setCourse() {} }));
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    expect(clocks[0].restoreSnapshot(initial)).toBe(true);
    return clocks[0];
  }
  const follow = mount(true), normal = mount(false);
  follow.advanceTime(1000);
  const elapsed = follow.getSnapshot()!.state.dayMinute - day.dayMinute;
  expect(elapsed).toBeGreaterThan(0);
  expect(elapsed).toBeLessThan(LIVE.speed["1x"]);
  normal.advanceTime(elapsed * 1000 / LIVE.speed["1x"]);
  expect(follow.getSnapshot()!.state).toEqual(normal.getSnapshot()!.state);
  const view = structuredClone(follow.readLivePopulation().golfers);
  follow.setSpeed("paused");
  follow.advanceTime(500);
  expect(follow.readLivePopulation().golfers).toEqual(view);
  for (const clock of [follow, normal]) {
    clock.setSpeed("4x");
    clock.advanceTime(1000);
  }
  expect(follow.getSnapshot()!.state).toEqual(normal.getSnapshot()!.state);
  expect(follow.readLivePopulation().golfers).toEqual(normal.readLivePopulation().golfers);
});
