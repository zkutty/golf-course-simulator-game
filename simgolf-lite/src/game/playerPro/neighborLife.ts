import { stableGolferSeed } from "../live/capabilities";
import { advanceNeeds, cartPassDue, initialNeeds, relieveNeeds, serviceBudget, serviceHint, wantsRefreshment, wantsSnack } from "../live/golferNeeds";
import { groupTimeParMinutes, isStaffOnDuty } from "../live/pace";
import type { CourseOperations, StaffMember } from "../models/types";
import { BUILDING_SPECS } from "../models/buildings";
import type { OpeningPlaybackFrame, OpeningShotMarker } from "../onboarding/openingDemo";
import type { NeighborStop } from "../models/playerProTypes";
import type { NeighborGroup } from "./practiceNeighbors";
import { GAP } from "./neighborCursor";

export interface NeighborService {
  courseId: string;
  patrolMinute?: number;
  temperatureF?: number;
  operations: CourseOperations;
  attendants: readonly StaffMember[];
}

type Stop = NeighborStop;
type Moment = { hole: number; shot: number | null; kind: Stop };

export function settledCount(group: NeighborGroup, frame: OpeningPlaybackFrame) {
  return group.cursor.turn + Number(frame.progress === 1 && !frame.complete);
}

/** Rebuild from settled turns and the saved card, so a reload never repeats a
 * stop. The practice clock uses time par, independent of camera speed and fps.
 * Practice hospitality has no access to a live wallet, tills or career state. */
export function neighborNeeds(group: NeighborGroup, seat: number, frame: OpeningPlaybackFrame) {
  return readNeeds(group, seat, frame);
}

/** A request is a prediction only until the golfer reaches an open counter
 * or a specific stationary attendant. Never project a purchase into the UI. */
export function neighborChoice(group: NeighborGroup, seat: number) {
  const last = readNeeds(group, seat).stops.at(-1);
  return last?.hole === group.index + 1 ? last.kind : undefined;
}

function readNeeds(group: NeighborGroup, seat: number, frame?: OpeningPlaybackFrame) {
  const { cursor, route, service, roster } = group;
  const { operations, temperatureF, attendants } = service;
  const guest = roster[seat]!;
  const spend = guest.personality.spendPropensity;
  const minutePerHole = groupTimeParMinutes(route.length, 2, operations) / route.length;
  const cart = operations.beverage;
  const stops: Moment[] = [];
  let needs = initialNeeds(stableGolferSeed(guest.id, route[0]!.seed));
  let drinks = 0, lastDrink = -Infinity;
  const card = cursor.card ?? [];
  for (const [index, row] of card.entries()) {
    const leg = index + 1;
    const minute = leg * minutePerHole;
    needs = advanceNeeds(needs, minutePerHole, temperatureF);
    const pin = route[index]!.pin;
    // Only a snack bar beside the walk off this green can serve the pair.
    const counter = group.course.buildings?.find(b => b.type === "snack_bar"
      && Math.hypot(b.x + .5 - pin.x, b.y + .5 - pin.y) <= 5);
    const beer = cart.menu === "beer_wine" && guest.archetype !== "junior";
    let kind: Stop | undefined;
    if (counter && wantsSnack(needs, spend)) {
      kind = (counter.price ?? BUILDING_SPECS.snack_bar.defaultPrice!) <= serviceBudget(needs, spend, "snack") ? "snack" : "expensive";
    } else if (cart.menu !== "off" && cartPassDue(leg, route.length, cart.passes)
      && minute - lastDrink >= 28 && wantsRefreshment(needs, spend, beer, Number.isFinite(lastDrink))) {
      // Legacy cards predate receipts. Only a new order needs the patrol's
      // actual shift clock, which runs across visits and both practice groups.
      const orderMinute = !frame && leg === card.length ? service.patrolMinute ?? minute : minute;
      if (!attendants.some(a => isStaffOnDuty(a, orderMinute))) kind = "thirsty";
      else if (cart.price > serviceBudget(needs, spend, beer ? "beer" : "refreshment")) kind = "expensive";
      else if (beer && drinks >= cart.alcoholLimit) kind = "limit";
      else kind = beer ? "beer" : "refreshment";
    } else if (needs.thirst >= 50 || needs.hunger >= 50) {
      kind = needs.hunger > needs.thirst ? "hungry" : "thirsty";
    }
    if (row.stops && (frame || leg < card.length)) kind = row.stops[seat] ?? undefined;
    if (!kind) continue;
    if (kind === "snack" || kind === "refreshment" || kind === "beer") {
      needs = relieveNeeds(needs, kind);
      lastDrink = minute;
      if (kind === "beer") drinks++;
    }
    stops.push({ hole: row.index + 1, shot: row.strokes[seat] ?? null, kind });
  }
  if (frame && !frame.complete) {
    const fraction = settledCount(group, frame) / group.plan.shots.length;
    needs = advanceNeeds(needs, minutePerHole * fraction, temperatureF);
  }
  const stop = frame?.complete ? stops.at(-1) : undefined;
  const observed = stop?.hole === group.index + 1 ? stop.kind : undefined;
  const hint = observed && serviceHint(needs, cart, attendants.some(a => isStaffOnDuty(a, service.patrolMinute ?? card.length * minutePerHole)),
    observed === "expensive" ? "cost" : observed === "limit" ? "limit" : undefined);
  return { needs, stops: stops.slice(-3), hint };
}

/** Speak only about a visible ball at rest. The waiting partner calls the
 * landing, then the striker answers during the walk to the two balls. */
export function exchange(entry: OpeningShotMarker) {
  const { shot } = entry;
  if (shot.motion?.events.at(-1)?.kind === "hole_out") return "cup";
  if (shot.penaltyStrokes) return "penalty";
  if (shot.lieAfter === "sand") return "sand";
  if (shot.shotNumber !== 1) return;
  if (shot.lieAfter === "green") return "green";
  if (shot.lieAfter === "rough" || shot.lieAfter === "deep_rough") return "rough";
  if (shot.lieAfter === "fairway") return "fairway";
}

export function lifePhase(group: NeighborGroup, frame: OpeningPlaybackFrame) {
  if (group.cursor.transferProgress !== undefined) return "walking";
  if (frame.complete) {
    if (group.excursion && group.cursor.detour) {
      const elapsed = group.cursor.detour.elapsed;
      const first = group.excursion.walks[0]!;
      if (elapsed < first.servedAt) return "detour";
      const second = group.excursion.walks[1];
      if (elapsed < first.servedAt + 2200 && (!second || elapsed < second.servedAt)) return "first";
      if (second && elapsed >= second.servedAt && elapsed < second.servedAt + 2200) return "second";
      return "returning";
    }
    const elapsed = GAP - group.cursor.waitMs;
    return elapsed < 2350 ? "first" : elapsed < 4700 ? "second" : "quiet";
  }
  if (frame.progress !== 1) return "playing";
  return (frame.transferProgress ?? 0) < .52 ? "call" : "reply";
}
