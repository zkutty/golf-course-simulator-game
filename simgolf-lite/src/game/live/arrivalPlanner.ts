import type { Course } from "../models/types";
import { exportWalkingCache, importWalkingCache, type WalkingCacheEntry } from "../paths/pathMovementAdapter";
import { attachOriginalWalkPlan, type OriginalWalkPlan } from "../m51/timedItinerary";
import type { Arrival, Golfer, LiveState } from "./types";
import type { ArrivalPlanningState } from "./simulation";

export interface ArrivalJob {
  course: Course;
  arrivals: Arrival[];
  state: Omit<ArrivalPlanningState, "walkCache">;
  routes: WalkingCacheEntry[];
}

export interface PlannedArrival {
  golfer: Golfer;
  walks: [number, OriginalWalkPlan][];
  addedRoutes?: WalkingCacheEntry[];
}

function inputs(state: LiveState, arrivals: Arrival[]) {
  return JSON.stringify([state.seed, state.nextGolferId, state.economicPressure, state.greenDrainageLevel,
    state.weather, state.operationsByCourse, arrivals]);
}

interface PendingGroup {
  live: LiveState;
  course: Course;
  first: number;
  cacheSize: number;
  openingDeadline?: number;
  key: string;
  golfers: Golfer[];
  routes?: WalkingCacheEntry[];
}

/** One group ahead, transient and never required for correctness. */
export class ArrivalPlanner {
  private pending?: PendingGroup;
  private worker?: Worker;
  private failed = false;

  // Watch can be clicked as soon as the course loads. Keep the existing,
  // cancellable next-event UI responsive until the opening group is ready.
  // Never hold an active round or trust a worker to reply indefinitely.
  waitForOpening(live: LiveState, course: Course, now: number): boolean {
    if (live.roundsStarted || live.golfers.length || live.dayOver) return false;
    this.prepare(live, course, true);
    const p = this.pending;
    if (!p || p.routes) return false;
    p.openingDeadline ??= now + 2500;
    return now < p.openingDeadline;
  }

  prepare(live: LiveState, course: Course, opening = false) {
    const first = live.nextArrivalIdx;
    const next = live.arrivals[first];
    const previous = this.pending;
    if (previous && previous.live === live && previous.course === course && previous.first === first) return;
    if (previous || (!next && this.worker)) this.dispose();
    if (this.failed || !next?.groupId || live.tournament || next.tournament || live.dayOver
      || course.holes.length < 9 || (!opening && next.atMinute - live.dayMinute > 24) || typeof Worker === "undefined") return;
    const arrivals: Arrival[] = [];
    for (let i = first; i < live.arrivals.length && live.arrivals[i].groupId === next.groupId; i++) {
      if (live.arrivals[i].tournament) return;
      arrivals.push(live.arrivals[i]);
    }
    const pending: PendingGroup = { live, course, first, cacheSize: live.walkCache.size,
      key: inputs(live, arrivals), golfers: [] };
    this.pending = pending;
    const fail = () => {
      if (this.pending !== pending) return;
      this.failed = true;
      this.dispose();
    };
    try {
      const worker = this.worker ??= new Worker(new URL("./arrivalPlanner.worker.ts", import.meta.url),
        { type: "module", name: "coursecraft-next-group" });
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.onmessage = ({ data }: MessageEvent<PlannedArrival>) => {
        if (this.pending !== pending) return;
        const { golfer, walks, addedRoutes } = data;
        if (golfer.id !== live.nextGolferId + pending.golfers.length) return fail();
        for (const [index, plan] of walks) attachOriginalWalkPlan(golfer.segments[index], plan);
        pending.golfers.push(golfer);
        if (addedRoutes) pending.routes = addedRoutes;
      };
      const { seed, nextGolferId, dayMinute, economicPressure, greenDrainageLevel, weather, operationsByCourse } = live;
      worker.postMessage({ course, arrivals, routes: exportWalkingCache(course, live.walkCache),
        state: { seed, nextGolferId, dayMinute, economicPressure, greenDrainageLevel, weather, operationsByCourse } } satisfies ArrivalJob);
    } catch {
      fail();
    }
  }

  take(live: LiveState, course: Course, first: number, batch: Arrival[]): Golfer[] | undefined {
    const p = this.pending;
    if (!p) return;
    if (!p.routes || p.live !== live || p.course !== course || p.first !== first || live.tournament
      || p.golfers.length !== batch.length || live.walkCache.size !== p.cacheSize || p.key !== inputs(live, batch)) {
      this.dispose();
      return;
    }
    this.pending = undefined;
    // A reusable worker must not keep the previous live day and all its
    // trajectories alive between bookings.
    if (this.worker) {
      this.worker.onmessage = this.worker.onerror = this.worker.onmessageerror = null;
    }
    importWalkingCache(course, live.walkCache, p.routes);
    live.nextGolferId += p.golfers.length;
    // Needs start aging when the group is admitted, even if it was planned earlier.
    for (const golfer of p.golfers) {
      golfer.groupStartedAt = live.dayMinute;
      golfer.needsUpdatedAt = live.dayMinute;
    }
    return p.golfers;
  }

  dispose() {
    this.worker?.terminate();
    this.worker = undefined;
    this.pending = undefined;
  }
}
