import type { ConcessionType, Course, Point } from "../models/types";
import { planPurchase } from "../live/concessions";
import { LIVE } from "../live/liveConfig";
import type { Personality } from "../live/personality";
import type { Segment } from "../live/types";
import type { RetainedShotMotionV1 } from "../rules/shotMotion";
import type { MobilityMode } from "./types";

/**
 * The one timing authority for live and M47 itineraries.  Wave 1 deliberately
 * emits the legacy walking segments for every mode: a future mobility adapter
 * may change travel semantics here, but must not create a second itinerary,
 * route cache, wallet, or concession flow.
 */
export interface TimedItineraryRoute {
  waypoints: Point[];
  /** Original route distance, before presentation-only centerline adaptation. */
  distance: number;
  /** Legacy corners retained transiently for per-corner M51 routing economics. */
  originalWaypoints?: Point[];
}
export type TimedItineraryRouter = (from: Point, to: Point) => Point[] | TimedItineraryRoute | null;

/** Enumerable symbols survive existing {...segment} maps but JSON omits them.
 * Ownership follows the chunks; no global registry or derived graph is retained. */
export const ORIGINAL_WALK_PLAN = Symbol("original-walk-plan");
export interface OriginalWalkPlan {
  readonly from: Point;
  readonly to: Point;
  readonly segments: readonly Segment[];
}
export function getOriginalWalkPlan(segment: Segment): OriginalWalkPlan | undefined {
  return (segment as Segment & { [ORIGINAL_WALK_PLAN]?: OriginalWalkPlan })[ORIGINAL_WALK_PLAN];
}
export function attachOriginalWalkPlan(segment: Segment, plan: OriginalWalkPlan): Segment {
  return Object.assign(segment, { [ORIGINAL_WALK_PLAN]: plan });
}

