import { clubhouseCompany } from "./clubhouseCompany";
import { standingBag } from "./standingBag";
import { walkingCompany } from "./walkingCompany";
import { walkingStyle } from "./walkingStyle";
import { initialNeeds, noticeNeeds, relieveNeeds, serviceBudget, updateNeeds, wantsSnack } from "./golferNeeds";
import { tickVendors } from "./vendorPatrol";
import { buildingEntranceCandidates } from "../models/buildings";
import { cancelDetour, cancelVendorOffer, renderDetour, renderVendorOffer, snackPrice, startDetour, startMidHoleDetour, stepDetour, stepVendorOffer } from "./refreshmentDetour";
import { confirmJointStart, courseRemark, witnessDrive } from "./courseEncounters";
import { recordFacilityVisit, recordFirstFee } from "./visitReceipts";
import { activeTeeGroups } from "./queueWatch";
import { resolveTeeClearance } from "./teeClearance";
import { stageGroupTurns } from "./groupTurns";
import type { Course, PaceCompensationPolicy, Point, World } from "../models/types";
import { bookedPinRotations, frozenCompletedPin, requestedPinForHole } from "./pinSetup";
import { mulberry32 } from "../../utils/rng";
import { getGolferProfile } from "../sim/golferProfiles";
import { scoreCourseHoles } from "../sim/holes";
import { ARCHETYPES, golferName } from "./archetypes";
import { rollPersonality, solverProfileForSkill } from "./personality";
import { createGolferCapabilities, stableGolferSeed } from "./capabilities";
import { economicPressureForWorld, getEconomicPressure } from "../balance/experience";
import { buildGolferRound, entryPoint, planFromHole, type BuiltRound } from "./golfer";
import { buildStrategicGolferRound } from "./m47Round";
import type { ControlledRoundSnapshotV2 } from "../rules/roundSnapshot";
import { advanceGolfer, sampleGolferBetweenSteps } from "./golfer";
import { planEstateDay } from "./spawn";
import { createLiveWalkingRouter as makeRouter } from "../paths/pathMovementAdapter";
import { LIVE } from "./liveConfig";
import type { Arrival, Golfer, GolferRenderData, LiveState, RoundReactions } from "./types";
import { rollDiscretionaryWallet } from "./concessions";
import type { CompletedRound } from "../retention/types";
import { sampleRetainedShotMotion } from "../rules/shotMotion";
import { onTreeRough } from "../geometry/treeFootprint";
import type { LiveShotOutcome } from "./m47Types";
import { M47_MAX_OUTCOMES } from "./m47Types";
import { createLiveTournament, planTournamentDay, tournamentForDate, updateTournamentStanding } from "../tournaments/tournaments";
import { getTeeBox, preferredTeeForArchetype } from "../models/courseSetup";
import { activeCourseLayout, courseForHoleIds, courseForLayout, layoutById, operatingCourseViews } from "../models/courseLayouts";
import {
  cohortFromGolfer,
  courseOperations,
  emptyPaceDayMetrics,
  ensureCoursePaceMetrics,
  groupTimeParMinutes,
  isStaffOnDuty,
  normalizedStaff,
} from "./pace";
import { activeWeather, seasonalState, weatherModifiers } from "../seasons/seasons";
import { BALANCE } from "../balance/balanceConfig";
import { paceIdentity, paceRepeatIntentModifier } from "./paceHistory";
import { observeM49Round } from "../m49/experience";
import { observedM49MobilityEvidence } from "../m49/mobility";
import { emptyM51LiveMobilityState } from "../m51/mobility";
import { applyGolferMobilityReaction, reapplyGroupMobility, releaseFinishedMobilityGroups, reserveGroupMobility } from "../m51/operations";
import { acceptsPublicStarts } from "../sim/isCoursePlayable";
import { shotEnvironmentFromWeather } from "../rules/shotEnvironment";
import { applyBridgeYield } from "./bridgeYield";
import { applyRentalCompany, mobilityPresentation } from "./mixedCompany";
import { applyGreenHands } from "./greenHands";
import { applyGreenExit } from "./greenExit";
import { applyPaidArrival } from "./paidArrival";
import { applyPartnerMoments, greenGallery } from "./partnerMoments";
import { applyPreShotPoses } from "./preShotPose";
import { applyGroupAttention } from "./groupAttention";
import { applyTeeCompany } from "./teeCompany";
import { separateSharedWalkers, spacePuttingPartners } from "./sharedWalkers";
import { spaceFairwayPartners } from "./fairwayWait";

export interface PublicOperationPolicy {
  /** A completed private preview permits public play on a valid three-hole layout. */
  tutorialThreeHolePreview?: boolean;
}

function segmentTerrain(course: Course, point: Point) {
  const x = Math.max(0, Math.min(course.width - 1, Math.round(point.x)));
  const y = Math.max(0, Math.min(course.height - 1, Math.round(point.y)));
  const terrain = course.tiles[y * course.width + x] ?? "rough";
  return terrain === "fairway" && onTreeRough(course, point) ? "rough" : terrain;
}

function staffCoverageAtMinute(
  world: World,
  course: Course,
  courseViews: ReturnType<typeof operatingCourseViews>,
  minute: number,
) {
  const marshalCoverageByCourse: Record<string, number> = {};
  const beverageCoverageByCourse: Record<string, number> = {};
  const overtimeRateByCourse: Record<string, number> = {};
  for (const member of normalizedStaff(world, course)) {
    if (!isStaffOnDuty(member, minute)) continue;
    const courseId = member.courseId ?? courseViews[0]?.layout.id;
    if (!courseId) continue;
    if (member.role === "marshal") marshalCoverageByCourse[courseId] = (marshalCoverageByCourse[courseId] ?? 0) + 1;
    if (member.role === "cart_attendant") beverageCoverageByCourse[courseId] = (beverageCoverageByCourse[courseId] ?? 0) + 1;
    overtimeRateByCourse[courseId] = (overtimeRateByCourse[courseId] ?? 0)
      + member.weeklyWage / BALANCE.paceOperations.staffHoursPerWeek * BALANCE.paceOperations.overtimePremium;
  }
  return { marshalCoverageByCourse, beverageCoverageByCourse, overtimeRateByCourse };
}

function eligibleArrivalViews(course: Course, policy?: PublicOperationPolicy) {
  return operatingCourseViews(course).filter(({ layout, course: view }) =>
    acceptsPublicStarts(view, layout, policy?.tutorialThreeHolePreview)
  );
}

/** True when at least one operating layout may receive a real tee sheet. */
export function courseCanReceiveLiveArrivals(course: Course, policy?: PublicOperationPolicy): boolean {
  return eligibleArrivalViews(course, policy).length > 0;
}

export function shouldHoldUnopenedLiveDay(
  state: LiveState,
  canReceiveArrivals: boolean | (() => boolean),
): boolean {
  // Once the final tee window has passed, an empty day must close and settle.
  return state.dayMinute <= LIVE.day.lastArrivalMinute
    && state.arrivals.length === 0
    && state.golfers.length === 0
    && state.roundsStarted === 0
    && state.roundsFinished === 0
    && !(typeof canReceiveArrivals === "function" ? canReceiveArrivals() : canReceiveArrivals);
}

export function createLiveState(
  course: Course,
  world: World,
  dayIndex: number,
  policy?: PublicOperationPolicy,
): LiveState {
  const seed = (world.runSeed | 0) + dayIndex * 7919;
  const courseViews = operatingCourseViews(course);
  // Legacy one-hole fixtures/saves explicitly opt into partial operation. A
  // normal authored layout must pass the same playability gate used by the
  // economy and tutorial before it can receive a tee sheet.
  const arrivalViews = eligibleArrivalViews(course, policy);
  const tournamentEvent = tournamentForDate(world, dayIndex, course);
  const tournamentCourse = tournamentEvent
    ? tournamentEvent.courseId
      ? arrivalViews.find(({ layout }) => layout.id === tournamentEvent.courseId)
      : arrivalViews[0]
    : undefined;
  const rawArrivals = tournamentEvent && tournamentCourse
    ? planTournamentDay(
      tournamentEvent,
      LIVE.day.firstArrivalMinute,
      LIVE.day.teeGapMinutes,
      courseOperations(course, tournamentEvent.courseId).maxGroupSize,
    )
    : tournamentEvent
      ? []
      : planEstateDay(course, world, seed, arrivalViews, dayIndex);
  const seasonal = seasonalState(world, course, dayIndex);
  const dailyWeather = activeWeather(world, course, dayIndex);
  const dailyWeatherModifiers = weatherModifiers(dailyWeather, seasonal.operations.drainageLevel);
  const arrivals = rawArrivals.map((arrival, index) => {
    const courseId = arrival.courseId ?? tournamentEvent?.courseId ?? activeCourseLayout(course).id;
    return {
      ...arrival,
      ...(!arrival.tournament && !arrival.personId ? {
        personId: ["guest", world.runSeed, world.week, dayIndex, arrival.publicDrawIndex ?? index].join("-"), firstBooking: true,
      } : {}),
      groupId: arrival.groupId ?? `${courseId}-solo-${index + 1}`,
      paceIdentityAtVisit: paceIdentity(world, courseId).score,
    };
  });
  const perCourse = Object.fromEntries(courseViews.map(({ layout }) => [layout.id, {
    courseName: layout.name,
    bookedGreenFee: layout.greenFee,
    arrivals: arrivals.filter((arrival) => arrival.courseId === layout.id).length,
    roundsStarted: 0,
    roundsFinished: 0,
    greenFees: 0,
    satisfactionSum: 0,
    promoters: 0,
    detractors: 0,
    willReturnCount: 0,
  }]));
  const { marshalCoverageByCourse, beverageCoverageByCourse, overtimeRateByCourse } = staffCoverageAtMinute(world, course, courseViews, LIVE.day.openMinute);
  const groups = [...new Map(arrivals.map((arrival) => [arrival.groupId!, {
    id: arrival.groupId!, courseId: arrival.courseId ?? courseViews[0]?.layout.id ?? "course-primary",
    bookedAt: arrival.atMinute, startedAt: null, golferIds: [], waitMinutes: 0, blocked: false,
    interventions: 0, pickups: 0, finishedAt: null,
  }])).values()];
  return {
    economicPressure: economicPressureForWorld(world),
    bookingWeek: world.week,
    dayIndex,
    dayMinute: LIVE.day.openMinute,
    golfers: [],
    arrivals,
    nextArrivalIdx: 0,
    nextGolferId: 1,
    paidStarts: 0,
    greenFeeCollected: 0,
    concessionCollected: 0,
    concessionTransactions: [],
    concessionByType: {},
    roundsStarted: 0,
    roundsFinished: 0,
    satisfactionSum: 0,
    promoters: 0,
    detractors: 0,
    willReturnCount: 0,
    reconcileEpoch: 0,
    nextTeeFreeAt: 0,
    nextTeeFreeAtByCourse: {},
    perCourse,
    walkCache: new Map(),
    dayOver: false,
    seed,
    tournament: tournamentEvent ? createLiveTournament(tournamentEvent, course) : undefined,
    groups,
    pace: emptyPaceDayMetrics(courseViews.map(({ layout }) => layout.id)),
    marshalCoverageByCourse,
    beverageCoverageByCourse,
    overtimeRateByCourse,
    operationsByCourse: Object.fromEntries(courseViews.map(({ layout }) => {
      const operations = courseOperations(course, layout.id);
      return [layout.id, tournamentEvent?.courseId === layout.id || (!tournamentEvent?.courseId && tournamentEvent)
        ? { ...operations, daylightPolicy: "finish_started" as const }
        : operations];
    })),
    weather: { daily: dailyWeather, modifiers: dailyWeatherModifiers, environment: shotEnvironmentFromWeather(dailyWeather) },
    greenDrainageLevel: seasonal.operations.drainageLevel,
    observedRounds: [],
    m51: emptyM51LiveMobilityState(seed),
  };
}

