import type { Golfer, GolferRenderData, LiveState } from "./types";
import type { MobilityMode } from "../m51/types";
import type { Course } from "../models/types";
import { companyPath } from "./companyGround";
import { companyRouteDirection, companyRoutePoint, companyWalkRun, type WalkRun } from "./pathCompany";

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
  for (const row of out) { row.cartTransfer = undefined; row.cartBrake = undefined; }
  if (!course) return;
  for (let i = 0; i < out.length; i++) {
    if (isCartTravel(out[i])) easeCartTravel(state.golfers[i], out[i], course);
  }
  giveCartRoom(course, out, state.golfers);
  for (const assignment of state.m51?.assignments ?? []) {
    if (assignment.status !== "active" || assignment.mode === "walk" || assignment.serviceDelayMinutes <= 0) continue;
    const party = state.golfers.filter(g => g.mobilityAssignmentId === assignment.id).sort((a, b) => a.id - b.id);
    const reserved: Array<{ x: number; y: number }> = [];
    for (let rank = 0; rank < party.length; rank++) {
      const g = party[rank], segment = g.segments[0];
      const render = out.find(row => row.id === g.id);
      if (!render || render.shot) continue;
      const seat = assignment.riders.find(r => r.golferId === g.id)?.seat ?? rank % 2;
      // A split ride can leave a partner on foot while the cart drives on.
      // Only step out beside an actual stop, never at a through waypoint.
      if (render.mobilityUnitMode === "riding_cart" && render.mobilityUnitId && render.segKind === "walk"
        && render.mobilityTravelMode === "walk" && g.segments[g.segIndex - 1]?.mobility?.resolvedMode === "riding_cart"
        && !render.steppingAside && !render.teeCompany && !render.heldForGroup) {
        const leg = g.segments[g.segIndex], duration = Math.min(.115, leg.dur * .24);
        if (duration >= .07 && g.segElapsed < duration && render.mobilityUnitX === leg.from.x && render.mobilityUnitY === leg.from.y
          && out.every(other => other.mobilityUnitId !== render.mobilityUnitId
            || (other.mobilityUnitX === leg.from.x && other.mobilityUnitY === leg.from.y))) {
          const t = smooth(g.segElapsed / duration);
          render.cartTransfer = { seat, seated: 1 - t, side: seat ? 1 : -1, exiting: true };
        }
      }
      if (g.segIndex !== 0 || segment?.kind !== "pause" || segment.holeIndex !== -1
        || segment.dur !== assignment.serviceDelayMinutes) continue;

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
        const boards = render.mobilityUnitId && walk.mobility?.resolvedMode === "riding_cart" && g.segments[1] === walk
          && render.mobilityUnitX === origin.x && render.mobilityUnitY === origin.y && segment.dur >= .8;
        const remaining = segment.dur - g.segElapsed;
        const step = boards ? Math.min(1, segment.dur / 1.6) : 0;
        // Driver first. Keep the walking sprite until the footboard and
        // lower the rider onto their reserved seat during the paid wait.
        const arrive = step * (seat ? .4 : .68);
        const t = boards ? Math.min(1, .43 / Math.abs(across) + Math.max(0, remaining - arrive) / (.44 * step))
          : Math.max(0, Math.min(1, g.segElapsed / .22, remaining / .22));
        if (boards && remaining < arrive) {
          const seated = smooth((arrive - remaining) / (.36 * step));
          if (seated > .14) render.cartTransfer = { seat, seated, side: Math.sign(across) };
        }
        const blend = smooth(t) * (1 - (render.cartTransfer?.seated ?? 0));
        render.x = origin.x + (slot.x - origin.x) * blend;
        render.y = origin.y + (slot.y - origin.y) * blend;
        render.steppingAside = t > 0 && t < 1;
        if (boards || render.steppingAside) {
          const direction = !boards && g.segElapsed < .22 ? 1 : -1;
          render.dirX = (slot.x - origin.x) / Math.abs(across) * direction;
          render.dirY = (slot.y - origin.y) / Math.abs(across) * direction;
        }
        break;
      }
    }
  }
}

const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const alongRun = (g: Pick<Golfer, "segments" | "segIndex">, row: GolferRenderData, run: WalkRun) => {
  const i = g.segIndex - run.start;
  return run.distances[i] + row.segT * (run.distances[i + 1] - run.distances[i]);
};

/** Follow the walker's own side around a shared bend. Look for the cart on
 * that walk, instead of changing sides when its nose turns across the walker.
 * Ease back before either party stops, including a transfer at a rental bay. */
