/// <reference lib="webworker" />

import { getOriginalWalkPlan, type OriginalWalkPlan } from "../m51/timedItinerary";
import { exportWalkingCache, importWalkingCache } from "../paths/pathMovementAdapter";
import { spawnGolfer } from "./simulation";
import type { ArrivalJob, PlannedArrival } from "./arrivalPlanner";

const worker = self as unknown as DedicatedWorkerGlobalScope;
worker.onmessage = ({ data }: MessageEvent<ArrivalJob>) => {
  const { course, arrivals, routes } = data;
  const state = { ...data.state, walkCache: new Map() };
  importWalkingCache(course, state.walkCache, routes);
  // Send one round at a time so the browser never has to deserialize a
  // foursome in one frame. Preserve the shared symbol-backed walk plans.
  for (const [index, arrival] of arrivals.entries()) {
    const golfer = spawnGolfer(state, course, arrival);
    const walks: [number, OriginalWalkPlan][] = [];
    golfer.segments.forEach((segment, i) => {
      const plan = getOriginalWalkPlan(segment);
      if (plan) walks.push([i, plan]);
    });
    worker.postMessage({ golfer, walks, addedRoutes: index === arrivals.length - 1
      ? exportWalkingCache(course, state.walkCache, routes.length) : undefined } satisfies PlannedArrival);
  }
};
