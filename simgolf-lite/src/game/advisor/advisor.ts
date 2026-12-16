import type { Course, WeekResult, World } from "../models/types";
import type { AdvisorFrequency } from "../onboarding/profile";
import { scoreCourseHoles } from "../sim/holes";
import type { Translator } from "../../i18n/context";
import { translate } from "../../i18n/core";
import { formatCurrency, formatNumber } from "../../i18n/format";
import { tournamentCalendar } from "../tournaments/tournaments";
import type { TournamentRequirementId } from "../tournaments/types";
import type { MessageKey } from "../../i18n/catalog";
import { analyzeArchitecture } from "../architecture/architecture";
import { courseLayouts } from "../models/courseLayouts";
import { systemControlEnvelope, type AdvancedSystemId } from "../experience/systemControl";

export type AdvisorExpression = "neutral" | "pleased" | "worried" | "excited";
export type AdvisorPriority = "hint" | "info" | "celebration" | "warning";
export type AdvisorManagementTarget = "pricing" | "maintenance" | "property" | "tournaments" | "land";

export interface AdvisorMessage {
  id: string;
  title: string;
  body: string;
  expression: AdvisorExpression;
  priority: AdvisorPriority;
  holeIndex?: number;
  /** Routes advice to an existing authoritative management surface. */
  managementTarget?: AdvisorManagementTarget;
  /** Present only when an actual recovery receipt supports an offered takeover. */
  takeControlSystem?: AdvancedSystemId;
  systemControl?: {
    profile: string;
    automated: number;
    manual: number;
    overrides: number;
  };
}
const priorityRank: Record<AdvisorPriority, number> = { hint: 0, info: 1, celebration: 2, warning: 3 };