export function giveCartRoom(course: Course, rows: GolferRenderData[], golfers?: Golfer[]): void {
  const carts = new Map<string, { cart: GolferRenderData; fade: number }>();
  for (const [i, cart] of rows.entries()) {
    const id = cart.mobilityUnitId;
    if (!id || !isCartTravel(cart) || (carts.get(id)?.cart.id ?? Infinity) <= cart.id) continue;
    const driver = golfers?.[i], drive = driver && companyWalkRun(driver);
    const at = driver && drive ? alongRun(driver, cart, drive) : 0;
    const fade = drive ? smooth(Math.min(at, drive.length - at) / 5) : 1;
    carts.set(id, { cart, fade });
  }
  if (!carts.size) return;
  for (const [i, row] of rows.entries()) {
    if (row.segKind !== "walk" || row.shot || row.heldForGroup || row.teeCompany || row.steppingAside || isCartTravel(row)) continue;
    const g = golfers?.[i], run = g && companyWalkRun(g);
    const at = run && g ? alongRun(g, row, run) : 0;
    const ends = run ? Math.min(at, run.length - at) / 2 : Math.min(row.segT, 1 - row.segT) * 6;
    let offset = 0;
    for (const { cart, fade } of carts.values()) {
      if (row.mobilityUnitId && row.mobilityUnitId === cart.mobilityUnitId) continue;
      const gap = Math.hypot(row.x - cart.x, row.y - cart.y);
      if (gap >= 10) continue;
      // Compare the same stretch of road even while one party rounds a bend.
      const delta = (cart.x - row.x) * row.dirX + (cart.y - row.y) * row.dirY;
      const road = run ? companyRoutePoint(run, at + delta) : row;
      const axis = run ? companyRouteDirection(run, at + delta, 2.4) : { x: row.dirX, y: row.dirY };
      const alignment = Math.abs(axis.x * cart.dirX + axis.y * cart.dirY);
      const across = (road.y - cart.y) * axis.x - (road.x - cart.x) * axis.y;
      const lane = g ? (row.y - g.pos.y) * row.dirX - (row.x - g.pos.x) * row.dirY : across;
      const sign = lane < -.015 ? -1 : 1;
      const clearance = 1.38 - Math.abs(lane);
      if (clearance <= 0) continue;
      const step = sign * clearance * fade * smooth(Math.min(ends, (10 - gap) / 7,
        (alignment - .55) / .4, (1.55 - Math.abs(across)) / .8));
      if (Math.abs(step) > Math.abs(offset)) offset = step;
    }
    if (!offset) continue;
    const next = { x: row.x - row.dirY * offset, y: row.y + row.dirX * offset };
    if (companyPath(course, row, next)) { row.x = next.x; row.y = next.y; }
  }
}

/** Look through short route fragments when steering. A small rolling average
 * removes the out-and-back spur where two routed corners meet. Keep the
 * original wheel track off paving and on a bridge, including its endpoints. */
export function sampleCartDrive(course: Course, run: WalkRun, at: number) {
  const point = companyRoutePoint(run, at);
  const reach = Math.max(0, Math.min(at, run.length - at));
  const direction = companyRouteDirection(run, at, Math.max(.02, Math.min(2.4, reach)));
  if (run.points.length > 2 && reach > 0) {
    const paved = (p: typeof point) => course.tiles[Math.round(p.y) * course.width + Math.round(p.x)] === "path";
    const q = { x: 0, y: 0 };
    for (let i = -5; i <= 5; i += 2) {
      const sample = companyRoutePoint(run, at + i * Math.min(1, reach) / 6);
      q.x += sample.x / 6; q.y += sample.y / 6;
    }
    if (paved(point) && paved(q) && companyPath(course, point, q)) return { point: q, direction };
  }
  return { point, direction };
}

/** Launch and brake over an uninterrupted drive, including a path assembled
 * from many short legs. Preserve the pickup, parking and booking clocks. */
export function easeCartTravel(g: Pick<Golfer, "segments" | "segIndex">, row: GolferRenderData, course?: Course): void {
  const s = g.segments[g.segIndex];
  if (s?.kind !== "walk" || s.mobility?.resolvedMode !== "riding_cart" || s.dur <= 0) return;
  const run = companyWalkRun(g)!;
  if (!run.length) return;
  const ramp = Math.min(run.length / 2, 8);
  const soften = (d: number) => d < ramp ? d * (1 - d / ramp) ** 5 : 0;
  const distance = alongRun(g, row, run);
  row.cartBrake = smooth((distance - run.length + ramp) / ramp);
  const at = distance - soften(distance) + soften(run.length - distance);
  const { point, direction } = course ? sampleCartDrive(course, run, at)
    : { point: companyRoutePoint(run, at), direction: companyRouteDirection(run, at) };
  row.x = point.x; row.y = point.y; row.dirX = direction.x; row.dirY = direction.y;
}
