import { stableGolferSeed } from "../game/live/capabilities";
import { vendorStyle } from "../game/live/vendorRapport";
import type { Translator } from "../i18n/context";
import { translateCurrent as t } from "../i18n/core";
import { formatCurrency } from "../i18n/format";
import type { PaidArrival } from "../game/live/paidArrival";
import { lieLabel } from "./playerPro/lieLabel";
import { golferMemories } from "../game/livingClub/golferMemories";
import type { RegularGolfer } from "../game/livingClub/types";
import type { SnackStop } from "../game/live/golferNeeds";
import type { Refreshment, SharedShot } from "../game/live/courseEncounters";

export function arrivalNote(visit: PaidArrival): string {
  const party = visit.partySize > 1 ? visit.lead + " +" + (visit.partySize - 1) : visit.lead;
  return t(`live.arrival.${visit.stage}`, { party, total: formatCurrency(visit.total, "en", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) });
}

type ExchangeReceipt = Pick<Refreshment, "reaction" | "result" | "tip"> & Partial<Pick<Refreshment, "id" | "vendorId">>;

// The simulation reserves these two gestures for adults with chemistry.
// Reuse the receipt so the bubble, inspector and saved memory agree.
function reactionLine(id: string | undefined, receipt: ExchangeReceipt, translate: Translator) {
  const { reaction } = receipt;
  if (!reaction) return translate(receipt.tip ? "golfer.vendor.cool" : "practice.life.refreshment");
  if (receipt.id && id && receipt.vendorId === id && vendorStyle(id) === "charmer"
    && receipt.result === "served" && (reaction === "salute" || reaction === "flourish")) {
    const lines = reaction === "salute" ? ["thirstSmile", "thirstAgain"] as const : ["thirstNumber", "thirstIce"] as const;
    const choice = stableGolferSeed(receipt.id + "/banter", 0) % 4;
    if (choice < lines.length) return translate(`golfer.vendor.${lines[choice]}`);
  }
  return translate(`golfer.vendor.${reaction}`);
}

export function refreshmentNote(stop: Refreshment): string {
  const receipt = t(`live.cart.${stop.result}`, {
    guest: stop.guest, hole: stop.hole, item: t(`live.cart.${stop.item}`), amount: formatCurrency(stop.amount),
  });
  if (stop.result !== "served") {
    const note = stop.vendorName ? t("golfer.vendor.passed", { note: receipt, name: stop.vendorName }) : receipt;
    if (!stop.vendorId || stop.result === "unavailable") return note;
    const reply = vendorExchange(stop.vendorId, stop.vendorName, stop.guest, 0, "reply", t, stop);
    return note + " · “" + reply.text + "”";
  }
  const detail = stop.shotNumber == null ? receipt
    : [stop.guest, t("practice.people.event", { hole: stop.hole, shot: stop.shotNumber }),
      t(`live.cart.${stop.item}`), formatCurrency(stop.amount)].join(" · ");
  const name = stop.vendorName || t("golfer.vendor.role");
  const lines = [stop.vendorName ? t("golfer.vendor.memory", { note: detail, name }) : detail];
  if (stop.tip) lines.push(t("golfer.vendor.tip", { amount: formatCurrency(stop.tip), name }));
  if (stop.reaction) lines.push("“" + reactionLine(stop.vendorId, stop, t) + "”");
  return lines.join(" · ");
}

/** A passing employee never speaks for an unrelated golfer. Only a reserved
 * stop can invite someone over, and the handoff line follows service. */
export function vendorSpeech(name: string | undefined, guest: string, phase: "outbound" | "service",
  sequence: number, translate: Translator) {
  const offer = (["golfer.vendor.cold", "golfer.vendor.water", "golfer.vendor.break"] as const)[sequence % 3]!;
  return { name: name?.trim() || translate("golfer.vendor.role"),
    text: phase === "service" ? translate("golfer.vendor.hand", { guest }) : translate(offer) };
}

export function vendorExchange(id: string, name: string | undefined, guest: string, sequence: number,
  phase: "offer" | "reply" | "service" | "reaction", translate: Translator,
  receipt?: ExchangeReceipt) {
  const veteran = vendorStyle(id) === "oldTimer";
  if (phase === "reply") {
    const reason = receipt?.result;
    const joke = veteran && !!receipt?.reaction;
    const key = reason === "cost" ? (joke ? "dryCost" : "cost")
      : reason === "limit" ? (joke ? "dryLimit" : "limit") : joke ? "dryPass" : "satisfied";
    return { name: guest, text: translate(`golfer.vendor.${key}`) };
  }
  if (phase === "reaction") {
    return { name: guest, text: receipt ? reactionLine(id, receipt, translate) : translate("practice.life.refreshment") };
  }
  const line = vendorSpeech(name, guest, phase === "service" ? "service" : "outbound", sequence, translate);
  if (!veteran) return line;
  if (phase === "service" && receipt?.reaction === "doubleTake") return { ...line, text: translate("golfer.vendor.dry") };
  const keys = phase === "offer" ? ["ice", "knees", "retire"] as const : ["dry", "vintage", "caddie"] as const;
  return { ...line, text: translate(`golfer.vendor.${keys[sequence % keys.length]!}`) };
}

export function sharedShotNote(shot: SharedShot): string {
  const visit = shot.fairwayExtended ? "live.pair.extended" : shot.previous ? "live.pair.recall" : null;
  const drive = shot.partnerId === shot.hitterId ? "live.pair.watched" : "live.pair.played";
  const facts = { partner: shot.partner, hole: shot.hole, lie: t(`opening.lie.${shot.surface}`) };
  return visit ? t(visit, facts) : t(drive, facts);
}

export function snackNote(stop: SnackStop): string {
  return t("golfer.needs.snack", { hole: stop.hole, amount: formatCurrency(stop.amount) });
}

/** Prior visits belong to the persistent person, not the active tee sheet. */
export function golferMemoryLines(regular?: RegularGolfer, partnerId?: string): string[] {
  if (!regular) return [];
  const { partner, together, service, snack } = golferMemories(regular, partnerId);
  const lines: string[] = [];
  if (partner) lines.push(t("golfer.needs.together", {
    count: together, partner: partner.partner, hole: partner.hole, lie: lieLabel(partner.surface, t),
  }));
  // The same inspector also holds practice moments. Mark older receipts so
  // they cannot be mistaken for a purchase in the current round.
  if (snack) lines.push(t("golfer.needs.prior", { note: snackNote(snack) }));
  if (service) lines.push(t("golfer.needs.prior", { note: refreshmentNote(service) }));
  return lines;
}

export interface ServiceTrip {
  kind: "cart" | "snack";
  phase: "outbound" | "waiting" | "service" | "return";
  attendant?: string;
  midHole?: boolean;
}

export function serviceTripLabel(trip: ServiceTrip, translate: Translator) {
  if (trip.phase === "return" && trip.midHole) return translate("golfer.trip.ball");
  if (trip.phase === "outbound") {
    if (trip.kind === "snack") return translate("golfer.trip.snack");
    return trip.attendant ? translate("golfer.trip.named", { name: trip.attendant }) : translate("golfer.trip.cart");
  }
  if (trip.phase === "service") return translate(trip.kind === "snack" ? "golfer.trip.counter" : "golfer.trip.service");
  return translate(trip.phase === "return" ? "golfer.trip.return" : "golfer.trip.waiting");
}
