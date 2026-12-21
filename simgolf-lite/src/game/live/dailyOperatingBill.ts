import { economicPressureForWorld, getEffectiveBalance } from "../balance/experience";
import type { World } from "../models/types";
import type { TurfPriority } from "../seasons/types";

const DAYS_PER_WEEK = 7;

/** The ledger and live estimate share the same rates, tax base and order of operations. */
export function dailyOperatingBill(input: {
  operatingWorld: World;
  rounds: number;
  revenue: number;
  biomeCosts: number;
  turfPriority: TurfPriority;
  propertyCosts: number;
  charterMultiplier: number;
  paceCosts: number;
  mobilityOperatingCosts: number;
}) {
  const { operatingWorld, rounds, revenue, paceCosts, mobilityOperatingCosts } = input;
  const BALANCE = getEffectiveBalance(economicPressureForWorld(operatingWorld));
  // ---- Costs (per-day slice of weekly overhead + per-round variable) ----
  const staffCost = (BALANCE.ops.staffCostPerLevel * operatingWorld.staffLevel) / DAYS_PER_WEEK;
  const marketingCost =
    (BALANCE.ops.marketingCostPerLevel * operatingWorld.marketingLevel) / DAYS_PER_WEEK;
  const maintenanceCost = operatingWorld.maintenanceBudget / DAYS_PER_WEEK;
  const overhead = BALANCE.overhead;
  const overheadTotal =
    (overhead.insurance + overhead.utilities + overhead.admin + overhead.baseStaff) /
    DAYS_PER_WEEK;

  const laborPerRound = Math.max(
    BALANCE.variableCosts.laborPerRoundMin,
    BALANCE.variableCosts.laborPerRoundBase -
      operatingWorld.staffLevel * BALANCE.variableCosts.laborPerRoundStaffBonusPerLevel
  );
  const laborVariable = rounds * laborPerRound;
  const consumablesVariable = rounds * BALANCE.variableCosts.consumablesPerRound;
  const merchantFees = revenue * BALANCE.variableCosts.merchantFeeRate;

  const presentationCost = input.turfPriority === "presentation" ? 65 : input.turfPriority === "recovery" ? 38 : 20;
  const costsPreTax =
    staffCost + marketingCost + maintenanceCost + overheadTotal +
    laborVariable + consumablesVariable + merchantFees + input.biomeCosts + presentationCost;

  const profitPreTax = revenue - costsPreTax;
  const tax =
    BALANCE.tax.enabled && profitPreTax > 0 ? profitPreTax * BALANCE.tax.profitTaxRate : 0;
  const sharedCosts = (costsPreTax + tax + input.propertyCosts) * input.charterMultiplier;
  const costs = sharedCosts + paceCosts + mobilityOperatingCosts;
  return { maintenanceCost, sharedCosts, costs };
}
