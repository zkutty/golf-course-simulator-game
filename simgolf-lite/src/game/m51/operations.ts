import { timeWalkingLegs } from "../live/walkingStyle";
import type { ConcessionTransaction, Course, Point, Terrain } from "../models/types";
import { adaptPathMovementRoute } from "../paths/pathMovementAdapter";
import { buildingEntrance } from "../models/buildings";
import type { Golfer, LiveState, Segment } from "../live/types";
import { mobilityRouteCacheKey, normalizeM51CourseMobilityState } from "./mobility";
import { getOriginalWalkPlan, attachOriginalWalkPlan } from "./timedItinerary";
import { TimedMobilityLegCache, mobilityGeometryVersion, planTimedMobilityLeg, createMobilityPresentationCanStep, type TimedMobilityLeg, type MobilityRouteConditions } from "./travelRouter";
import {
  MOBILITY_BUSINESS,
  type MobilityAssignment,
  type MobilityFleetUnit,
  type MobilityGroupSelection,
  type MobilityMode,
} from "./types";

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const cents = (value: number) => Math.round(value * 100) / 100;

const CART_PROTECTED_TERRAIN = new Set<Terrain>(["green", "tee", "sand", "water", "wetland"]);
const liveRouteCaches = new WeakMap<LiveState, TimedMobilityLegCache>();

function routeCache(state: LiveState): TimedMobilityLegCache {
  const existing = liveRouteCaches.get(state);
  if (existing) return existing;
  const created = new TimedMobilityLegCache();
  liveRouteCaches.set(state, created);
  return created;
}

function groupWalkingMinutes(golfers: Golfer[]): number {
  if (!golfers.length) return 0;
  return golfers.reduce((sum, golfer) => sum + golfer.segments.filter((segment) => segment.kind === "walk").reduce((total, segment) => total + segment.dur, 0), 0) / golfers.length;
}

function pathUtility(course: Course): number {
  const developed = course.tiles.filter((terrain) => terrain !== "rough" && terrain !== "deep_rough").length;
  if (!developed) return 0;
  return clamp(course.tiles.filter((terrain) => terrain === "path").length / Math.max(1, developed) * 5, 0, 1);
}

export function mobilityRouteConditions(state: LiveState): MobilityRouteConditions {
  const kind = state.weather?.daily.kind;
  if (kind === "heavy_rain" || kind === "storm") {
    return { weather: "cart_path_only", cartPathOnly: true, restrictionId: `${kind}:${state.weather?.daily.absoluteDay ?? state.dayIndex}` };
  }
  if (kind === "rain") return { weather: "wet", cartPathOnly: true, restrictionId: `rain:${state.weather?.daily.absoluteDay ?? state.dayIndex}` };
  return { weather: "dry", restrictionId: `dry:${state.weather?.daily.absoluteDay ?? state.dayIndex}` };
}

function demandScore(args: {
  mode: MobilityMode;
  golfers: Golfer[];
  course: Course;
  price: number;
  tier: number;
  serviceCoverage: number;
  walkingMinutes: number;
  pathUtility: number;
  weather: LiveState["weather"];
}): number {
  const averages = args.golfers.reduce((result, golfer) => ({
    spend: result.spend + golfer.personality.spendPropensity,
    price: result.price + golfer.personality.prefs.price,
    scenery: result.scenery + golfer.personality.prefs.scenery,
    pace: result.pace + (golfer.pacePreference ?? golfer.personality.pacePreference ?? .5),
    senior: result.senior + (golfer.archetype === "senior" ? 1 : 0),
  }), { spend: 0, price: 0, scenery: 0, pace: 0, senior: 0 });
  const divisor = Math.max(1, args.golfers.length);
  const spend = averages.spend / divisor;
  const priceTolerance = (averages.price / divisor + 1) / 2;
  const scenery = (averages.scenery / divisor + 1) / 2;
  const pace = averages.pace / divisor;
  const senior = averages.senior / divisor;
  const burden = clamp(args.walkingMinutes / 180, 0, 1);
  const value = clamp(args.course.condition * .65 + (1 - args.price / 250) * .35, 0, 1);
  const service = clamp((args.tier - 1) * .18 + args.serviceCoverage * .08, 0, .45);
  const heat = args.weather?.daily.kind === "heat" || args.weather?.daily.kind === "drought" ? 1 : 0;
  const wet = ["rain", "heavy_rain", "storm"].includes(args.weather?.daily.kind ?? "") ? 1 : 0;
  if (args.mode === "walk") return .52 + scenery * .16 + (1 - spend) * .08 - burden * .26 - heat * .16 + wet * .04;
  if (args.mode === "pushcart") return .32 + burden * .24 + spend * .12 + priceTolerance * .12 + value * .1 + service - wet * .03;
  return .25 + burden * .3 + pace * .12 + senior * .18 + spend * .13 + priceTolerance * .1 + value * .08 + args.pathUtility * .3 + service + heat * .22 - wet * .32;
}

