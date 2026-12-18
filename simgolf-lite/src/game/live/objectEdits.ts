import { buildingTiles } from "../models/buildings";
import { blockingDecorationSet, bridgeTileSet } from "../models/decorations";
import type { Course, Point } from "../models/types";
import type { Golfer, Segment } from "./types";

function difference<T>(a: readonly T[], b: readonly T[]) {
  const retained = new Set(b);
  return a.filter(item => !retained.has(item));
}

/** A corner of the axis-aligned bounds can lie many tiles from a shot.
 * Also bound the path across its direction of travel. Linear projection
 * encloses every line between samples, including the full curve envelope. */
function touchesFlight(segment: Segment, changed: Point[]) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  const nx = segment.from.y - segment.to.y, ny = segment.to.x - segment.from.x;
  // A square margin of m tiles projects to m * (|nx| + |ny|).
  const scale = Math.abs(nx) + Math.abs(ny);
  let low = Infinity, high = -Infinity;
  function include({ x, y }: Point, margin = 0) {
    left = Math.min(left, x - margin);
    right = Math.max(right, x + margin);
    top = Math.min(top, y - margin);
    bottom = Math.max(bottom, y + margin);
    const across = nx * x + ny * y;
    low = Math.min(low, across - scale * margin);
    high = Math.max(high, across + scale * margin);
  }
  include(segment.from);
  include(segment.to);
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
  return changed.some(p => p.x >= left - 2 && p.x <= right + 2 && p.y >= top - 2 && p.y <= bottom + 2
    && nx * p.x + ny * p.y >= low - 2 * scale && nx * p.x + ny * p.y <= high + 2 * scale);
}

/** Object-only edits select complete affected parties, or independent golfers.
 * null requires a full rebuild because the edit cannot be checked locally.
 * Always discard cached routes separately so new arrivals see current objects. */
export function affectedItineraries(before: Course, course: Course, golfers: readonly Golfer[]): ReadonlySet<number> | null {
  if (before.tiles !== course.tiles || before.holes !== course.holes || before.width !== course.width
    || before.height !== course.height || before.yardsPerTile !== course.yardsPerTile || before.estate !== course.estate
    || before.greenSurface !== course.greenSurface
    || (before.activePinRotation ?? "A") !== (course.activePinRotation ?? "A")) return null;
  const changed: Point[] = before.obstacles === course.obstacles ? []
    : difference(before.obstacles, course.obstacles).concat(difference(course.obstacles, before.obstacles));
  if (before.elevations !== course.elevations) {
    if (before.buildings === course.buildings || before.elevations.length !== course.elevations.length) return null;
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
  const affected = new Set<number>();
  const groups = new Set<string>();
  for (const g of golfers) {
    if (g.finished) continue;
    for (let i = g.segIndex; i < g.segments.length; i++) {
      const s = g.segments[i];
      // The engine has already struck the ball at segIndex. Mutating its
      // flight would replay contact and invalidate the watching cursor.
      if (s.kind === "flight" && i > g.segIndex && changed.length && touchesFlight(s, changed)) { affected.add(g.id); break; }
      const sale = s.concession;
      if (sale && !g.purchasedSegmentIndexes.includes(i) && removed.some(b =>
        b.x === sale.buildingX && b.y === sale.buildingY && b.type === sale.buildingType)) { affected.add(g.id); break; }
      if (s.kind === "walk" && added.length) {
        const from = i === g.segIndex ? g.pos : s.from;
        if (added.some(p => p.x >= Math.min(from.x, s.to.x) - .5 && p.x <= Math.max(from.x, s.to.x) + .5
          && p.y >= Math.min(from.y, s.to.y) - .5 && p.y <= Math.max(from.y, s.to.y) + .5)) { affected.add(g.id); break; }
      }
    }
    if (affected.has(g.id) && g.groupId) groups.add(g.groupId);
  }
  // Turn reservations belong to the entire party. Never restage just one
  // member against a companion's already-staged itinerary.
  for (const g of golfers) if (!g.finished && g.groupId && groups.has(g.groupId)) affected.add(g.id);
  return affected;
}

export function preservesItineraries(before: Course, course: Course, golfers: readonly Golfer[]): boolean {
  return affectedItineraries(before, course, golfers)?.size === 0;
}
