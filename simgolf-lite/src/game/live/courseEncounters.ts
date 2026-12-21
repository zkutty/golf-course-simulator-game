import { sameEncounter } from "../livingClub/golferMemories";
import { cartPassDue, relieveNeeds, updateNeeds } from "./golferNeeds";
import { refreshmentDemand } from "./refreshmentDemand";
import { applyVendorRapport } from "./vendorRapport";
import type { VendorOffer } from "./refreshmentDetour";
import type { ConcessionTransaction, Course, CourseOperations, Terrain } from "../models/types";
import type { Arrival, Golfer, LiveState, Segment } from "./types";

export type ServiceResult = "served" | "satisfied" | "cost" | "unavailable" | "limit";
export interface Refreshment {
  id: string;
  guestId: number;
  guest: string;
  personId?: string;
  courseId: string;
  holeId: string;
  hole: number;
  minute: number;
  result: ServiceResult;
  item: "refreshment" | "beer";
  amount: number;
  /** Completed swing that prompted an on-course stop; absent for the walk off. */
  shotNumber?: number;
  vendorName?: string;
  vendorId?: string;
  tip?: number;
  reaction?: "flourish" | "salute" | "doubleTake" | "chuckle";
}

/** A planned stop can still fail. Only a settled sale can supersede the
 * last cart encounter in the guest inspector, including on a restored day. */
export function latestSnackPurchase(
  guest: Pick<Golfer, "id" | "name" | "refreshment">,
  sales: readonly ConcessionTransaction[],
): Pick<ConcessionTransaction, "amount" | "atMinute"> | undefined {
  for (let i = sales.length - 1; i >= 0; i--) {
    const sale = sales[i];
    if (sale.buildingType !== "snack_bar" || sale.golferId !== guest.id || sale.golferName !== guest.name) continue;
    if (guest.refreshment && guest.refreshment.minute > sale.atMinute) return;
    return { amount: sale.amount, atMinute: sale.atMinute };
  }
}

export interface SharedShot {
  encounterId: string;
  shotId?: string;
  courseId: string;
  holeId: string;
  hole: number;
  partnerId: string;
  partner: string;
  hitterId: string;
  x: number;
  y: number;
  surface: Terrain;
  previous?: Terrain;
  fairwayExtended?: boolean;
  minute: number;
}

const text = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 512;
const surfaces = new Set<Terrain>(["fairway", "rough", "deep_rough", "sand", "waste_area", "water", "wetland", "green", "tee", "path"]);

export function validSharedShot(value: unknown): value is SharedShot {
  const s = value as SharedShot;
  return !!s && [s.encounterId, s.courseId, s.holeId, s.partnerId, s.partner, s.hitterId].every(text)
    && (s.shotId === undefined || text(s.shotId))
    && [s.x, s.y, s.hole].every(n => Number.isInteger(n) && n >= 0) && s.hole > 0
    && Number.isFinite(s.minute) && surfaces.has(s.surface) && (s.previous === undefined || surfaces.has(s.previous))
    && (s.fairwayExtended === undefined || (s.fairwayExtended === true && (s.previous === "rough" || s.previous === "deep_rough")));
}

export function validRefreshment(value: unknown): value is Refreshment {
  const r = value as Refreshment;
  return !!r && [r.id, r.courseId, r.holeId, r.guest].every(text) && (r.personId === undefined || text(r.personId))
    && (r.vendorName === undefined || text(r.vendorName))
    && (r.vendorId === undefined || typeof r.vendorId === "string" && r.vendorId.length > 0 && r.vendorId.length <= 1024)
    && (r.tip === undefined || r.result === "served" && Number.isInteger(r.tip) && r.tip > 0 && r.tip <= 5)
    && (r.reaction === undefined || r.reaction === "doubleTake" || r.reaction === "chuckle"
      || r.result === "served" && (r.reaction === "salute" || r.reaction === "flourish"))
    && (r.tip === undefined && r.reaction === undefined || r.vendorId !== undefined)
    && (r.shotNumber === undefined || Number.isSafeInteger(r.shotNumber) && r.shotNumber > 0)
    && Number.isInteger(r.guestId) && Number.isInteger(r.hole) && r.hole > 0 && Number.isFinite(r.minute)
    && (r.item === "refreshment" || r.item === "beer") && Number.isFinite(r.amount)
    && (r.result === "served" ? r.amount > 0 : ["satisfied", "cost", "unavailable", "limit"].includes(r.result) && r.amount === 0);
}

