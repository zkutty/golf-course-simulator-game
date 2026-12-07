import { createElement, useState, type EffectCallback, type DependencyList } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { DEFAULT_STATE } from "../game/gameState";
import type { Course, Terrain } from "../game/models/types";
import { useLiveSimulation } from "./useLiveSimulation";

const probe = vi.hoisted(() => ({
  effects: [] as EffectCallback[],
  eligibility: [] as Array<{ course: Course; preview: boolean | undefined; result: boolean }>,
  openingHolds: [] as boolean[],
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useEffect: (setup: EffectCallback, inputs?: DependencyList) => {
      probe.effects.push(setup);
      actual.useEffect(setup, inputs);
    },
  };
});

vi.mock("../game/live/simulation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../game/live/simulation")>();
  return {
    ...actual,
    courseCanReceiveLiveArrivals: (...args: Parameters<typeof actual.courseCanReceiveLiveArrivals>) => {
      const result = actual.courseCanReceiveLiveArrivals(...args);
      probe.eligibility.push({ course: args[0], preview: args[1]?.tutorialThreeHolePreview, result });
      return result;
    },
    shouldHoldUnopenedLiveDay: (...args: Parameters<typeof actual.shouldHoldUnopenedLiveDay>) => {
      const held = actual.shouldHoldUnopenedLiveDay(...args);
      probe.openingHolds.push(held);
      return held;
    },
  };
});

function threeHolePreview(): Course {
  const width = 60;
  const height = 24;
  const tiles = Array<Terrain>(width * height).fill("fairway");
  const tee = { x: 4, y: 12 };
  const green = { x: 50, y: 12 };
  tiles[tee.y * width + tee.x] = "tee";
  tiles[green.y * width + green.x] = "green";
  const holes = Array.from({ length: 3 }, (_, index) => ({
    id: `hole-${index + 1}`, tee, green, parMode: "AUTO" as const, name: `Hole ${index + 1}`,
  }));
  const holeIds = holes.map(({ id }) => id);
  return {
    width, height, tiles, elevations: Array<number>(tiles.length).fill(0),
    holes, buildings: [], obstacles: [], yardsPerTile: 10, baseGreenFee: 65,
    condition: 0.8, name: "Preview", activeCourseId: "preview",
    layouts: [{
      id: "preview", name: "Preview", draftHoleIds: holeIds, publishedHoleIds: holeIds,
      roundLength: 9, state: "open", greenFee: 65,
    }],
  };
}

type Input = { course: Course; publicThreeHoleOperation: boolean };
type Render = { live: ReturnType<typeof useLiveSimulation>; effects: EffectCallback[] };

function renderInputs(inputs: readonly Input[]) {
  const renders: Render[] = [];
  function Probe() {
    const [index, setIndex] = useState(0);
    const effectStart = probe.effects.length;
    const live = useLiveSimulation({
      enabled: true, ...inputs[index], world: DEFAULT_STATE.world,
      setWorld: () => undefined, setCourse: () => undefined,
    });
    renders.push({ live, effects: probe.effects.splice(effectStart) });
    if (index + 1 < inputs.length) setIndex(index + 1);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return renders;
}

it("checks eligibility lazily for an unopened day and uses the current course and policy", () => {
  const first: Input = { course: threeHolePreview(), publicThreeHoleOperation: false };
  const updatedTiles = first.course.tiles.slice();
  updatedTiles[0] = "rough";
  const edited: Input = { course: { ...first.course, tiles: updatedTiles }, publicThreeHoleOperation: false };
  const latest: Input = { ...edited, publicThreeHoleOperation: true };
  const renders = renderInputs([first, first, edited, latest]);

  expect(renders).toHaveLength(4);
  expect(probe.eligibility).toHaveLength(0);

  const { live } = renders[3];
  live.advanceTime(1);
  live.advanceTime(1);
  expect(probe.openingHolds).toEqual([true, true]);
  expect(probe.eligibility).toHaveLength(1);
  expect(probe.eligibility[0].course).toBe(first.course);
  expect(probe.eligibility[0]).toMatchObject({ preview: false, result: false });

  // Run the ref sync and course reconciliation from the server-rendered test.
  const [syncEdited, reconcileEdited] = renders[2].effects;
  syncEdited();
  reconcileEdited();
  expect(probe.eligibility).toHaveLength(1);
  live.advanceTime(1);
  expect(probe.openingHolds[2]).toBe(true);
  expect(probe.eligibility).toHaveLength(2);
  expect(probe.eligibility[1].course).toBe(edited.course);
  expect(probe.eligibility[1]).toMatchObject({ preview: false, result: false });

  const [syncPreview, reconcilePreview] = renders[3].effects;
  syncPreview();
  reconcilePreview();
  live.advanceTime(1);
  expect(probe.openingHolds[3]).toBe(false);
  expect(probe.eligibility).toHaveLength(2);

  const [, remounted] = renderInputs([latest, first]);
  remounted.live.advanceTime(1);
  expect(probe.openingHolds[4]).toBe(false);
  expect(probe.eligibility).toHaveLength(2);
});
