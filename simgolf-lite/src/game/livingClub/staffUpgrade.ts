import { normalizedStaff, staffFromLevel } from "../live/pace";
import { activeCourseLayout } from "../models/courseLayouts";
import type { Course, World } from "../models/types";
import { reputationTier } from "../progression/progression";

export function staffUpgradePrice(world: Pick<World, "staffLevel" | "reputation">): number | null {
  return world.staffLevel >= reputationTier(world.reputation).staffCap ? null : 2500 * (world.staffLevel + 1);
}

/** A level adds one position. Rebuilding the entire roster here would lose
 * named hires, raises, training, shifts and assignments to other courses. */
export function upgradeStaffLevel(world: World, course: Course, quote: number): World {
  if (world.isBankrupt || quote !== staffUpgradePrice(world) || world.cash < quote) return world;
  const staffRoster = normalizedStaff(world, course);
  if (staffRoster.length !== world.staffLevel) return world;
  const staffLevel = world.staffLevel + 1;
  const addition = staffFromLevel(staffLevel, activeCourseLayout(course).id)
    .find(candidate => !staffRoster.some(member => member.role === candidate.role));
  if (!addition || staffRoster.some(member => member.id === addition.id)) return world;
  return { ...world, cash: world.cash - quote, staffLevel, staffRoster: [...staffRoster, addition] };
}
