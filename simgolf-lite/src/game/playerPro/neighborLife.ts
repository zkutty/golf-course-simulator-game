import { refreshmentDemand } from "../live/refreshmentDemand";
import { stableGolferSeed } from "../live/capabilities";
import { advanceNeeds, cartPassDue, initialNeeds, relieveNeeds, serviceBudget, serviceHint, wantsSnack } from "../live/golferNeeds";
import { groupTimeParMinutes, isStaffOnDuty } from "../live/pace";
import type { CourseOperations, StaffMember } from "../models/types";
import { BUILDING_SPECS } from "../models/buildings";
import type { OpeningPlaybackFrame, OpeningShotMarker } from "../onboarding/openingDemo";
import type { NeighborStop } from "../models/playerProTypes";
import type { NeighborGroup } from "./practiceNeighbors";
import { GAP, INVITATION_MS } from "./neighborCursor";

export interface NeighborService {
  courseId: string;
  patrolMinute?: number;
  temperatureF?: number;
  operations: CourseOperations;
  attendants: readonly StaffMember[];
}

type Stop = NeighborStop;
type Moment = { hole: number; shot: number | null; kind: Stop; vendorName?: string };

/** Match the stroke ordinal in the spectator’s shot log, including penalties
 * incurred on earlier shots. The other golfer has an independent score. */
export function drinkStroke(shots: readonly { golferId: string; shot: { penaltyStrokes: number } }[], turn: number, id: string) {
  let strokes = 0;
  for (const entry of shots.slice(0, turn + 1)) {
    if (entry.golferId === id) strokes += 1 + entry.shot.penaltyStrokes;
  }
  return strokes;
}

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
  return readNeeds(group, seat).greenChoice;
}

/** This pair has fully reached its next stations; both balls remain still. */
export function midHoleDrinkEligible(group: NeighborGroup, seat: number) {
  const c = group.cursor;
  const settled = group.plan.shots[c.turn];
  const current = settled?.shot;
  const upcoming = group.plan.shots[c.turn + 1]?.shot;
  const own = group.plan.shots.slice(0, c.turn + 1).filter(s => s.golferId === group.roster[seat]!.id).at(-1)?.shot;
  const next = group.plan.shots.slice(c.turn + 1).find(s => s.golferId === group.roster[seat]!.id)?.shot;
  const station = settled?.pair?.end.find(p => p.golferId === group.roster[seat]!.id);
  const bothPlayed = group.roster.every(p => group.plan.shots.slice(0, c.turn + 1).some(s => s.golferId === p.id));
  return bothPlayed && !!station && !!own && Math.hypot(station.lie.x - own.rest.x, station.lie.y - own.rest.y) < 1e-7
    && c.phase === 1 && c.waitMs === 0 && c.transferProgress === undefined && !!current && !!upcoming
    && current.club !== "Putter" && upcoming.club !== "Putter" && !current.penaltyStrokes
    && !current.motion?.reliefPosition && current.motion?.events.at(-1)?.kind === "rest" && current.lieAfter !== "green"
    && !!own && !!next && !own.penaltyStrokes && !own.motion?.reliefPosition && own.motion?.events.at(-1)?.kind === "rest"
    && own.lieAfter !== "green" && own.lieAfter !== "tee" && next.club !== "Putter";
}

/** A mid-hole order uses the same need, price, adult and cooldown rules as a green stop. */
export function neighborDrinkChoice(group: NeighborGroup, seat: number, frame: OpeningPlaybackFrame) {
  if (!midHoleDrinkEligible(group, seat)) return;
  const { needs, minute, lastDrink, drinks } = readNeeds(group, seat, frame);
  const { beverage: cart } = group.service.operations;
  const guest = group.roster[seat]!;
  const beer = cart.menu === "beer_wine" && guest.archetype !== "junior";
  const demand = refreshmentDemand(needs, guest.personality.spendPropensity, {
    seed: stableGolferSeed(guest.id, group.route[0]!.seed), minutesSinceDrink: minute - lastDrink, beer,
  });
  if (cart.menu === "off" || !cartPassDue(group.cursor.card!.length + 1, group.route.length, cart.passes)
    || !demand.wants || cart.price > demand.budget || (beer && drinks >= cart.alcoholLimit)) return;
  const item = beer ? "beer" : "refreshment";
  return item;
}

