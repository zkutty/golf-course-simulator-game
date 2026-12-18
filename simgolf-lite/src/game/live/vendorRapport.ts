import { stableGolferSeed } from "./capabilities";
import type { Refreshment } from "./courseEncounters";
import type { Golfer, LiveState } from "./types";
import { mulberry32 } from "../../utils/rng";

/** Public patrols prefix the payroll ID with a course. Keep the same character
 * on a practice round and after a transfer or a name change. */
export function vendorStyle(id: string) {
  const role = stableGolferSeed(id.slice(id.indexOf("/") + 1), 0) % 8;
  return role < 2 ? "oldTimer" : role >= 5 ? "charmer" : "neighbor";
}

/** A smile, a fumble and a gratuity are consequences of an actual handoff.
 * No draws from the shot or demand stream, and no tips in course receipts. */
export function applyVendorRapport(state: LiveState, g: Golfer, receipt: Refreshment) {
  const id = receipt.vendorId;
  if (!id || receipt.tip || receipt.reaction || !state.vendors?.some(v =>
    v.id === id && v.courseId === g.courseId && v.guestId === g.id)) return;
  const character = vendorStyle(id);
  const identity = g.personId ?? [state.seed, state.dayIndex, g.id].join("/");
  const chemistry = mulberry32(stableGolferSeed(identity + "/" + id, 0));
  const moment = mulberry32(stableGolferSeed(receipt.id + "/" + id, 0));
  const served = receipt.result === "served";
  const adult = ["casual", "senior", "lowHandicap", "tourist", "pro"].includes(g.archetype);
  const spark = served && adult && character === "charmer" && chemistry() < .55 && chemistry() < .65;
  if (character === "oldTimer" && moment() < .56) {
    receipt.reaction = moment() < .5 ? "doubleTake" : "chuckle";
  } else if (spark && moment() < .65) {
    receipt.reaction = moment() < .5 ? "salute" : "flourish";
  }
  if (!served || !adult || receipt.amount <= 0 || !Number.isFinite(g.wallet) || g.wallet < 1) return;
  const chance = .08 + .35 * g.personality.spendPropensity + (spark ? .42 : 0);
  if (moment() >= chance) return;
  const tip = Math.min(Math.floor(g.wallet), Math.max(1, Math.round(receipt.amount * (spark ? .3 : .12))), 5);
  receipt.tip = tip;
  g.wallet -= tip;
  g.spent += tip;
}
