import { buildingTiles } from "../models/buildings";
import { blockingDecorationSet, bridgeTileSet } from "../models/decorations";
import type { Course, Point } from "../models/types";
import type { Golfer, Segment } from "./types";

function difference<T>(a: readonly T[], b: readonly T[]) {
  const retained = new Set(b);
  return a.filter(item => !retained.has(item));
}

/** Compare against the complete retained curve and roll, not just the
 * tee-to-pin chord. A conservative box may cause extra replanning. */
function touchesFlight(segment: Segment, changed: Point[]) {
  let left = Math.min(segment.from.x, segment.to.x), right = Math.max(segment.from.x, segment.to.x);
  let top = Math.min(segment.from.y, segment.to.y), bottom = Math.max(segment.from.y, segment.to.y);
  function include(p: Point, margin = 0) {
    left = Math.min(left, p.x - margin);
    right = Math.max(right, p.x + margin);
    top = Math.min(top, p.y - margin);
    bottom = Math.max(bottom, p.y + margin);
  }
  const motion = segment.motion;
  const geometry = motion?.flight?.geometry;
  if (geometry) {
    const margin = Math.abs(geometry.curve?.lateralOffsetTiles ?? 0);
    include(geometry.from, margin);
    include(geometry.to, margin);
  }
  if (segment.landing) include(segment.landing);
  for (const p of segment.rollPath ?? []) include(p);
  for (const sample of motion?.postCollisionPath ?? []) include(sample.point);
  for (const sample of motion?.groundPath ?? []) include(sample.point);
  // Include canopy radius, adjacent joined beds and slope interpolation.
  return changed.some(p => p.x >= left - 2 && p.x <= right + 2 && p.y >= top - 2 && p.y <= bottom + 2);
}

/** Object-only edits leave committed rounds intact unless a remaining
 * flight, walk or purchase could depend on a changed site. Always discard
 * cached routes separately so new arrivals see the current obstacles. */
export function preservesItineraries(before: Course, course: Course, golfers: readonly Golfer[]): boolean {
  if (before.tiles !== course.tiles || before.holes !== course.holes || before.width !== course.width
    || before.height !== course.height || (before.activePinRotation ?? "A") !== (course.activePinRotation ?? "A")) return false;
  const changed: Point[] = before.obstacles === course.obstacles ? []
    : difference(before.obstacles, course.obstacles).concat(difference(course.obstacles, before.obstacles));
  if (before.elevations !== course.elevations) {
    if (before.buildings === course.buildings || before.elevations.length !== course.elevations.length) return false;
    for (let i = 0; i < course.elevations.length; i++) {
      if (before.elevations[i] !== course.elevations[i]) changed.push({ x: i % course.width, y: Math.floor(i / course.width) });
    }
  }
  const added = difference(course.buildings, before.buildings).flatMap(buildingTiles);
  const removed = difference(before.buildings, course.buildings);
  if (before.decorations !== course.decorations) {
    const oldBlocks = blockingDecorationSet(before), decks = bridgeTileSet(course);
    for (const cell of blockingDecorationSet(course)) {
      if (!oldBlocks.has(cell)) added.push({ x: cell % course.width, y: Math.floor(cell / course.width) });
    }
    for (const cell of bridgeTileSet(before)) {
      if (!decks.has(cell)) added.push({ x: cell % course.width, y: Math.floor(cell / course.width) });
    }
  }
  for (const g of golfers) {
    if (g.finished) continue;
    for (let i = g.segIndex; i < g.segments.length; i++) {
      const s = g.segments[i];
      // The engine has already struck the ball at segIndex. Mutating its
      // flight would replay contact and invalidate the watching cursor.
      if (s.kind === "flight" && i > g.segIndex && changed.length && touchesFlight(s, changed)) return false;
      const sale = s.concession;
      if (sale && !g.purchasedSegmentIndexes.includes(i) && removed.some(b =>
        b.x === sale.buildingX && b.y === sale.buildingY && b.type === sale.buildingType)) return false;
      if (s.kind === "walk" && added.length) {
        const from = i === g.segIndex ? g.pos : s.from;
        if (added.some(p => p.x >= Math.min(from.x, s.to.x) - .5 && p.x <= Math.max(from.x, s.to.x) + .5
          && p.y >= Math.min(from.y, s.to.y) - .5 && p.y <= Math.max(from.y, s.to.y) + .5)) return false;
      }
    }
  }
  return true;
}
