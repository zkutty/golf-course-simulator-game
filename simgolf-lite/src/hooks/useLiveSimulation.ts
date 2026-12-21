import { queueLink, stoppedShot, type QueueLink } from "../game/live/queueWatch";
import { bookedTeeTimes, publicBookings } from "../game/live/publicBookings";
import { EditPlanner } from "../game/live/editPlanner";
import { ArrivalPlanner } from "../game/live/arrivalPlanner";
import { affectedItineraries } from "../game/live/objectEdits";
import { createDayAdvanceRequest, runDayAdvanceChunk, type DayAdvanceRequest } from "../game/live/dayAdvance";
import { acquireFocusedShot, focusedShotAudioEvents, focusedShotMatches, projectFocusedShot, retainFocusedShotAfterReconcile, restoreFocusedShot, snapshotFocusedShot, type FocusedShotOwner } from "../game/live/focusedShot";
import { advanceShotPacingCursor, shotPacingFrame } from "../game/live/shotPacing";
import { walkingStyle } from "../game/live/walkingStyle";
import { followStroke } from "../game/live/followStroke";
import { followInterval } from "../game/live/followWalking";
import { vendorFrames, type VendorFrame } from "../game/live/vendorPatrol";
import { serviceHint } from "../game/live/golferNeeds";
import { repairServiceWalk } from "../game/live/refreshmentDetour";
import { courseRemark, invitationStatus, latestSnackPurchase } from "../game/live/courseEncounters";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Course, CourseOperations, PacePreset, PinRotation, TeeSet, WeekResult, World } from "../game/models/types";
import { advanceLocalPractice, closeLocalPractice, localPracticeView, reconcileLocalPractice, startLocalPractice } from "../game/onboarding/localPractice";
import { LIVE, type SpeedName } from "../game/live/liveConfig";
import {
  createLiveState,
  courseCanReceiveLiveArrivals,
  ensureOpeningDayArrivals,
  liveRenderData,
  livePresentationState,
  reconcileGolfers,
  roundReactions,
  shouldHoldUnopenedLiveDay,
  stepLive,
} from "../game/live/simulation";
import { approachingReviewedTee } from "../game/m49/weekCloseReview";
import { commitDay } from "../game/live/commitDay";
import type { DayResult, GolferRenderData, LiveState } from "../game/live/types";
import {
  restoreLiveSimulation,
  snapshotLiveSimulation,
  type LiveSimulationSnapshotV1,
  type WeekReportPendingV1,
} from "../game/live/persistence";
import { deriveLiveAudioEvents, type LiveAudioEvent } from "../audio/liveEvents";
import { queueDepartureEvent, visitEvent } from "../game/retention/visitEvents";
import { publishRetentionEvent } from "../game/retention/eventBus";
import type { CompletedRound } from "../game/retention/types";
import type { GolferCapabilities, HoleReaction, ShotIntent, StrategicHolePlan, LiveShotOutcome } from "../game/live/m47Types";
import { completeTournament, prepareTournamentDay, sortedStandings } from "../game/tournaments/tournaments";
import type { TournamentStanding, TournamentTier } from "../game/tournaments/types";
import { activeCourseLayout, updateLayout } from "../game/models/courseLayouts";
import { courseOperations, PACE_PRESETS } from "../game/live/pace";
import { consumeClock, FIXED_GAME_STEP_MINUTES, MAX_TRAINING_STEPS, type TrainingTimeRemainder } from "../game/live/clock";
import { appendDayToLedger, createWeekLedger, weekResultFromLedger } from "../game/live/weeklyLedger";
import { recordLivingClubRound } from "../game/livingClub/livingClub";
import {
  diagnosePaceBottlenecks,
  paceIdentity,
  paceReports,
  type PaceAdvisorFinding,
  type PaceIdentitySummary,
  type PaceReportSummary,
} from "../game/live/paceHistory";
import { reservedMobilityFleetUnitIds } from "../game/m51/rentalBusiness";
import { buildMobilityOperationsReports } from "../game/m51/operationsReport";
import { livePropertyShotTraces } from "../game/live/safetyEvidence";
import { captureCurrentShotEvidenceInputs, currentShotEvidence, type CurrentShotEvidence } from "../game/live/currentShotEvidence";

const DAYS_PER_WEEK = 7;
const STATUS_THROTTLE_MS = 150;

/** A borrowed synchronous render view; generation follows authoritative population identity. */
export function createLivePopulationPublisher() {
  let authority: object | null = null;
  let population: Readonly<{ generation: symbol; golfers: readonly GolferRenderData[]; vendors: readonly VendorFrame[] }> = Object.freeze({ generation: Symbol("live-population"), golfers: [], vendors: [] });
  return {
    read: () => population,
    publish: (nextAuthority: object | null, golfers: readonly GolferRenderData[], vendors: readonly VendorFrame[] = []) => {
      const generation = nextAuthority === authority ? population.generation : Symbol("live-population");
      authority = nextAuthority;
      population = Object.freeze({ generation, golfers, vendors });
    },
  };
}

export type CourseOperationsPatch = Partial<Omit<CourseOperations, "beverage">> & { beverage?: Partial<CourseOperations["beverage"]> };

export interface SelectedGolferDetail {
  waitingForGroup?: boolean;
  queueLink?: QueueLink;
  stoppedShot?: ReturnType<typeof stoppedShot>;
  arrival?: GolferRenderData["arrival"];
  gait?: ReturnType<typeof walkingStyle>;
  serviceHint?: ReturnType<typeof serviceHint>;
  exchange?: { vendorId: string; name?: string; phase: "offer" | "reply" | "service" | "reaction" };
  trip?: import("../ui/courseEncounterNotes").ServiceTrip;
  needs?: import("../game/live/golferNeeds").GolferNeeds;
  snack?: import("../game/live/golferNeeds").SnackStop;
  remark?: import("../game/live/courseEncounters").CourseRemark;
  lastDrink?: import("../game/live/courseEncounters").Refreshment;
  snackPurchase?: ReturnType<typeof latestSnackPurchase>;
  refreshment?: import("../game/live/courseEncounters").Refreshment;
  sharedShot?: import("../game/live/courseEncounters").SharedShot;
  id: number;
  personId?: string;
  name: string;
  archetype: string;
  color: string;
  currentHole: number; // 0-based; -1 before first / after last
  strokes: number;
  scoreToPar: number;
  mood: number;
  thought: string | null;
  holePar: number[];
  holeStrokes: number[];
  scoredHoles: number;
  spent: number;
  wallet: number;
  teeSet: TeeSet;
  pinRotation: PinRotation;
  courseId?: string;
  courseName?: string;
  currentHoleId?: string;
  capabilities?: GolferCapabilities;
  currentIntent?: ShotIntent;
  holePlans?: StrategicHolePlan[];
  shotOutcomes?: LiveShotOutcome[];
  holeReactions?: HoleReaction[];
  currentShotEvidence?: CurrentShotEvidence;
  mobilityMode?: "walk" | "pushcart" | "riding_cart";
  mobilityPredictedWalkingMinutes?: number;
  mobilityActualTravelMinutes?: number;
  mobilityWalkingFallbackMinutes?: number;
  mobilityOffPathTiles?: number;
}

export interface LiveStatus {
  speed: SpeedName;
  dayIndex: number; // 0..6 within the week
  dayMinute: number;
  clockLabel: string;
  onCourse: number;
  roundsToday: number;
  paidStartsToday?: number;
  firstPublicTee?: { golferId: number | null };
  unopened?: boolean;
  completedToday?: number;
  receipts?: LiveState["receipts"];
  invitation?: ReturnType<typeof invitationStatus>;
  refreshments?: LiveState["refreshments"];
  groundReview?: LiveState["groundReview"];
  receiptWeek?: number;
  bookings?: ReturnType<typeof publicBookings>;
  greenFeesToday: number;
  concessionsToday: number;
  arrivalsRemaining: number;
  nextArrivalMinute: number | null;
  lastDay: DayResult | null;
  selected: SelectedGolferDetail | null;
  golfers: Array<Pick<SelectedGolferDetail, "id" | "personId" | "name" | "archetype" | "currentHole" | "scoreToPar" | "mood" | "courseId" | "currentHoleId" | "waitingForGroup">>;
  tournament: null | {
    eventId: string;
    name: string;
    tier: TournamentTier;
    teeSet: TeeSet;
    pinRotation: PinRotation;
    standings: TournamentStanding[];
  };
  pace: {
    courseId: string;
    bookedGreenFee?: number;
    bookedTeeTimes?: number[];
    preset: PacePreset;
    teeIntervalMinutes: number;
    maxGroupSize: number;
    groupsOnCourse: number;
    blockedGroups: number;
    averageWaitMinutes: number;
    interventions: number;
    pickups: number;
    beverageRevenue: number;
    alcoholicDrinks: number;
    incidents: number;
    marshalCoverage: number;
    beverageCoverage: number;
    beverageMenu: CourseOperations["beverage"]["menu"];
    lastTeeMinute: number;
    daylightPolicy: CourseOperations["daylightPolicy"];
    compensationPolicy: CourseOperations["compensationPolicy"];
    identity: PaceIdentitySummary;
    bottlenecks: PaceAdvisorFinding[];
    reports7: PaceReportSummary[];
    reports28: PaceReportSummary[];
    overtimeCost: number;
    compensationCost: number;
    refunds: number;
    credits: number;
    goodwillVouchers: number;
  };
  mobility: ReturnType<typeof buildMobilityOperationsReports>;
}