export function advisorMessages(
  course: Course,
  world: World,
  last: WeekResult | undefined,
  previous: WeekResult | undefined,
  t: Translator = (key, params) => translate("en", key, params),
): AdvisorMessage[] {
  const messages: AdvisorMessage[] = [];
  const holes = scoreCourseHoles(course, "overview");
  const valid = holes.holes.filter((hole) => hole.isComplete && hole.isValid);
  const weeklyExpenses = Math.max(1, last?.costs ?? world.maintenanceBudget + world.staffLevel * 500);
  const invalidEvent = tournamentCalendar(world).events.find((event) => event.status === "scheduled" && event.warning);
  const architecture = course.estate && valid.length >= 9 ? analyzeArchitecture(course) : null;
  const control = systemControlEnvelope(world);
  const latestRecovery = control.recovery?.latest;
  if (latestRecovery) {
    const preferredSystem: AdvancedSystemId | undefined = latestRecovery.reasons.includes("poor-turf")
      ? "maintenance"
      : latestRecovery.reasons.includes("cash-deficit")
        ? "property"
        : undefined;
    const offeredSystem = preferredSystem
      && latestRecovery.automatedDomains.includes(preferredSystem)
      && control.systems.find((system) => system.id === preferredSystem)?.mode === "automated"
      ? preferredSystem
      : undefined;
    messages.push({
      id: `relaxed-recovery-${latestRecovery.id}`,
      title: t("advisor.recovery.title"),
      body: t("advisor.recovery.body", {
        relief: formatCurrency(latestRecovery.relief),
        outstanding: formatCurrency(latestRecovery.outstandingAdvance),
      }),
      expression: "pleased",
      priority: "info",
      ...(offeredSystem ? { takeControlSystem: offeredSystem } : {}),
    });
  }

  if (architecture && architecture.total < 55 && architecture.warnings.length) {
    messages.push({
      id: `architecture-${course.activeCourseId ?? "primary"}`,
      title: t("advisor.architecture.title"),
      body: t("advisor.architecture.body", { course: course.name, score: Math.round(architecture.total) }),
      expression: "worried",
      priority: "info",
      holeIndex: architecture.warnings[0].holeIds[0] ? course.holes.findIndex((hole) => hole.id === architecture.warnings[0].holeIds[0]) : undefined,
    });
  }
  const strategicRecommendation = architecture?.strategic
    ? architecture.strategic.holes.flatMap((hole) => hole.strategyWarnings.map((warning) => ({ hole, warning }))).sort((a, b) => a.hole.strategicScore - b.hole.strategicScore)[0]
    : undefined;
  if (architecture && strategicRecommendation) {
    messages.push({
      id: `strategic-${strategicRecommendation.hole.holeId}-${world.week}`,
      title: t("advisor.strategy.title"),
      body: t("advisor.strategy.body", { course: course.name, detail: strategicRecommendation.warning, cohorts: strategicRecommendation.hole.favoredCohorts.length ? strategicRecommendation.hole.favoredCohorts.join(", ") : "ordinary golfers" }),
      expression: "neutral",
      priority: "info",
      holeIndex: course.holes.findIndex((hole) => hole.id === strategicRecommendation.hole.holeId),
    });
  }
  if (course.estate && course.estate.ownedParcelIds.length < course.estate.parcels.length && valid.length >= 9 && courseLayouts(course).length === 1 && world.reputation >= 50 && world.cash >= 45_000) {
    messages.push({ id: "expansion-ready", title: t("advisor.expansion.title"), body: t("advisor.expansion.body"), expression: "pleased", priority: "info", managementTarget: "land" });
  }

  if (invalidEvent) {
    const unmet = invalidEvent.currentQualification?.requirements.find((item) => !item.passed);
    const requirementKey = (id: TournamentRequirementId): MessageKey => `tournament.requirement.${id}` as MessageKey;
    const localizedWarning = unmet
      ? `${t(requirementKey(unmet.id))} — ${t("tournament.currentRequired", { current: unmet.current, required: unmet.required })}`
      : invalidEvent.warning!;
    messages.push({
      id: `tournament-warning-${invalidEvent.id}-${invalidEvent.warning}`,
      title: t("advisor.tournament.title"),
      body: t("advisor.tournament.body", { event: invalidEvent.name, warning: localizedWarning }),
      expression: "worried",
      priority: "warning",
      managementTarget: "tournaments",
    });
  }

  if (world.cash < weeklyExpenses * 2) {
    messages.push({
      id: `cash-runway-${world.week}`,
      title: t("advisor.cash.title"), body: t("advisor.cash.body"),
      expression: "worried",
      priority: "warning",
      managementTarget: "pricing",
    });
  }
  if (course.condition < 0.55) {
    messages.push({
      id: `condition-${world.week}`,
      title: t("advisor.condition.title"), body: t("advisor.condition.body"),
      expression: "worried",
      priority: "warning",
      managementTarget: "maintenance",
    });
  }
  if (last && last.profit > 0 && (previous?.profit ?? 0) <= 0) {
    // Match the rounded weekly report. A profitable week can still feel rough for guests.
    const satisfaction = Math.round(last.avgSatisfaction);
    const mixed = last.visitors > 0 && satisfaction < 50;
    const profit = formatCurrency(last.profit);
    messages.push({
      id: `first-profit-${world.week}`,
      title: mixed ? t("advisor.mixedProfit.title") : t("advisor.profit.title"),
      body: mixed
        ? t("advisor.mixedProfit.body", { profit, satisfaction: formatNumber(satisfaction) })
        : t("advisor.profit.body", { profit }),
      expression: mixed ? "neutral" : "excited",
      priority: mixed ? "info" : "celebration",
    });
  }
  if ((last?.turnaways ?? 0) > 0) {
    messages.push({
      id: `turnaways-${world.week}`,
      title: t("advisor.turnaways.title"), body: t("advisor.turnaways.body", { count: formatNumber(last!.turnaways!) }),
      expression: "pleased",
      priority: "info",
      managementTarget: "property",
    });
  }
  const worst = valid.slice().sort((a, b) => a.overallHoleScore - b.overallHoleScore)[0];
  if (worst && Math.round(worst.overallHoleScore) <= 55) {
    const holeIndex = holes.holes.indexOf(worst);
    messages.push({
      id: `weak-hole-${holeIndex}-${world.week}`,
      title: t("advisor.weakHole.title", { hole: formatNumber(holeIndex + 1) }), body: t("advisor.weakHole.body"),
      expression: "worried",
      priority: "info",
      holeIndex,
    });
  }
  if (!last && valid.length < 9) {
    messages.push({
      id: `finish-course-${valid.length}`,
      title: t("advisor.finish.title"), body: t("advisor.finish.body", { count: formatNumber(valid.length) }),
      expression: "neutral",
      priority: "hint",
    });
  }
  const context = {
    profile: control.profile,
    automated: control.systems.filter((system) => system.mode === "automated").length,
    manual: control.systems.filter((system) => system.mode === "manual").length,
    overrides: control.systems.filter((system) => system.override).length,
  };
  return messages
    .sort((a, b) => priorityRank[b.priority] - priorityRank[a.priority])
    .map((message) => ({ ...message, systemControl: context }));
}

export function allowsMessage(frequency: AdvisorFrequency, message: AdvisorMessage): boolean {
  if (frequency === "off") return false;
  if (frequency === "important") return message.priority === "warning" || message.priority === "celebration";
  if (frequency === "normal") return message.priority !== "hint";
  return true;
}