function availableUnits(courseState: ReturnType<typeof normalizeM51CourseMobilityState>, live: NonNullable<LiveState["m51"]>, buildingId: string, mode: Exclude<MobilityMode, "walk">): MobilityFleetUnit[] {
  const reserved = new Set(live.assignments.filter((assignment) => assignment.status === "active" || assignment.status === "reserved").flatMap((assignment) => assignment.fleetUnitIds));
  return Object.values(courseState.fleet)
    .filter((unit) => unit.buildingId === buildingId && unit.mode === mode && unit.state === "available" && unit.condition > .15 && !reserved.has(unit.id))
    .sort((a, b) => compare(a.id, b.id));
}

function requiredUnits(mode: Exclude<MobilityMode, "walk">, groupSize: number): number {
  return mode === "pushcart" ? groupSize : Math.ceil(groupSize / 2);
}

function assignRiders(golfers: Golfer[], units: MobilityFleetUnit[], mode: Exclude<MobilityMode, "walk">): MobilityAssignment["riders"] {
  const ordered = [...golfers].sort((a, b) => a.id - b.id);
  return ordered.map((golfer, index) => {
    const unitIndex = mode === "pushcart" ? index : Math.floor(index / 2);
    return { golferId: golfer.id, fleetUnitId: units[unitIndex].id, seat: mode === "pushcart" ? 0 : index % 2 };
  });
}

const samePoint = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-7;
interface MobilitySourceGroup { sources: Segment[]; complete: boolean; from?: Point; to?: Point; }
function mobilitySourceGroups(segments: readonly Segment[]): MobilitySourceGroup[] {
  const result: MobilitySourceGroup[] = [];
  for (let i = 0; i < segments.length;) {
    const first = segments[i], plan = first.kind === "walk" && !first.concession ? getOriginalWalkPlan(first) : undefined;
    if (!plan) { result.push({ sources: [first], complete: false }); i++; continue; }
    let end = i + 1;
    while (end < segments.length && segments[end].kind === "walk" && !segments[end].concession
      && getOriginalWalkPlan(segments[end]) === plan && segments[end].holeIndex === first.holeIndex && segments[end].holeId === first.holeId) end++;
    const chunks = segments.slice(i, end), last = chunks.at(-1)!;
    const originals = plan.segments, originalFirst = originals[0];
    const complete = !!originalFirst && samePoint(first.from, plan.from) && samePoint(last.to, plan.to)
      && chunks.every((chunk, index) => !index || samePoint(chunks[index - 1].to, chunk.from))
      && samePoint(originalFirst.from, plan.from) && samePoint(originals.at(-1)!.to, plan.to)
      && originals.every((segment, index) => segment.kind === "walk" && !segment.concession
        && segment.holeIndex === first.holeIndex && segment.holeId === originalFirst.holeId
        && (!index || samePoint(originals[index - 1].to, segment.from)));
    if (!complete) { result.push(...chunks.map(segment => ({ sources: [segment], complete: false }))); i = end; continue; }
    const originalDuration = originals.reduce((sum, segment) => sum + segment.dur, 0);
    const currentDuration = chunks.reduce((sum, segment) => sum + segment.dur, 0);
    const scale = originalDuration > 0 ? currentDuration / originalDuration : 1;
    result.push({ complete: true, from: plan.from, to: plan.to, sources: originals.map(original => ({ ...original,
      from: { ...original.from }, to: { ...original.to }, holeId: first.holeId, dur: original.dur * scale })) });
    i = end;
  }
  return result;
}
interface CornerEvidence {
  source: Segment; leg: TimedMobilityLeg | null; duration: number; saved: number; offpath: number; chunks: Segment[];
}
/** Map each unchanged economic block onto a duration share of the fixed curve.
 * Every bend remains; allocations still use each original corner's own floor,
 * saved-minutes scalar and independent offpath rounding. */