/**
 * Populate the tee sheet when an initially unplayable course is opened during
 * the current day. The predicate is deliberately state-based rather than an
 * ephemeral React transition: a restored opening-day snapshot with no
 * arrivals receives the same deterministic handoff, while a day that has
 * already admitted or completed golfers can never be refilled.
 */
export function ensureOpeningDayArrivals(
  state: LiveState,
  course: Course,
  world: World,
  policy?: PublicOperationPolicy,
): boolean {
  const pristineOpeningDay =
    !state.dayOver
    && state.arrivals.length === 0
    && state.nextArrivalIdx === 0
    && state.golfers.length === 0
    && state.roundsStarted === 0
    && state.roundsFinished === 0
    && state.greenFeeCollected === 0
    && state.concessionCollected === 0
    && state.dayMinute <= LIVE.day.lastArrivalMinute;
  if (!pristineOpeningDay) return false;

  const planned = createLiveState(course, world, state.dayIndex, policy);
  if (planned.arrivals.length === 0) return false;

  const currentMinute = state.dayMinute;
  const firstGroupId = planned.arrivals[0]?.groupId;
  const acceleratedMinute = Math.min(
    planned.arrivals[0]?.atMinute ?? LIVE.day.firstArrivalMinute,
    currentMinute + 2,
  );
  planned.arrivals = planned.arrivals.map((arrival) =>
    arrival.groupId === firstGroupId ? { ...arrival, atMinute: acceleratedMinute } : arrival
  ).sort((a, b) => a.atMinute - b.atMinute || (a.courseId ?? "").localeCompare(b.courseId ?? ""));
  for (const group of planned.groups ?? []) {
    if (group.id === firstGroupId) group.bookedAt = acceleratedMinute;
  }

  // The current state is known to be pristine, so replacing its day-planning
  // structures cannot discard play. Preserve only the clock already shown to
  // the player and keep the mutable state object's identity for the rAF loop.
  Object.assign(state, planned, {
    dayMinute: currentMinute,
    nextTeeFreeAt: currentMinute,
  });
  return true;
}

// Turn a finished golfer's observed round into a discrete reaction. Kept here
// (not on the golfer) so it reads only final state and stays deterministic.
function classifyReaction(g: Golfer): { promoter: boolean; detractor: boolean; willReturn: boolean } {
  const r = LIVE.reactions;
  const returnScore = g.mood
    + (g.personality.patience - 0.5) * r.returnPatienceNudge
    + paceRepeatIntentModifier(g.paceIdentityAtVisit ?? 0.5, g.pacePreference ?? 0.5);
  return {
    promoter: g.mood >= r.promoterMood,
    detractor: g.mood <= r.detractorMood,
    willReturn: returnScore >= r.returnMood,
  };
}

export type ArrivalPlanningState = Pick<LiveState, "seed" | "nextGolferId" | "dayMinute" | "walkCache"
  | "economicPressure" | "weather" | "greenDrainageLevel" | "operationsByCourse" | "tournament">;

export function spawnGolfer(state: ArrivalPlanningState, course: Course, arrival: Arrival): Golfer {
  const id = state.nextGolferId++;
  const arch = ARCHETYPES[arrival.archetype];
  // A new start changes the live ID, but must not reroll the guest.
  const drawId = arrival.publicDrawIndex == null ? id : arrival.publicDrawIndex + 1;
  const rng = mulberry32(state.seed + drawId * 131);
  // Roll this individual's personality, then plan their round from the shot
  // model their rolled skill implies (not a fixed per-archetype tier).
  const dp = getEconomicPressure(state.economicPressure);
  const rolledPersonality = rollPersonality(arch.personality, rng, {
    patience: dp.patienceMult,
    spend: dp.spendMult,
  });
  const personality = arrival.tournament
    ? { ...rolledPersonality, skill: Math.max(0, Math.min(1, arrival.tournament.skill)), consistency: Math.max(rolledPersonality.consistency, .62) }
    : arrival.returningPersonality ?? rolledPersonality;
  const capabilities = createGolferCapabilities({
    personality,
    seed: arrival.returningSeed ?? stableGolferSeed((arrival.firstBooking ? undefined : arrival.personId) ?? arrival.tournament?.entrantId ?? `${state.seed}:${drawId}`, state.seed + drawId),
  });
  const courseId = arrival.courseId ?? state.tournament?.courseId ?? activeCourseLayout(course).id;
  const roundCourse = courseForLayout(course, courseId);
  const layout = layoutById(course, courseId) ?? activeCourseLayout(course);
  const baseProfile = getGolferProfile(solverProfileForSkill(personality.skill), roundCourse);
  const profile = state.weather ? {
    ...baseProfile,
    clubs: baseProfile.clubs.map((club) => ({
      ...club,
      carryYards: club.carryYards * state.weather!.modifiers.carryMultiplier,
      dispersionTilesBase: club.dispersionTilesBase * state.weather!.modifiers.dispersionMultiplier,
    })),
  } : baseProfile;
  const entry = entryPoint(roundCourse);
  const wallet = rollDiscretionaryWallet(personality, rng);
  const preferredTeeSet = preferredTeeForArchetype(arch.name);
  const operations = state.operationsByCourse?.[courseId] ?? courseOperations(course, courseId);
  const guidedTeeSet = operations.teeGuidance === "required"
    ? personality.skill < .48 ? "forward" : personality.skill > .86 ? "championship" : "member"
    : preferredTeeSet;
  const teeSet = arrival.tournament?.teeSet ?? (roundCourse.holes.every((hole) => !getTeeBox(hole, "member") || !!getTeeBox(hole, guidedTeeSet))
    ? guidedTeeSet
    : "member");
  const pinRotation = arrival.tournament?.pinRotation ?? roundCourse.activePinRotation ?? "A";
  const round = buildGolferRound({
    allowPublicGimme: !arrival.tournament && !state.tournament,
    course: roundCourse,
    profile,
    entry,
    rng,
    personality,
    route: makeRouter(course, state.walkCache),
    wallet,
    teeSet,
    pinRotation,
    capabilities,
    weather: state.weather ? {
      kind: state.weather.daily.kind,
      temperatureF: state.weather.daily.temperatureF,
      windMph: state.weather.daily.windMph,
      rainInches: state.weather.daily.rainInches,
      carryMultiplier: state.weather.modifiers.carryMultiplier,
      dispersionMultiplier: state.weather.modifiers.dispersionMultiplier,
      paceMultiplier: state.weather.modifiers.paceMultiplier,
      environment: state.weather.environment,
    } : undefined,
    drainageLevel: state.greenDrainageLevel,
  });
  if (state.weather && state.weather.modifiers.paceMultiplier !== 1) {
    round.segments = round.segments.map((segment) => segment.kind === "walk" || segment.kind === "pause"
      ? { ...segment, dur: segment.dur * state.weather!.modifiers.paceMultiplier }
      : segment);
  }
  const holeIds = roundCourse.holes.map((hole) => hole.id!).filter(Boolean);
  round.segments = round.segments.map((segment) => ({ ...segment, holeId: segment.holeIndex >= 0 ? holeIds[segment.holeIndex] : undefined }));
  return {
    id,
    personId: arrival.personId,
    lastSharedShot: arrival.lastSharedShot,
    walkLoad: 0,
    needs: initialNeeds(state.seed ^ id),
    needsUpdatedAt: state.dayMinute,
    name: arrival.tournament?.name ?? arrival.name ?? golferName(rng(), rng()),
    archetype: arch.name,
    teeSet,
    pinRotation,
    pinRotationsByHole: bookedPinRotations(holeIds, pinRotation),
    courseId,
    courseName: layout.name,
    holeIds,
    personality,
    color: arch.color,
    segments: round.segments,
    segIndex: 0,
    segElapsed: 0,
    pos: { ...entry },
    ball: null,
    holePar: round.holePar,
    holeStrokes: round.holeStrokes,
    scoredHoles: 0,
    currentHole: -1,
    strokes: 0,
    scoreToPar: 0,
    mood: LIVE.mood.start,
    thought: null,
    thoughtUntil: 0,
    finished: false,
    spent: 0,
    wallet,
    purchasedSegmentIndexes: [],
    tournamentId: arrival.tournament?.eventId,
    tournamentEntrantId: arrival.tournament?.entrantId,
    groupId: arrival.groupId ?? `${courseId}-solo-${id}`,
    groupStartedAt: state.dayMinute,
    waitMinutes: 0,
    pacePreference: personality.pacePreference ?? personality.skill,
    paceIdentityAtVisit: arrival.paceIdentityAtVisit ?? 0.5,
    marshalInterventions: 0,
    forcedPickups: 0,
    drinksServed: 0,
    alcoholUnits: 0,
    hospitalityDelay: 0,
    disorderIncidents: 0,
    completionStatus: "completed",
    capabilities: round.capabilities ?? capabilities,
    holePlans: round.holePlans,
    shotOutcomes: round.shotOutcomes,
    holeReactions: round.holeReactions,
  };
}

