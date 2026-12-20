import type { StaffRole, World } from "../models/types";
import { reputationTier } from "../progression/progression";

export const STAFF_HIRE_COST = 900;
export const STAFF_WAGES: Record<StaffRole, number> = {
  groundskeeper: 500, cart_attendant: 420, pro_shop: 480, marshal: 560, tournament_director: 650,
  club_pro: 1_050, food_service: 620, locker_attendant: 440, front_desk: 590, housekeeping: 560, shuttle_driver: 540,
};

// A vacant role is distinct from an attendant being off shift. Leave
// affordability to the transaction so the player can still see the price.
export function hasCartVacancy(world: World, courseId?: string): boolean {
  const cap = reputationTier(world.reputation).staffCap;
  const roster = world.staffRoster ?? [];
  return !!courseId && !world.isBankrupt && cap >= 2 && world.staffLevel < cap
    && roster.length === world.staffLevel
    && !roster.some(member => member.role === "cart_attendant" && (!member.courseId || member.courseId === courseId));
}
