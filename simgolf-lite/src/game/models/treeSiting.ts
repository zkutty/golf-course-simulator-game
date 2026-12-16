import type { Course, Point } from "./types";
import { resolveCourseSetup } from "./courseSetup";

/** Shared advisory range for the planting tool and the hole inspector. */
export const GREEN_TREE_REVIEW_RADIUS = 3.5;

export function nearbyPinForTree(course: Course, tree: Point) {
  let nearest: { pin: Point; holeNumber: number; yards: number } | undefined;
  let radius = GREEN_TREE_REVIEW_RADIUS;
  for (const [index, hole] of course.holes.entries()) {
    const { pin, tee } = resolveCourseSetup(hole, "member", course.activePinRotation ?? "A");
    if (!pin || !tee) continue;
    const distance = Math.hypot(tree.x - pin.x, tree.y - pin.y);
    if (distance > radius || (nearest && distance === radius)) continue;
    nearest = { pin, holeNumber: index + 1, yards: Math.round(distance * course.yardsPerTile) };
    radius = distance;
  }
  return nearest;
}
