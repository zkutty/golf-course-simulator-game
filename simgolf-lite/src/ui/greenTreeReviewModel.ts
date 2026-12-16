import { isOwnedTile } from "../game/estate/estate";
import { naturalFeatureRemovalQuote } from "../game/models/plantRegistry";
import type { Course, Obstacle, Point } from "../game/models/types";
import { GREEN_TREE_REVIEW_RADIUS } from "../game/models/treeSiting";
export { GREEN_TREE_REVIEW_RADIUS };

export function nearbyGreenTrees(course: Course, pin: Point | null): Obstacle[] {
  if (!pin) return [];
  return course.obstacles.filter((obstacle) => obstacle.type === "tree"
    && Math.hypot(obstacle.x - pin.x, obstacle.y - pin.y) <= GREEN_TREE_REVIEW_RADIUS)
    .sort((a, b) => Math.hypot(a.x - pin.x, a.y - pin.y) - Math.hypot(b.x - pin.x, b.y - pin.y)
      || a.y - b.y || a.x - b.x);
}

export function greenTreeRemovalReview(course: Course, obstacle: Obstacle, cash: number, costMult = 1, protectedTrees = false) {
  const quote = naturalFeatureRemovalQuote({ theme: course.theme, obstacle, costMult });
  const blocked: "protected" | "unowned" | "funds" | null = protectedTrees ? "protected" : !isOwnedTile(course, obstacle.x, obstacle.y) ? "unowned"
    : quote.net > cash ? "funds" : null;
  return { quote, blocked };
}

/** Ephemeral presentation identity; never added to the course or save data. */
export interface GreenTreeHighlight extends Point {
  number: number;
}

export function resolveGreenTreeHighlight(course: Course, pin: Point | null, target: Point | null): GreenTreeHighlight | null {
  if (!target) return null;
  const index = nearbyGreenTrees(course, pin).findIndex((tree) => tree.x === target.x && tree.y === target.y);
  return index < 0 ? null : { x: target.x, y: target.y, number: index + 1 };
}
