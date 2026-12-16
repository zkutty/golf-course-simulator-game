import { describe, expect, it } from "vitest";
import { courseNotice, pendingCourseMilestone } from "./courseNotice";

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
