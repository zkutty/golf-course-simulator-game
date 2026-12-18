import type { ConcessionTransaction, ConcessionSource, Course, WeekResult, World } from "../models/types";
import { translateCurrent } from "../../i18n/core";
import { mulberry32, randInt } from "../../utils/rng";
import { demandBreakdown, satisfactionBreakdown, satisfactionScore } from "./score";
import { scoreCourseHoles } from "./holes";
import { terrainMaintenanceWeight } from "../models/terrainEconomics";
import { treeCareTiles } from "../geometry/treeFootprint";
import { isCoursePlayable } from "./isCoursePlayable";
import { stepLoanWeek, totalWeeklyPayments } from "./loans";
import { economicPressureForWorld, getEconomicPressure, getEffectiveBalance } from "../balance/experience";
import { distressExhausted, hitsLiquidityTrap } from "./runState";
import { withEvaluatedObjectives } from "../objectives/evaluate";
import { operatingCourseViews } from "../models/courseLayouts";
import { developedOwnedTileCount } from "../estate/estate";
import { courseLayouts } from "../models/courseLayouts";
import { advanceCampaign } from "../campaign/campaign";
import {
  quoteDailyBiomeOperatingCosts,
  scaleBiomeOperatingCosts,
} from "../models/biomeOperatingCosts";
import {
  absoluteDayFor,
  biomeClimatePhenologyForDay,
  seasonalState,
  weatherForDay,
} from "../seasons/seasons";
import {
  advanceSurfaceCareDay,
  surfaceCareConditionSummary,
  surfaceCareWaterCostMultiplier,
  type SurfaceCareDayReport,
} from "../conditions/surfaceCare";
import {
  advanceGreenKeepingDay,
  requiredGreenKeepingBudget,
  type GreenKeepingReport,
} from "../greens/greenMaintenance";
import { createGreenProgram } from "../greens/greenSurface";
import {
  applyRelaxedRecoverySettlement,
  preflightRelaxedRecoveryPeriod,
  type RelaxedRecoveryDisposition,
} from "../operations/commands";

function uncommittedWeekResult(): WeekResult {
  return {
    visitors: 0,
    revenue: 0,
    costs: 0,
    profit: 0,
    avgSatisfaction: 0,
    reputationDelta: 0,
    visitorNoise: 0,
  };
}

function advanceSurfaceCareWeek(
  course: Course,
  world: World,
  visitors: number,
): { course: Course; summary: NonNullable<WeekResult["surfaceCare"]> } {
  const operations = seasonalState(world, course, 0).operations;
  const baseRounds = Math.floor(Math.max(0, visitors) / 7);
  const remainder = Math.max(0, visitors) % 7;
  const reports: SurfaceCareDayReport[] = [];
  let nextCourse = course;
  for (let day = 0; day < 7; day++) {
    const absoluteDay = absoluteDayFor(world.week, day);
    const weather = weatherForDay(
      world.runSeed,
      nextCourse.theme ?? "parkland",
      absoluteDay,
    );
    const commit = advanceSurfaceCareDay({
      course: nextCourse,
      world,
      absoluteDay,
      weather,
      climate: biomeClimatePhenologyForDay(
        nextCourse.theme ?? "parkland",
        absoluteDay,
      ),
      turfPriority: operations.turfPriority,
      waterPolicy: operations.waterPolicy,
      drainageLevel: operations.drainageLevel,
      rounds: baseRounds + (day < remainder ? 1 : 0),
    });
    nextCourse = commit.course;
    reports.push(commit.report);
  }
  const last = reports[reports.length - 1];
  return {
    course: nextCourse,
    summary: {
      days: reports.length,
      zones: last.zones,
      totalDemand: reports.reduce((sum, report) => sum + report.totalDemand, 0),
      totalAllocated: reports.reduce((sum, report) => sum + report.totalAllocated, 0),
      totalIrrigationDemand: reports.reduce(
        (sum, report) => sum + report.totalIrrigationDemand,
        0,
      ),
      totalIrrigationApplied: reports.reduce(
        (sum, report) => sum + report.totalIrrigationApplied,
        0,
      ),
      elevatedWaterDemand: reports.reduce(
        (sum, report) => sum + report.elevatedWaterDemand,
        0,
      ),
      elevatedWaterApplied: reports.reduce(
        (sum, report) => sum + report.elevatedWaterApplied,
        0,
      ),
      averageCondition: reports.reduce(
        (sum, report) => sum + report.overallCondition,
        0,
      ) / reports.length,
      tournamentReadiness: last.tournamentReadiness,
      repairRequiredZones: last.repairRequiredZones,
    },
  };
}

