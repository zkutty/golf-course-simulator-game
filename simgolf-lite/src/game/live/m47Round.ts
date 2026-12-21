import { isOwnedTile } from "../estate/estate";
import { prepareRoundRules } from "../rules/penaltyAreas";
import { isPlayableShotLie } from "../rules/shotEffects";
import type { Course, PinRotation, Point, TeeSet } from "../models/types";
import { scoreCourseHoles } from "../sim/holes";
import { courseForRoundSetup, getParSetting, resolveCourseSetup } from "../models/courseSetup";
import { BALANCE } from "../balance/balanceConfig";
import { LIVE } from "./liveConfig";
import type { BuiltRound, WalkRouter } from "./golfer";
import { M47_MAX_OUTCOMES, type GolferCapabilities, type LiveShotOutcome } from "./m47Types";
import { generateStrategicHolePlan, followUpIntent } from "./strategicOptions";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { ballTerrainAt } from "../geometry/bunkerContact";
import { evaluateHoleReaction } from "./reactions";
import { surfaceCareQualityForHole } from "../conditions/surfaceCare";
import type { Personality } from "./personality";
import type { ControlledRoundSnapshotV2 } from "../rules/roundSnapshot";
import { TimedItineraryBuilder } from "../m51/timedItinerary";
import type { PlayerRoundCourseSnapshot } from "../models/playerProTypes";
import { committedShotStrokeCost } from "../rules/shotTruth";
import { enableOwnedPlanningShotSurface } from "../playerPro/playerPro";

function distance(a: Point, b: Point): number { return Math.hypot(a.x - b.x, a.y - b.y); }

interface StrategicRoundHoleInfo {
  isComplete: boolean;
  isValid: boolean;
  par: number;
}

interface StrategicRoundHoleSummary {
  holes: StrategicRoundHoleInfo[];
}

function inBounds(course: Course, point: Point): boolean {
  return isOwnedTile(course, Math.floor(point.x), Math.floor(point.y));
}

function explicitManualPar(courseHole: Course["holes"][number], teeSet: TeeSet): number | null {
  const configured = courseHole.parByTee?.[teeSet];
  if (configured?.mode === "MANUAL") {
    return configured.par === 3 || configured.par === 4 || configured.par === 5 ? configured.par : null;
  }
  if (teeSet === "member" && courseHole.parMode === "MANUAL" && courseHole.parManual !== undefined) {
    return courseHole.parManual === 3 || courseHole.parManual === 4 || courseHole.parManual === 5
      ? courseHole.parManual
      : null;
  }
  return null;
}

/**
 * Round planning only needs completion, validity, and par. Manual-par courses
 * with an unambiguous, complete setup already provide those facts; avoid the
 * full rating/Dijkstra solve in that case. Any AUTO, fallback, missing, or
 * invalid setup deliberately returns null so callers retain legacy scoring.
 */
export function manualStrategicRoundHoleSummary(
  sourceCourse: Course,
  setupCourse: Course,
  teeSet: TeeSet,
  pinRotation: PinRotation,
): StrategicRoundHoleSummary | null {
  if (sourceCourse.holes.length === 0 || sourceCourse.holes.length !== setupCourse.holes.length) return null;

  const holes: StrategicRoundHoleInfo[] = [];
  for (let index = 0; index < sourceCourse.holes.length; index++) {
    const sourceHole = sourceCourse.holes[index];
    const hole = setupCourse.holes[index];
    const setup = resolveCourseSetup(sourceHole, teeSet, pinRotation);
    const par = explicitManualPar(sourceHole, setup.teeSet);
    const straightDistance = hole.tee && hole.green ? distance(hole.tee, hole.green) : 0;
    if (
      par === null
      || getParSetting(sourceHole, setup.teeSet).mode !== "MANUAL"
      || setup.usedTeeFallback
      || setup.usedPinFallback
      || !hole.tee
      || !hole.green
      || !inBounds(setupCourse, hole.tee)
      || !inBounds(setupCourse, hole.green)
      || hole.tee.x === hole.green.x && hole.tee.y === hole.green.y
      || straightDistance * (setupCourse.yardsPerTile ?? 10) < BALANCE.shots.hole.minHoleDistanceYards
    ) {
      return null;
    }
    holes.push({ isComplete: true, isValid: true, par });
  }
  return { holes };
}

// courseForRoundSetup returns one immutable view per course revision,
// tee and pin. Only the privately derived, frozen map is shared. Saved rules
// remain specific to the caller and never populate this cache.
const setupRules = new WeakMap<Course, ControlledRoundSnapshotV2>();

