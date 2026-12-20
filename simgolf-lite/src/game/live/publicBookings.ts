import type { LiveState } from "./types";
import { LIVE } from "./liveConfig";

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