function advanceGreenKeepingWeek(
  course: Course,
  world: World,
  visitors: number,
): {
  course: Course;
  summary: GreenKeepingReport & {
    days: number;
    averageSatisfactionDelta: number;
    averagePaceMinutesDelta: number;
  };
} {
  const operations = seasonalState(world, course, 0).operations;
  const baseRounds = Math.floor(Math.max(0, visitors) / 7);
  const remainder = Math.max(0, visitors) % 7;
  const reports: GreenKeepingReport[] = [];
  let nextCourse = course;
  for (let day = 0; day < 7; day++) {
    const absoluteDay = absoluteDayFor(world.week, day);
    const commit = advanceGreenKeepingDay({
      course: nextCourse,
      world,
      absoluteDay,
      weather: weatherForDay(world.runSeed, nextCourse.theme ?? "parkland", absoluteDay),
      drainageLevel: operations.drainageLevel,
      waterPolicy: operations.waterPolicy,
      rounds: baseRounds + (day < remainder ? 1 : 0),
      closedHoleIds: operations.closedHoleIds,
    });
    nextCourse = commit.course;
    reports.push(commit.report);
  }
  const last = reports[reports.length - 1];
  return {
    course: nextCourse,
    summary: {
      ...last,
      days: reports.length,
      averageSatisfactionDelta: reports.reduce((sum, report) => sum + report.satisfactionDelta, 0) / reports.length,
      averagePaceMinutesDelta: reports.reduce((sum, report) => sum + report.paceMinutesDelta, 0) / reports.length,
    },
  };
}

