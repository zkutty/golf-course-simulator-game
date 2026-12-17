import { holeForCourseSetup, samePoint } from "../models/courseSetup";
import type { Course, Hole, PinRotation, TeeSet } from "../models/types";

// The shot solver reads obstacles. The whole-course minimap only plots land and markers.
// Walking, placement and site checks use the live course.
// One view per immutable terrain array avoids retaining a chain of edits.
const shotViews = new WeakMap<Course["tiles"], Course>();
const mapViews = new WeakMap<Course["tiles"], Course>();
const noObstacles: Course["obstacles"] = [];
const noBuildings: Course["buildings"] = [];

export function editorShotView(course: Course): Course {
  return stableView(shotViews, course);
}

export function editorMinimapView(course: Course): Course {
  return stableView(mapViews, { ...course, obstacles: noObstacles });
}

function stableView(views: WeakMap<Course["tiles"], Course>, course: Course): Course {
  const previous = views.get(course.tiles);
  const view = { ...course, buildings: noBuildings };
  delete view.decorations;
  const keys = Object.keys(view) as (keyof Course)[];
  if (previous && Object.keys(previous).length === keys.length
    && keys.every(key => Object.hasOwn(previous, key) && Object.is(previous[key], view[key]))) {
    return previous;
  }
  views.set(course.tiles, view);
  return view;
}

const holeSetups = new WeakMap<Hole, Map<string, Hole>>();

export function editorShotSetupView(course: Course, teeSet: TeeSet, pinRotation: PinRotation): Course {
  const key = `${teeSet}:${pinRotation}`;
  const holes = course.holes.map((hole) => {
    let setups = holeSetups.get(hole);
    if (!setups) holeSetups.set(hole, setups = new Map());
    const existing = setups.get(key);
    if (existing) return existing;
    const setup = holeForCourseSetup(hole, teeSet, pinRotation);
    const unchanged = (hole.tee === setup.tee || samePoint(hole.tee, setup.tee))
      && (hole.green === setup.green || samePoint(hole.green, setup.green))
      && hole.parMode === setup.parMode && hole.parManual === setup.parManual;
    const result = unchanged ? hole : setup;
    setups.set(key, result);
    return result;
  });
  return holes.every((hole, index) => hole === course.holes[index]) ? course : { ...course, holes };
}