function paceStatus(live: LiveState, course: Course, world: World): LiveStatus["pace"] {
  const layout = activeCourseLayout(course);
  const operations = courseOperations(course, layout.id);
  const active = (live.groups ?? []).filter((group) => group.courseId === layout.id && group.startedAt != null && group.finishedAt == null);
  const coursePace = live.pace?.perCourse[layout.id];
  return {
    bookedTeeTimes: bookedTeeTimes(live, layout.id),
    bookedGreenFee: !live.tournament && live.perCourse?.[layout.id]?.arrivals ? live.perCourse[layout.id].bookedGreenFee : undefined,
    courseId: layout.id, preset: operations.preset, teeIntervalMinutes: operations.teeIntervalMinutes,
    maxGroupSize: operations.maxGroupSize, groupsOnCourse: active.length,
    blockedGroups: active.filter((group) => group.blocked).length,
    averageWaitMinutes: active.length ? active.reduce((sum, group) => sum + group.waitMinutes, 0) / active.length : 0,
    interventions: live.pace?.marshalInterventions ?? 0, pickups: live.pace?.forcedPickups ?? 0,
    beverageRevenue: live.pace?.beverageRevenue ?? 0, alcoholicDrinks: live.pace?.alcoholicDrinks ?? 0,
    incidents: live.pace?.disorderIncidents ?? 0,
    marshalCoverage: live.marshalCoverageByCourse?.[layout.id] ?? 0,
    beverageCoverage: live.beverageCoverageByCourse?.[layout.id] ?? 0, beverageMenu: operations.beverage.menu,
    lastTeeMinute: operations.lastTeeMinute,
    daylightPolicy: operations.daylightPolicy,
    compensationPolicy: operations.compensationPolicy,
    identity: paceIdentity(world, layout.id, operations.preset === "relaxed" ? 0 : operations.preset === "brisk" ? 1 : 0.5),
    bottlenecks: diagnosePaceBottlenecks(world, course, layout.id, coursePace, live.marshalCoverageByCourse?.[layout.id] ?? 0),
    reports7: paceReports(world, course, 7),
    reports28: paceReports(world, course, 28),
    overtimeCost: coursePace?.overtimeCost ?? 0,
    compensationCost: coursePace?.compensationCost ?? 0,
    refunds: coursePace?.refunds ?? 0,
    credits: coursePace?.credits ?? 0,
    goodwillVouchers: coursePace?.goodwillVouchers ?? 0,
  };
}

function overviewGolfers(live: LiveState): LiveStatus["golfers"] {
  const held = new Set(live.groups?.filter(group => group.blocked).map(group => group.id));
  return live.golfers.map(g => ({
    id: g.id, personId: g.personId, name: g.name, archetype: g.archetype,
    currentHole: g.currentHole, scoreToPar: g.scoreToPar, mood: g.mood,
    courseId: g.courseId, currentHoleId: g.currentHoleId,
    waitingForGroup: !!g.groupId && held.has(g.groupId),
  }));
}

function buildSelected(
  live: LiveState | null,
  id: number | null,
  display: readonly GolferRenderData[],
  returnId: number | null = null,
): SelectedGolferDetail | null {
  if (live == null || id == null) return null;
  const g = live.golfers.find((x) => x.id === id);
  if (!g) return null;
  const vendor = g.vendorOffer || g.detour?.kind === "cart" ? live.vendors?.find(v => v.guestId === g.id) : undefined;
  const exchange = vendor && (g.vendorOffer || g.detour?.phase === "service") ? {
    vendorId: vendor.id, name: vendor.name,
    phase: g.vendorOffer ? g.refreshment?.hole === g.vendorOffer.hole ? "reply" : "offer"
      : g.detour?.refused ? "reply" : g.detour && g.detour.elapsed >= g.detour.pause / 2 ? "reaction" : "service",
  } as const : undefined;
  const link = queueLink(live, id, returnId);
  const watched = link?.kind === "ahead" ? live.golfers.find(x => x.id === link.id) : g;
  return {
    id: g.id,
    personId: g.personId,
    name: g.name,
    archetype: g.archetype,
    color: g.color,
    queueLink: link,
    stoppedShot: watched && stoppedShot(watched),
    waitingForGroup: live.groups?.some(group => group.id === g.groupId && group.blocked),
    currentHole: g.currentHole,
    strokes: g.strokes,
    scoreToPar: g.scoreToPar,
    mood: g.mood,
    thought: g.thought,
    gait: walkingStyle(g),
    needs: g.needs,
    exchange,
    trip: g.detour && { kind: g.detour.kind, phase: g.detour.phase, midHole: !!g.detour.midHole,
      attendant: vendor?.name },
    serviceHint: !g.finished && !g.tournamentId && g.courseId ? serviceHint(g.needs,
      live.operationsByCourse?.[g.courseId]?.beverage,
      (live.beverageCoverageByCourse?.[g.courseId] ?? 0) > 0,
      g.refreshment && (g.refreshment.hole === g.scoredHoles || g.refreshment.shotNumber && g.refreshment.hole === g.scoredHoles + 1) && (g.refreshment.result === "cost" || g.refreshment.result === "limit")
        && (g.lastRefreshmentAt ?? -1) < g.refreshment.minute ? g.refreshment.result : undefined) : undefined,
    snack: g.snack,
    remark: courseRemark(g, live.dayMinute),
    refreshment: g.refreshment,
    lastDrink: g.lastDrink,
    snackPurchase: latestSnackPurchase(g, live.concessionTransactions),
    sharedShot: g.sharedShot,
    arrival: display.find(row => row.id === id)?.arrival,
    holePar: g.holePar,
    holeStrokes: g.holeStrokes,
    scoredHoles: g.scoredHoles,
    spent: g.spent,
    wallet: g.wallet,
    teeSet: g.teeSet ?? "member",
    pinRotation: g.pinRotation ?? "A",
    courseId: g.courseId,
    courseName: g.courseName,
    currentHoleId: g.currentHoleId,
    capabilities: g.capabilities,
    currentIntent: g.currentIntent,
    holePlans: g.holePlans,
    shotOutcomes: g.shotOutcomes,
    holeReactions: g.holeReactions,
    currentShotEvidence: currentShotEvidence(g),
    mobilityMode: g.mobilityMode,
    mobilityPredictedWalkingMinutes: g.mobilityPredictedWalkingMinutes,
    mobilityActualTravelMinutes: g.mobilityActualTravelMinutes,
    mobilityWalkingFallbackMinutes: g.mobilityWalkingFallbackMinutes,
    mobilityOffPathTiles: g.mobilityOffPathTiles,
  };
}

function clockLabel(dayMinute: number): string {
  const total = Math.max(0, Math.floor(dayMinute));
  const hour24 = LIVE.day.displayStartHour + Math.floor(total / 60);
  const minute = total % 60;
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = ((hour24 + 11) % 12) + 1;
  return `${hour12}:${minute.toString().padStart(2, "0")} ${period}`;
}

export type DayAction = "next-event" | "finish-day";
interface PlaybackSettings {
  followSelected?: boolean;
  reducedMotion?: boolean;
  controlledRound?: boolean;
  presentationPaused?: boolean;
}