function tickWeekSingle(
  course: Course,
  world: World,
  seed = 1234,
  concessionTransactions: ConcessionTransaction[] = [],
  advanceCare = true,
  finalizeCommit = true,
): { world: World; course: Course; result: WeekResult; recoveryDisposition: RelaxedRecoveryDisposition } {
  const rng = mulberry32(seed + world.week);
  // Difficulty-resolved balance (ZKU-165): identity for normal.
  const pressure = economicPressureForWorld(world);
  const BALANCE = getEffectiveBalance(pressure);

  const playable = isCoursePlayable(course);

  // Demand breakdown drives visitors (now potentially segmented)
  const dBreak = demandBreakdown(course, world);

  // Visitors driven by demand; add randomness
  const d = dBreak.demandIndex; // ~0..1.2
  const baseVisitors =
    dBreak.segments?.totalBaseVisitors ??
    (BALANCE.visitors.baseFloor + Math.round(BALANCE.visitors.scale * d));
  const visitorNoise = Math.round(randInt(rng, BALANCE.visitors.noiseMin, BALANCE.visitors.noiseMax) * dBreak.priceConversion);
  const demandVisitors = playable
    ? Math.max(0, baseVisitors + visitorNoise)
    : randInt(rng, 0, BALANCE.visitors.testingRoundsMax);

  // Capacity constraint: weekly rounds capped by playable holes
  const holeSummary0 = scoreCourseHoles(course);
  const playableHoles = holeSummary0.holes.filter((h) => h.isComplete && h.isValid).length;
  const capacity = playableHoles * BALANCE.capacity.roundsPerPlayableHolePerWeek;
  const visitors = playable ? Math.min(demandVisitors, capacity) : demandVisitors;
  const turnaways = playable ? Math.max(0, demandVisitors - capacity) : 0;
  const surfaceCare = advanceCare
    ? advanceSurfaceCareWeek(course, world, visitors)
    : undefined;
  const greenKeeping = advanceCare
    ? advanceGreenKeepingWeek(surfaceCare?.course ?? course, world, visitors)
    : undefined;

  const avgSatBase = satisfactionScore(course, world); // 0..100

  // Revenue: visitors * price, but satisfaction affects repeat visits (baked into rep later)
  const greenFeeRevenue = playable ? visitors * course.baseGreenFee : visitors * BALANCE.visitors.testingRoundFee;
  const concessionRevenue = concessionTransactions.reduce((sum, tx) => sum + tx.amount, 0);
  const byConcession = concessionTransactions.reduce<Partial<Record<ConcessionSource, number>>>((totals, tx) => {
    totals[tx.buildingType] = (totals[tx.buildingType] ?? 0) + tx.amount;
    return totals;
  }, {});
  const revenue = greenFeeRevenue + concessionRevenue;

  // Costs
  const operatingCourses = courseLayouts(course).filter((layout) => layout.state === "open" && layout.publishedHoleIds.length > 0).length;
  const staffCost = BALANCE.ops.staffCostPerLevel * world.staffLevel + Math.max(0, operatingCourses - 1) * BALANCE.ops.perAdditionalOperatingCourseStaff;
  const marketingCost = BALANCE.ops.marketingCostPerLevel * world.marketingLevel;
  const maintenanceCost = world.maintenanceBudget;

  // Fixed weekly overhead (applies even with 0 visitors)
  const overhead = { ...BALANCE.overhead };
  const overheadTotal = overhead.insurance + overhead.utilities + overhead.admin + overhead.baseStaff;

  // Required maintenance grows with traffic and premium turf mix.
  const totalWeight0 = treeCareTiles(course).reduce(
    (acc, terrain) => acc + terrainMaintenanceWeight(terrain, course.theme),
    0,
  );
  const avgWeight0 = totalWeight0 / (course.tiles.length || 1);
  const balancedGreenBudget = requiredGreenKeepingBudget(course, createGreenProgram("balanced"));
  const greenProgramPremium = requiredGreenKeepingBudget(course) - balancedGreenBudget;
  const requiredMaintenance =
    BALANCE.requiredMaintenance.base +
    developedOwnedTileCount(course) * BALANCE.requiredMaintenance.perDevelopedTile +
    Math.max(0, operatingCourses - 1) * BALANCE.requiredMaintenance.perAdditionalOperatingCourse +
    visitors * avgWeight0 * BALANCE.requiredMaintenance.perVisitorK +
    greenProgramPremium;
  const maintShortfall = requiredMaintenance - maintenanceCost; // >0 underfunded

  // Variable costs per round + merchant fees
  const laborPerRound = Math.max(
    BALANCE.variableCosts.laborPerRoundMin,
    BALANCE.variableCosts.laborPerRoundBase -
      world.staffLevel * BALANCE.variableCosts.laborPerRoundStaffBonusPerLevel
  );
  const laborVariable = visitors * laborPerRound;
  const consumablesVariable = visitors * BALANCE.variableCosts.consumablesPerRound;
  const merchantFees = revenue * BALANCE.variableCosts.merchantFeeRate;
  const variableTotal = laborVariable + consumablesVariable + merchantFees;

  const quotedDailyBiomeEconomy = quoteDailyBiomeOperatingCosts({
    course,
    season: world.seasonal?.calendar.season,
    currentWeather: world.seasonal?.currentWeather,
    publishedForecast: world.seasonal?.forecast,
    policy: world.seasonal?.operations.waterPolicy,
    drainageLevel: world.seasonal?.operations.drainageLevel,
    costMult: getEconomicPressure(pressure).terrainCostMult,
  });
  const dailyWaterMultiplier = surfaceCare
    ? surfaceCareWaterCostMultiplier({
      totalIrrigationApplied:
        surfaceCare.summary.totalIrrigationApplied / Math.max(1, surfaceCare.summary.days),
      elevatedWaterApplied:
        surfaceCare.summary.elevatedWaterApplied / Math.max(1, surfaceCare.summary.days),
    })
    : 1;
  const elevatedDailyWaterCost =
    quotedDailyBiomeEconomy.waterCost * (dailyWaterMultiplier - 1);
  const dailyBiomeEconomy = elevatedDailyWaterCost > 0
    ? {
      ...quotedDailyBiomeEconomy,
      waterCost: quotedDailyBiomeEconomy.waterCost + elevatedDailyWaterCost,
      total: quotedDailyBiomeEconomy.total + elevatedDailyWaterCost,
    }
    : quotedDailyBiomeEconomy;
  const biomeEconomy = scaleBiomeOperatingCosts(dailyBiomeEconomy, 7);
  const nonLoanCosts =
    staffCost + marketingCost + maintenanceCost + overheadTotal + biomeEconomy.total;

  const paymentDue = totalWeeklyPayments(world.loans ?? []);
  const canPayLoan = world.cash + revenue - nonLoanCosts >= paymentDue;
  const loanPaid = canPayLoan ? paymentDue : 0;
  const missedLoanPayment = !canPayLoan && paymentDue > 0;
  const loans = (world.loans ?? []).map((l) => stepLoanWeek(l, { pay: canPayLoan }));

  const costs = nonLoanCosts + variableTotal + loanPaid;
  const profitPreTax = revenue - costs;
  const tax = BALANCE.tax.enabled && profitPreTax > 0 ? profitPreTax * BALANCE.tax.profitTaxRate : 0;
  const profit = profitPreTax - tax;

  // Distress / bankruptcy rules
  const nextCashRaw = world.cash + profit;
  const liquidityTrap = hitsLiquidityTrap(nextCashRaw);
  const prevDistress = world.distressWeeks ?? 0;
  let nextDistress =
    nextCashRaw < 0 ? Math.min(BALANCE.distress.weeksToBankrupt, prevDistress + 1) : 0;
  if (missedLoanPayment) nextDistress = Math.min(BALANCE.distress.weeksToBankrupt, nextDistress + 1); // shorten distress timer
  const bankrupt = liquidityTrap || distressExhausted(nextDistress);

  // Condition update: maintenance pushes up, wear pushes down
  const totalWeight = totalWeight0;
  const avgWeight = avgWeight0;
  // more visitors + higher-maintenance terrain => more wear
  const wearBase = (visitors / BALANCE.condition.wearDivisor) * avgWeight;
  const wearShortfall =
    maintShortfall > 0
      ? BALANCE.requiredMaintenance.wearShortfallMult *
        Math.min(1, maintShortfall / Math.max(1, requiredMaintenance))
      : 0;
  const wear = Math.min(BALANCE.condition.wearCap, wearBase + wearShortfall);

  // Maintenance recovery uses required baseline plus diminishing returns on excess.
  const effectiveMaintSpend =
    maintenanceCost <= requiredMaintenance
      ? maintenanceCost
      : requiredMaintenance +
        (maintenanceCost - requiredMaintenance) * BALANCE.requiredMaintenance.excessEffectiveness;
  const maintEffect = Math.min(
    BALANCE.condition.maintEffectCap,
    effectiveMaintSpend / BALANCE.condition.maintEffectDivisor
  );
  const legacyCondition = clamp01(course.condition - wear + maintEffect);
  const nextCondition = surfaceCare?.summary.zones
    ? surfaceCareConditionSummary(surfaceCare.course).overallCondition
    : legacyCondition;

  // Satisfaction penalty if maintenance is underfunded
  const satPenalty =
    maintShortfall > 0 ? Math.min(12, (maintShortfall / Math.max(1, requiredMaintenance)) * 12) : 0;
  const avgSat = Math.max(0, Math.min(100, avgSatBase - satPenalty + (greenKeeping?.summary.averageSatisfactionDelta ?? 0)));

  // Reputation update: satisfaction moves it
  const raw = (avgSat - BALANCE.reputation.satPivot) / BALANCE.reputation.satDivisor;
  // Slow recovery vs decline
  const shaped =
    raw >= 0 ? raw * BALANCE.reputation.recoveryMult : raw * BALANCE.reputation.declineMult;
  const unclamped = Math.round(shaped);
  const maintRepPenalty =
    maintShortfall > 0 ? -Math.round((maintShortfall / 1000) * BALANCE.requiredMaintenance.repPenaltyPer1000) : 0;
  const soldOutBonus =
    turnaways > 0 && avgSat >= BALANCE.capacity.soldOutSatMin ? BALANCE.capacity.soldOutRepBonus : 0;
  const repDelta = clamp(
    unclamped +
      (missedLoanPayment ? BALANCE.reputation.missedLoanPaymentPenalty : 0) +
      maintRepPenalty +
      soldOutBonus,
    -BALANCE.reputation.capPerWeek,
    BALANCE.reputation.capPerWeek
  );
  const nextRep = clamp(world.reputation + repDelta, 0, 100);
  const reputationMomentum =
    repDelta > 0
      ? "Reputation improving slowly"
      : repDelta < 0
        ? "Reputation slipping"
        : "Reputation steady";

  const holes = holeSummary0;
  const sBreak = satisfactionBreakdown(course, world);
  const tips = buildExplainabilityTips(holes);
  if (!playable) {
    tips.unshift("Course not playable yet → visitors are limited to testing rounds. Finish 9 valid holes, keep condition/playability up.");
  }
  const topIssues = buildTopIssues(holes);

  const nextCourse = {
    ...(greenKeeping?.course ?? surfaceCare?.course ?? course),
    condition: clamp01(nextCondition),
  };
  const nextWorldBase: World = {
    ...world,
    week: world.week + 1,
    cash: nextCashRaw,
    reputation: nextRep,
    distressWeeks: nextDistress,
    isBankrupt: world.isBankrupt || bankrupt,
    lastWeekProfit: profit,
    loans,
  };
  const weeklyWeatherSeverity = Math.max(...Array.from({ length: 7 }, (_, day) =>
    weatherForDay(world.runSeed, nextCourse.theme ?? "parkland", absoluteDayFor(world.week, day)).severity));
  const recoveryCommit = finalizeCommit ? applyRelaxedRecoverySettlement(nextCourse, world, nextWorldBase, {
    source: "weekly",
    weatherSeverity: weeklyWeatherSeverity,
    condition: nextCourse.condition,
  }) : undefined;
  const settledWorld = recoveryCommit ? recoveryCommit.world : nextWorldBase;
  // Objective/campaign authority runs only after any same-commit Relaxed
  // liquidity recovery. Multi-course aggregation finalizes once below.
  const objectiveWorld = finalizeCommit ? withEvaluatedObjectives(nextCourse, settledWorld, {
    rounds: visitors,
    profit,
    weekCompleted: world.week,
    holeSummary: holeSummary0,
  }) : settledWorld;
  const nextWorld = finalizeCommit ? advanceCampaign(nextCourse, objectiveWorld) : objectiveWorld;

  return {
    course: nextCourse,
    world: nextWorld,
    recoveryDisposition: recoveryCommit?.disposition ?? "noop",
    result: {
      visitors,
      capacity: playable ? capacity : undefined,
      turnaways: turnaways > 0 ? turnaways : undefined,
      revenue,
      revenueBreakdown: {
        greenFees: greenFeeRevenue,
        concessions: concessionRevenue,
        byConcession,
        transactions: concessionTransactions,
      },
      costs,
      profit,
      biomeEconomy,
      tax: tax > 0 ? tax : undefined,
      variableCosts: {
        labor: laborVariable,
        consumables: consumablesVariable,
        merchantFees,
        total: variableTotal,
      },
      overhead: { ...overhead, total: overheadTotal },
      maintenance: { required: requiredMaintenance, budget: maintenanceCost, shortfall: maintShortfall },
      avgSatisfaction: avgSat,
      reputationDelta: repDelta,
      reputationMomentum,
      visitorNoise,
      demand: dBreak,
      satisfaction: sBreak,
      tips,
      topIssues,
      maintenancePressure: { totalWeight, avgWeight, wear },
      ...(surfaceCare ? { surfaceCare: surfaceCare.summary } : {}),
      ...(greenKeeping ? { greenKeeping: greenKeeping.summary } : {}),
    },
  };
}

