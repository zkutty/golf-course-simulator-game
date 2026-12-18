import { afterEach, expect, it, vi } from "vitest";
import type { Course, PinRotation, TeeSet } from "../game/models/types";
import { computeRatingForSetup } from "../game/sim/courseRating";
import { inspectorDifficulty, scheduleInspectorSetup } from "./golferInspectorSetup";

vi.mock("../game/sim/courseRating", () => ({ computeRatingForSetup: vi.fn(() => ({ pinDifficultyDelta: 1.7 })) }));

const course = {} as Course;
const selected = { teeSet: "championship", pinRotation: "B" } as const;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.useRealTimers();
});

it("prepares the exact offered setup outside selection, even if its render row is reused", () => {
  const idle = vi.fn<(prepare: () => void) => number>().mockReturnValue(45);
  vi.stubGlobal("window", { requestIdleCallback: idle });
  const publish = vi.fn();
  const row: { teeSet: TeeSet; pinRotation: PinRotation } = { ...selected };
  scheduleInspectorSetup(course, row, publish);
  expect(computeRatingForSetup).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
  row.teeSet = "member";
  row.pinRotation = "A";
  idle.mock.calls[0][0]();
  expect(computeRatingForSetup).toHaveBeenCalledWith(course, "championship", "B");
  const ready = publish.mock.calls[0][0];
  expect(inspectorDifficulty(ready, course, selected)).toBe(1.7);
  expect(inspectorDifficulty({ ...ready, difficulty: 0 }, course, selected)).toBe(0);
  expect(inspectorDifficulty(ready, course, null)).toBeUndefined();
  expect(inspectorDifficulty(ready, { ...course }, selected)).toBeUndefined();
  expect(inspectorDifficulty(ready, course, { ...selected, teeSet: "member" })).toBeUndefined();
  expect(inspectorDifficulty(ready, course, { ...selected, pinRotation: "C" })).toBeUndefined();
});

it("cancels idle work when the offered or selected setup changes", () => {
  const cancelIdleCallback = vi.fn();
  vi.stubGlobal("window", { requestIdleCallback: () => 8, cancelIdleCallback });
  scheduleInspectorSetup(course, selected, vi.fn())();
  expect(cancelIdleCallback).toHaveBeenCalledWith(8);
  expect(computeRatingForSetup).not.toHaveBeenCalled();
});

it("also defers and cancels work on browsers without idle callbacks", () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  const publish = vi.fn();
  scheduleInspectorSetup(course, selected, publish)();
  scheduleInspectorSetup(course, selected, publish);
  expect(computeRatingForSetup).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(computeRatingForSetup).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenCalledTimes(1);
});