/** Seed 100 active golfers across one immutable round plan for render perf QA. */
export function createRenderPerfLiveState(course: Course, world: World): LiveState {
  // The render fixture measures sprites, culling, and frame work—not route
  // planning. Always build its one golfer template on a tiny synthetic course
  // so the dressed fixture's route evidence is never multiplied by 100 when
  // the fixture is snapshotted and restored.
  const firstHole = course.holes.find((hole) => hole.tee && hole.green);
  const templateCourse: Course = {
    ...course,
    width: 24,
    height: 18,
    tiles: new Array(24 * 18).fill("fairway"),
    elevations: new Array(24 * 18).fill(0),
    holes: [{ id: "perf-hole", tee: { x: 3, y: 9 }, green: { x: 20, y: 9 }, parMode: "MANUAL", parManual: 4, name: firstHole?.name ?? "Performance Hole" }],
    layouts: [{ id: "perf-course", name: "Performance Course", draftHoleIds: ["perf-hole"], publishedHoleIds: ["perf-hole"], roundLength: 9, state: "open", greenFee: course.baseGreenFee, legacyPartial: true }],
    activeCourseId: "perf-course",
    obstacles: [], buildings: [], decorations: [], estate: undefined,
  };
  const state = createLiveState(templateCourse, world, 0);
  const template = spawnGolfer(state, templateCourse, { atMinute: LIVE.day.openMinute, archetype: "casual" });
  const active = activeCourseLayout(course);
  const colors = Object.values(ARCHETYPES).map((archetype) => archetype.color);
  state.golfers = Array.from({ length: 100 }, (_, index) => {
    const holeIndex = index % 18;
    const pos = { x: 12 + ((index * 17) % 85), y: 5 + holeIndex * 3 };
    const to = { x: Math.min(course.width - 2, pos.x + 1), y: pos.y };
    return {
      ...template,
      id: index + 1,
      name: `Perf Golfer ${index + 1}`,
      color: colors[index % colors.length],
      segments: [{ kind: "walk" as const, from: pos, to, holeIndex, dur: 10_000 }],
      // These synthetic walkers never played the template's retained shots.
      // Keep saved shot ownership consistent with the replaced itinerary.
      shotOutcomes: [],
      segIndex: 0,
      segElapsed: (index % 100) * 10,
      pos,
      ball: null,
      currentHole: holeIndex,
      currentHoleId: active.publishedHoleIds[holeIndex % active.publishedHoleIds.length],
      courseId: active.id,
      courseName: active.name,
      holeIds: active.publishedHoleIds,
      pinRotationsByHole: bookedPinRotations(active.publishedHoleIds, template.pinRotation ?? "A"),
      holePar: new Array(18).fill(5),
      holeStrokes: new Array(18).fill(5),
      mood: 0.2 + (index % 8) * 0.1,
    };
  });
  state.arrivals = [];
  state.nextArrivalIdx = 0;
  state.nextGolferId = 101;
  state.roundsStarted = 100;
  state.dayMinute = LIVE.day.openMinute + 240;
  state.nextTeeFreeAt = state.dayMinute + LIVE.day.teeGapMinutes;
  return state;
}

export interface QueueDeparture {
  golferId: number;
  golferName: string;
  courseId: string;
  holeIndex: number;
  holeId?: string;
  waitMinutes: number;
  amount: number;
  policy: PaceCompensationPolicy;
}

export interface StepEvents {
  queueDepartures?: QueueDeparture[];
  cashDelta: number; // green fees collected this step
  finishedThisStep: number;
  completedRounds: CompletedRound[];
}

// currentHole remains on the last scorecard entry during the walk home.
// Allow the full green-exit staging window (0.3 clearing + 0.7 regrouping)
// before releasing the following party, without shortening the return walk.
function clearOfLastGreen(g: Golfer): boolean {
  const segment = g.segments[g.segIndex];
  return g.scoredHoles >= g.holePar.length
    && segment?.kind === "walk" && segment.holeIndex < 0 && g.segElapsed >= 1;
}

