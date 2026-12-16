import type { Golfer, GolferRenderData, LiveState } from "./types";
import type { MobilityMode } from "../m51/types";
import type { Course } from "../models/types";
import { companyPath } from "./companyGround";

/** The rental is an entitlement; only a resolved itinerary leg proves travel.
 * Keep that distinction on the render boundary without changing the booking. */
export function mobilityPresentation(golfer: Pick<Golfer, "segments" | "segIndex">, assignedMode: MobilityMode = "walk"): Pick<GolferRenderData, "mobilityTravelMode" | "mobilityUnitX" | "mobilityUnitY" | "mobilityParkedDirection"> {
  const segment = golfer.segments[golfer.segIndex];
  const travel = segment?.kind === "walk" && segment.mobility?.resolvedMode === assignedMode
    ? assignedMode : "walk";
  if (assignedMode === "walk" || travel !== "walk") {
    return { mobilityTravelMode: travel, mobilityUnitX: undefined, mobilityUnitY: undefined };
  }
  // Park at an actual resolved unit leg endpoint. No guessed road, green or
  // inventory position is substituted when a legacy itinerary has no evidence.
  let parked, drive;
  for (let i = golfer.segIndex - 1; i >= 0; i--) {
    const leg = golfer.segments[i];
    if (leg.kind === "walk" && leg.mobility?.resolvedMode === assignedMode) { drive = leg; parked = leg.to; break; }
  }
  if (!parked) for (let i = golfer.segIndex; i < golfer.segments.length; i++) {
    const leg = golfer.segments[i];
    if (leg.kind === "walk" && leg.mobility?.resolvedMode === assignedMode) { drive = leg; parked = leg.from; break; }
  }
  return { mobilityTravelMode: travel, mobilityUnitX: parked?.x, mobilityUnitY: parked?.y,
    mobilityParkedDirection: drive && { x: drive.to.x - drive.from.x, y: drive.to.y - drive.from.y } };
}

export const isCartTravel = (golfer: GolferRenderData): boolean => golfer.segKind === "walk"
  && (golfer.mobilityTravelMode ?? golfer.mobilityUnitMode) === "riding_cart"
  && !golfer.steppingAside && !golfer.teeCompany?.moving && !golfer.greenExit;

/** Seat assignments alone cannot merge people playing different balls. Only
 * nearby, currently travelling passengers share the rendered cart. */
export function cartPassengers(riders: readonly GolferRenderData[]): GolferRenderData[] {
  const travelling = riders.filter(isCartTravel).sort((a, b) => a.id - b.id);
  const anchor = travelling[0];
  return anchor ? travelling.filter(rider => Math.hypot(rider.x - anchor.x, rider.y - anchor.y) <= .9) : [];
}

/** A real paid pickup pause can host a short queue beside its itinerary point.
 * Return to that point before boarding; inventory, clocks and bookings stay put. */
