import { translateCurrent as t } from "../i18n/core";
import { formatCurrency } from "../i18n/format";
import type { Refreshment, SharedShot } from "../game/live/courseEncounters";

export function refreshmentNote(stop: Refreshment): string {
  return t(`live.cart.${stop.result}`, {
    guest: stop.guest, hole: stop.hole, item: t(`live.cart.${stop.item}`), amount: formatCurrency(stop.amount),
  });
}

export function sharedShotNote(shot: SharedShot): string {
  const visit = shot.fairwayExtended ? "live.pair.extended" : shot.previous ? "live.pair.recall" : null;
  const drive = shot.partnerId === shot.hitterId ? "live.pair.watched" : "live.pair.played";
  const facts = { partner: shot.partner, hole: shot.hole, lie: t(`opening.lie.${shot.surface}`) };
  return visit ? t(visit, facts) : t(drive, facts);
}
