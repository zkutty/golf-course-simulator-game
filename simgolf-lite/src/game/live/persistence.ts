import { committedShotStrokeCost } from "../rules/shotTruth";
import { GREEN_FEE_MAX } from "../models/greenFee";
import { restoreFocusedShot, snapshotFocusedShot, type FocusedShotSnapshotV1 } from "./focusedShot";
import { validVendors } from "./vendorPatrol";
import { validDetour, validVendorOffer } from "./refreshmentDetour";
import { initialNeeds, validNeeds, validSnackStop } from "./golferNeeds";
import { validSharedShot, validRefreshment, validReturningPersonality } from "./courseEncounters";
import { validVisitReceipts } from "./visitReceipts";
import { normalizeLocalPractice } from "../onboarding/localPracticeSave";
import type { Point } from "../models/types";
import { LIVE, type SpeedName } from "./liveConfig";
import { MAX_TRAINING_STEPS, type TrainingTimeRemainder } from "./clock";
import type { Arrival, Golfer, LiveState, Segment } from "./types";
import { createWeekLedger, normalizeWeekLedger, type LiveWeekLedger } from "./weeklyLedger";
import { emptyPaceDayMetrics } from "./pace";
import { createGolferCapabilities, normalizeGolferCapabilities, stableGolferSeed } from "./capabilities";
import { M47_MAX_OUTCOMES, M47_MAX_PLANS, M47_MAX_REACTIONS, type LiveShotOutcome, type StrategicIntentKind } from "./m47Types";
import { isValidSharedShotOutcome } from "../rules/contracts";
import { normalizeM51LiveMobilityState } from "../m51/mobility";
import { normalizeShotSlopeContext } from "../models/shotSlope";
import { isValidGreenRollout } from "../greens/greenRollout";
import { isValidGreenPuttingForShot } from "../greens/greenPutting";
import { normalizeExperienceAxes } from "../balance/experience";
import { normalizeShotEnvironmentV1 } from "../rules/shotEnvironment";
import { isValidRetainedShotMotionV1 } from "../rules/shotMotion";
import { isShotStyleId } from "../rules/shotStyles";
import { dispersionClubIdForLabel } from "../rules/dispersionRegistry";

const MAX_GOLFERS = 500;
const MAX_ARRIVALS = 1_000;
const MAX_SEGMENTS_PER_GOLFER = 5_000;

export interface WeekReportPendingV1 {
  version: 1;
  week: number;
  resumeSpeed: SpeedName;
}

export interface LiveSimulationSnapshotV1 {
  version: 1 | 2 | 3 | 4 | 5 | 6;
  state: Omit<LiveState, "walkCache">;
  pendingCash: number;
  speed: SpeedName;
  selectedGolferId: number | null;
  /** Older saves only imply Follow during a watched shot. */
  followSelected?: boolean;
  clockRemainderMinutes?: number;
  weekLedger?: LiveWeekLedger;
  trainingTime?: TrainingTimeRemainder;
  focusedShot?: FocusedShotSnapshotV1;
  weekReportPending?: WeekReportPendingV1;
}