function distributeCornerBudgets(records: readonly CornerEvidence[], from: Point, waypoints: readonly Point[], mode: MobilityMode): Segment[] | null {
  const points = [from, ...waypoints]; const lengths = points.slice(1).map((point, i) => Math.hypot(point.x - points[i].x, point.y - points[i].y));
  const cumulative = [0]; for (const length of lengths) cumulative.push(cumulative.at(-1)! + length);
  const totalLength = cumulative.at(-1)!, totalDuration = records.reduce((sum, record) => sum + record.duration, 0);
  if (!Number.isFinite(totalLength) || !Number.isFinite(totalDuration) || totalLength <= 1e-10 || totalDuration <= 0 || records.some(record => record.duration <= 0)) return null;
  const at = (s: number): Point => {
    let i = lengths.findIndex((length, index) => length > 0 && cumulative[index + 1] >= s - 1e-12);
    if (i < 0) i = lengths.length - 1;
    const t = lengths[i] > 0 ? Math.max(0, Math.min(1, (s - cumulative[i]) / lengths[i])) : 1;
    return { x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t };
  };
  const output: Segment[] = []; let elapsed = 0, start = 0;
  for (let r = 0; r < records.length; r++) {
    const record = records[r]; elapsed += record.duration;
    const end = r === records.length - 1 ? totalLength : elapsed / totalDuration * totalLength;
    if (end - start <= 1e-12) return null;
    const local = [at(start), ...points.filter((_, index) => cumulative[index] > start + 1e-12 && cumulative[index] < end - 1e-12), at(end)];
    const distances = local.slice(1).map((point, i) => Math.max(.0001, Math.hypot(point.x - local[i].x, point.y - local[i].y)));
    const blockDistance = distances.reduce((sum, value) => sum + value, 0);
    for (let i = 1; i < local.length; i++) {
      const share = distances[i - 1] / blockDistance;
      output.push({ ...record.source, from: { ...local[i - 1] }, to: { ...local[i] }, dur: record.duration * share,
        mobility: { requestedMode: mode, resolvedMode: record.leg!.resolvedMode, minutesSaved: record.saved * share,
          offPathTiles: Math.round(record.offpath * share) } });
    }
    start = end;
  }
  return output;
}
function composeCornerPresentations(records: readonly CornerEvidence[], course: Course, conditions: MobilityRouteConditions, geometryVersion: string, mode: MobilityMode): Segment[] {
  const output: Segment[] = [];
  for (let i = 0; i < records.length;) {
    const first = records[i];
    if (!first.leg || first.leg.cells.length < 2) { output.push(...first.chunks); i++; continue; }
    let end = i + 1;
    while (end < records.length) {
      const previous = records[end - 1].leg!, next = records[end].leg;
      if (!next || next.cells.length < 2 || next.resolvedMode !== first.leg.resolvedMode
        || !samePoint(previous.cells.at(-1)!, next.cells[0])) break;
      end++;
    }
    const run = records.slice(i, end), cells: Point[] = [];
    for (const record of run) record.leg!.cells.forEach((cell, index) => {
      // ONLY the adjacent seam duplicate is redundant. Later revisits remain.
      if (!index && cells.length && samePoint(cells.at(-1)!, cell)) return;
      cells.push({ ...cell });
    });
    const oldChunks = run.flatMap(record => record.chunks), from = first.source.from, to = run.at(-1)!.source.to;
    const match = adaptPathMovementRoute({ course, cells, from, to, waypoints: oldChunks.map(chunk => ({ ...chunk.to })), geometryVersion,
      canStep: createMobilityPresentationCanStep({ course, conditions }, first.leg.resolvedMode) });
    const accepted = match.alignedRuns > 0 && match.fallbackRuns === 0 && !!match.waypoints.length && samePoint(match.waypoints.at(-1)!, to);
    const composed = accepted ? distributeCornerBudgets(run, from, match.waypoints, mode) : null;
    output.push(...(composed ?? oldChunks)); i = end;
  }
  return output;
}

// Walking already has its final route. Preserve the per-corner budgets and
// symbol-backed route evidence without allocating virtual cart legs.
function walkingEvidence(golfer: Golfer) {
  let actualTravelMinutes = 0;
  const segments = golfer.segments.map((segment): Segment => {
    if (segment.kind !== "walk") return { ...segment };
    actualTravelMinutes += segment.dur;
    return { ...segment, mobility: { requestedMode: "walk", resolvedMode: "walk", minutesSaved: 0, offPathTiles: 0 } };
  });
  return { segments, actualTravelMinutes, walkingFallbackMinutes: 0, offPathTiles: 0 };
}