interface LiveSimulationInputs extends PlaybackSettings {
  followWalking?: boolean;
  enabled: boolean;
  course: Course;
  world: World;
  setWorld: (updater: (w: World) => World) => void;
  setCourse: (updater: (c: Course) => Course) => void;
  onDayCommitted?: (result: DayResult, live: LiveSimulationSnapshotV1, completedWeek?: {
    week: number;
    result: WeekResult;
    resumeSpeed: SpeedName;
    cash: number;
    reputation: number;
  }) => void;
  onCashTick?: () => void;
  onAudioEvent?: (event: LiveAudioEvent) => void;
  onRoundCompleted?: (round: CompletedRound, dayIndex: number) => void;
  publicThreeHoleOperation?: boolean;
}

function receiptStatus(live: LiveState, week: number) {
  const fee = live.receipts?.find(r => r.kind === "fee");
  // Older saves and free public rounds may have no first-fee receipt.
  const first = fee
    ? fee.day === live.dayIndex && fee.week === week
      ? live.golfers.find(g => g.id === fee.golferId && g.name === fee.golferName && !g.scoredHoles) : undefined
    : live.golfers.find(g => !g.tournamentId && !g.scoredHoles
      && (g.groupId ? g.groupId === live.arrivals[0]?.groupId : g.id === 1));
  const waiting = !fee && !live.roundsStarted && live.arrivals.length > 0 && !live.arrivals[0].tournament;
  return {
    firstPublicTee: first || waiting ? { golferId: first?.id ?? null } : undefined,
    invitation: invitationStatus(live),
    bookings: publicBookings(live),
    paidStartsToday: live.paidStarts,
    completedToday: Object.values(live.perCourse ?? {}).reduce((sum, stats) => sum + stats.roundsFinished, 0),
    receipts: live.receipts,
    refreshments: live.refreshments,
    groundReview: live.groundReview,
    receiptWeek: week,
  };
}

function initialLiveStatus(course: Course, world: World): () => LiveStatus {
  return () => ({
    speed: "paused",
    dayIndex: 0,
    dayMinute: 0,
    clockLabel: clockLabel(0),
    onCourse: 0,
    roundsToday: 0,
    paidStartsToday: 0,
    completedToday: 0,
    greenFeesToday: 0,
    concessionsToday: 0,
    arrivalsRemaining: 0,
    nextArrivalMinute: null,
    lastDay: null,
    selected: null,
    golfers: [],
    tournament: null,
    pace: {
      courseId: "course-primary", preset: "balanced", teeIntervalMinutes: 10, maxGroupSize: 4,
      groupsOnCourse: 0, blockedGroups: 0, averageWaitMinutes: 0, interventions: 0,
      pickups: 0, beverageRevenue: 0, alcoholicDrinks: 0, incidents: 0, marshalCoverage: 0,
      beverageCoverage: 0, beverageMenu: "refreshments", lastTeeMinute: 600,
      daylightPolicy: "finish_started", compensationPolicy: "credit",
      identity: { score: 0.5, label: "balanced", samples: 0, cohorts: { skilled_impatient: 0.5, novice_social: 0.5, general: 0.5 } },
      bottlenecks: [], reports7: [], reports28: [], overtimeCost: 0, compensationCost: 0,
      refunds: 0, credits: 0, goodwillVouchers: 0,
    },
    mobility: buildMobilityOperationsReports({ course, world, week: world.week, dayIndex: 0 }),
  });
}

interface LiveInputRefs {
  courseRef: RefObject<Course>;
  worldRef: RefObject<World>;
  onDayRef: RefObject<LiveSimulationInputs["onDayCommitted"]>;
  onCashRef: RefObject<LiveSimulationInputs["onCashTick"]>;
  onAudioRef: RefObject<LiveSimulationInputs["onAudioEvent"]>;
  onRoundRef: RefObject<LiveSimulationInputs["onRoundCompleted"]>;
  operationPolicyRef: RefObject<{ tutorialThreeHolePreview: boolean }>;
  statusDirtyRef: RefObject<boolean>;
}

// Keep render inputs in this effect's scope. The longer-lived simulation
// callbacks only need the refs and must release superseded course snapshots.
function useCommitLiveInputs({
  course, world, onDayCommitted, onCashTick, onAudioEvent, onRoundCompleted,
  publicThreeHoleOperation = false,
}: LiveSimulationInputs, {
  courseRef, worldRef, onDayRef, onCashRef, onAudioRef, onRoundRef, operationPolicyRef, statusDirtyRef,
}: LiveInputRefs) {
  useEffect(() => {
    if (courseRef.current !== course || worldRef.current !== world
      || operationPolicyRef.current.tutorialThreeHolePreview !== publicThreeHoleOperation) {
      statusDirtyRef.current = true;
    }
    courseRef.current = course;
    worldRef.current = world;
    onDayRef.current = onDayCommitted;
    onCashRef.current = onCashTick;
    onAudioRef.current = onAudioEvent;
    onRoundRef.current = onRoundCompleted;
    operationPolicyRef.current = { tutorialThreeHolePreview: publicThreeHoleOperation };
  });
}