function readNeeds(group: NeighborGroup, seat: number, frame?: OpeningPlaybackFrame) {
  const { cursor, route, service, roster } = group;
  const { operations, temperatureF, attendants } = service;
  const guest = roster[seat]!;
  const spend = guest.personality.spendPropensity;
  const minutePerHole = groupTimeParMinutes(route.length, 2, operations) / route.length;
  const cart = operations.beverage;
  const stops: Moment[] = [];
  const seed = stableGolferSeed(guest.id, route[0]!.seed);
  let needs = initialNeeds(seed);
  let drinks = 0, lastDrink = -Infinity;
  const card = cursor.card ?? [];
  let greenChoice: Stop | undefined;
  function growTo(from: number, to: number, leg: number) {
    for (const receipt of cursor.drinks ?? []) {
      if (receipt.seat !== seat || receipt.leg !== leg || receipt.minute > to) continue;
      needs = advanceNeeds(needs, receipt.minute - from, temperatureF);
      needs = relieveNeeds(needs, receipt.item);
      from = receipt.minute;
      lastDrink = receipt.minute;
      if (receipt.item === "beer") drinks++;
      stops.push({ hole: group.route[leg]!.index + 1, shot: receipt.shot, kind: receipt.item, vendorName: receipt.vendorName });
    }
    needs = advanceNeeds(needs, to - from, temperatureF);
  }
  for (const [index, row] of card.entries()) {
    const leg = index + 1;
    const minute = leg * minutePerHole;
    growTo(index * minutePerHole, minute, index);
    const pin = route[index]!.pin;
    // Only a snack bar beside the walk off this green can serve the pair.
    const counter = group.course.buildings?.find(b => b.type === "snack_bar"
      && Math.hypot(b.x + .5 - pin.x, b.y + .5 - pin.y) <= 5);
    const beer = cart.menu === "beer_wine" && guest.archetype !== "junior";
    const demand = refreshmentDemand(needs, spend, { seed, minutesSinceDrink: minute - lastDrink, beer });
    let kind: Stop | undefined;
    if (counter && wantsSnack(needs, spend)) {
      kind = (counter.price ?? BUILDING_SPECS.snack_bar.defaultPrice!) <= serviceBudget(needs, spend, "snack") ? "snack" : "expensive";
    } else if (cart.menu !== "off" && cartPassDue(leg, route.length, cart.passes)
      && demand.wants) {
      // Legacy cards predate receipts. Only a new order needs the patrol's
      // actual shift clock, which runs across visits and both practice groups.
      const orderMinute = !frame && leg === card.length ? service.patrolMinute ?? minute : minute;
      if (!attendants.some(a => isStaffOnDuty(a, orderMinute))) kind = "thirsty";
      else if (cart.price > demand.budget) kind = "expensive";
      else if (beer && drinks >= cart.alcoholLimit) kind = "limit";
      else kind = beer ? "beer" : "refreshment";
    } else if (needs.thirst >= 50 || needs.hunger >= 50) {
      kind = needs.hunger > needs.thirst ? "hungry" : "thirsty";
    }
    if (row.stops && (frame || leg < card.length)) kind = row.stops[seat] ?? undefined;
    if (leg === card.length) greenChoice = kind;
    if (!kind) continue;
    if (kind === "snack" || kind === "refreshment" || kind === "beer") {
      needs = relieveNeeds(needs, kind);
      lastDrink = minute;
      if (kind === "beer") drinks++;
    }
    stops.push({ hole: row.index + 1, shot: row.strokes[seat] ?? null, kind });
  }
  const fraction = frame && !frame.complete ? settledCount(group, frame) / group.plan.shots.length : 0;
  const minute = (card.length + fraction) * minutePerHole;
  if (frame && !frame.complete) growTo(card.length * minutePerHole, minute, card.length);
  const stop = frame?.complete ? stops.at(-1) : undefined;
  const observed = stop?.hole === group.index + 1 ? stop.kind : undefined;
  const hint = observed && serviceHint(needs, cart, attendants.some(a => isStaffOnDuty(a, service.patrolMinute ?? card.length * minutePerHole)),
    observed === "expensive" ? "cost" : observed === "limit" ? "limit" : undefined);
  return { needs, stops: stops.slice(-3), hint, minute, lastDrink, drinks, greenChoice };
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
  if (frame.complete || group.excursion) {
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
    if (group.cursor.invitation && elapsed < INVITATION_MS) return elapsed < 1850 ? "invite" : "decline";
    return elapsed < 2350 ? "first" : elapsed < 4700 ? "second" : "quiet";
  }
  if (frame.progress !== 1) return "playing";
  // On a long walk the conversation finishes in the first few strides.
  // Keep the original split on short handoffs around the cup.
  const t = frame.transferProgress ?? 0;
  const walking = (t - .2) * (frame.transferDurationMs ?? 0);
  if (walking > 3800) return "quiet";
  return t < .52 && walking < 1550 ? "call" : "reply";
}