export function validReturningPersonality(value: unknown): value is Golfer["personality"] {
  const p = value as Golfer["personality"];
  return !!p?.prefs && [p.skill, p.consistency, p.patience, p.spendPropensity, p.pacePreference ?? .5]
    .every(n => Number.isFinite(n) && n >= 0 && n <= 1)
    && [p.prefs.difficulty, p.prefs.scenery, p.prefs.price].every(n => Number.isFinite(n) && Math.abs(n) <= 1);
}

/** One reciprocal memory per pair, made only after the ball has stopped.
 * Current tee-sheet IDs identify live actors, never a returning partner. */
export function witnessDrive(state: LiveState, course: Course, hitter: Golfer, segment: Segment) {
  const { motion, holeId } = segment;
  if (!hitter.personId || !hitter.courseId || !hitter.groupId || hitter.sharedShot || hitter.tournamentId
    || !holeId || !motion || motion.identity.shotNumber !== 1 || segment.kind !== "flight"
    || motion.events.at(-1)?.kind !== "rest" || motion.reliefPosition) return;
  const nearby = state.golfers.filter(g => g.personId && g.personId !== hitter.personId && !g.finished
    && g.groupId === hitter.groupId && g.courseId === hitter.courseId && !g.tournamentId && !g.sharedShot
    && g.segments[g.segIndex]?.holeId === holeId && g.segments[g.segIndex]?.kind !== "flight"
    && Math.hypot(g.pos.x - segment.from.x, g.pos.y - segment.from.y) < 2);
  const prior = hitter.lastSharedShot;
  const familiar = nearby.find(g => prior?.courseId === hitter.courseId
    && sameEncounter(hitter.personId, prior, g.personId, g.lastSharedShot));
  // If a third golfer hits first, let a reunited pair keep their exchange
  // for a drive by one of them. Never reserve a partner who isn't present.
  const witness = familiar ?? nearby.find(g => !nearby.some(other =>
    g.lastSharedShot?.courseId === g.courseId
    && sameEncounter(g.personId, g.lastSharedShot, other.personId, other.lastSharedShot)));
  if (!witness?.personId) return;
  const x = Math.round(motion.physicalRest.point.x), y = Math.round(motion.physicalRest.point.y);
  if (x < 0 || y < 0 || x >= course.width || y >= course.height) return;
  const surface = course.tiles[y * course.width + x];
  const repeated = familiar && prior?.holeId === holeId;
  const changed = repeated && prior.x < course.width && prior.y < course.height
    && course.tiles[prior.y * course.width + prior.x] === "fairway"
    && (prior.surface === "rough" || prior.surface === "deep_rough");
  const evidence = {
    shotId: motion.identity.shotId,
    encounterId: [state.seed, state.bookingWeek ?? 0, state.dayIndex, hitter.id, witness.id, holeId].join("-"),
    courseId: hitter.courseId, holeId, hole: segment.holeIndex + 1, hitterId: hitter.personId,
    minute: state.dayMinute, x, y, surface, previous: repeated ? prior.surface : undefined,
    fairwayExtended: changed || undefined,
  };
  hitter.sharedShot = { ...evidence, partner: witness.name, partnerId: witness.personId };
  witness.sharedShot = { ...evidence, partner: hitter.name, partnerId: hitter.personId };
  // A reunion lifts both players once, only after a witnessed shot. A booking
  // alone, a missed partner or another golfer with the same name is not enough.
  if (familiar) {
    hitter.mood = Math.min(1, hitter.mood + .015);
    witness.mood = Math.min(1, witness.mood + .015);
  }
}