export interface TimedItineraryOptions {
  course: Course;
  cursor: Point;
  personality: Personality;
  rng: () => number;
  wallet?: number;
  route?: TimedItineraryRouter;
  /** Reserved M51 extension point. All modes use legacy walking in Wave 1. */
  mode?: MobilityMode;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export class TimedItineraryBuilder {
  readonly segments: Segment[] = [];
  readonly mode: MobilityMode;
  private currentCursor: Point;
  private planningWallet: number;
  private readonly options: TimedItineraryOptions;

  constructor(options: TimedItineraryOptions) {
    this.options = options;
    this.currentCursor = options.cursor;
    this.planningWallet = options.wallet ?? 0;
    this.mode = options.mode ?? "walk";
  }

  get cursor(): Point {
    return this.currentCursor;
  }

  set cursor(value: Point) {
    this.currentCursor = value;
  }

  get wallet(): number {
    return this.planningWallet;
  }

  /**
   * Preserve the legacy router contract exactly: waypoints become individual
   * uncapped walking segments; a missing/empty route becomes one capped
   * straight-line walk. The selected M51 mode is intentionally not weighted.
   */
  appendWalk(from: Point, to: Point, holeIndex: number, cap = Infinity): void {
    const route = this.options.route?.(from, to);
    const path = Array.isArray(route) ? route : route?.waypoints;
    if (path?.length && route && !Array.isArray(route) && Number.isFinite(route.distance) && route.distance >= 0) {
      const distances: number[] = []; let cursor = from;
      for (const point of path) { distances.push(distance(cursor, point)); cursor = point; }
      const length = distances.reduce((sum, value) => sum + value, 0);
      const duration = route.distance * LIVE.pace.walkPerTile;
      let originalCursor = from;
      const originalSegments = route.originalWaypoints?.map(point => {
        const segment = this.walkSegment({ ...originalCursor }, { ...point }, holeIndex);
        originalCursor = point; return segment;
      });
      const originalPlan: OriginalWalkPlan | undefined = originalSegments?.length
        ? { from: { ...from }, to: { ...to }, segments: originalSegments } : undefined;
      cursor = from;
      for (let index = 0; index < path.length; index++) {
        const point = path[index];
        const segment: Segment = { kind: "walk", from: cursor, to: point, holeIndex,
          dur: length > 0 ? duration * distances[index] / length : index === 0 ? duration : 0 };
        this.segments.push(originalPlan ? attachOriginalWalkPlan(segment, originalPlan) : segment);
        cursor = point;
      }
      return;
    }
    if (path?.length) {
      let current = from;
      for (const point of path) {
        this.segments.push(this.walkSegment(current, point, holeIndex));
        current = point;
      }
      return;
    }
    this.segments.push(this.walkSegment(from, to, holeIndex, cap));
  }

  appendFlight(
    from: Point,
    to: Point,
    holeIndex: number,
    shot: "swing" | "putt" = "swing",
    trajectory?: { landing: Point; rollPath: readonly Point[] },
    retained?: { motion: RetainedShotMotionV1; contactTerrain: string },
  ): void {
    const compact = shot === "putt" || retained?.motion.identity.club === "Chip";
    const legacyDuration = Math.max(LIVE.pace.flightMin,
      Math.min(LIVE.pace.flightMax, distance(from, retained?.motion.physicalRest.point ?? to) * LIVE.pace.flightPerTile));
    let duration = legacyDuration;
    const address = this.segments.at(-1);
    // Historical rounds without retained flight data keep their recorded
    // cadence, including the clock used to settle and replay a saved week.
    if (retained && !compact && address?.kind === "pause" && !address.concession
      && address.holeIndex === holeIndex && address.dur === LIVE.pace.swingPause
      && address.from.x === from.x && address.from.y === from.y
      && address.to.x === from.x && address.to.y === from.y) {
      // One shared world clock owns contact and ball launch. Borrow some of
      // the old flight time for the coil; add at most .45 game-minutes per
      // full stroke, proportionally less on short wedges. No walk is changed.
      const total = address.dur + legacyDuration
        + LIVE.pace.fullSwingExtraMax * legacyDuration / LIVE.pace.flightMax;
      address.dur = total * LIVE.pace.fullSwingWindupFraction;
      duration = total - address.dur;
    }
    this.segments.push({
      kind: "flight",
      from,
      to: retained?.motion.physicalRest.point ?? to,
      holeIndex,
      ...(retained ? { holeId: retained.motion.identity.holeId, motion: retained.motion, shotId: retained.motion.identity.shotId, motionContactTerrain: retained.contactTerrain } : {}),
      dur: duration,
      shot,
      ...(trajectory ? {
        landing: { ...trajectory.landing },
        rollPath: trajectory.rollPath.map((point) => ({ ...point })),
        rolloutStartT: shot === "putt" ? 0 : 0.72,
      } : {}),
    });
  }

  appendPause(at: Point, holeIndex: number, duration: number, concession?: Segment["concession"]): void {
    this.segments.push({ kind: "pause", from: at, to: at, holeIndex, dur: duration, concession });
  }

  /**
   * Planning reserves wallet once and only appends the existing concession
   * pause. Actual cash/transactions remain owned by `stepLive` when that
   * segment is crossed, so a replan cannot create a second charge.
   */
  visitConcession(type: ConcessionType, holeIndex: number): boolean {
    const purchase = planPurchase({
      course: this.options.course,
      type,
      from: this.currentCursor,
      personality: this.options.personality,
      satisfaction: .7,
      wallet: this.planningWallet,
      rng: this.options.rng,
    });
    if (!purchase) return false;
    this.appendWalk(this.currentCursor, purchase.entrance, holeIndex, LIVE.pace.interHoleWalkCap);
    this.appendPause(purchase.entrance, holeIndex, purchase.serviceMinutes, {
      buildingId: purchase.building.id,
      buildingType: purchase.building.type,
      buildingX: purchase.building.x,
      buildingY: purchase.building.y,
      item: purchase.item,
      amount: purchase.amount,
    });
    this.currentCursor = purchase.entrance;
    this.planningWallet -= purchase.amount;
    return true;
  }

  private walkSegment(from: Point, to: Point, holeIndex: number, cap = Infinity): Segment {
    return { kind: "walk", from, to, holeIndex, dur: Math.min(cap, distance(from, to) * LIVE.pace.walkPerTile) };
  }
}
