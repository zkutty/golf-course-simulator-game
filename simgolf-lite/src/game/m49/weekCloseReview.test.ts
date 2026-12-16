import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE } from "../models/defaults";
import type { Course } from "../models/types";
import type { CompletedRound } from "../retention/types";
import { approachingReviewedTee, directTreeYards, recordPublicWeekReview, selectWeekCloseHoleReview, weekCloseReviewTarget, type PublicWeekReview } from "./weekCloseReview";

const fixture: Course = {
  ...DEFAULT_COURSE,
  activeCourseId: "front",
  holes: [0, 1, 2].map((i) => ({ ...DEFAULT_COURSE.holes[0], id: `hole-${i}`, tee: { x: i, y: 2 }, green: { x: i, y: 15 } })),
  layouts: [
    { id: "front", name: "Front", state: "open", draftHoleIds: ["hole-0", "hole-1"], publishedHoleIds: ["hole-0", "hole-1"], greenFee: 42, roundLength: 9 },
    { id: "back", name: "Back", state: "open", draftHoleIds: ["hole-2"], publishedHoleIds: ["hole-2"], greenFee: 42, roundLength: 9 },
  ],
};

function completed(id: number, outcome: "frustrated" | "unfair" | "pleased" = "frustrated"): CompletedRound {
  return {
    golferId: id, golferName: "Public golfer", archetype: "casual", score: 9, scoreToPar: 1, holePar: [4, 4], holeStrokes: [5, 4],
    mood: .18, courseId: "front", holeIds: ["hole-0", "hole-1"],
    holeReactions: [
      { version: 1, holeId: "hole-0", expectedScore: 4, actualScore: 5, satisfaction: 20, outcome, thought: "", facts: [{ code: "context", detail: id % 2 ? "pace" : "price" }] },
      { version: 1, holeId: "hole-1", expectedScore: 4, actualScore: 4, satisfaction: 80, outcome: "pleased", thought: "", facts: [] },
    ],
  };
}

function sample() {
  let review: PublicWeekReview | null = null;
  for (let id = 1; id <= 5; id++) {
    review = recordPublicWeekReview(review, fixture, 1, 2, id, completed(id, id <= 3 ? "frustrated" : "pleased"));
  }
  return review;
}

describe("closed public week drill-down", () => {
  it("counts exact rated visits from the matching public route and keeps mixed causes out of the recommendation", () => {
    const review = sample();
    const result = selectWeekCloseHoleReview(review, fixture, 1, 2)!;
    expect(result).toMatchObject({ holeId: "hole-0", visits: 5, frustrated: 3 });
    expect(result).not.toHaveProperty("cause");
    expect(weekCloseReviewTarget(result, fixture, 1, 2)).toEqual({ courseId: "front", holeNumber: 1, holeIndex: 0 });
    expect(weekCloseReviewTarget(result, { ...fixture, activeCourseId: "back" }, 1, 2)).toEqual({ courseId: "front", holeNumber: 1, holeIndex: 0 });
    expect(recordPublicWeekReview(review, fixture, 1, 2, 1, completed(1))).toBe(review);
    expect(selectWeekCloseHoleReview(review, fixture, 1, 2)).toMatchObject({ visits: 5, frustrated: 3 });
  });

  it("withholds a drill-down with sparse, stale, private, tournament, or changed-route evidence", () => {
    const sparse = recordPublicWeekReview(null, fixture, 1, 2, 1, completed(1, "unfair"));
    expect(selectWeekCloseHoleReview(sparse, fixture, 1, 2)).toBeNull();
    expect(recordPublicWeekReview(null, fixture, 1, 2, 1, { ...completed(1), courseId: undefined })).toBeNull();
    expect(recordPublicWeekReview(null, fixture, 1, 2, 1, { ...completed(1), tournamentId: "cup" })).toBeNull();
    expect(recordPublicWeekReview(null, fixture, 1, 2, 1, { ...completed(1), courseId: "back" })).toBeNull();

    const review = sample();
    expect(selectWeekCloseHoleReview(review, fixture, 1, 3)).toBeNull();
    expect(selectWeekCloseHoleReview(review, fixture, 2, 2)).toBeNull();
    const changed = { ...fixture, layouts: fixture.layouts!.map((layout) => ({ ...layout, publishedHoleIds: [...layout.publishedHoleIds].reverse() })) };
    expect(selectWeekCloseHoleReview(review, changed, 1, 2)).toBeNull();
    expect(weekCloseReviewTarget(selectWeekCloseHoleReview(review, fixture, 1, 2)!, changed, 1, 2)).toBeNull();
    const edited = { ...fixture, tiles: [...fixture.tiles] };
    expect(selectWeekCloseHoleReview(review, edited, 1, 2)).toBeNull();
    const mixedRevision = recordPublicWeekReview(review, edited, 1, 2, 6, completed(6));
    expect(selectWeekCloseHoleReview(mixedRevision, fixture, 1, 2)).toBeNull();
  });
});

