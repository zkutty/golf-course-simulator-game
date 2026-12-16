import type { Course, World } from "../models/types";
import { activeCourseLayout, courseForLayout } from "../models/courseLayouts";
import { qualifyingCourseRating } from "../sim/courseRating";
import { scoreCourseHoles } from "../sim/holes";
import { acceptsPublicStarts } from "../sim/isCoursePlayable";
import { conditionMet } from "./evaluate";
import type { ConditionProgress, GoalDefinition } from "../models/objectives";

/** Read-only figures for the panel. Never settles goals or advances time. */
export function currentObjectiveFigures(course: Course, world: World, threeHolePreview: boolean) {
  const layout = activeCourseLayout(course);
  const route = courseForLayout(course, layout.id);
  const valid = (view: Course) => scoreCourseHoles(view, "overview").holes.filter((h) => h.isComplete && h.isValid).length;
  return {
    routeName: layout.name,
    routeHoles: valid(route),
    roundLength: layout.roundLength,
    active: layout.state === "open",
    publicOpen: acceptsPublicStarts(route, layout, threeHolePreview),
    required: threeHolePreview ? 3 : 9,
    values: {
      holesBuilt: valid(course),
      courseRating: qualifyingCourseRating(course),
      cash: world.cash,
      reputation: world.reputation,
      condition: course.condition * 100,
    },
  };
}
export type ObjectiveFigures = ReturnType<typeof currentObjectiveFigures>;

export function projectCondition(condition: ConditionProgress, figures?: ObjectiveFigures) {
  const value = figures && Object.hasOwn(figures.values, condition.metric)
    ? figures.values[condition.metric as keyof ObjectiveFigures["values"]]
    : undefined;
  if (value === undefined) return { condition, live: false, unavailable: false };
  return {
    condition: { ...condition, value: value ?? 0, met: value !== null && conditionMet(condition, value) },
    live: true,
    unavailable: value === null,
  };
}

/** Refresh saved Challenge labels without changing saved goals or campaign copy. */
export function challengeCopy(goal: GoalDefinition): GoalDefinition {
  if (goal.id === "open-the-course" && goal.conditions[0]?.metric === "holesBuilt" && goal.conditions[0].target === 9)
    return { ...goal, labelKey: "objectives.expand" };
  if (goal.id === "build-a-bankroll" && goal.conditions[0]?.metric === "cash" && goal.conditions[0].target === 75_000)
    return { ...goal, labelKey: "objectives.reserve", descriptionKey: "objectives.reserveHelp" };
  return goal;
}