export interface RestoredLiveSimulation {
  state: LiveState;
  pendingCash: number;
  speed: SpeedName;
  selectedGolferId: number | null;
  followSelected?: boolean;
  clockRemainderMinutes: number;
  weekLedger: LiveWeekLedger;
  trainingTime?: TrainingTimeRemainder;
  focusedShot?: FocusedShotSnapshotV1;
  weekReportPending?: WeekReportPendingV1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function point(value: unknown, nullable = false): boolean {
  if (nullable && value === null) return true;
  return isRecord(value) && finite(value.x) && finite(value.y);
}

function samePoint(a: unknown, b: unknown): boolean {
  return isRecord(a) && isRecord(b) && a.x === b.x && a.y === b.y;
}

function hasModernShotAuthority(value: Record<string, unknown>): boolean {
  const shared = value.sharedOutcome;
  return value.shotStyle !== undefined || isRecord(shared)
    && (shared.impact !== undefined || shared.motion !== undefined);
}

function motionMatchesOutcome(value: Record<string, unknown>): boolean {
  const shared = value.sharedOutcome;
  if (hasModernShotAuthority(value)) {
    // Historical additive certificates may be discarded below, but a modern
    // shot must retain its complete physical authority or reject the save.
    if (!isShotStyleId(value.shotStyle) || !isRecord(shared)
      || !isValidSharedShotOutcome(shared) || !shared.impact || !shared.motion
      || shared.ruling.penaltyStrokes !== value.penaltyStrokes
      || !samePoint(value.landing, shared.flight.carryEnd)
      || !samePoint(value.finalPosition ?? value.rest, shared.finalPosition)
      || shared.appliedDispersion != null && (shared.appliedDispersion.seed !== ((value.seed as number) >>> 0)
        || shared.appliedDispersion.clubId !== dispersionClubIdForLabel(String(value.club)))) return false;
  }
  if (value.shotStyle != null && !isShotStyleId(value.shotStyle)) return false;
  if (!isRecord(shared) || shared.motion == null) return true;
  const motion = shared.motion;
  return isValidRetainedShotMotionV1(motion) && motion.identity.modelVersion === "club_styles_v1"
    && motion.identity.shotId === value.id && motion.identity.holeId === value.holeId
    && motion.identity.shotNumber === value.shotNumber && motion.identity.seed === ((value.seed as number) >>> 0)
    && motion.identity.club === value.club && motion.identity.style === value.shotStyle
    && samePoint(motion.from.point, value.from) && samePoint(motion.physicalRest.point, shared.physicalRest);
}

function segment(value: unknown): value is Segment {
  if (!isRecord(value)) return false;
  return (
    (value.kind === "walk" || value.kind === "flight" || value.kind === "pause") &&
    (value.greenTask === undefined || ((value.greenTask === "mark" || value.greenTask === "collect") &&
      value.kind === "pause" && !value.concession && point(value.from) && point(value.to) && samePoint(value.from, value.to))) &&
    point(value.from) &&
    point(value.to) &&
    finite(value.dur) &&
    value.dur >= 0 &&
    Number.isInteger(value.holeIndex) &&
    (value.shot == null || value.shot === "swing" || value.shot === "putt") &&
    (value.motion === undefined && value.shotId === undefined && value.motionContactTerrain === undefined
      || (value.kind === "flight" && isValidRetainedShotMotionV1(value.motion)
      && (value.motion.identity.modelVersion === "club_styles_v1" || (value.shot === "putt" && value.motion.identity.modelVersion === "automatic_putt_v1"))
      && value.shotId === value.motion.identity.shotId && value.holeId === value.motion.identity.holeId
      && samePoint(value.from, value.motion.from.point) && samePoint(value.to, value.motion.physicalRest.point)
      && typeof value.motionContactTerrain === "string" && value.motionContactTerrain.length <= 40)) &&
    (value.landing == null || point(value.landing)) &&
    (value.rollPath == null || (Array.isArray(value.rollPath) && value.rollPath.length <= 98 && value.rollPath.every((entry) => point(entry)))) &&
    (value.rolloutStartT == null || (finite(value.rolloutStartT) && value.rolloutStartT >= 0 && value.rolloutStartT <= 1)) &&
    (value.concession == null || (
      isRecord(value.concession) && typeof value.concession.buildingType === "string" &&
      finite(value.concession.buildingX) && finite(value.concession.buildingY) &&
      typeof value.concession.item === "string" && finite(value.concession.amount)
    ))
  );
}

const intentKinds = new Set<StrategicIntentKind>(["safe", "hero", "positional", "recovery", "approach"]);
const techniques = new Set(["normal", "draw", "fade", "punch", "flop", "backspin"]);
const flightProfiles = new Set(["low", "standard", "high"]);

function fact(value: unknown): boolean {
  return isRecord(value) && ["capability-fit", "risk", "terrain", "next-shot", "context", "outcome"].includes(String(value.code)) && typeof value.detail === "string";
}

function shotIntent(value: unknown): boolean {
  return isRecord(value) && typeof value.id === "string" && intentKinds.has(value.kind as StrategicIntentKind) &&
    point(value.from) && point(value.target) && typeof value.club === "string" && techniques.has(String(value.technique)) &&
    (value.style === undefined || isShotStyleId(value.style)) &&
    (value.flightProfile == null || flightProfiles.has(String(value.flightProfile))) &&
    (value.shotSlope == null || normalizeShotSlopeContext(value.shotSlope) != null) &&
    (value.previewLanding == null || point(value.previewLanding)) &&
    (value.previewRest == null || point(value.previewRest)) &&
    (value.previewSeed == null || finite(value.previewSeed)) &&
    ["power", "expectedStrokes", "variance", "hazardRisk", "nextShotQuality"].every((key) => finite(value[key])) &&
    Array.isArray(value.facts) && value.facts.length <= 12 && value.facts.every(fact);
}

function holePlan(value: unknown): boolean {
  return isRecord(value) && value.version === 1 && typeof value.holeId === "string" && finite(value.par) && finite(value.expectedScore) &&
    shotIntent(value.chosen) && Array.isArray(value.rejected) && value.rejected.length <= 5 && value.rejected.every((alternative) =>
      isRecord(alternative) && intentKinds.has(alternative.kind as StrategicIntentKind) && finite(alternative.expectedStrokes) &&
      (alternative.intentId == null || typeof alternative.intentId === "string") &&
      (alternative.target == null || point(alternative.target)) &&
      (alternative.score == null || finite(alternative.score)) &&
      typeof alternative.reason === "string" && Array.isArray(alternative.facts) && alternative.facts.length <= 12 && alternative.facts.every(fact)
    );
}

function shotOutcome(value: unknown, ordinaryPublic = false): boolean {
  if (!isRecord(value) || !motionMatchesOutcome(value)) return false;
  const motion = (value.sharedOutcome as LiveShotOutcome["sharedOutcome"])?.motion;
  if (isRecord(value.greenPutting) && value.greenPutting.gimme !== undefined) {
    if (!ordinaryPublic || !motion || value.holed || value.penaltyStrokes !== 0 || motion.reliefPosition
      || motion.events.at(-1)?.kind !== "rest" || !samePoint(motion.physicalRest.point, value.rest)) return false;
    if (Array.isArray(value.greenPutting.strokes) && !value.greenPutting.strokes.length
      && motion.groundRestTerrain !== "green") return false;
  }
  return value.version === 1 && typeof value.id === "string" && typeof value.holeId === "string" &&
    finite(value.shotNumber) && Number.isInteger(value.shotNumber) && value.shotNumber > 0 && intentKinds.has(value.intent as StrategicIntentKind) &&
    typeof value.intentId === "string" && typeof value.club === "string" && techniques.has(String(value.technique)) &&
    point(value.from) && point(value.aim) && point(value.landing) && point(value.rest) && typeof value.lieBefore === "string" &&
    typeof value.lieAfter === "string" && ["carryYards", "rollYards", "penaltyStrokes", "seed"].every((key) => finite(value[key])) &&
    typeof value.holed === "boolean" && Array.isArray(value.facts) && value.facts.length <= 12 && value.facts.every(fact) &&
    (value.shotSlope == null || normalizeShotSlopeContext(value.shotSlope) != null) &&
    (value.slopeExplanation == null || typeof value.slopeExplanation === "string") &&
    (value.greenRollout == null || isValidGreenRollout(value.greenRollout)) &&
    (value.greenPutting == null || isValidGreenPuttingForShot(value.greenPutting, {
      shotId: value.id, shotNumber: value.shotNumber as number, holeId: value.holeId, rest: value.rest as Point, seed: value.seed as number,
      publicLieAfter: value.lieAfter, yardsPerTile: motion?.units.yardsPerTile,
    }));
}

function normalizeShotOutcome(value: LiveShotOutcome): LiveShotOutcome {
  if (value.sharedOutcome == null) return value;
  const evidence = value.sharedOutcome.appliedDispersion;
  const evidenceMatchesOwner = evidence == null || (
    evidence.seed === (value.seed >>> 0) && evidence.clubId === dispersionClubIdForLabel(value.club)
  );
  if (isValidSharedShotOutcome(value.sharedOutcome) && evidenceMatchesOwner) return value;
  // Bivariate evidence is additive. Discard only an incoherent certificate
  // when its historical physical/rules payload remains valid without it.
  if (evidence != null) {
    const { appliedDispersion: _discarded, ...withoutEvidence } = value.sharedOutcome;
    if (isValidSharedShotOutcome(withoutEvidence)) return { ...value, sharedOutcome: withoutEvidence };
  }
  const { sharedOutcome: _discarded, ...legacy } = value;
  return legacy;
}

function holeReaction(value: unknown): boolean {
  return isRecord(value) && value.version === 1 && typeof value.holeId === "string" &&
    (value.gimme === undefined || value.gimme === true) &&
    ["expectedScore", "actualScore", "satisfaction"].every((key) => finite(value[key])) &&
    ["delighted", "pleased", "neutral", "frustrated", "unfair"].includes(String(value.outcome)) &&
    Array.isArray(value.facts) && value.facts.length <= 12 && value.facts.every(fact) && typeof value.thought === "string" &&
    (value.memory == null || typeof value.memory === "string");
}

function pinRotationsByHole(value: unknown, holeIds: unknown): boolean {
  if(value === undefined)return true; // Legacy saves keep their frozen setup.
  if(!isRecord(value) || !Array.isArray(holeIds) || holeIds.length > M47_MAX_PLANS)return false;
  const booked = new Set(holeIds);
  const entries = Object.entries(value);
  return entries.length === booked.size && entries.every(([id,rotation]) =>
    booked.has(id) && !["__proto__", "constructor", "prototype"].includes(id)
    && (rotation === "A" || rotation === "B" || rotation === "C"));
}

function golfer(value: unknown): value is Golfer {
  if (!isRecord(value)) return false;
  if (!Number.isInteger(value.id) || typeof value.name !== "string" || typeof value.archetype !== "string") return false;
  if (value.walkLoad !== undefined && (!finite(value.walkLoad) || value.walkLoad < 0 || value.walkLoad > 1)) return false;
  if (value.needs !== undefined && !validNeeds(value.needs)) return false;
  if (value.needsUpdatedAt !== undefined && (!finite(value.needsUpdatedAt) || value.needsUpdatedAt < 0)) return false;
  if (value.needRemark !== undefined && (!isRecord(value.needRemark)
    || (value.needRemark.kind !== "hungry" && value.needRemark.kind !== "thirsty")
    || (value.needRemark.repeat !== undefined && (!finite(value.needRemark.repeat)
      || !Number.isInteger(value.needRemark.repeat) || value.needRemark.repeat < 1 || value.needRemark.repeat > 4))
    || !finite(value.needRemark.minute) || value.needRemark.minute < 0)) return false;
  if (value.snack !== undefined && (!validSnackStop(value.snack) || value.snack.courseId !== value.courseId
    || !Array.isArray(value.holeIds) || value.holeIds[value.snack.hole - 1] !== value.snack.holeId)) return false;
  if (value.lastDrink !== undefined && (!validRefreshment(value.lastDrink) || value.lastDrink.result !== "served"
    || value.lastDrink.guestId !== value.id || value.lastDrink.courseId !== value.courseId
    || value.lastDrink.personId !== value.personId)) return false;
  if (value.refreshment !== undefined && (!validRefreshment(value.refreshment) || value.refreshment.guestId !== value.id
    || value.refreshment.courseId !== value.courseId || value.refreshment.personId !== value.personId)) return false;
  if (value.sharedShot !== undefined && (!validSharedShot(value.sharedShot) || value.sharedShot.courseId !== value.courseId)) return false;
  if (value.lastSharedShot !== undefined && !validSharedShot(value.lastSharedShot)) return false;
  if (value.lastRefreshmentAt !== undefined && !finite(value.lastRefreshmentAt)) return false;
  if (!isRecord(value.personality) || value.personality.prefs == null || typeof value.color !== "string") return false;
  if (!Array.isArray(value.segments) || value.segments.length > MAX_SEGMENTS_PER_GOLFER || value.segments.some((s) => !segment(s))) return false;
  if (value.lastMotionSegmentIndex != null && (!Number.isInteger(value.lastMotionSegmentIndex)
    || (value.lastMotionSegmentIndex as number) < 0 || (value.lastMotionSegmentIndex as number) >= (value.segIndex as number)
    || !(value.segments[value.lastMotionSegmentIndex as number] as Segment | undefined)?.motion)) return false;
  if (value.shotOutcomes != null && (!Array.isArray(value.shotOutcomes) || value.shotOutcomes.length > M47_MAX_OUTCOMES
    || !value.shotOutcomes.every(shot => shotOutcome(shot, !value.tournamentId && !value.tournamentEntrantId)))) return false;
  // Each retained putt must immediately follow its own approach or prior putt
  // in flight order. Walks, pauses and already-scored archive segments coexist.
  const outcomes = (value.shotOutcomes ?? []) as LiveShotOutcome[];
  const flights = (value.segments as Segment[]).filter(s => s.motion);
  const indices = new Map<string, number>();
  for (const [i, flight] of flights.entries()) {
    if (indices.has(flight.shotId!)) return false;
    indices.set(flight.shotId!, i);
  }
  let firstRetained = flights.length;
  const owned = new Set<Segment>();
  for (const owner of outcomes) {
    const motion = owner.sharedOutcome?.motion;
    if (!motion) {
      if (owner.greenPutting?.strokes || indices.has(owner.id)) return false;
      continue;
    }
    const index = indices.get(owner.id);
    if (index === undefined || JSON.stringify(flights[index].motion) !== JSON.stringify(motion)) return false;
    firstRetained = Math.min(firstRetained, index);
    for (const [offset, stroke] of (owner.greenPutting?.strokes ?? []).entries()) {
      const segment = flights[index + offset + 1];
      if (!segment || segment.motionContactTerrain !== "green" || segment.holeIndex !== flights[index].holeIndex
        || stroke.units.yardsPerTile !== motion.units.yardsPerTile
        || JSON.stringify(segment.motion) !== JSON.stringify(stroke)) return false;
      owned.add(segment);
    }
  }
  for (const [i, flight] of flights.entries()) {
    if (flight.motion?.identity.modelVersion !== "automatic_putt_v1" || owned.has(flight)) continue;
    // A long round can evict the oldest outcomes, but never a newer fragment.
    if (outcomes.length !== M47_MAX_OUTCOMES || i >= firstRetained || i === 0) return false;
    const prior = flights[i - 1].motion!;
    if (prior.identity.holeId !== flight.holeId || prior.identity.shotNumber + 1 !== flight.motion.identity.shotNumber
      || !samePoint(prior.physicalRest.point, flight.from)) return false;
  }
  if (!point(value.pos) || !point(value.ball, true)) return false;
  if (!Array.isArray(value.holePar) || value.holePar.some((n) => !finite(n))) return false;
  if (!Array.isArray(value.holeStrokes) || value.holeStrokes.some((n) => !finite(n))) return false;
  // A conceded stroke has no flight of its own. Cross-check it against the
  // scorecard and reaction rather than accepting an empty, free completion.
  for (const owner of outcomes) {
    if (!owner.greenPutting?.gimme) continue;
    if (!Array.isArray(value.holeReactions)) return false;
    const index = value.holeReactions.findIndex(item => isRecord(item) && item.holeId === owner.holeId);
    const reaction = value.holeReactions[index];
    if (!reaction?.gimme || reaction.actualScore !== value.holeStrokes[index]) return false;
    const shots = outcomes.filter(shot => shot.holeId === owner.holeId);
    if (shots.at(-1) !== owner) return false;
    const cost = shots.reduce((sum, shot) => sum + committedShotStrokeCost(shot), 0);
    // Long rounds can evict the first shots of the oldest retained hole.
    if (shots[0].shotNumber === 1 ? reaction.actualScore !== cost
      : outcomes.length !== M47_MAX_OUTCOMES || reaction.actualScore < cost + shots[0].shotNumber - 1) return false;
  }
  for (const key of ["segIndex", "segElapsed", "scoredHoles", "currentHole", "strokes", "scoreToPar", "mood", "thoughtUntil", "spent"] as const) {
    if (!finite(value[key])) return false;
  }
  return typeof value.finished === "boolean" && (value.thought === null || typeof value.thought === "string") &&
    (value.teeSet == null || value.teeSet === "forward" || value.teeSet === "member" || value.teeSet === "championship") &&
    (value.pinRotation == null || value.pinRotation === "A" || value.pinRotation === "B" || value.pinRotation === "C") &&
    pinRotationsByHole(value.pinRotationsByHole, value.holeIds) &&
    (value.courseId == null || typeof value.courseId === "string") &&
    (value.courseName == null || typeof value.courseName === "string") &&
    (value.holeIds == null || (Array.isArray(value.holeIds) && value.holeIds.every((id) => typeof id === "string"))) &&
    (value.currentHoleId == null || typeof value.currentHoleId === "string") &&
    (value.paceIdentityAtVisit == null || (finite(value.paceIdentityAtVisit) && value.paceIdentityAtVisit >= 0 && value.paceIdentityAtVisit <= 1)) &&
    (value.wallet == null || finite(value.wallet)) &&
    (value.purchasedSegmentIndexes == null || (Array.isArray(value.purchasedSegmentIndexes) && value.purchasedSegmentIndexes.every(Number.isInteger))) &&
    (value.tournamentId == null || typeof value.tournamentId === "string") &&
    (value.tournamentEntrantId == null || typeof value.tournamentEntrantId === "string") &&
    (value.capabilities == null || isRecord(value.capabilities)) &&
    (value.currentIntent == null || shotIntent(value.currentIntent)) &&
    (value.holePlans == null || (Array.isArray(value.holePlans) && value.holePlans.length <= M47_MAX_PLANS && value.holePlans.every(holePlan))) &&
    (value.holeReactions == null || (Array.isArray(value.holeReactions) && value.holeReactions.length <= M47_MAX_REACTIONS && value.holeReactions.every(holeReaction)));
}

function arrival(value: unknown): value is Arrival {
  if (!isRecord(value) || !finite(value.atMinute) || typeof value.archetype !== "string") return false;
  if (value.courseId != null && typeof value.courseId !== "string") return false;
  if (value.publicDrawIndex !== undefined && (!finite(value.publicDrawIndex)
    || !Number.isInteger(value.publicDrawIndex) || value.publicDrawIndex < 0 || value.publicDrawIndex >= MAX_ARRIVALS)) return false;
  if (value.invitedPartner !== undefined && (!isRecord(value.invitedPartner)
    || typeof value.invitedPartner.id !== "string" || typeof value.invitedPartner.name !== "string"
    || !value.invitedPartner.name.trim() || !value.invitedPartner.id || value.invitedPartner.id === value.personId
    || (value.invitedPartner.accepted !== undefined && value.invitedPartner.accepted !== true)
    || (value.invitedPartner.startedTogether !== undefined && (value.invitedPartner.startedTogether !== true || !value.invitedPartner.accepted))
    || value.invitedPartner.name.length > 128 || value.invitedPartner.id.length > 512)) return false;
  if (value.returningPersonality !== undefined && !validReturningPersonality(value.returningPersonality)) return false;
  if (value.returningSeed !== undefined && !finite(value.returningSeed)) return false;
  if (value.lastSharedShot !== undefined && !validSharedShot(value.lastSharedShot)) return false;
  if (value.paceIdentityAtVisit != null && (!finite(value.paceIdentityAtVisit) || value.paceIdentityAtVisit < 0 || value.paceIdentityAtVisit > 1)) return false;
  if (value.tournament == null) return true;
  return isRecord(value.tournament) && typeof value.tournament.eventId === "string" &&
    typeof value.tournament.entrantId === "string" && typeof value.tournament.name === "string" && finite(value.tournament.skill) &&
    (value.tournament.teeSet == null || value.tournament.teeSet === "forward" || value.tournament.teeSet === "member" || value.tournament.teeSet === "championship") &&
    (value.tournament.pinRotation == null || value.tournament.pinRotation === "A" || value.tournament.pinRotation === "B" || value.tournament.pinRotation === "C");
}

function tournament(value: unknown): boolean {
  if (value == null) return true;
  if (!isRecord(value) || typeof value.eventId !== "string" || typeof value.name !== "string") return false;
  if (value.courseId != null && typeof value.courseId !== "string") return false;
  if (value.tier !== "local" && value.tier !== "regional" && value.tier !== "championship") return false;
  if (!Array.isArray(value.standings) || value.standings.length > MAX_GOLFERS) return false;
  if (value.teeSet != null && value.teeSet !== "forward" && value.teeSet !== "member" && value.teeSet !== "championship") return false;
  if (value.pinRotation != null && value.pinRotation !== "A" && value.pinRotation !== "B" && value.pinRotation !== "C") return false;
  return value.standings.every((row) => isRecord(row) && typeof row.entrantId === "string" &&
    (row.golferId === null || Number.isInteger(row.golferId)) && typeof row.name === "string" &&
    typeof row.archetype === "string" && finite(row.holesCompleted) && finite(row.score) &&
    finite(row.scoreToPar) && typeof row.finished === "boolean");
}

function normalizedSpeed(value: unknown): SpeedName | null {
  if (value === "3x") return "4x";
  return value === "paused" || value === "1x" || value === "2x" || value === "4x" ? value : null;
}

function cloneSerializableState(state: Omit<LiveState, "walkCache">): Omit<LiveState, "walkCache"> {
  return JSON.parse(JSON.stringify(state)) as Omit<LiveState, "walkCache">;
}

export function snapshotLiveSimulation(args: {
  state: LiveState;
  pendingCash: number;
  speed: SpeedName;
  selectedGolferId: number | null;
  followSelected?: boolean;
  clockRemainderMinutes?: number;
  weekLedger?: LiveWeekLedger;
  trainingTime?: TrainingTimeRemainder;
  focusedShot?: FocusedShotSnapshotV1;
  weekReportPending?: WeekReportPendingV1;
}): LiveSimulationSnapshotV1 {
  const { walkCache: _walkCache, ...serializable } = args.state;
  void _walkCache;
  return {
    version: 6,
    state: cloneSerializableState(serializable),
    pendingCash: args.pendingCash,
    speed: args.speed,
    selectedGolferId: args.selectedGolferId,
    ...(args.selectedGolferId != null && args.followSelected != null && { followSelected: args.followSelected }),
    clockRemainderMinutes: Math.max(0, args.clockRemainderMinutes ?? 0),
    weekLedger: args.weekLedger ?? createWeekLedger(1),
    ...(args.trainingTime && { trainingTime: { ...args.trainingTime } }),
    ...(args.focusedShot && { focusedShot: structuredClone(args.focusedShot) }),
    ...(args.weekReportPending && { weekReportPending: { ...args.weekReportPending } }),
  };
}

/** A paid memory must have its own guest's sale, even after the short list of
 * recent service offers has rolled over. The transaction log spans the day. */
function validServiceEvidence(g: Golfer, state: Omit<LiveState, "walkCache">) {
  if (!validDetour(g, state) || !validVendorOffer(g, state)) return false;
  if ((g.needsUpdatedAt ?? 0) > state.dayMinute || (g.needRemark?.minute ?? 0) > state.dayMinute) return false;
  const sales = state.concessionTransactions;
  for (const stop of [g.snack, g.lastDrink]) {
    if (!stop) continue;
    if (!Array.isArray(sales) || stop.minute > state.dayMinute || !sales.some(sale => sale
      && sale.golferId === g.id && sale.personId === g.personId && sale.courseId === g.courseId
      && sale.holeId === stop.holeId && sale.amount === stop.amount && sale.atMinute === stop.minute
      && ("id" in stop ? sale.buildingType === "beverage_cart" && sale.id === stop.id : sale.buildingType === "snack_bar"))) return false;
  }
  return true;
}

export function restoreLiveSimulation(input: unknown): RestoredLiveSimulation | null {
  if (!isRecord(input) || (input.version !== 1 && input.version !== 2 && input.version !== 3 && input.version !== 4 && input.version !== 5 && input.version !== 6) || !isRecord(input.state)) return null;
  const state = input.state;
  if (!Array.isArray(state.golfers) || state.golfers.length > MAX_GOLFERS || state.golfers.some((g) => !golfer(g))) return null;
  if (!Array.isArray(state.arrivals) || state.arrivals.length > MAX_ARRIVALS || state.arrivals.some((a) => !arrival(a))) return null;
  if (!tournament(state.tournament)) return null;
  if (state.bookingWeek !== undefined && !Number.isInteger(state.bookingWeek)) return null;
  if (state.refreshments !== undefined && (!Array.isArray(state.refreshments) || state.refreshments.length > 48
    || !state.refreshments.every(validRefreshment) || new Set(state.refreshments.map(r => r.id)).size !== state.refreshments.length)) return null;
  if (state.receipts !== undefined && !validVisitReceipts(state.receipts)) return null;
  if (state.paidStarts !== undefined && (!finite(state.paidStarts) || !Number.isInteger(state.paidStarts)
    || state.paidStarts < 0 || !finite(state.roundsStarted) || state.paidStarts > state.roundsStarted)) return null;
  if (state.nextTeeFreeAtByCourse != null && (!isRecord(state.nextTeeFreeAtByCourse) || Object.values(state.nextTeeFreeAtByCourse).some((value) => !finite(value)))) return null;
  if (state.perCourse != null && (!isRecord(state.perCourse) || Object.values(state.perCourse).some((value) => {
    if (!isRecord(value) || typeof value.courseName !== "string") return true;
    if (value.bookedGreenFee !== undefined && (!finite(value.bookedGreenFee)
      || !Number.isInteger(value.bookedGreenFee) || value.bookedGreenFee < 0 || value.bookedGreenFee > GREEN_FEE_MAX)) return true;
    return ["arrivals", "roundsStarted", "roundsFinished", "greenFees", "satisfactionSum", "promoters", "detractors", "willReturnCount"].some((key) => !finite(value[key]));
  }))) return null;
  for (const key of [
    "dayIndex", "dayMinute", "nextArrivalIdx", "nextGolferId", "greenFeeCollected",
    "roundsStarted", "roundsFinished", "satisfactionSum", "promoters", "detractors",
    "willReturnCount", "reconcileEpoch", "nextTeeFreeAt", "seed",
  ] as const) {
    if (!finite(state[key])) return null;
  }
  if (typeof state.dayOver !== "boolean") return null;
  const speed = normalizedSpeed(input.speed);
  if (!finite(input.pendingCash) || input.pendingCash < 0 || !speed) return null;
  if (input.clockRemainderMinutes != null && (!finite(input.clockRemainderMinutes) || input.clockRemainderMinutes < 0)) return null;
  if (input.selectedGolferId !== null && !Number.isInteger(input.selectedGolferId)) return null;
  const weekLedger = normalizeWeekLedger(input.weekLedger, 1);
  const marker = input.weekReportPending;
  let weekReportPending: WeekReportPendingV1 | undefined;
  if (marker !== undefined) {
    if (!isRecord(marker) || Object.keys(marker).length !== 3 || marker.version !== 1
      || !finite(marker.week) || !Number.isSafeInteger(marker.week) || marker.week < 1
      || weekLedger.week !== marker.week + 1 || state.dayIndex !== 0 || state.dayOver
      || state.dayMinute !== LIVE.day.openMinute || speed !== "paused" || input.trainingTime != null
      || !normalizedSpeed(marker.resumeSpeed) || normalizedSpeed(marker.resumeSpeed) !== marker.resumeSpeed) return null;
    weekReportPending = { version: 1, week: marker.week, resumeSpeed: normalizedSpeed(marker.resumeSpeed)! };
  }
  const training = input.trainingTime;
  let trainingTime: TrainingTimeRemainder | undefined;
  if (training !== undefined) {
    if (!isRecord(training) || speed !== "paused" || state.dayOver || state.dayIndex !== 0 || state.dayMinute !== LIVE.day.openMinute
      || !finite(training.completedWeek) || !Number.isSafeInteger(training.completedWeek) || training.completedWeek < 1 || weekLedger.week !== training.completedWeek + 1
      || !finite(training.remainingSteps) || !Number.isInteger(training.remainingSteps)
      || training.remainingSteps < 0 || training.remainingSteps > MAX_TRAINING_STEPS
      || (training.settlementId !== `training-${training.completedWeek}-6-1`
        && training.settlementId !== `training-${training.completedWeek}-6-2`)) return null;
    const resumeSpeed = normalizedSpeed(training.resumeSpeed);
    if (!resumeSpeed) return null;
    trainingTime = { completedWeek: training.completedWeek, remainingSteps: training.remainingSteps, resumeSpeed, settlementId: training.settlementId };
  }

  const serializable = cloneSerializableState(state as unknown as Omit<LiveState, "walkCache">);
  if (!validVendors(serializable)) return null;
  if (!serializable.golfers.every(g => validServiceEvidence(g, serializable))) return null;
  const review = serializable.groundReview;
  if (review !== undefined && (!isRecord(review) || typeof review.due !== "boolean"
    || !Number.isSafeInteger(review.hole) || review.hole < 1 || review.hole > 36
    || !Number.isSafeInteger(review.x) || review.x < 0 || !Number.isSafeInteger(review.y) || review.y < 0
    || !["tree", "rock", "bush"].includes(review.type))) delete serializable.groundReview;
  if (serializable.localPractice) {
    const restored = normalizeLocalPractice(serializable.localPractice, shotOutcome);
    if (restored) serializable.localPractice = restored;
    else delete serializable.localPractice;
  }
  const liveExperience = normalizeExperienceAxes(serializable);
  serializable.economicPressure = liveExperience.economicPressure;
  if (serializable.weather) {
    serializable.weather.environment = normalizeShotEnvironmentV1(
      serializable.weather.environment,
      serializable.weather.daily.windMph,
    );
  }
  delete serializable.difficulty;
  const stateSeed = finite(state.seed) ? state.seed : 0;
  serializable.golfers = serializable.golfers.map((g) => ({
    ...g,
    capabilities: normalizeGolferCapabilities(g.capabilities, () => createGolferCapabilities({
      personality: g.personality,
      seed: stableGolferSeed(g.personId ?? `${g.name}:${g.id}`, stateSeed + g.id),
    })),
    holePlans: Array.isArray(g.holePlans) ? g.holePlans.slice(-M47_MAX_PLANS) : [],
    shotOutcomes: Array.isArray(g.shotOutcomes) ? g.shotOutcomes.slice(-M47_MAX_OUTCOMES).map(normalizeShotOutcome) : [],
    holeReactions: Array.isArray(g.holeReactions) ? g.holeReactions.slice(-M47_MAX_REACTIONS) : [],
    // An old save starts tracking needs now. Do not simulate past purchases
    // again, or charge the golfer for time since a historic tee time.
    walkLoad: g.walkLoad ?? 0,
    needs: g.needs ?? initialNeeds(stateSeed ^ g.id),
    needsUpdatedAt: g.needsUpdatedAt ?? serializable.dayMinute,
    lastDrink: g.lastDrink ?? (g.refreshment?.result === "served" ? g.refreshment : undefined),
    wallet: g.wallet ?? 0,
    purchasedSegmentIndexes: g.purchasedSegmentIndexes ?? [],
    teeSet: g.teeSet ?? "member",
    pinRotation: g.pinRotation ?? "A",
    groupId: g.groupId ?? `${g.courseId ?? "course"}-solo-${g.id}`,
    groupStartedAt: g.groupStartedAt ?? serializable.dayMinute,
    waitMinutes: g.waitMinutes ?? 0,
    pacePreference: g.pacePreference ?? g.personality.skill,
    paceIdentityAtVisit: g.paceIdentityAtVisit ?? 0.5,
    marshalInterventions: g.marshalInterventions ?? 0,
    forcedPickups: g.forcedPickups ?? 0,
    drinksServed: g.drinksServed ?? 0,
    alcoholUnits: g.alcoholUnits ?? 0,
    hospitalityDelay: g.hospitalityDelay ?? 0,
    disorderIncidents: g.disorderIncidents ?? 0,
    completionStatus: g.completionStatus === "daylight" || g.completionStatus === "congestion_abandonment"
      ? g.completionStatus
      : "completed",
  }));
  serializable.arrivals = serializable.arrivals.map((arrival, index) => ({
    ...arrival,
    groupId: arrival.groupId ?? `${arrival.courseId ?? "course"}-solo-arrival-${index}`,
    paceIdentityAtVisit: arrival.paceIdentityAtVisit ?? 0.5,
  }));
  serializable.groups ??= serializable.golfers.map((g) => ({ id: g.groupId!, courseId: g.courseId ?? "course-primary", bookedAt: g.groupStartedAt ?? serializable.dayMinute, startedAt: g.groupStartedAt ?? serializable.dayMinute, golferIds: [g.id], waitMinutes: g.waitMinutes ?? 0, blocked: false, interventions: g.marshalInterventions ?? 0, pickups: g.forcedPickups ?? 0, finishedAt: null }));
  serializable.pace ??= emptyPaceDayMetrics();
  serializable.pace.perCourse ??= {};
  serializable.marshalCoverageByCourse ??= {};
  serializable.beverageCoverageByCourse ??= {};
  serializable.overtimeRateByCourse ??= {};
  serializable.operationsByCourse ??= {};
  serializable.concessionCollected ??= 0;
  serializable.concessionTransactions ??= [];
  serializable.concessionByType ??= {};
  serializable.m51 = normalizeM51LiveMobilityState(serializable.m51, stateSeed);
  if (serializable.tournament) {
    serializable.tournament.teeSet ??= "member";
    serializable.tournament.pinRotation ??= "A";
    serializable.tournament.ordinaryPinRotation ??= "A";
    serializable.tournament.qualificationSnapshot ??= {
      eligible: true,
      teeSet: serializable.tournament.teeSet,
      pinRotation: serializable.tournament.pinRotation,
      rating: 0,
      slope: 113,
      effectiveYardage: 0,
      completeRotations: [serializable.tournament.pinRotation],
      requirements: [],
      blockingReasons: [],
    };
  }
  const restoredState: LiveState = {
    ...serializable,
    greenDrainageLevel: finite(serializable.greenDrainageLevel)
      ? Math.max(0, Math.min(3, Math.round(serializable.greenDrainageLevel)))
      : 0,
    walkCache: new Map(),
  };
  const focus = restoreFocusedShot(input.focusedShot, restoredState);
  return {
    state: restoredState,
    ...(input.version === 6 && typeof input.followSelected === "boolean"
      && restoredState.golfers.some(g => g.id === input.selectedGolferId)
      && { followSelected: input.followSelected }),
    ...(focus && focus.golferId === input.selectedGolferId && { focusedShot: snapshotFocusedShot(focus) }),
    ...(weekReportPending && { weekReportPending }),
    pendingCash: input.pendingCash,
    speed,
    selectedGolferId: input.selectedGolferId as number | null,
    clockRemainderMinutes: finite(input.clockRemainderMinutes) ? input.clockRemainderMinutes : 0,
    weekLedger,
    ...(trainingTime && { trainingTime }),
  };
}
