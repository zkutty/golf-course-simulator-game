import type { Course, CourseLayout } from "../models/types";
import { scoreCourseHoles } from "./holes";
import { BALANCE } from "../balance/balanceConfig";

export function isCoursePlayable(course: Course): boolean {
  // Hard gate: course must be in a state where people can reasonably play it.
  if (course.condition < BALANCE.coursePlayable.minCondition) return false;

  // An unfinished layout cannot accept arrivals. Check the existing marker
  // requirement before scoring the whole property on every construction edit.
  for (let i = 0; i < 9; i++) {
    const h = course.holes[i];
    if (!h?.tee || !h?.green) return false;
  }

  // Need 9 holes with tee+green and a valid playable route.
  const holes = scoreCourseHoles(course);
  const valid = holes.holes.filter((h) => h.isComplete && h.isValid);
  if (valid.length < BALANCE.coursePlayable.minValidHoles) return false;

  const avgPlay =
    valid.reduce((a, h) => a + h.playabilityScore, 0) / Math.max(1, valid.length);
  if (avgPlay < BALANCE.coursePlayable.minAvgPlayability) return false;

  return true;
}

/** Shared by the live tee sheet and the selected route's opening status. */
export function acceptsPublicStarts(view: Course, layout: CourseLayout, threeHolePreview = false): boolean {
  return layout.state === "open" && layout.publishedHoleIds.length > 0 && (
    (layout.legacyPartial === true && scoreCourseHoles(view).holes.some(hole => hole.isValid))
    || isCoursePlayable(view)
    || (threeHolePreview && scoreCourseHoles(view).holes.filter((hole) => hole.isComplete && hole.isValid).length >= 3)
  );
}