function travelEvidence(course: Course, state: LiveState, golfer: Golfer, mode: Exclude<MobilityMode, "walk">, geometryVersion: string): {
  segments: Segment[];
  actualTravelMinutes: number;
  walkingFallbackMinutes: number;
  offPathTiles: number;
} {
  const conditions = mobilityRouteConditions(state);
  let actualTravelMinutes = 0;
  let walkingFallbackMinutes = 0;
  let offPathTiles = 0;
  const routeCorner = (segment: Segment): CornerEvidence => {
    if (segment.kind !== "walk") {
      return { source: segment, leg: null, duration: segment.dur, saved: 0, offpath: 0, chunks: [{ ...segment }] };
    }
    const courseId = golfer.courseId ?? course.activeCourseId ?? "course-primary";
    const leg = planTimedMobilityLeg({
      course, courseId, layoutId: courseId, mode, from: segment.from, to: segment.to,
      conditions, geometryVersion, allowWalkFallback: true,
    }, routeCache(state));
    if (!leg || leg.cells.length < 2) {
      actualTravelMinutes += segment.dur;
      walkingFallbackMinutes += segment.dur;
      return { source: segment, leg, duration: segment.dur, saved: 0, offpath: 0,
        chunks: [{ ...segment, mobility: { requestedMode: mode, resolvedMode: "walk", minutesSaved: 0, offPathTiles: 0 } }] };
    }
    const resolved = leg.resolvedMode;
    const duration = Math.max(.01, leg.minutes);
    actualTravelMinutes += duration;
    if (resolved === "walk") walkingFallbackMinutes += duration;
    const legOffPath = resolved === "riding_cart"
      ? leg.cells.filter((point) => {
          const terrain = course.tiles[Math.round(point.y) * course.width + Math.round(point.x)];
          return terrain !== "path" && !CART_PROTECTED_TERRAIN.has(terrain);
        }).length
      : 0;
    offPathTiles += legOffPath;
    const waypoints = leg.waypoints.length ? leg.waypoints : [{ ...segment.to }];
    const distances: number[] = [];
    let cursor = segment.from;
    for (const point of waypoints) {
      distances.push(Math.max(.0001, Math.hypot(point.x - cursor.x, point.y - cursor.y)));
      cursor = point;
    }
    const totalDistance = distances.reduce((sum, distance) => sum + distance, 0);
    cursor = segment.from;
    // Keep only this original corner's descriptor on its resulting chunks,
    // so a later in-memory reapply routes the logical leg once again.
    const plan = { from: { ...segment.from }, to: { ...segment.to },
      segments: [{ kind: "walk" as const, from: { ...segment.from }, to: { ...segment.to },
        holeIndex: segment.holeIndex, holeId: segment.holeId, dur: duration }] };
    const chunks = waypoints.map((point, index) => {
      const next: Segment = {
        ...segment,
        from: { ...cursor },
        to: { ...point },
        dur: duration * distances[index] / totalDistance,
        mobility: {
          requestedMode: mode,
          resolvedMode: resolved,
          minutesSaved: (segment.dur - duration) * distances[index] / totalDistance,
          offPathTiles: Math.round(legOffPath * distances[index] / totalDistance),
        },
      };
      cursor = point;
      return attachOriginalWalkPlan(next, plan);
    });
    return { source: segment, leg, duration, saved: segment.dur - duration, offpath: legOffPath, chunks };
  };
  const groups = mobilitySourceGroups(golfer.segments);
  const segments: Segment[] = [];
  for (const group of groups) {
    // Requests and scalar additions keep the exact original source order.
    const records = group.sources.map(routeCorner);
    if (!group.complete) { segments.push(...records.flatMap(record => record.chunks)); continue; }
    const chunks = composeCornerPresentations(records, course, conditions, geometryVersion, mode);
    // Whole post-routing provenance retains old corner endpoints and budgets,
    // never sampled G points, route cells, closures, or a retained graph.
    const plan = { from: { ...group.from! }, to: { ...group.to! }, segments: records.map(record => ({
      kind: "walk" as const, from: { ...record.source.from }, to: { ...record.source.to },
      holeIndex: record.source.holeIndex, holeId: record.source.holeId, dur: record.duration,
      mobility: { requestedMode: mode, resolvedMode: record.leg && record.leg.cells.length >= 2 ? record.leg.resolvedMode : "walk" as const,
        minutesSaved: record.saved, offPathTiles: record.offpath },
    })) };
    segments.push(...chunks.map(chunk => attachOriginalWalkPlan(chunk, plan)));
  }
  return { segments, actualTravelMinutes, walkingFallbackMinutes, offPathTiles };
}

