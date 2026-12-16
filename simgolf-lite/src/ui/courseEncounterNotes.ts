import { translateCurrent as t } from "../i18n/core";
import { formatCurrency } from "../i18n/format";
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
