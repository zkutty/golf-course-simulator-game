import type { Translator } from "../i18n/context";
import { translateCurrent as t } from "../i18n/core";
import { formatCurrency } from "../i18n/format";
import { lieLabel } from "./playerPro/lieLabel";
import { golferMemories } from "../game/livingClub/golferMemories";
import type { RegularGolfer } from "../game/livingClub/types";
import type { SnackStop } from "../game/live/golferNeeds";
import type { Refreshment, SharedShot } from "../game/live/courseEncounters";

export function refreshmentNote(stop: Refreshment): string {
  return t(`live.cart.${stop.result}`, {
    guest: stop.guest, hole: stop.hole, item: t(`live.cart.${stop.item}`), amount: formatCurrency(stop.amount),
  });
}

export function sharedShotNote(shot: SharedShot): string {
  return t(shot.fairwayExtended ? "live.pair.extended" : shot.previous ? "live.pair.recall" : "live.pair.first", {
    partner: shot.partner, hole: shot.hole,
  });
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
}

export function serviceTripLabel(trip: ServiceTrip, translate: Translator) {
  if (trip.phase === "outbound") {
    if (trip.kind === "snack") return translate("golfer.trip.snack");
    return trip.attendant ? translate("golfer.trip.named", { name: trip.attendant }) : translate("golfer.trip.cart");
  }
  if (trip.phase === "service") return translate(trip.kind === "snack" ? "golfer.trip.counter" : "golfer.trip.service");
  return translate(trip.phase === "return" ? "golfer.trip.return" : "golfer.trip.waiting");
}