function applyAssignmentToGolfers(course: Course, state: LiveState, golfers: Golfer[], selection: MobilityGroupSelection, assignment: MobilityAssignment, includeService = true): void {
  let geometryVersion: string | undefined;
  for (const golfer of golfers) {
    // Cart Rental commerce is owned by M51. Any old generic planner segment is
    // discarded before it can create a duplicate concession charge.
    golfer.segments = golfer.segments.filter((segment) => segment.concession?.buildingType !== "cart_rental");
    if (selection.mode === "walk") timeWalkingLegs(golfer, course.yardsPerTile);
    const evidence = selection.mode === "walk" ? walkingEvidence(golfer)
      : travelEvidence(course, state, golfer, selection.mode, geometryVersion ??= mobilityGeometryVersion(course));
    if (includeService && assignment.serviceDelayMinutes > 0 && selection.mode !== "walk") {
      const at = golfer.segments[0]?.from ?? golfer.pos;
      evidence.segments.unshift({ kind: "pause", from: { ...at }, to: { ...at }, holeIndex: -1, dur: assignment.serviceDelayMinutes });
    }
    golfer.segments = evidence.segments;
    golfer.mobilityMode = selection.mode;
    golfer.mobilityAssignmentId = assignment.id;
    golfer.mobilityPredictedWalkingMinutes = selection.predictedWalkingMinutes;
    golfer.mobilityActualTravelMinutes = evidence.actualTravelMinutes;
    golfer.mobilityWalkingFallbackMinutes = evidence.walkingFallbackMinutes;
    golfer.mobilityOffPathTiles = evidence.offPathTiles;
  }
  assignment.actualTravelMinutes = golfers.length ? golfers.reduce((sum, golfer) => sum + (golfer.mobilityActualTravelMinutes ?? 0), 0) / golfers.length : 0;
  assignment.walkingFallbackMinutes = golfers.length ? golfers.reduce((sum, golfer) => sum + (golfer.mobilityWalkingFallbackMinutes ?? 0), 0) / golfers.length : 0;
  assignment.offPathTiles = golfers.reduce((sum, golfer) => sum + (golfer.mobilityOffPathTiles ?? 0), 0);
}

export interface GroupMobilityReservation {
  selection: MobilityGroupSelection;
  assignment: MobilityAssignment;
  concessionTransactions: ConcessionTransaction[];
  cashDelta: number;
}

/**
 * Select one deterministic mode, reserve exact units, apply the shared live
 * itinerary, and emit existing-economy transactions in stable golfer order.
 */
