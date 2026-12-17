import type { Course } from "../models/types";

// The shot planner reads hazards, plants and elevations. It never reads
// furniture or deck routes. Keep those edits out of the expensive shot view,
// while walking, placement and site checks always use the current course.
// One view per immutable terrain array avoids retaining a chain of edits.
const views = new WeakMap<Course["tiles"], Course>();

export function editorShotView(course: Course): Course {
  const previous = views.get(course.tiles);
  const view = { ...course };
  delete view.decorations;
  const keys = Object.keys(view) as (keyof Course)[];
  if (previous && Object.keys(previous).length === keys.length
    && keys.every(key => Object.hasOwn(previous, key) && Object.is(previous[key], view[key]))) {
    return previous;
  }
  views.set(course.tiles, view);
  return view;
}