// Advance the live day by dtMin game-minutes. Mutates and returns state; also
// returns the cash collected this step so the caller can update world.cash.
export function stepLive(
  state: LiveState,
  course: Course,
  dtMin: number,
  world?: World,
  prepared?: import("./arrivalPlanner").ArrivalPlanner,
): StepEvents {
  if (state.dayOver || dtMin <= 0) return { cashDelta: 0, finishedThisStep: 0, completedRounds: [] };

  state.dayMinute += dtMin;
  if (world) {
    const coverage = staffCoverageAtMinute(world, course, operatingCourseViews(course), state.dayMinute);
    state.marshalCoverageByCourse = coverage.marshalCoverageByCourse;
    state.beverageCoverageByCourse = coverage.beverageCoverageByCourse;
    state.overtimeRateByCourse = coverage.overtimeRateByCourse;
  }
  tickVendors(state, course, world);
  let cashDelta = 0;
  let finishedThisStep = 0;
  const completedRounds: CompletedRound[] = [];
  let queueDepartures: QueueDeparture[] | undefined;

  // Spawn arrivals that are now due (no arrivals after close). The first tee
  // only clears every `teeGapMinutes`, so backed-up arrivals queue instead of
  // all teeing off together (ZKU-110).
  while (
    state.nextArrivalIdx < state.arrivals.length &&
    state.arrivals[state.nextArrivalIdx].atMinute <= state.dayMinute
  ) {
    const firstIndex = state.nextArrivalIdx;
    const first = state.arrivals[firstIndex];
    const groupId = first.groupId ?? `${first.courseId ?? "course"}-solo-${firstIndex}`;
    const batch: Arrival[] = [];
    const courseId = first.courseId ?? activeCourseLayout(course).id;
    const operations = state.operationsByCourse?.[courseId] ?? courseOperations(course, courseId);
    if (state.dayMinute < (state.nextTeeFreeAtByCourse?.[courseId] ?? 0)) break;
    while (state.nextArrivalIdx < state.arrivals.length && (state.arrivals[state.nextArrivalIdx].groupId ?? `${state.arrivals[state.nextArrivalIdx].courseId ?? "course"}-solo-${state.nextArrivalIdx}`) === groupId) {
      batch.push(state.arrivals[state.nextArrivalIdx++]);
    }
    if (state.dayMinute > operations.lastTeeMinute || state.dayMinute > LIVE.day.closeMinute) {
      const group = state.groups?.find((candidate) => candidate.id === groupId);
      if (group) group.finishedAt = state.dayMinute;
      continue;
    }
    // Only the planning work is speculative. Time, fees, group turns and
    // mobility remain owned by this exact admission step, including on reload.
    const golfers = prepared?.take(state, course, firstIndex, batch)
      ?? batch.map((arrival) => spawnGolfer(state, course, { ...arrival, groupId }));
    const mobility = reserveGroupMobility(state, course, golfers);
    stageGroupTurns(golfers, state.tournament ? undefined : world?.experienceProfile, state.weather?.modifiers.paceMultiplier);
    confirmJointStart(batch, golfers);
    state.golfers.push(...golfers);
    if (mobility.concessionTransactions.length) {
      state.concessionTransactions.push(...mobility.concessionTransactions);
      state.concessionCollected += mobility.cashDelta;
      state.concessionByType.cart_rental = (state.concessionByType.cart_rental ?? 0) + mobility.cashDelta;
      cashDelta += mobility.cashDelta;
      for (const sale of mobility.concessionTransactions) {
        const rental = state.m51?.transactions.find(t => t.id === sale.id);
        const guest = golfers.find(g => g.id === sale.golferId);
        if (guest && rental) recordFacilityVisit(state, world?.week ?? 1, sale, guest,
          course.buildings.find(b => b.id === rental.buildingId));
      }
    }
    state.roundsStarted += golfers.length;
    state.nextTeeFreeAtByCourse ??= {};
    state.nextTeeFreeAtByCourse[courseId] = state.dayMinute + operations.teeIntervalMinutes;
    state.nextTeeFreeAt = Math.min(...Object.values(state.nextTeeFreeAtByCourse));
    const courseStats = state.perCourse?.[courseId];
    if (courseStats) courseStats.roundsStarted += golfers.length;
    const group = state.groups?.find((candidate) => candidate.id === groupId);
    if (group) { group.startedAt = state.dayMinute; group.golferIds = golfers.map((golfer) => golfer.id); }
    if (state.pace) {
      state.pace.groupsStarted++;
      const coursePace = ensureCoursePaceMetrics(state.pace, courseId);
      coursePace.groupsStarted++;
      coursePace.lastStartedAt = state.dayMinute;
    }
    // Hosted-event players are in the contracted field; the sponsor/hosting
    // award is settled after results instead of charging each entrant a fee.
    if (!first.tournament) {
      const fee = courseStats?.bookedGreenFee ?? layoutById(course, courseId)?.greenFee ?? course.baseGreenFee;
      cashDelta += fee * golfers.length;
      state.greenFeeCollected += fee * golfers.length;
      golfers.forEach((golfer) => { golfer.spent += fee; });
      if (courseStats) courseStats.greenFees += fee * golfers.length;
      if (fee > 0) {
        if (state.paidStarts != null) state.paidStarts += golfers.length;
        // Existing saves may already have banked a day or a whole season
        // before receipts existed. Do not relabel their next start as first.
        if (state.greenFeeCollected === fee * golfers.length && !state.receipts?.some(r => r.kind === "fee")
          && !Object.values(world?.paceOperations?.courses ?? {}).some(history => history.samples.some(sample => sample.greenFeeRevenue > 0))) {
          recordFirstFee(state, course, world?.week ?? 1, golfers, fee);
        }
      }
      if (state.pace) ensureCoursePaceMetrics(state.pace, courseId).greenFeeRevenue += fee * golfers.length;
    }
  }

  // Advance every golfer; retire finished ones.
  const activeByGroup = new Map<string, Golfer[]>();
  const groupsAtBeverageStop = new Set<string>();
  for (const golfer of state.golfers) {
    const id = golfer.groupId ?? `${golfer.courseId}-solo-${golfer.id}`;
    const list = activeByGroup.get(id) ?? [];
    list.push(golfer); activeByGroup.set(id, list);
    // Pause a staged group on the same tick so its existing turns stay in
    // sync when only one golfer is served between holes.
    if (golfer.groupId && holdsPartyAtStop(golfer)) {
      groupsAtBeverageStop.add(golfer.groupId);
    }
  }
  const blockedGroups = new Set<string>();
  for (const courseId of new Set(state.golfers.map((golfer) => golfer.courseId).filter(Boolean) as string[])) {
    const ordered = activeTeeGroups(state.groups, courseId);
    for (let index = 1; index < ordered.length; index++) {
      const current = activeByGroup.get(ordered[index].id) ?? [];
      const ahead = activeByGroup.get(ordered[index - 1].id) ?? [];
      const currentHole = Math.min(...current.map((golfer) => golfer.currentHole).filter((hole) => hole >= 0));
      const aheadHole = Math.min(...ahead.map((golfer) => golfer.currentHole).filter((hole) => hole >= 0));
      if (!Number.isFinite(currentHole) || !Number.isFinite(aheadHole)) continue;
      const relaxed = world?.experienceProfile === "relaxed" && !state.tournament;
      // A split party can reach the next tee before its last partner
      // putts out. Its minimum hole alone cannot protect the drive lane.
      const length = current[0]?.holePar.length;
      if (relaxed && (length === 9 || length === 18) && aheadHole > 0 && current.some(g => g.currentHole === aheadHole)
        && current.every(g => g.holePar.length === length) && ahead.every(g => g.holePar.length === length)) {
        if (aheadHole === length - 1 && ahead.every(clearOfLastGreen)) continue;
        const twoAhead = aheadHole === 16 && index > 1 ? activeByGroup.get(ordered[index - 2].id) : undefined;
        if (resolveTeeClearance(current, ahead, aheadHole, course.yardsPerTile, dtMin, ordered[index], twoAhead)) continue;
      }
      if (aheadHole > currentHole) continue;
      if (relaxed) {
        // Hold the party between shots. Freezing an airborne ball makes
        // watched-shot completion consume the entire queue to reach rest.
        if (current.some(g => g.segments[g.segIndex]?.kind === "flight")) continue;
      }
      blockedGroups.add(ordered[index].id);
    }
  }
  // Only the individual shopper leaves their itinerary. Companions keep
  // playing and accrue overlapping service time just once at the next tee.
  for (const golfers of activeByGroup.values()) {
    const shopper = golfers.find(g => (g.detour || g.vendorOffer) && !g.finished && g.scoredHoles < g.holePar.length);
    if (!shopper || (shopper.groupId && blockedGroups.has(shopper.groupId))) continue;
    for (const other of golfers) {
      if (other.detour || other.vendorOffer || other.finished || other.scoredHoles >= other.holePar.length) continue;
      other.serviceWait ??= { hole: (shopper.detour ?? shopper.vendorOffer)!.hole, remaining: 0 };
      other.serviceWait.remaining += dtMin;
    }
  }
  for (const group of state.groups ?? []) {
    group.blocked = blockedGroups.has(group.id);
    const activeGolfers = activeByGroup.get(group.id) ?? [];
    if (group.queuedTeeIndex != null && !activeGolfers.some(g => g.currentHole === group.queuedTeeIndex)) {
      delete group.queuedTeeIndex;
    }
    if (group.startedAt != null && group.finishedAt == null && activeGolfers.length && state.pace) {
      const coursePace = ensureCoursePaceMetrics(state.pace, group.courseId);
      coursePace.occupiedTeeMinutes += dtMin;
      const lead = [...activeGolfers].sort((left, right) => right.currentHole - left.currentHole)[0];
      const holeId = lead?.currentHoleId ?? lead?.holeIds?.[lead.currentHole];
      if (holeId) {
        const hole = coursePace.holes[holeId] ??= { holeId, queueMinutes: 0, occupancyMinutes: 0, recoveryDelayMinutes: 0, visits: 0 };
        hole.occupancyMinutes += dtMin;
        if (group.blocked) hole.queueMinutes += dtMin;
        const recoveryDelay = activeGolfers.some((golfer) => {
          const segment = golfer.segments[golfer.segIndex];
          if (!segment || segment.kind !== "pause") return false;
          return ["rough", "deep_rough", "sand", "waste_area", "water", "wetland"].includes(segmentTerrain(course, segment.from));
        });
        if (recoveryDelay) hole.recoveryDelayMinutes += dtMin;
        if (group.lastRecordedHoleId !== holeId) {
          group.lastRecordedHoleId = holeId;
          hole.visits++;
        }
      }
    }
    if (group.blocked) {
      group.waitMinutes += dtMin;
      if (state.pace) state.pace.totalWaitMinutes += dtMin;
    }
  }
  const overtimeMinutes = Math.max(0, state.dayMinute - Math.max(LIVE.day.closeMinute, state.dayMinute - dtMin));
  if (overtimeMinutes > 0 && state.pace) {
    for (const courseId of new Set((state.groups ?? []).filter((group) =>
      group.courseId && group.startedAt != null && group.finishedAt == null
    ).map((group) => group.courseId))) {
      ensureCoursePaceMetrics(state.pace, courseId).overtimeCost +=
        (state.overtimeRateByCourse?.[courseId] ?? 0) * overtimeMinutes / 60;
    }
  }
  // A mid-hole stop shifts precomputed ready-golf slots. Keep playing partners
  // independent, but let an address already underway finish before another
  // member starts. Never pause a swing or a ball already in flight.
  const canAddressAfterService = (golfer: Golfer, minutes: number) => {
    const partners = activeByGroup.get(golfer.groupId ?? "") ?? [];
    const holeId = golfer.segments[golfer.segIndex]?.holeId;
    if (!holeId || !partners.some(other => other.detour?.midHole && other.holeIds?.[other.detour.hole - 1] === holeId
      || other.vendorOffer?.midHole && other.vendorOffer.holeId === holeId
      || other.serviceWait && other.holeIds?.[other.serviceWait.hole - 1] === holeId)) return true;
    const busy = partners.some(other => {
      if (other === golfer || other.finished || other.detour || other.vendorOffer) return false;
      const segment = other.segments[other.segIndex];
      return segment?.holeId === holeId && (segment.kind === "flight"
        || segment.kind === "pause" && other.segElapsed > 0 && other.segments[other.segIndex + 1]?.kind === "flight");
    });
    if (busy && golfer.serviceWait) {
      // Time already spent waiting here also satisfies the partner's service
      // delay; collecting it again at the next tee would count it twice.
      golfer.serviceWait.remaining -= Math.min(minutes, golfer.serviceWait.remaining);
      if (golfer.serviceWait.remaining <= 1e-8) delete golfer.serviceWait;
    }
    return !busy;
  };
  const stillPlaying: Golfer[] = [];
  const finishedForMobility: Golfer[] = [];
  for (const g of state.golfers) {
    if (!g.finished) updateNeeds(state, g);
    const previousSegment = g.segIndex;
    const previousScored = g.scoredHoles;
    const group = state.groups?.find((candidate) => candidate.id === g.groupId);
    const operations = state.operationsByCourse?.[g.courseId ?? ""] ?? courseOperations(course, g.courseId);
    const blocked = !!g.groupId && blockedGroups.has(g.groupId);
    const atBeverageStop = !!g.groupId && groupsAtBeverageStop.has(g.groupId);
    if (!g.finished && state.dayMinute >= LIVE.day.closeMinute && operations.daylightPolicy === "strict_sunset") {
      g.completionStatus = "daylight";
      g.finished = true;
      g.thought = "Play ended at the daylight cutoff";
      g.thoughtUntil = state.dayMinute + 25;
    }
    let beverageSale = 0;
    if (g.vendorOffer && !g.finished) {
      stepVendorOffer(state, g, dtMin);
    } else if (g.detour && !g.finished) {
      const cart = g.detour.kind === "cart";
      const amount = stepDetour(state, course, g, operations.beverage, dtMin);
      if (cart) beverageSale = amount;
      else cashDelta += amount;
    } else if (blocked) {
      g.waitMinutes = (g.waitMinutes ?? 0) + dtMin;
      g.hospitalityDelay = Math.max(0, (g.hospitalityDelay ?? 0) - dtMin);
      g.mood = Math.max(0, g.mood - dtMin * (0.00015 + (g.pacePreference ?? .5) * .00035));
      if (state.pace && g.courseId) ensureCoursePaceMetrics(state.pace, g.courseId).totalWaitMinutes += dtMin;
      // A scheduled field plays through the queue under finish_started.
      // Charge its wait normally, but leave withdrawals to the tournament.
      const competing = !!g.tournamentEntrantId && g.tournamentId === state.tournament?.eventId && !!state.tournament;
      if (!g.finished && !competing && (g.waitMinutes ?? 0) >= BALANCE.paceOperations.abandonmentWaitMinutes && g.mood <= BALANCE.paceOperations.abandonmentMood) {
        g.completionStatus = "congestion_abandonment";
        g.finished = true;
        g.thought = "The group left after an excessive wait";
        g.thoughtUntil = state.dayMinute + 25;
      }
    } else if (atBeverageStop || (g.hospitalityDelay ?? 0) > 0) {
      g.hospitalityDelay = Math.max(0, (g.hospitalityDelay ?? 0) - dtMin);
    } else {
      let paceDt = dtMin;
      if (group?.startedAt != null && g.currentHole >= 0 && (state.marshalCoverageByCourse?.[g.courseId ?? ""] ?? 0) > 0 && operations.enforcement !== "advisory") {
        const holes = Math.max(1, g.holePar.length);
        const expected = groupTimeParMinutes(holes, group.golferIds.length || 1, operations) * ((g.currentHole + 1) / holes);
        const behind = state.dayMinute - group.startedAt - expected;
        const tolerance = operations.enforcement === "strict" ? 6 : 12;
        if (behind > tolerance && state.dayMinute - (group.lastMarshalMinute ?? -999) >= 20) {
          group.lastMarshalMinute = state.dayMinute; group.interventions++;
          g.marshalInterventions = (g.marshalInterventions ?? 0) + 1;
          if (state.pace) state.pace.marshalInterventions++;
          g.thought = "A course marshal asked our group to close the gap"; g.thoughtUntil = state.dayMinute + 20;
          g.mood = Math.max(0, g.mood - .015);
          if (behind > 30 && group.interventions >= 2 && group.lastPickupHole !== g.currentHole) {
            group.lastPickupHole = g.currentHole; group.pickups++;
            g.forcedPickups = (g.forcedPickups ?? 0) + 1;
            if (state.pace) {
              state.pace.forcedPickups++;
              if (g.courseId) ensureCoursePaceMetrics(state.pace, g.courseId).pickups++;
            }
            for (let index = g.segIndex; index < g.segments.length && g.segments[index].holeIndex === g.currentHole; index++) g.segments[index].dur = Math.min(g.segments[index].dur, .02);
            g.thought = "Picked up to restore position"; g.mood = Math.max(0, g.mood - .07);
          }
        }
        if (behind > tolerance) paceDt *= 1.2;
      }
      advanceGolfer(g, paceDt, course.condition, golfer => startMidHoleDetour(state, course, golfer, operations.beverage), canAddressAfterService, course.yardsPerTile);
    }
    if (state.tournament) updateTournamentStanding(state.tournament, g);
    for (let i = previousSegment; i <= Math.min(g.segIndex, g.segments.length - 1); i++) {
      if (i < g.segIndex && g.segments[i]?.kind === "flight" && !g.sharedShot) {
        witnessDrive(state, course, g, g.segments[i]);
      }
      const concession = g.segments[i]?.concession;
      if (!concession || g.purchasedSegmentIndexes.includes(i) || !Number.isFinite(concession.amount)
        || concession.amount <= 0 || !Number.isFinite(g.wallet)) continue;
      const building = course.buildings.find(b => b.type === concession.buildingType
        && b.x === concession.buildingX && b.y === concession.buildingY && (!concession.buildingId || b.id === concession.buildingId));
      // A planned visit can outlive a demolished shop. Settle only at the
      // actual service pause, with the wallet and needs the golfer has now.
      if (!building) continue;
      const segment = g.segments[i];
      const amount = concession.buildingType === "snack_bar" ? snackPrice(building) : concession.amount;
      if (!Number.isFinite(amount) || amount > g.wallet) continue;
      const holeId = segment.holeId ?? g.holeIds?.[segment.holeIndex];
      if (concession.buildingType === "snack_bar") {
        if (segment.kind !== "pause" || state.dayMinute - (g.lastRefreshmentAt ?? -Infinity) < 28
          || !buildingEntranceCandidates(course, building).some(p => p.x === segment.from.x && p.y === segment.from.y)) continue;
        const needs = updateNeeds(state, g);
        if (!wantsSnack(needs, g.personality.spendPropensity)
          || amount > serviceBudget(needs, g.personality.spendPropensity, "snack")) continue;
        g.needs = relieveNeeds(needs, "snack");
        g.needRemark = undefined;
        g.lastRefreshmentAt = state.dayMinute;
        if (g.courseId && holeId && segment.holeIndex >= 0) g.snack = {
          courseId: g.courseId, holeId, hole: segment.holeIndex + 1, amount, minute: state.dayMinute,
        };
      }
      g.purchasedSegmentIndexes.push(i);
      g.wallet -= amount;
      g.spent += amount;
      g.thought = `Bought ${concession.item.toLowerCase()} for $${amount}`;
      g.thoughtUntil = state.dayMinute + 18;
      const transaction = {
        id: `${state.seed}-${g.id}-${i}`,
        personId: g.personId,
        courseId: g.courseId,
        holeId,
        golferId: g.id,
        golferName: g.name,
        buildingType: concession.buildingType,
        buildingX: concession.buildingX,
        buildingY: concession.buildingY,
        item: concession.item,
        amount,
        atMinute: state.dayMinute,
      };
      state.concessionTransactions.push(transaction);
      state.concessionCollected += amount;
      state.concessionByType[concession.buildingType] =
        (state.concessionByType[concession.buildingType] ?? 0) + amount;
      cashDelta += amount;
      recordFacilityVisit(state, world?.week ?? 1, transaction, g, building);
    }
    if (g.scoredHoles > previousScored) {
      startDetour(state, course, g, operations.beverage);
      if (!g.detour) noticeNeeds(g, state.dayMinute);
    }
    if (beverageSale > 0) {
      cashDelta += beverageSale;
      if (state.pace) state.pace.beverageRevenue += beverageSale;
      if (state.pace && g.courseId) ensureCoursePaceMetrics(state.pace, g.courseId).beverageRevenue += beverageSale;
      if ((g.alcoholUnits ?? 0) >= 3 && ((state.seed + g.id * 17 + g.scoredHoles * 13) % 11 === 0)) {
        g.disorderIncidents = (g.disorderIncidents ?? 0) + 1;
        g.mood = Math.max(0, g.mood - .1);
        g.hospitalityDelay = (g.hospitalityDelay ?? 0) + 5;
        g.thought = "The group became disruptive"; g.thoughtUntil = state.dayMinute + 25;
        if (state.pace) state.pace.disorderIncidents++;
        if (state.pace && g.courseId) ensureCoursePaceMetrics(state.pace, g.courseId).incidents++;
      }
    }
    if (g.finished) {
      if (g.vendorOffer) cancelVendorOffer(state, g);
      if (g.detour) cancelDetour(state, g);
      finishedForMobility.push(g);
      applyGolferMobilityReaction(state, g);
      const completed = g.completionStatus !== "daylight" &&
        g.completionStatus !== "congestion_abandonment" &&
        g.scoredHoles >= g.holePar.length;
      const courseId = g.courseId ?? activeCourseLayout(course).id;
      const roundCourse = courseForLayout(course, courseId);
      const greenFee = state.perCourse?.[courseId]?.bookedGreenFee ?? layoutById(course, courseId)?.greenFee ?? course.baseGreenFee;
      if (state.pace) {
        const coursePace = ensureCoursePaceMetrics(state.pace, courseId);
        const duration = Math.max(0, state.dayMinute - (g.groupStartedAt ?? group?.startedAt ?? state.dayMinute));
        const expected = groupTimeParMinutes(Math.max(1, g.holePar.length), group?.golferIds.length || 1, operations);
        const cohort = cohortFromGolfer(g.personality.skill, g.personality.patience);
        const cohortMetrics = coursePace.cohorts[cohort];
        coursePace.roundDurations.push(duration);
        if (coursePace.roundDurations.length > BALANCE.paceOperations.maxDurationSamplesPerDay) coursePace.roundDurations.shift();
        if (completed) {
          coursePace.roundsCompleted++;
          coursePace.satisfaction += g.mood * 100;
        } else {
          coursePace.roundsIncomplete++;
        }
        cohortMetrics.samples++;
        cohortMetrics.durationMinutes += duration;
        cohortMetrics.timeParVarianceMinutes += duration - expected;
        cohortMetrics.waitMinutes += g.waitMinutes ?? 0;
        cohortMetrics.pickups += g.forcedPickups ?? 0;
        cohortMetrics.abandonments += completed ? 0 : 1;
        cohortMetrics.satisfaction += g.mood * 100;

        const progress = g.holePar.length ? g.scoredHoles / g.holePar.length : 0;
        let compensationRate = 0;
        if (g.completionStatus === "daylight") {
          compensationRate = progress < 0.5
            ? BALANCE.paceOperations.daylightEarlyRefundRate
            : BALANCE.paceOperations.daylightLateRefundRate;
        } else if (g.completionStatus === "congestion_abandonment") {
          compensationRate = BALANCE.paceOperations.congestionCreditRate;
        } else if ((g.forcedPickups ?? 0) > 0) {
          compensationRate = Math.min(0.5, (g.forcedPickups ?? 0) * BALANCE.paceOperations.marshalPickupCreditRate);
        }
        if (compensationRate > 0) {
          const amount = Math.round(greenFee * compensationRate * 100) / 100;
          if (g.completionStatus === "congestion_abandonment") {
            (queueDepartures ??= []).push({
              golferId: g.id, golferName: g.name, courseId, holeIndex: g.currentHole,
              holeId: g.currentHoleId, waitMinutes: g.waitMinutes ?? 0, amount, policy: operations.compensationPolicy,
            });
          }
          coursePace.compensationCost += amount;
          if (operations.compensationPolicy === "refund" || g.completionStatus === "daylight") coursePace.refunds += amount;
          else if (operations.compensationPolicy === "credit") coursePace.credits += amount;
          else coursePace.goodwillVouchers += amount;
        }
      }
      state.satisfactionSum += g.mood * 100;
      state.roundsFinished++;
      const reaction = classifyReaction(g);
      if (reaction.promoter) state.promoters++;
      if (reaction.detractor) state.detractors++;
      if (reaction.willReturn) state.willReturnCount++;
      const observation = observeM49Round({
        course: roundCourse,
        golfer: g,
        courseId,
        greenFee,
        completed,
        returnIntent: reaction.willReturn,
        recommend: reaction.promoter,
        condition: roundCourse.condition,
        mobility: observedM49MobilityEvidence({ live: state, golfer: g, paceMinutes: Math.max(0, state.dayMinute - (g.groupStartedAt ?? group?.startedAt ?? state.dayMinute)) }),
      });
      state.observedRounds ??= [];
      state.observedRounds.push(observation);
      if (state.observedRounds.length > 240) state.observedRounds.splice(0, state.observedRounds.length - 240);
      const courseStats = g.courseId ? state.perCourse?.[g.courseId] : undefined;
      if (courseStats) {
        if (completed) courseStats.roundsFinished++;
        courseStats.satisfactionSum += g.mood * 100;
        if (reaction.promoter) courseStats.promoters++;
        if (reaction.detractor) courseStats.detractors++;
        if (reaction.willReturn) courseStats.willReturnCount++;
      }
      finishedThisStep++;
      if (completed) completedRounds.push({
        personId: g.personId,
        guestPersonality: g.personality,
        sharedShot: g.sharedShot,
        refreshment: g.lastDrink ?? g.refreshment,
        needs: g.needs,
        snack: g.snack,
        golferId: g.id,
        golferName: g.name,
        archetype: g.archetype,
        score: g.strokes,
        scoreToPar: g.scoreToPar,
        holePar: g.holePar.slice(),
        holeStrokes: g.holeStrokes.slice(),
        mood: g.mood,
        courseId: g.courseId,
        courseName: g.courseName,
        holeIds: g.holeIds?.slice(),
        tournamentId: g.tournamentId,
        tournamentEntrantId: g.tournamentEntrantId,
        teeSet: g.teeSet,
        pinRotation: frozenCompletedPin(g.pinRotationsByHole, g.pinRotation),
        pinRotationsByHole: g.pinRotationsByHole ? { ...g.pinRotationsByHole } : undefined,
        waitMinutes: g.waitMinutes ?? 0,
        capabilities: g.capabilities,
        holePlans: g.holePlans?.slice(),
        shotOutcomes: g.shotOutcomes?.slice(),
        holeReactions: g.holeReactions?.slice(),
        shots: g.shotOutcomes?.length ? g.shotOutcomes.map((outcome) => shotRecordFromOutcome(outcome)) : (() => {
          const numbers = new Map<string, number>();
          return g.segments.filter((segment) => segment.kind === "flight").map((segment) => {
            const holeId = segment.holeId ?? g.holeIds?.[segment.holeIndex] ?? `hole-${segment.holeIndex + 1}`;
            const shotNumber = (numbers.get(holeId) ?? 0) + 1;
            numbers.set(holeId, shotNumber);
            const lie = segmentTerrain(course, segment.from);
            const shotType = segment.shot === "putt"
              ? "putt" as const
              : shotNumber === 1 && lie === "tee"
                ? "drive" as const
                : ["rough", "deep_rough", "sand", "waste_area", "water", "wetland"].includes(lie)
                  ? "recovery" as const
                  : "approach" as const;
            return {
              id: `live-shot-${g.id}-${holeId}-${shotNumber}`,
              holeId,
              shotNumber,
              shotType,
              from: { ...segment.from },
              landing: { ...segment.to },
              rest: { ...segment.to },
              lieBefore: lie,
              lieAfter: segmentTerrain(course, segment.to),
            };
          });
        })(),
      });
    } else {
      stillPlaying.push(g);
    }
  }
  state.golfers = stillPlaying;
  releaseFinishedMobilityGroups(state, finishedForMobility);
  const activeIds = new Set(stillPlaying.map((golfer) => golfer.id));
  for (const group of state.groups ?? []) if (group.startedAt != null && group.finishedAt == null && group.golferIds.length > 0 && group.golferIds.every((id) => !activeIds.has(id))) {
    group.finishedAt = state.dayMinute;
    if (state.pace) {
      state.pace.groupsFinished++;
      ensureCoursePaceMetrics(state.pace, group.courseId).groupsFinished++;
    }
  }

  const allArrived = state.nextArrivalIdx >= state.arrivals.length;
  // Tournament days only ever arrive the field (no walk-up traffic), so once
  // every entrant is off the course the event is over — waiting for the
  // ordinary closeMinute leaves the tournament (and its `active` status)
  // hanging for the rest of the in-game day after the last group holes out.
  const closedForBusiness = state.tournament ? true : state.dayMinute >= LIVE.day.closeMinute;
  if (closedForBusiness && allArrived && state.golfers.length === 0) {
    state.dayOver = true;
  }

  return { cashDelta, finishedThisStep, completedRounds, queueDepartures };
}