export function reserveGroupMobility(state: LiveState, course: Course, golfersInput: Golfer[]): GroupMobilityReservation {
  state.m51 ??= {
    version: 3, seed: state.seed, nextDecisionOrder: 0, selections: [], assignments: [],
    transactions: [], predictedEvidence: [], observedEvidence: [], stockouts: [],
  };
  const live = state.m51;
  const golfers = [...golfersInput].sort((a, b) => a.id - b.id);
  const groupId = golfers[0]?.groupId ?? `group-${live.nextDecisionOrder}`;
  const courseId = golfers[0]?.courseId ?? course.activeCourseId ?? "course-primary";
  const existingAssignment = live.assignments.find((assignment) => assignment.groupId === groupId && assignment.status !== "cancelled");
  const existingSelection = existingAssignment && live.selections.find((selection) => selection.id === existingAssignment.selectionId);
  if (existingAssignment && existingSelection) {
    return { selection: existingSelection, assignment: existingAssignment, concessionTransactions: [], cashDelta: 0 };
  }
  const decisionOrder = live.nextDecisionOrder++;
  const seed = (live.seed + decisionOrder * 2654435761) >>> 0;
  const walkingMinutes = groupWalkingMinutes(golfers);
  const courseState = normalizeM51CourseMobilityState(course.m51, course);
  const facilities = Object.values(courseState.cartRentals).sort((a, b) => compare(a.buildingId, b.buildingId));
  const serviceCoverage = state.beverageCoverageByCourse?.[courseId] ?? 0;
  const utility = pathUtility(course);
  let fallbackReason: MobilityGroupSelection["reason"] = facilities.length ? "preference" : "no_facility";
  const candidates: Array<{
    mode: MobilityMode;
    score: number;
    buildingId?: string;
    productId?: string;
    price: number;
    tier: number;
    units: MobilityFleetUnit[];
    availableCount: number;
  }> = [{
    mode: "walk",
    score: demandScore({ mode: "walk", golfers, course, price: 0, tier: 1, serviceCoverage, walkingMinutes, pathUtility: utility, weather: state.weather }),
    price: 0, tier: 1, units: [], availableCount: 0,
  }];
  if (!state.tournament) for (const rental of facilities) for (const paidMode of ["pushcart", "riding_cart"] as const) {
    const product = rental.products[paidMode];
    if (!product.enabled) continue;
    const needed = requiredUnits(paidMode, golfers.length);
    const available = availableUnits(courseState, live, rental.buildingId, paidMode);
    const affordable = golfers.every((golfer) => golfer.wallet >= product.price);
    if (!affordable) {
      fallbackReason = "unaffordable_fallback";
      continue;
    }
    if (available.length < needed) {
      fallbackReason = "stockout_fallback";
      live.stockouts.push({
        id: `stockout:${state.seed}:${groupId}:${product.id}:${decisionOrder}`, courseId, groupId,
        buildingId: rental.buildingId, productId: product.id, mode: paidMode,
        requiredUnits: needed, availableUnits: available.length, decisionOrder,
      });
      continue;
    }
    const weatherRestricted = paidMode === "riding_cart" && mobilityRouteConditions(state).cartPathOnly && utility < .08;
    if (weatherRestricted) {
      fallbackReason = "weather_fallback";
      continue;
    }
    candidates.push({
      mode: paidMode,
      score: demandScore({ mode: paidMode, golfers, course, price: product.price, tier: rental.tier, serviceCoverage, walkingMinutes, pathUtility: utility, weather: state.weather }),
      buildingId: rental.buildingId, productId: product.id, price: product.price, tier: rental.tier, units: available.slice(0, needed),
      availableCount: available.length,
    });
  }
  if (state.tournament) fallbackReason = "policy_fallback";
  const chosen = candidates.sort((a, b) => b.score - a.score || compare(a.mode, b.mode) || compare(a.buildingId ?? "", b.buildingId ?? ""))[0];
  const predictedTravelMinutes = chosen.mode === "walk" ? walkingMinutes : walkingMinutes * (chosen.mode === "pushcart" ? .82 : clamp(.68 - utility * .2, .42, .68));
  const selection: MobilityGroupSelection = {
    id: `selection:${state.seed}:${groupId}:${decisionOrder}`, groupId, courseId, mode: chosen.mode,
    ...(chosen.productId ? { productId: chosen.productId } : {}), status: "confirmed",
    groupSize: golfers.length, perGolferFee: cents(chosen.price), predictedWalkingMinutes: walkingMinutes,
    predictedTravelMinutes, reason: chosen.mode === "walk" ? fallbackReason : "preference", seed, decisionOrder,
  };
  const activeAtFacility = live.assignments.filter((assignment) => assignment.buildingId === chosen.buildingId && (assignment.status === "active" || assignment.status === "reserved")).length;
  const serviceDelayMinutes = chosen.mode === "walk" ? 0 : cents(MOBILITY_BUSINESS.serviceMinutes[chosen.mode] / Math.max(1, chosen.tier) * (1 + activeAtFacility * .25) / Math.max(1, serviceCoverage || 1));
  const assignment: MobilityAssignment = {
    id: `assignment:${state.seed}:${groupId}:${decisionOrder}`, groupId, courseId, selectionId: selection.id, mode: chosen.mode,
    ...(chosen.buildingId ? { buildingId: chosen.buildingId } : {}), ...(chosen.productId ? { productId: chosen.productId } : {}),
    fleetUnitIds: chosen.units.map((unit) => unit.id), riders: chosen.mode === "walk" ? [] : assignRiders(golfers, chosen.units, chosen.mode),
    status: "active",
    routeCacheKey: mobilityRouteCacheKey({ courseId, layoutId: courseId, mode: chosen.mode, from: golfers[0]?.pos ?? { x: 0, y: 0 }, to: golfers[0]?.segments.at(-1)?.to ?? golfers[0]?.pos ?? { x: 0, y: 0 } }),
    serviceDelayMinutes, availableUnitsAtSelection: chosen.availableCount, actualTravelMinutes: 0, walkingFallbackMinutes: 0, offPathTiles: 0, seed, decisionOrder,
  };
  applyAssignmentToGolfers(course, state, golfers, selection, assignment);
  const concessionTransactions: ConcessionTransaction[] = [];
  let cashDelta = 0;
  if (chosen.mode !== "walk") for (const golfer of golfers) {
    const rider = assignment.riders.find((candidate) => candidate.golferId === golfer.id)!;
    const id = `mobility:${state.seed}:${groupId}:${decisionOrder}:${golfer.id}`;
    const amount = cents(chosen.price);
    golfer.wallet = cents(golfer.wallet - amount);
    golfer.spent = cents(golfer.spent + amount);
    live.transactions.push({
      id, courseId, groupId, assignmentId: assignment.id, productId: chosen.productId, buildingId: chosen.buildingId,
      golferId: golfer.id, fleetUnitId: rider.fleetUnitId, mode: chosen.mode, amount, status: "settled",
      seed, decisionOrder, authorizedAtMinute: state.dayMinute, settledAtWeek: undefined, settledAtDay: undefined,
    });
    const building = course.buildings.find((candidate) => candidate.id === chosen.buildingId)!;
    const entrance = building ? buildingEntrance(course, building) : golfer.pos;
    concessionTransactions.push({
      id, golferId: golfer.id, golferName: golfer.name, buildingType: "cart_rental",
      buildingX: entrance.x, buildingY: entrance.y,
      item: chosen.mode === "pushcart" ? "Pushcart rental" : "Riding cart rental",
      amount, atMinute: state.dayMinute,
    });
    cashDelta = cents(cashDelta + amount);
  }
  live.selections.push(selection);
  live.assignments.push(assignment);
  live.predictedEvidence.push({
    source: "predicted", groupId, courseId, mode: chosen.mode, paceMinutes: predictedTravelMinutes,
    cost: cents(chosen.price * golfers.length), confidence: chosen.mode === "walk" ? .9 : clamp(.65 + utility * .25, .65, .9),
    seed, decisionOrder,
  });
  return { selection, assignment, concessionTransactions, cashDelta };
}

