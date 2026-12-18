import { useEffect, useState, type RefObject } from "react";
import type { GolferRenderData } from "../game/live/types";
import type { Course, PinRotation, TeeSet } from "../game/models/types";
import { computeRatingForSetup } from "../game/sim/courseRating";

type Setup = { teeSet: TeeSet; pinRotation: PinRotation };
// Retain one result across re-selection without holding a closed course in memory.
type Prepared = Setup & { course: WeakRef<Course>; difficulty: number };

export function inspectorDifficulty(prepared: Prepared | null, course: Course, selected: Setup | null) {
  return prepared?.course.deref() === course && prepared.teeSet === selected?.teeSet && prepared.pinRotation === selected.pinRotation
    ? prepared.difficulty : undefined;
}

// A cold 18-hole rating can take an entire frame. It only supplies a secondary
// label, so never run the solver in the selection event or during render.
export function scheduleInspectorSetup(course: Course, setup: Setup, publish: (ready: Prepared) => void) {
  // The live renderer reuses its rows. Keep only the requested setup.
  const { teeSet, pinRotation } = setup;
  const prepare = () => publish({ course: new WeakRef(course), teeSet, pinRotation,
    difficulty: computeRatingForSetup(course, teeSet, pinRotation).pinDifficultyDelta });
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(prepare, { timeout: 1000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(prepare, 50);
  return () => window.clearTimeout(id);
}

export function useGolferInspectorSetup(
  course: Course, selected: Setup | null, offeredId: number | null,
  golfers: RefObject<readonly GolferRenderData[]>,
) {
  const [ready, setReady] = useState<Prepared | null>(null);
  const teeSet = selected?.teeSet;
  const pinRotation = selected?.pinRotation;
  useEffect(() => {
    const offered = offeredId == null ? undefined : golfers.current.find(row => row.id === offeredId);
    const tee = teeSet ?? offered?.teeSet;
    const pin = pinRotation ?? offered?.pinRotation;
    if (!tee || !pin) return;
    const setup = { teeSet: tee, pinRotation: pin };
    if (inspectorDifficulty(ready, course, setup) !== undefined) return;
    return scheduleInspectorSetup(course, setup, setReady);
  }, [course, teeSet, pinRotation, offeredId, golfers, ready]);
  return inspectorDifficulty(ready, course, selected);
}