export function buildStrategicGolferRound(args: {
  course: Course;
  entry: Point;
  exit?: Point;
  rng: () => number;
  personality: Personality;
  capabilities: GolferCapabilities;
  wallet?: number;
  route?: WalkRouter;
  teeSet?: TeeSet;
  pinRotation?: PinRotation;
  rulesSnapshot?: ControlledRoundSnapshotV2;
  /** Scoped to a single course edit. The resolved course includes tees and pins. */
  editRules?: WeakMap<Course, ControlledRoundSnapshotV2>;
  startHole?: number;
  skipPreRoundPurchases?: boolean;
  weather?: PlayerRoundCourseSnapshot["weather"];
  drainageLevel?: number;
  modernShotModel?: boolean;
  individualPlayback?: boolean;
  allowPublicGimme?: boolean;
  preservePreviewStrategy?: boolean;
  /** A single locally admitted hole. Keep struck balls when the builder
   * changes the lies available to subsequent swings. */
  practice?: { par: number; committed: readonly LiveShotOutcome[] };
}): BuiltRound {
  const teeSet = args.teeSet ?? "member";
  const pinRotation = args.pinRotation ?? args.course.activePinRotation ?? "A";
  const course = courseForRoundSetup(args.course, teeSet, pinRotation);
  const ruleCache = args.editRules ?? setupRules;
  const cachedRules = args.rulesSnapshot ? undefined : ruleCache.get(course);
  let snapshot = liveCourseSnapshot({
    course,
    teeSet,
    pinRotation,
    rulesSnapshot: args.rulesSnapshot ?? cachedRules,
    weather: args.weather,
    drainageLevel: args.drainageLevel,
    modernShotModel: args.modernShotModel !== false,
    capabilities: args.capabilities,
  });
  // A single planning call can evaluate hundreds of recovery candidates.
  if (snapshot.rulesSnapshot && !cachedRules) {
    const preparedRules = prepareRoundRules(snapshot.rulesSnapshot);
    if (args.rulesSnapshot) {
      // Prepare saved rules in a private planning copy for this build.
      snapshot = { ...snapshot, rulesSnapshot: preparedRules };
    } else {
      snapshot.rulesSnapshot = preparedRules;
      ruleCache.set(course, preparedRules);
    }
  }
  // This builder owns its snapshot. External previews keep a fresh surface
  // per request so editing a caller-supplied snapshot cannot leave stale data.
  enableOwnedPlanningShotSurface(snapshot);
  const practice = course.holes.length === 1 ? args.practice : undefined;
  const summary = practice ? { holes: [{ isComplete: true, isValid: true, par: practice.par }] }
    : manualStrategicRoundHoleSummary(args.course, course, teeSet, pinRotation) ?? scoreCourseHoles(course);
  const itinerary = new TimedItineraryBuilder({ course, cursor: { ...args.entry }, personality: args.personality, rng: args.rng, route: args.route, wallet: args.wallet });
  const holePar: number[] = [];
  const holeStrokes: number[] = [];
  const holePlans: NonNullable<BuiltRound["holePlans"]> = [];
  const shotOutcomes: NonNullable<BuiltRound["shotOutcomes"]> = [];
  const holeReactions: NonNullable<BuiltRound["holeReactions"]> = [];
  let cursor = itinerary.cursor;

  const pushWalk = (from: Point, to: Point, holeIndex: number, cap = Infinity) => {
    itinerary.appendWalk(from, to, holeIndex, cap);
  };

  const pushPurchase = (type: "pro_shop" | "snack_bar" | "cart_rental", holeIndex: number) => {
    itinerary.visitConcession(type, holeIndex);
    cursor = itinerary.cursor;
  };

  if (!args.skipPreRoundPurchases) {
    pushPurchase("pro_shop", -1);
  }
  const firstHole = Math.max(0, args.startHole ?? 0);
  const validHoleCount = summary.holes.slice(firstHole).filter((hole) => hole.isComplete && hole.isValid).length;
  let played = 0;

  for (let holeIndex = firstHole; holeIndex < course.holes.length; holeIndex++) {
    const hole = course.holes[holeIndex];
    const info = summary.holes[holeIndex];
    if (!hole.tee || !hole.green || !info?.isComplete || !info.isValid) continue;
    const holeId = hole.id ?? `hole-${holeIndex + 1}`;
    const par = info.par ?? 4;
    pushWalk(cursor, hole.tee, holeIndex);
    const plan = generateStrategicHolePlan({ course, hole, par, capabilities: args.capabilities, personality: args.personality, snapshot });
    holePlans.push(plan);

    let from = { ...hole.tee };
    let lie = ballTerrainAt(snapshot, from);
    const outcomes: NonNullable<BuiltRound["shotOutcomes"]> = [];
    let shotNumber = 0;
    let holed = false;
    while (!holed && shotNumber < Math.max(4, par + 5)) {
      const intent = shotNumber === 0
        ? plan.chosen
        : followUpIntent({
            course,
            hole: { ...hole, tee: from },
            from,
            lie,
            capabilities: args.capabilities,
            personality: args.personality,
            shotNumber,
            snapshot,
            obstacleRecoveryContext: outcomes[shotNumber - 1]?.sharedOutcome?.collision.kind === "obstacle",
            recentOutcomes: outcomes.slice(-2),
            preservePreviewStrategy: args.preservePreviewStrategy,
          });
      const seed = (args.rng() * 0xffffffff) >>> 0;
      const outcome = practice?.committed[shotNumber] ?? resolveLiveShot({
        individualPlayback: args.individualPlayback,
        allowPublicGimme: args.allowPublicGimme && !practice,
        snapshot,
        capabilities: args.capabilities,
        holeId,
        shotNumber: shotNumber + 1,
        from,
        lie,
        intent,
        seed,
      });
      outcomes.push(outcome);
      // Long 36-hole rounds can legitimately produce more physical attempts
      // than a save should retain. Keep the most recent bounded evidence while
      // preserving the current hole's complete local outcome list for scoring
      // and reaction evaluation.
      shotOutcomes.push(outcome);
      if (shotOutcomes.length > M47_MAX_OUTCOMES) shotOutcomes.shift();
      const putting = outcome.sharedOutcome?.motion ? outcome.club === "Putter"
        : lie === "green" || intent.kind === "approach" && distance(from, hole.green) <= 5;
      itinerary.appendPause(from, holeIndex, putting ? LIVE.pace.puttPause : LIVE.pace.swingPause);
      itinerary.appendFlight(
        outcome.from,
        outcome.rest,
        holeIndex,
        putting ? "putt" : "swing",
        outcome.greenRollout ? { landing: outcome.greenRollout.landing, rollPath: outcome.greenRollout.path } : undefined,
        outcome.sharedOutcome?.motion ? { motion: outcome.sharedOutcome.motion, contactTerrain: ballTerrainAt(snapshot, outcome.sharedOutcome.motion.landing.point) } : undefined,
      );
      const strokes = outcome.greenPutting?.strokes;
      if (outcome.sharedOutcome?.motion && args.individualPlayback !== false) {
        pushWalk(outcome.from, outcome.rest, holeIndex);
      } else if (distance(outcome.landing, outcome.rest) > .05) pushWalk(outcome.landing, outcome.rest, holeIndex);
      if (strokes) {
        for (const motion of strokes) {
          const start = motion.from.point, end = motion.physicalRest.point;
          itinerary.appendPause(start, holeIndex, LIVE.pace.puttPause);
          itinerary.appendFlight(start, end, holeIndex, "putt", undefined, { motion, contactTerrain: "green" });
          pushWalk(start, end, holeIndex);
        }
      } else if (outcome.greenPutting) {
        const pin = hole.green;
        const dx = outcome.rest.x - pin.x;
        const dy = outcome.rest.y - pin.y;
        const length = Math.hypot(dx, dy) || 1;
        const near = { x: pin.x + dx / length * .32, y: pin.y + dy / length * .32 };
        for (let putt = 0; putt < outcome.greenPutting.putts; putt++) {
          itinerary.appendPause(near, holeIndex, LIVE.pace.puttPause);
          itinerary.appendFlight(near, pin, holeIndex, "putt");
        }
      }
      from = { ...(strokes?.at(-1)?.physicalRest.point ?? outcome.rest) };
      if (outcome.greenPutting?.gimme) {
        // The walking router can finish at the rounded cell. Close the last
        // step to the real pickup so the walk off the green starts there.
        const last = itinerary.segments.at(-1);
        if (last?.kind === "walk" && distance(last.to, from) > 0) {
          itinerary.segments.push({ kind: "walk", from: last.to, to: from, holeIndex,
            dur: distance(last.to, from) * LIVE.pace.walkPerTile });
        }
      }
      lie = practice && shotNumber + 1 === practice.committed.length
        ? ballTerrainAt(snapshot, from) : outcome.lieAfter;
      holed = outcome.holed || !!outcome.greenPutting;
      shotNumber++;
      // A malformed layout may have no legal drop. Retain this stroke
      // and the unavailable ruling instead of previewing an illegal club.
      if (outcome.relief?.status === "unavailable" && (lie === "green" || !isPlayableShotLie(lie))) break;
    }

    holePlans[holePlans.length - 1] = plan;
    holeReactions.push(evaluateHoleReaction({
      plan,
      outcomes,
      capabilities: args.capabilities,
      personality: args.personality,
      condition: surfaceCareQualityForHole(course, hole),
    }));
    holePar.push(par);
    holeStrokes.push(outcomes.reduce((sum, outcome) => sum + committedShotStrokeCost(outcome), 0));
    cursor = { ...from };
    itinerary.cursor = cursor;
    played++;
    if (!args.skipPreRoundPurchases && played === Math.max(1, Math.ceil(validHoleCount / 2))) pushPurchase("snack_bar", holeIndex);
  }

  pushWalk(cursor, args.exit ?? args.entry, -1, LIVE.pace.interHoleWalkCap);
  return { segments: itinerary.segments, holePar, holeStrokes, capabilities: args.capabilities, holePlans, shotOutcomes, holeReactions };
}