/** Reapply a restored assignment to an edited itinerary without charging again. */
export function reapplyGroupMobility(state: LiveState, course: Course, golfer: Golfer): void {
  const assignment = state.m51?.assignments.find((candidate) => candidate.id === golfer.mobilityAssignmentId && candidate.status === "active");
  const selection = assignment && state.m51?.selections.find((candidate) => candidate.id === assignment.selectionId);
  if (!assignment || !selection) return;
  applyAssignmentToGolfers(course, state, [golfer], selection, assignment, false);
  const group = state.golfers.filter((candidate) => candidate.groupId === assignment.groupId);
  assignment.actualTravelMinutes = group.length ? group.reduce((sum, candidate) => sum + (candidate.mobilityActualTravelMinutes ?? 0), 0) / group.length : assignment.actualTravelMinutes;
  assignment.walkingFallbackMinutes = group.length ? group.reduce((sum, candidate) => sum + (candidate.mobilityWalkingFallbackMinutes ?? 0), 0) / group.length : assignment.walkingFallbackMinutes;
  assignment.offPathTiles = group.reduce((sum, candidate) => sum + (candidate.mobilityOffPathTiles ?? 0), 0);
}

/** Apply actual mobility time/fallback to live satisfaction before reactions aggregate. */
export function applyGolferMobilityReaction(state: LiveState, golfer: Golfer): void {
  if (golfer.mobilityReactionApplied) return;
  const assignment = state.m51?.assignments.find((candidate) => candidate.id === golfer.mobilityAssignmentId);
  const selection = assignment && state.m51?.selections.find((candidate) => candidate.id === assignment.selectionId);
  if (!assignment || !selection) return;
  const actual = golfer.mobilityActualTravelMinutes ?? selection.predictedWalkingMinutes;
  const minutesSaved = selection.predictedWalkingMinutes - actual;
  const reaction = clamp(minutesSaved / Math.max(30, selection.predictedWalkingMinutes) * .08 - (golfer.mobilityWalkingFallbackMinutes ?? 0) / Math.max(30, actual) * .025, -.04, .06);
  golfer.mood = clamp(golfer.mood + reaction, 0, 1);
  golfer.mobilityReactionApplied = true;
  if (Math.abs(minutesSaved) >= 5) {
    golfer.thought = minutesSaved > 0 ? `Mobility saved about ${Math.round(minutesSaved)} minutes` : "Mobility offered little time advantage";
    golfer.thoughtUntil = Math.max(golfer.thoughtUntil, state.dayMinute + 18);
  }
}

