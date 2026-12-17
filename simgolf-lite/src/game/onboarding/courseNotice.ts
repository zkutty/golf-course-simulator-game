import type { Course } from "../models/types";
import { scoreCourseHoles } from "../sim/holes";

export type CourseMilestone = 3 | 6 | 7 | 8 | 9;

function playableCount(course: Course) {
  return scoreCourseHoles(course, "overview").holes.filter(h => h.isComplete && h.isValid).length;
}

/** A new construction event only. Loading a property, changing its open
 * state, switching layouts and undoing an edit never create rewards. */
export function constructionMilestone(before: Course, after: Course, highWater: number) {
  if (highWater >= 9 || after === before || after.holes.filter(h => h.tee && h.green).length < 6) return null;
  const prior = Math.max(highWater, playableCount(before));
  const count = playableCount(after);
  return { highWater: Math.max(prior, count), milestone: count > prior && (count === 6 || count === 7 || count === 8 || count === 9)
    ? count as CourseMilestone : null };
}

export function courseNotice({
  blocked, inspecting, milestone, achievement, teeOffer, placingMarker, advisor,
}: {
  blocked: boolean;
  inspecting: boolean;
  milestone: CourseMilestone | undefined;
  achievement: boolean;
  teeOffer: boolean;
  placingMarker: boolean;
  advisor: "warning" | "ordinary" | null;
}): "milestone" | "achievement" | "tee" | "advisor" | null {
  if (blocked) return null;
  if (advisor === "warning") return "advisor";
  if (inspecting) return null;
  if (milestone) return "milestone";
  if (achievement) return "achievement";
  if (placingMarker) return null;
  if (teeOffer) return "tee";
  return advisor ? "advisor" : null;
}

export function pendingCourseMilestone(
  receipts: readonly (CourseMilestone)[],
  frontNinePending: boolean,
  frontNineAcknowledged: boolean,
): CourseMilestone | undefined {
  if (!frontNineAcknowledged && (frontNinePending || receipts.includes(9))) return 9;
  return receipts.find((holes) => holes !== 9);
}
