import { economicPressureForWorld, getEconomicPressure } from "../balance/experience";
import { quoteDailyBiomeOperatingCosts } from "../models/biomeOperatingCosts";
import type { Course, World } from "../models/types";
import { normalizePropertyCourse, normalizePropertyEnterprise, parkingOverflowCost, propertyAccessCapacity, propertyDailyUpkeep } from "../property/property";
import { activeWeather, charterDefinition, seasonalState } from "../seasons/seasons";
import { dailyOperatingBill } from "./dailyOperatingBill";
import type { publicBookings } from "./publicBookings";

/** Keep terrain and property scans out of the simulation clock. */
export function estimateDailyUpkeep(course: Course, world: World, day: number) {
  const season = seasonalState(world, course, day);
  const biome = quoteDailyBiomeOperatingCosts({
    course, season: season.calendar.season, currentWeather: activeWeather(world, course, day),
    publishedForecast: season.forecast, policy: season.operations.waterPolicy,
    drainageLevel: season.operations.drainageLevel,
    costMult: getEconomicPressure(economicPressureForWorld(world)).terrainCostMult,
  });
  return {
    biomeCosts: biome.total,
    capacity: propertyAccessCapacity(course, world),
    propertyCosts: propertyDailyUpkeep(normalizePropertyCourse(course.property), normalizePropertyEnterprise(world.enterprise)),
    turfPriority: season.operations.turfPriority,
    charterMultiplier: charterDefinition(season.charter).benefits.operatingCostMultiplier,
  };
}

export function closingEstimate(world: World, upkeep: ReturnType<typeof estimateDailyUpkeep>,
  bookings: NonNullable<ReturnType<typeof publicBookings>>, receipts: number, starts: number, mobilityOperatingCosts: number) {
  const revenue = receipts + bookings.bookedFees;
  const rounds = starts + bookings.bookedStarts;
  const { costs } = dailyOperatingBill({
    ...upkeep, operatingWorld: world, revenue, rounds,
    propertyCosts: upkeep.propertyCosts + parkingOverflowCost(rounds, upkeep.capacity),
    paceCosts: bookings.paceCosts, mobilityOperatingCosts,
  });
  // The live balance already includes collected fees, sales and purchases.
  // Only uncollected bookings and the closing bill remain to be applied.
  const closingCash = world.cash + bookings.bookedFees - costs;
  return { receipts, bookedFees: bookings.bookedFees, costs, net: revenue - costs, closingCash };
}
