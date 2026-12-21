import { mulberry32 } from "../../utils/rng";
import { refreshmentDemand } from "./refreshmentDemand";
import type { CourseOperations } from "../models/types";
import type { Golfer, LiveState } from "./types";

/** Each gauge measures an unmet need. Zero is full, 100 is very hungry or thirsty. */
export interface GolferNeeds {
  hunger: number;
  thirst: number;
}

/** Give the operator a concrete remedy only when the relevant facts are
 * known. An unavailable pass and an unaffordable offer need different fixes. */
export function serviceHint(needs?: GolferNeeds, cart?: CourseOperations["beverage"], covered?: boolean,
  refusal?: "cost" | "limit"): "price" | "food" | "passes" | "staff" | undefined {
  if (!needs || refusal === "limit") return;
  if (refusal === "cost") return "price";
  if (needs.hunger >= 65 && needs.hunger > needs.thirst) return "food";
  if (!cart || needs.thirst < 50) return;
  if (cart.menu === "off" || cart.passes === 0) return "passes";
  if (covered === false) return "staff";
}

export interface SnackStop {
  hole: number;
  holeId: string;
  courseId: string;
  minute: number;
  amount: number;
}

const gauge = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;

export function validNeeds(value: unknown): value is GolferNeeds {
  const needs = value as GolferNeeds;
  return !!needs && gauge(needs.hunger) && gauge(needs.thirst);
}

export function validSnackStop(value: unknown): value is SnackStop {
  const snack = value as SnackStop;
  return !!snack && Number.isSafeInteger(snack.hole) && snack.hole > 0
    && [snack.holeId, snack.courseId].every(id => typeof id === "string" && id.length > 0 && id.length <= 512)
    && Number.isFinite(snack.minute) && snack.minute >= 0 && Number.isFinite(snack.amount) && snack.amount > 0;
}

/** A separate stream keeps the existing golfer, shot and shopping rolls intact. */
export function initialNeeds(seed: number): GolferNeeds {
  const rng = mulberry32(seed ^ 0x6b67a129);
  return { hunger: 14 + Math.floor(rng() * 32), thirst: 18 + Math.floor(rng() * 31) };
}

export function advanceNeeds(needs: GolferNeeds, minutes: number, temperatureF = 70): GolferNeeds {
  if (!(minutes > 0) || !Number.isFinite(minutes)) return needs;
  const heat = Number.isFinite(temperatureF) ? Math.min(35, Math.max(0, temperatureF - 72)) : 0;
  return {
    hunger: Math.min(100, needs.hunger + minutes * .31),
    thirst: Math.min(100, needs.thirst + minutes * (.55 + heat * .014)),
  };
}

/** Snack bars sell food and a drink. The licensed cart pairs beer with a snack. */
export function relieveNeeds(needs: GolferNeeds, item: "refreshment" | "beer" | "snack"): GolferNeeds {
  return {
    hunger: Math.max(0, needs.hunger - (item === "snack" ? 65 : item === "beer" ? 32 : 0)),
    thirst: Math.max(0, needs.thirst - (item === "snack" ? 48 : item === "beer" ? 44 : 60)),
  };
}

/** Keep existing stops when adding a pass. Split the longest unserved
 * stretch first, favouring the earlier one on ties. On a three-hole course
 * the second pass now adds the first hole without losing the turn. */
export function cartPassDue(hole: number, total: number, passes: number): boolean {
  if (!Number.isSafeInteger(hole) || !Number.isSafeInteger(total) || !Number.isSafeInteger(passes)
    || passes <= 0 || hole < 1 || hole > total) return false;
  if (passes >= total) return true;
  const gaps = [{ first: 1, last: total }];
  for (let i = 0; i < passes; i++) {
    let next = 0;
    for (let j = 1; j < gaps.length; j++) {
      if (gaps[j].last - gaps[j].first > gaps[next].last - gaps[next].first) next = j;
    }
    const { first, last } = gaps[next];
    const center = first + Math.floor((last - first) / 2);
    if (center === hole) return true;
    gaps.splice(next, 1, { first, last: center - 1 }, { first: center + 1, last });
  }
  return false;
}

function demand(needs: GolferNeeds, item: "snack" | "beer" | "refreshment") {
  if (item === "snack") return Math.max(needs.hunger, needs.thirst * .8);
  return item === "beer" ? Math.max(needs.thirst, needs.hunger * .75) : needs.thirst;
}

/** Willingness to pay is independent of the remaining cash in a public wallet. */
export function serviceBudget(needs: GolferNeeds, spendPropensity: number, item: "snack" | "beer" | "refreshment") {
  if (item !== "snack") return refreshmentDemand(needs, spendPropensity, { seed: 0, beer: item === "beer" }).budget;
  return 3 + 12 * spendPropensity + demand(needs, item) / 20;
}

export function wantsRefreshment(needs: GolferNeeds, spendPropensity: number, beer = false, repeat = false): boolean {
  return refreshmentDemand(needs, spendPropensity, { seed: 0, beer,
    ...(repeat && { minutesSinceDrink: 60 }) }).wants;
}

export function wantsSnack(needs: GolferNeeds, spendPropensity: number): boolean {
  return demand(needs, "snack") >= 32 - 12 * spendPropensity;
}

/** Waiting and playing consume the same game clock. Use its absolute minute
 * so a change of speed, a reload or a second service check cannot age someone twice. */
export function updateNeeds(state: LiveState, g: Golfer): GolferNeeds {
  const last = g.needsUpdatedAt ?? g.groupStartedAt ?? state.dayMinute;
  const needs = g.needs ?? initialNeeds(state.seed ^ g.id);
  g.needs = advanceNeeds(needs, state.dayMinute - last, state.weather?.daily.temperatureF);
  g.needsUpdatedAt = state.dayMinute;
  return g.needs;
}

/** A sustained shortage costs satisfaction once at each completed hole. */
export function noticeNeeds(g: Golfer, minute: number) {
  if (!g.needs || g.tournamentId) return;
  const { hunger, thirst } = g.needs;
  const shortage = Math.max(hunger, thirst) - 65;
  if (shortage <= 0) return;
  g.mood = Math.max(0, g.mood - shortage * .001);
  // The mood cost still accrues on every hole. Reminders are much rarer,
  // and only start over after service or a different need takes priority.
  const kind = hunger > thirst ? "hungry" : "thirsty";
  const prior = g.needRemark;
  if (prior?.kind === kind) {
    if (minute - prior.minute < 105) return;
    g.needRemark = { kind, minute, repeat: (prior.repeat ?? 0) % 4 + 1 };
  } else g.needRemark = { kind, minute };
}
