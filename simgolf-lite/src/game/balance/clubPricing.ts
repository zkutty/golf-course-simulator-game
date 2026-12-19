import type { BuildingType, Course, EconomicPressure, Estate, EstateParcel } from "../models/types";

// A saved run owns its price book. Missing means original, including old
// scenario recipes. Changing this default only affects future player starts.
export type PriceBook = "original" | "club-v1";
export const DEFAULT_FRIENDLY_PRICES: PriceBook = "club-v1";
export const CLUB_PRICES = {
  startingCash: 7_250,
  constructionDivisor: 40,
  firstParcel: 1_000,
  reserve: 500,
  permits: { snack_bar: 50, pro_shop: 125 },
} as const;

export function newGamePrices(pressure: EconomicPressure, original = false): PriceBook {
  return pressure === "friendly" && !original ? DEFAULT_FRIENDLY_PRICES : "original";
}

export function permitPrice(course: Pick<Course, "buildings">, type: BuildingType, prices?: PriceBook) {
  if (prices !== "club-v1" || (type !== "snack_bar" && type !== "pro_shop")) return undefined;
  if (course.buildings.some(b => b.type === type)) return undefined;
  return CLUB_PRICES.permits[type];
}

export function parcelPrice(estate: Estate, parcel: EstateParcel, prices?: PriceBook) {
  const first = prices === "club-v1" && estate.ownedParcelIds.length === 1
    && estate.ownedParcelIds[0] === estate.starterParcelId
    && parcel.adjacentParcelIds.includes(estate.starterParcelId);
  return first ? Math.min(CLUB_PRICES.firstParcel, parcel.appraisal.total) : parcel.appraisal.total;
}
