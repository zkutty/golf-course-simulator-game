import type { Course, World } from "../models/types";
import { landingSurface, type LiveAudioEvent } from "../../audio/liveEvents";
import { isValidRetainedShotMotionV1, sampleRetainedShotMotion, type RetainedShotMotionV1 } from "../rules/shotMotion";
import {
  createShotPacingCursor, createShotPacingPlan, isShotPacingCursor, shotPacingEventProgress, shotPacingFrame,
  type ShotPacingCursorV1, type ShotPacingPlan,
} from "./shotPacing";
import type { GolferRenderData, LiveState, Segment } from "./types";

export interface FocusedShotScope {
  runSeed: number;
  week: number;
  dayIndex: number;
  liveSeed: number;
  reconcileEpoch: number;
}

export interface FocusedShotSnapshotV1 {
  version: 1;
  scope: FocusedShotScope;
  golferId: number;
  segmentIndex: number;
  segmentElapsed: number;
  cursor: ShotPacingCursorV1;
}

export interface FocusedShotOwner {
  readonly live: LiveState;
  readonly scope: FocusedShotScope;
  readonly golferId: number;
  readonly segmentIndex: number;
  readonly segmentElapsed: number;
  readonly segment: Segment;
  readonly motion: RetainedShotMotionV1;
  readonly plan: ShotPacingPlan;
  cursor: ShotPacingCursorV1;
}

function scopeOf(live: LiveState, world: Pick<World, "runSeed" | "week">): FocusedShotScope {
  return { runSeed: world.runSeed ?? 0, week: world.week, dayIndex: live.dayIndex, liveSeed: live.seed, reconcileEpoch: live.reconcileEpoch };
}

const scopeId = (scope: FocusedShotScope): string => JSON.stringify(["live", scope.runSeed, scope.week, scope.dayIndex, scope.liveSeed, scope.reconcileEpoch]);
const record = (value: unknown): value is Record<string, unknown> => value != null && typeof value === "object" && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length
  && Object.keys(value).every((key) => keys.includes(key));

/** Acquires only the exact current retained flight, without stepping or reading future outcomes. */
export function acquireFocusedShot(live: LiveState, world: Pick<World, "runSeed" | "week">, golferId: number | null | undefined): FocusedShotOwner | null {
  if (golferId == null || !Number.isSafeInteger(golferId) || live.dayOver) return null;
  const golfer = live.golfers.find((item) => item.id === golferId && !item.finished);
  const segment = golfer?.segments[golfer.segIndex];
  if (!golfer || !segment || segment.kind !== "flight" || !isValidRetainedShotMotionV1(segment.motion) || segment.shotId !== segment.motion.identity.shotId
    || !Number.isFinite(segment.dur) || segment.dur <= 0 || segment.dur > 10
    || !Number.isFinite(golfer.segElapsed) || golfer.segElapsed < 0 || golfer.segElapsed >= segment.dur) return null;
  const motion = segment.motion;
  const scope = scopeOf(live, world);
  const plan = createShotPacingPlan({ scopeId: scopeId(scope), actorId: String(golferId), motion });
  if (!plan) return null;
  return { live, scope, golferId, segmentIndex: golfer.segIndex, segmentElapsed: golfer.segElapsed, segment, motion, plan, cursor: createShotPacingCursor(plan) };
}

/** A presentation hold is valid only while its authoritative cursor is still stopped. */
export function focusedShotMatches(owner: FocusedShotOwner, live: LiveState, world: Pick<World, "runSeed" | "week">, followGolferId: number | null | undefined, draining = false): boolean {
  const golfer = live.golfers.find((item) => item.id === owner.golferId);
  return owner.live === live && !live.dayOver && followGolferId === owner.golferId
    && scopeId(owner.scope) === scopeId(scopeOf(live, world)) && !!golfer && !golfer.finished
    && golfer.segIndex === owner.segmentIndex && (draining ? golfer.segElapsed >= owner.segmentElapsed : golfer.segElapsed === owner.segmentElapsed)
    && golfer.segments[golfer.segIndex] === owner.segment && owner.segment.motion === owner.motion
    && Object.entries(owner.plan.identity).every(([key, value]) => owner.motion.identity[key as keyof typeof owner.motion.identity] === value);
}

/** Rebind an unaffected retained flight after another party was replanned.
 * Exact segment and motion identity checks still apply; only the global epoch
 * may change. Carry presentation time to the new scoped key without replay. */
export function retainFocusedShotAfterReconcile(owner: FocusedShotOwner, live: LiveState, world: Pick<World, "runSeed" | "week">): FocusedShotOwner | null {
  const rebased = { ...owner, scope: { ...owner.scope, reconcileEpoch: live.reconcileEpoch } };
  if (!focusedShotMatches(rebased, live, world, owner.golferId, owner.cursor.elapsedMs === owner.plan.durationMs)) return null;
  const next = acquireFocusedShot(live, world, owner.golferId);
  if (!next) return null;
  next.cursor = createShotPacingCursor(next.plan, { ...owner.cursor, key: next.plan.key });
  return next;
}

