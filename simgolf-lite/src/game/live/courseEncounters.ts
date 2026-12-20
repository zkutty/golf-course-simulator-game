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
  const witness = state.golfers.find(g => g.personId && g.personId !== hitter.personId && !g.finished
    && g.groupId === hitter.groupId && g.courseId === hitter.courseId && !g.tournamentId && !g.sharedShot
    && g.segments[g.segIndex]?.holeId === holeId && g.segments[g.segIndex]?.kind !== "flight"
    && Math.hypot(g.pos.x - segment.from.x, g.pos.y - segment.from.y) < 2);
  if (!witness?.personId) return;
  const x = Math.round(motion.physicalRest.point.x), y = Math.round(motion.physicalRest.point.y);
  if (x < 0 || y < 0 || x >= course.width || y >= course.height) return;
  const surface = course.tiles[y * course.width + x];
  const prior = hitter.lastSharedShot;
  const repeated = prior?.partnerId === witness.personId && prior.holeId === holeId && prior.courseId === hitter.courseId
    && witness.lastSharedShot?.partnerId === hitter.personId && witness.lastSharedShot.holeId === holeId
    && witness.lastSharedShot.courseId === hitter.courseId && witness.lastSharedShot.encounterId === prior.encounterId;
  const changed = repeated && prior.x < course.width && prior.y < course.height && course.tiles[prior.y * course.width + prior.x] === "fairway"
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
}

/** A pass is an opportunity, not guaranteed revenue. The last pass of a
 * short round can happen at the walk off the green, never after departure. */
export function offerRefreshment(state: LiveState, g: Golfer, policy: CourseOperations["beverage"]): number {
  const hole = g.scoredHoles, total = g.holePar.length;
  const holeId = g.holeIds?.[hole - 1];
  if (!holeId || !g.courseId || g.finished || !hole || !policy.passes || !Number.isFinite(policy.price) || policy.price <= 0 || policy.menu === "off"
    || g.refreshment?.hole === hole || g.tournamentId) return 0;
  const passes = Math.min(total, policy.passes);
  let onRoute = false;
  for (let i = 0; i < passes; i++) {
    if (Math.ceil((i + .5) * total / passes) === hole) onRoute = true;
  }
  if (!onRoute) return 0;
  const elapsed = state.dayMinute - (g.groupStartedAt ?? 0);
  const covered = (state.beverageCoverageByCourse?.[g.courseId] ?? 0) > 0;
  const heat = Math.max(0, (state.weather?.daily.temperatureF ?? 70) - 72);
  const urgency = Math.min(1, elapsed / 55 + heat / 65 + g.personality.spendPropensity * .45);
  const recent = state.dayMinute - (g.lastRefreshmentAt ?? -Infinity) < 28;
  const price = policy.price;
  const beer = policy.menu === "beer_wine" && g.archetype !== "junior";
  const result: ServiceResult = recent || urgency < .32 ? "satisfied"
    : !covered ? "unavailable"
      : price > g.wallet || price > 6 + g.personality.spendPropensity * 15 + urgency * 4 ? "cost"
        : beer && (g.alcoholUnits ?? 0) >= policy.alcoholLimit ? "limit" : "served";
  // Someone who did not want a drink cannot have declined a non-existent cart.
  if (!covered && result === "satisfied") return 0;
  const id = [state.seed, state.bookingWeek ?? 0, state.dayIndex, g.id, "bev", hole].join("-");
  const record: Refreshment = { id, guestId: g.id, guest: g.name, personId: g.personId, hole, holeId, courseId: g.courseId,
    minute: state.dayMinute, result, item: beer ? "beer" : "refreshment", amount: result === "served" ? price : 0 };
  g.refreshment = record;
  state.refreshments = [record, ...(state.refreshments ?? [])].slice(0, 48);
  if (result !== "served") {
    if (result === "limit" && state.pace) state.pace.serviceRefusals++;
    return 0;
  }
  g.lastRefreshmentAt = state.dayMinute;
  g.wallet -= price;
  g.spent += price;
  g.drinksServed = (g.drinksServed ?? 0) + 1;
  g.hospitalityDelay = (g.hospitalityDelay ?? 0) + 2;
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
  return price;
}

export type CourseRemark = "welcome" | "again" | "fairway" | "sand" | "drive" | "striped" | "rough" | "green" | "recover" | "distance" | "thanks" | "drink" | "request" | "served";

/** The captions run off the live clock and expire across a seek. Skipping a
 * caption never loses a receipt or refires the transaction on reload. */
export function courseRemark(g: Golfer, minute: number): CourseRemark | undefined {
  if (g.finished || g.ball || g.segments[g.segIndex]?.kind === "flight") return;
  const drink = g.refreshment;
  if (drink?.result === "served" && minute >= drink.minute && minute < drink.minute + 5) {
    return minute < drink.minute + 1.35 ? "drink" : "served";
  }
  if (drink?.result === "unavailable" && minute >= drink.minute && minute < drink.minute + 3) return "request";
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
export function inviteReturningPair(arrivals: Arrival[], regulars: readonly { id: string; name: string }[]) {
  for (const host of arrivals) {
    const shot = host.lastSharedShot;
    if (!host.personId || !host.groupId || !host.name || host.tournament || !shot || shot.courseId !== host.courseId
      || !regulars.some(p => p.id === host.personId)) continue;
    const partner = regulars.find(p => p.id === shot.partnerId && p.id !== host.personId);
    if (!partner) continue;
    const guest = arrivals.find(a => a.personId === partner.id && !a.tournament && a.courseId === host.courseId);
    // Already sharing a time is not a referral.
    if (guest && guest.groupId === host.groupId) continue;
    host.invitedPartner = { id: partner.id, name: partner.name };
    if (!guest || guest.lastSharedShot?.encounterId !== shot.encounterId
      || guest.lastSharedShot.partnerId !== host.personId) return;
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