/** Release each group once and capture observed pace/wear/reaction evidence. */
export function releaseFinishedMobilityGroups(state: LiveState, finishedGolfers: Golfer[]): void {
  const live = state.m51;
  if (!live) return;
  const byGroup = new Map<string, Golfer[]>();
  for (const golfer of finishedGolfers) {
    const groupId = golfer.groupId ?? "";
    if (!groupId) continue;
    const group = byGroup.get(groupId) ?? [];
    group.push(golfer); byGroup.set(groupId, group);
  }
  for (const [groupId, golfers] of byGroup) {
    if (state.golfers.some((golfer) => golfer.groupId === groupId && !golfer.finished)) continue;
    const assignment = live.assignments.find((candidate) => candidate.groupId === groupId && candidate.status === "active");
    const selection = assignment && live.selections.find((candidate) => candidate.id === assignment.selectionId);
    if (!assignment || !selection) continue;
    assignment.status = "released";
    const wear = assignment.fleetUnitIds.length * MOBILITY_BUSINESS.wearPerUse[assignment.mode === "walk" ? "pushcart" : assignment.mode]
      + assignment.offPathTiles * MOBILITY_BUSINESS.offPathWearPerTile;
    assignment.returnedCondition = clamp(1 - wear, 0, 1);
    golfers.forEach((golfer) => applyGolferMobilityReaction(state, golfer));
    const completed = golfers.every((golfer) => golfer.completionStatus === "completed" && golfer.scoredHoles >= golfer.holePar.length);
    const satisfaction = golfers.reduce((sum, golfer) => sum + golfer.mood * 100, 0) / Math.max(1, golfers.length);
    const actual = golfers.reduce((sum, golfer) => sum + (golfer.mobilityActualTravelMinutes ?? 0), 0) / Math.max(1, golfers.length);
    const minutesSaved = selection.predictedWalkingMinutes - actual;
    live.observedEvidence.push({
      source: "observed", id: `observation:${assignment.id}`, courseId: assignment.courseId, groupId,
      mode: assignment.mode, completed, paceMinutes: Math.max(...golfers.map((golfer) => state.dayMinute - (golfer.groupStartedAt ?? state.dayMinute)), 0),
      cost: cents(selection.perGolferFee * selection.groupSize), satisfaction,
      predictedWalkingMinutes: selection.predictedWalkingMinutes, actualTravelMinutes: actual, minutesSaved,
      walkingFallbackMinutes: assignment.walkingFallbackMinutes, offPathTiles: assignment.offPathTiles,
      seed: assignment.seed, decisionOrder: assignment.decisionOrder, settledAtWeek: 0, settledAtDay: state.dayIndex,
    });
  }
}

/** Apply bounded fleet uses/condition once per released assignment. */
export function settleMobilityFleet(course: Course, live: LiveState["m51"]): Course {
  if (!live) return course;
  const state = normalizeM51CourseMobilityState(course.m51, course);
  const settled = new Set(state.settledAssignmentIds);
  const fleet = { ...state.fleet };
  const newlySettled: string[] = [];
  for (const assignment of live.assignments.filter((candidate) => candidate.status === "released").sort((a, b) => a.decisionOrder - b.decisionOrder || compare(a.id, b.id))) {
    if (settled.has(assignment.id)) continue;
    const perUnitOffPath = assignment.fleetUnitIds.length ? assignment.offPathTiles / assignment.fleetUnitIds.length : 0;
    for (const unitId of assignment.fleetUnitIds) {
      const unit = fleet[unitId];
      if (!unit) continue;
      const wear = MOBILITY_BUSINESS.wearPerUse[unit.mode] + perUnitOffPath * MOBILITY_BUSINESS.offPathWearPerTile;
      fleet[unitId] = { ...unit, state: unit.condition - wear <= .15 ? "maintenance" : "available", condition: clamp(unit.condition - wear, 0, 1), uses: unit.uses + 1, wear: clamp(unit.wear + wear, 0, 1) };
    }
    settled.add(assignment.id); newlySettled.push(assignment.id);
  }
  if (!newlySettled.length) return course;
  return { ...course, m51: { ...state, fleet, settledAssignmentIds: [...state.settledAssignmentIds, ...newlySettled].slice(-360) } };
}