function shotRecordFromOutcome(outcome: LiveShotOutcome): NonNullable<CompletedRound["shots"]>[number] {
  const shotType = outcome.technique === "normal" && outcome.shotNumber === 1 && outcome.lieBefore === "tee"
    ? "drive" as const
    : outcome.intent === "recovery" || ["rough", "deep_rough", "sand", "waste_area", "water", "wetland"].includes(outcome.lieBefore)
      ? "recovery" as const
      : outcome.club === "Putter" || outcome.lieBefore === "green"
        ? "putt" as const
        : "approach" as const;
  return {
    id: outcome.id,
    holeId: outcome.holeId,
    shotNumber: outcome.shotNumber,
    shotType,
    from: { ...outcome.from },
    aim: { ...outcome.aim },
    landing: { ...outcome.landing },
    rest: { ...outcome.rest },
    lieBefore: outcome.lieBefore,
    lieAfter: outcome.lieAfter,
    shotSlope: outcome.shotSlope,
    slopeExplanation: outcome.slopeExplanation,
    sharedOutcome: outcome.sharedOutcome,
    ruling: outcome.ruling,
    relief: outcome.relief,
    finalPosition: outcome.finalPosition ? { ...outcome.finalPosition } : undefined,
    greenRollout: outcome.greenRollout,
    greenPutting: outcome.greenPutting,
  };
}