/** A pass is an opportunity, not guaranteed revenue. The last pass of a
 * short round can happen at the walk off the green, never after departure. */
export function refreshmentChoice(state: LiveState, g: Golfer, policy: CourseOperations["beverage"], hole = g.scoredHoles) {
  const total = g.holePar.length;
  const holeId = g.holeIds?.[hole - 1];
  if (!holeId || !g.courseId || g.finished || !hole || !policy.passes || !Number.isFinite(policy.price) || policy.price <= 0 || policy.menu === "off"
    || g.refreshment?.hole === hole || g.tournamentId || g.tournamentEntrantId) return;
  if (!cartPassDue(hole, total, policy.passes)) return;
  const needs = updateNeeds(state, g);
  const covered = (state.beverageCoverageByCourse?.[g.courseId] ?? 0) > 0;
  const price = policy.price;
  const beer = policy.menu === "beer_wine" && g.archetype !== "junior";
  const desire = refreshmentDemand(needs, g.personality.spendPropensity, { seed: state.seed ^ g.id,
    minutesSinceDrink: state.dayMinute - (g.lastRefreshmentAt ?? -Infinity), beer });
  const result: ServiceResult = !desire.wants ? "satisfied"
    : !covered ? "unavailable"
      : !Number.isFinite(g.wallet) || price > g.wallet || price > desire.budget ? "cost"
        : beer && (g.alcoholUnits ?? 0) >= policy.alcoholLimit ? "limit" : "served";
  // Someone who did not want a drink cannot have declined a non-existent cart.
  if (!covered && result === "satisfied") return;
  return { result, hole, holeId, price, beer, needs };
}

export function offerRefreshment(state: LiveState, g: Golfer, policy: CourseOperations["beverage"],
  opportunity?: { hole: number; shotNumber: number }): number {
  const choice = refreshmentChoice(state, g, policy, opportunity?.hole);
  if (!choice || !g.courseId) return 0;
  const { result, hole, holeId, price, beer, needs } = choice;
  const id = [state.seed, state.bookingWeek ?? 0, state.dayIndex, g.id, "bev", hole].join("-");
  const vendorId = g.detour?.kind === "cart" ? g.detour.vendorId : undefined;
  const vendorName = vendorId ? state.vendors?.find(v => v.id === vendorId && v.guestId === g.id)?.name : undefined;
  const record: Refreshment = { id, guestId: g.id, guest: g.name, personId: g.personId, hole, holeId, courseId: g.courseId,
    minute: state.dayMinute, result, item: beer ? "beer" : "refreshment", amount: result === "served" ? price : 0,
    ...(opportunity && { shotNumber: opportunity.shotNumber }),
    ...(vendorId && { vendorId }), ...(vendorName && { vendorName }) };
  g.refreshment = record;
  state.refreshments = [record, ...(state.refreshments ?? [])].slice(0, 48);
  if (result !== "served") {
    if (result === "limit" && state.pace) state.pace.serviceRefusals++;
    if (vendorId) applyVendorRapport(state, g, record);
    return 0;
  }
  g.lastRefreshmentAt = state.dayMinute;
  g.lastDrink = record;
  g.needs = relieveNeeds(needs, record.item);
  g.needRemark = undefined;
  g.wallet -= price;
  g.spent += price;
  g.drinksServed = (g.drinksServed ?? 0) + 1;
  if (!g.detour) g.hospitalityDelay = (g.hospitalityDelay ?? 0) + 2;
  if (beer) {
    g.alcoholUnits = (g.alcoholUnits ?? 0) + 1;
    if (state.pace) state.pace.alcoholicDrinks++;
  }
  g.mood = Math.min(1, g.mood + .025);
  state.concessionTransactions.push({ id, golferId: g.id, golferName: g.name, personId: g.personId,
    buildingType: "beverage_cart", buildingX: Math.round(g.pos.x), buildingY: Math.round(g.pos.y),
    courseId: g.courseId, holeId, item: beer ? "Beer & snack" : "Refreshment", amount: price, atMinute: state.dayMinute });
  state.concessionCollected += price;
  state.concessionByType.beverage_cart = (state.concessionByType.beverage_cart ?? 0) + price;
  if (vendorId) applyVendorRapport(state, g, record);
  return price;
}