// Drives the real-time "living course": a game clock that spawns golfers, walks
// them through their rounds, banks green fees live, and commits each finished
// day into the economy/reputation model.
export function useLiveSimulation(args: LiveSimulationInputs) {
  const { enabled, course, world, setWorld, setCourse, publicThreeHoleOperation = false } = args;

  const [speed, setSpeedState] = useState<SpeedName>("paused");
  const [status, setStatus] = useState(initialLiveStatus(course, world));
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const courseRef = useRef(course);
  const worldRef = useRef(world);
  // Speed is updated synchronously by setSpeed/restore so a stale React
  // effect can never overwrite a just-selected tier at a day boundary.
  const speedRef = useRef<SpeedName>(speed);
  const liveRef = useRef<LiveState | null>(null);
  const arrivalPlanner = useRef<ArrivalPlanner | null>(null);
  const [editPlanner] = useState(() => new EditPlanner());
  const [practiceAvailable, setPracticeAvailable] = useState(false);
  const [practice, setPractice] = useState<ReturnType<typeof localPracticeView>>(null);
  const golfersRef = useRef<GolferRenderData[]>([]);
  const populationPublisherRef = useRef<ReturnType<typeof createLivePopulationPublisher> | null>(null);
  if (populationPublisherRef.current === null) {
    populationPublisherRef.current = createLivePopulationPublisher();
  }
  const intervalRef = useRef<ReturnType<typeof followInterval>>(undefined);
  const showPopulation = useCallback((authority: LiveState | null, golfers: GolferRenderData[], vendors: readonly VendorFrame[]) => {
    golfersRef.current = golfers;
    populationPublisherRef.current!.publish(authority, golfers, vendors);
  }, []);
  const publishRenderPopulation = useCallback((authority: LiveState | null, golfers: GolferRenderData[]) => {
    intervalRef.current = undefined;
    showPopulation(authority, golfers, authority ? vendorFrames(authority) : []);
  }, [showPopulation]);
  const readLivePopulation = useCallback(() => populationPublisherRef.current!.read(), []);

  // Alternate two retained render buffers so 100+ entity frames do not
  // allocate a new array/object graph every rAF. The previous buffer remains
  // intact long enough for audio edge detection.
  const renderBuffersRef = useRef<[GolferRenderData[], GolferRenderData[]]>([[], []]);
  const renderBufferIndexRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const pendingCashRef = useRef(0);
  const clockRemainderRef = useRef(0);
  // The overview needs only current reservations. A save snapshot here
  // would flush the edit planner and copy every golfer on each refresh.
  const readReservedFleetUnitIds = useCallback(() => reservedMobilityFleetUnitIds(liveRef.current?.m51), []);
  const readParkingClock = useCallback(() => {
    const day = liveRef.current;
    return day ? { day, minute: day.dayMinute + clockRemainderRef.current,
      relaxed: worldRef.current.experienceProfile === "relaxed" } : null;
  }, []);
  const trainingTimeRef = useRef<TrainingTimeRemainder | undefined>(undefined);
  const weekLedgerRef = useRef(createWeekLedger(world.week));
  const lastStatusAtRef = useRef(0);
  const statusDirtyRef = useRef(true);
  const selectedIdRef = useRef<number | null>(null);
  const queueOrigin = useRef<number | null>(null);
  const onDayRef = useRef(args.onDayCommitted);
  const onCashRef = useRef(args.onCashTick);
  const onAudioRef = useRef(args.onAudioEvent);
  const onRoundRef = useRef(args.onRoundCompleted);
  const skipNextReconcileRef = useRef(false);
  const settingsRef = useRef<PlaybackSettings>({
    followSelected: args.followSelected, reducedMotion: args.reducedMotion,
    controlledRound: args.controlledRound, presentationPaused: args.presentationPaused,
  });
  const focusRef = useRef<FocusedShotOwner | null>(null);
  const [watchingShot, setWatchingShot] = useState(false);
  const [fastShots, setFastShots] = useState(false);
  const rateRef = useRef<1 | 2>(1);
  const toggleFastShots = useCallback(() => {
    rateRef.current = rateRef.current === 1 ? 2 : 1;
    setFastShots(rateRef.current === 2);
  }, []);
  const requestRef = useRef<DayAdvanceRequest | null>(null);
  const [advancing, setAdvancing] = useState<DayAction | null>(null);
  const pendingReportRef = useRef<WeekReportPendingV1 | undefined>(undefined);
  const clearRequest = useCallback(() => {
    requestRef.current = null;
    setAdvancing(null);
  }, []);
  const clearFocus = useCallback(() => {
    focusRef.current = null;
    setWatchingShot(false);
  }, []);
  const getWatchedShot = useCallback(() => {
    const owner = focusRef.current;
    if (!owner) return null;
    const frame = shotPacingFrame(owner.plan, owner.cursor)!;
    const pose = golfersRef.current.find(g => g.id === owner.golferId)?.ballMotion?.pose;
    return { ...frame, elapsedMs: owner.cursor.elapsedMs, golferId: owner.golferId, club: owner.plan.identity.club,
      x: pose?.point.x, y: pose?.point.y, heightYards: pose?.heightYards, dayMinute: owner.live.dayMinute,
      airMs: owner.plan.airMs, contactMs: owner.plan.contactMs, rollMs: owner.plan.rollMs };
  }, []);
  const operationPolicyRef = useRef({ tutorialThreeHolePreview: publicThreeHoleOperation });
  const courseCanReceiveArrivalsRef = useRef<boolean | null>(null);
  const canReceiveArrivals = useCallback(() => {
    if (courseCanReceiveArrivalsRef.current == null) {
      courseCanReceiveArrivalsRef.current = courseCanReceiveLiveArrivals(courseRef.current, operationPolicyRef.current);
      setPracticeAvailable(!courseCanReceiveArrivalsRef.current);
    }
    return courseCanReceiveArrivalsRef.current;
  }, []);

  const buildRenderData = useCallback((live: LiveState, betweenSteps = false) => {
    renderBufferIndexRef.current = renderBufferIndexRef.current === 0 ? 1 : 0;
    const view = betweenSteps ? livePresentationState(live, clockRemainderRef.current) : live;
    return liveRenderData(view, renderBuffersRef.current[renderBufferIndexRef.current], courseRef.current);
  }, []);

  useCommitLiveInputs(args, {
    courseRef, worldRef, onDayRef, onCashRef, onAudioRef, onRoundRef, operationPolicyRef, statusDirtyRef,
  });

  // Detect course *geometry* edits (terrain/holes/obstacles) and re-plan any
  // golfers already on the course so they don't walk a stale itinerary. The
  // reducer replaces these arrays on every edit, while daily condition updates
  // keep the same references — so identity comparison isolates real edits.
  const geomRef = useRef(course);
  useEffect(() => {
    const course = courseRef.current;
    const prev = geomRef.current;
    const pinChanged = (prev.activePinRotation ?? "A") !== (course.activePinRotation ?? "A");
    const changed = pinChanged ||
      prev.tiles !== course.tiles || prev.elevations !== course.elevations ||
      prev.width !== course.width || prev.height !== course.height || prev.yardsPerTile !== course.yardsPerTile ||
      prev.estate !== course.estate || prev.greenSurface !== course.greenSurface ||
      prev.holes !== course.holes ||
      prev.obstacles !== course.obstacles ||
      prev.buildings !== course.buildings || prev.decorations !== course.decorations;
    const live = liveRef.current;
    courseCanReceiveArrivalsRef.current = null;
    if (enabled && live && ensureOpeningDayArrivals(live, course, worldRef.current, operationPolicyRef.current)) {
      statusDirtyRef.current = true;
    }
    if (!enabled || live?.arrivals.length || live?.roundsStarted) setPracticeAvailable(false);
    if (enabled && live?.localPractice?.pair) {
      if (live.arrivals.length || live.roundsStarted) closeLocalPractice(live.localPractice, "Public play is opening.");
      else if (changed && !skipNextReconcileRef.current) reconcileLocalPractice(live.localPractice, course, worldRef.current);
      setPractice(localPracticeView(live.localPractice, courseRef.current));
    }
    geomRef.current = course;
    if (!changed) return;
    const skipGolferReconcile = skipNextReconcileRef.current;
    skipNextReconcileRef.current = false;
    if (skipGolferReconcile) return;
    const base = editPlanner.cancel() ?? prev;
    let affected = enabled && live && !pinChanged ? affectedItineraries(base, course, live.golfers) : null;
    if (enabled && live) live.walkCache.clear();
    let repairedServiceWalk = false;
    if (live && affected && (base.buildings !== course.buildings || base.decorations !== course.decorations)) {
      const selected = new Set(affected);
      for (const g of live.golfers) {
        if (!g.detour || g.finished || selected.has(g.id)) continue;
        const result = repairServiceWalk(live, course, g);
        if (result === "rerouted") repairedServiceWalk = true;
        if (result === "blocked") {
          selected.add(g.id);
          if (g.groupId) for (const member of live.golfers) {
            if (member.groupId === g.groupId && !member.finished) selected.add(member.id);
          }
        }
      }
      affected = selected;
    }
    if (affected?.size === 0 && !repairedServiceWalk) return;
    if (affected?.size !== 0) {
      clearRequest();
      if (!affected || !focusRef.current || affected.has(focusRef.current.golferId)) clearFocus();
    }
    if (enabled && live && live.golfers.length > 0) {
      const retainedFocus = focusRef.current;
      const publish = () => {
        statusDirtyRef.current = true;
        // The retained cursor may have progressed or been dismissed during
        // planning. Never revive a previous selection or rewind playback.
        if (retainedFocus && focusRef.current === retainedFocus) {
          focusRef.current = retainFocusedShotAfterReconcile(retainedFocus, live, worldRef.current);
          if (!focusRef.current) clearFocus();
        }
        const render = buildRenderData(live);
        if (focusRef.current) projectFocusedShot(focusRef.current, render);
        publishRenderPopulation(live, render);
      };
      if (affected?.size === 0) { publish(); return; }
      if (affected && editPlanner.start(live, base, course, affected, publish, worldRef.current.experienceProfile)) return;
      reconcileGolfers(live, course, pinChanged ? "daily-pin" : "geometry", affected ?? undefined, undefined, worldRef.current.experienceProfile);
      publish();
    }
  }, [buildRenderData, clearFocus, clearRequest, editPlanner, enabled, course, publicThreeHoleOperation, publishRenderPopulation]);

  useEffect(() => {
    if (!enabled) editPlanner.flush();
  }, [editPlanner, enabled]);
  useEffect(() => () => { editPlanner.cancel(); }, [editPlanner]);

  const { followSelected, reducedMotion, controlledRound, presentationPaused } = args;
  useEffect(() => {
    settingsRef.current = { followSelected, reducedMotion, controlledRound, presentationPaused };
    if (!enabled || controlledRound || presentationPaused) clearRequest();
    if (!followSelected) {
      rateRef.current = 1;
      setFastShots(false);
    }
  }, [clearRequest, controlledRound, enabled, followSelected, presentationPaused, reducedMotion]);

  const flushCash = useCallback(() => {
    const d = pendingCashRef.current;
    if (d === 0) return;
    statusDirtyRef.current = true;
    pendingCashRef.current = 0;
    worldRef.current = { ...worldRef.current, cash: worldRef.current.cash + d };
    setWorld((w) => ({ ...w, cash: w.cash + d }));
    onCashRef.current?.();
  }, [setWorld]);

  const publishStatus = useCallback((live: LiveState) => {
    let selected = buildSelected(live, selectedIdRef.current, golfersRef.current, queueOrigin.current);
    // If the visiting target has left, resume the original guest if still here.
    if (selectedIdRef.current != null && selected == null) {
      selected = buildSelected(live, queueOrigin.current, golfersRef.current);
      queueOrigin.current = null;
      selectedIdRef.current = selected?.id ?? null;
      setSelectedId(selectedIdRef.current);
    }
    if (selected) {
      const view = golfersRef.current.find(g => g.id === selected.id);
      if (view?.segKind === "walk") selected.remark = view.courseRemark;
    }
    const nextStatus: LiveStatus = {
      speed: speedRef.current,
      dayIndex: live.dayIndex,
      dayMinute: live.dayMinute,
      clockLabel: clockLabel(live.dayMinute),
      onCourse: live.golfers.length,
      roundsToday: live.roundsStarted,
      ...receiptStatus(live, worldRef.current.week),
      unopened: !live.roundsStarted && !live.arrivals.length && courseCanReceiveArrivalsRef.current === false,
      greenFeesToday: live.greenFeeCollected,
      concessionsToday: live.concessionCollected,
      refreshments: live.refreshments,
      arrivalsRemaining: Math.max(0, live.arrivals.length - live.nextArrivalIdx),
      nextArrivalMinute: live.arrivals[live.nextArrivalIdx]?.atMinute ?? null,
      lastDay: status.lastDay,
      selected,
      golfers: overviewGolfers(live),
      tournament: live.tournament ? {
        eventId: live.tournament.eventId,
        name: live.tournament.name,
        tier: live.tournament.tier,
        teeSet: live.tournament.teeSet,
        pinRotation: live.tournament.pinRotation,
        standings: sortedStandings(live.tournament.standings),
      } : null,
      pace: paceStatus(live, courseRef.current, worldRef.current),
      mobility: buildMobilityOperationsReports({ course: courseRef.current, world: worldRef.current, live: live.m51, week: worldRef.current.week, dayIndex: live.dayIndex }),
    };
    statusDirtyRef.current = false;
    setStatus(nextStatus);
  }, [status.lastDay]);

  // The throttled HUD can still show the previous hole at a handoff.
  const reviewedStarterId = useCallback((courseId: string, holeId: string) =>
    liveRef.current?.golfers.find(g => approachingReviewedTee(g, courseId, holeId))?.id, []);

  const selectGolfer = useCallback((id: number | null, returnId: number | null = null) => {
    statusDirtyRef.current = true;
    queueOrigin.current = returnId;
    selectedIdRef.current = id;
    setSelectedId(id);
    setStatus((s) => ({ ...s, selected: buildSelected(liveRef.current, id, golfersRef.current, returnId) }));
  }, []);

  const setGroundReview = useCallback((groundReview?: LiveState["groundReview"]) => {
    const live = liveRef.current;
    if (!live) return;
    live.groundReview = groundReview;
    setStatus(s => ({ ...s, groundReview }));
  }, []);

  const followQueue = useCallback((expected: QueueLink) => {
    const live = liveRef.current, id = selectedIdRef.current;
    if (!live || id == null) return false;
    // The queue can change between a throttled HUD update and a click.
    const current = queueLink(live, id, queueOrigin.current);
    const link = current?.kind === "return" && expected.kind === "ahead" ? current.next : current;
    if (!link || link.kind !== expected.kind || link.id !== expected.id) return false;
    if (link.kind === "ahead" && expected.kind === "ahead" && link.hole !== expected.hole) return false;
    selectGolfer(link.id, link.kind === "ahead" ? queueOrigin.current ?? id : null);
    return true;
  }, [selectGolfer]);

  // Commit a finished day: apply costs/rep/condition as deltas (green fees were
  // already banked live), then roll the calendar and start the next day.
  const finishDay = useCallback((live: LiveState) => {
    if (live !== liveRef.current || !live.dayOver) return;
    clearFocus();
    clearRequest();
    statusDirtyRef.current = true;
    flushCash();
    const tournament = completeTournament(worldRef.current, live);
    const revenue = live.greenFeeCollected + live.concessionCollected + tournament.revenue;
    const { result, world: committedWorld, course: committedCourse } = commitDay({
      course: courseRef.current,
      // Green fees/concessions are already banked live. Tournament awards
      // settle at the results ceremony, so include that cash for objective
      // evaluation as well as the state update below.
      world: { ...tournament.world, cash: tournament.world.cash + tournament.revenue },
      revenue,
      greenFees: live.greenFeeCollected,
      concessionRevenue: live.concessionCollected,
      tournamentRevenue: tournament.revenue,
      tournamentReputation: tournament.reputation,
      concessionByType: live.concessionByType,
      transactions: live.concessionTransactions,
      perCourse: live.perCourse,
      reactions: roundReactions(live),
      dayIndex: live.dayIndex,
      pace: live.pace,
      mobility: live.m51,
      shotTraces: livePropertyShotTraces(live, courseRef.current),
    });
    result.dayIndex = live.dayIndex;
    weekLedgerRef.current = appendDayToLedger(weekLedgerRef.current, result);
    const closesWeek = live.dayIndex + 1 >= DAYS_PER_WEEK;
    const completedWeek = closesWeek ? weekResultFromLedger(weekLedgerRef.current) : undefined;
    const completedWeekNumber = weekLedgerRef.current.week;
    const resumeSpeed = speedRef.current;
    if (closesWeek) {
      if (!trainingTimeRef.current) pendingReportRef.current = { version: 1, week: completedWeekNumber, resumeSpeed };
      speedRef.current = "paused";
      setSpeedState("paused");
    }

    const nextDayIndex = (live.dayIndex + 1) % DAYS_PER_WEEK;
    const nextCourse = committedCourse;
    courseRef.current = nextCourse;
    courseCanReceiveArrivalsRef.current = null;
    setCourse(() => nextCourse);
    const nextCalendarWorld: World = {
      ...committedWorld,
      week: closesWeek ? committedWorld.week + 1 : committedWorld.week,
      lastWeekProfit: closesWeek && completedWeek ? completedWeek.profit : worldRef.current.lastWeekProfit,
      tournaments: tournament.world.tournaments,
    };
    const preparedNext = prepareTournamentDay(nextCourse, nextCalendarWorld, nextDayIndex);
    if (closesWeek && preparedNext.world.isBankrupt && trainingTimeRef.current) {
      trainingTimeRef.current = { ...trainingTimeRef.current, resumeSpeed: "paused" };
    }
    worldRef.current = preparedNext.world;
    setWorld(() => preparedNext.world);
    if (closesWeek) weekLedgerRef.current = createWeekLedger(preparedNext.world.week);
    const next = createLiveState(nextCourse, preparedNext.world, nextDayIndex, operationPolicyRef.current);
    next.receipts = live.receipts;
    if (live.groundReview) next.groundReview = { ...live.groundReview, due: true };
    liveRef.current = next;
    publishRenderPopulation(next, []);
    if (live.localPractice) setPractice(null);
    queueOrigin.current = null;
    selectedIdRef.current = null;
    setSelectedId(null);
    const snapshot = snapshotLiveSimulation({
      state: next,
      pendingCash: 0,
      speed: speedRef.current,
      selectedGolferId: null,
      clockRemainderMinutes: clockRemainderRef.current,
      weekLedger: weekLedgerRef.current,
      trainingTime: trainingTimeRef.current,
      weekReportPending: pendingReportRef.current,
    });
    onDayRef.current?.(result, snapshot, completedWeek ? {
      week: completedWeekNumber,
      result: completedWeek,
      resumeSpeed: trainingTimeRef.current?.resumeSpeed ?? resumeSpeed,
      cash: preparedNext.world.cash,
      reputation: preparedNext.world.reputation,
    } : undefined);
    setStatus((s) => ({
      ...s,
      speed: speedRef.current,
      selected: null,
      dayIndex: next.dayIndex,
      dayMinute: next.dayMinute,
      clockLabel: clockLabel(next.dayMinute),
      onCourse: 0,
      roundsToday: 0,
      ...receiptStatus(next, preparedNext.world.week),
      pace: paceStatus(next, nextCourse, preparedNext.world),
      mobility: buildMobilityOperationsReports({ course: nextCourse, world: preparedNext.world, live: next.m51, week: preparedNext.world.week, dayIndex: next.dayIndex }),
      greenFeesToday: 0,
      concessionsToday: 0,
      refreshments: undefined,
      arrivalsRemaining: next.arrivals.length,
      nextArrivalMinute: next.arrivals[0]?.atMinute ?? null,
      lastDay: result,
      golfers: [],
      tournament: next.tournament ? {
        eventId: next.tournament.eventId,
        name: next.tournament.name,
        tier: next.tournament.tier,
        teeSet: next.tournament.teeSet,
        pinRotation: next.tournament.pinRotation,
        standings: sortedStandings(next.tournament.standings),
      } : null,
    }));
  }, [clearFocus, clearRequest, flushCash, setCourse, setWorld, publishRenderPopulation]);

  // Every path (ordinary clock, watch completion, training and day actions)
  // uses this same quantum, including synchronous round and payment callbacks.
  const step = useCallback((live: LiveState) => {
    const receiptCount = live.receipts?.length ?? 0;
    const ev = stepLive(live, courseRef.current, FIXED_GAME_STEP_MINUTES, worldRef.current, arrivalPlanner.current ?? undefined);
    for (const round of ev.completedRounds) {
      const recordedWorld = recordLivingClubRound(worldRef.current, courseRef.current, round, live.dayIndex);
      worldRef.current = recordedWorld;
      setWorld(() => recordedWorld);
      onRoundRef.current?.(round, live.dayIndex);
    }
    if (ev.cashDelta > 0) {
      pendingCashRef.current += ev.cashDelta;
      // Publish only newly settled charges. Restoring a snapshot never replays these.
      if (live.receipts && live.receipts.length > receiptCount) {
        for (const receipt of live.receipts.slice(0, live.receipts.length - receiptCount).reverse()) {
          publishRetentionEvent(visitEvent(receipt));
        }
      }
      onCashRef.current?.();
    }
    if (ev.queueDepartures) for (const exit of ev.queueDepartures) {
      if (exit.golferId === selectedIdRef.current || exit.golferId === queueOrigin.current) {
        publishRetentionEvent(queueDepartureEvent(exit, worldRef.current.week, live.dayIndex));
      }
    }
    statusDirtyRef.current = true;
    return ev;
  }, [setWorld]);

  const advanceSteps = useCallback((live: LiveState, steps: number, watchId?: number, smooth = false): number => {
    if (steps === 0) {
      if (smooth && live.golfers.length) publishRenderPopulation(live, buildRenderData(live, true));
      return 0;
    }
    const previousRender = golfersRef.current;
    // A user can select Follow halfway through an ordinary shot. Never wind
    // that shot back to contact or repeat its launch event.
    const watching = watchId == null ? undefined : live.golfers.find(g => g.id === watchId);
    const priorSegment = watching?.segments[watching.segIndex];
    let consumed = 0;
    while (consumed < steps && !live.dayOver) {
      step(live);
      consumed++;
      if (!watching || watching.segments[watching.segIndex] === priorSegment) continue;
      const owner = acquireFocusedShot(live, worldRef.current, watchId);
      if (owner) {
        focusRef.current = owner;
        setWatchingShot(true);
        break;
      }
    }
    const nextRender = buildRenderData(live, smooth && !focusRef.current);
    if (focusRef.current) projectFocusedShot(focusRef.current, nextRender);
    publishRenderPopulation(live, nextRender);
    const eventCap = speedRef.current === "4x" ? 2 : speedRef.current === "2x" ? 3 : 6;
    for (const audioEvent of deriveLiveAudioEvents(previousRender, nextRender, courseRef.current).slice(0, eventCap)) {
      if (audioEvent.golferId !== focusRef.current?.golferId) onAudioRef.current?.(audioEvent);
    }
    return consumed;
  }, [buildRenderData, step, publishRenderPopulation]);

  const cancelDayAdvance = useCallback(() => {
    if (!requestRef.current) return;
    clearRequest();
    flushCash();
    if (liveRef.current) publishStatus(liveRef.current);
  }, [clearRequest, flushCash, publishStatus]);

  const startDayAdvance = useCallback((goal: DayAction) => {
    const live = liveRef.current;
    const settings = settingsRef.current;
    if (!enabled || !live || live.dayOver || requestRef.current || live.localPractice?.pair
      || settings.controlledRound || settings.presentationPaused || trainingTimeRef.current || pendingReportRef.current
      || (goal !== "next-event" && goal !== "finish-day") || shouldHoldUnopenedLiveDay(live, canReceiveArrivals)) return false;
    clearFocus();
    requestRef.current = createDayAdvanceRequest(live, goal);
    setAdvancing(goal);
    return true;
  }, [canReceiveArrivals, clearFocus, enabled]);

  const skipWatchedShot = useCallback(() => {
    const owner = focusRef.current;
    if (!owner) return;
    owner.cursor = advanceShotPacingCursor(owner.plan, owner.cursor, 0, { skip: true })!;
    projectFocusedShot(owner, golfersRef.current);
  }, []);

  const followWalking = args.followWalking;
  const advanceSimulation = useCallback((live: LiveState, realMs: number) => {
    if (trainingTimeRef.current || pendingReportRef.current) return;
    const settings = settingsRef.current;
    if (settings.controlledRound || settings.presentationPaused) return;
    // Stay on the edit quantum until every replacement is ready. A retained
    // shot uses presentation time and may continue all the way to rest.
    const waiting = editPlanner.waiting(live);
    if (waiting && !focusRef.current) return;
    const request = requestRef.current;
    if (request) {
      const result = runDayAdvanceChunk({ request, live, canReceiveArrivals: canReceiveArrivals(),
        step: () => step(live), maxSteps: 256, maxWallMs: 7 });
      publishRenderPopulation(live, buildRenderData(live));
      if (result.status !== "running") cancelDayAdvance();
      return;
    }
    const watchId = settings.followSelected && !settings.reducedMotion ? selectedIdRef.current ?? undefined : undefined;
    const owner = focusRef.current;
    if (owner) {
      if (!focusedShotMatches(owner, live, worldRef.current, owner.golferId, owner.cursor.elapsedMs === owner.plan.durationMs)) {
        clearFocus();
        publishRenderPopulation(live, buildRenderData(live));
        return;
      }
      const previous = owner.cursor;
      const skip = owner.golferId !== watchId;
      if (!skip && speedRef.current === "paused" && previous.elapsedMs < owner.plan.durationMs) return;
      owner.cursor = advanceShotPacingCursor(owner.plan, previous, realMs,
        { paused: speedRef.current === "paused", rate: rateRef.current, skip })!;
      for (const event of focusedShotAudioEvents(owner, previous, courseRef.current, skip)) onAudioRef.current?.(event);
      // Sample only the selected golfer. Never rebuild the population or
      // publish a React state change on each frame of a retained trajectory.
      projectFocusedShot(owner, golfersRef.current);
      if (!waiting && owner.cursor.elapsedMs === owner.plan.durationMs) {
        const result = runDayAdvanceChunk({ request: createDayAdvanceRequest(live, "until"), live,
          canReceiveArrivals: true, step: () => step(live),
          isComplete: state => state.golfers.find(g => g.id === owner.golferId)?.segIndex !== owner.segmentIndex });
        if (result.status !== "running") {
          clearFocus();
          publishRenderPopulation(live, buildRenderData(live));
          publishStatus(live);
        }
      }
      return;
    }
    // Free practice advances with the user's clock, including while the
    // public day is held. Let the pair clear before the first paid start.
    if (live.localPractice?.pair && speedRef.current !== "paused" && realMs > 0) {
      const session = live.localPractice;
      if (session.open && (live.arrivals.length || live.roundsStarted)) closeLocalPractice(session, "Public play is opening.");
      advanceLocalPractice(session, courseRef.current, worldRef.current, realMs, LIVE.speed[speedRef.current] / LIVE.speed["1x"]);
      setPractice(localPracticeView(session, courseRef.current));
    }
    if (live.localPractice?.pair && !live.roundsStarted && live.arrivals.length) return;
    // A fresh course has no operating day to consume yet. Keep the opening
    // clock at the clubhouse while the player authors a valid layout, even if
    // their preferred default speed is 1x. Once any round has started, course
    // edits never freeze or rewind that real day.
    if (shouldHoldUnopenedLiveDay(live, canReceiveArrivals)) {
      clockRemainderRef.current = 0;
      return;
    }
    if (speedRef.current === "paused" || realMs <= 0) return;
    const relaxed = worldRef.current.experienceProfile === "relaxed";
    const minuteRate = relaxed ? LIVE.relaxedMinuteRate : LIVE.speed["1x"];
    const id = settings.followSelected !== false && followWalking && speedRef.current === "1x" ? selectedIdRef.current : null;
    // Only 1× follow stretches wall time. The same fixed ticks still own the
    // whole course. End a partial view before returning to the overview.
    let remaining = realMs;
    while (remaining > 0 && !live.dayOver) {
      const interval = intervalRef.current;
      if (interval) {
        if (id === interval.id) {
          const spent = Math.min(remaining, interval.duration - interval.elapsed);
          interval.elapsed += spent;
          remaining -= spent;
          if (interval.elapsed < interval.duration) {
            const view = interval.sample(interval.elapsed);
            showPopulation(live, view.golfers, view.vendors);
            return;
          }
        }
        showPopulation(live, interval.after.golfers.slice(), interval.after.vendors);
        intervalRef.current = undefined;
      }
      const carry = clockRemainderRef.current;
      const index = id == null ? -1 : live.golfers.findIndex(g => g.id === id);
      const view = golfersRef.current[index];
      // A flight already in progress when Follow starts has no retained
      // playback cursor. Keep its displayed pose on the saved simulation
      // tick. Only interpolate the address before the next focused shot.
      const stroke = view?.shot && view.segKind === "pause" ? followStroke(live.golfers[index], view) : undefined;
      const scale = stroke?.scale ?? 1;
      const clock = consumeClock(remaining * scale, speedRef.current, carry, minuteRate);
      if (id == null || !clock.steps) {
        clockRemainderRef.current = clock.remainderMinutes;
        if (stroke && !clock.steps) {
          const rows = golfersRef.current.slice();
          rows[index] = stroke.sample(clock.remainderMinutes);
          showPopulation(live, rows, readLivePopulation().vendors);
        }
        advanceSteps(live, clock.steps, watchId, relaxed && id == null);
        return;
      }
      // Stop at each actual step so a walk cannot consume a later address
      // or stretch the flight that precedes it, even on a slow frame.
      remaining = Math.max(0, remaining - (FIXED_GAME_STEP_MINUTES - carry) * 1000 / minuteRate / scale);
      clockRemainderRef.current = 0;
      const before = readLivePopulation();
      advanceSteps(live, 1, watchId);
      // A focused flight owns its own retained clock until touchdown.
      if (focusRef.current) return;
      intervalRef.current = followInterval(courseRef.current, id, before, readLivePopulation());
      if (intervalRef.current && !remaining) {
        const view = intervalRef.current.sample(0);
        showPopulation(live, view.golfers, view.vendors);
      }
    }
  }, [advanceSteps, buildRenderData, cancelDayAdvance, canReceiveArrivals, clearFocus, editPlanner, followWalking, publishRenderPopulation, publishStatus, readLivePopulation, showPopulation, step]);

  // Main clock loop.
  useEffect(() => {
    if (!enabled) return;
    statusDirtyRef.current = true;
    if (!liveRef.current) {
      const prepared = prepareTournamentDay(courseRef.current, worldRef.current, 0);
      if (prepared.world !== worldRef.current) {
        worldRef.current = prepared.world;
        setWorld(() => prepared.world);
      }
      const initial = createLiveState(courseRef.current, prepared.world, 0, operationPolicyRef.current);
      weekLedgerRef.current = createWeekLedger(prepared.world.week);
      liveRef.current = initial;
      publishRenderPopulation(initial, []);
    }

    const planner = new ArrivalPlanner();
    arrivalPlanner.current = planner;
    let pausedCourse: Course | undefined;
    let stableSince = 0;
    const tick = (ts: number) => {
      const live = liveRef.current;
      if (!live) return;
      const last = lastTsRef.current ?? ts;
      const realDtSec = Math.min(0.1, (ts - last) / 1000); // clamp big gaps
      lastTsRef.current = ts;

      if (!document.hidden) {
        // Watch can jump straight from a paused morning to the first fee.
        // Wait for edits to settle before preparing that tee time.
        if (pausedCourse !== courseRef.current) {
          pausedCourse = courseRef.current;
          stableSince = ts;
        }
        const firstBooking = speedRef.current === "paused" && !live.roundsStarted && ts - stableSince >= 500
          && worldRef.current.experienceProfile === "relaxed";
        if (!requestRef.current && !editPlanner.waiting(live) && (speedRef.current === "1x" || firstBooking)) {
          planner.prepare(live, courseRef.current);
        }
        const request = requestRef.current;
        const awaitingOpening = request?.goal === "next-event" && request.live === live
          && planner.waitForOpening(live, courseRef.current, ts);
        if (!awaitingOpening) advanceSimulation(live, realDtSec * 1000);
      }

      // Keep the original cadence for changed state and the selected inspector,
      // which also reads renderer-owned emotes outside LiveStatus.
      if (ts - lastStatusAtRef.current >= STATUS_THROTTLE_MS) {
        lastStatusAtRef.current = ts;
        flushCash();
        // A watched stroke holds the operating clock. Its ball is projected
        // every frame, but the fee, pace and mobility reports cannot change
        // until the next step. Still publish selections and speed changes.
        if (statusDirtyRef.current || (!focusRef.current && (speedRef.current !== "paused" || selectedIdRef.current != null))) {
          publishStatus(live);
        }
      }
      if (live.dayOver && !trainingTimeRef.current) finishDay(live);

      rafRef.current = requestAnimationFrame(tick);
    };

    const resetClock = () => {
      lastTsRef.current = null;
      if (document.hidden) cancelDayAdvance();
    };
    document.addEventListener("visibilitychange", resetClock);
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      arrivalPlanner.current = null;
      planner.dispose();
      document.removeEventListener("visibilitychange", resetClock);
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastTsRef.current = null;
    };
  }, [advanceSimulation, cancelDayAdvance, editPlanner, enabled, flushCash, publishStatus, finishDay, publishRenderPopulation, setWorld]);

  const liveActive = speed !== "paused" || status.onCourse > 0;

  const captureShotEvidenceInputs = useCallback(() =>
    captureCurrentShotEvidenceInputs(liveRef.current?.golfers ?? []), []);

  const getSnapshot = useCallback((): LiveSimulationSnapshotV1 | undefined => {
    const state = liveRef.current;
    if (!state) return undefined;
    editPlanner.flush();
    return snapshotLiveSimulation({
      state,
      pendingCash: pendingCashRef.current,
      speed: speedRef.current,
      selectedGolferId: selectedIdRef.current,
      followSelected: settingsRef.current.followSelected,
      focusedShot: focusRef.current ? snapshotFocusedShot(focusRef.current) : undefined,
      clockRemainderMinutes: clockRemainderRef.current,
      weekLedger: weekLedgerRef.current,
      trainingTime: trainingTimeRef.current,
      weekReportPending: pendingReportRef.current,
    });
  }, [editPlanner]);

  const restoreSnapshot = useCallback((
    snapshot: LiveSimulationSnapshotV1 | undefined,
    worldWeek = worldRef.current.week,
  ): boolean => {
    if (!snapshot) {
      queueOrigin.current = null;
      editPlanner.cancel();
      clearRequest();
      clearFocus();
      pendingReportRef.current = undefined;
      statusDirtyRef.current = true;
      liveRef.current = null;
      publishRenderPopulation(null, []);
      setStatus(s => ({ ...s, invitation: undefined, receipts: undefined, paidStartsToday: 0, completedToday: 0 }));
      setPractice(null);
      pendingCashRef.current = 0;
      clockRemainderRef.current = 0;
      trainingTimeRef.current = undefined;
      weekLedgerRef.current = createWeekLedger(worldWeek);
      selectedIdRef.current = null;
      setSelectedId(null);
      speedRef.current = "paused";
      setSpeedState("paused");
      return true;
    }
    const restored = restoreLiveSimulation(snapshot);
    if (!restored) return false;
    queueOrigin.current = null;
    editPlanner.cancel();
    clearRequest();
    pendingReportRef.current = restored.weekReportPending;
    focusRef.current = restoreFocusedShot(restored.focusedShot, restored.state);
    if (restored.followSelected !== undefined) settingsRef.current.followSelected = restored.followSelected;
    setWatchingShot(Boolean(focusRef.current));
    statusDirtyRef.current = true;
    const followingAtWalkingPace = restored.speed === "1x" && settingsRef.current.followSelected !== false
      && (followWalking || restored.followSelected && !settingsRef.current.reducedMotion);
    const smooth = worldRef.current.experienceProfile === "relaxed" && !focusRef.current && !followingAtWalkingPace;
    clockRemainderRef.current = restored.clockRemainderMinutes;
    liveRef.current = restored.state;
    publishRenderPopulation(restored.state, buildRenderData(restored.state, smooth));
    if (focusRef.current) projectFocusedShot(focusRef.current, golfersRef.current);
    setPractice(localPracticeView(restored.state.localPractice, courseRef.current));
    pendingCashRef.current = restored.pendingCash;
    trainingTimeRef.current = restored.trainingTime;
    weekLedgerRef.current = restored.weekLedger.days.length === 0 && restored.weekLedger.week === 1 && worldWeek !== 1
      ? createWeekLedger(worldWeek)
      : restored.weekLedger;
    speedRef.current = restored.speed;
    setSpeedState(restored.speed);
    const selected = buildSelected(restored.state, restored.selectedGolferId, golfersRef.current);
    selectedIdRef.current = selected?.id ?? null;
    setSelectedId(selected?.id ?? null);
    skipNextReconcileRef.current = true;
    setStatus({
      speed: restored.speed,
      dayIndex: restored.state.dayIndex,
      dayMinute: restored.state.dayMinute,
      clockLabel: clockLabel(restored.state.dayMinute),
      onCourse: restored.state.golfers.length,
      roundsToday: restored.state.roundsStarted,
      ...receiptStatus(restored.state, worldWeek),
      greenFeesToday: restored.state.greenFeeCollected,
      concessionsToday: restored.state.concessionCollected,
      refreshments: restored.state.refreshments,
      arrivalsRemaining: Math.max(0, restored.state.arrivals.length - restored.state.nextArrivalIdx),
      nextArrivalMinute: restored.state.arrivals[restored.state.nextArrivalIdx]?.atMinute ?? null,
      lastDay: null,
      selected,
      golfers: overviewGolfers(restored.state),
      tournament: restored.state.tournament ? {
        eventId: restored.state.tournament.eventId,
        name: restored.state.tournament.name,
        tier: restored.state.tournament.tier,
        teeSet: restored.state.tournament.teeSet,
        pinRotation: restored.state.tournament.pinRotation,
        standings: sortedStandings(restored.state.tournament.standings),
      } : null,
      pace: paceStatus(restored.state, courseRef.current, worldRef.current),
      mobility: buildMobilityOperationsReports({ course: courseRef.current, world: worldRef.current, live: restored.state.m51, week: worldRef.current.week, dayIndex: restored.state.dayIndex }),
    });
    return true;
  }, [editPlanner, buildRenderData, clearFocus, clearRequest, followWalking, publishRenderPopulation]);

  const getOrCreateLiveState = useCallback(() => {
    const live = liveRef.current ?? createLiveState(courseRef.current, worldRef.current, 0, operationPolicyRef.current);
    const created = liveRef.current !== live;
    if (created) weekLedgerRef.current = createWeekLedger(worldRef.current.week);
    liveRef.current = live;
    if (created) publishRenderPopulation(live, []);
    return live;
  }, [publishRenderPopulation]);

  const advanceTime = useCallback((ms: number) => {
    if (!enabled || !Number.isFinite(ms) || ms <= 0) return;
    const live = getOrCreateLiveState();
    advanceSimulation(live, Math.min(2_000, ms));
    flushCash();
    publishStatus(live);
    if (live.dayOver && !trainingTimeRef.current) finishDay(live);
  }, [advanceSimulation, enabled, finishDay, flushCash, getOrCreateLiveState, publishStatus]);

  const setSpeed = useCallback((next: SpeedName) => {
    if (trainingTimeRef.current || pendingReportRef.current) return;
    cancelDayAdvance();
    // Update the loop's ref synchronously. App-shell pause must freeze the
    // mutable live store before React gets a chance to paint the overlay.
    if (speedRef.current !== next) statusDirtyRef.current = true;
    speedRef.current = next;
    setSpeedState(next);
    setStatus((current) => ({ ...current, speed: next }));
  }, [cancelDayAdvance]);

  const acknowledgeWeekReport = useCallback((week: number) => {
    if (pendingReportRef.current?.week === week) pendingReportRef.current = undefined;
  }, []);

  const openLocalHole = useCallback((holeIndex: number) => {
    if (!enabled || trainingTimeRef.current || canReceiveArrivals()) return false;
    const live = getOrCreateLiveState();
    if (live.arrivals.length || live.roundsStarted) return false;
    const session = startLocalPractice(courseRef.current, worldRef.current, holeIndex, live.localPractice);
    if (!session) return false;
    live.localPractice = session;
    setPractice(localPracticeView(session, courseRef.current));
    if (speedRef.current === "paused") setSpeed("1x");
    return true;
  }, [enabled, canReceiveArrivals, getOrCreateLiveState, setSpeed]);

  const closeLocalHole = useCallback(() => {
    const session = liveRef.current?.localPractice;
    if (!session) return;
    closeLocalPractice(session);
    setPractice(localPracticeView(session, courseRef.current));
  }, []);

  const spendTrainingTime = useCallback((steps: number, resumeSpeed: SpeedName, settlementId: string) => {
    // Explicit practice spends time even when an unopened course holds walk-up operations.
    setSpeed("1x");
    let remainingSteps = steps;
    const stepsPerBatch = Math.round(LIVE.speed["1x"] * 2 / FIXED_GAME_STEP_MINUTES);
    while (remainingSteps > 0) {
      const live = getOrCreateLiveState();
      remainingSteps -= advanceSteps(live, Math.min(remainingSteps, stepsPerBatch));
      flushCash();
      publishStatus(live);
      if (!live.dayOver) continue;
      const closesWeek = live.dayIndex + 1 >= DAYS_PER_WEEK;
      if (closesWeek) {
        trainingTimeRef.current = { completedWeek: weekLedgerRef.current.week, remainingSteps, resumeSpeed, settlementId };
      }
      finishDay(live);
      if (closesWeek) return;
    }
    setSpeed(resumeSpeed);
  }, [advanceSteps, finishDay, flushCash, getOrCreateLiveState, publishStatus, setSpeed]);

  const startTrainingTime = useCallback((minutes: number, settlementId: string): boolean => {
    const steps = Math.round(minutes / FIXED_GAME_STEP_MINUTES);
    if (!enabled || trainingTimeRef.current || pendingReportRef.current || !Number.isFinite(steps) || steps <= 0 || steps > MAX_TRAINING_STEPS) return false;
    editPlanner.flush();
    clearFocus();
    spendTrainingTime(steps, speedRef.current, settlementId);
    return true;
  }, [editPlanner, clearFocus, enabled, spendTrainingTime]);

  const acknowledgeTrainingWeek = useCallback((week: number): boolean => {
    const trainingTime = trainingTimeRef.current;
    if (trainingTime?.completedWeek !== week) return false;
    trainingTimeRef.current = undefined;
    // Sunday can end the run. Acknowledgement still dismisses its report.
    if (enabled) spendTrainingTime(trainingTime.remainingSteps, trainingTime.resumeSpeed, trainingTime.settlementId);
    return true;
  }, [enabled, spendTrainingTime]);

  const setPacePreset = useCallback((preset: PacePreset) => {
    const courseId = activeCourseLayout(courseRef.current).id;
    setCourse((current) => updateLayout(current, courseId, { operations: PACE_PRESETS[preset] }));
  }, [setCourse]);

  const updatePaceOperations = useCallback((patch: CourseOperationsPatch) => {
    const courseId = activeCourseLayout(courseRef.current).id;
    const current = courseOperations(courseRef.current, courseId);
    const starterSpacing = patch.starterSpacing ?? (patch.teeIntervalMinutes != null ? "manual" : current.starterSpacing);
    setCourse((course) => updateLayout(course, courseId, { operations: { ...current, ...patch, starterSpacing, beverage: { ...current.beverage, ...patch.beverage } } }));
  }, [setCourse]);

  return {
    canOpenLocalHole: enabled && practiceAvailable && !status.roundsToday && !status.arrivalsRemaining,
    localPlay: practice?.status ?? null,
    localMarker: enabled ? practice?.marker ?? null : null,
    openLocalHole,
    closeLocalHole,
    status,
    speed,
    setSpeed,
    golfersRef,
    readLivePopulation,
    readParkingClock,
    readReservedFleetUnitIds,
    reviewedStarterId,
    liveActive,
    selectGolfer,
    followQueue,
    setGroundReview,
    selectedId,
    getSnapshot,
    captureShotEvidenceInputs,
    restoreSnapshot,
    advanceTime,
    startTrainingTime,
    acknowledgeTrainingWeek,
    acknowledgeWeekReport,
    getWatchedShot,
    watchingShot,
    skipWatchedShot,
    fastShots,
    toggleFastShots,
    advancing,
    startDayAdvance,
    cancelDayAdvance,
    setPacePreset,
    updatePaceOperations,
  };
}