export function tickWeek(
  course: Course,
  world: World,
  seed = 1234,
  concessionTransactions: ConcessionTransaction[] = []
): { world: World; course: Course; result: WeekResult; recoveryDisposition: RelaxedRecoveryDisposition } {
  const recoveryPreflight = preflightRelaxedRecoveryPeriod(world, { source: "weekly" });
  if (recoveryPreflight.disposition !== "ready") {
    return {
      course,
      world,
      result: uncommittedWeekResult(),
      recoveryDisposition: recoveryPreflight.disposition,
    };
  }
  const views = operatingCourseViews(course);
  if (views.length <= 1) return tickWeekSingle(views[0]?.course ?? course, world, seed, concessionTransactions);

  const rows = views.map(({ layout, course: view }, index) => ({
    layout,
    output: tickWeekSingle(
      view,
      world,
      seed + index * 104729,
      index === 0 ? concessionTransactions : [],
      false,
      false,
    ),
  }));
  const primary = rows[0].output;
  const visitors = rows.reduce((sum, row) => sum + row.output.result.visitors, 0);
  const capacity = rows.reduce((sum, row) => sum + (row.output.result.capacity ?? 0), 0);
  const turnaways = rows.reduce((sum, row) => sum + (row.output.result.turnaways ?? 0), 0);
  const revenue = rows.reduce((sum, row) => sum + row.output.result.revenue, 0);
  const variableCosts = rows.reduce((sum, row) => sum + (row.output.result.variableCosts?.total ?? 0), 0);
  const surfaceCare = advanceSurfaceCareWeek(course, world, visitors);
  const greenKeeping = advanceGreenKeepingWeek(surfaceCare.course, world, visitors);
  const waterMultiplier = surfaceCareWaterCostMultiplier({
    totalIrrigationApplied:
      surfaceCare.summary.totalIrrigationApplied / Math.max(1, surfaceCare.summary.days),
    elevatedWaterApplied:
      surfaceCare.summary.elevatedWaterApplied / Math.max(1, surfaceCare.summary.days),
  });
  const elevatedWaterCost =
    (primary.result.biomeEconomy?.waterCost ?? 0) * (waterMultiplier - 1);
  const sharedCosts =
    primary.result.costs
    - (primary.result.variableCosts?.total ?? 0)
    + elevatedWaterCost;
  const costs = sharedCosts + variableCosts;
  const taxRate = getEffectiveBalance(economicPressureForWorld(world)).tax;
  const preTax = revenue - costs;
  const tax = taxRate.enabled && preTax > 0 ? preTax * taxRate.profitTaxRate : 0;
  const profit = preTax - tax;
  const weightedSatisfaction = visitors
    ? rows.reduce((sum, row) => sum + row.output.result.avgSatisfaction * row.output.result.visitors, 0) / visitors
    : 0;
  let allocatedShared = 0;
  const perCourse = rows.map(({ layout, output }, index) => {
    const share = visitors ? output.result.visitors / visitors : 1 / rows.length;
    const shared = index === rows.length - 1 ? sharedCosts - allocatedShared : Math.round(sharedCosts * share * 100) / 100;
    allocatedShared += shared;
    const rowCosts = shared + (output.result.variableCosts?.total ?? 0);
    return {
      courseId: layout.id,
      courseName: layout.name,
      attendance: output.result.visitors,
      turnaways: output.result.turnaways ?? 0,
      capacity: output.result.capacity ?? 0,
      revenue: output.result.revenue,
      costs: rowCosts,
      profit: output.result.revenue - rowCosts,
      avgSatisfaction: output.result.avgSatisfaction,
    };
  });
  // Put aggregate tax on the final course so per-course profit reconciles.
  if (perCourse.length) perCourse[perCourse.length - 1].profit -= tax;
  const aggregateCourse = {
    ...greenKeeping.course,
    condition: surfaceCare.summary.zones
      ? surfaceCareConditionSummary(surfaceCare.course).overallCondition
      : primary.course.condition,
  };
  const aggregateCash = world.cash + profit;
  const BALANCE = getEffectiveBalance(economicPressureForWorld(world));
  const aggregateDistress = aggregateCash < 0
    ? Math.min(BALANCE.distress.weeksToBankrupt, Math.max((world.distressWeeks ?? 0) + 1, primary.world.distressWeeks))
    : 0;
  const aggregateWorldBase: World = {
    ...primary.world,
    cash: aggregateCash,
    lastWeekProfit: profit,
    distressWeeks: aggregateDistress,
    isBankrupt: world.isBankrupt || hitsLiquidityTrap(aggregateCash) || distressExhausted(aggregateDistress),
  };
  const weeklyWeatherSeverity = Math.max(...Array.from({ length: 7 }, (_, day) =>
    weatherForDay(world.runSeed, aggregateCourse.theme ?? "parkland", absoluteDayFor(world.week, day)).severity));
  const recoveryCommit = applyRelaxedRecoverySettlement(aggregateCourse, world, aggregateWorldBase, {
    source: "weekly",
    weatherSeverity: weeklyWeatherSeverity,
    condition: aggregateCourse.condition,
  });
  const settledWorld = recoveryCommit.world;
  const objectiveWorld = withEvaluatedObjectives(aggregateCourse, settledWorld, {
    rounds: visitors,
    profit,
    weekCompleted: world.week,
    holeSummary: scoreCourseHoles(aggregateCourse),
  });
  const aggregateWorld = advanceCampaign(aggregateCourse, objectiveWorld);
  return {
    course: aggregateCourse,
    world: aggregateWorld,
    recoveryDisposition: recoveryCommit.disposition,
    result: {
      ...primary.result,
      visitors,
      capacity,
      turnaways: turnaways || undefined,
      revenue,
      revenueBreakdown: {
        ...primary.result.revenueBreakdown!,
        greenFees: rows.reduce((sum, row) => sum + (row.output.result.revenueBreakdown?.greenFees ?? 0), 0),
        concessions: concessionTransactions.reduce((sum, tx) => sum + tx.amount, 0),
      },
      costs,
      profit,
      tax: tax || undefined,
      variableCosts: { ...(primary.result.variableCosts ?? { labor: 0, consumables: 0, merchantFees: 0, total: 0 }), total: variableCosts },
      ...(primary.result.biomeEconomy ? {
        biomeEconomy: elevatedWaterCost > 0
          ? {
            ...primary.result.biomeEconomy,
            waterCost: primary.result.biomeEconomy.waterCost + elevatedWaterCost,
            total: primary.result.biomeEconomy.total + elevatedWaterCost,
          }
          : primary.result.biomeEconomy,
      } : {}),
      avgSatisfaction: weightedSatisfaction,
      perCourse,
      surfaceCare: surfaceCare.summary,
      greenKeeping: greenKeeping.summary,
    },
  };
}

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}
function clamp(x: number, a: number, b: number) {
  return Math.max(a, Math.min(b, x));
}

