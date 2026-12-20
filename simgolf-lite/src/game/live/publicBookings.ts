import type { LiveState } from "./types";
import { LIVE } from "./liveConfig";

/** Show the original public tee times, including groups that already started.
 * Today's schedule survives edits to the course's next opening. */
export function bookedTeeTimes(live: LiveState, courseId: string): number[] {
  if (live.tournament) return [];
  const last = live.operationsByCourse?.[courseId]?.lastTeeMinute ?? LIVE.day.lastArrivalMinute;
  const times = new Set<number>();
  for (const guest of live.arrivals) {
    if (!guest.tournament && guest.courseId === courseId && guest.atMinute <= last) times.add(guest.atMinute);
  }
  return [...times];
}

/** Read today's locked public quotes. An older sheet can lack prices, so
 * leave that income out rather than inventing a quote at today's rate. */
export function publicBookings(live: LiveState) {
  if (live.tournament) return undefined;
  let bookedFees = 0;
  let bookedStarts = 0;
  for (let i = live.nextArrivalIdx; i < live.arrivals.length; i++) {
    const a = live.arrivals[i];
    if (a.tournament || !a.courseId) continue;
    const fee = live.perCourse?.[a.courseId]?.bookedGreenFee;
    const last = live.operationsByCourse?.[a.courseId]?.lastTeeMinute ?? LIVE.day.lastArrivalMinute;
    if (fee == null || Math.max(a.atMinute, live.dayMinute, live.nextTeeFreeAtByCourse?.[a.courseId] ?? 0) > last) continue;
    bookedFees += fee;
    bookedStarts++;
  }
  let paceCosts = 0;
  for (const row of Object.values(live.pace?.perCourse ?? {})) paceCosts += row.compensationCost + row.overtimeCost;
  return { bookedFees, bookedStarts, paceCosts };
}
