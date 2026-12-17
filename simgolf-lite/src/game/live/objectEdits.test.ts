import { describe, expect, it } from "vitest";
import { DEFAULT_STATE } from "../gameState";
import type { Course } from "../models/types";
import { preservesItineraries } from "./objectEdits";
import type { Golfer, Segment } from "./types";

const course: Course = {
  ...DEFAULT_STATE.course, width: 32, height: 32, tiles: Array(1024).fill("rough"),
  elevations: Array(1024).fill(0), obstacles: [], buildings: [], decorations: [],
};
const flight: Segment = { kind: "flight", from: { x: 1, y: 4 }, to: { x: 11, y: 4 }, dur: 1, holeIndex: 0 };
const walk: Segment = { ...flight, kind: "walk" };
const golfer = (...segments: Segment[]) => ({
  pos: { x: 3, y: 4 }, segments, segIndex: 0, segElapsed: .2, purchasedSegmentIndexes: [],
} as unknown as Golfer);
const planted = (x: number, y: number): Course => ({ ...course, obstacles: [{ type: "tree", x, y }] });
const shop = { type: "snack_bar" as const, x: 5, y: 3 };
const built = { ...course, buildings: [shop] };

describe("object edits during live golf", () => {
  it("keeps a struck shot and distant future shots intact across both directions of a group edit", () => {
    const golfers = [golfer(flight), golfer(walk, { ...flight, from: { x: 20, y: 9 }, to: { x: 29, y: 9 } })];
    const next = { ...planted(6, 4), buildings: [{ ...shop, x: 24 }] };
    expect(preservesItineraries(course, next, golfers)).toBe(true);
    expect(preservesItineraries(next, course, golfers)).toBe(true);
    expect(golfers[0].segments[0]).toBe(flight);
  });

  it("checks every upcoming stroke including the curve, roll and removed trees", () => {
    const shot = { ...flight, rollPath: [{ x: 15, y: 4 }] };
    const players = [golfer(walk, shot)];
    expect(preservesItineraries(course, planted(15, 4), players)).toBe(false);
    expect(preservesItineraries(planted(7, 5), course, players)).toBe(false);
    expect(preservesItineraries(course, planted(6, 10), players)).toBe(true);
    const motion = { flight: { geometry: { from: shot.from, to: shot.to, curve: { lateralOffsetTiles: -5 } } } } as Segment["motion"];
    expect(preservesItineraries(course, planted(6, 10), [golfer(walk, { ...shot, motion })])).toBe(false);
    players[0].finished = true;
    expect(preservesItineraries(course, planted(15, 4), players)).toBe(true);
  });

  it("rejects newly blocked walks and lost decks, but allows passable benches", () => {
    const players = [golfer(flight, walk)];
    const decor = { x: 5, y: 4, rotation: 0 as const };
    expect(preservesItineraries(course, built, players)).toBe(false);
    expect(preservesItineraries(course, { ...course, decorations: [{ ...decor, kind: "bench" }] }, players)).toBe(true);
    expect(preservesItineraries(course, { ...course, decorations: [{ ...decor, kind: "fence" }] }, players)).toBe(false);
    expect(preservesItineraries({ ...course, decorations: [{ ...decor, kind: "bridge" }] }, course, players)).toBe(false);
  });

  it("does not leave a pending purchase at a demolished shop or undo a paid sale", () => {
    const player = golfer({ ...walk, kind: "pause", concession: {
      buildingType: "snack_bar", buildingX: shop.x, buildingY: shop.y, amount: 4, item: "Tea",
    } });
    expect(preservesItineraries(built, course, [player])).toBe(false);
    player.purchasedSegmentIndexes.push(0);
    expect(preservesItineraries(built, course, [player])).toBe(true);
  });

  it("checks actual grade changes and falls back for non-object edits", () => {
    const players = [golfer(walk, flight)];
    const graded = { ...built, elevations: [...course.elevations], buildings: [{ ...shop, x: 26 }] };
    graded.elevations[26] = 3;
    expect(preservesItineraries(course, graded, players)).toBe(true);
    graded.elevations[4 * course.width + 6] = 2;
    expect(preservesItineraries(course, graded, players)).toBe(false);
    for (const edit of [{ holes: [] }, { tiles: [...course.tiles] }, { activePinRotation: "B" as const },
      { elevations: [...course.elevations] }, { width: 31 }]) {
      expect(preservesItineraries(course, { ...course, ...edit }, players)).toBe(false);
    }
  });
});