function buildExplainabilityTips(holes: ReturnType<typeof scoreCourseHoles>) {
  const tips: string[] = [];

  const incomplete = holes.holes.filter((h) => !h.isComplete).length;
  if (incomplete > 0) tips.push(translateCurrent("tip.incomplete", { n: incomplete }));

  const complete = holes.holes.filter((h) => h.isComplete);
  const worst = complete
    .slice()
    .sort((a, b) => a.overallHoleScore - b.overallHoleScore)
    .slice(0, 2);

  for (const h of worst) {
    const s = h.corridor.samples || 1;
    const waterFrac = (h.corridor.water + h.corridor.wetland) / s;
    const sandFrac = (h.corridor.sand + h.corridor.waste_area * .7) / s;
    const roughFrac = h.corridor.rough / s;
    const holeNo = h.holeIndex + 1;

    if (waterFrac >= 0.12) {
      tips.push(translateCurrent("tip.waterLine", { hole: holeNo }));
      continue;
    }
    if (roughFrac >= 0.6) {
      tips.push(translateCurrent("tip.roughLine", { hole: holeNo }));
      continue;
    }
    if (h.difficultyScore >= 78 && h.effectiveDistance >= 28 && waterFrac + sandFrac >= 0.08) {
      tips.push(translateCurrent("tip.unfair", { hole: holeNo }));
      continue;
    }
    if (h.aestheticsScore < 45 && waterFrac + sandFrac >= 0.08) {
      tips.push(translateCurrent("tip.aestheticsLine", { hole: holeNo }));
      continue;
    }
    if (h.playabilityScore < 55) {
      tips.push(translateCurrent("tip.lowPlayability", { hole: holeNo }));
      continue;
    }
  }

  // Global patterns (deterministic)
  const hard = complete.filter((h) => h.difficultyScore >= 75).length;
  if (hard >= 3) tips.push(translateCurrent("tip.severalHard"));

  const waterHeavyCount = complete.filter((h) => ((h.corridor.water + h.corridor.wetland) / (h.corridor.samples || 1)) > 0.18).length;
  if (waterHeavyCount >= 3) tips.push(translateCurrent("tip.waterHeavy"));

  const avgAest =
    complete.length === 0 ? 0 : complete.reduce((acc, h) => acc + h.aestheticsScore, 0) / complete.length;
  if (avgAest < 45) tips.push(translateCurrent("tip.lowAesthetics"));

  return tips.slice(0, 3);
}