export function applyRentalCompany(state: LiveState, out: GolferRenderData[], course?: Course): void {
  if (!course) return;
  for (let i = 0; i < out.length; i++) {
    if (isCartTravel(out[i])) easeCartTravel(state.golfers[i], out[i]);
  }
  giveCartRoom(course, out);
  for (const assignment of state.m51?.assignments ?? []) {
    if (assignment.status !== "active" || assignment.mode === "walk" || assignment.serviceDelayMinutes <= 0) continue;
    const party = state.golfers.filter(g => g.mobilityAssignmentId === assignment.id).sort((a, b) => a.id - b.id);
    const reserved: Array<{ x: number; y: number }> = [];
    for (let rank = 0; rank < party.length; rank++) {
      const g = party[rank], segment = g.segments[0];
      const render = out.find(row => row.id === g.id);
      if (!render || g.segIndex !== 0 || segment?.kind !== "pause" || segment.holeIndex !== -1
        || segment.dur !== assignment.serviceDelayMinutes || render.shot) continue;

      const walk = g.segments.find(leg => leg.kind === "walk");
      if (!walk) continue;
      const dx = walk.to.x - walk.from.x, dy = walk.to.y - walk.from.y, distance = Math.hypot(dx, dy);
      if (distance < .001) continue;
      const origin = segment.from;
      for (const sign of [1, -1]) {
        const across = (Math.floor(rank / 2) + 1) * .95 * sign * (rank % 2 ? 1 : -1);
        const slot = { x: origin.x - dy / distance * across, y: origin.y + dx / distance * across };
        if (reserved.some(p => Math.hypot(p.x - slot.x, p.y - slot.y) < .8) || !companyPath(course, origin, slot)) continue;
        reserved.push(slot);
        const t = Math.max(0, Math.min(1, g.segElapsed / .22, (segment.dur - g.segElapsed) / .22));
        const blend = t * t * (3 - 2 * t);
        render.x = origin.x + (slot.x - origin.x) * blend;
        render.y = origin.y + (slot.y - origin.y) * blend;
        render.steppingAside = t > 0 && t < 1;
        if (render.steppingAside) {
          const direction = g.segElapsed < .22 ? 1 : -1;
          render.dirX = (slot.x - origin.x) / Math.abs(across) * direction;
          render.dirY = (slot.y - origin.y) / Math.abs(across) * direction;
        }
        break;
      }
    }
  }
}

/** On a shared straight stretch, let walkers use the safe verge as a cart
 * passes. Keep their existing side, leave narrow crossings alone, and blend
 * back before the next address. No change to the paid itinerary or its pace. */
export function giveCartRoom(course: Course, rows: GolferRenderData[]): void {
  const carts = rows.filter(row => row.mobilityUnitId && isCartTravel(row));
  if (!carts.length) return;
  for (const row of rows) {
    if (row.segKind !== "walk" || row.shot || row.heldForGroup || row.teeCompany || isCartTravel(row)) continue;
    let closest = 10, step = 0;
    for (const cart of carts) {
      if (row.mobilityUnitId && row.mobilityUnitId === cart.mobilityUnitId) continue;
      if (Math.abs(row.dirX * cart.dirX + row.dirY * cart.dirY) < .92) continue;
      const dx = row.x - cart.x, dy = row.y - cart.y;
      const across = dy * row.dirX - dx * row.dirY;
      const along = Math.abs(dx * row.dirX + dy * row.dirY);
      if (along >= closest || Math.abs(across) >= 1.12) continue;
      closest = along;
      step = (across < 0 ? -1.12 : 1.12) - across;
    }
    if (!step) continue;
    const t = Math.min(1, (10 - closest) / 8, row.segT * 6, (1 - row.segT) * 6);
    const offset = step * t * t * (3 - 2 * t);
    const next = { x: row.x - row.dirY * offset, y: row.y + row.dirX * offset };
    if (companyPath(course, row, next)) { row.x = next.x; row.y = next.y; }
  }
}

/** Ease only the ends of a continuous drive. A waypoint is not a stop.
 * The correction fades to zero on the same segment, so neither a turn
 * nor an address can be cut short. Keep the booking and ball clock intact. */
export function easeCartTravel(g: Pick<Golfer, "segments" | "segIndex">, row: GolferRenderData): void {
  const s = g.segments[g.segIndex];
  if (s?.kind !== "walk" || s.mobility?.resolvedMode !== "riding_cart" || s.dur <= 0) return;
  const ramp = Math.min(.5, .34 / s.dur);
  const soften = (t: number) => t < ramp ? t * (1 - t / ramp) ** 2 : 0;
  const riding = (index: number) => g.segments[index]?.kind === "walk"
    && g.segments[index].mobility?.resolvedMode === "riding_cart";
  const t = row.segT;
  const offset = (riding(g.segIndex + 1) ? 0 : soften(1 - t))
    - (riding(g.segIndex - 1) ? 0 : soften(t));
  if (!offset) return;
  row.x += (s.to.x - s.from.x) * offset;
  row.y += (s.to.y - s.from.y) * offset;
}
