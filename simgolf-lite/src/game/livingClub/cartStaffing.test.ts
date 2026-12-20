import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import { hasOnDutyStaff, staffFromLevel } from "../live/pace";
import { applyStaffCommand } from "./livingClub";
import { hasCartVacancy } from "./staffTerms";

const courseId = "course-primary";
const club = { ...DEFAULT_WORLD, reputation: 25, cash: 2_000, staffLevel: 1, staffRoster: staffFromLevel(1, courseId) };
const hire = { type: "hire", role: "cart_attendant", courseId } as const;

describe("named beverage cart hire", () => {
  it("keeps the existing crew, charges once and covers only the assigned course", () => {
    const result = applyStaffCommand(club, hire);
    expect(result.ok).toBe(true);
    expect(result.world).toMatchObject({ cash: 1_100, staffLevel: 2 });
    expect(result.world.staffRoster?.[0].id).toBe(club.staffRoster[0].id);
    expect(result.world.staffRoster?.[1]).toMatchObject({ courseId, role: hire.role, weeklyWage: 420 });
    expect(hasOnDutyStaff(result.world, hire.role, courseId, 106)).toBe(true);
    expect(hasOnDutyStaff(result.world, hire.role, "west", 106)).toBe(false);
    const expanded = { ...result.world, reputation: 65 };
    expect(hasCartVacancy(expanded, "west")).toBe(true);
    expect(applyStaffCommand(expanded, hire)).toEqual({ ok: false, reason: "cartFilled", world: expanded });
  });

  it("does not sell a duplicate to cover an off shift or shared assignment", () => {
    const world = applyStaffCommand(club, hire).world;
    for (const assigned of [courseId, undefined]) {
      const roster = [club.staffRoster[0], { ...world.staffRoster![1], shiftStart: 300, courseId: assigned }];
      const later = { ...world, staffRoster: roster, reputation: 85 };
      expect(hasOnDutyStaff(later, hire.role, courseId, 106)).toBe(false);
      expect(hasCartVacancy(later, courseId)).toBe(false);
      expect(applyStaffCommand(later, hire).world).toBe(later);
    }
  });

  it("declines a locked, full, bankrupt or incomplete roster and enforces the cash boundary", () => {
    for (const patch of [{ reputation: 24 }, { staffLevel: 2, staffRoster: staffFromLevel(2, "west") },
      { isBankrupt: true }, { staffRoster: undefined }]) {
      const world = { ...club, ...patch };
      expect(hasCartVacancy(world, courseId)).toBe(false);
      expect(applyStaffCommand(world, hire).world).toBe(world);
    }
    expect(applyStaffCommand({ ...club, cash: 899.99 }, hire)).toMatchObject({ ok: false, reason: "cash" });
    expect(applyStaffCommand({ ...club, cash: 900 }, hire).world.cash).toBe(0);
  });

  it("does not turn dismissal and rehiring into a refund", () => {
    const first = applyStaffCommand(club, hire).world;
    const ex = first.staffRoster![1].id;
    const after = applyStaffCommand(first, { type: "dismiss", staffId: ex }).world;
    expect(after.cash).toBe(1_100);
    const again = applyStaffCommand(after, hire).world;
    expect(again.cash).toBe(200);
    expect(again.staffRoster![1].id).not.toBe(ex);
  });
});