function buildTopIssues(holes: ReturnType<typeof scoreCourseHoles>) {
  const issues: string[] = [];

  const incomplete = holes.holes.filter((h) => !h.isComplete).length;
  if (incomplete > 0) issues.push(`You have ${incomplete} incomplete holes — place tee + green for each hole.`);

  const blocked = holes.holes.filter(
    (h) => h.isComplete && !h.isValid && h.issues.some((m) => m.includes("No playable route"))
  );
  for (const h of blocked.slice(0, 2)) {
    issues.push(
      `Hole ${h.holeIndex + 1}: route is blocked (no playable path) — reduce water blocking or add a fairway corridor.`
    );
  }

  const completeValid = holes.holes.filter((h) => h.isComplete && h.isValid);
  const worst = completeValid.slice().sort((a, b) => a.overallHoleScore - b.overallHoleScore).slice(0, 3);

  for (const h of worst) {
    const s = h.corridor.samples || 1;
    const waterFrac = (h.corridor.water + h.corridor.wetland) / s;
    const sandFrac = (h.corridor.sand + h.corridor.waste_area * .7) / s;
    const roughFrac = h.corridor.rough / s;
    const deepRoughFrac = h.corridor.deep_rough / s;
    const holeNo = h.holeIndex + 1;

    if (waterFrac >= 0.12) {
      issues.push(`Hole ${holeNo}: water sits on the playable path — move it off the corridor or add a safe dogleg.`);
      continue;
    }
    if (deepRoughFrac >= 0.18) {
      issues.push(`Hole ${holeNo}: deep rough is on the playable path — carve a fairway line (keep deep rough off-path).`);
      continue;
    }
    if (roughFrac + deepRoughFrac >= 0.65) {
      issues.push(`Hole ${holeNo}: too much rough on the playable path — paint fairway along the route.`);
      continue;
    }
    if (sandFrac >= 0.14) {
      issues.push(`Hole ${holeNo}: lots of sand on the playable path — shift bunkers to the sides for aesthetics without punishment.`);
      continue;
    }
  }

  // Par distribution sanity (encourage variety)
  const pars = completeValid.map((h) => h.par);
  if (pars.length >= 6) {
    const counts = new Map<number, number>();
    for (const p of pars) counts.set(p, (counts.get(p) ?? 0) + 1);
    const distinct = counts.size;
    const maxCount = Math.max(...counts.values());
    if (distinct === 1 || maxCount >= 7) {
      const common = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      issues.push(`Par variety is low (mostly par ${common}) — mix in shorter and longer holes to improve variety.`);
    }
  }

  // De-duplicate and cap
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const s of issues) {
    if (seen.has(s)) continue;
    seen.add(s);
    deduped.push(s);
  }
  return deduped.slice(0, 3);
}
