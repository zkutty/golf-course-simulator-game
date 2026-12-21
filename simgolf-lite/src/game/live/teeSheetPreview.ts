import { BALANCE } from "../balance/balanceConfig";
import { applySystemControlCommand } from "../experience/systemControl";
import { activeCourseLayout, courseForLayout, updateLayout } from "../models/courseLayouts";
import type { Course, World } from "../models/types";
import { greenFeePolicy } from "../seasons/seasons";
import { gameDateAfter } from "../tournaments/tournaments";
import { LIVE } from "./liveConfig";
import { courseOperations, groupTimeParMinutes } from "./pace";
import { createLiveState } from "./simulation";
import { starterSheetPolicy } from "./spawn";

export type SpacingDraft = "adaptive" | number;

/** Dry-run the same public booking path as day open. No active state is passed
 * in or replaced. Finishes use recent durations or a rough route estimate. */
export function previewTeeSheet(course: Course, world: World, dayIndex: number,
  publicThreeHoleOperation: boolean, draft?: SpacingDraft) {
  const layout = activeCourseLayout(course);
  const current = courseOperations(course, layout.id);
  if (draft === "adaptive") {
    world = applySystemControlCommand(world, { type: "RETURN_SYSTEM_TO_PROFILE", system: "pace" }).world;
  }
  if (draft != null) {
    course = updateLayout(course, layout.id, { operations: draft === "adaptive"
      ? { ...current, starterSpacing: "adaptive" }
      : { ...current, teeIntervalMinutes: draft, starterSpacing: "manual" } });
  }
  const view = courseForLayout(course, layout.id);
  const { adaptive, eligible, automated, previous, clearance, measured, operations, built, finishReserve } = starterSheetPolicy(view, world);
  const day = createLiveState(course, world, dayIndex, { tutorialThreeHolePreview: publicThreeHoleOperation });
  const starts = day.tournament ? [] : (day.groups ?? [])
    .filter(group => group.courseId === layout.id && group.bookedAt <= operations.lastTeeMinute)
    .map(group => group.bookedAt);
  const guests = day.arrivals.filter(a => a.courseId === layout.id && a.atMinute <= operations.lastTeeMinute);
  const sizes = new Map<string, number>();
  for (const guest of guests) {
    if (guest.groupId) sizes.set(guest.groupId, (sizes.get(guest.groupId) ?? 0) + 1);
  }
  const last = starts.at(-1);
  // Yesterday's three-hole preview can share the newly published nine's ID.
  const recentDuration = eligible && finishReserve && previous?.holes.length !== built
    ? undefined : previous?.p90DurationMinutes;
  // A full start interval lost to queues makes the prior duration a
  // poor guide to an adaptive sheet. Keep the daylight reserve itself.
  const queuedHistory = adaptive && finishReserve > 0 && !day.tournament && !!recentDuration
    && (previous?.averageWaitMinutes ?? 0) >= clearance;
  const duration = (!queuedHistory && recentDuration) || (eligible
    ? finishReserve || built * clearance : groupTimeParMinutes(built, operations.maxGroupSize, operations));
  const finish = last == null ? undefined : Math.round(last + duration);
  const averageGap = last != null && starts.length > 1 ? (last - starts[0]) / (starts.length - 1) : undefined;
  const estimatedClearance = eligible ? clearance : measured;
  return {
    adaptive: adaptive && !day.tournament, eligible: eligible && !day.tournament, automated, starts, last, finish,
    golfers: guests.length, queuedHistory,
    compensationPolicy: operations.compensationPolicy,
    departureCost: Math.round(layout.greenFee * BALANCE.paceOperations.congestionCreditRate * 100) / 100,
    soloStarts: eligible && built === 18 && !day.tournament
      ? [...sizes.values()].filter(size => size === 1).length : undefined,
    sharedStarts: built === 18 && adaptive && !day.tournament,
    tournament: !!day.tournament, interval: operations.teeIntervalMinutes,
    clearance: estimatedClearance == null ? undefined : Math.round(estimatedClearance),
    backlog: averageGap != null && estimatedClearance != null && averageGap < estimatedClearance * .9,
    late: finish != null && finish > LIVE.day.closeMinute,
    strict: operations.daylightPolicy === "strict_sunset",
  };
}

/** Project the next unbooked day at current course condition and pace history.
 * Apply the charter quote before sampling demand, including across Sundays. */
export function previewNextSheet(course: Course, world: World, dayIndex: number,
  publicThreeHoleOperation: boolean, draft?: SpacingDraft) {
  const layout = activeCourseLayout(course);
  const fee = greenFeePolicy(course, world, layout).next;
  const nextCourse = fee === layout.greenFee ? course : updateLayout(course, layout.id, { greenFee: fee });
  const opening = gameDateAfter(world.week, dayIndex, 1);
  const nextWorld = opening.week === world.week ? world : { ...world, week: opening.week };
  return { opening, ...previewTeeSheet(nextCourse, nextWorld, opening.day, publicThreeHoleOperation, draft) };
}
