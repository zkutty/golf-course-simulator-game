import { activeCourseLayout, layoutById } from "../models/courseLayouts";
import { resolveCourseSetup } from "../models/courseSetup";
import type { Golfer } from "../live/types";
import type { Course, Hole } from "../models/types";
import type { CompletedRound } from "../retention/types";

type ReviewCourse = Pick<Course, "tiles" | "elevations" | "obstacles">;
type HoleVisits = { visits: number; frustrated: number };

interface ReviewScope {
  readonly runSeed: number;
  readonly week: number;
  readonly courseId: string;
  readonly route: string;
  readonly geometry: ReviewCourse;
}

export interface PublicWeekReview {
  readonly scope: ReviewScope;
  readonly visits: Map<string, HoleVisits>;
  readonly rounds: Set<string>;
  stale: boolean;
}

export interface WeekCloseHoleReview {
  readonly scope: ReviewScope;
  readonly holeId: string;
  readonly visits: number;
  readonly frustrated: number;
}

/** A sight line to check while watching, never an inferred collision or complaint. */
export function directTreeYards(course: Course, hole: Hole): number | null {
  if (hole.waypoints?.length) return null;
  const { tee, pin, teeSet } = resolveCourseSetup(hole, "member", course.activePinRotation);
  if (!tee || !pin || teeSet !== "member") return null;
  const dx = pin.x - tee.x, dy = pin.y - tee.y;
  const length = Math.hypot(dx, dy);
  if (!length) return null;
  let nearest = Infinity;
  for (const tree of course.obstacles ?? []) {
    if (tree.type !== "tree") continue;
    const x = tree.x - tee.x, y = tree.y - tee.y;
    const along = (x * dx + y * dy) / length;
    // Only flag a trunk within half a tile of the open tee-to-pin segment.
    if (along > 0 && along < length && Math.abs(x * dy - y * dx) < length / 2) {
      nearest = Math.min(nearest, Math.hypot(x, y));
    }
  }
  return Number.isFinite(nearest) ? Math.round(nearest * (course.yardsPerTile ?? 10)) : null;
}

type WatchCandidate = Pick<Golfer, "courseId" | "currentHoleId" | "finished" | "segments" | "segIndex" | "holeIds">;

/** Joining at the cup can put the next hole on screen before the camera arrives.
 * Use the current itinerary, including the walk to this tee, before the first shot. */
export function approachingReviewedTee(golfer: WatchCandidate, courseId: string, holeId: string): boolean {
  if (golfer.finished || golfer.courseId !== courseId || golfer.currentHoleId !== holeId) return false;
  const current = golfer.segments[golfer.segIndex];
  if (!current || current.holeIndex < 0 || current.kind === "flight"
    || (current.holeId ?? golfer.holeIds?.[current.holeIndex]) !== holeId) return false;
  for (let i = golfer.segIndex - 1; i >= 0; i--) {
    const prior = golfer.segments[i];
    if (prior.holeIndex !== current.holeIndex) break;
    if (prior.kind === "flight") return false;
  }
  return true;
}

function routeIdentity(course: Course, courseId: string): string | null {
  const layout = layoutById(course, courseId);
  if (!layout || !layout.publishedHoleIds.length) return null;
  const holes = new Map(course.holes.map((hole) => [hole.id, hole]));
  return JSON.stringify(layout.publishedHoleIds.map((id) => {
    const hole = holes.get(id);
    return [id, hole?.tee, hole?.green, hole?.parMode, hole?.parManual, hole?.teeBoxes, hole?.pinPositions];
  }));
}

function matchesGeometry(scope: ReviewScope, course: Course): boolean {
  return scope.geometry.tiles === course.tiles
    && scope.geometry.elevations === course.elevations
    && scope.geometry.obstacles === course.obstacles
    && scope.route === routeIdentity(course, scope.courseId);
}

/** Read completed public play only. This transient tracker starts empty after load. */
export function recordPublicWeekReview(
  previous: PublicWeekReview | null,
  course: Course,
  runSeed: number,
  week: number,
  day: number,
  round: CompletedRound,
): PublicWeekReview | null {
  const layout = activeCourseLayout(course);
  const existing = previous?.scope.runSeed === runSeed && previous.scope.week === week ? previous : null;
  if (existing && (existing.scope.courseId !== layout.id || !matchesGeometry(existing.scope, course))) {
    existing.stale = true;
    return existing;
  }
  if (existing?.stale || round.tournamentId || round.courseId !== layout.id || !round.holeReactions?.length
    || round.holeIds?.length !== layout.publishedHoleIds.length
    || !round.holeIds.every((id, index) => id === layout.publishedHoleIds[index])) return existing;

  const route = existing?.scope.route ?? routeIdentity(course, layout.id);
  if (!route) return existing;
  const review = existing ?? {
    scope: { runSeed, week, courseId: layout.id, route, geometry: { tiles: course.tiles, elevations: course.elevations, obstacles: course.obstacles } },
    visits: new Map<string, HoleVisits>(),
    rounds: new Set<string>(),
    stale: false,
  };
  const roundId = `${day}:${round.golferId}`;
  if (review.rounds.has(roundId)) return review;
  review.rounds.add(roundId);
  const known = new Set(round.holeIds);
  for (const reaction of round.holeReactions) {
    if (!known.delete(reaction.holeId)) continue;
    const counts = review.visits.get(reaction.holeId) ?? { visits: 0, frustrated: 0 };
    counts.visits++;
    if (reaction.outcome === "frustrated" || reaction.outcome === "unfair") counts.frustrated++;
    review.visits.set(reaction.holeId, counts);
  }
  return review;
}

/** Five rated visits, with at least three and one third frustrated or unfair. */
export function selectWeekCloseHoleReview(review: PublicWeekReview | null, course: Course, runSeed: number, week: number): WeekCloseHoleReview | null {
  if (!review || review.stale || review.scope.runSeed !== runSeed || review.scope.week !== week
    || review.scope.courseId !== activeCourseLayout(course).id || !matchesGeometry(review.scope, course)) return null;
  const eligible = [...review.visits.entries()]
    .filter(([, { visits, frustrated }]) => visits >= 5 && frustrated >= 3 && frustrated * 3 >= visits)
    .sort(([aId, a], [bId, b]) => b.frustrated / b.visits - a.frustrated / a.visits || b.frustrated - a.frustrated || aId.localeCompare(bId));
  const first = eligible[0];
  return first ? { scope: review.scope, holeId: first[0], ...first[1] } : null;
}

export function weekCloseReviewTarget(review: WeekCloseHoleReview, course: Course, runSeed: number, week: number) {
  if (review.scope.runSeed !== runSeed || review.scope.week !== week || !matchesGeometry(review.scope, course)) return null;
  const layout = layoutById(course, review.scope.courseId);
  const holeNumber = (layout?.publishedHoleIds.indexOf(review.holeId) ?? -1) + 1;
  const holeIndex = course.holes.findIndex((hole) => hole.id === review.holeId && hole.tee && hole.green);
  return layout && holeNumber > 0 && holeIndex >= 0 ? { courseId: layout.id, holeIndex, holeNumber } : null;
}
