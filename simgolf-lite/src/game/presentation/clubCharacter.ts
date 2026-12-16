import type { Course } from "../models/types";

export type ClubCharacter = "walkup" | "club" | "resort";

/** Describe the amenities actually on offer. No dependency on prices, names or save format. */
export function clubCharacter(course: Pick<Course, "buildings" | "property">): ClubCharacter {
  const lodging = course.property?.assets.some(asset =>
    asset.enabled && !asset.constructionDaysRemaining &&
    (asset.kind === "lodge" || asset.kind === "hotel" || asset.kind === "cottages"));
  if (lodging) return "resort";
  const services = new Set(course.buildings?.map(b => b.type));
  if (!services.has("pro_shop") || !services.has("snack_bar")) return "walkup";
  return services.has("cart_rental") ? "resort" : "club";
}
