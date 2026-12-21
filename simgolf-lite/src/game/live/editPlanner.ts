import type { Course, World } from "../models/types";
import { attachOriginalWalkPlan, type OriginalWalkPlan } from "../m51/timedItinerary";
import { importWalkingCache, type WalkingCacheEntry } from "../paths/pathMovementAdapter";
import { reconcileGolfers, type EditedRound, type EditPlayer, type EditState } from "./simulation";
import type { LiveState } from "./types";

export interface EditJob {
  course: Course;
  state: Omit<EditState, "walkCache" | "tournament">;
  players: EditPlayer[];
}

export interface EditReply {
  id: number;
  plan: EditedRound;
  walks: [number, OriginalWalkPlan][];
  routes?: WalkingCacheEntry[];
}

interface PendingEdit {
  before: Course;
  live: LiveState;
  worker: Worker;
  fallback: () => void;
  timer?: ReturnType<typeof setTimeout>;
}

/** One outstanding geometry change. The simulation stays at the same quantum
 * while the watched shot plays. Never install a partial party or carry its
 * plans across a different geometry, restored day or superseding edit. */
export class EditPlanner {
  private pending?: PendingEdit;

  waiting(live: LiveState) {
    return this.pending?.live === live;
  }

  // Re-diff rapid edits against the geometry the golfers actually planned on.
  cancel(): Course | undefined {
    const pending = this.pending;
    if (!pending) return;
    this.pending = undefined;
    clearTimeout(pending.timer);
    pending.worker.terminate();
    return pending.before;
  }

  // Saves and training need a complete round.
  flush() {
    this.pending?.fallback();
  }

  start(live: LiveState, before: Course, course: Course, affected: ReadonlySet<number>, publish: () => void,
    profile?: World["experienceProfile"]): boolean {
    if (this.pending || typeof Worker === "undefined" || live.dayOver || live.tournament || course.holes.length < 9) return false;
    const players = live.golfers.filter(g => !g.finished && affected.has(g.id)).map(g => {
      const { id, courseId, holeIds, scoredHoles, pos, personality, capabilities, wallet, teeSet, pinRotation,
        tournamentId, tournamentEntrantId } = g;
      return { id, courseId, holeIds, scoredHoles, pos, personality, capabilities, wallet, teeSet, pinRotation,
        tournamentId, tournamentEntrantId };
    });
    if (!players.length || players.some(g => g.tournamentId || g.tournamentEntrantId)) return false;
    const { seed, reconcileEpoch, weather, greenDrainageLevel } = live;
    const plans = new Map<number, EditedRound>();
    let worker: Worker;
    try {
      worker = new Worker(new URL("./editPlanner.worker.ts", import.meta.url), { type: "module", name: "coursecraft-edit" });
    } catch {
      return false;
    }
    const finish = (routes?: WalkingCacheEntry[]) => {
      if (this.pending !== pending) return;
      this.cancel();
      if (live.reconcileEpoch !== reconcileEpoch || live.dayOver) return;
      reconcileGolfers(live, course, "geometry", affected, routes ? plans : undefined, profile);
      if (routes) importWalkingCache(course, live.walkCache, routes);
      publish();
    };
    const pending: PendingEdit = { live, before, worker, fallback: () => finish() };
    this.pending = pending;
    worker.onerror = worker.onmessageerror = pending.fallback;
    worker.onmessage = ({ data }: MessageEvent<EditReply>) => {
      if (this.pending !== pending) return;
      const last = plans.size + 1 === players.length;
      if (data?.id !== players[plans.size]?.id || !data.plan || !Array.isArray(data.walks) || !Number.isInteger(data.plan.startHole)
        || (data.plan.startHole >= 0 && !Array.isArray(data.plan.round?.segments)) || last !== Array.isArray(data.routes)) return finish();
      for (const [index, plan] of data.walks) {
        const segment = data.plan.round?.segments[index];
        if (!segment) return finish();
        attachOriginalWalkPlan(segment, plan);
      }
      plans.set(data.id, data.plan);
      if (last) finish(data.routes);
      else {
        clearTimeout(pending.timer);
        pending.timer = setTimeout(pending.fallback, 5000);
      }
    };
    pending.timer = setTimeout(pending.fallback, 5000);
    try {
      worker.postMessage({ course, players, state: { seed, reconcileEpoch: reconcileEpoch + 1, weather, greenDrainageLevel } } satisfies EditJob);
    } catch {
      this.cancel();
      return false;
    }
    return true;
  }
}
