import { buildingFootprintSet } from "../../../game/models/buildings";
import { getPinPosition, resolveCourseSetup } from "../../../game/models/courseSetup";
import { courseForLayout } from "../../../game/models/courseLayouts";
import { isOwnedTile } from "../../../game/estate/estate";
import { decorationTiles } from "../../../game/models/siteOccupancy";
import { PIN_ROTATIONS, TEE_SETS, type Point } from "../../../game/models/types";
import type { RenderSnapshot } from "../RenderSnapshot";

/** Include both dry landings of crossings as well as the routes into buildings. */
export function blockedMarkerTiles(s: RenderSnapshot) {
  const blocked = buildingFootprintSet(s.course);
  const add = (point: Point) => blocked.add(point.y * s.course.width + point.x);
  s.obstacles.forEach(add);
  for (const item of s.course.decorations ?? []) decorationTiles(item).forEach(add);
  for (const asset of s.course.property?.assets ?? []) {
    asset.route?.points?.forEach(add);
    asset.pedestrianRoute?.points?.forEach(add);
  }
  return blocked;
}

/** Only a confirmed successor earns a sign; the final green never loops to 1. */
export function greenExitSigns(s: RenderSnapshot): { point: Point; tee: Point; number: number }[] {
  const route = s.playerRound?.course.holes ?? (s.course.layouts?.length ? courseForLayout(s.course).holes : s.holes);
  if (route.length < 2) return [];
  const pins = s.holes.flatMap(h => PIN_ROTATIONS.flatMap(rotation => {
    const pin = getPinPosition(h, rotation);
    return pin ? [pin] : [];
  }));
  const tees = s.holes.flatMap(h => TEE_SETS.flatMap(set => {
    const tee = resolveCourseSetup(h, set).tee;
    return tee ? [tee] : [];
  }));
  const blocked = blockedMarkerTiles(s);
  return route.slice(0, -1).flatMap((hole, index) => {
    const next = route[index + 1];
    const pin = "pin" in hole ? hole.pin : getPinPosition(hole, s.course.activePinRotation ?? "A") ?? getPinPosition(hole, "A");
    const tee = "pin" in next ? next.tee : resolveCourseSetup(next, s.selectedTeeSet).tee;
    if (!pin || !tee) return [];
    const dx = tee.x - pin.x, dy = tee.y - pin.y, len = Math.hypot(dx, dy);
    if (len < 4) return [];
    // Sample the green's exit bank, then move sideways off the walking line.
    // Rough-only sites leave every putt and bunker/water edge untouched.
    for (const distance of [2.5, 3.5, 4.5]) for (const side of [-1, 1]) {
      const point = { x: Math.round(pin.x + dx / len * distance - dy / len * side * 1.35), y: Math.round(pin.y + dy / len * distance + dx / len * side * 1.35) };
      const { x, y } = point;
      if (!isOwnedTile(s.course, x, y) || s.effectiveTiles[y * s.course.width + x] !== "rough" || blocked.has(y * s.course.width + x)) continue;
      if (pins.some(p => Math.hypot(p.x - x, p.y - y) < 2.5)) continue;
      if (s.course.property?.assets.some(a => x >= a.x && y >= a.y && x < a.x + a.width && y < a.y + a.height)) continue;
      if (tees.some(p => Math.hypot(p.x - x, p.y - y) < 2)) continue;
      blocked.add(y * s.course.width + x);
      return [{ point, tee, number: index + 2 }];
    }
    return [];
  });
}