/** The reply belongs to a present, reserved attendant. It is evidence of an
 * actual invitation, and cannot become a sale if needs change mid-sentence. */
export function recordVendorRefusal(state: LiveState, g: Golfer, offer: VendorOffer, vendorName?: string) {
  if (!g.courseId || g.refreshment?.hole === offer.hole || !state.vendors?.some(v => v.id === offer.vendorId
    && v.guestId === g.id && v.courseId === g.courseId && Math.hypot(v.pos.x - g.pos.x, v.pos.y - g.pos.y) <= 3)) return;
  const record: Refreshment = { id: [state.seed, state.bookingWeek ?? 0, state.dayIndex, g.id, "bev", offer.hole].join("-"),
    guestId: g.id, guest: g.name, personId: g.personId, courseId: g.courseId, holeId: offer.holeId, hole: offer.hole,
    minute: state.dayMinute, result: offer.result, item: offer.item, amount: 0, vendorId: offer.vendorId,
    ...(vendorName && { vendorName }), ...(offer.midHole && { shotNumber: offer.midHole.shotNumber }) };
  g.refreshment = record;
  state.refreshments = [record, ...(state.refreshments ?? [])].slice(0, 48);
  if (record.result === "limit" && state.pace) state.pace.serviceRefusals++;
  applyVendorRapport(state, g, record);
}

export type CourseRemark =
  | "oneTurn" | "almostIn" | "longRead" | "wayOut" | "spareBall" | "spareSleeve" | "enjoyRound"
  | "meetOnFirst" | "getTees" | "warmUp" | "firstSwing" | "againSoon" | "rematch" | "bench"
  | "sit" | "nextTee" | "honors" | "roll" | "findOut" | "race" | "keepUp"
  | "welcome" | "again" | "fairway" | "sand" | "drive" | "striped" | "rough" | "green"
  | "recover" | "distance" | "thanks" | "drink"
  | "request" | "served" | "snack" | "hungry" | "thirsty" | "coldWater" | "waterStop"
  | "parched" | "ice" | "sandwich" | "stomach" | "lunch" | "crumbs" | "hill"
  | "downhill" | "slowDown" | "noRush" | "shoes" | "clubhouse" | "lead" | "allYours"
  | "nextClub" | "deciding" | "spot" | "both" | "pace" | "promise" | "pastCup"
  | "closeCall" | "heldBreath" | "rollIn" | "nailedIt" | "fineTouch" | "longWalk";

/** The captions run off the live clock and expire across a seek. Skipping a
 * caption never loses a receipt or refires the transaction on reload. */