export function snapshotFocusedShot(owner: FocusedShotOwner): FocusedShotSnapshotV1 {
  const golfer = owner.live.golfers.find((item) => item.id === owner.golferId);
  return { version: 1, scope: { ...owner.scope }, golferId: owner.golferId, segmentIndex: owner.segmentIndex,
    segmentElapsed: golfer?.segIndex === owner.segmentIndex ? golfer.segElapsed : owner.segmentElapsed, cursor: { ...owner.cursor } };
}

/** An invalid optional carrier is discarded; legacy live authority remains valid. */
export function restoreFocusedShot(value: unknown, live: LiveState, world?: Pick<World, "runSeed" | "week">): FocusedShotOwner | null {
  if (!record(value) || !exactKeys(value, ["version", "scope", "golferId", "segmentIndex", "segmentElapsed", "cursor"])
    || value.version !== 1 || !record(value.scope)
    || !exactKeys(value.scope, ["runSeed", "week", "dayIndex", "liveSeed", "reconcileEpoch"])
    || !Object.values(value.scope).every((part) => typeof part === "number" && Number.isSafeInteger(part) && part >= 0)
    || !Number.isSafeInteger(value.golferId) || !Number.isSafeInteger(value.segmentIndex)
    || typeof value.segmentElapsed !== "number" || !Number.isFinite(value.segmentElapsed)) return null;
  const scope = value.scope as unknown as FocusedShotScope;
  if (world && (scope.runSeed !== (world.runSeed ?? 0) || scope.week !== world.week)) return null;
  const owner = acquireFocusedShot(live, { runSeed: scope.runSeed, week: scope.week }, value.golferId as number);
  if (!owner || scopeId(owner.scope) !== scopeId(scope) || owner.segmentIndex !== value.segmentIndex
    || owner.segmentElapsed !== value.segmentElapsed || !isShotPacingCursor(value.cursor, owner.plan)) return null;
  owner.cursor = createShotPacingCursor(owner.plan, value.cursor);
  return owner;
}

/** Only a render buffer changes. The golfer, score and saved itinerary stay stopped. */
export function projectFocusedShot(owner: FocusedShotOwner, render: GolferRenderData[]): void {
  const frame = shotPacingFrame(owner.plan, owner.cursor);
  const pose = frame && sampleRetainedShotMotion(owner.motion, frame.motionProgress);
  const golfer = render.find((item) => item.id === owner.golferId);
  if (!frame || !pose || !golfer) return;
  Object.assign(golfer, {
    x: owner.motion.from.point.x, y: owner.motion.from.point.y,
    ballX: pose.point.x, ballY: pose.point.y,
    ballToX: owner.motion.physicalRest.point.x, ballToY: owner.motion.physicalRest.point.y,
    ballLandingX: owner.motion.landing.point.x, ballLandingY: owner.motion.landing.point.y,
    ballMotion: { identity: owner.motion.identity, pose, events: owner.motion.events,
      followThroughT: frame.addressing ? undefined : Math.min(1, (owner.cursor.elapsedMs - owner.plan.contactMs) / 1050),
      contactTerrain: owner.segment.motionContactTerrain ?? "unknown",
      groundRestTerrain: owner.motion.groundRestTerrain,
      collisionTerrain: owner.motion.flight?.collision.kind === "terrain" ? owner.motion.flight.collision.terrain : null, active: true },
    ballUsesResolvedRollout: true, ballRolloutStartT: owner.plan.firstContactT,
    segKind: frame.addressing ? "pause" : "flight",
    segT: frame.addressing ? 1 : frame.motionProgress,
    shot: owner.plan.kind,
  });
}

/** Only newly crossed events; restoring or explicitly skipping never replays audio. */
export function focusedShotAudioEvents(owner: FocusedShotOwner, previous: ShotPacingCursorV1, course: Course, skipped = false): LiveAudioEvent[] {
  if (skipped) return [];
  const before = shotPacingFrame(owner.plan, previous);
  const after = shotPacingFrame(owner.plan, owner.cursor);
  if (!before || !after) return [];
  const events: LiveAudioEvent[] = [];
  for (const event of owner.motion.events) {
    const at = shotPacingEventProgress(owner.plan, event.time)!;
    if (at <= before.progress || at > after.progress) continue;
    if (event.kind === "launch") events.push({ kind: "shot", golferId: owner.golferId, shot: owner.plan.kind,
      from: { ...owner.motion.from.point }, to: { ...owner.motion.physicalRest.point } });
    if (event.kind === "first_contact" && owner.plan.airMs > 0) {
      events.push({ kind: "landing", golferId: owner.golferId,
        surface: landingSurface(course, event.point, owner.segment.motionContactTerrain), at: { ...event.point } });
    }
    if (event.kind === "hole_out") {
      const golfer = owner.live.golfers.find((item) => item.id === owner.golferId);
      const hole = owner.segment.holeIndex;
      events.push({ kind: "hole-out", golferId: owner.golferId, scoreDelta: (golfer?.holeStrokes[hole] ?? 0) - (golfer?.holePar[hole] ?? 0), at: { ...event.point } });
    }
  }
  return events;
}