function holdsPartyAtStop(g: Golfer) {
  return !g.finished && (g.hospitalityDelay ?? 0) > 0
    && g.segments.some((segment, index) => index >= g.segIndex && segment.motion);
}

/** Project sub-tick travel before applying the shared-walk, tee, bridge and
 * arrival rules, so those displays follow the same clock as the cars. */
export function livePresentationState(state: LiveState, minutes: number): LiveState {
  if (minutes <= 0 || state.dayOver) return state;
  const held = new Set(state.groups?.filter(group => group.blocked).map(group => group.id));
  for (const g of state.golfers) {
    if (g.groupId && holdsPartyAtStop(g)) held.add(g.groupId);
  }
  return { ...state, dayMinute: state.dayMinute + minutes,
    golfers: state.golfers.map(g => (g.groupId && held.has(g.groupId)) || (g.hospitalityDelay ?? 0) > 0
      ? g : sampleGolferBetweenSteps(g, minutes)) };
}

export function liveRenderData(state: LiveState, out: GolferRenderData[] = [], course?: Course): GolferRenderData[] {
  const mobilityRiders = new Map<number, { assignmentId: string; unitId?: string; mode: "walk" | "pushcart" | "riding_cart" }>();
  for (const assignment of state.m51?.assignments ?? []) {
    if (assignment.status !== "active") continue;
    for (const rider of assignment.riders) mobilityRiders.set(rider.golferId, { assignmentId: assignment.id, unitId: rider.fleetUnitId, mode: assignment.mode });
    if (assignment.mode === "walk") for (const golfer of state.golfers.filter((golfer) => golfer.groupId === assignment.groupId)) mobilityRiders.set(golfer.id, { assignmentId: assignment.id, mode: "walk" });
  }
  const waitingGroups = new Set(state.groups?.filter(group => group.blocked).map(group => group.id));
  let outIndex = 0;
  for (const g of state.golfers) {
    // Animation facts (ZKU-153): current segment kind/progress, the stroke
    // being played, and a facing direction. Pure derivation — no sim state
    // is touched. The pause before a flight is the address/swing windup, so
    // its facing and shot come from the upcoming flight; that lets the
    // renderer land the contact frame exactly when the ball launches.
    const seg = g.segments[g.segIndex];
    const segKind = seg?.kind ?? null;
    const segT = seg ? (seg.dur > 0 ? Math.max(0, Math.min(1, g.segElapsed / seg.dur)) : 1) : 0;
    let shot: "swing" | "putt" | null = null;
    let dirX = 0;
    let dirY = 0;
    if (seg) {
      let aim: { from: { x: number; y: number }; to: { x: number; y: number } } | null = null;
      if (seg.kind === "walk") {
        aim = seg;
      } else if (seg.kind === "flight") {
        shot = seg.shot ?? "swing";
        aim = seg;
      } else {
        const next = g.segments[g.segIndex + 1];
        if (next?.kind === "flight") {
          shot = next.shot ?? "swing";
          aim = next;
        }
      }
      if (aim) {
        const dx = aim.to.x - aim.from.x;
        const dy = aim.to.y - aim.from.y;
        const len = Math.hypot(dx, dy);
        if (len > 1e-6) {
          dirX = dx / len;
          dirY = dy / len;
        }
      }
    }
    const motionSegment = seg?.kind === "flight" && seg.motion ? seg
      : g.lastMotionSegmentIndex != null ? g.segments[g.lastMotionSegmentIndex] : undefined;
    const activeMotion = motionSegment === seg && seg?.kind === "flight";
    const motion = motionSegment?.motion;
    const motionPose = motion ? sampleRetainedShotMotion(motion, activeMotion ? segT : 1) : null;
    const stationary = !activeMotion && motion && motionPose && seg?.holeIndex === motionSegment?.holeIndex
      && !motion.reliefPosition && motion.events.at(-1)?.kind === "rest"
      && !["water", "wetland", "out_of_bounds", "out_of_play"].includes(motion.groundRestTerrain ?? "")
      ? motion.physicalRest.point : null;
    const mobility = mobilityRiders.get(g.id);
    const stroke = seg?.kind === "pause" ? g.segments[g.segIndex + 1] : seg;
    // Show the real ball during address, including the first tee where no
    // previous rest exists. Never infer one for aggregate or legacy strokes.
    const address = seg?.kind === "pause" && stroke?.kind === "flight" ? stroke.motion?.from.point : null;
    const shortWalk = seg?.kind === "walk" && ((seg.mobility?.resolvedMode ?? mobility?.mode ?? g.mobilityMode) === "pushcart"
      || motion?.identity.club === "Putter" && motionSegment?.holeIndex === seg.holeIndex
      || Math.hypot(seg.to.x - seg.from.x, seg.to.y - seg.from.y) <= 1.5);
    // A tick ending exactly at a walk boundary advances the segment cursor
    // before position interpolation. Draw the arrival at the new pause so
    // a large catch-up tick cannot flash the golfer back to the old green.
    const standing = seg?.kind === "pause" && g.segElapsed === 0
      && g.segments[g.segIndex - 1]?.kind === "walk" ? seg.from : g.pos;
    const next: GolferRenderData = {
      id: g.id,
      personId: g.personId,
      x: standing.x,
      y: standing.y,
      ballX: g.ball?.x ?? address?.x ?? stationary?.x ?? null,
      ballY: g.ball?.y ?? address?.y ?? stationary?.y ?? null,
      // The render slot is reused. Always overwrite prior shot and walk flags.
      heldForGroup: segKind === "walk" && !!g.groupId && waitingGroups.has(g.groupId),
      waitingAfterDrive: !!g.groupId && seg?.kind === "flight" && seg.motion?.identity.shotNumber === 1
        && g.segments[g.segIndex + 1]?.kind === "pause" && !g.segments[g.segIndex + 1].concession
        && g.segments[g.segIndex + 1].holeIndex === seg.holeIndex,
      fairwayAddressT: undefined,
      addressingPutt: seg?.kind === "pause" && stroke?.kind === "flight" && stroke.motion?.identity.club === "Putter",
      compactSwing: stroke?.kind === "flight" && stroke.motion?.identity.club === "Chip",
      shortWalk,
      ballMotion: motion && motionPose ? { identity: motion.identity, pose: motionPose, events: motion.events,
        contactTerrain: motionSegment!.motionContactTerrain ?? "unknown",
        collisionTerrain: motion.flight?.collision.kind === "terrain" ? motion.flight.collision.terrain : null,
        groundRestTerrain: motion.groundRestTerrain,
        active: activeMotion } : null,
      ballToX: g.ball && seg?.kind === "flight" ? seg.to.x : null,
      ballToY: g.ball && seg?.kind === "flight" ? seg.to.y : null,
      ballLandingX: g.ball && seg?.kind === "flight" ? seg.landing?.x ?? null : null,
      ballLandingY: g.ball && seg?.kind === "flight" ? seg.landing?.y ?? null : null,
      ballUsesResolvedRollout: g.ball != null && seg?.kind === "flight" && !!seg.rollPath?.length,
      ballRolloutStartT: g.ball && seg?.kind === "flight" ? seg.rolloutStartT ?? null : null,
      color: g.color,
      mood: g.mood,
      thought: g.thought,
      gait: walkingStyle(g),
      patience: g.personality?.patience,
      carryFocus: address && shot === "swing" && stroke?.motion && !stroke.motion.reliefPosition
        && Math.hypot(stroke.to.x - address.x, stroke.to.y - address.y) >= 8 ? stroke.to : undefined,
      readyClub: shot === "swing" && segKind === "pause" ? stroke?.motion?.identity.club : undefined,
      clubProgress: undefined,
      courseRemark: courseRemark(g, state.dayMinute),
      handoffProgress: undefined, detour: undefined, detourKind: undefined, vendorId: undefined,
      vendorOffer: undefined, refreshment: g.refreshment,
      speaker: g.name,
      archetype: g.archetype,
      teeSet: g.teeSet ?? preferredTeeForArchetype(g.archetype),
      pinRotation: g.pinRotation ?? "A",
      courseId: g.courseId,
      currentHoleId: g.currentHoleId,
      segKind,
      segT,
      segDurationMinutes: seg?.dur,
      shot,
      dirX,
      dirY,
      scoredHoles: g.scoredHoles,
      leavingCourse: seg?.kind === "walk" && seg.holeIndex < 0 && g.scoredHoles > 0 && g.scoredHoles >= g.holePar.length,
      lastHoleDelta:
        g.scoredHoles > 0
          ? (g.holeStrokes[g.scoredHoles - 1] ?? 0) - (g.holePar[g.scoredHoles - 1] ?? 0)
          : 0,
      intent: g.currentIntent?.kind ?? null,
      mobilityAssignmentId: mobility?.assignmentId ?? g.mobilityAssignmentId,
      mobilityUnitId: mobility?.unitId,
      mobilityUnitMode: mobility?.mode ?? g.mobilityMode,
      ...mobilityPresentation(g, mobility?.mode ?? g.mobilityMode),
    };
    if (out[outIndex]) Object.assign(out[outIndex], next);
    else out.push(next);
    outIndex += 1;
  }
  out.length = outIndex;
  separateSharedWalkers(state.golfers, out, course);
  applyPaidArrival(state, out, course);
  applyTeeCompany(state, out, course);
  spacePuttingPartners(state.golfers, out, course);
  spaceFairwayPartners(state.golfers, out, course);
  applyRentalCompany(state, out, course);
  applyGroupAttention(state.golfers, out, state.dayMinute);
  applyPreShotPoses(state.golfers, out, course);
  applyGreenExit(state, out, course);
  applyBridgeYield(state, out, course);
  applyPartnerMoments(state, out, course);
  // Poses and shared-walk offsets describe the normal itinerary only.
  for (const [index, g] of state.golfers.entries()) {
    if (g.vendorOffer) renderVendorOffer(g, out[index], state);
    else if (g.detour) renderDetour(g, out[index], state);
    else if (g.serviceWait && g.scoredHoles >= g.serviceWait.hole && out[index].segKind === "pause") {
      out[index].shot = null;
      out[index].heldForGroup = true;
    }
  }
  applyGreenHands(state.golfers, out, course);
  walkingCompany(state.golfers, out);
  if (course) {
    clubhouseCompany(state.golfers, out, entryPoint(course), course);
    greenGallery(state.golfers, out, course);
  }
  for (const [i, row] of out.entries()) {
    row.standingBag = course && standingBag(course, state.golfers, state.golfers[i], row);
  }
  return out;
}