export function courseRemark(g: Golfer, minute: number): CourseRemark | undefined {
  if (g.finished || g.ball || g.segments[g.segIndex]?.kind === "flight") return;
  if (g.snack && minute >= g.snack.minute && minute < g.snack.minute + 3) return "snack";
  const drink = g.refreshment;
  if (drink?.result === "served" && minute >= drink.minute) {
    if (drink.vendorName || drink.vendorId) return g.detour?.kind === "cart" && g.detour.hole === drink.hole
      ? g.detour.phase === "return" ? "thanks" : g.detour.phase === "service" ? "drink" : undefined
      : undefined;
    if (minute < drink.minute + 5) return minute < drink.minute + 1.35 ? "drink" : "served";
  }
  if (drink?.result === "unavailable" && minute >= drink.minute && minute < drink.minute + 3) return "request";
  const need = g.needRemark;
  if (need && minute >= need.minute && minute < need.minute + 1.5) {
    if (!need.repeat) return need.kind;
    const lines = need.kind === "thirsty" ? ["coldWater", "waterStop", "parched", "ice"] as const
      : ["sandwich", "stomach", "lunch", "crumbs"] as const;
    return lines[(g.id + need.repeat - 1) % lines.length];
  }
  const shot = g.sharedShot;
  if (!shot || minute < shot.minute || minute >= shot.minute + 5) return;
  const reply = minute >= shot.minute + 2.5;
  if ((g.personId === shot.hitterId) !== reply) return;
  if (reply) {
    if (shot.previous) return "again";
    if (["sand", "rough", "deep_rough"].includes(shot.surface)) return "recover";
    return g.archetype === "pro" || g.archetype === "lowHandicap" ? "distance" : "thanks";
  }
  if (shot.fairwayExtended) return "fairway";
  if (shot.previous) return "welcome";
  if (shot.surface === "fairway") return "striped";
  if (shot.surface === "rough" || shot.surface === "deep_rough") return "rough";
  if (shot.surface === "green") return "green";
  return shot.surface === "sand" ? "sand" : "drive";
}


/** One regular can ask a previous playing partner to share a time. Both
 * must independently qualify to return. Trade only an anonymous open seat,
 * retaining every tee time, price, group size and all other reservations. */
export function inviteReturningPair(arrivals: Arrival[], regulars: readonly { id: string; name: string }[], preferredHost?: Arrival) {
  for (const host of preferredHost ? [preferredHost] : arrivals) {
    const shot = host.lastSharedShot;
    if (!host.personId || !host.groupId || !host.name || host.tournament || !shot || shot.courseId !== host.courseId
      || !regulars.some(p => p.id === host.personId)) continue;
    const partner = regulars.find(p => p.id === shot.partnerId && p.id !== host.personId);
    if (!partner) continue;
    const guest = arrivals.find(a => a.personId === partner.id && !a.tournament && a.courseId === host.courseId);
    // Already sharing a time is not a referral.
    if (guest && guest.groupId === host.groupId) continue;
    host.invitedPartner = { id: partner.id, name: partner.name };
    if (!guest || !sameEncounter(host.personId, shot, guest.personId, guest.lastSharedShot)) return;
    const seat = arrivals.find(a => !a.personId && !a.tournament && a.courseId === host.courseId && a.groupId === host.groupId);
    if (!seat) return;
    host.invitedPartner.accepted = true;
    const oldGuest = { ...guest };
    arrivals[arrivals.indexOf(guest)] = { ...seat, atMinute: guest.atMinute, groupId: guest.groupId };
    arrivals[arrivals.indexOf(seat)] = { ...oldGuest, atMinute: seat.atMinute, groupId: seat.groupId };
    return;
  }
}

/** Only the actual spawn batch can confirm a joint start. Keep it on the
 * booking so that one partner leaving early cannot erase the encounter. */
export function confirmJointStart(batch: readonly Arrival[], golfers: readonly Golfer[]) {
  const host = batch.find(a => a.invitedPartner?.accepted && a.personId && a.groupId && !a.tournament);
  if (!host?.invitedPartner) return;
  const started = (id: string) => golfers.some(g => g.personId === id && !g.tournamentId
    && g.groupId === host.groupId && g.courseId === host.courseId);
  if (started(host.personId!) && started(host.invitedPartner.id)) host.invitedPartner.startedTogether = true;
}

export function invitationStatus(state: Pick<LiveState, "arrivals" | "groups">) {
  const host = state.arrivals.find(a => a.invitedPartner && a.personId && a.groupId && !a.tournament);
  if (!host?.invitedPartner || !host.name) return;
  const invite = host.invitedPartner;
  const together = state.arrivals.some(a => a.personId === invite.id && !a.tournament
    && a.groupId === host.groupId && a.courseId === host.courseId && a.personId !== host.personId);
  const stage = invite.startedTogether ? "arrived" : !invite.accepted ? "invited" : together ? "accepted" : "separate";
  return { host: host.name, partner: invite.name, stage } as const;
}
