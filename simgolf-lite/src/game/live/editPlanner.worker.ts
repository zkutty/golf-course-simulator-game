/// <reference lib="webworker" />

import { getOriginalWalkPlan } from "../m51/timedItinerary";
import { exportWalkingCache } from "../paths/pathMovementAdapter";
import type { EditJob, EditReply } from "./editPlanner";
import { createEditedRoundPlanner } from "./simulation";

const worker = self as unknown as DedicatedWorkerGlobalScope;
worker.onmessage = ({ data }: MessageEvent<EditJob>) => {
  const { course, players } = data;
  const state = { ...data.state, walkCache: new Map() };
  const planEditedRound = createEditedRoundPlanner(state, course);
  // Plan in simulation order and share the fresh walking cache. Returning one
  // round per message spreads deserialization across the watched flight.
  for (const [i, player] of players.entries()) {
    const plan = planEditedRound(player);
    const walks: EditReply["walks"] = [];
    plan.round?.segments.forEach((segment, index) => {
      const original = getOriginalWalkPlan(segment);
      if (original) walks.push([index, original]);
    });
    worker.postMessage({ id: player.id, plan, walks, routes: i + 1 === players.length
      ? exportWalkingCache(course, state.walkCache) : undefined } satisfies EditReply);
  }
};
