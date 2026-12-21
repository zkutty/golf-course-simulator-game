import { describe, expect, it } from "vitest";
import { staffFromLevel } from "../live/pace";
import { DEFAULT_WORLD } from "../models/defaults";
import { createM26MultiCourseReferenceCourse } from "../testing/referenceCourse";
import { applyStaffCommand } from "./livingClub";
import { staffUpgradePrice, upgradeStaffLevel } from "./staffUpgrade";

const course = createM26MultiCourseReferenceCourse();
const club = { ...DEFAULT_WORLD, cash: 10_000, staffLevel: 1, reputation: 55,
  staffRoster: staffFromLevel(1, course.activeCourseId) };

describe("staff level purchases", () => {
  it("preserves the original price and default upgrade on a legacy save", () => {
    expect(staffUpgradePrice(club)).toBe(5000);
    const upgraded = upgradeStaffLevel({ ...club, staffRoster: undefined }, course, 5000);
    expect(upgraded.cash).toBe(5000);
    expect(upgraded.staffRoster).toEqual(staffFromLevel(2, course.activeCourseId));
    expect(staffUpgradePrice(upgraded)).toBe(7500);
  });

  it("retains a named attendant's pay, training, shift and course on the next upgrade", () => {
    const other = course.layouts!.find(layout => layout.id !== course.activeCourseId)!.id;
    const hired = applyStaffCommand(club, { type: "hire", role: "cart_attendant", courseId: other }).world;
    const staff = { ...hired.staffRoster![1], shiftStart: 270, weeklyWage: 470, proficiency: 95 };
    const before = { ...hired, staffRoster: [hired.staffRoster![0], staff] };
    const upgraded = upgradeStaffLevel(before, course, 7500);
    expect(upgraded.staffRoster?.[1]).toEqual(staff);
    expect(upgraded.staffRoster?.[2]).toMatchObject({ role: "pro_shop", courseId: course.activeCourseId });
    expect(upgraded.cash).toBe(1600);
    expect(before.cash).toBe(9100);
    expect(staffUpgradePrice(upgraded)).toBeNull();
  });

  it("fills an earlier missing role without replacing a custom hire or reusing an old quote", () => {
    const other = applyStaffCommand(club, { type: "hire", role: "marshal", courseId: course.activeCourseId }).world;
    const upgraded = upgradeStaffLevel(other, course, 7500);
    expect(upgraded.staffRoster?.map(staff => staff.role)).toEqual(["groundskeeper", "marshal", "cart_attendant"]);
    expect(upgradeStaffLevel(other, course, 5000)).toBe(other);
    for (const patch of [{ cash: 7499 }, { isBankrupt: true }, { reputation: 40 }]) {
      const before = { ...other, ...patch };
      expect(upgradeStaffLevel(before, course, 7500)).toBe(before);
    }
  });
});
