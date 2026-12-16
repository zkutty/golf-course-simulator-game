import { markerSiteIssue } from "../editor/holePlacement";
import { courseForRoundSetup } from "../models/courseSetup";
import type { Course } from "../models/types";
import { ORDINARY_ROUGH_ADVICE, scoreSelectedCourseHole } from "../sim/holes";

/** Local practice is an explicit exception for ordinary rough, never an
 * override of the public routing or rating rules. Check the actual daily pin. */
export function localHoleEligibility(course: Course, holeIndex: number) {
  const view = courseForRoundSetup(course, "member", course.activePinRotation ?? "A");
  const hole = view.holes[holeIndex];
  const blockers: string[] = [];
  const advice: string[] = [];
  if (!hole?.tee || !hole.green) {
    return { canOpen: false, blockers: ["Place a tee and a flag."], advice, par: 0 };
  }
  // Legacy courses may predate placement checks. Ignore this hole’s own
  // markers while revalidating the active pin and tee against today's estate.
  const site = { ...course, holes: course.holes.filter((_, i) => i !== holeIndex) };
  for (const point of [hole.tee, hole.green]) {
    const issue = markerSiteIssue(site, point);
    if (issue) blockers.push(issue);
  }
  if (blockers.length) return { canOpen: false, blockers, advice, par: 0 };
  const score = scoreSelectedCourseHole(view, holeIndex)!;
  for (const issue of score.issues) {
    if (issue === ORDINARY_ROUGH_ADVICE) advice.push(issue);
    else blockers.push(issue);
  }
  if (!score.isValid && !score.issues.length) blockers.push("Repair the route before opening.");
  return { canOpen: score.isComplete && !blockers.length, blockers, advice, par: score.par };
}
