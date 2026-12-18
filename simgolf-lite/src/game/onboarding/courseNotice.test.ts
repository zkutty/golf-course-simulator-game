import { describe, expect, it } from "vitest";
import type { Course } from "../models/types";
import { constructionMilestone, courseNotice, pendingCourseMilestone } from "./courseNotice";

describe("course notice order", () => {
  const crowded = {
    blocked: false, inspecting: false, milestone: 9 as const, achievement: true, teeOffer: true, placingMarker: false, advisor: "ordinary" as const,
  };

  it("first acknowledges the ninth hole, then releases the existing optional notices", () => {
    expect(courseNotice(crowded)).toBe("milestone");
    expect(courseNotice({ ...crowded, milestone: undefined })).toBe("achievement");
    expect(courseNotice({ ...crowded, milestone: undefined, achievement: false })).toBe("tee");
    expect(courseNotice({ ...crowded, milestone: undefined, achievement: false, teeOffer: false })).toBe("advisor");
  });

  it("holds the optional tee offer through marker placement without hiding milestones", () => {
    const afterMilestone = { ...crowded, milestone: undefined, achievement: false };
    expect(courseNotice({ ...crowded, placingMarker: true })).toBe("milestone");
    expect(courseNotice({ ...afterMilestone, placingMarker: true })).toBeNull();
    expect(courseNotice({ ...afterMilestone, placingMarker: true, advisor: "warning" })).toBe("advisor");
    expect(courseNotice(afterMilestone)).toBe("tee");
  });

  it("gives a blocking surface precedence and keeps warnings available during inspection", () => {
    expect(courseNotice({ ...crowded, blocked: true, advisor: "warning" })).toBeNull();
    expect(courseNotice({ ...crowded, inspecting: true })).toBeNull();
    expect(courseNotice({ ...crowded, inspecting: true, advisor: "warning" })).toBe("advisor");
  });

  it("combines both milestone sources and ignores the delayed duplicate once acknowledged", () => {
    expect(pendingCourseMilestone([9], true, false)).toBe(9);
    expect(pendingCourseMilestone([], true, false)).toBe(9);
    expect(pendingCourseMilestone([9], false, false)).toBe(9);
    expect(pendingCourseMilestone([9], true, true)).toBeUndefined();
    expect(pendingCourseMilestone([3, 6], false, false)).toBe(3);
  });
});

function property(count: number): Course {
  const width = 60, height = 40;
  const tiles: Course["tiles"] = Array(width * height).fill("fairway");
  const holes = Array.from({ length: count }, (_, i) => {
    const y = 2 + 4 * i;
    tiles[y * width + 4] = "tee";
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) tiles[(y + dy) * width + 30 + dx] = "green";
    return { id: String(i), tee: { x: 4, y }, green: { x: 30, y }, parMode: "AUTO" as const };
  });
  return { width, height, name: "Meadows", holes, tiles, elevations: tiles.map(() => 0),
    condition: 1, yardsPerTile: 10, baseGreenFee: 60, buildings: [], obstacles: [] };
}

it("recognizes newly playable holes six through nine once and defers to a club story", () => {
  for (const count of [6, 7, 8, 9] as const) {
    const before = property(count - 1), after = property(count);
    expect(constructionMilestone(before, after, 0)?.milestone).toBe(count);
    expect(constructionMilestone(before, after, count)?.milestone ?? null).toBeNull();
    expect(constructionMilestone(after, { ...after }, 0)?.milestone ?? null).toBeNull();
    const context = { milestone: count, inspecting: false, achievement: true, teeOffer: true, placingMarker: false, advisor: null };
    expect(courseNotice({ ...context, blocked: true })).toBeNull();
    expect(courseNotice({ ...context, blocked: false })).toBe("milestone");
  }
  expect(pendingCourseMilestone([6, 7, 8, 9], true, false)).toBe(9);
});