describe("guest review sight line", () => {
  const hole = { ...fixture.holes[1], tee: { x: 102, y: 73 }, green: { x: 102, y: 56 } };
  const tree = { x: 102, y: 69, type: "tree" as const };
  const course = { ...fixture, yardsPerTile: 10, obstacles: [{ ...tree, y: 61 }, tree] };

  it("locates the nearest tree on the replayed Hole 2 and respects scale and pin rotation", () => {
    expect(directTreeYards(course, hole)).toBe(40);
    expect(directTreeYards({ ...course, yardsPerTile: 8 }, hole)).toBe(32);
    const rotated = { ...course, activePinRotation: "B" as const };
    expect(directTreeYards(rotated, hole)).toBe(40);
    expect(directTreeYards(rotated, { ...hole, pinPositions: { B: { x: 119, y: 56 } } })).toBeNull();
    expect(directTreeYards({ ...course, obstacles: [{ ...tree, x: 106 }] },
      { ...hole, green: { x: 119, y: 56 } })).toBe(57);
  });

  it("omits bushes, offline trees, extended lines, doglegs and missing markers", () => {
    expect(directTreeYards({ ...course, obstacles: [
      { ...tree, type: "bush" }, { ...tree, x: 103 }, { ...tree, y: 74 }, { ...tree, y: 55 },
    ] }, hole)).toBeNull();
    expect(directTreeYards(course, { ...hole, waypoints: [{ x: 96, y: 66 }] })).toBeNull();
    expect(directTreeYards(course, { ...hole, tee: null })).toBeNull();
    expect(directTreeYards(course, { ...hole, green: null })).toBeNull();
  });
});

it("joins a reviewed tee before the drive, even if the prior golfer is still listed on that hole", () => {
  const point = { x: 1, y: 1 };
  const leg = (holeIndex: number, kind: "walk" | "pause" | "flight") =>
    ({ holeIndex, kind, from: point, to: point, dur: 1 });
  const golfer = {
    courseId: "front", currentHoleId: "second", finished: false, holeIds: ["first", "second", "third"],
    segments: [leg(0, "flight"), leg(1, "walk"), leg(1, "pause"), leg(1, "flight"),
      leg(1, "walk"), leg(1, "pause"), leg(2, "walk"), leg(-1, "walk")],
  };
  const at = (segIndex: number) => approachingReviewedTee({ ...golfer, segIndex }, "front", "second");
  expect(golfer.segments.map((_, i) => at(i))).toEqual([false, true, true, false, false, false, false, false]);
  expect(approachingReviewedTee({ ...golfer, segIndex: 1 }, "back", "second")).toBe(false);
  expect(approachingReviewedTee({ ...golfer, segIndex: 1, finished: true }, "front", "second")).toBe(false);
  expect(at(golfer.segments.length)).toBe(false);
});