export function avgSatisfactionSoFar(state: LiveState): number {
  if (state.roundsFinished === 0) return LIVE.mood.start * 100;
  return state.satisfactionSum / state.roundsFinished;
}

// Aggregate the day's real finished-round reactions for the reputation model.
export function roundReactions(state: LiveState): RoundReactions {
  const rounds = state.roundsFinished;
  return {
    rounds,
    avgSatisfaction: avgSatisfactionSoFar(state),
    promoters: state.promoters,
    detractors: state.detractors,
    willReturnRate: rounds > 0 ? state.willReturnCount / rounds : 0,
    observations: state.observedRounds?.slice() ?? [],
  };
}

// Index of the n-th (0-based) currently-valid, complete hole, or -1 if there
// are fewer than n+1 of them. Used to find the hole a golfer should resume on.
function nthValidHoleIndex(course: Course, n: number): number {
  const summary = scoreCourseHoles(course);
  let count = 0;
  for (let i = 0; i < course.holes.length; i++) {
    const hole = course.holes[i];
    const info = summary.holes[i];
    if (!hole.tee || !hole.green || !info?.isComplete || !info?.isValid) continue;
    if (count === n) return i;
    count++;
  }
  return -1;
}

// The background planner only needs the current lie and booking inputs.
// Histories, receipts, mobility assignments and the other parties stay live.
export type EditPlayer = Pick<Golfer, "id" | "courseId" | "holeIds" | "scoredHoles" | "pos" |
  "personality" | "capabilities" | "wallet" | "teeSet" | "pinRotation" | "tournamentId" | "tournamentEntrantId">;
