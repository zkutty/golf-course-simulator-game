import { mulberry32 } from "../../utils/rng";
import type { GolferNeeds } from "./golferNeeds";

export interface RefreshmentDemandContext {
  /** Keep this identity fixed across stops; another offer is not another draw. */
  seed: number;
  minutesSinceDrink?: number;
  beer?: boolean;
}

/** Rebuild personal appetite and price tolerance from a separate, stable stream.
 * Checking another shot, changing speed or reloading cannot reroll a purchase.
 * Heat increases the supplied thirst gauge, while a recent drink still lasts. */
export function refreshmentDemand(needs: GolferNeeds, spendPropensity: number,
  { seed, minutesSinceDrink = Infinity, beer = false }: RefreshmentDemandContext) {
  const rng = mulberry32(seed ^ 0x4e52a971);
  const appetite = rng(), value = rng(), lasting = rng();
  const spend = Number.isFinite(spendPropensity) ? Math.max(0, Math.min(1, spendPropensity)) : 0;
  const demand = beer ? Math.max(needs.thirst, needs.hunger * .75) : needs.thirst;
  const repeat = Number.isFinite(minutesSinceDrink);
  const threshold = 48 + 20 * appetite - 14 * spend + (repeat ? 8 : 0);
  const drinkLasts = 28 + 18 * (1 - spend) + 14 * lasting;
  return {
    wants: minutesSinceDrink >= drinkLasts && demand >= threshold,
    // Even a price-conscious thirsty guest can buy a modestly priced drink.
    // A broad personal value range leaves a small premium-buying tail.
    budget: 1.5 + 3 * spend + 13 * value * value + demand * .02 + (beer ? 1.5 : 0),
  };
}