export type EditState = Pick<LiveState, "seed" | "reconcileEpoch" | "weather" | "greenDrainageLevel" | "walkCache" | "tournament">;
export interface EditedRound {
  startHole: number;
  round?: BuiltRound;
}

/** One immutable worker job. Reuse the routing identity for the hole
 * scorer and round setup, without retaining it across edits or saves. */
export function createEditedRoundPlanner(state: EditState, course: Course) {
  const routes = new Map<string, Course>();
  const rules = new WeakMap<Course, ControlledRoundSnapshotV2>();
  const exit = entryPoint(course);
  return (g: EditPlayer): EditedRound => {
    let routing = course;
    if (g.holeIds?.length) {
      const key = JSON.stringify([g.courseId, g.holeIds]);
      routing = routes.get(key) ?? courseForHoleIds(course, g.holeIds, g.courseId);
      routes.set(key, routing);
    }
    const startHole = nthValidHoleIndex(routing, g.scoredHoles);
    return startHole < 0 ? { startHole } : { startHole, round: buildEditedRound(state, routing, g, startHole, exit, rules) };
  };
}

function buildEditedRound(
  state: EditState, routing: Course, g: EditPlayer, startHole: number, exit: Point,
  editRules?: WeakMap<Course, ControlledRoundSnapshotV2>,
): BuiltRound {
  const rng = mulberry32(state.seed + g.id * 911 + state.reconcileEpoch * 17);
  const from: Point = { x: g.pos.x, y: g.pos.y };
  const replanned = g.capabilities
    ? buildStrategicGolferRound({
        editRules,
        allowPublicGimme: !g.tournamentId && !g.tournamentEntrantId && !state.tournament,
        course: routing,
        entry: from,
        exit,
        rng,
        personality: g.personality,
        capabilities: g.capabilities,
        route: makeRouter(routing, state.walkCache),
        wallet: g.wallet,
        teeSet: g.teeSet,
        pinRotation: g.pinRotation,
        startHole,
        skipPreRoundPurchases: true,
        weather: state.weather ? {
          kind: state.weather.daily.kind,
          temperatureF: state.weather.daily.temperatureF,
          windMph: state.weather.daily.windMph,
          rainInches: state.weather.daily.rainInches,
          carryMultiplier: state.weather.modifiers.carryMultiplier,
          dispersionMultiplier: state.weather.modifiers.dispersionMultiplier,
          paceMultiplier: state.weather.modifiers.paceMultiplier,
          environment: state.weather.environment,
        } : undefined,
        drainageLevel: state.greenDrainageLevel,
      })
    : planFromHole({
        course: routing,
        profile: getGolferProfile(solverProfileForSkill(g.personality.skill), routing),
        personality: g.personality,
        rng,
        startHole,
        cursor: from,
        exit,
        route: makeRouter(routing, state.walkCache),
        wallet: g.wallet,
        teeSet: g.teeSet,
        pinRotation: g.pinRotation,
      });
  replanned.segments = replanned.segments.map((segment) => ({ ...segment, holeId: segment.holeIndex >= 0 ? routing.holes[segment.holeIndex]?.id : undefined }));
  return replanned;
}

// Re-plan in-progress golfers against an edited course (ZKU-136).
//
// Holes already scored are kept as-is; the golfer restarts their current hole
// on the new terrain, walking from wherever they stand to that hole's tee. This
// freezes committed history but stops golfers from walking a stale itinerary
// (e.g. flying over freshly-painted water) for the rest of the round.
export function reconcileGolfers(state: LiveState, course: Course, reason: "geometry" | "daily-pin" = "geometry",
  affected?: ReadonlySet<number>, plans?: ReadonlyMap<number, EditedRound>, profile?: World["experienceProfile"]): void {
  // A selected member always brings the whole active party. Pin rotation is
  // global and must never accidentally use an object-edit selection.
  const affectedGroups = affected && new Set(state.golfers.filter(g => affected.has(g.id) && !g.finished).map(g => g.groupId).filter(Boolean));
  const selected = (g: Golfer) => reason === "daily-pin" || !affected || affected.has(g.id) || !!(g.groupId && affectedGroups?.has(g.groupId));
  if (affected && reason === "geometry" && !state.golfers.some(g => !g.finished && selected(g))) return;
  state.reconcileEpoch++;
  state.walkCache.clear(); // terrain changed → cached routes are stale
  const exit = entryPoint(course);
  const groups = new Map<string, Golfer[]>();
  for (const g of state.golfers) {
    if (g.finished || !selected(g)) continue;
    delete g.serviceWait;
    if (g.vendorOffer) cancelVendorOffer(state, g);
    if (g.detour) cancelDetour(state, g);
    // The hole to resume on is the next one not yet folded into the score.
    const routing = g.holeIds?.length ? courseForHoleIds(course, g.holeIds, g.courseId) : course;
    const prepared = reason === "geometry" ? plans?.get(g.id) : undefined;
    const startHole = prepared?.startHole ?? nthValidHoleIndex(routing, g.scoredHoles);
    if (startHole < 0) continue; // nothing left to play; let them walk off

    if (reason === "daily-pin" && !g.tournamentId && !g.tournamentEntrantId) {
      // Legacy absence means the prior requested setup was uniform. Preserve
      // all scored keys and use the existing restart policy for the tail.
      const holeIds = g.holeIds?.length ? g.holeIds : routing.holes.map((hole, index) => hole.id ?? `hole-${index + 1}`);
      const booked = new Set(holeIds);
      const rotations = Object.fromEntries(holeIds.map((id) => [id, requestedPinForHole(g.pinRotationsByHole, id) ?? g.pinRotation ?? "A"]));
      for (let index = startHole; index < routing.holes.length; index++) {
        const id = routing.holes[index].id ?? `hole-${index + 1}`;
        if (booked.has(id)) rotations[id] = course.activePinRotation ?? "A";
      }
      if (!g.holeIds?.length) g.holeIds = holeIds;
      g.pinRotationsByHole = rotations;
      g.pinRotation = course.activePinRotation ?? "A";
    }

    const replanned = prepared?.round ?? buildEditedRound(state, routing, g, startHole, exit);

    // Splice: keep scored holes, replace the unplayed tail with the new plan.
    g.holePar = g.holePar.slice(0, g.scoredHoles).concat(replanned.holePar);
    g.holeStrokes = g.holeStrokes.slice(0, g.scoredHoles).concat(replanned.holeStrokes);
    let retainedMotionHistory: typeof g.segments = [];
    if (g.capabilities) {
      const completedHoleIds = new Set((g.holePlans ?? []).slice(0, g.scoredHoles).map((plan) => plan.holeId));
      g.holePlans = (g.holePlans ?? []).slice(0, g.scoredHoles).concat(replanned.holePlans ?? []);
      g.shotOutcomes = (g.shotOutcomes ?? []).filter((outcome) => completedHoleIds.has(outcome.holeId)).concat(replanned.shotOutcomes ?? []).slice(-M47_MAX_OUTCOMES);
      const retainedShotIds = new Set(g.shotOutcomes.filter((outcome) => completedHoleIds.has(outcome.holeId)
        && outcome.sharedOutcome?.motion).flatMap((outcome) => [outcome.id, ...(outcome.greenPutting?.strokes ?? []).map((putt) => putt.identity.shotId)]));
      // Scored outcomes retain their canonical segment association. Keep only
      // those physical records, never obsolete walks or the restarted hole.
      retainedMotionHistory = g.segments.filter((segment) => segment.motion && segment.shotId != null && retainedShotIds.has(segment.shotId));
      g.holeReactions = (g.holeReactions ?? []).slice(0, g.scoredHoles).concat(replanned.holeReactions ?? []);
      g.currentIntent = replanned.holePlans?.[0]?.chosen;
      // Strategic replacements omit the shop and snack stops. Old segment
      // offsets belong to the discarded itinerary. Keep wallet and receipts.
      g.purchasedSegmentIndexes = [];
    }
    g.segments = replanned.segments;
    g.lastMotionSegmentIndex = undefined;
    g.segIndex = 0;
    g.segElapsed = 0;
    g.ball = null;
    g.currentHole = startHole;
    reapplyGroupMobility(state, routing, g);
    // Mobility and concessions apply only to the new itinerary. The prefix is
    // already consumed, so no historical flight, score or charge plays again.
    if (retainedMotionHistory.length) {
      g.segments = retainedMotionHistory.concat(g.segments);
      g.segIndex = retainedMotionHistory.length;
    }
    if (g.groupId) {
      const members = groups.get(g.groupId) ?? [];
      members.push(g);
      groups.set(g.groupId, members);
    } else {
      stageGroupTurns([g], state.tournament ? undefined : profile);
    }
  }
  for (const members of groups.values()) stageGroupTurns(members, state.tournament ? undefined : profile);
}
