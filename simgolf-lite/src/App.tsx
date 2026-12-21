import { committedPlacement } from "./game/render/committedPlacement";
import { editorMinimapView, editorShotSetupView, editorShotView } from "./game/editor/shotView";
import { movingTool, type PlacementContext, type PlacementReceipt } from "./game/render/placementFeedback";
import { resetPathPreviewTelemetry } from "./game/render/pathPreviewTelemetry";
import { lazy, Suspense, useEffect, useMemo, useReducer, useRef, useState, useCallback, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { formatCurrency, formatQuote } from "./i18n/format";
import { useI18n } from "./i18n/useI18n";
import { perfProfiler } from "./utils/performanceProfiler";
import { lastItem } from "./utils/array";
import "./ui/cozyLayout.css";
import "./App.css";
import { practiceRegulars } from "./game/playerPro/neighborRoster";
import { usePlayerShotPlayback } from "./ui/playerPro/usePlayerShotPlayback";
import { createPlayerShotPreviewReceiver } from "./ui/playerPro/shotPreviewReceiver";
import { isValidRetainedShotMotionV1 } from "./game/rules/shotMotion";
import type { SfxName } from "./audio/AudioManager";

import { createObstacleEditingAction } from "./ui/obstacleEditingAction";
import type { DesignCatalogInput, DesignCatalogItem } from "./ui/designCatalog";
import { designEditingMode } from "./ui/designEditingMode";
import { DEFAULT_STATE, type GameState } from "./game/gameState";
import { GameSession, useGameSessionSelector } from "./game/session";
import type { BuildingTier, ConcessionType, Course, DecorationKind, DecorationRotation, ParSetting, PinRotation, Point, SurfaceFeature, TeeSet, Terrain, TerrainAuthoringTool, WeekResult, World } from "./game/models/types";
import type { SavePayload } from "./utils/save";
import { hasLegacySave, resetLegacySave } from "./utils/saveFacade";
import {
  __deleteSlotPayloadForTests,
  __omitSlotThemeForTests,
  autosave,
  deleteSlot,
  loadSlot,
  mostRecentSlot,
  saveToSlot,
} from "./utils/saveStore";
import { computeElevationChangeCost, computeTerrainChangeCost } from "./game/models/terrainEconomics";
import { previewTerrainStroke, terrainStrokeHasChanges } from "./game/models/terrainStroke";
import { appendSurfaceFeature, corridorFeature, rasterizeSurfaceFeatureDetailed, regionFeature, simplifySurfacePoints } from "./game/models/surfaceIntent";
import type { SurfaceEditorTerrainPreview } from "./game/render/renderSnapshot";
import { prepareSurfaceFeatureEdit } from "./game/models/surfaceFeatureEdit";
import {
  AdaptiveGraphicsQualityController,
  qualityResolutionMultiplier,
  resolveGraphicsQuality,
  type ResolvedGraphicsQuality,
} from "./game/render/graphicsQuality";
import { activeBiomeBundle } from "./render/activeBiomeBundle";
import {
  m35TelemetrySnapshot,
  recordM35Metric,
  resetM35Telemetry,
} from "./game/render/m35Telemetry";
import { computeSculptDeltas, sculptSteps, type SculptBrush, type SculptRadius } from "./game/models/sculpt";
import {
  computeFineGreenSculptPreview,
  type FineGreenBrush,
  type FineGreenRadius,
  type FineGreenSculptPreview,
} from "./game/greens/fineGreenSculpt";
import { normalizeGreenProgram } from "./game/greens/greenSurface";
import { greenKeepingOverview } from "./game/greens/greenMaintenance";
import { GroundObjectDialog, type GroundSelection } from "./ui/GroundObjectDialog";
import { crossingDetour, planGroundMove } from "./game/editor/groundEdits";
import { TeeGroundDialog, type TeeGroundReview } from "./ui/TeeGroundDialog";
import { quoteTeeGround } from "./game/editor/teeGround";
import { BuildingSiteDialog } from "./ui/BuildingSiteDialog";
import { markerObstruction, objectSiteOccupied } from "./game/editor/objectSite";
import { holePlacement, markerSiteIssue } from "./game/editor/holePlacement";
import { localHoleEligibility } from "./game/onboarding/localHole";
import { FlagActionLayer } from "./ui/FlagActionLayer";
import { createFlagPosition } from "./ui/flagPosition";
import { selectFlagAction } from "./ui/flagActionModel";
import { acceptsPublicStarts } from "./game/sim/isCoursePlayable";
const LocalHoleControls = lazy(() => import("./ui/LocalHoleControls").then(({ LocalHoleControls }) => ({ default: LocalHoleControls })));
const LocalScore = lazy(() => import("./ui/LocalHoleControls").then(({ LocalScore }) => ({ default: LocalScore })));
import type { ObstacleType } from "./game/models/types";
import { scoreCourseHoles, scoreSelectedCourseHole } from "./game/sim/holes";
import { qualifyingCourseRating, computeCourseRatingAndSlope, computeRatingsByTee } from "./game/sim/courseRating";
import { releasePrivateRatingScoringOwner } from "./game/sim/privateRatingScoring";
import { canTakeBridgeLoan, canTakeExpansionLoan } from "./game/sim/loanEligibility";
import { legacyAwardForRun, loadLegacy, saveLegacy } from "./utils/legacy";
import {
  economicPressureForWorld,
  getEffectiveBalance,
  terrainCostMult,
} from "./game/balance/experience";
import { GameBackground } from "./ui/gameui";
import { useAudio } from "./audio/audioContext";
import { audioManager } from "./audio/AudioManager";
import { resolveGreenTreeHighlight } from "./ui/greenTreeReviewModel";

const HoleInspector = lazy(() => import("./ui/HoleInspector").then((module) => ({ default: module.HoleInspector })));
const DesignDock = lazy(() => import("./ui/DesignDock").then((module) => ({ default: module.CourseDesignDock })));
const LandOfficePanel = lazy(() => import("./ui/LandOfficePanel").then((module) => ({ default: module.LandOfficePanel })));
const LiveControls = lazy(() => import("./ui/LiveControls").then((module) => ({ default: module.LiveControls })));
const CampaignSceneModal = lazy(() => import("./ui/CampaignSceneModal").then((module) => ({ default: module.CampaignSceneModal })));
const HUD = lazy(() => import("./ui/HUD").then((module) => ({ default: module.HUD })));
const HoleMinimap = lazy(() => import("./ui/HoleMinimap").then((module) => ({ default: module.HoleMinimap })));
import { createMinimapViewport } from "./ui/minimapViewport";
const holeEditorNavButtonStyle: CSSProperties = {
  padding: "8px 16px", borderRadius: 6, border: "1px solid #ddd", background: "#fff",
  fontWeight: 600, fontSize: 13, cursor: "pointer",
};
import { evaluateHole } from "./game/eval/evaluateHole";
import type { CameraState, IsoCameraSnapshot, SavedCourseCamera } from "./game/render/camera";
import { computeHoleCamera, computeZoomPreset } from "./game/render/camera";
import { createNewGame } from "./game/gen/newGame";
import type { GameSetup } from "./game/models/setup";
import { BIOME_KEYS, isLandTheme } from "./game/models/biomes";
import { createScenarioGame, getScenario, SCENARIOS } from "./game/scenarios/scenarios";
import type { ScenarioDefinition } from "./game/scenarios/types";
import { recordCampaignChoice, recordScenarioAttempt, recordScenarioCompleted } from "./utils/careerStore";
import {
  biomeContextAttributes,
  biomeUiStyle,
  biomeUiTheme,
} from "./ui/biomeUiTheme";
import {
  neutralLoadingBiomeContext,
  savedLoadingBiomeContext,
  type LoadingBiomeContext,
} from "./ui/loadingBiomeContext";
import { generateCourseName } from "./utils/courseNames";
import type { Action } from "./core/actions";
import {
  emptyEditorEditHistory,
  recordEditorEdit,
  redoEditorEdit,
  undoEditorEdit,
  type EditorCapitalSnapshot,
} from "./game/editor/editorHistory";
import { DEBUG_PERF, logReducerDispatch } from "./utils/performance";
import { useLiveSimulation } from "./hooks/useLiveSimulation";
import { useGolferInspectorSetup } from "./ui/golferInspectorSetup";
import { createObjectiveState, type GoalDefinition, type RunOutcome } from "./game/models/objectives";
import { createM20TerrainReferenceCourse, createM21BiomeReferenceCourse, createM22VisualReferenceCourse, createM23CourseSetupReferenceCourse, createM26MultiCourseReferenceCourse, createM27ReleaseReferenceCourse, createParklandVisualReferenceCourse, createPlayerProReferenceCourse, createReferenceCourse, createRenderPerfCourse, createTournamentStandardsCourse } from "./game/testing/referenceCourse";
import { createMacroLandformFixture } from "./game/testing/macroLandformFixture";
import { createZk677TieredGreenFixture } from "./game/testing/zk677TieredGreenFixture";
import { createZk1202HabitatReferenceCourse } from "./game/testing/zk1202HabitatFixture";
import {
  BIOME_REFERENCE_ROTATIONS,
  BIOME_REFERENCE_VIEWS,
  biomeCameraBookmarks,
  createBiomeAuthoringReferenceCourse,
  type BiomeCameraBookmark,
  type BiomeReferenceRotation,
  type BiomeReferenceView,
} from "./game/testing/biomeAuthoring";
import { createM47CertificationCourse } from "./game/testing/m47Certification";
import {
  createZk330GroundingCourse,
  createZk330GroundingLiveState,
  createZk330GroundingPausedLiveState,
  zk330BankEvidence,
} from "./game/testing/zk330GroundingBrowserFixture";
import { createLiveState, createRenderPerfLiveState } from "./game/live/simulation";
import { runLiveDaysHeadless } from "./game/live/headless";
import { snapshotLiveSimulation } from "./game/live/persistence";
import { hashGameState } from "./utils/stateHash";
import { seasonalVisualState } from "./game/presentation/seasonalVisualState";
import { presentCompleteShotRoute } from "./game/presentation/shotRoutePresentation";
import { seasonalTerrainSummary } from "./game/render/seasonalTerrainPresentation";
import {
  M53_SEVERE_WEATHER_FIXTURES,
  m53SeasonalTerrainFixture,
} from "./game/testing/m53SeasonalTerrainFixtures";
import {
  BUILDING_SPECS,
  CONCESSION_TYPES,
  buildingAtTile,
  quoteBuildingPlacement,
} from "./game/models/buildings";
import {
  canPlaceDecoration,
  decorationAtTile,
  decorationCost,
  decorationSpec,
  normalizedDecoration,
} from "./game/models/decorations";
import {
  defaultDecorationPlantId,
  defaultObstaclePlantId,
  naturalFeatureInstallationQuote,
  naturalFeatureRemovalQuote,
  plantDefinition,
} from "./game/models/plantRegistry";
import type { PlantId } from "./game/models/plantTypes";
import { TooltipSurface } from "./ui/help/TooltipSurface";
const AdvisorCard = lazy(() => import("./ui/onboarding/AdvisorCard").then(({ AdvisorCard }) => ({ default: AdvisorCard })));
const CourseMilestoneNotice = lazy(() => import("./ui/onboarding/CourseMilestoneNotice").then(({ CourseMilestoneNotice }) => ({ default: CourseMilestoneNotice })));
import { constructionMilestone, courseNotice, pendingCourseMilestone, type CourseMilestone } from "./game/onboarding/courseNotice";
import { directTreeYards, recordPublicWeekReview, selectWeekCloseHoleReview, weekCloseReviewTarget, type PublicWeekReview, type WeekCloseHoleReview } from "./game/m49/weekCloseReview";
const TutorialOverlay = lazy(() => import("./ui/onboarding/TutorialOverlay").then((module) => ({ default: module.TutorialOverlay })));
const OpeningKeepsakeAction = lazy(() => import("./ui/onboarding/OpeningKeepsakeAction").then(({ OpeningKeepsakeAction }) => ({ default: OpeningKeepsakeAction })));
import { TutorialOffer } from "./ui/onboarding/TutorialOffer";
import {
  advanceTutorialProgress,
  canWatchClassicInvitation,
  claimTutorialPreviewReward,
  keepClassicDesign,
  watchClassicInvitation,
  createTutorialProgress,
  loadTutorialProgress,
  reconcileTutorialSession,
  reconcileTutorialRewardTransaction,
  reinviteTutorialPreview,
  restartTutorialProgress,
  resumeTutorialProgress,
  saveTutorialProgress,
  skipTutorial,
  skipTutorialModule,
  tutorialCanAdvance,
  tutorialValidationHoleIndex,
  tutorialPublicThreeHoleOperation,
  tutorialStep,
  tutorialStepIndex,
  type TutorialProgress,
} from "./game/onboarding/tutorial";
import { currentOpeningFingerprint, validHoleCount } from "./game/onboarding/invitedPreview";
import { routedOpeningShots } from "./game/onboarding/openingWalkTiming";
import { advanceOpeningPlaybackPhase, newOpeningDemo, projectOpeningTurn, openingShots, openingTargetTiles } from "./game/onboarding/openingDemo";
import { hashCanonicalValue } from "./utils/canonical";
import { loadAppProfile, saveAppProfile, updateAppProfile, updateProfileTab, type AppProfile } from "./game/onboarding/profile";
import { advisorMessages, allowsMessage, type AdvisorMessage } from "./game/advisor/advisor";
import { INITIAL_SCREEN_FLOW, reduceScreenFlow } from "./app/screenFlow";
// Pause must be available immediately, even when playback timers are suspended.
import { PauseOverlay } from "./ui/appShell/PauseOverlay";
import { LoadingCard } from "./ui/appShell/LoadingCard";
import { LIVE, type SpeedName } from "./game/live/liveConfig";
import { dailyPinFallbacks, getParSetting, getPinPosition, getTeeBox, TEE_SETS, validateHoleCourseSetup, withNormalizedHoleSetup } from "./game/models/courseSetup";
import { eventMatchesBinding } from "./accessibility/keybindings";
import { T } from "./i18n/T";
import { ambientMixFor, audioSurfaceFor, distanceVolume, musicContextFor, worldAmbienceEnabledFor } from "./audio/environment";
import { emptyCourseRecords, recordCompletedRound, recordWeek } from "./game/retention/records";
import type { CompletedRound, CourseRecords, RetentionEvent } from "./game/retention/types";
import { publishRetentionEvent, subscribeRetentionEvents } from "./game/retention/eventBus";
import { evaluateAchievements, type AchievementContext, type AchievementDefinition } from "./game/retention/achievements";
const AchievementToasts = lazy(() => import("./ui/retention/AchievementToasts").then(({ AchievementToasts }) => ({ default: AchievementToasts })));
const NewsTicker = lazy(() => import("./ui/retention/NewsTicker").then(({ NewsTicker }) => ({ default: NewsTicker })));
const PhotoModeOverlay = lazy(() => import("./ui/retention/PhotoModeOverlay").then(({ PhotoModeOverlay }) => ({ default: PhotoModeOverlay })));
import { platformServices } from "./platform";
import { usePwa } from "./hooks/usePwa";

import { newGamePrices, parcelPrice } from "./game/balance/clubPricing";
import { isOwnedTile } from "./game/estate/estate";
import type { FlightObstacle } from "./game/rules/obstacleCollision";
import { isWaterHazard } from "./game/models/terrainRules";
import {
  concessionMinReputation,
  isConcessionUnlocked,
  isObstacleUnlocked,
  isTerrainUnlocked,
  obstacleMinReputation,
  reputationTier,
  terrainMinReputation,
} from "./game/progression/progression";
import { prepareTournamentDay, revalidateScheduledTournaments, tournamentCalendar } from "./game/tournaments/tournaments";
import { evaluateTournamentCourseQualification } from "./game/tournaments/eligibility";
import type { TournamentTier } from "./game/tournaments/types";
import { debugLog } from "./utils/debugLog";
import { activeCourseLayout, courseForLayout, courseLayouts, normalizeCourseLayouts, selectLayout } from "./game/models/courseLayouts";
import { analyzeArchitecture } from "./game/architecture/architecture";
import { staffUpgradePrice, upgradeStaffLevel } from "./game/livingClub/staffUpgrade";
import { emptyPaceDayMetrics, ensureCoursePaceMetrics, normalizedStaff, staffFromLevel } from "./game/live/pace";
import { recordPaceDay } from "./game/live/paceHistory";
import { appendDayToLedger, createWeekLedger } from "./game/live/weeklyLedger";
import { analyzeResidentialSafety, applyPropertyCommand, emptyPropertyEnterprise, propertySummary, settlePropertyDay, starterPropertyCourse, type PropertyCommand } from "./game/property/property";
import type { PlayerCareerRound, PlayerProCareer, PlayerProPoint, PlayerShotTrace } from "./game/models/playerProTypes";
import {
  advancePlayerRound,
  autoFinishPlayerRound,
  caddieRecommendation,
  commitPlayerShot,
  concedePlayerRound,
  createDefaultPlayerPro,
  currentPlayerTournament,
  finishPlayerShot,
  normalizePlayerPro,
  type PlayerOpponent,
  type PlayerShotSelection,
  type PlayerShotPreview,
  type PlayerTrainingOption,
} from "./game/playerPro/playerPro";
import type { TournamentEvent } from "./game/tournaments/types";
import type { EquipmentLoadout } from "./game/competition/types";
import type { PlayerChallengeContractDraft } from "./game/playerPro/challengePlayerProAdapter";
import { decodeControlledRoundSnapshotV2, type ControlledRoundSnapshotV2 } from "./game/rules/roundSnapshot";
import type { SharedShotOutcome } from "./game/rules/contracts";
import { buildArchitectureReview, defaultArchitectureFilters, withGreenStrategyHeatmap, type ArchitectureReviewData } from "./game/architecture/review";
import type { GreenStrategyHeatmap } from "./game/architecture/greenStrategyHeatmap";
import { compareM48DesignTest, refreshM48DesignTestSession } from "./game/architecture/comparison";
import { strategicGeometryVersion } from "./game/architecture/strategic";
import { treeBeds } from "./game/geometry/treeFootprint";
import {
  effectiveSurfaceTiles,
  observedSurfaceCareEvidence,
  surfaceCareConditionSummary,
} from "./game/conditions/surfaceCare";
import { surfaceCarePresentationSummary } from "./game/render/surfaceCarePresentation";
import { currentShotEvidence, currentShotEvidenceText } from "./game/live/currentShotEvidence";
import {
  createM53SurfaceCareRoutineFixture,
  createM53SurfaceCarePresentationFixture,
  resolveM53SurfaceCarePresentationFixture,
} from "./game/testing/m53SurfaceCareFixtures";

// Preload the issue-local consumer without retaining it in the delivery-budgeted entry.
void import("./game/competition/rewardPlacement");

function textSharedOutcome(outcome: SharedShotOutcome | null | undefined) {
  if (!outcome) return null;
  return {
    rulesVersion: outcome.rulesVersion,
    lieEffect: outcome.lieEffect,
    flightProfile: outcome.flight.profile,
    flight: outcome.flight,
    collision: outcome.collision,
    ruling: outcome.ruling,
    relief: outcome.relief,
    physicalRest: outcome.physicalRest,
    finalPosition: outcome.finalPosition,
    appliedWind: outcome.appliedWind ?? null,
  };
}

function textShotTrace(trace: PlayerShotTrace | null | undefined) {
  if (!trace) return null;
  const sharedOutcome = textSharedOutcome(trace.sharedOutcome);
  return {
    ...trace,
    sharedOutcome,
    lieEffect: sharedOutcome?.lieEffect ?? null,
    flightProfile: sharedOutcome?.flightProfile ?? trace.flightProfile ?? null,
    collision: sharedOutcome?.collision ?? null,
    ruling: sharedOutcome?.ruling ?? null,
    relief: sharedOutcome?.relief ?? null,
    physicalRest: sharedOutcome?.physicalRest ?? trace.rest,
    finalPosition: sharedOutcome?.finalPosition ?? trace.rest,
  };
}

function textRulesSnapshot(snapshot: ControlledRoundSnapshotV2 | null | undefined) {
  if (!snapshot) return null;
  const decoded = decodeControlledRoundSnapshotV2(snapshot);
  return {
    version: snapshot.version,
    dimensions: { width: snapshot.width, height: snapshot.height },
    snapshot,
    classificationSummary: snapshot.holeClassifications.map((hole) => ({
      holeId: hole.holeId,
      red: hole.red.slice(),
      yellow: hole.yellow.slice(),
      redCount: hole.red.length,
      yellowCount: hole.yellow.length,
    })),
    penaltyComponentCount: snapshot.penaltyComponentCount,
    inBoundsCells: decoded.ok ? decoded.value.inBounds.filter(Boolean).length : null,
    penaltyCells: decoded.ok ? decoded.value.penaltyComponents.filter((component) => component !== 0).length : null,
    decodeError: decoded.ok ? null : { code: decoded.error.code, path: decoded.error.path },
  };
}

function textCompletedRound(round: PlayerCareerRound | null | undefined) {
  if (!round) return null;
  const latestShot = lastItem(round.shots) ?? null;
  const automaticPutting = round.shots
    .map((shot) => shot.greenPutting)
    .filter((result): result is NonNullable<typeof result> => result != null);
  return {
    id: round.id,
    kind: round.kind,
    result: round.result,
    courseId: round.courseId,
    courseName: round.courseName,
    strokes: round.strokes,
    penalties: round.penalties,
    scoreToPar: round.scoreToPar,
    scorecard: round.scorecard,
    handicapSnapshot: round.handicapSnapshot ?? null,
    rulesSnapshot: textRulesSnapshot(round.rulesSnapshot),
    latestShot: textShotTrace(latestShot),
    latestSharedOutcome: textSharedOutcome(latestShot?.sharedOutcome),
    automaticPutting: {
      holes: automaticPutting.length,
      putts: automaticPutting.reduce((total, result) => total + result.putts, 0),
      latest: automaticPutting.at(-1) ?? null,
    },
  };
}

function textHandicapProfile(profile: PlayerProCareer["handicapProfile"]) {
  return {
    ...profile,
    scoreRecords: profile.scoreRecords.slice(-20),
  };
}
import {
  acknowledgeStoryEvent,
  acknowledgeClubFavorite,
  advanceLivingClubDay,
  applyStaffCommand,
  normalizeLivingClub,
  recordLivingClubRound,
  resolveStoryChoice,
  setReturnToDesignContext,
} from "./game/livingClub/livingClub";
import { WEEKS_PER_SEASON, absoluteDayFor, advanceSeasonalDay, applySeasonCommand, createSeasonalState, seasonalState } from "./game/seasons/seasons";
import { SEASONS, type SeasonCommand, type SeasonName } from "./game/seasons/types";
import { createSystemControlState, systemControlEnvelope, type AdvancedSystemId } from "./game/experience/systemControl";
import {
  acknowledgeLegacyCampaignPhaseRecovery,
  advanceCampaign,
  campaignScene,
  continueCampaignInSandbox,
  resolveCampaignChoice,
} from "./game/campaign/campaign";
import { CAMPAIGN_CHAPTER_BY_ID } from "./game/campaign/content";
import type { WorkspaceActionId, WorkspaceId } from "./ui/WorkspaceNav";
const WorkspaceNav = lazy(() => import("./ui/WorkspaceNav").then(({ WorkspaceNav }) => ({ default: WorkspaceNav })));
import { DeferredSurface, DeferredSurfaceLoading } from "./app/DeferredSurface";
import { DeferredHudSurface } from "./app/DeferredHudSurface";
import { applyManualOperationsCommand } from "./game/operations/commands";
const ContentLibraryPanel = lazy(() => import("./ui/ContentLibraryPanel").then(({ ContentLibraryPanel }) => ({ default: ContentLibraryPanel })));
import { loadCourseSceneModules } from "./ui/courseSceneModules";
import { IS_DEMO, saveAvailableInEdition } from "./config/edition";
import {
  recordBugAction,
  updateBugDiagnosticCamera,
  updateBugDiagnosticContext,
} from "./bug-reporting/diagnostics";

type EditorMode = "PAINT" | "HOLE_WIZARD" | "OBSTACLE" | "SCULPT" | "BUILDING" | "DECOR";
type WizardStep = "TEE" | "GREEN" | "CONFIRM" | "MOVE_TEE" | "MOVE_GREEN";
type ViewMode = "global" | "hole";

function diagnosticCamera(view: IsoCameraSnapshot) {
  return { centerX: view.center.x, centerY: view.center.y, rotation: view.rotation, zoom: view.zoom };
}

const loadPixiStage = () => import("./ui/PixiStage");
const PixiStage = lazy(() => loadPixiStage().then(({ PixiStage }) => ({ default: PixiStage })));

// Vision is a media-heavy title-menu surface. Keep the core play path eager and
// load this optional route only when the user explicitly opens it.
const VisionPage = lazy(async () => {
  const module = await import("./ui/VisionPage");
  return { default: module.VisionPage };
});
const BridgeLoanPrompt = lazy(() => import("./ui/BridgeLoanPrompt"));
const StartMenu = lazy(() => import("./ui/StartMenu").then(({ StartMenu }) => ({ default: StartMenu })));
const NewGameWizard = lazy(() => import("./ui/NewGameWizard").then(({ NewGameWizard }) => ({ default: NewGameWizard })));
const SaveLoadModal = lazy(() => import("./ui/SaveLoadModal").then(({ SaveLoadModal }) => ({ default: SaveLoadModal })));
const SettingsModal = lazy(() => import("./ui/SettingsModal").then(({ SettingsModal }) => ({ default: SettingsModal })));
const CampaignPanel = lazy(() => import("./ui/CampaignPanel").then(({ CampaignPanel }) => ({ default: CampaignPanel })));
const RetentionHub = lazy(() => import("./ui/retention/RetentionHub").then(({ RetentionHub }) => ({ default: RetentionHub })));
const GolfopediaModal = lazy(() => import("./ui/help/GolfopediaModal").then(({ GolfopediaModal }) => ({ default: GolfopediaModal })));
const loadGolferInspector = () => import("./ui/GolferInspector");
const GolferInspector = lazy(() => loadGolferInspector().then(({ GolferInspector }) => ({ default: GolferInspector })));
const PlayerProPanel = lazy(() => import("./ui/PlayerProPanel").then(({ PlayerProPanel }) => ({ default: PlayerProPanel })));
const PlayerShotHud = lazy(() => import("./ui/PlayerProPanel").then(({ PlayerShotHud }) => ({ default: PlayerShotHud })));
const ChallengeGroupHud = lazy(() => import("./ui/PlayerProPanel").then(({ ChallengeGroupHud }) => ({ default: ChallengeGroupHud })));
const ArchitectureReviewPanel = lazy(() => import("./ui/ArchitectureReviewPanel").then(({ ArchitectureReviewPanel }) => ({ default: ArchitectureReviewPanel })));
const CourseManagerPanel = lazy(() => import("./ui/CourseManagerPanel").then(({ CourseManagerPanel }) => ({ default: CourseManagerPanel })));
const ProgressionPanel = lazy(() => import("./ui/ProgressionPanel").then(({ ProgressionPanel }) => ({ default: ProgressionPanel })));
const TournamentPanel = lazy(() => import("./ui/TournamentPanel").then(({ TournamentPanel }) => ({ default: TournamentPanel })));
// These management surfaces are never needed for the frame loop. Defer their
// UI code until the player explicitly opens the corresponding workspace.
const ContextualInspectorPanel = lazy(() => import("./ui/ContextualInspectorPanel").then(({ ContextualInspectorPanel }) => ({ default: ContextualInspectorPanel })));
const VictoryModal = lazy(() => import("./ui/VictoryModal").then(({ VictoryModal }) => ({ default: VictoryModal })));
const DefeatModal = lazy(() => import("./ui/DefeatModal").then(({ DefeatModal }) => ({ default: DefeatModal })));
const WeekCloseReport = lazy(() => import("./ui/WeekCloseReport").then(({ WeekCloseReport }) => ({ default: WeekCloseReport })));
const LiveOverview = lazy(() => import("./ui/LiveOverview").then(({ LiveOverview }) => ({ default: LiveOverview })));
const PropertyManagementPanel = lazy(() => import("./ui/PropertyManagementPanel").then(({ PropertyManagementPanel }) => ({ default: PropertyManagementPanel })));
const LivingClubPanel = lazy(() => import("./ui/LivingClubPanel").then(({ LivingClubPanel }) => ({ default: LivingClubPanel })));
const SeasonsLegacyPanel = lazy(() => import("./ui/SeasonsLegacyPanel").then(({ SeasonsLegacyPanel }) => ({ default: SeasonsLegacyPanel })));
const QUICK_SAVE_ANNOUNCEMENT_DURATION_MS = 2_500;

function createSessionSetters(
  session: GameSession,
  changeSequence: { current: number },
  setDirty: (dirty: boolean) => void,
) {
  // Live simulation keeps these callbacks across course changes. Create them
  // outside App so their closure does not keep an old render's course alive.
  const markDirty = () => {
    changeSequence.current += 1;
    setDirty(true);
  };
  const markClean = (sequence = changeSequence.current) => {
    if (sequence === changeSequence.current) setDirty(false);
  };
  return {
    markDirty,
    markClean,
    // These integration setters commit outside the serializable core actions.
    setCourse: (updater: (course: Course) => Course) => {
      markDirty();
      session.updateCourse(updater);
    },
    setWorld: (updater: (world: World) => World) => {
      markDirty();
      session.updateWorld(updater);
    },
  };
}

function sameObstacle(a: FlightObstacle, b: FlightObstacle) {
  return a.x === b.x && a.y === b.y && a.type === b.type;
}

function canReviewObstacle(course: Course, site: FlightObstacle) {
  return isOwnedTile(course, site.x, site.y) && course.obstacles.some(o => sameObstacle(site, o));
}

export default function App() {
  const { t } = useI18n();
  const [flow, flowDispatch] = useReducer(reduceScreenFlow, INITIAL_SCREEN_FLOW);
  const [showVision, setShowVision] = useState(() => new URLSearchParams(window.location.search).get("view") === "vision");
  const [appProfile, setAppProfile] = useState<AppProfile>(() => loadAppProfile());
  // M53 screenshots are evidence for an explicit renderer tier, not a
  // request to change the player's persisted preference. Keep the fixture
  // contract at runtime so profile-change reconciliation, camera state
  // updates, and a remounted Pixi stage cannot replace it later.
  const fixtureGraphicsQuality = useMemo<ResolvedGraphicsQuality | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("m53Fixture") === "1"
      ? m53SeasonalTerrainFixture(params).quality
      : null;
  }, []);
  const [fixtureGraphicsQualityOverride, setFixtureGraphicsQualityOverride] = useState<ResolvedGraphicsQuality | null>(null);
  const [pendingLoadingContext, setPendingLoadingContext] = useState<LoadingBiomeContext | null>(null);
  const screen = flow.base === "title" ? "menu" : flow.base === "setup-wizard" ? "setup" : flow.base === "in-game" ? "game" : "loading";
  const audioSurface = audioSurfaceFor({ screen, showVision });
  const changeSequenceRef = useRef(0);
  const [dirty, setDirty] = useState(false);
  const [gameSession] = useState(() => new GameSession({
    initialState: DEFAULT_STATE,
    platform: platformServices,
  }));
  const { markDirty, markClean, setCourse, setWorld } = useMemo(
    () => createSessionSetters(gameSession, changeSequenceRef, setDirty),
    [gameSession],
  );
  const gameState = useGameSessionSelector(gameSession, (state) => state);

  useEffect(() => {
    if (flow.base !== "loading" && pendingLoadingContext !== null) {
      setPendingLoadingContext(null);
    }
  }, [flow.base, pendingLoadingContext]);

  useEffect(() => {
    const syncVisionRoute = () => setShowVision(new URLSearchParams(window.location.search).get("view") === "vision");
    window.addEventListener("popstate", syncVisionRoute);
    return () => window.removeEventListener("popstate", syncVisionRoute);
  }, []);

  const openVision = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("view", "vision");
    window.history.pushState({ coursecraftView: "vision" }, "", url);
    setShowVision(true);
  }, []);

  const closeVision = useCallback(() => {
    if (window.history.state?.coursecraftView === "vision") {
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("view");
    window.history.replaceState({}, "", url);
    setShowVision(false);
  }, []);
  const editorHistoryRef = useRef(emptyEditorEditHistory());
  const [capital, setCapital] = useState<EditorCapitalSnapshot>(() => ({
    spent: 0,
    refunded: 0,
    byTerrainSpent: {},
    byTerrainTiles: {},
  }));
  const capitalRef = useRef(capital);
  useEffect(() => {
    capitalRef.current = capital;
  }, [capital]);
  const [records, setRecords] = useState<CourseRecords>(() => emptyCourseRecords(DEFAULT_STATE.course.holes.length));
  const recordsRef = useRef(records);
  const sculptedRef = useRef(false);
  const { course, world } = gameState;
  const systemControlPolicy = useMemo(() => systemControlEnvelope(world), [world]);
  const activeLayout = useMemo(() => activeCourseLayout(course), [course]);
  const activeOperatingCourse = useMemo(() => courseForLayout(course, activeLayout.id), [course, activeLayout.id]);
  const [selected, setSelected] = useState<Terrain>("fairway");
  // Independent economy axis; the experience profile never changes balance.
  const economicPressure = economicPressureForWorld(world);
  const BALANCE = getEffectiveBalance(economicPressure);
  const costMult = terrainCostMult(economicPressure, world.priceBook);
  const operatingCostMult = terrainCostMult(economicPressure);

  const openingPeak = useRef(0);
  const [openedHole, setOpenedHole] = useState<number>();
  const [tutorialMilestoneQueue, setTutorialMilestoneQueue] = useState<CourseMilestone[]>([]);
  const placementReceipt = useRef<PlacementReceipt | null>(null);
  // Dispatch function for actions
  const dispatch = useCallback((action: Action) => {
    if (action.type === "SCULPT_TILES" || action.type === "SCULPT_GREEN") sculptedRef.current = true;
    recordBugAction(action);
    // Log reducer dispatch count (only for mutations, not UI-only actions)
    if (DEBUG_PERF && (action.type !== "SET_MODE" && action.type !== "SET_ACTIVE_HOLE" && action.type !== "SET_BRUSH")) {
      logReducerDispatch();
    }
    const previous = gameSession.getState();
    const controlledRound = previous.world.playerPro?.activeRound;
    const editingLocked = controlledRound && controlledRound.phase !== "round_complete" && controlledRound.phase !== "conceded";
    const physicalEdit = new Set([
      "PAINT_TILES", "EDIT_SURFACE_FEATURE", "SCULPT_TILES", "SCULPT_GREEN", "PLACE_HOLE", "PLACE_TEE", "MOVE_TEE", "PLACE_GREEN", "MOVE_GREEN",
      "SET_TEE_BOX", "REMOVE_TEE_BOX", "SET_PIN_POSITION", "REMOVE_PIN_POSITION", "ADD_WAYPOINT",
      "UPDATE_WAYPOINT", "REMOVE_WAYPOINT", "PLACE_OBSTACLE", "REMOVE_OBSTACLE", "PLACE_BUILDING", "REPAIR_BUILDING_SITE",
      "PLACE_HOLE_TEMPLATE", "MOVE_GROUND_OBJECT", "REMOVE_BUILDING", "PLACE_DECORATION", "REMOVE_DECORATION", "ROTATE_DECORATION", "SET_COURSE_LAYOUTS",
    ]).has(action.type);
    if (editingLocked && physicalEdit) return;
    const next = gameSession.dispatch(action);
    if (action.type === "PLACE_HOLE" || action.type === "PLACE_GREEN" || action.type === "PLACE_TEE"
      || action.type === "PAINT_TILES" || action.type === "EDIT_SURFACE_FEATURE") {
      const event = constructionMilestone(previous.course, next.course, openingPeak.current);
      if (event) {
        openingPeak.current = event.highWater;
        const count = event.milestone;
        if (count) {
          // A fairway stroke can finish a different hole than the selected one.
          const prior = scoreCourseHoles(previous.course, "overview").holes;
          const newlyPlayable = scoreCourseHoles(next.course, "overview").holes.findIndex(
            (hole, i) => hole.isComplete && hole.isValid && !prior[i]?.isValid);
          setOpenedHole(newlyPlayable >= 0 ? newlyPlayable : undefined);
          setTutorialMilestoneQueue([count]);
        }
      }
    }
    if (next.course !== previous.course) {
      placementReceipt.current = committedPlacement(previous, next, action, performance.now());
    }
    if (action.type === "NEW_GAME" || action.type === "LOAD_GAME") {
      setSiteToReview(null);
      setTeeReview(null);
      setGroundSelection(null);
      editorHistoryRef.current = emptyEditorEditHistory();
      setPathWidthDraft(null);
      setSelectedSurfaceFeatureId(null);
      // Reset the controller selection even if the incoming course reuses IDs.
      setTerrainTool("curve");
    }
    else editorHistoryRef.current = recordEditorEdit(editorHistoryRef.current, previous, next, capitalRef.current, action);
    if (action.type !== "NEW_GAME" && action.type !== "LOAD_GAME" && !action.type.startsWith("SET_")) markDirty();
  }, [gameSession, markDirty]);

  const [last, setLast] = useState<WeekResult | undefined>(undefined);
  const [history, setHistory] = useState<WeekResult[]>([]);
  const historyRef = useRef(history);

  useEffect(() => {
    historyRef.current = history;
    recordsRef.current = records;
  }, [history, records]);

  const [editorMode, setEditorMode] = useState<EditorMode>("PAINT");
  const [terrainTool, setTerrainTool] = useState<TerrainAuthoringTool>("curve");
  const [terrainBrushWidth, setTerrainBrushWidth] = useState(1);
  const [fullPaintQuote, setFullPaintQuote] = useState(false);
  const [selectedSurfaceFeatureId, setSelectedSurfaceFeatureId] = useState<string | null>(null);
  const [pathWidthDraft, setPathWidthDraft] = useState<number | null>(null);
  const [reviewedVisits, setReviewedVisits] = useState<WeekCloseHoleReview | null>(null);
  const [activeHoleIndex, setActiveHoleIndex] = useState(0); // 0..8
  const [selectedTeeSet, setSelectedTeeSet] = useState<TeeSet>("member");
  const [wizardStep, setWizardStepState] = useState<WizardStep>("TEE");
  const [draftTee, setDraftTeeState] = useState<Point | null>(null);
  const [draftGreen, setDraftGreenState] = useState<Point | null>(null);
  // Native canvas pointer events can deliver tee and green clicks within one
  // React render. Keep the interaction state synchronously current so the
  // second click cannot observe the stale TEE step and overwrite the first.
  const wizardStepRef = useRef<WizardStep>("TEE");
  const draftTeeRef = useRef<Point | null>(null);
  const draftGreenRef = useRef<Point | null>(null);
  const setWizardStep = (next: WizardStep) => {
    wizardStepRef.current = next;
    setWizardStepState(next);
  };
  const setDraftTee = (next: Point | null) => {
    draftTeeRef.current = next;
    setDraftTeeState(next);
  };
  const setDraftGreen = (next: Point | null) => {
    draftGreenRef.current = next;
    setDraftGreenState(next);
  };
  const [setupPlacement, setSetupPlacement] = useState<{ kind: "tee"; key: TeeSet } | { kind: "pin"; key: PinRotation } | null>(null);
  const [teeSetupPrompt, setTeeSetupPrompt] = useState<{ holeIndex: number } | null>(null);
  const [pendingTeePlacement, setPendingTeePlacement] = useState<{ holeIndex: number; teeSet: TeeSet; point: Point; netCost: number } | null>(null);
  const [obstacleType, setObstacleType] = useState<ObstacleType>("tree");
  const [selectedPlantId, setSelectedPlantId] = useState<PlantId | null>(null);
  const [selectedDesignItemId, setSelectedDesignItemId] = useState(
    "terrain:fairway",
  );
  const [sculptBrush, setSculptBrush] = useState<SculptBrush>("raise");
  const [sculptRadius, setSculptRadius] = useState<SculptRadius>(1);
  const [fineGreenBrush, setFineGreenBrush] = useState<FineGreenBrush>("raise");
  const [fineGreenRadius, setFineGreenRadius] = useState<FineGreenRadius>(1);
  const [groundSelection, setGroundSelection] = useState<(GroundSelection & { resumeSpeed?: SpeedName }) | null>(null);
  const [teeReview, setTeeReview] = useState<TeeGroundReview | null>(null);
  const [siteToReview, setSiteToReview] = useState<Point | null>(null);
  const [buildingType, setBuildingType] = useState<ConcessionType>("snack_bar");
  const [decorationKind, setDecorationKind] = useState<DecorationKind>("bench");
  const [decorationRotation, setDecorationRotation] = useState<DecorationRotation>(0);
  const [decorationSpan, setDecorationSpan] = useState(3);
  const [decorationAction, setDecorationAction] = useState<"place" | "rotate" | "remove">("place");
  const zk470LastPointerCellRef = useRef<Point | null>(null);

  const activateTerrainEditing = useCallback((
    tool: TerrainAuthoringTool = terrainTool,
    terrain: Terrain = selected,
  ) => {
    setTerrainTool(tool);
    setPathWidthDraft(null);
    setSelected(terrain);
    setSelectedPlantId(null);
    setSelectedDesignItemId(`terrain:${terrain}`);
    setEditorMode("PAINT");
    setPaintFeedback(null);
  }, [selected, terrainTool]);

  const activateDecorationEditing = useCallback((
    nextDecorationKind: DecorationKind,
    requestedPlantId: PlantId | null,
    requestedItemId?: string,
  ) => {
    const requestedPlant = requestedPlantId
      ? plantDefinition(requestedPlantId)
      : null;
    const plantId = requestedPlant?.semantics.kind === "decoration"
        && requestedPlant.semantics.decorationKind === nextDecorationKind
      ? requestedPlantId
      : null;
    const maxSpan = decorationSpec(nextDecorationKind).maxSpan;
    setDecorationKind(nextDecorationKind);
    setSelectedPlantId(plantId);
    setSelectedDesignItemId(
      requestedItemId
        ?? (plantId ? `plant:${plantId}` : `decor:${nextDecorationKind}`),
    );
    if (maxSpan) {
      setDecorationSpan((current) =>
        Math.max(1, Math.min(maxSpan, Math.floor(current))));
    }
    setDecorationAction("place");
    setEditorMode("DECOR");
    setPaintFeedback(null);
  }, []);

  const publicWeekReviewRef = useRef<PublicWeekReview | null>(null);
  const [watchGroup, setWatchGroup] = useState<{ week: number; target?: WeekCloseHoleReview } | null>(null);
  const [pendingWeekReport, setPendingWeekReportState] = useState<{
    week: number;
    result: WeekResult;
    resumeSpeed: SpeedName;
    holeReview?: WeekCloseHoleReview;
  } | null>(null);
  const pendingWeekReportRef = useRef<typeof pendingWeekReport>(null);
  const setPendingWeekReport = useCallback((report: typeof pendingWeekReport) => {
    pendingWeekReportRef.current = report;
    setPendingWeekReportState(report);
  }, []);
  const trainingCommandRef = useRef<{ advancing: boolean; autosaveDue: boolean } | null>(null);

  // Hover state moved to refs in canvas component to avoid React re-renders

  type PaintNotice = { notice: "terrainEdit.undone" | "terrainEdit.redone" | "save.loaded" };
  const [paintFeedback, setPaintFeedback] = useState<string | PaintNotice | null>(null);
  const paintError = typeof paintFeedback === "string" ? paintFeedback : null;
  const paintNotice = paintFeedback && typeof paintFeedback === "object" ? t(paintFeedback.notice) : null;
  const activateObstacleEditing = useMemo(() => createObstacleEditingAction({
    theme: course.theme,
    obstacleType,
    selectedPlantId,
    setObstacleType,
    setSelectedPlantId,
    setSelectedDesignItemId,
    setEditorMode,
    setPaintError: setPaintFeedback,
  }), [course.theme, obstacleType, selectedPlantId]);

  const undoTerrainEdit = useCallback(() => {
    setPathWidthDraft(null);
    const current = gameSession.getState();
    const result = undoEditorEdit(editorHistoryRef.current, current, capital);
    if (!result) return;
    placementReceipt.current = null;
    editorHistoryRef.current = result.history;
    gameSession.update((state) => ({
      ...state,
      course: result.snapshot.course,
      world: result.snapshot.world,
      terrainVersion: state.terrainVersion + 1,
      obstaclesVersion: state.obstaclesVersion + 1,
      markersVersion: state.markersVersion + 1,
      economyVersion: state.economyVersion + 1,
    }));
    if (editorMode === "HOLE_WIZARD") {
      const restored = result.snapshot.course.holes[activeHoleIndex];
      setWizardStep(restored?.tee ? restored.green ? "CONFIRM" : "GREEN" : "TEE");
      setDraftTee(restored?.tee ?? null);
      setDraftGreen(restored?.green ?? null);
    }
    setCapital(result.snapshot.capital);
    setPaintFeedback({ notice: "terrainEdit.undone" });
    markDirty();
  }, [activeHoleIndex, capital, editorMode, gameSession, markDirty]);

  const redoTerrainEdit = useCallback(() => {
    setPathWidthDraft(null);
    const current = gameSession.getState();
    const result = redoEditorEdit(editorHistoryRef.current, current, capital);
    if (!result) return;
    placementReceipt.current = null;
    editorHistoryRef.current = result.history;
    gameSession.update((state) => ({
      ...state,
      course: result.snapshot.course,
      world: result.snapshot.world,
      terrainVersion: state.terrainVersion + 1,
      obstaclesVersion: state.obstaclesVersion + 1,
      markersVersion: state.markersVersion + 1,
      economyVersion: state.economyVersion + 1,
    }));
    if (editorMode === "HOLE_WIZARD") {
      const restored = result.snapshot.course.holes[activeHoleIndex];
      setWizardStep(restored?.tee ? restored.green ? "CONFIRM" : "GREEN" : "TEE");
      setDraftTee(restored?.tee ?? null);
      setDraftGreen(restored?.green ?? null);
    }
    setCapital(result.snapshot.capital);
    setPaintFeedback({ notice: "terrainEdit.redone" });
    markDirty();
  }, [activeHoleIndex, capital, editorMode, gameSession, markDirty]);

  const [holeEditMode, setHoleEditMode] = useState<ViewMode>("global"); // "global" or "hole"
  const [saveModalCanSave, setSaveModalCanSave] = useState(false);
  const payloadSequenceRef = useRef(0);
  const [showObstacles, setShowObstacles] = useState(true);
  const [viewMode, setViewMode] = useState<"COZY" | "ARCHITECT">(() => appProfile.graphics.gridOverlays ? "ARCHITECT" : "COZY");
  const [holeEditCamera, setHoleEditCamera] = useState<CameraState | null>(null);
  const reviewHole = course.holes[activeHoleIndex];
  const reviewPinFallback = reviewHole ? dailyPinFallbacks([reviewHole], course.activePinRotation ?? "A")[0] : undefined;
  const reviewPin = reviewHole ? getPinPosition(reviewHole, reviewPinFallback?.pinRotation ?? course.activePinRotation ?? "A") : null;
  const treeReviewContext = `${screen}:${holeEditMode}:${world.runSeed}:${activeHoleIndex}:${reviewHole?.id}:${course.activePinRotation}:${reviewPin?.x},${reviewPin?.y}`;
  const [treeReviewFocus, setTreeReviewFocus] = useState<{ context: string; preview: Point | null; focused: Point | null; selected: Point | null }>(() => ({ context: treeReviewContext, preview: null, focused: null, selected: null }));
  const selectedReviewTree = resolveGreenTreeHighlight(course, reviewPin, treeReviewFocus.selected);
  const previewReviewTree = resolveGreenTreeHighlight(course, reviewPin, treeReviewFocus.preview);
  const focusedReviewTree = resolveGreenTreeHighlight(course, reviewPin, treeReviewFocus.focused);
  // Reset on context changes or removal so returning to a hole or undoing a
  // removal cannot resurrect an old marker. This is presentation state only.
  if (treeReviewFocus.context !== treeReviewContext
    || (treeReviewFocus.selected && !selectedReviewTree)
    || (treeReviewFocus.preview && !previewReviewTree)
    || (treeReviewFocus.focused && !focusedReviewTree)) {
    const sameContext = treeReviewFocus.context === treeReviewContext;
    setTreeReviewFocus({ context: treeReviewContext, selected: sameContext ? selectedReviewTree : null, preview: sameContext ? previewReviewTree : null, focused: sameContext ? focusedReviewTree : null });
  }
  const highlightedReviewTree = screen === "game" && holeEditMode === "hole" && treeReviewFocus.context === treeReviewContext
    ? previewReviewTree ?? focusedReviewTree ?? selectedReviewTree : null;
  const clearReviewTree = () => setTreeReviewFocus({ context: treeReviewContext, preview: null, focused: null, selected: null });
  const [designDockCollapseSignal, setDesignDockCollapseSignal] = useState(0);
  const [minimapViewport] = useState(createMinimapViewport);
  const [flagPosition] = useState(createFlagPosition);
  const [dismissedFlag, setDismissedFlag] = useState<string | null>(null);
  const savedCameraRef = useRef<SavedCourseCamera | undefined>(undefined);
  const cameraSnapshotRef = useRef<(() => SavedCourseCamera | undefined) | null>(null);
  const readSaveCamera = useCallback(() => cameraSnapshotRef.current?.() ?? savedCameraRef.current, []);
  const [restoredCamera, setRestoredCamera] = useState<SavedCourseCamera | null>(null);
  const handleViewportChange = useCallback((view: IsoCameraSnapshot) => {
    if (view.viewport) savedCameraRef.current = { center: { ...view.center }, zoom: view.zoom, rotation: view.rotation, viewport: { ...view.viewport } };
    minimapViewport.publish(view);
    updateBugDiagnosticCamera(diagnosticCamera(view));
  }, [minimapViewport]);
  const [minimapJump, setMinimapJump] = useState<{ center: Point; nonce: number; endpoints?: Point[]; practice?: boolean } | null>(null);
  const [m52ReferenceCamera, setM52ReferenceCamera] = useState<BiomeCameraBookmark | null>(null);
  const [audioCameraCenter, setAudioCameraCenter] = useState<Point>(() => ({ x: course.width / 2, y: course.height / 2 }));
  const handleAudioCameraCenter = useCallback((center: Point) => {
    setAudioCameraCenter((previous) => previous.x === center.x && previous.y === center.y ? previous : center);
  }, []);
  const audioCameraCenterRef = useRef(audioCameraCenter);
  const holeEditCameraManualRef = useRef(false); // Track if camera was manually set
  const [showFixOverlay, setShowFixOverlay] = useState(false);
  const [animationsEnabled, setAnimationsEnabled] = useState(() => appProfile.graphics.animations);
  const [flyoverNonce, setFlyoverNonce] = useState(0);
  const soundEnabled = !appProfile.audio.masterMuted && appProfile.audio.masterVolume > 0 && appProfile.audio.sfxVolume > 0;
  const [safeMode, setSafeMode] = useState(false);
  const effectiveAnimations = animationsEnabled && !appProfile.accessibility.reducedMotion && !safeMode;
  const startupGraphicsQuality = useMemo(() => resolveGraphicsQuality("auto", {
    hardwareConcurrency: navigator.hardwareConcurrency || 4,
    deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
    devicePixelRatio: window.devicePixelRatio || 1,
  }), []);
  const [autoGraphicsQuality, setAutoGraphicsQuality] = useState<ResolvedGraphicsQuality>(
    startupGraphicsQuality,
  );
  const adaptiveGraphicsRef = useRef(
    new AdaptiveGraphicsQualityController(startupGraphicsQuality),
  );
  useEffect(() => {
    if (fixtureGraphicsQuality || appProfile.graphics.quality !== "auto") return;
    adaptiveGraphicsRef.current.reset(startupGraphicsQuality);
    setAutoGraphicsQuality(startupGraphicsQuality);
  }, [appProfile.graphics.quality, fixtureGraphicsQuality, startupGraphicsQuality]);
  const resolvedGraphicsQuality: ResolvedGraphicsQuality = fixtureGraphicsQualityOverride
    ?? fixtureGraphicsQuality
    ?? (safeMode
      ? "low"
      : appProfile.graphics.quality === "auto"
        ? autoGraphicsQuality
        : appProfile.graphics.quality);
  const effectiveResolutionScale = appProfile.graphics.resolutionScale *
    qualityResolutionMultiplier(resolvedGraphicsQuality);
  const [showShotPlan, setShowShotPlan] = useState(true);
  const [peakCash, setPeakCash] = useState(DEFAULT_STATE.world.cash);

  function handleProfileChange(next: AppProfile) {
    saveAppProfile(next);
    setAppProfile(next);
    if (next.graphics.gridOverlays !== appProfile.graphics.gridOverlays) {
      setViewMode(next.graphics.gridOverlays ? "ARCHITECT" : "COZY");
    }
  }

  function setDesignGrid(next: "COZY" | "ARCHITECT") {
    setViewMode(next);
    handleProfileChange({ ...appProfile, graphics: { ...appProfile.graphics, gridOverlays: next === "ARCHITECT" } });
  }
  const [peakRep, setPeakRep] = useState(DEFAULT_STATE.world.reputation);
  const [showBridgePrompt, setShowBridgePrompt] = useState(false);
  const [prevDistress, setPrevDistress] = useState(0);
  const [legacy, setLegacy] = useState(() => loadLegacy());
  const legacyAwardedRef = useRef(false);
  const [prevOutcome, setPrevOutcome] = useState<RunOutcome>("OPEN");
  const [showVictory, setShowVictory] = useState(false);
  const scenarioRecordedRef = useRef(false);
  const [golfopediaEntry, setGolfopediaEntry] = useState<string | null | undefined>(undefined);
  const [tutorialProgress, setTutorialProgress] = useState<TutorialProgress | null>(() => loadTutorialProgress());
  const [tutorialPreviewRecovery, setTutorialPreviewRecovery] = useState<{ previous: TutorialProgress; next: TutorialProgress } | null>(null);
  const activeTutorial = tutorialProgress?.active === true ? tutorialProgress : null;
  const [openingPlaybackUi, setOpeningPlaybackUi] = useState<{ phase: number; running: boolean; speed: 0.5 | 1 | 2; following: boolean }>({ phase: 0, running: false, speed: 1, following: false });
  const openingAutoplayRef = useRef(false);
  const openingFrameTime = useRef<number | null>(null);
  const openingReadOnly = (activeTutorial?.profile === "classic" && ["observe-play", "review-reaction"].includes(activeTutorial.stage))
    || (!!activeTutorial?.opening && ["invite-group", "observe-play", "review-reaction", "creative-reward", "retest-play", "compare-preview"].includes(activeTutorial.stage));
  const openingEvidence = useMemo(() => {
    if (!activeTutorial?.opening || !["observe-play", "retest-play"].includes(activeTutorial.stage)) return null;
    return activeTutorial.stage === "retest-play" ? activeTutorial.opening.candidate : activeTutorial.receipts.preview.evidence;
  }, [activeTutorial]);
  const openingBaseline = activeTutorial?.receipts.preview.evidence;
  const openingComparisonEvidence = activeTutorial?.stage === "compare-preview" ? activeTutorial.opening?.candidate : openingBaseline;
  const openingFingerprint = useMemo(() => openingComparisonEvidence && openingComparisonEvidence.runSeed === (world.runSeed >>> 0)
    ? currentOpeningFingerprint(course, openingComparisonEvidence) : null, [course, openingComparisonEvidence, world.runSeed]);
  // Manual reduced-motion steps describe the finished shot. Keep the ball,
  // camera target and next-lie marker on the same static evidence.
  const openingPhase = appProfile.accessibility.reducedMotion ? 1 : openingPlaybackUi.phase;
  const openingTurns = useMemo(() => routedOpeningShots(openingEvidence, course), [openingEvidence, course]);
  const openingMarker = useMemo(() => projectOpeningTurn(openingEvidence, openingTurns, activeTutorial?.opening?.cursor ?? 0, openingPhase),
    [activeTutorial?.opening?.cursor, openingEvidence, openingTurns, openingPhase]);
  const openingWatch = useMemo(() => {
    if (!openingEvidence) return null;
    const hole = course.holes[openingEvidence.holeIndex];
    if (!hole?.tee || !hole.green) return null;
    return {
      id: openingEvidence.id,
      points: [hole.tee, hole.green, ...openingShots(openingEvidence).flatMap(({ shot }) => [shot.from, shot.landing, shot.rest])],
    };
  }, [course.holes, openingEvidence]);
  const openingTargets = useMemo(() => activeTutorial?.opening && ["review-reaction", "creative-reward", "improve-hole"].includes(activeTutorial.stage)
    ? openingTargetTiles(course, activeTutorial.opening) : [], [activeTutorial, course]);
  const openingPlaybackKey = `${activeTutorial?.stage ?? "none"}:${openingEvidence?.id ?? "none"}`;
  useEffect(() => {
    // Only an explicit Watch or retest starts motion. Resume a saved visit paused.
    const running = openingAutoplayRef.current && !!openingEvidence && !appProfile.accessibility.reducedMotion;
    openingAutoplayRef.current = false;
    openingFrameTime.current = null;
    setOpeningPlaybackUi((current) => ({ ...current, phase: 0, running, following: false }));
  }, [appProfile.accessibility.reducedMotion, openingPlaybackKey, openingEvidence]);
  useEffect(() => {
    if (!activeTutorial?.opening || !openingEvidence || !openingPlaybackUi.running || appProfile.accessibility.reducedMotion) {
      openingFrameTime.current = null;
      return;
    }
    const shots = openingTurns;
    const total = shots.length;
    if (activeTutorial.opening.cursor >= total) {
      setOpeningPlaybackUi((current) => ({ ...current, running: false, phase: 1 }));
      return;
    }
    // Never advance the receipt inside another state updater. React may
    // evaluate an updater more than once, which used to skip every other shot.
    const cursor = activeTutorial.opening.cursor;
    const resetFrameTime = () => {
      openingFrameTime.current = document.visibilityState === "visible" ? performance.now() : null;
    };
    if (openingFrameTime.current === null) resetFrameTime();
    let timer: number;
    const tick = (now: number) => {
      const elapsed = now - (openingFrameTime.current ?? now);
      if (document.visibilityState !== "visible") {
        openingFrameTime.current = null;
        timer = window.requestAnimationFrame(tick);
        return;
      }
      // A queued callback can carry an earlier frame timestamp. Requeue
      // explicitly until a new frame is due, including after pause/resume.
      openingFrameTime.current ??= now;
      if (elapsed < 1000 / 30) {
        timer = window.requestAnimationFrame(tick);
        return;
      }
      openingFrameTime.current = now;
      const phase = advanceOpeningPlaybackPhase(shots, cursor, openingPlaybackUi.phase, elapsed, openingPlaybackUi.speed);
      const finished = phase >= 1;
      if (finished) {
        setTutorialProgress((progress) => progress?.active && progress.opening
          && progress.opening.cursor === cursor && progress.stage === activeTutorial.stage
          ? { ...progress, opening: { ...progress.opening, cursor: Math.min(total, cursor + 1) } }
          : progress);
      }
      const nextPhase = finished ? 0 : phase;
      setOpeningPlaybackUi((current) => current.running ? { ...current, phase: nextPhase } : current);
    };
    document.addEventListener("visibilitychange", resetFrameTime);
    timer = window.requestAnimationFrame(tick);
    return () => {
      document.removeEventListener("visibilitychange", resetFrameTime);
      window.cancelAnimationFrame(timer);
    };
  }, [activeTutorial?.opening, activeTutorial?.stage, appProfile.accessibility.reducedMotion, openingEvidence, openingTurns, openingPlaybackUi.running, openingPlaybackUi.speed, openingPlaybackUi.phase]);
  // The same persisted row-major ids drive the gold outlines and the terrain
  // transaction. A gesture may pass over other tiles, but private-preview
  // widening can only alter this bounded, evidence-backed set.
  const openingPaintTargetIds = useMemo(() => (
    activeTutorial?.opening && activeTutorial.stage === "improve-hole"
      ? new Set(activeTutorial.opening.targetCells)
      : null
  ), [activeTutorial]);
  const [tutorialSaveStatus, setTutorialSaveStatus] = useState<"saving" | "saved">("saving");
  const [frontNineAcknowledged, setFrontNineAcknowledged] = useState(false);
  const tutorialSaveSequenceRef = useRef(0);
  const [showTutorialOffer, setShowTutorialOffer] = useState(false);
  const [advisorMessage, setAdvisorMessage] = useState<AdvisorMessage | null>(null);
  const [advisorWake, setAdvisorWake] = useState(0);
  const seenAdvisorMessagesRef = useRef<Set<string> | null>(null);
  if (seenAdvisorMessagesRef.current === null) {
    seenAdvisorMessagesRef.current = new Set(appProfile.advisorSeen);
  }
  const seenAdvisorMessages = seenAdvisorMessagesRef.current;
  const advisorCooldownUntilRef = useRef(0);
  const [a11yMessage, setA11yMessage] = useState("");
  const [quickSaveAnnouncement, setQuickSaveAnnouncement] = useState<{ sequence: number; message: string } | null>(null);
  const [lastQuickSaveAnnouncementSequence, setLastQuickSaveAnnouncementSequence] = useState<number | null>(null);
  const quickSaveAnnouncementSequenceRef = useRef(0);
  const quickSaveAnnouncementPublishTimeoutRef = useRef<number | null>(null);
  const quickSaveAnnouncementClearTimeoutRef = useRef<number | null>(null);
  const perfFixtureLoadedRef = useRef(false);
  const stabilityFixtureRef = useRef<{ id: string; theme: string; width: number; height: number; holes: number } | null>(null);
  const audio = useAudio();
  const [showRetention, setShowRetention] = useState(false);
  const [showTournaments, setShowTournaments] = useState(false);
  const [showLandOffice, setShowLandOffice] = useState(false);
  const [showCourseManager, setShowCourseManager] = useState(false);
  const [showPropertyManagement, setShowPropertyManagement] = useState(false);
  const [showContextualInspector, setShowContextualInspector] = useState(false);
  const [propertyReferenceRevision, setPropertyReferenceRevision] = useState(0);
  const hasResidentialProperty = course.property?.assets.some((asset) => asset.kind === "houses" || asset.kind === "condos") ?? false;
  useEffect(() => {
    let canceled = false;
    if (!hasResidentialProperty) return;
    void import("./game/architecture/referencePlan").then(({ architectureReferencePlans }) => {
      for (const teeSet of TEE_SETS) architectureReferencePlans(course, teeSet, course.activePinRotation ?? "A");
      if (!canceled) setPropertyReferenceRevision((value) => value + 1);
    }).catch(() => undefined);
    return () => { canceled = true; };
    // Property-only root updates retain the same geometry and reference plans.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.activePinRotation, course.buildings, course.elevations, course.holes, course.obstacles, course.tiles, course.yardsPerTile, hasResidentialProperty]);
  const inspectorPropertySummary = useMemo(() => {
    void propertyReferenceRevision;
    return propertySummary(course, world);
  }, [course, propertyReferenceRevision, world]);
  const architectureReport = useMemo(() => showCourseManager ? analyzeArchitecture(activeOperatingCourse) : null, [activeOperatingCourse, showCourseManager]);
  const [showArchitectureReview, setShowArchitectureReview] = useState(false);
  const [architectureFilters, setArchitectureFilters] = useState(() => defaultArchitectureFilters(course));
  const jumpToArchitectureHole = useCallback((point: Point, holeId?: string) => {
    if (holeId) {
      const index = course.holes.findIndex((hole) => hole.id === holeId);
      if (index >= 0) {
        setActiveHoleIndex(index);
        setHoleEditMode("hole");
      }
      setArchitectureFilters(current => current.holeId === holeId ? current : { ...current, holeId });
    }
    setMinimapJump((current) => ({ center: point, nonce: (current?.nonce ?? 0) + 1 }));
  }, [course.holes]);
  const getArchitectureReviewBase = useMemo(() => {
    let review: ArchitectureReviewData | undefined;
    return () => (review ??= buildArchitectureReview(course, world, architectureFilters));
  }, [architectureFilters, course, world]);
  const [architectureGreenStrategy, setArchitectureGreenStrategy] = useState<GreenStrategyHeatmap | null>(null);
  const [architectureReferenceReview, setArchitectureReferenceReview] = useState<{ base: ArchitectureReviewData; review: ArchitectureReviewData } | null>(null);
  const getArchitectureReview = useMemo(() => {
    let review: ArchitectureReviewData | undefined;
    return () => {
      const base = getArchitectureReviewBase();
      return (review ??= withGreenStrategyHeatmap(architectureReferenceReview?.base === base ? architectureReferenceReview.review : base, architectureGreenStrategy));
    };
  }, [architectureGreenStrategy, architectureReferenceReview, getArchitectureReviewBase]);
  const architectureReview = showArchitectureReview ? getArchitectureReview() : null;
  const greenReviewBase = architectureFilters.kind.startsWith("green-") ? getArchitectureReviewBase() : null;
  const greenEvidence = greenReviewBase?.evidence;
  const greenGeometryVersion = greenReviewBase?.currentGeometryVersion;
  const referenceReviewBase = architectureFilters.kind === "reference" ? getArchitectureReviewBase() : null;
  useEffect(() => {
    let canceled = false;
    if (greenEvidence === undefined || greenGeometryVersion === undefined) {
      setArchitectureGreenStrategy(null);
      return () => { canceled = true; };
    }
    setArchitectureGreenStrategy(null);
    void import("./game/architecture/greenStrategyHeatmap").then((module) => {
      const result = module.buildGreenStrategyHeatmapForReview({
        course,
        filters: architectureFilters,
        evidence: greenEvidence,
        currentGeometryVersion: greenGeometryVersion,
      });
      if (!canceled) setArchitectureGreenStrategy(result);
    }).catch(() => {
      if (!canceled) setArchitectureGreenStrategy(null);
    });
    return () => { canceled = true; };
  }, [architectureFilters, course, greenEvidence, greenGeometryVersion]);
  useEffect(() => {
    let canceled = false;
    if (!referenceReviewBase) {
      setArchitectureReferenceReview(null);
      return () => { canceled = true; };
    }
    setArchitectureReferenceReview(null);
    void import("./game/architecture/referencePlan").then((module) => {
      const selected = courseForLayout(course, architectureFilters.courseId);
      const teeSet = architectureFilters.teeSet === "all" ? "member" : architectureFilters.teeSet;
      const pinRotation = architectureFilters.pinRotation === "all" ? "A" : architectureFilters.pinRotation;
      const plans = module.architectureReferenceReview(selected, teeSet, pinRotation);
      const review = module.withArchitectureReferencePlans(referenceReviewBase, plans, selected);
      if (!canceled) setArchitectureReferenceReview({ base: referenceReviewBase, review });
    }).catch(() => {
      if (!canceled) setArchitectureReferenceReview(null);
    });
    return () => { canceled = true; };
  }, [architectureFilters, course, referenceReviewBase]);
  useEffect(() => {
    if (normalizeCourseLayouts(course).layouts!.some((layout) => layout.id === architectureFilters.courseId)) return;
    setArchitectureFilters(defaultArchitectureFilters(course));
  }, [architectureFilters.courseId, course]);
  const [openRecordBook, setOpenRecordBook] = useState(false);
  const [showLivingClub, setShowLivingClub] = useState(false);
  const [showSeasonsLegacy, setShowSeasonsLegacy] = useState(false);
  const [showCampaign, setShowCampaign] = useState(false);
  const [showContentLibrary, setShowContentLibrary] = useState(false);
  const contentTestSnapshotRef = useRef<GameState | null>(null);
  const [workspace, setWorkspaceState] = useState<WorkspaceId>(() => {
    const candidate = new URLSearchParams(window.location.search).get("workspace");
    return candidate === "operate" || candidate === "legacy" ? candidate : "design";
  });

  const [selectedParcelId, setSelectedParcelId] = useState<string | null>(null);
  const [showProgression, setShowProgression] = useState(false);
  const [showPlayerPro, setShowPlayerPro] = useState(false);
  const [playerShotAim, setPlayerShotAim] = useState<PlayerProPoint | null>(null);
  const [playerShotPreview, setPlayerShotPreview] = useState<PlayerShotPreview | null>(null);
  const [receivePlayerShotPreview] = useState(() => createPlayerShotPreviewReceiver(setPlayerShotPreview));
  const practiceFromReview = useRef(false);
  const playerRoundResumeSpeedRef = useRef<SpeedName>("1x");
  const storyResumeSpeedRef = useRef<SpeedName>("1x");
  const majorStoryPausedRef = useRef(false);
  const campaignResumeSpeedRef = useRef<SpeedName>("1x");
  const campaignPausedRef = useRef(false);
  const [showLiveOverview, setShowLiveOverview] = useState(false);
  const hudManagementFocusNonceRef = useRef(0);
  const [hudManagementFocus, setHudManagementFocus] = useState<{ target: "pricing" | "maintenance" | "financing"; nonce: number } | undefined>();
  const operationsFocusNonceRef = useRef(0);
  const liveOverviewInstanceRef = useRef(0);
  const seasonsLegacyInstanceRef = useRef(0);
  const [operationsFocus, setOperationsFocus] = useState<{ system: AdvancedSystemId; nonce: number } | undefined>();
  const consumeOperationsFocus = useCallback((nonce: number) => {
    setOperationsFocus((current) => current?.nonce === nonce ? undefined : current);
  }, []);
  const setPuttCloseUp = useCallback((puttCloseUp: boolean) => {
    updateProfileTab("gameplay", { puttCloseUp });
  }, []);
  const cancelPuttCloseUp = useCallback(() => setPuttCloseUp(false), [setPuttCloseUp]);
  const [followSelected, setFollowSelected] = useState(false);
  const [firstWatch, setFirstWatch] = useState<"offer" | "waiting" | "watching" | "dismissed">("offer");
  const beforeWatchSpeed = useRef<SpeedName | null>(null);
  const [achievementQueue, setAchievementQueue] = useState<AchievementDefinition[]>([]);
  const [photoMode, setPhotoMode] = useState(false);
  const [photoGolfers, setPhotoGolfers] = useState(true);
  const [photoMarkers, setPhotoMarkers] = useState(false);

  const selectWorkspace = useCallback((next: WorkspaceId) => {
    setWorkspaceState(next);
    const url = new URL(window.location.href);
    url.searchParams.set("workspace", next);
    window.history.replaceState(window.history.state, "", url);
  }, []);

  const runWorkspaceAction = (action: WorkspaceActionId) => {
    if (action === "architecture") setShowArchitectureReview((open) => !open);
    if (action === "courses") setShowCourseManager((open) => !open);
    if (action === "land") {
      setShowLandOffice((open) => !open);
      setSelectedParcelId((current) => current ?? course.estate?.starterParcelId ?? null);
    }
    if (action === "player") {
      if (!showPlayerPro) audioManager.prepareMusicContext("play");
      setShowPlayerPro((open) => !open);
    }
    if (action === "tournaments") setShowTournaments((open) => !open);
    if (action === "property") setShowPropertyManagement((open) => !open);
    if (action === "people") setShowLivingClub(true);
    if (action === "seasons") setShowSeasonsLegacy((open) => !open);
    if (action === "campaign") setShowCampaign((open) => !open);
    if (action === "progression") setShowProgression((open) => !open);
    if (action === "records") setShowRetention(true);
    if (action === "content") setShowContentLibrary((open) => !open);
    if (action === "photo") enterPhotoMode(false);
  };

  const navigateSimulationSystem = useCallback((system: AdvancedSystemId) => {
    operationsFocusNonceRef.current += 1;
    setOperationsFocus({ system, nonce: operationsFocusNonceRef.current });
    selectWorkspace("operate");
    if (system === "localized-turf" || system === "irrigation" || system === "drainage") {
      seasonsLegacyInstanceRef.current = operationsFocusNonceRef.current;
      setShowSeasonsLegacy(true);
      return;
    }
    setShowSeasonsLegacy(false);
    if (system === "maintenance" || system === "financing") {
      setHoleEditMode("global");
      hudManagementFocusNonceRef.current += 1;
      setHudManagementFocus({ target: system, nonce: hudManagementFocusNonceRef.current });
      return;
    }
    if (system === "staffing" || system === "pace" || system === "mobility") {
      liveOverviewInstanceRef.current = operationsFocusNonceRef.current;
      setShowLiveOverview(true);
      return;
    }
    if (system === "tournaments") {
      setShowTournaments(true);
      return;
    }
    setShowPropertyManagement(true);
  }, [selectWorkspace]);

  const startContentTestPlay = useCallback((testRun: { course: Course; world: World }) => {
    gameSession.update((current) => {
      if (!contentTestSnapshotRef.current) contentTestSnapshotRef.current = structuredClone(current);
      return {
        ...current,
        course: testRun.course,
        world: testRun.world,
        terrainVersion: current.terrainVersion + 1,
        markersVersion: current.markersVersion + 1,
        economyVersion: current.economyVersion + 1,
      };
    });
    setShowContentLibrary(false);
    setA11yMessage(t("content.testMode"));
  }, [gameSession, t]);

  const exitContentTestPlay = useCallback(() => {
    const snapshot = contentTestSnapshotRef.current;
    if (!snapshot) return;
    contentTestSnapshotRef.current = null;
    gameSession.replaceState(snapshot);
    setA11yMessage(t("content.testEnded"));
  }, [gameSession, t]);
  const lastCourseCardRef = useRef<Blob | null>(null);
  const pwa = usePwa();
  const playerPro = useMemo(
    () => world.playerPro ?? createDefaultPlayerPro({ seed: world.runSeed, name: world.founderName }),
    [world.founderName, world.playerPro, world.runSeed],
  );
  const [playerProSocialBuilder, setPlayerProSocialBuilder] = useState<null | typeof import("./game/playerPro/socialPresentation")["buildPlayerProSocialPresentation"]>(null);
  useEffect(() => {
    let current = true;
    void import("./game/playerPro/socialPresentation").then(({ buildPlayerProSocialPresentation }) => {
      if (current) setPlayerProSocialBuilder(() => buildPlayerProSocialPresentation);
    });
    return () => { current = false; };
  }, []);
  const playerProSocialText = useMemo(
    () => playerProSocialBuilder?.(world, playerPro) ?? null,
    [playerPro, playerProSocialBuilder, world],
  );
  const activePlayerRound = playerPro.activeRound;
  const practiceStaff = useMemo(() => activePlayerRound?.practicePartner ? normalizedStaff(world, course) : undefined,
    [activePlayerRound?.practicePartner, world, course]);
  const practicePeople = useMemo(() => practiceRegulars({ livingClub: world.livingClub, enterprise: world.enterprise }),
    [world.livingClub, world.enterprise]);
  const playerRoundLocksEditing = (!!activePlayerRound && activePlayerRound.phase !== "round_complete" && activePlayerRound.phase !== "conceded") || Boolean(playerPro.activeChallengeGroupRound);
  useEffect(() => {
    if (screen !== "game" || playerRoundLocksEditing || followSelected) return;
    if (editorMode === "HOLE_WIZARD" && holeEditMode !== "hole") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      const command = event.metaKey || event.ctrlKey;
      if (!command || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      if (event.shiftKey) redoTerrainEdit();
      else undoTerrainEdit();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editorMode, followSelected, holeEditMode, playerRoundLocksEditing, redoTerrainEdit, screen, undoTerrainEdit]);
  const selectedPlant = selectedPlantId
    ? plantDefinition(selectedPlantId)
    : undefined;
  const obstaclePlantId = obstacleType === "rock"
    ? undefined
    : selectedPlant?.semantics.kind === "obstacle"
      && selectedPlant.semantics.obstacleType === obstacleType
      ? selectedPlant.id
      : defaultObstaclePlantId(course.theme, obstacleType);
  const semanticPlantId = (
    decorationKind === "flower_bed"
    || decorationKind === "planter"
    || decorationKind === "ornamental_feature"
  )
    ? selectedPlant?.semantics.kind === "decoration"
      && selectedPlant.semantics.decorationKind === decorationKind
      ? selectedPlant.id
      : defaultDecorationPlantId(course.theme, decorationKind)
    : undefined;
  const decorationAt = (x: number, y: number) => normalizedDecoration({
    kind: decorationKind,
    x,
    y,
    rotation: decorationRotation,
    ...(semanticPlantId
      ? { plantId: semanticPlantId, origin: "player" as const }
      : {}),
    ...((decorationKind === "bridge" || decorationKind === "boardwalk") ? { span: decorationSpan } : {}),
  });
  const plantFree = (id?: PlantId) => !!id && !!globalThis.__ccRP?.eligible(playerPro, id, course.theme ?? "parkland");
  const placementTool: PlacementContext["tool"] | undefined =
    editorMode === "HOLE_WIZARD" && (wizardStep === "TEE" || wizardStep === "GREEN")
      ? { kind: "hole", index: activeHoleIndex, tee: wizardStep === "GREEN" ? draftTee : null }
    : editorMode === "OBSTACLE" ? { kind: "nature", item: { type: obstacleType, origin: "player", plantId: obstaclePlantId }, free: plantFree(obstaclePlantId) }
    : editorMode === "DECOR" && decorationAction === "place" ? { kind: "decor", item: decorationAt(0, 0), free: plantFree(semanticPlantId) }
    : editorMode === "BUILDING" ? { kind: "building", type: buildingType } : undefined;
  const moveSelection = groundSelection?.phase === "move" ? groundSelection : undefined;
  const previewTool = moveSelection ? movingTool(course, moveSelection) : groundSelection ? undefined : placementTool;
  const placement = previewTool && !openingReadOnly && !playerRoundLocksEditing && !setupPlacement && !pendingTeePlacement && !photoMode
    ? { tool: previewTool, movingFrom: moveSelection?.from, cash: world.cash, reputation: world.reputation, multiplier: costMult, priceBook: world.priceBook, seed: world.runSeed } : undefined;
  useEffect(() => {
    if (!groundSelection || followSelected) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || groundSelection.phase === "review") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setGroundSelection(null);
      setPaintFeedback(null);
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, [groundSelection, followSelected]);
  const designDockVisible = workspace === "design"
    && (editorMode === "PAINT" || editorMode === "OBSTACLE" || editorMode === "DECOR"
      || (editorMode === "HOLE_WIZARD" && !activeTutorial && !setupPlacement && !pendingTeePlacement))
    && holeEditMode !== "hole"
    && !photoMode
    && !playerRoundLocksEditing;

  useEffect(() => {
    if (world.playerPro) return;
    setWorld((current) => current.playerPro ? current : {
      ...current,
      playerPro: createDefaultPlayerPro({ seed: current.runSeed, name: current.founderName }),
    });
  }, [setWorld, world.playerPro]);

  const runPropertyCommand = useCallback((command: PropertyCommand) => {
    const current = gameSession.getState();
    const operation = { type: "PROPERTY_COMMAND" as const, command };
    const result = applyManualOperationsCommand(current.course, current.world, operation);
    if (result.ok) {
      dispatch({ type: "MANUAL_OPERATIONS_COMMAND", operation });
    }
    return result;
  }, [dispatch, gameSession]);

  const runSeasonCommand = useCallback((command: SeasonCommand) => {
    const current = gameSession.getState();
    const result = applySeasonCommand(current.course, current.world, command);
    if (!result.ok) return result;
    gameSession.update((latest) => {
      const next = latest === current ? result : applySeasonCommand(latest.course, latest.world, command);
      if (!next.ok) return latest;
      return {
        ...latest,
        course: next.course,
        world: next.world,
        terrainVersion: latest.terrainVersion + (next.course !== latest.course ? 1 : 0),
        economyVersion: latest.economyVersion + 1,
      };
    });
    markDirty();
    return result;
  }, [gameSession, markDirty]);

  const achievementContext = useCallback((nextRecords = recordsRef.current, perfectMood = false): AchievementContext => ({
    course: gameSession.getState().course,
    world: gameSession.getState().world,
    records: nextRecords,
    rating: qualifyingCourseRating(gameSession.getState().course) ?? 0,
    tutorialCompleted: loadAppProfile().tutorialCompleted,
    profitStreak: nextRecords.currentProfitStreak,
    sculpted: sculptedRef.current,
    recoveredDistress: prevDistress > 0 && gameSession.getState().world.distressWeeks === 0,
    perfectMood,
  }), [gameSession, prevDistress]);

  const checkAchievements = useCallback((nextRecords = recordsRef.current, perfectMood = false) => {
    const current = loadAppProfile();
    const evaluated = evaluateAchievements(current, achievementContext(nextRecords, perfectMood), gameSession.getState().course.name);
    if (!evaluated.earned.length) return;
    saveAppProfile(evaluated.profile);
    setAppProfile(evaluated.profile);
    setAchievementQueue((queue) => [...queue, ...evaluated.earned.filter((award) => !frontNineAcknowledged || award.id !== "front-nine")]);
    void platformServices.achievements.unlock(evaluated.earned.map((achievement) => achievement.id)).catch(() => undefined);
  }, [achievementContext, frontNineAcknowledged, gameSession]);

  useEffect(() => {
    let cancelled = false;
    void platformServices.app.safeMode().then((enabled) => {
      if (!cancelled) setSafeMode(enabled);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const presence = screen !== "game"
      ? "title"
      : activePlayerRound
        ? (activePlayerRound.tournamentId ? "tournament" : "playing")
        : world.mode === "career"
          ? "campaign"
          : workspace === "design"
            ? "designing"
            : "operating";
    void platformServices.presence.set(presence).catch(() => undefined);
  }, [activePlayerRound, screen, workspace, world.mode]);

  // Real-time "living course" simulation: golfers arrive, play, and pay live.
  const followWalking = followSelected && !photoMode && !playerRoundLocksEditing && effectiveAnimations;
  const live = useLiveSimulation({
    followSelected,
    reducedMotion: appProfile.accessibility.reducedMotion || !effectiveAnimations,
    controlledRound: playerRoundLocksEditing,
    presentationPaused: flow.paused || Boolean(pendingWeekReport),
    followWalking,
    enabled: screen === "game" && !world.isBankrupt && !activeTutorial?.opening,
    course,
    world,
    setWorld,
    setCourse,
    publicThreeHoleOperation: tutorialPublicThreeHoleOperation(tutorialProgress, appProfile.tutorialCompleted, world),
    onDayCommitted: (result, liveSnapshot, completedWeek) => {
      if (completedWeek) {
        const report: WeekResult = {
          ...completedWeek.result,
          capitalSpending: {
            spent: capital.spent,
            refunded: capital.refunded,
            net: capital.spent - capital.refunded,
            byTerrainSpent: capital.byTerrainSpent,
            byTerrainTiles: capital.byTerrainTiles,
          },
        };
        setLast(report);
        historyRef.current = [...historyRef.current, report];
        setHistory(historyRef.current);
        const nextRecords = recordWeek(recordsRef.current, {
          week: completedWeek.week,
          cash: completedWeek.cash,
          rating: qualifyingCourseRating(gameSession.getState().course) ?? 0,
          reputation: completedWeek.reputation,
          result: report,
        });
        recordsRef.current = nextRecords;
        setRecords(nextRecords);
        publishRetentionEvent({
          type: report.profit >= 0 ? "profitable-week" : "loss-week",
          category: "economy",
          severity: Math.abs(report.profit) >= 10_000 ? "notable" : "routine",
          message: t("retention.weekProfit", { week: completedWeek.week, profit: formatCurrency(report.profit) }),
          week: completedWeek.week,
          day: 6,
        });
        if (nextRecords.attendanceRecord?.week === completedWeek.week) publishRetentionEvent({ type: "attendance-record", category: "milestone", severity: "notable", message: t("retention.attendance", { rounds: report.visitors }), week: completedWeek.week, day: 6 });
        setCapital({ spent: 0, refunded: 0, byTerrainSpent: {}, byTerrainTiles: {} });
        const committed = gameSession.getState();
        const holeReview = selectWeekCloseHoleReview(publicWeekReviewRef.current, committed.course, committed.world.runSeed, completedWeek.week);
        publicWeekReviewRef.current = null;
        setPendingWeekReport({ week: completedWeek.week, result: report, resumeSpeed: completedWeek.resumeSpeed, holeReview: holeReview ?? undefined });
        checkAchievements(nextRecords);
      }
      // Rotating autosave after every committed game day (ZKU-174). The
      // setState reader snapshots post-commit state without extra renders.
      if (appProfile.gameplay.autosaveCadence === "off") return;
      if (appProfile.gameplay.autosaveCadence === "weekly" && result.dayIndex !== 6) return;
      const trainingCommand = trainingCommandRef.current;
      if (trainingCommand?.advancing) {
        // The day closed inside training; persist the clock and its paid receipt together.
        trainingCommand.autosaveDue = true;
        return;
      }
      const sequence = changeSequenceRef.current;
      void gameSession.save(autosave, { history: historyRef.current, records: recordsRef.current, live: liveSnapshot, camera: readSaveCamera(), tutorial: tutorialProgress })
        .then(() => markClean(sequence));
    },
    onRoundCompleted: (round, dayIndex) => {
      const completed = gameSession.getState();
      publicWeekReviewRef.current = recordPublicWeekReview(publicWeekReviewRef.current, completed.course, completed.world.runSeed, completed.world.week, dayIndex, round);
      const captured = recordCompletedRound(recordsRef.current, round, completed.world.week, { course: completed.course, day: dayIndex });
      recordsRef.current = captured.records;
      setRecords(captured.records);
      for (const holeIndex of captured.aceHoles) {
        const holeId = round.holeIds?.[holeIndex];
        const globalIndex = holeId ? gameSession.getState().course.holes.findIndex((hole) => hole.id === holeId) : holeIndex;
        const point = gameSession.getState().course.holes[globalIndex]?.green ?? undefined;
        publishRetentionEvent({ type: "hole-in-one", category: "play", severity: "major", message: t("retention.holeInOne", { golfer: round.golferName, hole: holeIndex + 1 }), week: gameSession.getState().world.week, day: dayIndex, golferId: round.golferId, golferName: round.golferName, holeIndex: globalIndex, holeId, courseId: round.courseId, point });
      }
      if (captured.courseRecord) {
        const lastHoleId = lastItem(round.holeIds);
        const lastHole = lastHoleId ? gameSession.getState().course.holes.find((hole) => hole.id === lastHoleId) : lastItem(gameSession.getState().course.holes);
        publishRetentionEvent({ type: "course-record", category: "play", severity: "major", message: t(captured.records.publicShot?.golferId === round.golferId
          && captured.records.publicShot.week === completed.world.week && captured.records.publicShot.day === dayIndex
          ? "publicShot.record" : "retention.courseRecord", { golfer: round.golferName, score: round.scoreToPar > 0 ? `+${round.scoreToPar}` : round.scoreToPar }), week: gameSession.getState().world.week, day: dayIndex, golferId: round.golferId, golferName: round.golferName, courseId: round.courseId, holeId: lastHoleId, point: lastHole?.green ?? undefined });
      }
      checkAchievements(captured.records, round.mood >= .99);
    },
    onCashTick: () => {
      if (soundEnabled) void audio.playSfx("cash");
    },
    onAudioEvent: (event) => {
      const point = event.kind === "shot" ? event.from : event.at;
      const volume = distanceVolume(point, audioCameraCenterRef.current);
      if (volume <= .03) return;
      if (event.kind === "shot") {
        const distance = Math.hypot(event.to.x - event.from.x, event.to.y - event.from.y);
        const name = event.shot === "putt" ? "putt" : distance > 16 ? "driver" : distance > 7 ? "iron" : "chip";
        void audio.playSfx(name, { volume });
      } else if (event.kind === "landing") {
        const hitTree = course.obstacles.some((obstacle) => obstacle.type === "tree" && Math.hypot(obstacle.x - event.at.x, obstacle.y - event.at.y) < .75);
        const name = hitTree ? "tree" : event.surface === "water" || event.surface === "wetland" ? "land-water" : event.surface === "sand" || event.surface === "waste_area" ? "land-sand" : event.surface === "green" ? "land-green" : event.surface === "fairway" || event.surface === "tee" ? "land-fairway" : "land-rough";
        void audio.playSfx(name, { volume });
      } else {
        void audio.playSfx("cup", { volume, force: true });
        if (event.scoreDelta <= 0) void audio.playSfx("crowd-cheer", { volume: volume * .7 });
        else if (event.scoreDelta >= 2) void audio.playSfx("crowd-groan", { volume: volume * .55 });
      }
    },
  });

  // Watch borrows the landscape without changing the user's workspace, tool,
  // placement draft or dock expansion. Stopping follow restores that exact UI.
  const watchLandscape = followSelected && live.selectedId != null
    && !activeTutorial && !playerRoundLocksEditing;
  const openingWatchMoving = Boolean(openingEvidence && openingPlaybackUi.following && openingPlaybackUi.running);
  const readWatchPopulation = live.readLivePopulation;
  const liveWatchId = watchLandscape && effectiveAnimations && live.speed !== "paused" ? live.selectedId : null;
  const liveWatchingShot = live.watchingShot;
  const handleGraphicsFrame = useCallback((frameMs: number) => {
    // Hard pause freezes the displayed frame. Overlay timings do not
    // represent gameplay and must not request a different atlas mid-pause.
    if (flow.paused || fixtureGraphicsQuality || appProfile.graphics.quality !== "auto") return;
    const golfer = liveWatchId != null && readWatchPopulation().golfers.find(row => row.id === liveWatchId);
    const activeVisit = Boolean(golfer && (liveWatchingShot || golfer.segKind === "flight"
      || golfer.segKind === "walk" && !golfer.heldForGroup && !golfer.bridgeWaiting));
    const decision = adaptiveGraphicsRef.current.pushFrame(frameMs, !openingWatchMoving && !activeVisit);
    if (decision.changed) setAutoGraphicsQuality(decision.quality);
  }, [appProfile.graphics.quality, fixtureGraphicsQuality, flow.paused, liveWatchId, liveWatchingShot, openingWatchMoving, readWatchPopulation]);

  useEffect(() => {
    let sequence = changeSequenceRef.current;
    return gameSession.bindPlatformQuitBoundary({
      shouldSave: () => {
        sequence = changeSequenceRef.current;
        return dirty && flow.base === "in-game";
      },
      attachments: () => ({
        history: historyRef.current,
        records: recordsRef.current,
        live: live.getSnapshot(), camera: readSaveCamera(),
        tutorial: tutorialProgress,
      }),
      persist: autosave,
      onPersisted: () => markClean(sequence),
      onError: () => {
        setA11yMessage("CourseCraft could not reach a safe save boundary; the game remains open.");
      },
    });
  }, [dirty, flow.base, gameSession, live, markClean, readSaveCamera, tutorialProgress]);
  const getLiveSnapshot = live.getSnapshot;

  useEffect(() => {
    const activeModal = flow.modal
      ?? (showArchitectureReview ? "architecture-review"
        : showCampaign ? "campaign"
        : showContentLibrary ? "content-library"
        : showCourseManager ? "course-manager"
        : showLandOffice ? "land-office"
        : showLivingClub ? "living-club"
        : showLiveOverview ? "live-overview"
        : showPlayerPro ? "player-pro"
        : showProgression ? "progression"
        : showPropertyManagement ? "property-management"
        : showRetention ? "records"
        : showSeasonsLegacy ? "seasons"
        : showTournaments ? "tournaments"
        : undefined);
    const view = minimapViewport.getSnapshot();
    updateBugDiagnosticContext({
      activeCourseId: activeLayout.id,
      day: live.status.dayIndex,
      holeIndex: activeHoleIndex,
      ...(activeModal ? { modal: activeModal } : {}),
      mode: world.mode ?? "sandbox",
      screen,
      seed: String(world.runSeed),
      tool: editorMode === "PAINT"
        ? `PAINT:${terrainTool}:${selected}`
        : editorMode === "SCULPT"
          ? `SCULPT:${fineGreenBrush}:${fineGreenRadius}`
          : editorMode,
      week: world.week,
      ...(view ? { camera: diagnosticCamera(view) } : {}),
    });
  }, [
    activeHoleIndex,
    activeLayout.id,
    editorMode,
    fineGreenBrush,
    fineGreenRadius,
    flow.modal,
    live.status.dayIndex,
    minimapViewport,
    screen,
    selected,
    showArchitectureReview,
    showCampaign,
    showContentLibrary,
    showCourseManager,
    showLandOffice,
    showLivingClub,
    showLiveOverview,
    showPlayerPro,
    showProgression,
    showPropertyManagement,
    showRetention,
    showSeasonsLegacy,
    showTournaments,
    terrainTool,
    world.mode,
    world.runSeed,
    world.week,
  ]);

  const clubStories = useMemo(() => normalizeLivingClub(world.livingClub).story.instances, [world.livingClub]);
  const pendingMajorStory = clubStories.find(instance => instance.priority === "major" && instance.status === "pending") ?? null;
  const activeCampaignScene = useMemo(() => campaignScene(world.campaign), [world.campaign]);

  useEffect(() => {
    if (!pendingMajorStory) return;
    storyResumeSpeedRef.current = live.speed;
    majorStoryPausedRef.current = true;
    live.setSpeed("paused");
    setShowLivingClub(true);
    setWorld((current) => acknowledgeStoryEvent(current, pendingMajorStory.id));
  }, [live, pendingMajorStory, setWorld]);

  useEffect(() => {
    if (activeCampaignScene) {
      if (!campaignPausedRef.current) {
        campaignResumeSpeedRef.current = live.speed;
        campaignPausedRef.current = true;
        live.setSpeed("paused");
      }
      return;
    }
    if (!campaignPausedRef.current) return;
    campaignPausedRef.current = false;
    live.setSpeed(campaignResumeSpeedRef.current);
  }, [activeCampaignScene, live]);

  const updatePlayerPro = useCallback((updater: (career: PlayerProCareer) => PlayerProCareer) => {
    setWorld((current) => {
      const career = normalizePlayerPro(current.playerPro, { seed: current.runSeed, founderName: current.founderName });
      const next = updater(career);
      return next === career ? current : { ...current, playerPro: next };
    });
  }, [setWorld]);

  const enterPlayerRoundView = useCallback((career: PlayerProCareer, projectedRound?: NonNullable<PlayerProCareer["activeRound"]>) => {
    const round = career.activeRound ?? projectedRound;
    const group = career.activeChallengeGroupRound;
    if (!round && !group) return;
    // Begin the known Player Pro score transition with the initiating gesture,
    // ahead of the expensive round-view React commit. The app-state effect
    // below remains the single reconciliation path for later state changes.
    if (round) void audio.setMusicContext("play");
    setPlayerShotAim(round
      ? caddieRecommendation(round, career.skills).aim
      : { ...group!.course.holes[group!.currentHoleIndex].pin });
    setShowPlayerPro(false);
    setShowCourseManager(false);
    setShowPropertyManagement(false);
    setShowLandOffice(false);
    playerRoundResumeSpeedRef.current = live.speed === "paused" ? "1x" : live.speed;
    live.setSpeed("paused");
  }, [audio, live]);

  const beginPlayerRound = useCallback(async (layoutId: string, teeSet: TeeSet, pinRotation: PinRotation): Promise<string | null> => {
    const { startPlayerProCareerRound } = await import("./game/competition/equipmentMentor");
    const current = gameSession.getState();
    const started = startPlayerProCareerRound({ course: current.course, world: current.world, layoutId, teeSet, pinRotation, day: live.status.dayIndex });
    if (!started.ok) return started.reason;
    updatePlayerPro(() => started.career);
    enterPlayerRoundView(started.career);
    return null;
  }, [enterPlayerRoundView, gameSession, live.status.dayIndex, updatePlayerPro]);

  const beginArchitectureTestRound = useCallback(async (layoutId: string, requested?: string, tee?: TeeSet, pin?: PinRotation, partnerId?: string): Promise<string | null> => {
    const { startArchitectureTestPlayerRound } = await import("./game/competition/equipmentMentor");
    const current = gameSession.getState();
    const holeId = requested ?? (architectureFilters.holeId === "all"
      ? courseForLayout(current.course, layoutId).holes.find(h => h.tee && h.green)?.id
      : architectureFilters.holeId);
    if (!holeId) return t("architecture.review.testNeedsHole");
    const started = startArchitectureTestPlayerRound({ course: current.course, world: current.world, layoutId, holeId, partnerId, teeSet: tee ?? (architectureFilters.teeSet === "all" ? "member" : architectureFilters.teeSet), pinRotation: pin ?? (architectureFilters.pinRotation === "all" ? "A" : architectureFilters.pinRotation), day: live.status.dayIndex });
    if (!started.ok) return started.reason === "setup" ? t("architecture.review.testNeedsCompleteHole") : started.reason;
    practiceFromReview.current = !requested;
    setWorld(() => started.world);
    enterPlayerRoundView(started.career);
    playerRoundResumeSpeedRef.current = live.speed;
    return null;
  }, [architectureFilters, enterPlayerRoundView, gameSession, live.speed, live.status.dayIndex, setWorld, t]);

  useEffect(() => {
    const living = normalizeLivingClub(world.livingClub);
    const session = living.architecture.testSession;
    if (!session || (session.stage !== "returned" && session.stage !== "played" && session.stage !== "compared")) return;
    if (session.after?.geometryVersion === strategicGeometryVersion(course)) return;
    const refreshed = refreshM48DesignTestSession({ course, session });
    if (!refreshed.after || refreshed.after.geometryVersion === session.after?.geometryVersion) return;
    const comparison = compareM48DesignTest(refreshed);
    setWorld((current) => {
      const currentLiving = normalizeLivingClub(current.livingClub);
      if (currentLiving.architecture.testSession?.id !== session.id) return current;
      return { ...current, livingClub: { ...currentLiving, architecture: { ...currentLiving.architecture, testSession: refreshed, comparison } } };
    });
  }, [course, setWorld, world.livingClub]);

  const startCampaignMatch = useCallback(async (): Promise<string | null> => {
    const { startPlayerCampaignMatch } = await import("./game/competition/equipmentMentor");
    const current = gameSession.getState();
    const started = startPlayerCampaignMatch({ course: current.course, world: current.world, day: live.status.dayIndex, championshipName: t("campaign.match.championship.eventName") });
    if (!started.ok) {
      if (started.reason === "unavailable") return t("campaign.match.unavailable");
      if (started.reason === "objectives") return t("campaign.match.objectivesFirst");
      if (started.reason === "points") return t("campaign.match.pointsRequired", { points: started.points ?? 0 });
      return started.reason;
    }
    gameSession.update((latest) => latest === current ? { ...latest, world: started.world, economyVersion: latest.economyVersion + 1 } : latest);
    enterPlayerRoundView(started.career);
    markDirty();
    return null;
  }, [enterPlayerRoundView, gameSession, live.status.dayIndex, markDirty, t]);

  const trainPlayerPro = useCallback(async (option: PlayerTrainingOption): Promise<string | null> => {
    if (trainingCommandRef.current || pendingWeekReportRef.current) return "unavailable";
    const command = { advancing: false, autosaveDue: false };
    trainingCommandRef.current = command;
    try {
      const { completePlayerTraining, playerTrainingOptions } = await import("./game/playerPro/playerProPanelAuthority");
      if (trainingCommandRef.current !== command || pendingWeekReportRef.current) return "unavailable";
      const { course, world: current } = gameSession.getState();
      const day = live.getSnapshot()?.state.dayIndex ?? live.status.dayIndex;
      const available = playerTrainingOptions(course, current, day).find(({ id }) => id === option.id);
      if (!available) return "unavailable";
      const career = normalizePlayerPro(current.playerPro, { seed: current.runSeed, founderName: current.founderName });
      const trained = completePlayerTraining(career, current, available, day);
      if (trained.cost <= 0) return available.blocker ?? (current.cash < available.cost ? "cash" : "unavailable");
      const record = trained.career.training.at(-1);
      if (!record) return "unavailable";
      command.advancing = true;
      const accepted = live.startTrainingTime(available.minutes, record.id);
      command.advancing = false;
      if (!accepted) return "unavailable";
      setWorld((worldNow) => ({ ...worldNow, cash: worldNow.cash - trained.cost, playerPro: trained.career }));
      if (command.autosaveDue) {
        const sequence = changeSequenceRef.current;
        void gameSession.save(autosave, { history: historyRef.current, records: recordsRef.current, live: live.getSnapshot(), camera: readSaveCamera(), tutorial: tutorialProgress })
          .then(() => markClean(sequence));
      }
      if (soundEnabled) void audio.playSfx("cash");
      return null;
    } finally {
      if (trainingCommandRef.current === command) trainingCommandRef.current = null;
    }
  }, [audio, gameSession, live, markClean, readSaveCamera, setWorld, soundEnabled, tutorialProgress]);

  const autosaveState = useCallback((state: GameState) => autosave({
    course: state.course,
    world: state.world,
    history: historyRef.current,
    records: recordsRef.current,
    live: live.getSnapshot(), camera: readSaveCamera(),
    tutorial: tutorialProgress,
  }), [live, readSaveCamera, tutorialProgress]);

  const commitChallengeWorld = useCallback(async (current: GameState, nextWorld: World): Promise<boolean> => {
    const next = { ...current, world: nextWorld, economyVersion: current.economyVersion + 1 };
    let committed = false;
    gameSession.update((latest) => {
      if (latest !== current) return latest;
      committed = true;
      return next;
    });
    if (!committed) return false;
    markDirty();
    await autosaveState(next);
    return true;
  }, [autosaveState, gameSession, markDirty]);

  const challengePlayerPro = useCallback(async (draft: PlayerChallengeContractDraft | null): Promise<string | null> => {
    const { RETRY, tryCancel, tryStart } = await import("./game/playerPro/challengePlayerProAdapter");
    const current = gameSession.getState();
    if (!draft) {
      const result = tryCancel({ world: current.world, day: live.status.dayIndex });
      if (!result.ok) return result.reason;
      return await commitChallengeWorld(current, result.world) ? null : RETRY;
    }
    const result = tryStart({ course: current.course, world: current.world, day: live.status.dayIndex, draft });
    if (!result.ok) return result.reason;
    if (!await commitChallengeWorld(current, result.value.world)) return RETRY;
    enterPlayerRoundView(result.value.career, result.value.round);
    return null;
  }, [commitChallengeWorld, enterPlayerRoundView, gameSession, live.status.dayIndex]);

  const commitChallengeRound = useCallback(async (current: GameState, round: NonNullable<PlayerProCareer["activeRound"]>) => {
    const { commitRound } = await import("./game/playerPro/challengePlayerProAdapter");
    return commitChallengeWorld(current, commitRound(current.world, round, live.status.dayIndex));
  }, [commitChallengeWorld, live.status.dayIndex]);

  const beginMentorTechniqueChallenge = useCallback(async (opponent: PlayerOpponent): Promise<string | null> => {
    const { startPlayerMentorTechniqueRound } = await import("./game/competition/equipmentMentor");
    const current = gameSession.getState();
    const challengeId = `mentor-${opponent.id}-${current.world.week}-${live.status.dayIndex}`;
    const started = startPlayerMentorTechniqueRound({ course: current.course, world: current.world, opponent, challengeId, layoutId: activeCourseLayout(current.course).id, day: live.status.dayIndex });
    if (!started.ok) return started.reason;
    updatePlayerPro(() => started.career);
    enterPlayerRoundView(started.career);
    return null;
  }, [enterPlayerRoundView, gameSession, live.status.dayIndex, updatePlayerPro]);

  const updatePlayerEquipmentLoadout = useCallback(async (loadout: EquipmentLoadout): Promise<string | null> => {
    const { setEquipmentLoadout } = await import("./game/competition/equipmentMentor");
    const current = gameSession.getState().world;
    const career = normalizePlayerPro(current.playerPro, { seed: current.runSeed, founderName: current.founderName });
    const result = setEquipmentLoadout(career, loadout);
    if (!result.ok) return result.reason;
    updatePlayerPro(() => result.career);
    return null;
  }, [gameSession, updatePlayerPro]);

  const enterPlayerTournament = useCallback(async (event: TournamentEvent): Promise<string | null> => {
    const { startPlayerProTournamentRound } = await import("./game/competition/equipmentMentor");
    const current = gameSession.getState();
    const started = startPlayerProTournamentRound({ course: current.course, world: current.world, event, layoutId: activeCourseLayout(current.course).id, day: live.status.dayIndex });
    if (!started.ok) return started.reason;
    if (!await commitChallengeWorld(current, started.world)) return (await import("./game/playerPro/challengePlayerProAdapter")).RETRY;
    enterPlayerRoundView(started.career);
    return null;
  }, [commitChallengeWorld, enterPlayerRoundView, gameSession, live.status.dayIndex]);

  const commitControlledShot = useCallback((selection: PlayerShotSelection) => {
    const current = gameSession.getState();
    const career = normalizePlayerPro(current.world.playerPro, { seed: current.world.runSeed, founderName: current.world.founderName });
    if (!career.activeRound) return;
    const round = commitPlayerShot(career.activeRound, career.skills, selection);
    if (round === career.activeRound) return;
    if (!career.activeChallengeRuntime) {
      updatePlayerPro(() => ({ ...career, activeRound: round }));
      if (soundEnabled && !round.pendingShot?.sharedOutcome?.motion) void audio.playSfx(selection.club === "Putter" ? "putt" : selection.club === "Driver" ? "driver" : "iron");
      return;
    }
    void commitChallengeRound(current, round).then((committed) => {
      if (committed && soundEnabled && !round.pendingShot?.sharedOutcome?.motion) void audio.playSfx(selection.club === "Putter" ? "putt" : selection.club === "Driver" ? "driver" : "iron");
    });
  }, [audio, commitChallengeRound, gameSession, soundEnabled, updatePlayerPro]);

  const advanceControlledRound = useCallback(() => {
    updatePlayerPro((career) => {
      if (!career.activeRound) return career;
      const round = advancePlayerRound(career.activeRound);
      if (round !== career.activeRound && round.phase === "awaiting_shot") {
        setPlayerShotAim(caddieRecommendation(round, career.skills).aim);
      }
      return { ...career, activeRound: round };
    });
  }, [updatePlayerPro]);

  const autoFinishControlledRound = useCallback(() => {
    const current = gameSession.getState();
    const career = normalizePlayerPro(current.world.playerPro, { seed: current.world.runSeed, founderName: current.world.founderName });
    if (!career.activeRound) return;
    const round = autoFinishPlayerRound(career.activeRound, career.skills);
    if (!career.activeChallengeRuntime) {
      updatePlayerPro(() => ({ ...career, activeRound: round }));
      return;
    }
    void commitChallengeRound(current, round);
  }, [commitChallengeRound, gameSession, updatePlayerPro]);

  const concedeControlledRound = useCallback(() => {
    const runtime = gameSession.getState().world.playerPro?.activeChallengeRuntime;
    if (runtime?.phase === "escrowed") {
      void challengePlayerPro(null);
      return;
    }
    updatePlayerPro((career) => career.activeRound
      ? { ...career, activeRound: concedePlayerRound(career.activeRound) }
      : career);
  }, [challengePlayerPro, gameSession, updatePlayerPro]);

  // A running shot can finish beyond its former target. Start the next
  // decision on a playable line from the actual resting position.
  const completeControlledShot = useCallback((roundId: string, shotId: string) => {
    const { world } = gameSession.getState();
    const career = world.playerPro;
    const round = career?.activeRound;
    if (!career || !round || round.id !== roundId || round.phase !== "flight" || round.pendingShot?.id !== shotId) return;
    const finished = finishPlayerShot(round);
    if (finished.phase === "awaiting_shot") setPlayerShotAim(caddieRecommendation(finished, career.skills).aim);
    updatePlayerPro(current => current.activeRound?.id === roundId && current.activeRound.phase === "flight"
      && current.activeRound.pendingShot?.id === shotId ? { ...current, activeRound: finished } : current);
  }, [gameSession, updatePlayerPro]);

  const [restoringPlayerFlight, setRestoringPlayerFlight] = useState(false);
  const playerPlayback = usePlayerShotPlayback({
    round: activePlayerRound,
    paused: restoringPlayerFlight || flow.paused || Boolean(flow.modal) || showPlayerPro || screen !== "game",
    immediate: !effectiveAnimations,
    onCheckpoint: (roundId, cursor) => updatePlayerPro((career) => {
      const round = career.activeRound;
      if (!round || round.id !== roundId || round.phase !== "flight" || round.pendingShot?.id !== cursor.shotId
        || (round.shotPresentation?.progress ?? 0) >= cursor.progress) return career;
      return { ...career, activeRound: { ...round, shotPresentation: cursor } };
    }),
    onComplete: completeControlledShot,
    onEvent: (round, shot, event) => {
      if (!soundEnabled) return;
      let sound: SfxName | null = null;
      if (event.kind === "contact") sound = (event.club ?? shot.club) === "Putter" ? "putt" : shot.club === "Driver" ? "driver" : "iron";
      else if (event.kind === "hole_out") sound = "cup";
      else if (event.kind === "collision" && shot.sharedOutcome?.collision.kind === "obstacle") sound = "tree";
      else if (event.kind === "first_contact") {
        const x = Math.max(0, Math.min(round.course.width - 1, Math.round(event.point.x)));
        const y = Math.max(0, Math.min(round.course.height - 1, Math.round(event.point.y)));
        const terrain = round.course.tiles[y * round.course.width + x];
        sound = terrain === "water" || terrain === "wetland" ? "land-water" : terrain === "sand" || terrain === "waste_area" ? "land-sand"
          : terrain === "green" ? "land-green" : terrain === "rough" || terrain === "deep_rough" ? "land-rough" : "land-fairway";
      }
      if (sound) void audio.playSfx(sound, { force: event.kind === "hole_out" });
    },
  });
  const snapshotPlayback = playerPlayback.snapshot;
  const savePlayback = useCallback((payload: SavePayload) => autosave(snapshotPlayback(payload)), [snapshotPlayback]);

  useEffect(() => {
    const round = activePlayerRound;
    if (!round || round.phase !== "flight" || !round.pendingShot) return;
    if (isValidRetainedShotMotionV1(round.pendingShot.sharedOutcome?.motion)) return;
    const delay = appProfile.accessibility.reducedMotion ? 40 : 720;
    const timer = window.setTimeout(() => {
      const landing = round.pendingShot;
      if (landing) {
        completeControlledShot(round.id, landing.id);
        const sfx = landing.penaltyStrokes > 0 ? "land-water" : landing.lieAfter === "sand" ? "land-sand" : landing.holed ? "cup" : landing.lieAfter === "green" ? "land-green" : "land-fairway";
        void audio.playSfx(sfx, { force: landing.holed });
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [activePlayerRound, appProfile.accessibility.reducedMotion, audio, completeControlledShot]);

  useEffect(() => {
    const round = activePlayerRound;
    if (playerPro.activeChallengeGroupRound || !round || round.rewardsApplied || (round.phase !== "round_complete" && round.phase !== "conceded")) return;
    void import("./game/playerPro/playerProRoundLifecycle").then(async ({ settleRound }) => {
      const currentState = gameSession.getState();
      const nextWorld = settleRound(currentState, round, live.status.dayIndex);
      if (!nextWorld) return;
      await commitChallengeWorld(currentState, nextWorld);
    });
  }, [activePlayerRound, commitChallengeWorld, gameSession, live.status.dayIndex, playerPro.activeChallengeGroupRound]);


  useEffect(() => {
    const round = activePlayerRound;
    if (!round || round.phase === "flight" && !round.pendingShot?.sharedOutcome?.motion) return;
    const timer = window.setTimeout(() => {
      const current = gameSession.getState();
      void autosaveState(current);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [activePlayerRound, autosaveState, gameSession]);

  const returnPlayerToDesign = useCallback(() => {
    const round = gameSession.getState().world.playerPro?.activeRound;
    if (!round) return;
    const selectedTrace = round.shots[round.shots.length - 1] ?? null;
    const holeId = selectedTrace?.holeId ?? round.course.holes[round.currentHoleIndex]?.id;
    const holeIndex = gameSession.getState().course.holes.findIndex((hole) => hole.id === holeId);
    if (holeIndex >= 0) {
      setActiveHoleIndex(holeIndex);
      setHoleEditMode("hole");
      const center = selectedTrace?.rest ?? gameSession.getState().course.holes[holeIndex]?.green;
      if (center) setMinimapJump((current) => ({ center, nonce: (current?.nonce ?? 0) + 1 }));
    }
    setWorld((current) => {
      const contextual = setReturnToDesignContext(current, round, selectedTrace?.id ?? null);
      const career = normalizePlayerPro(contextual.playerPro, { seed: contextual.runSeed, founderName: contextual.founderName });
      const living = normalizeLivingClub(contextual.livingClub);
      const session = living.architecture.testSession;
      if (!session) return { ...contextual, playerPro: { ...career, activeRound: null } };
      const returnedSession = refreshM48DesignTestSession({ course: gameSession.getState().course, session: { ...session, stage: "returned" } });
      return {
        ...contextual,
        playerPro: { ...career, activeRound: null },
        livingClub: { ...living, architecture: { ...living.architecture, testSession: returnedSession, comparison: compareM48DesignTest(returnedSession) } },
      };
    });
    setArchitectureFilters({
      kind: "traces",
      courseId: round.course.courseId,
      holeId: holeId ?? "all",
      teeSet: round.teeSet,
      sourceSegment: "player-pro",
      recency: "all",
      pinRotation: round.pinRotation,
      cohortId: "all",
      mobilityMode: "all",
    });
    const practice = round.kind === "exhibition" && round.course.holes.length === 1;
    setShowArchitectureReview(!practice || practiceFromReview.current);
    practiceFromReview.current = false;
    if (practice) {
      selectWorkspace("design");
      setSelectedTeeSet(round.teeSet);
    }
    setPlayerShotAim(null);
    setShowPlayerPro(false);
    live.setSpeed(playerRoundResumeSpeedRef.current);
  }, [gameSession, live, selectWorkspace, setWorld]);

  const runStaffCommand = useCallback((command: Parameters<typeof applyStaffCommand>[1]): string | null => {
    const snapshot = gameSession.getState().world;
    const initial = applyStaffCommand(snapshot, command);
    if (!initial.ok) return initial.reason ?? "missing";
    setWorld((current) => current === snapshot ? initial.world : applyStaffCommand(current, command).world);
    return null;
  }, [gameSession, setWorld]);

  const chooseStory = useCallback((instanceId: string, choiceId: string) => {
    gameSession.update((current) => {
      const result = resolveStoryChoice(current.course, current.world, instanceId, choiceId);
      if (!result.ok) return current;
      return {
        ...current,
        course: result.course,
        world: result.world,
        terrainVersion: current.terrainVersion + 1,
        economyVersion: current.economyVersion + 1,
      };
    });
    markDirty();
  }, [gameSession, markDirty]);

  const chooseCampaign = useCallback((sceneId: string, choiceId: string) => {
    gameSession.update((current) => {
      const result = resolveCampaignChoice(current.course, current.world, sceneId, choiceId);
      if (!result.ok) return current;
      const recorded = lastItem(result.world.campaign?.choices);
      if (recorded && result.world.scenarioId) recordCampaignChoice(result.world.scenarioId, recorded);
      return {
        ...current,
        course: result.course,
        world: result.world,
        terrainVersion: current.terrainVersion + (result.course === current.course ? 0 : 1),
        economyVersion: current.economyVersion + 1,
      };
    });
    markDirty();
  }, [gameSession, markDirty]);

  const acknowledgeCampaignLegacyRecovery = useCallback(() => {
    gameSession.update((current) => {
      const result = acknowledgeLegacyCampaignPhaseRecovery(current.course, current.world);
      if (!result.ok) return current;
      return {
        ...current,
        world: result.world,
        economyVersion: current.economyVersion + 1,
      };
    });
    markDirty();
  }, [gameSession, markDirty]);

  const continueCampaign = useCallback(() => {
    setWorld((current) => continueCampaignInSandbox(current));
    setShowCampaign(false);
    markDirty();
  }, [markDirty, setWorld]);

  const deferStory = useCallback((instanceId: string) => {
    setWorld((current) => acknowledgeStoryEvent(current, instanceId, true));
  }, [setWorld]);

  const closeLivingClub = useCallback(() => {
    const living = normalizeLivingClub(gameSession.getState().world.livingClub);
    const presentedMajor = living.story.instances.find((instance) =>
      instance.priority === "major" && instance.status === "presented"
    );
    if (presentedMajor) setWorld((current) => acknowledgeStoryEvent(current, presentedMajor.id, true));
    setShowLivingClub(false);
    setOpenRecordBook(false);
    if (majorStoryPausedRef.current) {
      majorStoryPausedRef.current = false;
      live.setSpeed(storyResumeSpeedRef.current);
    }
  }, [gameSession, live, setWorld]);

  async function bookTournament(tier: TournamentTier, daysAhead: number): Promise<string | null> {
    const { createTournamentEvent, scheduleTournament } = await import("./game/tournaments/tournamentScheduling");
    const current = gameSession.getState();
    const created = createTournamentEvent({
      course: current.course,
      world: current.world,
      tier,
      currentDay: live.status.dayIndex,
      daysAhead,
      courseId: activeCourseLayout(current.course).id,
    });
    if (!created.ok) return created.reason;
    setWorld((next) => scheduleTournament(next, created.event));
    setA11yMessage(t("tournament.booked"));
    if (soundEnabled) void audio.playSfx("cash");
    return null;
  }

  useEffect(() => {
    if ((!import.meta.env.DEV && !(import.meta.env.MODE === "e2e" && import.meta.env.VITE_ZK682_STABILITY_FIXTURE === "1")) || perfFixtureLoadedRef.current) return;
    const fixtureParams = new URLSearchParams(window.location.search);
    const isPerfFixture = fixtureParams.get("perfFixture") === "1";
    if (!import.meta.env.DEV && (!isPerfFixture || [...fixtureParams.keys()].some((key) => key !== "perfFixture"))) return;
    const isM19Fixture = fixtureParams.get("m19Fixture") === "1";
    const isMacroLandformFixture = fixtureParams.get("m35LandformFixture") === "1";
    const isZk677TieredGreenFixture = fixtureParams.get("zk677TieredGreenFixture") === "1";
    const isZk1202Fixture = fixtureParams.get("zk1202HabitatFixture") === "1";
    const isM20Fixture = fixtureParams.get("m20Fixture") === "1";
    const isM21Fixture = fixtureParams.get("m21Fixture") === "1";
    const isM22Fixture = fixtureParams.get("m22Fixture") === "1";
    const isM23Fixture = fixtureParams.get("m23Fixture") === "1";
    const showTeeOfferFixture = isM23Fixture && fixtureParams.get("teeOfferFixture") === "1";
    const isM24Fixture = fixtureParams.get("m24Fixture") === "1";
    const isM25Fixture = fixtureParams.get("m25Fixture") === "1";
    const isM26Fixture = fixtureParams.get("m26Fixture") === "1";
    const isM27Fixture = fixtureParams.get("m27Fixture") === "1";
    const isM30Fixture = fixtureParams.get("m30Fixture") === "1";
    const isM38Fixture = fixtureParams.get("m38Fixture") === "1";
    const isM47Fixture = fixtureParams.get("m47Fixture") === "1";
    const isM52Fixture = fixtureParams.get("m52Fixture") === "1";
    const isM53Fixture = fixtureParams.get("m53Fixture") === "1";
    const isZk689Fixture = fixtureParams.get("zk689Fixture") === "1";
    const isZk775ArrivalFixture = fixtureParams.get("zk775ArrivalFixture") === "1";
    const m53Fixture = isM53Fixture ? m53SeasonalTerrainFixture(fixtureParams) : null;
    const requestedM52View = fixtureParams.get("m52View");
    const m52View: BiomeReferenceView = BIOME_REFERENCE_VIEWS.includes(requestedM52View as BiomeReferenceView)
      ? requestedM52View as BiomeReferenceView
      : "overview";
    const parsedM52Rotation = Number(fixtureParams.get("m52Rotation") ?? 0);
    const m52Rotation: BiomeReferenceRotation = BIOME_REFERENCE_ROTATIONS.includes(parsedM52Rotation as BiomeReferenceRotation)
      ? parsedM52Rotation as BiomeReferenceRotation
      : 0;
    const isPropertyFixture = fixtureParams.get("propertyFixture") === "1";
    const isPerfMeasurement = fixtureParams.get("perfMeasure") === "1";
    if (!isPerfFixture && !isM19Fixture && !isMacroLandformFixture && !isZk677TieredGreenFixture && !isZk1202Fixture && !isM20Fixture && !isM21Fixture && !isM22Fixture && !isM23Fixture && !isM24Fixture && !isM25Fixture && !isM26Fixture && !isM27Fixture && !isM30Fixture && !isM38Fixture && !isM47Fixture && !isM52Fixture && !isM53Fixture && !isZk689Fixture && !isZk775ArrivalFixture && !isPropertyFixture) return;
    perfFixtureLoadedRef.current = true;
    const m25SeedParam = fixtureParams.get("m25Seed");
    const parsedM25Seed = m25SeedParam == null ? Number.NaN : Number(m25SeedParam);
    const m25Seed = Number.isInteger(parsedM25Seed) ? parsedM25Seed | 0 : 250025;
    const fixtureRepParam = fixtureParams.get("m7Rep");
    const fixtureRep = fixtureRepParam == null ? Number.NaN : Number(fixtureRepParam);
    const requestedTheme = fixtureParams.get("zk775Theme") ?? fixtureParams.get("zk677Theme") ?? fixtureParams.get("m53Theme") ?? fixtureParams.get("m52Theme") ?? fixtureParams.get("m22Theme") ?? fixtureParams.get("m21Theme") ?? fixtureParams.get("m20Theme") ?? fixtureParams.get("perfTheme");
    const fixtureTheme = isLandTheme(requestedTheme) ? requestedTheme : BIOME_KEYS[0];
    const parsedZk775Seed = Number(fixtureParams.get("zk775Seed"));
    const zk775Seed = Number.isInteger(parsedZk775Seed) ? parsedZk775Seed | 0 : 424242;
    let fixtureCourse = isZk677TieredGreenFixture
      ? createZk677TieredGreenFixture(fixtureTheme)
      : isMacroLandformFixture
      ? createMacroLandformFixture()
      : isZk1202Fixture
      ? createZk1202HabitatReferenceCourse()
      : isPropertyFixture
      ? { ...createReferenceCourse(), property: starterPropertyCourse() }
      : isZk775ArrivalFixture
      ? createNewGame({ mode: "sandbox", courseName: "Starter Arrival", seed: zk775Seed, theme: fixtureTheme, experienceProfile: "classic", economicPressure: "balanced" }).course
      : isM38Fixture
      ? createPlayerProReferenceCourse()
      : isM27Fixture
      ? createM27ReleaseReferenceCourse(fixtureTheme)
      : isM53Fixture
      ? createBiomeAuthoringReferenceCourse(fixtureTheme)
      : isM52Fixture
      ? createBiomeAuthoringReferenceCourse(fixtureTheme)
      : isM47Fixture
      ? createM47CertificationCourse(18)
      : isM30Fixture
      ? createM26MultiCourseReferenceCourse()
      : isM26Fixture
      ? createM26MultiCourseReferenceCourse()
      : isM25Fixture
      ? createNewGame({ mode: "sandbox", courseName: "M25 Survey Estate", seed: m25Seed, theme: fixtureTheme, experienceProfile: "classic", economicPressure: "balanced", sandboxOverrides: { startingCash: 500_000 } }).course
      : isM24Fixture
      ? createTournamentStandardsCourse()
      : isM23Fixture
      ? createM23CourseSetupReferenceCourse()
      : isM22Fixture
      ? createM22VisualReferenceCourse(fixtureTheme)
      : isM21Fixture
        ? createM21BiomeReferenceCourse(fixtureTheme)
      : isM20Fixture
        ? createM20TerrainReferenceCourse(fixtureTheme)
        : isM19Fixture
          ? createParklandVisualReferenceCourse()
          : createRenderPerfCourse(fixtureTheme);
    if (showTeeOfferFixture) {
      const first = fixtureCourse.holes[0];
      const tiles = fixtureCourse.tiles.slice();
      for (const teeSet of ["forward", "championship"] as const) {
        const point = getTeeBox(first, teeSet);
        if (point) tiles[point.y * fixtureCourse.width + point.x] = "rough";
      }
      fixtureCourse = {
        ...fixtureCourse,
        tiles,
        holes: [withNormalizedHoleSetup({ ...first, teeBoxes: { ...first.teeBoxes, forward: null, championship: null } }), ...fixtureCourse.holes.slice(1)],
      };
    }
    // Browser fixtures should enter the same normalized shape as migrated and
    // newly created games. Otherwise the first management-only update adds
    // layout IDs, looks like a physical hole edit, and needlessly replans every
    // live golfer in the renderer stress scenes.
    fixtureCourse = normalizeCourseLayouts(fixtureCourse);
    if (isPerfFixture) stabilityFixtureRef.current = { id: "render-perf-course-v1", theme: fixtureCourse.theme ?? "parkland", width: fixtureCourse.width, height: fixtureCourse.height, holes: fixtureCourse.holes.length };
    const m52Bookmark = isM52Fixture
      ? biomeCameraBookmarks(fixtureCourse).find((bookmark) =>
        bookmark.view === m52View && bookmark.rotation === m52Rotation) ?? null
      : m53Fixture
      ? biomeCameraBookmarks(fixtureCourse).find((bookmark) =>
        bookmark.view === "overview" && bookmark.rotation === m53Fixture.rotation) ?? null
      : null;
    setM52ReferenceCamera(m52Bookmark);
    let fixtureWorld: World = {
      ...gameSession.getState().world,
      week: 1,
      cash: isPropertyFixture ? 1_000_000 : isM25Fixture ? 500_000 : 250_000,
      reputation: Number.isFinite(fixtureRep) ? Math.max(0, Math.min(100, fixtureRep)) : 95,
      runSeed: isZk775ArrivalFixture ? zk775Seed : isM25Fixture ? m25Seed : m53Fixture?.seed ?? 12160,
      isBankrupt: false,
      distressWeeks: 0,
      mode: "sandbox" as const,
      ...(isPerfFixture ? {
        staffLevel: 5,
        staffRoster: staffFromLevel(5, activeCourseLayout(fixtureCourse).id),
      } : {}),
      ...(isM30Fixture ? {
        experienceProfile: "simulation" as const,
        systemControl: createSystemControlState("simulation"),
      } : {}),
      ...(isZk689Fixture ? {
        week: 9,
        cash: 750_000,
        maintenanceBudget: 2_500,
        reputation: 84,
        runSeed: 689009,
        experienceProfile: "simulation" as const,
        economicPressure: "balanced" as const,
        systemControl: createSystemControlState("simulation"),
        staffLevel: 5,
        staffRoster: staffFromLevel(5, activeCourseLayout(fixtureCourse).id),
        objectives: null,
        seasonal: createSeasonalState({ runSeed: 689009, theme: fixtureCourse.theme, week: 9, day: 0 }),
      } : {}),
      ...(isPropertyFixture ? { enterprise: emptyPropertyEnterprise() } : {}),
    };
    if (m53Fixture) {
      const dayOfWeek = m53Fixture.absoluteDay % 7;
      const seasonal = createSeasonalState({
        runSeed: fixtureWorld.runSeed,
        theme: fixtureTheme,
        week: Math.floor(m53Fixture.absoluteDay / 7) + 1,
        day: dayOfWeek,
      });
      fixtureWorld = {
        ...fixtureWorld,
        week: Math.floor(m53Fixture.absoluteDay / 7) + 1,
        seasonal,
      };
    }
    if (isM30Fixture) {
      const layouts = courseLayouts(fixtureCourse);
      for (let day = 0; day < 10; day++) {
        const metrics = emptyPaceDayMetrics(layouts.map((layout) => layout.id));
        for (const [courseIndex, layout] of layouts.entries()) {
          const pace = ensureCoursePaceMetrics(metrics, layout.id);
          const rounds = courseIndex === 0 ? 16 : 8;
          const delay = courseIndex === 0 ? 18 + day : 6 + day / 2;
          pace.groupsStarted = Math.ceil(rounds / 4);
          pace.groupsFinished = pace.groupsStarted;
          pace.roundsCompleted = rounds;
          pace.roundDurations = [112 + delay, 118 + delay, 124 + delay, 132 + delay];
          pace.totalWaitMinutes = rounds * delay;
          pace.greenFeeRevenue = rounds * layout.greenFee;
          pace.beverageRevenue = rounds * (courseIndex === 0 ? 14 : 8);
          pace.occupiedTeeMinutes = pace.groupsStarted * 120;
          pace.satisfaction = rounds * (courseIndex === 0 ? 66 : 82);
          const bottleneckHoleId = layout.publishedHoleIds[Math.min(2, layout.publishedHoleIds.length - 1)];
          pace.holes[bottleneckHoleId] = {
            holeId: bottleneckHoleId,
            queueMinutes: (courseIndex === 0 ? 74 : 24) + day,
            occupancyMinutes: 88,
            recoveryDelayMinutes: courseIndex === 0 ? 18 : 4,
            visits: 8,
          };
          pace.cohorts.skilled_impatient = {
            samples: Math.ceil(rounds / 2),
            durationMinutes: Math.ceil(rounds / 2) * (118 + delay),
            timeParVarianceMinutes: Math.ceil(rounds / 2) * delay,
            waitMinutes: Math.ceil(rounds / 2) * delay,
            pickups: courseIndex === 0 ? 1 : 0,
            abandonments: 0,
            satisfaction: Math.ceil(rounds / 2) * (courseIndex === 0 ? 58 : 80),
          };
          pace.cohorts.novice_social = {
            samples: Math.floor(rounds / 2),
            durationMinutes: Math.floor(rounds / 2) * (132 + delay / 2),
            timeParVarianceMinutes: Math.floor(rounds / 2) * delay / 2,
            waitMinutes: Math.floor(rounds / 2) * delay,
            pickups: 0,
            abandonments: 0,
            satisfaction: Math.floor(rounds / 2) * (courseIndex === 0 ? 73 : 86),
          };
        }
        fixtureWorld = recordPaceDay({ ...fixtureWorld, week: 1 + Math.floor(day / 7) }, fixtureCourse, day % 7, metrics);
      }
    }
    if (isM38Fixture) {
      const evidenceHoles = fixtureCourse.holes.filter((hole) => hole.id && hole.tee && hole.green);
      const makeRound = (visit: number): CompletedRound => ({
        golferId: 38,
        golferName: "Morgan Links",
        archetype: "lowHandicap",
        score: 35 + visit,
        scoreToPar: visit - 2,
        holePar: evidenceHoles.map(() => 4),
        holeStrokes: evidenceHoles.map(() => 4),
        mood: 0.9,
        courseId: fixtureCourse.activeCourseId,
        courseName: fixtureCourse.name,
        holeIds: evidenceHoles.map((hole) => hole.id!),
        teeSet: "member",
        pinRotation: "A",
        waitMinutes: 8,
        shots: Array.from({ length: 12 }, (_, index) => {
          const hole = evidenceHoles[index % evidenceHoles.length];
          const from = hole.tee!;
          const green = hole.green!;
          const progress = (index % 4 + 1) / 5;
          return {
            id: `m38-${visit}-${index}`,
            holeId: hole.id!,
            shotNumber: index % 4 + 1,
            shotType: index % 4 === 0 ? "drive" as const : index % 4 === 3 ? "recovery" as const : "approach" as const,
            from: { x: from.x + index % 2, y: from.y },
            landing: { x: from.x + (green.x - from.x) * progress, y: from.y + (green.y - from.y) * progress },
            rest: { x: from.x + (green.x - from.x) * progress + 0.5, y: from.y + (green.y - from.y) * progress + (index % 2 ? 0.5 : -0.5) },
            lieBefore: index % 4 === 3 ? "rough" : "fairway",
            lieAfter: index % 4 === 3 ? "sand" : "fairway",
          };
        }),
      });
      fixtureWorld = recordLivingClubRound(fixtureWorld, fixtureCourse, makeRound(1), 1);
      fixtureWorld = recordLivingClubRound(fixtureWorld, fixtureCourse, makeRound(2), 4);
      fixtureWorld = advanceLivingClubDay(fixtureCourse, fixtureWorld, 5).world;
    }
    if (isM52Fixture && m52View === "direct-play") {
      const career = createDefaultPlayerPro({
        seed: fixtureWorld.runSeed,
        name: "ZK-564 Reference Player",
        background: "architect",
      });
      fixtureWorld = { ...fixtureWorld, playerPro: career };
      const directPlayWorld = fixtureWorld;
      void import("./game/competition/equipmentMentor").then(({ startEquippedPlayableRound }) => {
        const started = startEquippedPlayableRound({
          course: fixtureCourse,
          world: directPlayWorld,
          layoutId: activeCourseLayout(fixtureCourse).id,
          teeSet: "member",
          pinRotation: "A",
          day: 0,
        });
        if (!started.ok) throw new Error(`ZK-564 direct-play fixture failed: ${started.reason}`);
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: { ...directPlayWorld, playerPro: { ...career, activeRound: started.round } } });
        setPlayerShotAim(caddieRecommendation(started.round, career.skills).aim);
      });
      setShowPlayerPro(false);
    } else if (isM52Fixture || isM53Fixture) {
      setPlayerShotAim(null);
      setFollowSelected(false);
    }
    dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: fixtureWorld });
    if (isM23Fixture) {
      setActiveHoleIndex(0);
      setHoleEditMode("hole");
      setViewMode("ARCHITECT");
      if (showTeeOfferFixture) setTeeSetupPrompt({ holeIndex: 0 });
    }
    if (isM52Fixture && m52View === "golfer-follow") {
      const state = createRenderPerfLiveState(fixtureCourse, fixtureWorld);
      const selectedGolferId = state.golfers[0]?.id ?? null;
      live.restoreSnapshot(snapshotLiveSimulation({
        state,
        pendingCash: 0,
        speed: "paused",
        selectedGolferId,
      }));
      if (selectedGolferId != null) {
        live.selectGolfer(selectedGolferId);
        setFollowSelected(true);
      }
    } else if (isM52Fixture || isM53Fixture) {
      live.restoreSnapshot(snapshotLiveSimulation({
        state: createLiveState(fixtureCourse, fixtureWorld, m53Fixture?.absoluteDay ? m53Fixture.absoluteDay % 7 : 0),
        pendingCash: 0,
        speed: "paused",
        selectedGolferId: null,
      }));
    } else if (isPerfFixture || isM27Fixture) {
      live.restoreSnapshot(snapshotLiveSimulation({
        state: createRenderPerfLiveState(fixtureCourse, fixtureWorld),
        pendingCash: 0,
        speed: isPerfMeasurement ? "paused" : "4x",
        selectedGolferId: null,
      }));
    } else if (isM38Fixture || isM30Fixture || isM47Fixture || isZk689Fixture) {
      live.restoreSnapshot(snapshotLiveSimulation({
        state: createLiveState(fixtureCourse, fixtureWorld, isM38Fixture ? 5 : 0),
        pendingCash: 0,
        speed: "paused",
        selectedGolferId: null,
      }));
    }
    setAppProfile((current) => ({
      ...current,
      tutorialOffered: true,
      tutorialCompleted: true,
    }));
    setTutorialProgress(null);
    setShowTutorialOffer(false);
    if (isM52Fixture || isM53Fixture) {
      setViewMode(m52View === "overview" || m52View === "build" ? "ARCHITECT" : "COZY");
      setHoleEditMode("global");
      setActiveHoleIndex(0);
    }
    if (isZk775ArrivalFixture) {
      const route = fixtureCourse.property?.assets.find((asset) => asset.id === "property-road-starter")?.route?.points ?? [];
      if (route.length > 0) {
        const xs = route.map((point) => point.x);
        const ys = route.map((point) => point.y);
        const clubhouse = fixtureCourse.buildings.find((building) => building.type === "clubhouse");
        if (clubhouse) {
          xs.push(clubhouse.x + 3);
          ys.push(clubhouse.y + 3);
        }
        holeEditCameraManualRef.current = true;
        setHoleEditCamera({
          mode: "global",
          center: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 },
          zoom: 0.65,
          rotationDeg: 0,
        });
      }
      setViewMode("ARCHITECT");
      setHoleEditMode("global");
    }
    if (isM27Fixture && !isPerfMeasurement) setShowCourseManager(true);
    if (isZk689Fixture) {
      setWorkspaceState("legacy");
      setShowSeasonsLegacy(true);
    }
    flowDispatch({ type: "BEGIN_LOADING", label: t("loading.restoreCourse") });
    setPendingLoadingContext(null);
    flowDispatch({ type: "ENTER_GAME" });
    live.setSpeed((isPerfFixture || isM27Fixture) && !isPerfMeasurement ? "4x" : "paused");
  }, [dispatch, gameSession, live, t]);

  const resumeSpeedRef = useRef<SpeedName>(appProfile.gameplay.defaultGameSpeed);

  const openPauseMenu = useCallback(() => {
    if (flow.base !== "in-game" || flow.modal || flow.paused) return;
    resumeSpeedRef.current = live.speed;
    live.setSpeed("paused");
    flowDispatch({ type: "OPEN_PAUSE" });
  }, [flow.base, flow.modal, flow.paused, live]);

  const resumeFromPause = useCallback(() => {
    if (!flow.paused || flow.modal) return;
    flowDispatch({ type: "CLOSE_PAUSE" });
    live.setSpeed(resumeSpeedRef.current);
  }, [flow.paused, flow.modal, live]);

  const toggleClock = useCallback(() => {
    if (flow.base !== "in-game" || flow.modal || flow.paused) return;
    if (live.speed === "paused") live.setSpeed(resumeSpeedRef.current === "paused" ? "1x" : resumeSpeedRef.current);
    else {
      resumeSpeedRef.current = live.speed;
      live.setSpeed("paused");
    }
  }, [flow.base, flow.modal, flow.paused, live]);

  const announceQuickSaveComplete = useCallback(() => {
    const sequence = ++quickSaveAnnouncementSequenceRef.current;
    setLastQuickSaveAnnouncementSequence(sequence);
    if (quickSaveAnnouncementPublishTimeoutRef.current !== null) {
      window.clearTimeout(quickSaveAnnouncementPublishTimeoutRef.current);
    }
    if (quickSaveAnnouncementClearTimeoutRef.current !== null) {
      window.clearTimeout(quickSaveAnnouncementClearTimeoutRef.current);
    }
    setA11yMessage("");
    setQuickSaveAnnouncement(null);
    quickSaveAnnouncementPublishTimeoutRef.current = window.setTimeout(() => {
      quickSaveAnnouncementPublishTimeoutRef.current = null;
      if (quickSaveAnnouncementSequenceRef.current !== sequence) return;
      setQuickSaveAnnouncement({ sequence, message: t("save.quickComplete") });
    }, 0);
  }, [t]);

  useEffect(() => {
    if (!quickSaveAnnouncement) return;
    const sequence = quickSaveAnnouncement.sequence;
    const timeout = window.setTimeout(() => {
      quickSaveAnnouncementClearTimeoutRef.current = null;
      if (quickSaveAnnouncementSequenceRef.current === sequence) setQuickSaveAnnouncement(null);
    }, QUICK_SAVE_ANNOUNCEMENT_DURATION_MS);
    quickSaveAnnouncementClearTimeoutRef.current = timeout;
    return () => {
      window.clearTimeout(timeout);
      if (quickSaveAnnouncementClearTimeoutRef.current === timeout) {
        quickSaveAnnouncementClearTimeoutRef.current = null;
      }
    };
  }, [quickSaveAnnouncement]);

  useEffect(() => () => {
    if (quickSaveAnnouncementPublishTimeoutRef.current !== null) {
      window.clearTimeout(quickSaveAnnouncementPublishTimeoutRef.current);
    }
    if (quickSaveAnnouncementClearTimeoutRef.current !== null) {
      window.clearTimeout(quickSaveAnnouncementClearTimeoutRef.current);
    }
  }, []);

  const quickSave = useCallback(async () => {
    if (flow.base !== "in-game") return;
    const sequence = changeSequenceRef.current;
    await gameSession.save(
      (payload) => saveToSlot("quick-save", "manual", t("save.quick"), snapshotPlayback(payload)),
      { history: historyRef.current, records: recordsRef.current, live: live.getSnapshot(), camera: readSaveCamera(), tutorial: tutorialProgress },
    );
    markClean(sequence);
    announceQuickSaveComplete();
  }, [announceQuickSaveComplete, flow.base, gameSession, live, markClean, readSaveCamera, snapshotPlayback, t, tutorialProgress]);


  const quitToTitle = useCallback(() => {
    if (dirty && !window.confirm(t("quit.confirm"))) return;
    trainingCommandRef.current = null;
    live.setSpeed("paused");
    setPendingLoadingContext(null);
    flowDispatch({ type: "BACK_TO_TITLE" });
  }, [dirty, live, t]);

  function restartCurrentScenario() {
    const scenario = getScenario(world.scenarioId);
    if (!scenario || !window.confirm(t("confirm.restartScenario"))) return;
    startScenario(scenario);
  }

  const selectWizardHole = useCallback((index: number) => {
    const hole = course.holes[index];
    if (!hole) return;
    setTeeSetupPrompt(null);
    setActiveHoleIndex(index);
    setDraftTee(hole.tee);
    setDraftGreen(hole.green);
    setWizardStep(hole.tee ? (hole.green ? "CONFIRM" : "GREEN") : "TEE");
    setPaintFeedback(null);
  }, [course.holes]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement | null;
      const editingOrControl = target?.matches(
        "input, textarea, select, button, a[href], [role='button'], [contenteditable='true']",
      ) ?? false;
      if (event.key === "Escape") {
        if (flow.modal) {
          event.preventDefault();
          flowDispatch({ type: "CLOSE_TOP_LAYER" });
        } else if (activeTutorial) {
          // The tutorial owns the top layer. Opening the pause menu here would
          // stack two competing dialogs and obscure the highlighted control.
          event.preventDefault();
        } else if (flow.base === "in-game" && !flow.paused && !watchLandscape && editorMode === "HOLE_WIZARD"
          && wizardStep !== "TEE" && wizardStep !== "CONFIRM" && !teeReview) {
          event.preventDefault();
          selectWizardHole(activeHoleIndex);
          activateTerrainEditing();
        } else if (flow.base === "in-game") {
          event.preventDefault();
          if (flow.paused) resumeFromPause();
          else openPauseMenu();
        }
        return;
      }
      if (flow.modal || flow.paused || flow.base !== "in-game") return;
      const bindings = appProfile.accessibility.keybindings;
      if (editingOrControl) {
        // Follow keeps keyboard focus on its button during long walks. Leave
        // every other control shortcut alone, including in text fields.
        if (target?.closest(".cc-practice-people") && eventMatchesBinding(event, bindings.quicksave)) {
          event.preventDefault();
          void quickSave();
        }
        return;
      }
      if (eventMatchesBinding(event, bindings.pause)) {
        event.preventDefault();
        toggleClock();
      } else if (eventMatchesBinding(event, bindings.speed1)) {
        event.preventDefault(); resumeSpeedRef.current = "1x"; live.setSpeed("1x");
      } else if (eventMatchesBinding(event, bindings.speed2)) {
        event.preventDefault(); resumeSpeedRef.current = "2x"; live.setSpeed("2x");
      } else if (eventMatchesBinding(event, bindings.speed3)) {
        event.preventDefault(); resumeSpeedRef.current = "4x"; live.setSpeed("4x");
      } else if (eventMatchesBinding(event, bindings.terrainTool) && !watchLandscape) {
        event.preventDefault(); activateTerrainEditing();
      } else if (eventMatchesBinding(event, bindings.obstacleTool) && !watchLandscape) {
        event.preventDefault(); activateObstacleEditing();
      } else if (eventMatchesBinding(event, bindings.buildingTool) && !watchLandscape) {
        event.preventDefault(); setEditorMode("BUILDING");
      } else if (eventMatchesBinding(event, bindings.quicksave)) {
        event.preventDefault(); void quickSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activateObstacleEditing, activateTerrainEditing, appProfile.accessibility.keybindings, flow.base, flow.modal, flow.paused, live, openPauseMenu, quickSave, resumeFromPause, toggleClock, activeTutorial, editorMode, wizardStep, teeReview, activeHoleIndex, selectWizardHole, watchLandscape]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty || flow.base !== "in-game") return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, flow.base]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.fontSize = `${appProfile.accessibility.textScale}%`;
    root.dataset.reducedMotion = String(appProfile.accessibility.reducedMotion);
    root.dataset.colorVision = appProfile.accessibility.colorVision;
    root.dataset.terrainPatterns = String(appProfile.accessibility.terrainPatterns);
  }, [appProfile.accessibility]);

  useEffect(() => {
    const cadence = appProfile.gameplay.autosaveCadence;
    if (flow.base !== "in-game" || (cadence !== "5m" && cadence !== "15m")) return;
    const interval = window.setInterval(() => {
      const sequence = changeSequenceRef.current;
      void gameSession.save(savePlayback, { history: historyRef.current, records: recordsRef.current, live: live.getSnapshot(), camera: readSaveCamera(), tutorial: tutorialProgress })
        .then(() => markClean(sequence));
    }, cadence === "5m" ? 300_000 : 900_000);
    return () => window.clearInterval(interval);
  }, [appProfile.gameplay.autosaveCadence, flow.base, gameSession, live, markClean, readSaveCamera, savePlayback, tutorialProgress]);

  const canvasPaneRef = useRef<HTMLDivElement | null>(null);
  const [paneSize, setPaneSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    // When starting in the StartMenu, the canvas pane doesn't exist yet.
    // Re-run this effect when we enter the game so the canvas can size correctly.
    if (screen !== "game") return;
    const el = canvasPaneRef.current;
    if (!el) return;
    const updateSize = () => {
      const { width, height } = el.getBoundingClientRect();
      setPaneSize((current) => current.width === width && current.height === height ? current : { width, height });
    };
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    updateSize();
    return () => ro.disconnect();
  }, [screen]);

  const tileSize = useMemo(() => {
    // Fit the entire course without scroll, maintain aspect ratio.
    const w = Math.max(0, paneSize.width);
    const h = Math.max(0, paneSize.height);
    if (w === 0 || h === 0) return 16;
    const size = Math.floor(Math.min(w / course.width, h / course.height));
    return Math.max(4, Math.min(40, size));
  }, [paneSize.width, paneSize.height, course.width, course.height]);

  const shotView = useMemo(() => editorShotView(course), [course]);
  const mapView = useMemo(() => editorMinimapView(course), [course]);
  const minimapCourse = useMemo(() => courseForLayout(mapView, activeLayout.id), [mapView, activeLayout.id]);
  const activeSetupCourse = useMemo(
    () => editorShotSetupView(shotView, selectedTeeSet, shotView.activePinRotation ?? "A"),
    [shotView, selectedTeeSet],
  );
  // Validate-hole deliberately uses the same persisted member/A course view
  // as tutorialCanAdvance. Inspector tee/pin exploration must not change the
  // issue, overlay cells, or repair action that the guide is describing.
  const activeHoleAuthorityCourse = activeTutorial?.stage === "validate-hole" ? shotView : activeSetupCourse;
  const readActiveHoleScore = useMemo(() => {
    let score: ReturnType<typeof scoreSelectedCourseHole>;
    return () => (score ??= scoreSelectedCourseHole(activeHoleAuthorityCourse, activeHoleIndex));
  }, [activeHoleAuthorityCourse, activeHoleIndex]);
  const activeHoleScore = screen === "game" && showShotPlan && !openingMarker ? readActiveHoleScore() : undefined;
  const activeShotRoute = useMemo(
    () => presentCompleteShotRoute(activeHoleScore),
    [activeHoleScore],
  );

  const evaluatedHole = activeHoleAuthorityCourse.holes[activeHoleIndex];
  const needsHoleEvaluation = screen === "game" && (holeEditMode === "hole" || showFixOverlay);
  const activeHoleEvaluation = useMemo(() => needsHoleEvaluation && evaluatedHole
    ? perfProfiler.measure("evaluateHole", () => evaluateHole(course, evaluatedHole, activeHoleIndex, costMult))
    : null, [needsHoleEvaluation, course, evaluatedHole, activeHoleIndex, costMult]);
  const failingCorridorSegments = useMemo(() => {
    const fairwayIssue = activeHoleEvaluation?.issues.find((i) => i.code === "FAIRWAY_CONTINUITY");
    return fairwayIssue?.metadata?.failingSegments ?? [];
  }, [activeHoleEvaluation]);

  // The validation lesson is driven by the same score authority that enables
  // Continue. Pick the incomplete/invalid hole it reports, rather than
  // assuming the currently selected inspector happens to be the problem.
  const tutorialValidation = useMemo(() => {
    if (activeTutorial?.stage !== "validate-hole") return null;
    const summary = scoreCourseHoles(course);
    if (summary.holes.some((hole) => hole.isComplete && hole.isValid)) {
      return { canContinue: true, holeIndex: null, issue: null, canShowFixOverlay: false };
    }
    const holeIndex = tutorialValidationHoleIndex(summary.holes, activeHoleIndex);
    if (holeIndex < 0) return { canContinue: false, holeIndex: null, issue: null, canShowFixOverlay: false };
    const evaluation = (holeIndex === activeHoleIndex && activeHoleEvaluation)
      || evaluateHole(course, course.holes[holeIndex], holeIndex, costMult);
    const fairwayIssue = evaluation.issues.find((issue) =>
      issue.code === "FAIRWAY_CONTINUITY" && (issue.metadata?.failingSegments?.length ?? 0) > 0,
    );
    return {
      canContinue: false,
      holeIndex,
      issue: summary.holes[holeIndex].issues[0] ?? evaluation.issues[0]?.title ?? "This hole",
      canShowFixOverlay: !!fairwayIssue,
    };
  }, [activeHoleEvaluation, activeHoleIndex, activeTutorial?.stage, costMult, course]);

  // Hole edit mode functions
  function enterHoleEditMode(holeIndex: number, teeSet: TeeSet = selectedTeeSet) {
    const hole = course.holes[holeIndex];
    const framingTee = getTeeBox(hole, teeSet) ?? TEE_SETS.map((set) => getTeeBox(hole, set)).find(Boolean) ?? null;
    setActiveHoleIndex(holeIndex);
    setHoleEditMode("hole");
    holeEditCameraManualRef.current = false; // Reset manual flag on entry
    // Missing markers are themselves an actionable validation failure. The
    // inspector remains useful for its placement controls even without a
    // camera framing pair.
    if (!framingTee || !hole.green) {
      setHoleEditCamera(null);
      return;
    }
    // Compute camera state with auto-fit (zoom = null)
    // Convert 12% of viewport to approximate tiles for padding
    const paddingPercent = 0.12;
    const paddingTiles = Math.max(2, Math.min(paneSize.width, paneSize.height) * paddingPercent / (tileSize || 16));
    const camera = computeHoleCamera(
      framingTee,
      hole.green,
      paddingTiles,
      null, // null = auto-fit
      paneSize.width,
      paneSize.height,
      course,
      hole,
      holeIndex,
      tileSize
    );
    setHoleEditCamera(camera);
  }

  function fitHole(preset: "fit" | "tee" | "landing" | "green" = "fit") {
    if (holeEditMode !== "hole") return;
    const hole = activeSetupCourse.holes[activeHoleIndex];
    if (!hole?.tee || !hole.green) return;
    
    const camera = computeZoomPreset(preset, activeSetupCourse, hole, activeHoleIndex, paneSize.width, paneSize.height, tileSize);
    if (camera) {
      holeEditCameraManualRef.current = true; // Mark as manually set
      setHoleEditCamera(camera);
    }
  }

  function exitHoleEditMode() {
    setHoleEditMode("global");
    setHoleEditCamera(null);
    setShowFixOverlay(false);
  }

  function navigateHole(delta: number) {
    const nextIndex = (activeHoleIndex + delta + 9) % 9;
    enterHoleEditMode(nextIndex);
  }

  const preparedValidateHoleRef = useRef<string | null>(null);
  useEffect(() => {
    if (activeTutorial?.stage !== "validate-hole" || tutorialValidation?.canContinue || tutorialValidation?.holeIndex == null) {
      preparedValidateHoleRef.current = null;
      if (activeTutorial?.stage === "validate-hole") setShowFixOverlay(false);
      return;
    }
    const key = `${activeTutorial.stage}:${tutorialValidation.holeIndex}`;
    if (preparedValidateHoleRef.current === key) return;
    preparedValidateHoleRef.current = key;
    setShowFixOverlay(false);
    enterHoleEditMode(tutorialValidation.holeIndex);
    // Activation is deliberately keyed to a stage/hole transition. Including
    // the event helper would re-run it on unrelated editor renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTutorial?.stage, tutorialValidation?.canContinue, tutorialValidation?.holeIndex]);

  function showTutorialFixOverlay() {
    if (!tutorialValidation?.canShowFixOverlay || tutorialValidation.holeIndex == null) return;
    if (activeHoleIndex !== tutorialValidation.holeIndex || holeEditMode !== "hole") {
      enterHoleEditMode(tutorialValidation.holeIndex);
    }
    setShowFixOverlay(true);
    // A second frame accounts for the lazy inspector mounting and responsive
    // reflow before the authoritative control is scrolled and focused.
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>('[data-tutorial-target="fix-overlay"]');
      target?.scrollIntoView({ block: "center", inline: "nearest" });
      target?.querySelector<HTMLInputElement>('input:not([disabled])')?.focus({ preventScroll: true });
    }));
  }

  // Update camera when pane size changes in hole edit mode (re-fit)
  // Only auto-fit on initial entry or pane size change, not when manually set
  useEffect(() => {
    if (holeEditMode === "hole" && !holeEditCameraManualRef.current) {
      const hole = course.holes[activeHoleIndex];
      if (hole.tee && hole.green && paneSize.width > 0 && paneSize.height > 0) {
        // Preserve current zoom if camera exists, otherwise auto-fit
        const currentZoom = holeEditCamera?.zoom ?? null;
        // Convert 12% of viewport to approximate tiles for padding
        const paddingPercent = 0.12;
        const paddingTiles = Math.max(2, Math.min(paneSize.width, paneSize.height) * paddingPercent / (tileSize || 16));
        const camera = computeHoleCamera(
          hole.tee,
          hole.green,
          paddingTiles,
          currentZoom, // preserve zoom if exists
          paneSize.width,
          paneSize.height,
          course,
          hole,
          activeHoleIndex,
          tileSize
        );
        // Legit effect-shaped sync: gated by holeEditCameraManualRef, a mutable
        // flag written from event handlers, so this can't be derived in render.
        setHoleEditCamera(camera);
      }
    }
  }, [paneSize.width, paneSize.height, tileSize, holeEditMode, activeHoleIndex]);

  // Keyboard shortcuts for hole edit mode
  useEffect(() => {
    if (holeEditMode !== "hole" || watchLandscape) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        exitHoleEditMode();
      } else if (e.key === "[" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        navigateHole(-1);
      } else if (e.key === "]" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        navigateHole(1);
      } else if (e.key === "f" || e.key === "F") {
        // Fit Hole shortcut (only when not in input/textarea)
        if (
          !(e.target instanceof HTMLInputElement) &&
          !(e.target instanceof HTMLTextAreaElement)
        ) {
          e.preventDefault();
          fitHole();
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [holeEditMode, activeHoleIndex, watchLandscape]);

  // Distress transition → bridge-loan prompt, via render adjustment (React's
  // documented "storing information from previous renders" pattern; avoids
  // setState-in-effect cascades).
  if (!world.isBankrupt) {
    const distressNow = world.distressWeeks ?? 0;
    if (distressNow !== prevDistress) {
      setPrevDistress(distressNow);
      if (prevDistress === 0 && distressNow > 0 && canTakeBridgeLoan(course, world, BALANCE)) {
        setShowBridgePrompt(true);
      }
      if (distressNow === 0) setShowBridgePrompt(false);
    }
  }

  // Peak cash/reputation tracking via render adjustment (same pattern).
  if (!world.isBankrupt && world.cash > peakCash) setPeakCash(world.cash);
  if (!world.isBankrupt && world.reputation > peakRep) setPeakRep(world.reputation);

  // Victory celebration fires once on the OPEN → WON transition (render
  // adjustment; restart/load reset prevOutcome so it can't re-fire).
  const objectiveOutcome: RunOutcome = world.campaign && !world.campaign.completed
    ? "OPEN"
    : world.objectives?.outcome ?? "OPEN";
  if (objectiveOutcome !== prevOutcome) {
    setPrevOutcome(objectiveOutcome);
    if (objectiveOutcome === "WON" && prevOutcome === "OPEN") setShowVictory(true);
  }

  // Career medal (ZKU-164): record the win once per run; replays keep the
  // best (earliest) week via the store.
  const objectivesOutcomeForRecord: RunOutcome = world.campaign
    ? world.campaign.completed ? "WON" : "OPEN"
    : world.objectives?.outcome ?? "OPEN";
  useEffect(() => {
    if (showVictory) void audio.playSting("celebration");
  }, [audio, showVictory]);

  useEffect(() => {
    if (objectivesOutcomeForRecord !== "WON") return;
    if (scenarioRecordedRef.current) return;
    if (world.mode !== "career" || !world.scenarioId) return;
    scenarioRecordedRef.current = true;
    const campaign = world.campaign;
    const chapter = campaign ? CAMPAIGN_CHAPTER_BY_ID.get(campaign.chapterId) : undefined;
    recordScenarioCompleted(world.scenarioId, {
      week: world.objectives?.wonWeek ?? world.week,
      cash: world.cash,
      medal: campaign?.medal,
      choices: campaign?.choices,
      rewards: chapter ? [...chapter.rewards] : undefined,
      epilogueFacts: campaign?.epilogueFacts,
    });
  }, [objectivesOutcomeForRecord, world]);

  useEffect(() => {
    const onProfileChange = () => {
      const next = loadAppProfile();
      setAppProfile(next);
      setAnimationsEnabled(next.graphics.animations);
      audio.syncVolumes(next.audio);
      if (next.advisorFrequency === "off") setAdvisorMessage(null);
      setAdvisorWake((value) => value + 1);
    };
    window.addEventListener("coursecraft-profile-change", onProfileChange);
    return () => window.removeEventListener("coursecraft-profile-change", onProfileChange);
  }, [audio]);

  useEffect(() => {
    if (screen !== "game" || activeTutorial || showTutorialOffer || advisorMessage || flow.modal || flow.paused
      || showVictory || showBridgePrompt || pendingWeekReport || activeCampaignScene || pendingMajorStory) return;
    if (Date.now() < advisorCooldownUntilRef.current) return;
    const frequency = loadAppProfile().advisorFrequency;
    if (frequency === "off") return;
    const previous = history.length >= 2 ? history[history.length - 2] : undefined;
    const next = advisorMessages(activeOperatingCourse, world, last, previous, t).find(
      (message) => allowsMessage(frequency, message) && !seenAdvisorMessages.has(message.id)
        && (message.holeIndex == null || workspace === "design")
    );
    if (next) {
      setAdvisorMessage(next);
    }
  }, [screen, activeTutorial, showTutorialOffer, advisorMessage, flow.modal, flow.paused, showVictory, showBridgePrompt, pendingWeekReport, activeCampaignScene, pendingMajorStory, activeOperatingCourse, world, last, history, advisorWake, seenAdvisorMessages, t, workspace]);

  function dismissAdvisor() {
    if (advisorMessage) {
      seenAdvisorMessages.add(advisorMessage.id);
      const profile = loadAppProfile();
      saveAppProfile({ ...profile, advisorSeen: [...seenAdvisorMessages].slice(-100) });
    }
    setAdvisorMessage(null);
    const frequency = loadAppProfile().advisorFrequency;
    const cooldown = frequency === "chatty" ? 8_000 : 18_000;
    advisorCooldownUntilRef.current = Date.now() + cooldown;
    window.setTimeout(() => setAdvisorWake((value) => value + 1), cooldown + 50);
  }

  function startFlyover() {
    if (appProfile.accessibility.reducedMotion) {
      setA11yMessage(t("flyover.disabled"));
      return;
    }
    if (advisorMessage) dismissAdvisor();
    setFlyoverNonce((value) => value + 1);
  }

  // Course name propagates to the browser tab (ZKU-162).
  useEffect(() => {
    document.title = screen === "game" ? `${course.name} — ${t("app.name")}` : t("app.name");
  }, [screen, course.name, t]);

  useEffect(() => {
    audioCameraCenterRef.current = audioCameraCenter;
  }, [audioCameraCenter]);

  const seasonalPresentation = useMemo(
    () => seasonalVisualState({ course, world, day: live.status.dayIndex, result: last }),
    [course, last, live.status.dayIndex, world],
  );

  // One app-state mapping owns music selection. Track files remain preload=none
  // until the first user gesture unlocks the manager.
  useEffect(() => {
    void audio.setMusicContext(musicContextFor({
      screen,
      viewMode: workspace === "design" ? "ARCHITECT" : "COZY",
      cash: world.cash,
      liveRunning: live.speed !== "paused",
      won: world.objectives?.outcome === "WON",
      theme: course.theme,
      playerRoundActive: !!activePlayerRound
        && activePlayerRound.phase !== "round_complete"
        && activePlayerRound.phase !== "conceded",
      tournamentTier: live.status.tournament?.tier
        ?? (activePlayerRound?.tournamentId
          ? currentPlayerTournament(world, activePlayerRound.tournamentId)?.tier
          : undefined),
      dayMinute: live.status.dayMinute,
    }));
  }, [
    activePlayerRound,
    audio,
    course.theme,
    live.speed,
    live.status.tournament?.tier,
    live.status.dayMinute,
    screen,
    workspace,
    world,
  ]);

  useEffect(() => {
    audio.setSurface(audioSurface);
    const worldAudioEnabled = worldAmbienceEnabledFor(audioSurface);
    const worldAudioPaused = worldAudioEnabled && (flow.paused || live.speed === "paused");
    audio.setPaused(worldAudioPaused);
    audio.setAmbientMix(ambientMixFor({
      course,
      center: audioCameraCenter,
      dayMinute: live.status.dayMinute,
      visibleGolfers: live.status.onCourse,
      paused: worldAudioPaused,
      enabled: worldAudioEnabled,
      seasonalVisualState: seasonalPresentation,
    }));
  }, [
    audio,
    audioCameraCenter,
    course,
    flow.paused,
    live.speed,
    live.status.dayIndex,
    live.status.dayMinute,
    live.status.onCourse,
    audioSurface,
    seasonalPresentation,
    world,
  ]);

  // THE new-run path (ZKU-162): every fresh run goes through createNewGame
  // (or createScenarioGame for career runs) and then this shared reset.
  function prepareTutorialPaintCorridor() {
    selectWorkspace("design");
    setPhotoMode(false);
    setViewMode("ARCHITECT");
    activateTerrainEditing("curve", "fairway");
  }

  function prepareOpeningImprovement() {
    selectWorkspace("design");
    setPhotoMode(false);
    activateTerrainEditing("curve", "fairway");
    setShowShotPlan(false);
  }

  function beginTutorial(tutorialCourse = course, tutorialWorld = world) {
    const observedCompletedRounds = live.getSnapshot()?.state.observedRounds?.filter((round) =>
      round.completed && round.holesTotal > 0 && round.holesPlayed >= round.holesTotal
    ).length ?? 0;
    const progress = resumeTutorialProgress(tutorialProgress, tutorialCourse, tutorialWorld, observedCompletedRounds);
    prepareTutorialPaintCorridor();
    setTutorialProgress(progress);
    saveTutorialProgress(progress);
    updateAppProfile({ tutorialOffered: true });
    setGolfopediaEntry(undefined);
    setAdvisorMessage(null);
    setShowTutorialOffer(false);
  }

  function restartTutorial() {
    const observedCompletedRounds = live.getSnapshot()?.state.observedRounds?.filter((round) =>
      round.completed && round.holesTotal > 0 && round.holesPlayed >= round.holesTotal
    ).length ?? 0;
    const progress = restartTutorialProgress(tutorialProgress, course, world, observedCompletedRounds);
    prepareTutorialPaintCorridor();
    setTutorialProgress(progress);
    saveTutorialProgress(progress);
  }

  function finishTutorial(progress: TutorialProgress) {
    setTutorialProgress(progress);
    setTeeSetupPrompt(null);
    saveTutorialProgress(progress);
    const completed = progress.completion === "creative" || progress.completion === "full";
    updateAppProfile({ tutorialOffered: true, tutorialCompleted: completed || loadAppProfile().tutorialCompleted });
    setShowTutorialOffer(false);
    void autosave({ course, world: gameSession.getState().world, history, records, live: live.getSnapshot(), camera: readSaveCamera(), tutorial: progress });
    checkAchievements(records);
  }

  function startRun(newCourse: typeof course, newWorld: typeof world) {
    savedCameraRef.current = undefined;
    setRestoredCamera(null);
    beforeWatchSpeed.current = null;
    setFirstWatch("offer");
    setFollowSelected(false);
    trainingCommandRef.current = null;
    publicWeekReviewRef.current = null;
    setWatchGroup(null);
    setFrontNineAcknowledged(false);
    openingPeak.current = 0;
    setOpenedHole(undefined);
    setDismissedFlag(null);
    setTutorialMilestoneQueue([]);
    setAchievementQueue([]);
    const worldWithPlayerPro = newWorld.playerPro ? newWorld : {
      ...newWorld,
      playerPro: createDefaultPlayerPro({ seed: newWorld.runSeed, name: newWorld.founderName }),
    };
    releasePrivateRatingScoringOwner();
    dispatch({ type: "NEW_GAME", course: newCourse, world: worldWithPlayerPro });
    markClean();
    setHistory([]);
    sculptedRef.current = false;
    const freshRecords = emptyCourseRecords(newCourse.holes.length);
    recordsRef.current = freshRecords;
    setRecords(freshRecords);
    setLast(undefined);
    setPendingWeekReport(null);
    setTutorialProgress(null);
    saveTutorialProgress(null);
    activateTerrainEditing("curve", "fairway");
    if (newWorld.mode !== "career" && !newCourse.holes.some(hole => hole.tee || hole.green)) {
      setEditorMode("HOLE_WIZARD");
    }
    setActiveHoleIndex(0);
    setWizardStep("TEE");
    setDraftTee(null);
    setDraftGreen(null);
    setCapital({ spent: 0, refunded: 0, byTerrainSpent: {}, byTerrainTiles: {} });
    setPaintFeedback(null);
    setShowLandOffice(false);
    setSelectedParcelId(newCourse.estate?.starterParcelId ?? null);
    setObstacleType("tree");
    setDecorationKind("bench");
    setDecorationAction("place");
    setFlyoverNonce(0);
    setPeakCash(newWorld.cash);
    setPeakRep(newWorld.reputation);
    setShowBridgePrompt(false);
    setPrevDistress(0);
    legacyAwardedRef.current = false;
    scenarioRecordedRef.current = false;
    setPrevOutcome("OPEN");
    setShowVictory(false);
    setShowPlayerPro(false);
    setPlayerShotAim(null);
    if (!loadAppProfile().tutorialOffered) setShowTutorialOffer(true);
  }

  useEffect(() => {
    if (screen !== "game" || !tutorialProgress) return;
    const sequence = ++tutorialSaveSequenceRef.current;
    setTutorialSaveStatus("saving");
    const timer = window.setTimeout(() => {
      const current = gameSession.getState();
      void autosave({
        course: current.course,
        world: current.world,
        history: historyRef.current,
        records: recordsRef.current,
        live: getLiveSnapshot(), camera: readSaveCamera(),
        tutorial: tutorialProgress,
      }).then(() => {
        if (tutorialSaveSequenceRef.current === sequence) setTutorialSaveStatus("saved");
      });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [screen, course, gameSession, tutorialProgress, getLiveSnapshot, readSaveCamera]);

  // Milestones and resumed saves reconcile from authoritative course state,
  // rather than relying on one-shot hole-completion events that may already
  // have fired. The pure reconciler records each 3/6/9 receipt once.
  useEffect(() => {
    if (screen !== "game" || !tutorialProgress) return;
    const reconciled = reconcileTutorialSession(tutorialProgress, course, viewMode);
    if (reconciled.progress === tutorialProgress) return;
    const priorMilestones = new Set(tutorialProgress.receipts.milestones.map((receipt) => receipt.holes));
    const milestones = reconciled.progress.receipts.milestones.filter((receipt) => !priorMilestones.has(receipt.holes)).map((receipt) => receipt.holes);
    if (milestones.length) setTutorialMilestoneQueue((queue) => [...queue, ...milestones.filter((holes) => !queue.includes(holes) && (holes !== 9 || !frontNineAcknowledged))]);
    setTutorialProgress(reconciled.progress);
    saveTutorialProgress(reconciled.progress);
    const nextStep = tutorialStep(reconciled.progress);
    if (reconciled.progress.active) setA11yMessage(`${t(nextStep.titleKey)}. ${t(nextStep.bodyKey)}`);
  }, [course, frontNineAcknowledged, screen, t, tutorialProgress, viewMode]);

  useEffect(() => {
    if (screen !== "game" || !tutorialProgress?.receipts.preview.rewardReceipt) return;
    const transaction = reconcileTutorialRewardTransaction(tutorialProgress, course, world);
    if (transaction.world !== world) setWorld(() => transaction.world);
    if (transaction.progress !== tutorialProgress) {
      setTutorialProgress(transaction.progress);
      saveTutorialProgress(transaction.progress);
    }
  }, [course, screen, setWorld, tutorialProgress, world]);

  useEffect(() => {
    if (
      screen !== "game"
      || !activeTutorial
      || activeTutorial.stage !== "paint-fairway"
    ) return;
    prepareTutorialPaintCorridor();
    // The lesson transition or loaded step is the only trigger. Keeping these
    // controls authoritative prevents an older selection from making the
    // fairway-painting lesson impossible.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, activeTutorial?.stage]);

  // `goals` overrides the mode's default goal set (defeat-retry keeps a
  // run's exact goals).
  function restartRun(setup: GameSetup, goals?: GoalDefinition[] | null) {
    setRestoringPlayerFlight(false);
    debugLog('[Performance] Starting new game...');
    const start = performance.now();
    const { course: newCourse, world: newWorld } = createNewGame(setup, goals);
    debugLog('[Performance] Wild land generated in', performance.now() - start, 'ms');
    live.restoreSnapshot(undefined);
    startRun(newCourse, newWorld);
  }

  // Career (ZKU-164): scenarios build their run from the authored definition.
  function startScenario(scenario: ScenarioDefinition) {
    setPendingLoadingContext(neutralLoadingBiomeContext(scenario.theme));
    flowDispatch({ type: "BEGIN_LOADING", label: t("scenario.preparing", { name: t(scenario.nameKey) }) });
    window.setTimeout(() => {
      recordScenarioAttempt(scenario.id);
      const { course: newCourse, world: newWorld } = createScenarioGame(scenario);
      live.restoreSnapshot(undefined);
      startRun(newCourse, newWorld);
      live.setSpeed(appProfile.gameplay.defaultGameSpeed);
      setPendingLoadingContext(null);
      flowDispatch({ type: "ENTER_GAME" });
    }, 0);
  }

  /** GameSetup matching the CURRENT run, for retry-same-seed / new-seed. */
  function currentRunSetup(seed: number): GameSetup {
    return {
      mode: world.mode ?? "sandbox",
      courseName: course.name,
      founderName: world.founderName,
      seed,
      theme: course.theme ?? "parkland",
      starterWoodland: world.starterWoodland === true,
      woodlandVersion: world.woodlandVersion ?? 1,
      experienceProfile: world.experienceProfile ?? "classic",
      economicPressure,
      priceBook: world.priceBook,
      playerPro: world.playerPro ? {
        name: world.playerPro.identity.name,
        appearance: world.playerPro.identity.appearance,
        handedness: world.playerPro.identity.handedness,
        background: world.playerPro.identity.background,
      } : undefined,
    };
  }

  function quickStartSetup(): GameSetup {
    return {
      mode: "sandbox",
      courseName: generateCourseName(),
      seed: import.meta.env.MODE === "e2e" ? 424242 : (Date.now() % 1_000_000) | 0,
      theme: "parkland",
      starterWoodland: true,
      experienceProfile: "relaxed",
      economicPressure: "friendly",
      priceBook: newGamePrices("friendly"),
    };
  }

  const [canLoadFromMenu, setCanLoadFromMenu] = useState(false);
  useEffect(() => {
    // Slot store (incl. migrated legacy save) drives the menu's Load button.
    let alive = true;
    void import("./utils/saveStore").then(({ listSlots }) =>
      listSlots().then((slots) => {
        if (alive) setCanLoadFromMenu(slots.length > 0 || hasLegacySave());
      })
    );
    return () => {
      alive = false;
    };
  }, [screen]);

  function applyLoadedGame(loaded: SavePayload): boolean {
    if (!saveAvailableInEdition(loaded)) {
      setPaintFeedback(t("demo.saveRejected"));
      return false;
    }
    trainingCommandRef.current = null;
    publicWeekReviewRef.current = null;
    setWatchGroup(null);
    setFrontNineAcknowledged(false);
    openingPeak.current = 0;
    setOpenedHole(undefined);
    setDismissedFlag(null);
    setTutorialMilestoneQueue([]);
    setAchievementQueue([]);
    recordBugAction({ type: "LOAD_GAME", course: loaded.course, world: loaded.world });
    setPathWidthDraft(null);
    setSelectedSurfaceFeatureId(null);
    setTerrainTool("curve");
    editorHistoryRef.current = emptyEditorEditHistory();
    setHoleEditCamera(null);
    setMinimapJump(null);
    savedCameraRef.current = loaded.camera;
    setRestoredCamera(loaded.camera ? { ...loaded.camera } : null);
    const restored = gameSession.restore(loaded);
    live.restoreSnapshot(loaded.live, restored.world.week);
    beforeWatchSpeed.current = null;
    const resumeFollow = loaded.live?.followSelected ?? Boolean(loaded.live?.focusedShot);
    setFirstWatch(resumeFollow ? "dismissed" : "offer");
    setFollowSelected(resumeFollow);
    const loadedHistory = loaded.history ?? [];
    historyRef.current = loadedHistory;
    setHistory(loadedHistory);
    const lastReport = loadedHistory.at(-1);
    setLast(lastReport);
    const trainingTime = loaded.live?.trainingTime;
    const report = loaded.live?.weekReportPending ?? (trainingTime
      ? { week: trainingTime.completedWeek, resumeSpeed: trainingTime.resumeSpeed } : undefined);
    setPendingWeekReport(report && lastReport
      ? { week: report.week, result: lastReport, resumeSpeed: loaded.world.isBankrupt ? "paused" : report.resumeSpeed }
      : null);
    const loadedRecords = loaded.records ?? emptyCourseRecords(loaded.course.holes.length);
    recordsRef.current = loadedRecords;
    setRecords(loadedRecords);
    // Loading a finished run must not replay the celebration or re-record
    // the medal (the store keeps best results anyway).
    setPrevOutcome(loaded.world.objectives?.outcome ?? "OPEN");
    setShowVictory(false);
    scenarioRecordedRef.current = loaded.world.campaign?.completed ?? loaded.world.objectives?.outcome === "WON";
    setTutorialProgress(loaded.tutorial ?? null);
    saveTutorialProgress(loaded.tutorial ?? null);
    const loadedRound = loaded.world.playerPro?.activeRound;
    // Resume the saved cursor only after its first populated course frame.
    // Asset, worker and GPU setup must not consume the remaining flight.
    setRestoringPlayerFlight(loadedRound?.phase === "flight");
    setShowPlayerPro(false);
    setPlayerShotAim(loadedRound
      ? caddieRecommendation(loadedRound, loaded.world.playerPro!.skills).aim
      : null);
    if (loadedRound) {
      playerRoundResumeSpeedRef.current = loaded.live?.speed === "paused" ? "1x" : loaded.live?.speed ?? "1x";
      live.setSpeed("paused");
    }
    if (loaded.tutorial?.active && loaded.tutorial.opening) {
      if (!loaded.tutorial.opening.returnTo) live.setSpeed("paused");
      if (loaded.tutorial.stage === "improve-hole") prepareOpeningImprovement();
    }
    if (loaded.tutorial?.active && (loaded.tutorial.stage === "place-hole" || loaded.tutorial.stage === "public-three")) {
      const finished = loaded.tutorial.stage === "place-hole" ? loaded.course.holes.findIndex(hole => hole.tee && hole.green) : -1;
      const nextIncompleteHole = finished >= 0 ? finished : loaded.course.holes.findIndex((hole) => !hole.tee || !hole.green);
      if (nextIncompleteHole >= 0) {
        setActiveHoleIndex(nextIncompleteHole);
        setEditorMode("HOLE_WIZARD");
        const restored = loaded.course.holes[nextIncompleteHole];
        setWizardStep(restored.tee ? restored.green ? "CONFIRM" : "GREEN" : "TEE");
        setDraftTee(restored.tee);
        setDraftGreen(restored.green);
      }
    }
    markClean();
    return true;
  }

  useEffect(() => {
    function deriveTextRatings() {
      const hasExpandedSetup = course.holes.some((hole) => hole.teeBoxes?.forward || hole.teeBoxes?.championship || hole.pinPositions?.B || hole.pinPositions?.C);
      const textMemberRating = computeCourseRatingAndSlope(activeOperatingCourse);
      const tournamentReadiness = Object.fromEntries((["local", "regional", "championship"] as const).map((tier) => {
        const result = evaluateTournamentCourseQualification(activeOperatingCourse, tier);
        return [tier, { eligible: result.eligible, teeSet: result.teeSet, pinRotation: result.pinRotation, rating: result.rating, slope: result.slope, completeRotations: result.completeRotations, blockers: result.requirements.filter((item) => !item.passed).map((item) => ({ id: item.id, current: item.current, required: item.required })) }];
      }));
      const textTeeRatings = hasExpandedSetup
        ? computeRatingsByTee(activeOperatingCourse)
        : {
            forward: { courseRating: 0, slope: 55, effectiveYardage: 0, setupComplete: false, rotationDeltas: {} },
            member: { courseRating: textMemberRating.courseRating, slope: textMemberRating.slope, effectiveYardage: 0, setupComplete: false, rotationDeltas: {} },
            championship: { courseRating: 0, slope: 55, effectiveYardage: 0, setupComplete: false, rotationDeltas: {} },
          };
      return { textTeeRatings, tournamentReadiness };
    }
    // Derive these from the captured course only if someone reads the text.
    let textRatings: ReturnType<typeof deriveTextRatings> | undefined;
    const getTextRatings = () => (textRatings ??= deriveTextRatings());
    function deriveTextCare() {
      const textSurfaceCareSummary = surfaceCareConditionSummary(course);
      const textGreenKeeping = greenKeepingOverview(course, world);
      const textSurfaceCareEvidence = observedSurfaceCareEvidence(course);
      const textSurfaceCarePresentation = surfaceCarePresentationSummary({
        course,
        quality: resolvedGraphicsQuality,
        seed: world.runSeed,
        reducedMotion: appProfile.accessibility.reducedMotion || !effectiveAnimations,
      });
      return { textSurfaceCareSummary, textGreenKeeping, textSurfaceCareEvidence, textSurfaceCarePresentation };
    }
    let textCare: ReturnType<typeof deriveTextCare> | undefined;
    const getTextCare = () => (textCare ??= deriveTextCare());
    function viewportText() {
      const view = minimapViewport.getSnapshot();
      return {
        center: view?.center ?? audioCameraCenter,
        zoom: view?.zoom ?? null,
        rotation: view?.rotation ?? 0,
        visibleEstateBounds: view?.bounds ?? null,
      };
    }
    function textActiveRoute() {
      const score = readActiveHoleScore();
      const route = activeShotRoute ?? presentCompleteShotRoute(score);
      return route ? {
        teeSet: selectedTeeSet,
        pinRotation: activeHoleAuthorityCourse.activePinRotation ?? "A",
        tee: activeHoleAuthorityCourse.holes[activeHoleIndex]?.tee ?? null,
        pin: activeHoleAuthorityCourse.holes[activeHoleIndex]?.green ?? null,
        par: score?.par ?? null,
        fullShots: route.fullShots,
        segments: route.fullShots,
        semanticTargets: route.destinations.length,
        geometrySamples: route.geometry.length,
        expectedPutts: route.expectedPutts,
        plannedStrokes: route.plannedStrokes,
      } : null;
    }
    // The debug reader and rendered positions must observe the same live cursor.
    // Copying a whole field of 18-hole itineraries at each HUD update can
    // block several frames even when nobody requests a text report.
    const renderTextData = (
      { textSurfaceCareSummary, textGreenKeeping, textSurfaceCareEvidence, textSurfaceCarePresentation }: ReturnType<typeof deriveTextCare>,
      shotEvidenceInputsById = live.captureShotEvidenceInputs(),
    ) => ({
      coordinateSystem: "tile coordinates; origin top-left, +x right, +y down",
      screen,
      screenBase: flow.base,
      modal: flow.modal,
      paused: flow.paused,
      workspace,
      mode: world.mode,
      experience: {
        profile: world.experienceProfile ?? "classic",
        economicPressure,
      },
      tutorialStep: activeTutorial ? tutorialStepIndex(activeTutorial) : null,
      onboarding: {
        authorityHashes: {
          course: hashCanonicalValue(course),
          world: hashCanonicalValue(world),
          rewardLedger: hashCanonicalValue(world.onboardingRewards ?? null),
        },
        carrierVersion: tutorialProgress?.version ?? null,
        active: tutorialProgress?.active ?? false,
        stage: tutorialProgress?.stage ?? null,
        profile: tutorialProgress?.profile ?? null,
        completion: tutorialProgress?.completion ?? null,
        opening: tutorialProgress?.opening ?? null,
        orderedShots: openingShots(openingEvidence).map(({ golferName, shotId, shot }) => ({
          name: golferName, id: shotId, number: shot.shotNumber, club: shot.club,
          from: shot.from, landing: shot.landing, rest: shot.rest, penalties: shot.penaltyStrokes,
        })),
        openingPlayback: openingMarker ? {
          previewId: openingMarker.previewId,
          shotId: openingMarker.shotId,
          golferId: openingMarker.golferId,
          golferName: openingMarker.golferName,
          index: openingMarker.index,
          total: openingMarker.total,
          progress: Number(openingMarker.progress.toFixed(3)),
          club: openingMarker.shot.club,
          motionSource: openingMarker.shot.motion ? "committed" : "legacy",
          phase: openingMarker.pose?.phase,
          collision: openingMarker.shot.motion?.flight?.collision.kind,
          contactSurface: openingMarker.shot.contact,
          groundSteps: openingMarker.shot.motion?.groundTiming?.steps.at(-1),
          heightPx: openingMarker.pose?.heightPx,
          hops: openingMarker.shot.motion?.rebound?.hops.length ?? 0,
          terminal: openingMarker.shot.motion?.events.at(-1)?.kind,
          from: openingMarker.shot.from,
          pair: openingMarker.pair,
          addressProgress: openingMarker.addressProgress,
          transferProgress: openingMarker.transferProgress,
          partner: openingMarker.partner,
          golfer: openingMarker.golfer,
          ball: openingMarker.ball,
          landing: openingMarker.landing,
          rest: openingMarker.rest,
          running: openingPlaybackUi.running,
          speed: openingPlaybackUi.speed,
          following: openingPlaybackUi.following,
          reducedMotion: appProfile.accessibility.reducedMotion,
        } : null,
        preview: tutorialProgress?.receipts.preview.evidence ? {
          id: tutorialProgress.receipts.preview.evidence.id,
          holeId: tutorialProgress.receipts.preview.evidence.holeId,
          group: tutorialProgress.receipts.preview.evidence.group.map((golfer) => ({
            name: golfer.name,
            strokes: golfer.strokes,
            par: golfer.par,
            reaction: golfer.reaction,
            thought: golfer.thought,
            shots: golfer.shots.length,
            shotEvidence: golfer.shots.map((shot) => ({ id: shot.id ?? null, number: shot.shotNumber, club: shot.club, intent: shot.intent, from: shot.from, landing: shot.landing, rest: shot.rest, lieAfter: shot.lieAfter, penalties: shot.penaltyStrokes })),
          })),
        } : null,
        reward: tutorialProgress?.receipts.preview.rewardReceipt ?? null,
        milestones: tutorialProgress?.receipts.milestones.map((receipt) => receipt.holes) ?? [],
        jitQueue: tutorialProgress?.jitQueue ?? [],
        publicOperation: {
          unlocked: tutorialPublicThreeHoleOperation(tutorialProgress, appProfile.tutorialCompleted, world),
          validHoles: validHoleCount(course),
        },
      },
      course: {
        name: course.name,
        theme: course.theme ?? "parkland",
        width: course.width,
        height: course.height,
        smoothSurfaceFeatures: course.surfaceIntent?.features.length ?? 0,
        surfaceFeatures: (course.surfaceIntent?.features ?? []).map((feature) => ({
          id: feature.id,
          terrain: feature.terrain,
          kind: feature.geometry.kind,
          coverage: feature.coverage.length,
          renderRings: feature.renderRings?.length ?? 0,
        })),
        surfaceCare: {
          version: course.surfaceCare?.version ?? null,
          cellSize: course.surfaceCare?.cellSize ?? 8,
          lastAdvancedAbsoluteDay:
            course.surfaceCare?.lastAdvancedAbsoluteDay ?? null,
          ...textSurfaceCareSummary,
          presentation: textSurfaceCarePresentation,
          evidence: textSurfaceCareEvidence.map((zone) => ({
            key: zone.key,
            surfaceId: zone.surfaceId,
            cell: [zone.cellX, zone.cellY],
            terrain: zone.terrain,
            tiles: zone.tiles,
            effectiveTerrain: zone.effectiveTerrain,
            turfHealth: zone.turfHealth,
            mowingQuality: zone.mowingQuality,
            moisture: zone.moisture,
            wear: zone.wear,
            serviceRatio: zone.serviceRatio,
            repairRequired: zone.repairRequired,
            action: zone.action,
          })),
        },
        greenKeeping: {
          program: course.greenProgram?.preset ?? "balanced",
          explicitAdvancedControls: textGreenKeeping.explicitAdvancedControls,
          targets: {
            speedFeet: course.greenProgram?.targetSpeedFeet ?? 9.5,
            firmness: course.greenProgram?.targetFirmness ?? 0.5,
            mowingHeightMillimeters: course.greenProgram?.mowingHeightMillimeters ?? 3.5,
            rollingPasses: course.greenProgram?.rollingPasses ?? 1,
            irrigationTarget: course.greenProgram?.irrigationTarget ?? 0.58,
          },
          realized: {
            speedFeet: textGreenKeeping.realizedSpeedFeet,
            firmness: textGreenKeeping.realizedFirmness,
            health: textGreenKeeping.averageHealth,
            moisture: textGreenKeeping.averageMoisture,
            compaction: textGreenKeeping.averageCompaction,
            wear: textGreenKeeping.averageWear,
          },
          delivery: {
            requiredWeeklyBudget: textGreenKeeping.requiredWeeklyBudget,
            allocatedDailyBudget: textGreenKeeping.allocatedDailyBudget,
            requiredDailyBudget: textGreenKeeping.requiredDailyBudget,
            staffCoverage: textGreenKeeping.staffCoverage,
          },
          tradeoffs: {
            paceMinutesDelta: textGreenKeeping.paceMinutesDelta,
            satisfactionDelta: textGreenKeeping.satisfactionDelta,
          },
        },
        holesOpen: course.holes.filter((hole) => hole.tee && hole.green).length,
        terrainCounts: course.tiles.reduce((counts, terrain) => ({ ...counts, [terrain]: (counts[terrain] ?? 0) + 1 }), {} as Partial<Record<Terrain, number>>),
        obstacleCounts: course.obstacles.reduce((counts, obstacle) => ({ ...counts, [obstacle.type]: (counts[obstacle.type] ?? 0) + 1 }), {} as Partial<Record<ObstacleType, number>>),
        decorations: (course.decorations ?? []).map((decoration) => ({ kind: decoration.kind, x: decoration.x, y: decoration.y, rotation: decoration.rotation, span: decoration.span ?? null })),
        activePinRotation: course.activePinRotation ?? "A",
        teeRatings: Object.fromEntries(Object.entries(getTextRatings().textTeeRatings).map(([teeSet, summary]) => [teeSet, { rating: summary.courseRating, slope: summary.slope, yardage: summary.effectiveYardage, complete: summary.setupComplete, deltas: summary.rotationDeltas }])),
        holeSetups: course.holes.map((hole) => ({ teeBoxes: hole.teeBoxes ?? { member: hole.tee }, pinPositions: hole.pinPositions ?? { A: hole.green }, parByTee: Object.fromEntries(TEE_SETS.map((teeSet) => [teeSet, getParSetting(hole, teeSet)])) })),
        courseManagerOpen: showCourseManager,
        activeCourseId: activeLayout.id,
        layouts: normalizeCourseLayouts(course).layouts!.map((layout) => ({ id: layout.id, name: layout.name, state: layout.state, greenFee: layout.greenFee, roundLength: layout.roundLength, draftHoleIds: layout.draftHoleIds, publishedHoleIds: layout.publishedHoleIds })),
        architecture: architectureReport ? { total: architectureReport.total, components: Object.fromEntries(Object.entries(architectureReport.components).map(([id, item]) => [id, { score: item.score, weight: item.weight, raw: item.raw }])), warnings: architectureReport.warnings.map((warning) => ({ id: warning.id, kind: warning.kind, holeIds: warning.holeIds, location: warning.location, measurement: warning.measurement })) } : null,
        estate: course.estate ? {
          generationVersion: course.estate.generationVersion,
          ownedParcelIds: course.estate.ownedParcelIds,
          landOfficeOpen: showLandOffice,
          selectedParcelId,
          parcels: course.estate.parcels.map((parcel) => ({ id: parcel.id, name: parcel.name, center: parcel.center, acreage: parcel.acreage, traits: parcel.traits, adjacent: parcel.adjacentParcelIds, owned: course.estate!.ownedParcelIds.includes(parcel.id), affordable: world.cash >= parcelPrice(course.estate!, parcel, world.priceBook), price: parcelPrice(course.estate!, parcel, world.priceBook) })),
        } : null,
        property: (() => {
          const summary = propertySummary(course, world);
          return {
            panelOpen: showPropertyManagement,
            accessCapacity: summary.accessCapacity,
            assets: summary.assets.map((asset) => ({
              id: asset.id,
              kind: asset.kind,
              tier: asset.tier,
              surface: asset.surface ?? null,
              condition: asset.condition,
              capacity: asset.capacity,
              price: asset.price,
              x: asset.x,
              y: asset.y,
              open: asset.enabled,
              hours: [asset.openHour ?? 7, asset.closeHour ?? 20],
              upkeep: asset.upkeepPolicy ?? "standard",
              constructionDays: asset.constructionDaysRemaining ?? 0,
              modules: asset.modules?.filter((module) => module.enabled).map((module) => module.kind) ?? [],
              lastDay: asset.lastDay ?? null,
              tenure: asset.tenure ?? "operating",
              developmentId: asset.developmentId ?? null,
              mitigation: asset.mitigationKind ? { kind: asset.mitigationKind, height: asset.coverageHeight ?? 0 } : null,
              route: asset.route?.points ?? [],
              pedestrianRoute: asset.pedestrianRoute?.points ?? [],
            })),
            professionals: summary.enterprise.professionals.length,
            membership: summary.enterprise.membership,
            reservations: summary.enterprise.reservations.length,
            reservationDetails: summary.enterprise.reservations.map((reservation) => ({
              id: reservation.id,
              propertyId: reservation.assetId,
              package: reservation.package,
              status: reservation.status ?? "booked",
              segment: reservation.travelerSegment ?? "tourist",
              rooms: reservation.roomCount ?? 1,
              guests: reservation.partySize ?? 1,
              checkIn: [reservation.checkInWeek ?? reservation.week, reservation.checkInDay ?? 0],
              checkOut: [reservation.checkOutWeek ?? reservation.week, reservation.checkOutDay ?? 6],
              transport: reservation.transportMode ?? "self_drive",
              itinerary: reservation.entitlements?.map((entitlement) => ({ kind: entitlement.kind, status: entitlement.status ?? (entitlement.redeemed ? "fulfilled" : "pending") })) ?? [],
              folioTotal: (reservation.folio ?? []).reduce((sum, item) => sum + item.amount, 0),
              refund: reservation.refund ?? 0,
            })),
            resort: summary.resortMetrics,
            outings: summary.enterprise.outings.filter((outing) => outing.status === "scheduled").length,
            occupiedHomes: summary.occupiedHomes,
            complaints: summary.openComplaints,
            communitySatisfaction: summary.communitySatisfaction,
            developments: summary.developments.map((development) => ({ id: development.id, assetId: development.assetId, strategy: development.strategy, status: development.status, constructionDays: development.constructionDaysRemaining, releaseDays: development.releaseDaysRemaining, unitIds: development.unitIds })),
            units: summary.units.map((unit) => ({ id: unit.id, developmentId: unit.developmentId, status: unit.status, tenure: unit.tenure, householdId: unit.householdId ?? null, marketValue: unit.marketValue, rent: unit.weeklyRent ?? 0 })),
            easements: summary.easements.map((easement) => ({ id: easement.id, kind: easement.kind, protected: easement.protected, bounds: [easement.x, easement.y, easement.width, easement.height] })),
            safety: { score: summary.safety.score, eligibility: summary.safety.eligibility, expected: summary.safety.expectedExposure, outlier: summary.safety.outlierExposure, mitigation: summary.safety.mitigation, setback: summary.safety.measuredSetback, heatCells: summary.safety.heatmap.length, blockingReasons: summary.safety.blockingReasons, policy: summary.safetyPolicy },
            households: summary.enterprise.residents.map((resident) => ({ id: resident.id, home: resident.unitIds?.[0] ?? resident.assetId, archetype: resident.archetype ?? "resident", satisfaction: resident.satisfaction, complaints: resident.complaints, advocacy: resident.advocacy ?? 0, opposition: resident.opposition ?? 0 })),
            complaintDetails: summary.enterprise.complaints.slice(-10).map((complaint) => ({ id: complaint.id, source: complaint.source, severity: complaint.severity, recurrence: complaint.recurrence, status: complaint.status, sourceId: complaint.sourceId ?? null })),
            claims: summary.enterprise.claims.slice(-10).map((claim) => ({ id: claim.id, incidentId: claim.incidentId, status: claim.status, damage: claim.damage, playerPayment: claim.playerPayment, insurerPayment: claim.insurerPayment, priorWarnings: claim.priorWarnings })),
            insurance: summary.enterprise.insurance,
            recentRevenue: summary.recentRevenue,
            recentCosts: summary.recentCosts,
            incidents: summary.enterprise.incidents.slice(-5),
          };
        })(),
      },
      camera: {
        ...viewportText(),
        viewMode,
        renderer: "pixi",
        regionalSurround: true,
        reference: m52ReferenceCamera ? {
          id: m52ReferenceCamera.id,
          view: m52ReferenceCamera.view,
          focus: m52ReferenceCamera.focus,
          expectedCenter: m52ReferenceCamera.center,
          expectedZoom: m52ReferenceCamera.zoom,
          expectedRotation: m52ReferenceCamera.rotation * 90,
        } : null,
      },
      simulation: { watchedShot: live.getWatchedShot(), advancing: live.advancing, speed: live.speed, dayMinute: live.status.dayMinute, clock: live.status.clockLabel, onCourse: live.status.onCourse, roundsToday: live.status.roundsToday, arrivalsRemaining: live.status.arrivalsRemaining, weekReport: pendingWeekReport ? { week: pendingWeekReport.week, profit: pendingWeekReport.result.profit, weather: pendingWeekReport.result.weatherSummary ?? null } : null, overviewOpen: showLiveOverview, following: followSelected ? live.selectedId : null, pace: live.status.pace, golfers: live.status.golfers.map((golfer) => ({ id: golfer.id, courseId: golfer.courseId, currentHoleId: golfer.currentHoleId, scoreToPar: golfer.scoreToPar })) },
      seasons: (() => {
        const state = seasonalState(world, course, live.status.dayIndex);
        return {
          panelOpen: showSeasonsLegacy,
          calendar: seasonalPresentation.climate.calendar,
          weather: seasonalPresentation.weather,
          modifiers: seasonalPresentation.modifiers,
          forecast: state.forecast,
          charter: state.charter,
          automation: state.automation,
          operations: state.operations,
          yearbooks: state.yearbooks.map((book) => ({ id: book.id, year: book.year, charter: book.charter, awards: book.awards, ranking: book.rankings.find((ranking) => ranking.player)?.rank ?? null, dismissed: book.dismissed })),
          timelineEntries: state.timeline.length,
          hallOfFame: state.hallOfFame.length,
          presentation: {
            climate: seasonalPresentation.climate,
            weather: seasonalPresentation.weather,
            modifiers: seasonalPresentation.modifiers,
            condition: seasonalPresentation.condition,
            maintenance: seasonalPresentation.maintenance,
            activeLayers: seasonalPresentation.activeLayers,
            renderer: seasonalPresentation.renderer,
            audio: seasonalPresentation.audio,
            terrain: seasonalTerrainSummary(
              seasonalPresentation,
              resolvedGraphicsQuality,
              appProfile.accessibility.colorVision,
              appProfile.accessibility.reducedMotion,
            ),
          },
        };
      })(),
      systemControl: systemControlEnvelope(world),
      economy: { cash: world.cash, reputation: world.reputation, condition: world.isBankrupt ? "bankrupt" : course.condition },
      architectureReview: ((architectureReview: ArchitectureReviewData) => ({
        panelOpen: showArchitectureReview,
        filters: architectureReview.filters,
        status: architectureReview.status,
        currentEvidence: architectureReview.currentEvidence,
        historicalEvidence: architectureReview.historicalEvidence,
        strategic: {
          score: architectureReview.strategic.summary.total,
          fairnessFloor: architectureReview.strategic.summary.fairnessFloor,
          genuineChoice: architectureReview.strategic.summary.genuineChoice,
          opportunityRotation: architectureReview.strategic.summary.opportunityRotation,
          recommendations: architectureReview.recommendations.length,
        },
        selectedTraceId: architectureReview.selectedTraceId,
        overlay: {
          kind: architectureReview.overlay.kind,
          traces: architectureReview.overlay.traces.length,
          cells: architectureReview.overlay.cells.length,
          points: architectureReview.overlay.points.length,
        },
        greenStrategy: architectureReview.greenStrategy ? {
          evidenceSource: architectureReview.greenStrategy.evidenceSource,
          forecastGeometryVersion: architectureReview.greenStrategy.forecastGeometryVersion,
          maintenanceProgram: architectureReview.greenStrategy.maintenanceProgram,
          selectedPins: architectureReview.greenStrategy.selectedPins,
          selectedCohorts: architectureReview.greenStrategy.selectedCohorts,
          predictiveSamples: architectureReview.greenStrategy.predictiveSamples,
          observedCurrent: architectureReview.greenStrategy.observedCurrent,
          observedHistorical: architectureReview.greenStrategy.observedHistorical,
          observedGeometryVersions: architectureReview.greenStrategy.observedGeometryVersions,
          report: architectureReview.greenStrategy.report,
          recommendations: architectureReview.greenStrategy.recommendations.map((item) => ({ id: item.id, kind: item.kind, holeId: item.holeId, severity: item.severity, metric: item.metric })),
          legend: architectureReview.greenStrategy.legend,
          textSummary: architectureReview.greenStrategy.textSummary,
          reducedMotionSafe: architectureReview.greenStrategy.reducedMotionSafe,
        } : null,
        returnToDesign: architectureReview.returnToDesign ? {
          holeId: architectureReview.returnToDesign.holeId,
          geometryVersion: architectureReview.returnToDesign.geometryVersion,
          currentGeometry: architectureReview.returnToDesign.geometryVersion === architectureReview.currentGeometryVersion,
          point: architectureReview.returnToDesign.point,
        } : null,
        revisions: architectureReview.revisions.map((revision) => ({
          geometryVersion: revision.geometryVersion,
          rounds: revision.rounds,
          shots: revision.shots,
          averageToPar: revision.averageToPar,
        })),
      }))(getArchitectureReview()),
      livingClub: (() => {
        const living = normalizeLivingClub(world.livingClub);
        return {
          panelOpen: showLivingClub,
          regulars: living.regulars.map((regular) => ({
            id: regular.id,
            name: regular.name,
            archetype: regular.archetype,
            rounds: regular.rounds,
            loyalty: regular.loyalty,
            relationship: regular.relationship,
            memories: regular.memories.length,
          })),
          staff: (world.staffRoster ?? []).map((member) => ({
            id: member.id,
            name: member.name,
            role: member.role,
            proficiency: member.proficiency ?? null,
            morale: member.morale ?? null,
          })),
          pendingStories: living.story.instances.filter((instance) => ["pending", "presented", "deferred"].includes(instance.status)).map((instance) => ({
            id: instance.id,
            definitionId: instance.definitionId,
            priority: instance.priority,
            status: instance.status,
          })),
          journalEntries: living.story.journal.length,
        };
      })(),
      progression: { panelOpen: showProgression, tier: reputationTier(world.reputation).id, staffCap: reputationTier(world.reputation).staffCap, buildingTierCap: reputationTier(world.reputation).buildingTierCap },
      campaign: world.campaign ? {
        panelOpen: showCampaign,
        chapterId: world.campaign.chapterId,
        phaseIndex: world.campaign.phaseIndex,
        pendingSceneId: world.campaign.pendingSceneIds[0] ?? null,
        choices: world.campaign.choices,
        priorChoices: world.campaign.priorChoices.length,
        relationships: world.campaign.relationships,
        eventPool: world.campaign.eventPool,
        matches: world.campaign.matches,
        pendingCallbacks: world.campaign.scheduledScenes.length,
        completed: world.campaign.completed,
        continuedInSandbox: world.campaign.continuedInSandbox,
        medal: world.campaign.medal ?? null,
        outcome: world.campaign.outcome ?? null,
        epilogueFacts: world.campaign.epilogueFacts,
        participation: world.campaign.participation,
        curriculumSystems: CAMPAIGN_CHAPTER_BY_ID.get(world.campaign.chapterId)?.phases[world.campaign.phaseIndex].curriculumSystems ?? [],
      } : null,
      playerPro: {
        panelOpen: showPlayerPro,
        identity: playerPro.identity,
        skills: playerPro.skills,
        techniques: playerPro.unlockedTechniques,
        mentorTechniques: {
          learned: playerPro.learnedTechniques,
          selected: playerPro.equipmentLoadout.techniqueId ?? null,
          activeChallenge: playerPro.activeMentorTechniqueChallenge,
        },
        equipmentLoadout: playerPro.equipmentLoadout,
        careerPoints: playerPro.careerPoints,
        earnings: playerPro.earnings,
        rounds: playerPro.rounds.length,
        handicap: textHandicapProfile(playerPro.handicapProfile),
        latestCompletedRound: textCompletedRound(lastItem(playerPro.rounds)),
        social: playerProSocialText,
        activeRound: activePlayerRound ? {
          id: activePlayerRound.id,
          kind: activePlayerRound.kind,
          phase: activePlayerRound.phase,
          courseId: activePlayerRound.course.courseId,
          currentHole: activePlayerRound.currentHoleIndex + 1,
          holes: activePlayerRound.course.holes.length,
          ball: activePlayerRound.ball,
          lie: activePlayerRound.lie,
          aim: playerShotAim,
          strokes: activePlayerRound.strokes,
          penalties: activePlayerRound.penalties,
          scorecard: activePlayerRound.scorecard,
          handicapSnapshot: activePlayerRound.handicapSnapshot ?? null,
          performanceLoadout: activePlayerRound.performanceLoadout ?? null,
          rulesSnapshot: textRulesSnapshot(activePlayerRound.rulesSnapshot),
          pendingShot: textShotTrace(activePlayerRound.pendingShot),
          presentation: playerPlayback.frameRef.current,
          recentTrace: textShotTrace(lastItem(activePlayerRound.shots)),
          editingLocked: playerRoundLocksEditing,
        } : null,
        activeChallengeGroupRound: playerPro.activeChallengeGroupRound,
      },
      editor: {
        mode: editorMode,
        terrainTool,
        selectedTerrain: selected,
        designDockVisible,
        selectedDesignItem: selectedDesignItemId,
        selectedPlantId,
        selectedDecoration: decorationKind,
        decorationRotation,
        decorationSpan,
        decorationAction,
        activeHole: activeHoleIndex + 1,
        activeRoute: textActiveRoute(),
        selectedTeeSet,
        setupPlacement: setupPlacement ? { kind: setupPlacement.kind, key: setupPlacement.key } : null,
        teePlacementPending: pendingTeePlacement ? { teeSet: pendingTeePlacement.teeSet, point: pendingTeePlacement.point, netCost: pendingTeePlacement.netCost } : null,
        fineGreen: {
          brush: fineGreenBrush,
          radius: fineGreenRadius,
          shapedTiles: course.greenSurface?.tiles.length ?? 0,
        },
      },
      graphics: {
        quality: resolvedGraphicsQuality,
        atlas: activeBiomeBundle()?.split(":", 2)[1] ?? null,
        animations: effectiveAnimations,
        waterAnimation: effectiveAnimations && appProfile.graphics.waterAnimation,
        treeSway: effectiveAnimations && appProfile.graphics.treeSway,
      },
      retention: { photoMode, recordsOpen: showRetention, achievementsEarned: appProfile.achievements.earned.length, totalRounds: records.totalRounds, aces: records.aces.length, tickerVisible: appProfile.gameplay.tickerVisible },
      tournament: {
        panelOpen: showTournaments,
        scheduled: tournamentCalendar(world).events.filter((event) => event.status === "scheduled").length,
        cancelled: tournamentCalendar(world).events.filter((event) => event.status === "cancelled").length,
        warnings: tournamentCalendar(world).events.filter((event) => event.status === "scheduled" && event.warning).map((event) => ({ name: event.name, warning: event.warning })),
        readiness: getTextRatings().tournamentReadiness,
        active: live.status.tournament ? { name: live.status.tournament.name, teeSet: live.status.tournament.teeSet, pinRotation: live.status.tournament.pinRotation, standings: live.status.tournament.standings.slice(0, 5) } : null,
      },
      selectedGolferEvidence: live.status.selected ? { golferId: live.status.selected.id, channel: currentShotEvidenceText(currentShotEvidence(shotEvidenceInputsById.get(live.status.selected.id))) } : null,
      golfers: live.golfersRef.current.slice(0, 24).map((golfer) => {
        const evidence = currentShotEvidence(shotEvidenceInputsById.get(golfer.id));
        const latestOutcome = evidence.phase === "result" ? evidence.outcome : null;
        return {
          id: golfer.id,
          x: Number(golfer.x.toFixed(2)),
          y: Number(golfer.y.toFixed(2)),
          segment: golfer.segKind,
          gait: golfer.gait,
          standingBag: golfer.clubProgress == null ? golfer.standingBag : undefined,
          bagPickup: golfer.bagPickup,
          greenResponse: golfer.greenResponse,
          followReaction: golfer.followReaction,
          preShotPose: golfer.preShotPose,
          socialPose: golfer.socialPose,
          courseRemark: golfer.courseRemark,
          walkTalk: golfer.walkTalk ? golfer.courseRemark : undefined,
          clubSelection: golfer.clubProgress == null ? undefined : { club: golfer.readyClub, progress: golfer.clubProgress },
          greenExit: golfer.greenExit?.phase,
          segmentProgress: golfer.segT,
          ball: golfer.ballX != null && golfer.ballY != null ? { x: golfer.ballX, y: golfer.ballY } : null,
          ballMotion: golfer.ballMotion ? { identity: golfer.ballMotion.identity, pose: golfer.ballMotion.pose,
            active: golfer.ballMotion.active, eventKinds: golfer.ballMotion.events.map((event) => event.kind) } : null,
          shot: golfer.shot,
          mood: Number(golfer.mood.toFixed(2)),
          teeSet: golfer.teeSet,
          pinRotation: golfer.pinRotation,
          shotEvidence: currentShotEvidenceText(evidence),
          latestSharedOutcome: textSharedOutcome(latestOutcome?.sharedOutcome),
          latestRuling: latestOutcome?.sharedOutcome?.ruling ?? null,
          latestShotSlope: latestOutcome?.shotSlope ?? null,
          latestSlopeExplanation: latestOutcome?.slopeExplanation ?? null,
          latestLanding: latestOutcome?.landing ?? null,
          latestRest: latestOutcome?.rest ?? null,
        };
      }),
    });
    const renderText = () => JSON.stringify(renderTextData(getTextCare()));
    window.render_game_to_text = renderText;
    window.advanceTime = live.advanceTime;
    return () => {
      if (window.render_game_to_text === renderText) delete window.render_game_to_text;
      if (window.advanceTime === live.advanceTime) delete window.advanceTime;
    };
  }, [activeHoleAuthorityCourse.activePinRotation, activeHoleAuthorityCourse.holes, activeHoleIndex, activeLayout.id, activeOperatingCourse, activePlayerRound, activeShotRoute, activeTutorial, architectureReport, getArchitectureReview, appProfile.accessibility.colorVision, appProfile.accessibility.reducedMotion, appProfile.achievements.earned.length, appProfile.gameplay.tickerVisible, appProfile.graphics.quality, appProfile.graphics.treeSway, appProfile.graphics.waterAnimation, appProfile.tutorialCompleted, audioCameraCenter, course, decorationAction, decorationKind, decorationRotation, decorationSpan, designDockVisible, economicPressure, editorMode, effectiveAnimations, fineGreenBrush, fineGreenRadius, fixtureGraphicsQuality, flow.base, flow.modal, flow.paused, followSelected, holeEditMode, live, m52ReferenceCamera, minimapViewport, openingEvidence, openingMarker, openingPlaybackUi.following, openingPlaybackUi.running, openingPlaybackUi.speed, pendingTeePlacement, pendingWeekReport, photoMode, playerPro, playerProSocialText, playerRoundLocksEditing, playerShotAim, playerPlayback.frameRef, readActiveHoleScore, records, resolvedGraphicsQuality, screen, seasonalPresentation, selected, selectedDesignItemId, selectedParcelId, selectedPlantId, selectedTeeSet, setupPlacement, showArchitectureReview, showCampaign, showCourseManager, showLandOffice, showLivingClub, showLiveOverview, showPlayerPro, showProgression, showPropertyManagement, showRetention, showSeasonsLegacy, showTournaments, terrainTool, tutorialProgress, viewMode, workspace, world]);

  useEffect(() => {
    if (import.meta.env.MODE !== "e2e") return;
    type Zk470ActionClass = "terrain-stroke" | "tee" | "pin" | "prop" | "structure" | "occlusion-selection";
    const configureZk470PlacementAction = (actionClass: Zk470ActionClass) => {
      setPendingTeePlacement(null);
      setSetupPlacement(null);
      setPaintFeedback(null);
      if (actionClass === "terrain-stroke") {
        setTerrainTool("curve");
        setTerrainBrushWidth(1);
        setSelected("rough");
        setSelectedPlantId(null);
        setSelectedDesignItemId("terrain:rough");
        setEditorMode("PAINT");
      } else if (actionClass === "tee") {
        setActiveHoleIndex(0);
        setSelectedTeeSet("member");
        setSetupPlacement({ kind: "tee", key: "member" });
        setEditorMode("HOLE_WIZARD");
      } else if (actionClass === "pin") {
        setActiveHoleIndex(0);
        setSetupPlacement({ kind: "pin", key: "A" });
        setEditorMode("HOLE_WIZARD");
      } else if (actionClass === "prop") {
        setObstacleType("tree");
        setSelectedPlantId(null);
        setSelectedDesignItemId("plant:parkland-oak");
        setEditorMode("OBSTACLE");
      } else {
        setBuildingType("pro_shop");
        setEditorMode("BUILDING");
      }
    };
    window.__coursecraftTest = {
      getWatchedShot: live.getWatchedShot,
      // Poll only the Watch HUD while filming. Serializing the full simulation
      // on every frame sample can itself trip the Auto quality controller.
      getWatchSample: () => {
        const { selected, dayMinute, onCourse, roundsToday, pace } = live.status;
        return {
          quality: resolvedGraphicsQuality, speed: live.speed, dayMinute, onCourse, roundsToday,
          groups: pace.groupsOnCourse, following: followSelected ? live.selectedId : null,
          watchedShot: live.getWatchedShot(),
          golfer: selected ? {
            id: selected.id, currentHole: selected.currentHole, scoredHoles: selected.scoredHoles,
            strokes: selected.strokes, scoreToPar: selected.scoreToPar, spent: selected.spent,
            scores: selected.holeStrokes.slice(0, selected.scoredHoles),
          } : null,
        };
      },
      stabilityRuntime: () => ({
        dev: import.meta.env.DEV,
        prod: import.meta.env.PROD,
        mode: import.meta.env.MODE,
        commit: __COMMIT_SHA__,
        buildId: __ZK682_STABILITY_BUILD_ID__,
        privatePerfFixture: import.meta.env.VITE_ZK682_STABILITY_FIXTURE === "1",
        fixture: stabilityFixtureRef.current,
      }),
      enterNormalGameplayForTest: () => {
        exitHoleEditMode();
        selectWorkspace("operate");
        setViewMode("COZY");
      },
      setPinRotationForTest: (pinRotation) => {
        if (!(["A", "B", "C"] as const).includes(pinRotation)) {
          throw new Error(`Unsupported pin rotation: ${pinRotation}`);
        }
        dispatch({ type: "SET_ACTIVE_PIN_ROTATION", pinRotation });
      },
      setGraphicsQualityFixture: (quality) => {
        if (quality !== "high" && quality !== "medium" && quality !== "low") {
          throw new Error(`Unsupported renderer quality fixture: ${quality}`);
        }
        setFixtureGraphicsQualityOverride(quality);
      },
      setRendererThemeFixture: (theme) => {
        if (!isLandTheme(theme)) throw new Error(`Unsupported renderer theme fixture: ${theme}`);
        const current = gameSession.getState();
        const season = seasonalState(current.world, current.course, live.status.dayIndex).calendar.season;
        const absoluteDay = M53_SEVERE_WEATHER_FIXTURES[theme][season].absoluteDay;
        const week = Math.floor(absoluteDay / 7) + 1;
        const day = absoluteDay % 7;
        dispatch({
          type: "LOAD_GAME",
          course: { ...current.course, theme },
          world: {
            ...current.world,
            week,
            seasonal: createSeasonalState({
              runSeed: current.world.runSeed,
              theme,
              week,
              day,
            }),
          },
        });
      },
      setRendererSeasonFixture: (season, phase) => {
        if (!(["spring", "summer", "autumn", "winter"] as const).includes(season)) {
          throw new Error(`Unsupported renderer season fixture: ${season}`);
        }
        const current = gameSession.getState();
        const theme = isLandTheme(current.course.theme) ? current.course.theme : BIOME_KEYS[0];
        // The visual review needs a settled week, away from season blending.
        // Existing fixtures still use the pinned severe-weather calendar.
        const absoluteDay = phase === "settled"
          ? absoluteDayFor(SEASONS.indexOf(season) * WEEKS_PER_SEASON + Math.ceil(WEEKS_PER_SEASON / 2), 0)
          : M53_SEVERE_WEATHER_FIXTURES[theme][season].absoluteDay;
        const week = Math.floor(absoluteDay / 7) + 1;
        const day = absoluteDay % 7;
        dispatch({
          type: "LOAD_GAME",
          course: current.course,
          world: {
            ...current.world,
            week,
            seasonal: createSeasonalState({
              runSeed: current.world.runSeed,
              theme,
              week,
              day,
            }),
          },
        });
      },
      weekCloseState: () => ({ speed: live.speed, week: gameSession.getState().world.week }),
      state: () => {
        const current = gameSession.getState();
        const liveSnapshot = live.getSnapshot();
        return {
          screen,
          screenBase: flow.base,
          paused: flow.paused,
          modal: flow.modal,
          dirty,
          speed: live.speed,
          dayMinute: liveSnapshot?.state.dayMinute ?? 0,
          weekReportOpen: pendingWeekReport != null,
          golferPositions: liveSnapshot?.state.golfers.map((golfer) => [golfer.id, golfer.pos.x, golfer.pos.y]) ?? [],
          week: current.world.week,
          cash: current.world.cash,
          terrainVersion: current.terrainVersion,
          economyVersion: current.economyVersion,
          loadingContext: pendingLoadingContext,
          terrainCounts: current.course.tiles.reduce((counts, terrain) => ({
            ...counts,
            [terrain]: (counts[terrain] ?? 0) + 1,
          }), {} as Partial<Record<Terrain, number>>),
          courseHash: hashGameState({ course: current.course, world: current.world, live: liveSnapshot }),
        };
      },
      seedLoadingSaveFixture: async (options) => {
        const theme = isLandTheme(options.theme) ? options.theme : BIOME_KEYS[0];
        const week = Math.max(1, Math.floor(options.week));
        const dayIndex = Math.max(0, Math.min(6, Math.floor(options.dayIndex)));
        const run = createNewGame({
          mode: "sandbox",
          courseName: `ZK-626 ${theme} loading save`,
          seed: 626_000 + week * 10 + dayIndex,
          theme,
          experienceProfile: "classic",
          economicPressure: "balanced",
        });
        const saveWorld = {
          ...run.world,
          week,
          seasonal: createSeasonalState({
            runSeed: run.world.runSeed,
            theme,
            week,
            day: dayIndex,
          }),
        };
        const payload: SavePayload = {
          course: run.course,
          world: saveWorld,
          history: [],
          live: snapshotLiveSimulation({
            state: createLiveState(run.course, saveWorld, dayIndex),
            pendingCash: 0,
            speed: "paused",
            selectedGolferId: null,
          }),
          records: emptyCourseRecords(run.course.holes.length),
          tutorial: null,
        };
        const meta = await saveToSlot(
          options.id,
          "manual",
          `ZK-626 ${options.id}`,
          payload,
        );
        if (options.omitManifestTheme) await __omitSlotThemeForTests(meta.id);
        if (options.deletePayload) await __deleteSlotPayloadForTests(meta.id);
        return { id: meta.id, context: savedLoadingBiomeContext(payload) };
      },
      returnToTitle: () => {
        live.setSpeed("paused");
        setPendingLoadingContext(null);
        flowDispatch({ type: "BACK_TO_TITLE" });
      },
      terrainSurfaceState: () => {
        const current = gameSession.getState().course;
        const scoredHoles = scoreCourseHoles(current).holes;
        return {
          width: current.width,
          height: current.height,
          tiles: [...current.tiles],
          effectiveTiles: [...effectiveSurfaceTiles(current)],
          treeRoughCells: Array.from(treeBeds(current).values(), ({ x, y }) => ({ x, y })),
          elevations: [...current.elevations],
          owned: current.tiles.map((_, index) => isOwnedTile(
            current,
            index % current.width,
            Math.floor(index / current.width),
          )),
          holes: current.holes.map((hole, index) => ({
            tee: hole.tee ? { ...hole.tee } : null,
            green: hole.green ? { ...hole.green } : null,
            valid: Boolean(scoredHoles[index]?.isValid),
            issues: [...(scoredHoles[index]?.issues ?? [])],
          })),
          facilities: (current.property?.assets ?? []).map(({ x, y, width, height, route, pedestrianRoute }) => ({
            x, y, width, height,
            access: [...(route?.points ?? []), ...(pedestrianRoute?.points ?? [])].map(({ x, y }) => ({ x, y })),
          })),
          obstacles: current.obstacles.map((obstacle) => ({ ...obstacle })),
          greenSurface: current.greenSurface
            ? structuredClone(current.greenSurface)
            : null,
          features: (current.surfaceIntent?.features ?? []).map((feature) => ({
            id: feature.id,
            terrain: feature.terrain,
            kind: feature.geometry.kind,
            points: (feature.geometry.kind === "corridor"
              ? feature.geometry.knots
              : feature.geometry.ring).map((point) => ({ ...point })),
            tangents: feature.geometry.tangents?.map((handles) => ({
              in: { ...handles.in },
              out: { ...handles.out },
            })) ?? null,
            width: feature.geometry.kind === "corridor" ? feature.geometry.width : null,
            coverage: [...feature.coverage],
            renderRings: feature.renderRings?.map((ring) => ring.map((point) => ({ ...point }))) ?? [],
          })),
        };
      },
      m35Metrics: m35TelemetrySnapshot,
      resetM35Metrics: () => { resetM35Telemetry(); resetPathPreviewTelemetry(); },
      setPaintCash: (cash: number) => {
        gameSession.update((current) => ({ ...current, world: { ...current.world, cash } }));
      },
      setZk470PlacementFixture: async (actionClass) => {
        const { createZk470PlacementFixture, ZK470_TARGETS } = await import("./game/testing/zk470PlacementFixture");
        const fixture = createZk470PlacementFixture();
        const fixtureCourse = structuredClone(fixture.course);
        const fixtureWorld = {
          ...structuredClone(fixture.world),
          cash: 1_000_000,
          reputation: 100,
          isBankrupt: false,
        };
        const hole = fixtureCourse.holes[0];
        fixtureCourse.holes[0] = {
          ...hole,
          tee: { x: 8, y: 10 },
          teeBoxes: { ...hole.teeBoxes, member: { x: 8, y: 10 } },
          green: { x: 38, y: 20 },
          pinPositions: { ...hole.pinPositions, A: { x: 38, y: 20 }, B: null, C: null },
        };
        fixtureCourse.tiles[20 * fixtureCourse.width + 38] = "green";
        fixtureCourse.obstacles = fixtureCourse.obstacles.filter((obstacle) => !(obstacle.x === 45 && obstacle.y === 12));
        fixtureCourse.buildings = fixtureCourse.buildings.filter((building) => building.id !== "zk470-engineering-ring");
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: fixtureWorld });
        live.restoreSnapshot(snapshotLiveSimulation({
          state: createLiveState(fixtureCourse, fixtureWorld, 0),
          pendingCash: 0,
          speed: "paused",
          selectedGolferId: null,
        }));
        zk470LastPointerCellRef.current = null;
        window.__coursecraftPixiTest?.resetTerrainStrokePointerDownCell();
        configureZk470PlacementAction(actionClass);
        const targetId: Record<Zk470ActionClass, string> = {
          "terrain-stroke": "flat-center",
          tee: "tee-forward",
          pin: "pin-a",
          prop: "prop-tree",
          structure: "engineering-ring-valid",
          "occlusion-selection": "occlusion-building",
        };
        const target = ZK470_TARGETS.find((candidate) => candidate.id === targetId[actionClass]);
        if (!target) throw new Error(`Missing ZK-470 target for ${actionClass}`);
        return structuredClone(target);
      },
      configureZk470PlacementAction,
      zk470PlacementSnapshot: async (actionClass) => {
        const { ZK470_TARGETS } = await import("./game/testing/zk470PlacementFixture");
        const current = gameSession.getState();
        const targetId: Record<Zk470ActionClass, string> = {
          "terrain-stroke": "flat-center",
          tee: "tee-forward",
          pin: "pin-a",
          prop: "prop-tree",
          structure: "engineering-ring-valid",
          "occlusion-selection": "occlusion-building",
        };
        const target = ZK470_TARGETS.find((candidate) => candidate.id === targetId[actionClass]);
        if (!target) throw new Error(`Missing ZK-470 target for ${actionClass}`);
        const same = (point: Point | null | undefined) => point?.x === target.point.x && point.y === target.point.y;
        const index = target.point.y * current.course.width + target.point.x;
        const committed = actionClass === "terrain-stroke"
          ? current.course.tiles[index] === "rough"
          : actionClass === "tee"
            ? same(current.course.holes[0]?.tee)
            : actionClass === "pin"
              ? same(current.course.holes[0]?.green)
              : actionClass === "prop"
                ? current.course.obstacles.some((obstacle) => same(obstacle))
                : current.course.buildings.some((building) => same(building));
        return {
          target: structuredClone(target),
          selectedCell: zk470LastPointerCellRef.current ? { ...zk470LastPointerCellRef.current } : null,
          handledPointerCell: actionClass === "terrain-stroke"
            ? window.__coursecraftPixiTest?.terrainStrokePointerDownCell() ?? null
            : zk470LastPointerCellRef.current ? { ...zk470LastPointerCellRef.current } : null,
          committedCell: committed ? { ...target.point } : null,
          courseHash: hashCanonicalValue(current.course),
          worldHash: hashCanonicalValue(current.world),
          authoritative: {
            terrain: current.course.tiles[index],
            tee: current.course.holes[0]?.tee ?? null,
            pin: current.course.holes[0]?.green ?? null,
            obstacle: current.course.obstacles.find((obstacle) => same(obstacle)) ?? null,
            building: current.course.buildings.find((building) => same(building)) ?? null,
          },
        };
      },
      zk470Undo: () => undoTerrainEdit(),
      zk470Redo: () => redoTerrainEdit(),
      zk470PersistenceProbe: async (actionClass) => {
        const { firstCanonicalDifference, ZK470_FIXTURE_SLOT } = await import("./game/testing/zk470PlacementFixture");
        const current = gameSession.getState();
        const payload: SavePayload = { course: current.course, world: current.world };
        const id = `${ZK470_FIXTURE_SLOT}-${actionClass}`;
        const beforeHash = hashCanonicalValue(payload);
        await saveToSlot(id, "manual", `ZK-470 ${actionClass}`, payload);
        const loaded = await loadSlot(id);
        const afterHash = loaded ? hashCanonicalValue({ course: loaded.course, world: loaded.world }) : null;
        const firstDifference = loaded
          ? firstCanonicalDifference(payload, { course: loaded.course, world: loaded.world })
          : { path: "$", before: "payload", after: null };
        await deleteSlot(id);
        return { id, beforeHash, afterHash, firstDifference, cleanedUp: !(await loadSlot(id)) };
      },
      advanceLiveClock: (realMs, speed) => {
        const previousSpeed = live.getSnapshot()?.speed ?? live.speed;
        live.setSpeed(speed);
        live.advanceTime(realMs);
        live.setSpeed(previousSpeed);
        const snapshot = live.getSnapshot();
        if (!snapshot) throw new Error("Live simulation is unavailable");
        return {
          dayMinute: snapshot.state.dayMinute,
          speed: snapshot.speed,
          clockRemainderMinutes: snapshot.clockRemainderMinutes ?? 0,
        };
      },
      setPropertyFixture: () => {
        const fixtureCourse = { ...createReferenceCourse(), property: starterPropertyCourse() };
        const fixtureWorld = { ...gameSession.getState().world, cash: 1_000_000, reputation: 82, enterprise: emptyPropertyEnterprise(), isBankrupt: false, distressWeeks: 0 };
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: fixtureWorld });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixtureCourse, fixtureWorld, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
      },
      setPlayerProFixture: (options) => {
        const fixtureCourse = createPlayerProReferenceCourse();
        if (options?.shotStyles) {
          // Setup-only certification course. No round, shot or result is injected.
          fixtureCourse.width = 64;
          fixtureCourse.height = 32;
          fixtureCourse.yardsPerTile = 10;
          fixtureCourse.tiles = Array<Terrain>(64 * 32).fill("fairway");
          fixtureCourse.elevations = Array(64 * 32).fill(0);
          fixtureCourse.obstacles = [];
          fixtureCourse.decorations = [];
          fixtureCourse.buildings = [{ type: "clubhouse", x: 2, y: 16 }];
          fixtureCourse.holes = fixtureCourse.holes.map((hole, index) => {
            const tee = { x: 4, y: 8 + index * 8 };
            const green = { x: 58, y: tee.y };
            fixtureCourse.tiles[tee.y * 64 + tee.x] = "tee";
            for (let y = green.y - 2; y <= green.y + 2; y++) for (let x = green.x - 2; x <= green.x + 2; x++) fixtureCourse.tiles[y * 64 + x] = "green";
            return { ...hole, tee, green, teeBoxes: { member: tee }, pinPositions: { A: green },
              parMode: "MANUAL", parManual: 5, parByTee: { member: { mode: "MANUAL", par: 5 } } };
          });
          if (options.scenario === "obstacle") fixtureCourse.obstacles = [{ type: "tree", x: 4.5, y: 8 }];
          if (options.scenario === "woodland") {
            // Paired aiming check. An uphill landing, sidehill rollout and a
            // wooded lane, using normal terrain and collision geometry.
            for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) {
              const i = y * 64 + x;
              fixtureCourse.elevations[i] = Math.min(5, Math.max(0, Math.floor((x - 5) / 4))) + (y > 8 ? 1 : 0);
              if (fixtureCourse.tiles[i] === "fairway" && Math.abs(y - 8) > 1 && x < 28) {
                fixtureCourse.tiles[i] = "rough";
                if (x > 3 && y < 15 && (x * 11 + y * 3) % 7 < 3) fixtureCourse.obstacles.push({ type: "tree", x, y });
              }
            }
            fixtureCourse.obstacles.push({ type: "tree", x: 12, y: 8 });
          }
          if (options.scenario === "water") {
            for (let y = 5; y <= 11; y++) for (let x = 8; x <= 54; x++) fixtureCourse.tiles[y * 64 + x] = "water";
          }
          if (options.scenario === "slopes") fixtureCourse.elevations = fixtureCourse.elevations.map((_, index) =>
            Math.max(0, Math.min(15, 4 + Math.floor((index % 64 - 4) / 4) + Math.floor((Math.floor(index / 64) - 8) / 4))));
        }
        const fixtureWorld = {
          ...gameSession.getState().world,
          cash: 250_000,
          reputation: 75,
          runSeed: 360037,
          isBankrupt: false,
          distressWeeks: 0,
          playerPro: createDefaultPlayerPro({ seed: 360037, name: "Casey Fairway", background: "architect" }),
        };
        if (options?.shotStyles) {
          fixtureWorld.playerPro.skills = { power: 95, driving: 95, irons: 95, shortGame: 95, putting: 95, recovery: 95 };
          fixtureWorld.playerPro.unlockedTechniques = ["normal", "draw", "fade", "punch", "flop", "backspin"];
        }
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: fixtureWorld });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixtureCourse, fixtureWorld, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        setShowPlayerPro(false);
        setPlayerShotAim(null);
      },
      setChallengeContractFixture: async () => {
        const { createZk725BrowserFixture } = await import("./game/playerPro/challengePlayerProAdapter");
        const fixture = createZk725BrowserFixture(gameSession.getState().world);
        dispatch({ type: "LOAD_GAME", course: fixture.course, world: fixture.world });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixture.course, fixture.world, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        setShowPlayerPro(false);
        setPlayerShotAim(null);
      },
      setZk731DisplayFixture: async () => {
        const { createZk731DisplayBrowserFixture } = await import("./game/testing/zk731DisplayBrowserFixture");
        const fixture = createZk731DisplayBrowserFixture(gameSession.getState().world);
        dispatch({ type: "LOAD_GAME", course: fixture.course, world: fixture.world });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixture.course, fixture.world, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        setShowPlayerPro(false);
        setPlayerShotAim(null);
      },
      moveZk731DisplayVehicleToCustody: async () => {
        const { moveZk731DisplayVehicleToCustody } = await import("./game/testing/zk731DisplayBrowserFixture");
        gameSession.update((current) => ({
          ...current,
          world: moveZk731DisplayVehicleToCustody(current.world),
          economyVersion: current.economyVersion + 1,
        }));
      },
      forceChallengeRivalWithdrawal: async () => {
        const { forceRivalWithdrawalFixture } = await import("./game/playerPro/challengePlayerProAdapter");
        gameSession.update((current) => {
          return { ...current, world: forceRivalWithdrawalFixture(current.world), economyVersion: current.economyVersion + 1 };
        });
      },
      forceChallengeTieCompletion: async () => {
        const { forceTieFixture } = await import("./game/playerPro/challengePlayerProAdapter");
        gameSession.update((current) => {
          return { ...current, world: forceTieFixture(current.world, live.status.dayIndex), economyVersion: current.economyVersion + 1 };
        });
        setPlayerShotAim(null);
        setShowPlayerPro(true);
        live.setSpeed("paused");
      },
      setChallengeGroupRoundFixture: async (groupSize = 4) => {
        if (groupSize !== 2 && groupSize !== 3 && groupSize !== 4) throw new Error("Challenge group fixture supports 2, 3, or 4 golfers.");
        const { createZk758BrowserChallengeGroup } = await import("./game/testing/zk758BrowserFixture");
        const fixtureCourse = normalizeCourseLayouts(createRenderPerfCourse("parkland"));
        const playerPro = createDefaultPlayerPro({ seed: 726_001, name: "Casey Fairway", background: "architect" });
        const fixtureWorld: World = {
          ...gameSession.getState().world,
          cash: 250_000,
          reputation: 75,
          runSeed: 726_001,
          isBankrupt: false,
          distressWeeks: 0,
          playerPro,
        };
        const layout = fixtureCourse.layouts?.find((candidate) => candidate.state === "open");
        if (!layout) throw new Error("ChallengeGroupRound fixture requires an open course layout.");
        const group = createZk758BrowserChallengeGroup(fixtureCourse, fixtureWorld, layout.id, playerPro, groupSize);
        const worldWithGroup = {
          ...fixtureWorld,
          playerPro: { ...playerPro, activeRound: null, activeChallengeGroupRound: group },
        };
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: worldWithGroup });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixtureCourse, worldWithGroup, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        setShowPlayerPro(false);
        setPlayerShotAim(null);
      },
      setM39Fixture: () => {
        const fixtureCourse = createPlayerProReferenceCourse();
        const baseWorld: World = {
          ...gameSession.getState().world,
          week: 32,
          cash: 750_000,
          reputation: 84,
          runSeed: 390040,
          isBankrupt: false,
          distressWeeks: 0,
          seasonal: {
            ...createSeasonalState({ runSeed: 390040, theme: fixtureCourse.theme, week: 32, day: 6 }),
            charter: "destination-retreat",
            lastCommittedAbsoluteDay: absoluteDayFor(32, 5),
          },
        };
        const fixture = advanceSeasonalDay(fixtureCourse, baseWorld, 6);
        dispatch({ type: "LOAD_GAME", course: fixture.course, world: fixture.world });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixture.course, fixture.world, 6), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        setShowSeasonsLegacy(true);
      },
      setZk688ClassicFixture: () => {
        const fixtureCourse = createPlayerProReferenceCourse();
        const fixtureWorld: World = {
          ...gameSession.getState().world,
          week: 9,
          cash: 750_000,
          reputation: 84,
          runSeed: 688009,
          experienceProfile: "classic",
          economicPressure: "balanced",
          systemControl: createSystemControlState("classic"),
          objectives: null,
          isBankrupt: false,
          distressWeeks: 0,
          seasonal: createSeasonalState({ runSeed: 688009, theme: fixtureCourse.theme, week: 9, day: 0 }),
        };
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: fixtureWorld });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixtureCourse, fixtureWorld, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        setShowSeasonsLegacy(true);
      },
      setZk689SimulationFixture: () => {
        const fixtureCourse = normalizeCourseLayouts(createRenderPerfCourse("parkland"));
        const fixtureWorld: World = {
          ...gameSession.getState().world,
          week: 9,
          cash: 750_000,
          maintenanceBudget: 2_500,
          reputation: 84,
          runSeed: 689009,
          experienceProfile: "simulation",
          economicPressure: "balanced",
          systemControl: createSystemControlState("simulation"),
          staffLevel: 5,
          staffRoster: staffFromLevel(5, fixtureCourse.activeCourseId),
          enterprise: {
            ...emptyPropertyEnterprise(),
            membership: { active: true, tier: 4, monthlyFee: 200, memberCount: 88, capacity: 145 },
          },
          objectives: null,
          isBankrupt: false,
          distressWeeks: 0,
          seasonal: createSeasonalState({ runSeed: 689009, theme: fixtureCourse.theme, week: 9, day: 0 }),
        };
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: fixtureWorld });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixtureCourse, fixtureWorld, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        setOperationsFocus(undefined);
        setShowLiveOverview(false);
        setShowPropertyManagement(false);
        setShowTournaments(false);
        setShowSeasonsLegacy(true);
      },
      setZk690CampaignFixture: (chapterId, phaseIndex = 0) => {
        const scenario = getScenario(chapterId);
        const chapter = CAMPAIGN_CHAPTER_BY_ID.get(chapterId);
        if (!scenario || !chapter || !Number.isInteger(phaseIndex) || phaseIndex < 0 || phaseIndex > 2) {
          throw new Error(`Invalid ZK-690 campaign fixture: ${chapterId}:${phaseIndex}`);
        }
        const fixture = createScenarioGame(scenario);
        const fixtureCourse = normalizeCourseLayouts(fixture.course);
        let fixtureWorld = fixture.world;
        for (let index = 0; index < phaseIndex; index++) {
          const phase = chapter.phases[index];
          const intro = chapter.scenes.find((scene) => scene.id === phase.introSceneId)!;
          fixtureWorld = {
            ...fixtureWorld,
            campaign: {
              ...fixtureWorld.campaign!,
              phaseIndex: index as 0 | 1 | 2,
              pendingSceneIds: [intro.id],
            },
          };
          const chosen = resolveCampaignChoice(fixtureCourse, fixtureWorld, intro.id, intro.defaultChoiceId);
          if (!chosen.ok) throw new Error(`Could not prepare ZK-690 phase ${index + 1}`);
          fixtureWorld = chosen.world;
        }
        const phase = chapter.phases[phaseIndex];
        const { medal: _medal, outcome: _outcome, ...campaign } = fixtureWorld.campaign!;
        void _medal;
        void _outcome;
        fixtureWorld = {
          ...fixtureWorld,
          objectives: createObjectiveState(phase.goals),
          campaign: {
            ...campaign,
            phaseIndex: phaseIndex as 0 | 1 | 2,
            completedPhaseIds: chapter.phases.slice(0, phaseIndex).map((candidate) => candidate.id),
            pendingSceneIds: [phase.introSceneId],
            completed: false,
          },
        };
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: fixtureWorld });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixtureCourse, fixtureWorld, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        setOperationsFocus(undefined);
        setShowCampaign(true);
        setShowLiveOverview(false);
        setShowPropertyManagement(false);
        setShowTournaments(false);
        setShowSeasonsLegacy(false);
        setWorkspaceState("legacy");
      },
      setZk690LegacyRecoveryFixture: () => {
        const scenario = getScenario("championship-dream")!;
        const chapter = CAMPAIGN_CHAPTER_BY_ID.get(scenario.id)!;
        const fixture = createScenarioGame(scenario);
        const fixtureCourse = normalizeCourseLayouts(fixture.course);
        const intro = chapter.phases[0].introSceneId;
        const fixtureWorld: World = {
          ...fixture.world,
          playerPro: { ...fixture.world.playerPro!, careerPoints: 20 },
          objectives: { ...fixture.world.objectives!, outcome: "WON", wonWeek: fixture.world.week },
          campaign: {
            ...fixture.world.campaign!,
            pendingSceneIds: [],
            resolvedSceneIds: [intro],
            choices: [],
            participation: { version: 1, receipts: [], legacyEligiblePhaseIds: [chapter.phases[0].id] },
          },
        };
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: fixtureWorld });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixtureCourse, fixtureWorld, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        setOperationsFocus(undefined);
        setShowCampaign(true);
        setShowSeasonsLegacy(false);
        setWorkspaceState("legacy");
      },
      setZk690LegacyFinaleFixture: () => {
        const scenario = getScenario("back-nine")!;
        const chapter = CAMPAIGN_CHAPTER_BY_ID.get(scenario.id)!;
        const fixture = createScenarioGame(scenario);
        const fixtureCourse = normalizeCourseLayouts(fixture.course);
        const choices = chapter.phases.map((phase) => {
          const scene = chapter.scenes.find((candidate) => candidate.id === phase.introSceneId)!;
          return {
            chapterId: chapter.id,
            sceneId: scene.id,
            choiceId: scene.defaultChoiceId,
            week: fixture.world.week,
            facts: {},
          };
        });
        const finalPhase = chapter.phases[2];
        const fixtureWorld: World = {
          ...fixture.world,
          cash: 100_000,
          objectives: { ...fixture.world.objectives!, outcome: "WON", wonWeek: fixture.world.week },
          campaign: {
            ...fixture.world.campaign!,
            phaseIndex: 2,
            completedPhaseIds: chapter.phases.slice(0, 2).map((phase) => phase.id),
            pendingSceneIds: [],
            resolvedSceneIds: chapter.phases.map((phase) => phase.introSceneId),
            choices,
            participation: { version: 1, receipts: [], legacyEligiblePhaseIds: chapter.phases.map((phase) => phase.id) },
            matches: [{
              definitionId: finalPhase.match!.id,
              roundId: "zk690-legacy-finale",
              status: "complete",
              result: "won",
            }],
          },
        };
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: fixtureWorld });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixtureCourse, fixtureWorld, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        setOperationsFocus(undefined);
        setShowCampaign(true);
        setShowSeasonsLegacy(false);
        setWorkspaceState("legacy");
      },
      setCampaignObjectiveWonFixture: () => {
        gameSession.update((current) => current.world.campaign && current.world.objectives
          ? {
            ...current,
            world: {
              ...current.world,
              objectives: { ...current.world.objectives, outcome: "WON", wonWeek: current.world.week },
            },
            economyVersion: current.economyVersion + 1,
          }
          : current);
      },
      advanceCampaignFixture: () => {
        gameSession.update((current) => {
          const world = advanceCampaign(current.course, current.world);
          return world === current.world ? current : {
            ...current,
            world,
            economyVersion: current.economyVersion + 1,
          };
        });
      },
      showZk688AdvisorMessage: (target) => {
        const current = gameSession.getState();
        const fixtureCourse = target === "maintenance"
          ? { ...current.course, condition: 0.4 }
          : current.course;
        const fixtureWorld = target === "pricing"
          ? { ...current.world, cash: 0 }
          : current.world;
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: fixtureWorld });
        const message = advisorMessages(fixtureCourse, fixtureWorld, undefined, undefined, t)
          .find((candidate) => candidate.managementTarget === target);
        if (!message) throw new Error(`No ${target} advisor message was derived from the fixture`);
        advisorCooldownUntilRef.current = 0;
        setHudManagementFocus(undefined);
        setShowSeasonsLegacy(false);
        setAdvisorMessage(message);
      },
      pauseLiveSimulation: () => live.setSpeed("paused"),
      takeSystemControl: (system) => {
        const result = runSeasonCommand({ type: "TAKE_SYSTEM_CONTROL", system });
        if (!result.ok) throw new Error(result.message);
      },
      setZk687RecoveryFixture: async () => {
        const fixtureCourse = createPlayerProReferenceCourse();
        const baseWorld: World = {
          ...gameSession.getState().world,
          week: 12,
          cash: -9_900,
          reputation: 68,
          runSeed: 687012,
          experienceProfile: "relaxed",
          economicPressure: "tight",
          systemControl: createSystemControlState("relaxed"),
          objectives: null,
          isBankrupt: false,
          distressWeeks: 1,
          maintenanceBudget: 200_000,
          seasonal: createSeasonalState({ runSeed: 687012, theme: fixtureCourse.theme, week: 12, day: 0 }),
        };
        const { tickWeek } = await import("./game/sim/tickWeek");
        const recovered = tickWeek(fixtureCourse, baseWorld, 687);
        dispatch({ type: "LOAD_GAME", course: recovered.course, world: recovered.world });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(recovered.course, recovered.world, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        setShowSeasonsLegacy(true);
        setAdvisorMessage(advisorMessages(recovered.course, recovered.world, undefined, undefined, t)
          .find((message) => message.id.startsWith("relaxed-recovery-")) ?? null);
      },
      advanceSystemControlDay: () => {
        const current = gameSession.getState();
        const next = advanceSeasonalDay(current.course, { ...current.world, week: current.world.week + 1 }, 0);
        dispatch({ type: "LOAD_GAME", course: next.course, world: next.world });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(next.course, next.world, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        const property = systemControlEnvelope(next.world).systems.find((system) => system.id === "property");
        return {
          greenFee: activeCourseLayout(next.course).greenFee,
          propertyMode: property?.mode ?? "missing",
          propertySource: property?.source ?? "missing",
        };
      },
      setM53SeasonalFixture: (season: SeasonName) => {
        if (!SEASONS.includes(season)) throw new Error(`Unknown M53 season "${season}"`);
        const current = gameSession.getState();
        const biome = current.course.theme ?? BIOME_KEYS[0];
        const fixture = M53_SEVERE_WEATHER_FIXTURES[biome][season];
        const dayOfWeek = fixture.absoluteDay % 7;
        const week = Math.floor(fixture.absoluteDay / 7) + 1;
        const nextWorld: World = {
          ...current.world,
          week,
          runSeed: fixture.seed,
          seasonal: createSeasonalState({
            runSeed: fixture.seed,
            theme: biome,
            week,
            day: dayOfWeek,
          }),
        };
        // Preserve the mounted Course and its tile/elevation array identities;
        // this hook exists specifically to exercise presentation cache
        // invalidation without a navigation, course load, or canvas remount.
        setWorld(() => nextWorld);
        live.restoreSnapshot(snapshotLiveSimulation({
          state: createLiveState(current.course, nextWorld, dayOfWeek),
          pendingCash: 0,
          speed: "paused",
          selectedGolferId: null,
        }));
      },
      setM53SurfaceCareFixture: (
        mode: "evidence" | "resolved" | "healthy" | "cue-only" | "mowing" = "evidence",
      ) => {
        const current = gameSession.getState();
        const nextCourse = mode === "resolved"
          ? resolveM53SurfaceCarePresentationFixture(current.course)
          : mode === "evidence"
            ? createM53SurfaceCarePresentationFixture(current.course)
            : createM53SurfaceCareRoutineFixture(current.course, mode);
        dispatch({ type: "LOAD_GAME", course: nextCourse, world: current.world });
        live.restoreSnapshot(snapshotLiveSimulation({
          state: createLiveState(
            nextCourse,
            current.world,
            0,
          ),
          pendingCash: 0,
          speed: "paused",
          selectedGolferId: null,
        }));
      },
      setZk330GroundingFixture: () => {
        const current = gameSession.getState();
        const fixtureCourse = createZk330GroundingCourse();
        const fixtureWorld = {
          ...current.world,
          runSeed: 330_330,
          cash: 250_000,
          isBankrupt: false,
          distressWeeks: 0,
        };
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: fixtureWorld });
        live.restoreSnapshot(snapshotLiveSimulation({
          state: createZk330GroundingLiveState(fixtureCourse, fixtureWorld, 0),
          pendingCash: 0,
          speed: "paused",
          selectedGolferId: 330,
        }));
      },
      setZk330GroundingProgress: (progress) => {
        const current = gameSession.getState();
        if (current.course.name !== "ZK-330 Grounded Golfer Traverse") {
          throw new Error("ZK-330 grounding fixture is not active");
        }
        live.restoreSnapshot(snapshotLiveSimulation({
          state: createZk330GroundingLiveState(current.course, current.world, progress),
          pendingCash: 0,
          speed: "paused",
          selectedGolferId: 330,
        }));
      },
      setZk330GroundingPause: () => {
        const current = gameSession.getState();
        if (current.course.name !== "ZK-330 Grounded Golfer Traverse") {
          throw new Error("ZK-330 grounding fixture is not active");
        }
        live.restoreSnapshot(snapshotLiveSimulation({
          state: createZk330GroundingPausedLiveState(current.course, current.world),
          pendingCash: 0,
          speed: "paused",
          selectedGolferId: 330,
        }));
      },
      setZk330CaptureState: (rotation, quality) => {
        setFixtureGraphicsQualityOverride(quality);
        setM52ReferenceCamera({
          id: `golfer-follow-r${rotation}` as BiomeCameraBookmark["id"],
          view: "golfer-follow",
          rotation,
          center: { x: 22, y: 20 },
          zoom: 2.2,
          focus: "golfer",
        });
      },
      zk330GroundingEvidence: () => zk330BankEvidence(gameSession.getState().course),
      setM52ReferenceBookmark: (view, rotation) => {
        const bookmark = biomeCameraBookmarks(gameSession.getState().course).find((candidate) =>
          candidate.view === view && candidate.rotation === rotation);
        if (!bookmark) throw new Error(`Unknown ZK-564 reference bookmark ${view}-r${rotation}`);
        setM52ReferenceCamera(bookmark);
      },
      startWeekCloseFixture: async (weekOverride?: number) => {
        const course = gameSession.getState().course;
        const world = { ...gameSession.getState().world, week: weekOverride ?? gameSession.getState().world.week, cash: Math.max(100_000, gameSession.getState().world.cash), runSeed: 424242, isBankrupt: false, distressWeeks: 0 };
        dispatch({ type: "LOAD_GAME", course, world });
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const state = createLiveState(course, world, 6);
        state.arrivals = [];
        state.nextArrivalIdx = 0;
        state.golfers = [];
        state.dayMinute = LIVE.day.closeMinute;
        let weekLedger = createWeekLedger(world.week);
        for (let dayIndex = 0; dayIndex < 6; dayIndex++) weekLedger = appendDayToLedger(weekLedger, {
          dayIndex, rounds: 4, revenue: 400,
          revenueBreakdown: { greenFees: 320, concessions: 80, byConcession: { snack_bar: 80 }, transactions: [] },
          costs: 250, profit: 150, avgSatisfaction: 82, reputationDelta: .25, conditionDelta: -.001,
          promoters: 3, detractors: 0, willReturnRate: .8,
        });
        live.restoreSnapshot(snapshotLiveSimulation({ state, pendingCash: 0, speed: "4x", selectedGolferId: null, weekLedger }));
        live.setSpeed("4x");
      },
      runGoldenWeek: async () => {
        const current = gameSession.getState();
        const course = createReferenceCourse();
        const world = {
          ...current.world,
          week: 1,
          cash: 100_000,
          runSeed: 424242,
          isBankrupt: false,
          distressWeeks: 0,
        };
        const run = runLiveDaysHeadless({ course, world, days: 7 });
        const liveSnapshot = snapshotLiveSimulation({
          state: run.live,
          pendingCash: 0,
          speed: "4x",
          selectedGolferId: null,
        });
        const payload: SavePayload = {
          course: run.course,
          world: run.world,
          history: historyRef.current,
          records: recordsRef.current,
          live: liveSnapshot, camera: readSaveCamera(),
          tutorial: tutorialProgress,
        };
        const beforeHash = hashGameState(payload);
        await saveToSlot("e2e-golden", "manual", "E2E golden path", payload);
        const loaded = await loadSlot("e2e-golden");
        if (!loaded) throw new Error("Golden-path slot failed to reload");
        const afterHash = hashGameState(loaded);
        dispatch({ type: "LOAD_GAME", course: loaded.course, world: loaded.world });
        live.restoreSnapshot(loaded.live);
        setHistory(loaded.history ?? []);
        recordsRef.current = loaded.records ?? emptyCourseRecords(loaded.course.holes.length);
        setRecords(recordsRef.current);
        setLast(loaded.history?.[loaded.history.length - 1]);
        setPrevOutcome(loaded.world.objectives?.outcome ?? "OPEN");
        setShowVictory(false);
        scenarioRecordedRef.current = loaded.world.campaign?.completed ?? loaded.world.objectives?.outcome === "WON";
        setPendingLoadingContext(null);
        flowDispatch({ type: "BACK_TO_TITLE" });
        flowDispatch({ type: "BEGIN_LOADING", label: t("loading.restoreCourse") });
        setPendingLoadingContext(null);
        flowDispatch({ type: "ENTER_GAME" });
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        return {
          beforeHash,
          afterHash,
          week: loaded.world.week,
          cash: loaded.world.cash,
          rounds: run.rounds,
        };
      },
      runResortGoldenPath: async () => {
        let fixtureCourse: Course = { ...createReferenceCourse(), property: starterPropertyCourse() };
        let fixtureWorld: World = { ...gameSession.getState().world, cash: 1_000_000, reputation: 82, enterprise: emptyPropertyEnterprise(), isBankrupt: false, distressWeeks: 0 };
        const commands: PropertyCommand[] = [
          { type: "BUILD", kind: "driving_range" },
          { type: "BUILD", kind: "clubhouse" },
          { type: "BUILD", kind: "restaurant" },
          { type: "BUILD", kind: "lodge" },
          { type: "BUILD", kind: "shuttle" },
          { type: "HIRE_SERVICE", role: "frontDesk" },
          { type: "HIRE_SERVICE", role: "housekeeping" },
          { type: "HIRE_SERVICE", role: "maintenance" },
          { type: "HIRE_SERVICE", role: "concierge" },
          { type: "HIRE_SERVICE", role: "foodService" },
          { type: "HIRE_SERVICE", role: "shuttleDrivers" },
          { type: "BOOK_PACKAGE", package: "stay_and_play" },
        ];
        for (const command of commands) {
          const result = applyPropertyCommand(fixtureCourse, fixtureWorld, command);
          if (!result.ok) throw new Error(result.message);
          fixtureCourse = result.course;
          fixtureWorld = result.world;
        }
        fixtureWorld = {
          ...fixtureWorld,
          enterprise: {
            ...fixtureWorld.enterprise!,
            resort: { ...fixtureWorld.enterprise!.resort, dirtyRooms: 2, serviceQueue: 2 },
          },
        };
        const recovered = applyPropertyCommand(fixtureCourse, fixtureWorld, { type: "RECOVER_SERVICE" });
        if (!recovered.ok) throw new Error(recovered.message);
        fixtureWorld = recovered.world;
        fixtureWorld = { ...fixtureWorld, week: fixtureWorld.week + 1 };
        const arrival = settlePropertyDay(fixtureCourse, fixtureWorld, 0, 0);
        const saveWorld = { ...arrival.world, staffRoster: normalizedStaff(arrival.world, arrival.course) };
        const midStayPayload: SavePayload = {
          course: arrival.course,
          world: saveWorld,
          history: historyRef.current,
          records: recordsRef.current,
          live: snapshotLiveSimulation({ state: createLiveState(arrival.course, saveWorld, 0), pendingCash: 0, speed: "paused", selectedGolferId: null }),
          tutorial: tutorialProgress,
        };
        const beforeHash = hashGameState(midStayPayload);
        await saveToSlot("e2e-m32", "manual", "M32 mid-stay", midStayPayload);
        const loaded = await loadSlot("e2e-m32");
        if (!loaded) throw new Error("M32 mid-stay slot failed to reload");
        const afterHash = hashGameState(loaded);
        const serviceDay = settlePropertyDay(loaded.course, loaded.world, 1, 0);
        const checkout = settlePropertyDay(serviceDay.course, serviceDay.world, 2, 0);
        const reservation = checkout.world.enterprise?.reservations.find((candidate) => candidate.package === "stay_and_play");
        dispatch({ type: "LOAD_GAME", course: checkout.course, world: checkout.world });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(checkout.course, checkout.world, 2), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        return {
          beforeHash,
          afterHash,
          status: reservation?.status ?? "missing",
          fulfilled: reservation?.entitlements?.filter((entitlement) => entitlement.status === "fulfilled").length ?? 0,
          total: reservation?.entitlements?.length ?? 0,
          folioTotal: reservation?.folio?.reduce((sum, item) => sum + item.amount, 0) ?? 0,
          value: reservation?.value ?? 0,
          serviceQueue: checkout.world.enterprise?.resort.serviceQueue ?? -1,
        };
      },
      runM33GoldenPath: async () => {
        let fixtureCourse: Course = { ...createReferenceCourse(), property: starterPropertyCourse() };
        let fixtureWorld: World = { ...gameSession.getState().world, cash: 2_000_000, reputation: 86, enterprise: emptyPropertyEnterprise(), isBankrupt: false, distressWeeks: 0, week: 3 };
        const runCommand = (command: PropertyCommand) => {
          const result = applyPropertyCommand(fixtureCourse, fixtureWorld, command);
          if (!result.ok) throw new Error(result.message);
          fixtureCourse = result.course;
          fixtureWorld = result.world;
        };
        runCommand({ type: "BUILD", kind: "driving_range" });
        runCommand({ type: "BUILD", kind: "clubhouse" });
        runCommand({ type: "BUILD", kind: "restaurant" });
        runCommand({ type: "HIRE_SERVICE", role: "foodService" });
        runCommand({ type: "LAUNCH_MEMBERSHIP" });
        runCommand({ type: "BUILD", kind: "safety_buffer" });
        runCommand({ type: "BUILD", kind: "netting" });
        runCommand({ type: "PLAN_DEVELOPMENT", kind: "houses", strategy: "retain", confirmed: true });
        for (let day = 0; day < 5; day++) {
          const result = settlePropertyDay(fixtureCourse, fixtureWorld, day, 0);
          fixtureCourse = result.course;
          fixtureWorld = { ...result.world, cash: result.world.cash + result.report.revenue - result.report.costs };
        }
        const home = fixtureCourse.property!.assets.find((asset) => asset.kind === "houses");
        if (!home) throw new Error("M33 phase did not create a residential asset");
        const safetyAssets = fixtureCourse.property!.assets.filter((asset) => asset.category === "safety");
        for (const asset of safetyAssets) runCommand({ type: "TOGGLE", assetId: asset.id });
        const riskWithoutMitigation = analyzeResidentialSafety(fixtureCourse, home.id).score;
        const center = { x: home.x + home.width / 2, y: home.y + home.height / 2 };
        const incidentDay = 5;
        const sequence = fixtureWorld.enterprise!.sequence;
        fixtureWorld = { ...fixtureWorld, runSeed: (1000 - ((fixtureWorld.week * 31 + incidentDay * 17 + sequence * 13) % 1000)) % 1000 };
        const incident = settlePropertyDay(fixtureCourse, fixtureWorld, incidentDay, 1, [{
          golferId: 0,
          holeId: "m33-live-hole",
          holeName: "Community 1st",
          teeSet: "member",
          shotType: "drive",
          from: { x: Math.max(0, home.x - 30), y: center.y },
          to: { x: Math.min(fixtureCourse.width - 1, home.x + home.width + 30), y: center.y },
        }]);
        fixtureCourse = incident.course;
        fixtureWorld = { ...incident.world, cash: incident.world.cash + incident.report.revenue - incident.report.costs };
        const midIncidentWorld = { ...fixtureWorld, staffRoster: normalizedStaff(fixtureWorld, fixtureCourse) };
        const midIncidentPayload: SavePayload = {
          course: fixtureCourse,
          world: midIncidentWorld,
          history: historyRef.current,
          records: recordsRef.current,
          live: snapshotLiveSimulation({ state: createLiveState(fixtureCourse, midIncidentWorld, 6), pendingCash: 0, speed: "paused", selectedGolferId: null }),
          tutorial: tutorialProgress,
        };
        const beforeHash = hashGameState(midIncidentPayload);
        await saveToSlot("e2e-m33", "manual", "M33 open resident claim", midIncidentPayload);
        const loadedMidIncident = await loadSlot("e2e-m33");
        if (!loadedMidIncident) throw new Error("M33 open-claim slot failed to reload");
        const afterHash = hashGameState(loadedMidIncident);
        fixtureCourse = loadedMidIncident.course;
        fixtureWorld = loadedMidIncident.world;
        const complaint = lastItem(fixtureWorld.enterprise!.complaints);
        const claim = lastItem(fixtureWorld.enterprise!.claims);
        if (!complaint || !claim) throw new Error("M33 incident did not create its complaint and claim evidence");
        runCommand({ type: "RESPOND_COMPLAINT", complaintId: complaint.id, response: "compensate" });
        runCommand({ type: "FILE_CLAIM", claimId: claim.id });
        runCommand({ type: "SETTLE_CLAIM", claimId: claim.id });
        for (const asset of safetyAssets) runCommand({ type: "TOGGLE", assetId: asset.id });
        const riskWithMitigation = analyzeResidentialSafety(fixtureCourse, home.id).score;
        const finalWorld = { ...fixtureWorld, staffRoster: normalizedStaff(fixtureWorld, fixtureCourse) };
        dispatch({ type: "LOAD_GAME", course: fixtureCourse, world: finalWorld });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(fixtureCourse, finalWorld, 6), pendingCash: 0, speed: "paused", selectedGolferId: null }));
        const loadedProperty = fixtureCourse.property!;
        const loadedEnterprise = finalWorld.enterprise!;
        const realEstateEntries = loadedEnterprise.ledger.filter((entry) => entry.category === "real_estate");
        return {
          beforeHash,
          afterHash,
          strategy: loadedProperty.developments[0]?.strategy ?? "missing",
          status: loadedProperty.developments[0]?.status ?? "missing",
          units: loadedProperty.units.length,
          households: loadedEnterprise.residents.length,
          tenure: loadedProperty.assets.find((asset) => asset.id === home.id)?.tenure ?? "missing",
          incidentKind: lastItem(loadedEnterprise.incidents)?.kind ?? "missing",
          complaintStatus: lastItem(loadedEnterprise.complaints)?.status ?? "missing",
          claimStatus: lastItem(loadedEnterprise.claims)?.status ?? "missing",
          riskWithoutMitigation,
          riskWithMitigation,
          protectedEasements: loadedProperty.easements.filter((easement) => easement.protected).length,
          realEstateRevenue: realEstateEntries.reduce((sum, entry) => sum + entry.revenue, 0),
          realEstateCosts: realEstateEntries.reduce((sum, entry) => sum + entry.cost, 0),
          residentLocalSpend: loadedEnterprise.residents.reduce((sum, resident) => sum + (resident.localSpend ?? 0), 0),
          residentMembers: loadedEnterprise.customers.filter((customer) => customer.segment === "resident" && customer.member).length,
          cash: finalWorld.cash,
        };
      },
      validateFixture: async (text: string) => {
        const { parseSaveText } = await import("./utils/save");
        const result = parseSaveText(text);
        return result.ok
          ? { ok: true as const, migratedFrom: result.migratedFrom ?? null }
          : { ok: false as const, error: result.error.message };
      },
      startTournamentFixture: async () => {
        const { createTournamentEvent, scheduleTournament } = await import("./game/tournaments/tournamentScheduling");
        const current = gameSession.getState();
        const fixtureWorld = { ...current.world, tournaments: { version: 2 as const, events: [] } };
        const created = createTournamentEvent({ course: current.course, world: fixtureWorld, tier: "local", currentDay: live.status.dayIndex, daysAhead: 1 });
        if (!created.ok) throw new Error(created.reason);
        const event = { ...created.event, scheduledWeek: current.world.week, scheduledDay: live.status.dayIndex };
        const tournamentWorld = scheduleTournament(fixtureWorld, event);
        dispatch({ type: "LOAD_GAME", course: current.course, world: tournamentWorld });
        live.restoreSnapshot(snapshotLiveSimulation({
          state: createLiveState(current.course, tournamentWorld, live.status.dayIndex),
          pendingCash: 0,
          speed: "4x",
          selectedGolferId: null,
        }));
        live.setSpeed("4x");
      },
      finishTournamentFixture: () => {
        if (!live.status.tournament) return;
        const tournamentDay = live.readLivePopulation().generation;
        // Drive up to 1,008 game minutes at the fixture's 4x speed, using
        // the same fixed-step clock and day settlement as ordinary play.
        for (let advance = 0; advance < 45; advance++) {
          live.advanceTime(2_000);
          if (live.readLivePopulation().generation === tournamentDay) continue;
          // Keep the next day's ordinary tee sheet out of the results capture.
          live.setSpeed("paused");
          return;
        }
        throw new Error("Tournament fixture did not settle within 45 clock advances.");
      },
      invalidateAndCancelTournamentFixture: () => {
        const current = gameSession.getState();
        const editedCourse = { ...current.course, holes: current.course.holes.map((hole) => ({ ...hole, pinPositions: { ...hole.pinPositions, B: null, C: null } })) };
        const warnedWorld = revalidateScheduledTournaments(editedCourse, current.world);
        const scheduled = tournamentCalendar(warnedWorld).events.find((event) => event.status === "scheduled");
        if (!scheduled) throw new Error("No scheduled tournament to invalidate");
        const eventWorld = { ...warnedWorld, week: scheduled.scheduledWeek };
        const prepared = prepareTournamentDay(editedCourse, eventWorld, scheduled.scheduledDay);
        dispatch({ type: "LOAD_GAME", course: editedCourse, world: prepared.world });
        live.restoreSnapshot(snapshotLiveSimulation({ state: createLiveState(editedCourse, prepared.world, scheduled.scheduledDay), pendingCash: 0, speed: "paused", selectedGolferId: null }));
      },
    };
    return () => {
      delete window.__coursecraftTest;
    };
  }, [dispatch, dirty, flow.base, flow.modal, flow.paused, followSelected, gameSession, live, pendingLoadingContext, pendingWeekReport, redoTerrainEdit, readSaveCamera, resolvedGraphicsQuality, runSeasonCommand, screen, selectWorkspace, setWorld, t, tutorialProgress, undoTerrainEdit]);

  function newGameFromMenu() {
    void audio.unlock();
    flowDispatch({ type: "OPEN_SETUP" });
  }

  function startNewGame(setup: GameSetup, openingDemo = false) {
    void audio.unlock();
    void audio.playSfx("confirm");
    setPendingLoadingContext(neutralLoadingBiomeContext(setup.theme));
    flowDispatch({ type: "BEGIN_LOADING", label: t("loading.growCourse") });
    window.setTimeout(() => {
      restartRun(setup);
      if (openingDemo) {
        const current = gameSession.getState();
        const progress = { ...createTutorialProgress(current.course, current.world), opening: newOpeningDemo() };
        setTutorialProgress(progress);
        saveTutorialProgress(progress);
        setShowTutorialOffer(false);
        updateAppProfile({ tutorialOffered: true });
        prepareTutorialPaintCorridor();
      }
      live.setSpeed(openingDemo ? "paused" : appProfile.gameplay.defaultGameSpeed);
      setPendingLoadingContext(null);
      flowDispatch({ type: "ENTER_GAME" });
    }, 0);
  }

  function loadFromMenu() {
    void audio.unlock();
    setSaveModalCanSave(false);
    flowDispatch({ type: "OPEN_MODAL", modal: "save-load" });
  }

  function finishSaveRestore(payload: SavePayload, announce = false) {
    // Prepare the accepted flight's renderer, scene code, and base atlas while
    // the loading screen paints. Only the mounted renderer activates the atlas.
    if (payload.world.playerPro?.activeRound?.phase === "flight" && saveAvailableInEdition(payload)) {
      const theme = payload.course.theme;
      void Promise.all([
        loadPixiStage(),
        loadCourseSceneModules(),
        import("./render/atlas").then(({ prefetchCourseBaseAtlas }) => prefetchCourseBaseAtlas(theme, resolvedGraphicsQuality)),
      ]).catch(() => {});
    }
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        // GameSession publishes to a synchronous store. Commit its new course
        // together with the screen transition and the rest of the restored UI.
        flushSync(() => {
          const applied = applyLoadedGame(payload);
          setPendingLoadingContext(null);
          flowDispatch({ type: applied ? "ENTER_GAME" : "BACK_TO_TITLE" });
          if (applied && announce) {
            const loaded: PaintNotice = { notice: "save.loaded" };
            setPaintFeedback(loaded);
            window.setTimeout(() => setPaintFeedback(current => current === loaded ? null : current), 2000);
          }
        });
      }, 0);
    });
  }

  async function continueFromMenu() {
    void audio.unlock();
    const recent = await mostRecentSlot();
    if (!recent) {
      setPendingLoadingContext(null);
      return;
    }
    setPendingLoadingContext(neutralLoadingBiomeContext(recent.theme));
    flowDispatch({ type: "BEGIN_LOADING", label: t("loading.restoreLatest") });
    const loaded = await loadSlot(recent.id);
    if (!loaded) {
      setPendingLoadingContext(null);
      flowDispatch({ type: "BACK_TO_TITLE" });
      return;
    }
    setPendingLoadingContext(savedLoadingBiomeContext(loaded));
    finishSaveRestore(loaded);
  }

  function takeBridgeLoan() {
    if (!canTakeBridgeLoan(course, world, BALANCE)) return;
    dispatch({ type: "TAKE_LOAN", kind: "BRIDGE" });
    setShowBridgePrompt(false);
  }

  function takeExpansionLoan() {
    if (!canTakeExpansionLoan(course, world, BALANCE)) return;
    dispatch({ type: "TAKE_LOAN", kind: "EXPANSION" });
  }

  function purchaseParcel(parcelId: string) {
    const parcel = course.estate?.parcels.find((entry) => entry.id === parcelId);
    if (!parcel) return;
    dispatch({ type: "PURCHASE_PARCEL", parcelId });
    setA11yMessage(t("land.purchased", { name: parcel.name }));
    setPaintFeedback(null);
  }

  function applyTileChange(idx: number, next: Terrain, opts?: { silent?: boolean }): boolean {
    if (world.isBankrupt) return false;
    if (!isTerrainUnlocked(next, world.reputation)) {
      setPaintFeedback(t("progression.locked", { reputation: terrainMinReputation(next) }));
      return false;
    }
    const x = idx % course.width;
    const y = Math.floor(idx / course.width);
    if (!isOwnedTile(course, x, y)) {
      if (!opts?.silent) setPaintFeedback(t("land.buildBlocked"));
      return false;
    }
    const preview = previewTerrainStroke(
      course,
      [{ x, y }],
      next,
      world.cash,
      costMult,
      world.reputation,
      world.constraints?.protectedTrees,
      {
        season: seasonalPresentation.climate.calendar.season,
        currentWeather: seasonalPresentation.weather,
        publishedForecast: world.seasonal?.forecast ?? [],
        operatingCostMult,
        waterPolicy: world.seasonal?.operations.waterPolicy,
      },
    );
    if (preview.blockedBySite) { setPaintFeedback(t("grounds.terrain")); return false; }
    if (!preview.affordable) {
      setPaintFeedback(t("error.insufficientFunds", {
        amount: formatQuote(preview.net),
      }));
      return false;
    }
    if (
      preview.changedCount === 0
      && preview.elevationDeltas.length === 0
      && preview.removedObstacles.length === 0
    ) {
      if (preview.excluded.protected > 0 && !opts?.silent) {
        setPaintFeedback(preview.excludedTiles.some((cell) => cell.reason === "protected" && cell.terrain === "fairway")
          ? t("terrainStroke.keepMarkers") : t("terrainStroke.protectedIsland"));
      }
      return preview.excludedCount === 0;
    }

    // Dispatch PAINT_TILES action
    dispatch({
      type: "PAINT_TILES",
      tiles: preview.acceptedTiles,
    });

    // Track capital spending since last simulate (separate from game state)
    setCapital((c) => ({
      spent: c.spent + preview.charged,
      refunded: c.refunded + preview.refunded,
      byTerrainSpent: {
        ...c.byTerrainSpent,
        [next]: (c.byTerrainSpent[next] ?? 0) + preview.charged,
      },
      byTerrainTiles: {
        ...c.byTerrainTiles,
        [next]: (c.byTerrainTiles[next] ?? 0) + preview.changedCount,
      },
    }));
    setPaintFeedback(null);
    if (!opts?.silent) void audio.playSfx("brush");
    return true;
  }

  function applyTerrainAt(x: number, y: number, next: Terrain, opts?: { silent?: boolean }) {
    const idx = y * course.width + x;
    applyTileChange(idx, next, opts);
  }

  const buildTerrainSurfaceFeature = useCallback((points: Point[], allowedIndices?: ReadonlySet<number>) => {
    const maxKnots = 128;
    const stride = Math.max(1, Math.ceil(points.length / maxKnots));
    const sampled = points
      .filter((_, index) => index % stride === 0 || index === points.length - 1)
      .map((point) => ({ ...point }));
    if (sampled.length === 1) {
      sampled[0] = {
        x: Math.floor(sampled[0].x) + 0.5,
        y: Math.floor(sampled[0].y) + 0.5,
      };
    }
    let knots = terrainTool === "spline"
      ? sampled
      : simplifySurfacePoints(sampled, terrainTool === "area" ? 0.28 : 0.42);
    if (terrainTool === "area" && knots.length >= 3) {
      const first = knots[0];
      const last = knots[knots.length - 1];
      if (Math.hypot(last.x - first.x, last.y - first.y) <= 1) {
        knots = [...knots.slice(0, -1), { ...first }];
      }
    }
    const feature = terrainTool === "area" && knots.length >= 3
      ? regionFeature(course, selected, knots)
      : corridorFeature(course, selected, knots, Math.max(0.9, terrainBrushWidth));
    const raster = rasterizeSurfaceFeatureDetailed(feature, course.width, course.height, allowedIndices);
    const coveragePoints = raster.tiles;
    feature.coverage = coveragePoints.map((point) => point.y * course.width + point.x);
    feature.renderRings = raster.rings;
    return { feature, coveragePoints };
  }, [course, selected, terrainBrushWidth, terrainTool]);

  const getTerrainStrokePreview = useCallback((points: Point[]): SurfaceEditorTerrainPreview => {
    const startedAt = selected === "path" ? performance.now() : 0;
    const { feature, coveragePoints } = buildTerrainSurfaceFeature(points, openingPaintTargetIds ?? undefined);
    const preview = previewTerrainStroke(
      course,
      coveragePoints,
      selected,
      world.cash,
      costMult,
      world.reputation,
      world.constraints?.protectedTrees,
      {
        season: seasonalPresentation.climate.calendar.season,
        currentWeather: seasonalPresentation.weather,
        publishedForecast: world.seasonal?.forecast ?? [],
        operatingCostMult,
        waterPolicy: world.seasonal?.operations.waterPolicy,
      },
    );
    if (selected !== "path") return preview;
    const accepted = new Set(preview.acceptedTiles.map((point) => point.y * course.width + point.x));
    const clipped = rasterizeSurfaceFeatureDetailed(feature, course.width, course.height, accepted);
    const acceptedFeature: SurfaceFeature = { ...feature, coverage: clipped.tiles.map((point) => point.y * course.width + point.x), renderRings: clipped.rings };
    const tiles = [...course.tiles]; for (const point of preview.acceptedTiles) tiles[point.y * course.width + point.x] = point.terrain;
    const pathSource = { width: course.width, height: course.height, tiles, surfaceIntent: appendSurfaceFeature({ ...course, tiles }, acceptedFeature) };
    return { ...preview, surfaceFeature: acceptedFeature, surfaceCommitAllowed: accepted.size > 0, pathAffectedCoverage: [...accepted],
      pathSource, pathQuoteMs: performance.now() - startedAt };
  }, [
    buildTerrainSurfaceFeature,
    openingPaintTargetIds,
    course,
    selected,
    world.cash,
    costMult,
    world.reputation,
    world.constraints?.protectedTrees,
    world.seasonal?.forecast,
    world.seasonal?.operations.waterPolicy,
    operatingCostMult,
    seasonalPresentation.climate.calendar.season,
    seasonalPresentation.weather,
  ]);

  const commitTerrainStroke = useCallback((points: Point[]) => {
    if (world.isBankrupt) return;
    const preview = getTerrainStrokePreview(points);
    if (preview.blockedBySite) { setPaintFeedback(t("grounds.terrain")); return; }
    if (!preview.affordable) {
      setPaintFeedback(
        `Terrain stroke needs ${formatQuote(preview.net)}; ` +
        `${formatQuote(preview.cash)} available (${formatQuote(preview.shortfall)} short).`
      );
      return;
    }
    if (!terrainStrokeHasChanges(preview)) {
      if (preview.excluded.locked > 0) {
        setPaintFeedback(t("progression.locked", { reputation: terrainMinReputation(selected) }));
      } else if (preview.excluded.protected > 0) {
        setPaintFeedback(preview.excludedTiles.some((cell) => cell.reason === "protected" && cell.terrain === "fairway")
          ? t("terrainStroke.keepMarkers") : t("terrainStroke.protectedIsland"));
      } else if (preview.excluded.unowned > 0) {
        setPaintFeedback(t("land.buildBlocked"));
      } else if (openingPaintTargetIds) {
        setPaintFeedback(t("opening.paintRecovery"));
      } else {
        setPaintFeedback(null);
      }
      return;
    }

    const { feature } = buildTerrainSurfaceFeature(points, openingPaintTargetIds ?? undefined);
    const acceptedIndices = new Set(
      preview.acceptedTiles.map((point) => point.y * course.width + point.x),
    );
    const acceptedRaster = rasterizeSurfaceFeatureDetailed(
      feature,
      course.width,
      course.height,
      acceptedIndices,
    );
    feature.coverage = acceptedRaster.tiles.map((point) => point.y * course.width + point.x);
    feature.renderRings = acceptedRaster.rings;
    dispatch({ type: "PAINT_TILES", tiles: preview.acceptedTiles, surfaceFeature: feature });
    setCapital((capital) => ({
      spent: capital.spent + preview.charged,
      refunded: capital.refunded + preview.refunded,
      byTerrainSpent: {
        ...capital.byTerrainSpent,
        [selected]: (capital.byTerrainSpent[selected] ?? 0) + preview.charged,
      },
      byTerrainTiles: {
        ...capital.byTerrainTiles,
        [selected]: (capital.byTerrainTiles[selected] ?? 0) + preview.changedCount,
      },
    }));
    if (preview.excludedCount > 0) {
      setPaintFeedback(
        `Painted ${preview.changedCount} tiles; skipped ${preview.excludedCount} invalid ` +
        `(${preview.excluded.unowned} unowned, ${preview.excluded.outOfBounds} outside, ` +
        `${preview.excluded.locked} locked, ${preview.excluded.protected} protected-tree islands).`
      );
    } else {
      setPaintFeedback(null);
    }
    void audio.playSfx("brush");
  }, [world.isBankrupt, getTerrainStrokePreview, buildTerrainSurfaceFeature, openingPaintTargetIds, selected, course.width, course.height, dispatch, audio, t]);

  const getFineGreenStrokePreview = useCallback((points: Point[]): FineGreenSculptPreview => (
    computeFineGreenSculptPreview({
      course,
      points,
      brush: fineGreenBrush,
      radius: fineGreenRadius,
      costMult,
    })
  ), [course, costMult, fineGreenBrush, fineGreenRadius]);

  const commitFineGreenStroke = useCallback((points: Point[]) => {
    if (world.isBankrupt) return;
    const preview = getFineGreenStrokePreview(points);
    if (preview.changedSamples === 0) {
      setPaintFeedback(preview.clippedPoints > 0
        ? "Fine contour brushes apply only to existing green terrain."
        : null);
      return;
    }
    if (preview.netCost > world.cash) {
      setPaintFeedback(t("error.earthworksFunds", {
        amount: formatQuote(preview.netCost),
      }));
      return;
    }
    dispatch({ type: "SCULPT_GREEN", surface: preview.surface });
    setCapital((capital) => ({
      ...capital,
      spent: capital.spent + preview.netCost,
    }));
    setPaintFeedback(preview.clippedPoints > 0
      ? `Shaped ${preview.changedSamples} fine samples; clipped ${preview.clippedPoints} off-green points.`
      : null);
    setA11yMessage(`Green contour ${fineGreenBrush} applied to ${preview.changedSamples} samples.`);
    void audio.playSfx("sculpt");
  }, [audio, dispatch, fineGreenBrush, getFineGreenStrokePreview, t, world.cash, world.isBankrupt]);

  const getSurfaceFeatureEditPreview = useCallback((feature: SurfaceFeature): SurfaceEditorTerrainPreview | null => {
    const startedAt = performance.now();
    const prepared = prepareSurfaceFeatureEdit(
      course,
      feature,
      world.cash,
      costMult,
      world.reputation,
      world.constraints?.protectedTrees,
      {
        season: seasonalPresentation.climate.calendar.season,
        currentWeather: seasonalPresentation.weather,
        publishedForecast: world.seasonal?.forecast ?? [],
        operatingCostMult,
        waterPolicy: world.seasonal?.operations.waterPolicy,
      },
    );
    if (feature.terrain !== "path") recordM35Metric("surfacePreview", performance.now() - startedAt);
    if (!prepared) return null;
    if (feature.terrain !== "path") return { ...prepared.preview, surfaceCommitAllowed: prepared.commitAllowed };
    const originalCoverage = course.surfaceIntent?.features.find((current) => current.id === feature.id)?.coverage ?? [];
    const pathAffectedCoverage = [...new Set([...originalCoverage, ...prepared.feature.coverage])].sort((a, b) => a - b);
    const pathSource = { width: course.width, height: course.height, tiles: prepared.tiles, surfaceIntent: prepared.intent };
    return { ...prepared.preview, surfaceFeature: prepared.feature, surfaceCommitAllowed: prepared.commitAllowed, pathAffectedCoverage,
      pathSource, pathQuoteMs: performance.now() - startedAt };
  }, [course, world.cash, world.reputation, world.constraints?.protectedTrees, world.seasonal?.forecast, world.seasonal?.operations.waterPolicy, costMult, operatingCostMult, seasonalPresentation.climate.calendar.season, seasonalPresentation.weather]);

  const commitSurfaceFeatureEdit = useCallback((feature: SurfaceFeature) => {
    const startedAt = performance.now();
    if (world.isBankrupt) return;
    const prepared = prepareSurfaceFeatureEdit(
      course,
      feature,
      world.cash,
      costMult,
      world.reputation,
      world.constraints?.protectedTrees,
      {
        season: seasonalPresentation.climate.calendar.season,
        currentWeather: seasonalPresentation.weather,
        publishedForecast: world.seasonal?.forecast ?? [],
        operatingCostMult,
        waterPolicy: world.seasonal?.operations.waterPolicy,
      },
    );
    if (prepared?.preview.blockedBySite) { setPaintFeedback(t("grounds.terrain")); return; }
    if (!prepared?.commitAllowed) {
      setPaintFeedback(t("progression.locked", { reputation: terrainMinReputation(feature.terrain) }));
      return;
    }
    if (!prepared.preview.affordable) {
      setPaintFeedback(
        `Terrain edit needs ${formatQuote(prepared.preview.net)}; ` +
        `${formatQuote(prepared.preview.cash)} available ` +
        `(${formatQuote(prepared.preview.shortfall)} short).`,
      );
      return;
    }
    dispatch({ type: "EDIT_SURFACE_FEATURE", feature });
    setCapital((capital) => ({
      spent: capital.spent + prepared.preview.charged,
      refunded: capital.refunded + prepared.preview.refunded,
      byTerrainSpent: {
        ...capital.byTerrainSpent,
        [feature.terrain]: (capital.byTerrainSpent[feature.terrain] ?? 0) + prepared.preview.charged,
      },
      byTerrainTiles: {
        ...capital.byTerrainTiles,
        [feature.terrain]: (capital.byTerrainTiles[feature.terrain] ?? 0) + prepared.preview.changedCount,
      },
    }));
    setPaintFeedback(prepared.preview.excludedCount > 0
      ? `Updated surface; skipped ${prepared.preview.excludedCount} unowned tiles.`
      : null);
    recordM35Metric("surfaceCommit", performance.now() - startedAt);
    void audio.playSfx("brush");
  }, [
    audio,
    costMult,
    course,
    dispatch,
    t,
    world.cash,
    world.constraints?.protectedTrees,
    world.isBankrupt,
    world.reputation,
    world.seasonal?.forecast,
    world.seasonal?.operations.waterPolicy,
    operatingCostMult,
    seasonalPresentation.climate.calendar.season,
    seasonalPresentation.weather,
  ]);

  // Width is persisted only in corridor.geometry.width. The pending toolbar
  // choice is a transient editor draft and uses the normal atomic quote.
  const selectedPathCorridor = useMemo(() => {
    if (terrainTool !== "edit" || editorMode !== "PAINT") return null;
    const feature = course.surfaceIntent?.features.find((current) => current.id === selectedSurfaceFeatureId);
    return feature?.terrain === "path" && feature.geometry.kind === "corridor" ? feature : null;
  }, [course.surfaceIntent, editorMode, selectedSurfaceFeatureId, terrainTool]);
  const pathWidthCandidate = useMemo(() => {
    if (!selectedPathCorridor || selectedPathCorridor.geometry.kind !== "corridor" || pathWidthDraft === null || pathWidthDraft === selectedPathCorridor.geometry.width) return null;
    return { ...selectedPathCorridor, geometry: { ...selectedPathCorridor.geometry, width: pathWidthDraft } };
  }, [pathWidthDraft, selectedPathCorridor]);
  const pathWidthPreview = useMemo(() => pathWidthCandidate ? getSurfaceFeatureEditPreview(pathWidthCandidate) : null,
    [getSurfaceFeatureEditPreview, pathWidthCandidate]);

  // Smart fairway painting: paint fairway along centerline with specified width in yards
  function smartPaintFairway(widthYards: number) {
    if (world.isBankrupt) return;
    const hole = course.holes[activeHoleIndex];
    if (!hole.tee || !hole.green) return;

    // Use the active path if available, otherwise use straight line from tee to green
    const activePath = readActiveHoleScore()?.path;
    const centerline = activePath && activePath.length >= 2 ? activePath : [hole.tee, hole.green];
    
    // Convert width from yards to tiles (half-width for radius)
    const radiusTiles = (widthYards / 2) / course.yardsPerTile;
    
    // Collect all tiles to paint (avoid duplicates)
    const tilesToPaint = new Set<string>();
    const tilesToPaintData: Array<{ x: number; y: number; prev: Terrain }> = [];

    // Sample points along centerline and paint in circles
    for (let i = 0; i < centerline.length; i++) {
      const center = centerline[i];
      const r2 = radiusTiles * radiusTiles;
      
      // Iterate over a square grid and check if point is within circle
      for (let dy = -Math.ceil(radiusTiles); dy <= Math.ceil(radiusTiles); dy++) {
        for (let dx = -Math.ceil(radiusTiles); dx <= Math.ceil(radiusTiles); dx++) {
          if (dx * dx + dy * dy > r2) continue;
          
          const x = center.x + dx;
          const y = center.y + dy;
          
          // Skip out of bounds
          if (x < 0 || y < 0 || x >= course.width || y >= course.height) continue;
          
          // Skip if already collected
          const key = `${x},${y}`;
          if (tilesToPaint.has(key)) continue;
          
          const idx = y * course.width + x;
          const prev = course.tiles[idx];
          
          // Don't overwrite green, tee, or water (preserve important features)
          if (prev === "green" || prev === "tee" || prev === "water") continue;
          
          tilesToPaint.add(key);
          tilesToPaintData.push({ x, y, prev });
        }
      }
    }

    // Calculate total cost
    let totalNet = 0;
    for (const tile of tilesToPaintData) {
      const cost = computeTerrainChangeCost(tile.prev, "fairway", costMult, course.theme);
      totalNet += cost.net;
    }

    // Check affordability
    if (totalNet > 0 && world.cash < totalNet) {
      setPaintFeedback(t("error.insufficientFairway", { amount: formatQuote(totalNet) }));
      return;
    }

    // Apply all changes (use silent for all but the last one to avoid sound spam)
    for (let i = 0; i < tilesToPaintData.length; i++) {
      const tile = tilesToPaintData[i];
      applyTerrainAt(tile.x, tile.y, "fairway", { silent: i < tilesToPaintData.length - 1 });
    }
  }

  function startWizard() {
    setGroundSelection(null);
    selectWorkspace("design");
    setEditorMode("HOLE_WIZARD");
    selectWizardHole(activeHoleIndex);
  }

  function startPlaceTee() {
    startWizard();
    setWizardStep(course.holes[activeHoleIndex]?.tee ? "MOVE_TEE" : "TEE");
  }

  function startPlaceGreen() {
    startWizard();
    const hole = course.holes[activeHoleIndex];
    if (!hole.tee && draftTee) setDraftTee(draftTee);
    setWizardStep(hole.green ? "MOVE_GREEN" : hole.tee || draftTee ? "GREEN" : "TEE");
  }

  function nextHoleWizard() {
    const next = course.holes.findIndex((hole, i) => i > activeHoleIndex && (!hole.tee || !hole.green));
    const earlier = course.holes.findIndex((hole, i) => i < activeHoleIndex && (!hole.tee || !hole.green));
    const index = next >= 0 ? next : earlier;
    if (index >= 0) {
      setGroundSelection(null);
      selectWorkspace("design");
      setEditorMode("HOLE_WIZARD");
      selectWizardHole(index);
    }
  }

  function closeTeeReview() {
    if (teeReview?.action.type === "MOVE_TEE") {
      setDraftTee(course.holes[teeReview.action.holeIndex]?.tee ?? null);
      setWizardStep("MOVE_TEE");
    }
    setTeeReview(null);
  }

  function commitTeeEdit(action: TeeGroundReview["action"]) {
    const before = gameSession.getState().course;
    dispatch(action);
    if (gameSession.getState().course === before) {
      closeTeeReview();
      setPaintFeedback(t("teeGround.stale"));
      return;
    }
    if (action.type === "SET_TEE_BOX") setSelectedTeeSet(action.teeSet);
    else if (!activeTutorial && holeEditMode === "global") activateTerrainEditing();
    setPendingTeePlacement(null);
    setTeeReview(null);
    setPaintFeedback(null);
    void audio.playSfx("confirm");
  }

  function moveMarker(markerType: "tee" | "green", newPos: Point) {
    const hole = course.holes[activeHoleIndex];
    const oldPos = markerType === "tee" ? hole?.tee : hole?.green;
    if (world.isBankrupt || !oldPos || (oldPos.x === newPos.x && oldPos.y === newPos.y)) return;
    const action = { holeIndex: activeHoleIndex, position: newPos, oldPosition: oldPos };
    const quote = markerType === "tee" ? quoteTeeGround(course, activeHoleIndex, "member", newPos, costMult) : null;
    if (quote?.restore) {
      setTeeReview({ action: { type: "MOVE_TEE", ...action }, quote });
      return;
    }
    // The old putting surface remains in use and earns no salvage.
    const net = quote?.net ?? computeTerrainChangeCost(course.tiles[newPos.y * course.width + newPos.x], "green", costMult, course.theme).net;
    if (net > 0 && world.cash < net) {
      if (markerType === "tee") setDraftTee(oldPos);
      else setDraftGreen(oldPos);
      setPaintFeedback(t("error.insufficientMove", { marker: markerType, amount: formatQuote(net) }));
      return;
    }
    if (markerType === "tee") commitTeeEdit({ type: "MOVE_TEE", ...action, quotedNet: net });
    else {
      dispatch({ type: "MOVE_GREEN", ...action });
      if (!activeTutorial && holeEditMode === "global") activateTerrainEditing();
      void audio.playSfx("confirm");
    }
  }

  function confirmWizardWithValues(tee: Point, green: Point) {
    if (world.isBankrupt) return;

    const { course: current, world: account } = gameSession.getState();
    const plan = holePlacement(current, activeHoleIndex, tee, green, costMult, account.cash);
    if (plan.error !== null) {
      setPaintFeedback(plan.error);
      setDraftGreen(null);
      return;
    }
    dispatch({ type: "PLACE_HOLE", holeIndex: activeHoleIndex, tee, green });
    if (!gameSession.getState().course.holes[activeHoleIndex]?.green) return;
    void audio.playSfx("confirm");
    setDismissedFlag(null);
    if (!activeTutorial) activateTerrainEditing("curve", "fairway");
    setSelectedTeeSet("member");
    setPaintFeedback(null);
    setWizardStep("CONFIRM");
    setDraftTee(tee);
    setDraftGreen(green);
    if (activeTutorial) setMinimapJump((previous) => ({
      center: { x: (tee.x + green.x) / 2, y: (tee.y + green.y) / 2 },
      nonce: (previous?.nonce ?? 0) + 1,
    }));
    if (activeTutorial?.stage === "public-three") {
      const next = plan.course.holes.findIndex(hole => !hole.tee || !hole.green);
      if (next >= 0) selectWizardHole(next);
    }
  }

  function previewTeeBox(teeSet: TeeSet, point: Point): boolean {
    const hole = course.holes[activeHoleIndex];
    if (!hole) return false;
    if (markerObstruction(course, point) || isWaterHazard(course.tiles[point.y * course.width + point.x])) { setPaintFeedback(t("grounds.occupied")); return false; }
    const prospective = withNormalizedHoleSetup({ ...hole, teeBoxes: { ...hole.teeBoxes, [teeSet]: point }, ...(teeSet === "member" ? { tee: point } : {}) });
    const issue = validateHoleCourseSetup(course, prospective).find((entry) => entry.code === "OUT_OF_BOUNDS" || entry.code === "DUPLICATE" || entry.code === "TEE_ORDER");
    if (issue) { setPaintFeedback(issue.message); return false; }
    const quote = quoteTeeGround(course, activeHoleIndex, teeSet, point, costMult);
    if (quote.restore) setTeeReview({ action: { type: "SET_TEE_BOX", holeIndex: activeHoleIndex, teeSet, position: point }, quote });
    else setPendingTeePlacement({ holeIndex: activeHoleIndex, teeSet, point, netCost: quote.net });
    setPaintFeedback(null);
    return true;
  }

  function commitTeeBox(holeIndex: number, teeSet: TeeSet, point: Point, netCost: number) {
    if (netCost > world.cash) { setPaintFeedback(t("error.insufficientFunds", { amount: formatQuote(netCost) })); return; }
    commitTeeEdit({ type: "SET_TEE_BOX", holeIndex, teeSet, position: point, quotedNet: netCost });
  }

  useEffect(() => {
    if (!setupPlacement && !pendingTeePlacement) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setSetupPlacement(null);
      setPendingTeePlacement(null);
      setPaintFeedback(null);
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, [setupPlacement, pendingTeePlacement]);

  function removeTeeBox(teeSet: TeeSet) {
    const hole = course.holes[activeHoleIndex];
    if (!hole || !getTeeBox(hole, teeSet)) return;
    const remaining = TEE_SETS.filter((set) => set !== teeSet && getTeeBox(hole, set)).length;
    const quote = quoteTeeGround(course, activeHoleIndex, teeSet, null, costMult);
    const action = { type: "REMOVE_TEE_BOX" as const, holeIndex: activeHoleIndex, teeSet };
    if (remaining === 0 || quote.restore) setTeeReview({ action, quote, finalTee: remaining === 0 });
    else commitTeeEdit({ ...action, quotedNet: quote.net });
  }

  function setTeePar(teeSet: TeeSet, setting: ParSetting) {
    setCourse((current) => {
      const holes = current.holes.slice();
      const hole = holes[activeHoleIndex];
      if (!hole) return current;
      holes[activeHoleIndex] = withNormalizedHoleSetup({
        ...hole,
        parByTee: { ...hole.parByTee, [teeSet]: setting },
        ...(teeSet === "member" ? { parMode: setting.mode, parManual: setting.mode === "MANUAL" ? setting.par : undefined } : {}),
      });
      return { ...current, holes };
    });
  }

  function setPinPosition(pinRotation: PinRotation, point: Point): boolean {
    if (point.x < 0 || point.y < 0 || point.x >= course.width || point.y >= course.height) { setPaintFeedback("Pin position is out of bounds."); return false; }
    if (course.tiles[point.y * course.width + point.x] !== "green") { setPaintFeedback(`Pin ${pinRotation} must sit on existing green terrain.`); return false; }
    const hole = course.holes[activeHoleIndex];
    if (!hole) return false;
    if (markerObstruction(course, point)) { setPaintFeedback(t("grounds.occupied")); return false; }
    const prospective = withNormalizedHoleSetup({ ...hole, pinPositions: { ...hole.pinPositions, [pinRotation]: point }, ...(pinRotation === "A" ? { green: point } : {}) });
    const issue = validateHoleCourseSetup(course, prospective).find((entry) => entry.code === "DUPLICATE");
    if (issue) { setPaintFeedback(issue.message); return false; }
    dispatch({ type: "SET_PIN_POSITION", holeIndex: activeHoleIndex, pinRotation, position: point });
    setPaintFeedback(null);
    return true;
  }

  function handleCanvasClick(x: number, y: number) {
    if (import.meta.env.MODE === "e2e") zk470LastPointerCellRef.current = { x, y };
    if (world.isBankrupt) return;
    // Unlock audio on first canvas interaction
    void audio.unlock();
    if (x >= 0 && y >= 0 && x < course.width && y < course.height && !isOwnedTile(course, x, y)) {
      setPaintFeedback(t("land.buildBlocked"));
      return;
    }
    
    // Check bounds (only for marker placement, not for painting which supports infinite canvas)
    if (editorMode === "HOLE_WIZARD" && (x < 0 || y < 0 || x >= course.width || y >= course.height)) {
      setPaintFeedback(t("error.markersBounds"));
      return;
    }
    if (setupPlacement) {
      const accepted = setupPlacement.kind === "tee"
        ? previewTeeBox(setupPlacement.key, { x, y })
        : setPinPosition(setupPlacement.key, { x, y });
      if (accepted) {
        setSetupPlacement(null);
        if (setupPlacement.kind === "pin") void audio.playSfx("confirm");
      }
      return;
    }
    
    if (groundSelection && workspace === "design" && (editorMode === "OBSTACLE" || editorMode === "DECOR" || editorMode === "PAINT")) {
      if (groundSelection.phase === "pick") {
        if (decorationAtTile(course, x, y) || course.obstacles.some(o => o.x === x && o.y === y)) {
          setGroundSelection({ phase: "review", point: { x, y } });
          setPaintFeedback(null);
        } else setPaintFeedback(t("grounds.pick"));
      } else if (groundSelection.phase === "move") {
        const { kind, from } = groundSelection;
        const move = { type: "MOVE_GROUND_OBJECT" as const, kind, from, to: { x, y } };
        const proposed = planGroundMove(course, move);
        if (!proposed) { setPaintFeedback(t("grounds.occupied")); return; }
        const deck = kind === "decor" && decorationAtTile(course, from.x, from.y);
        if (deck) {
          const route = crossingDetour(course, deck, decorationAtTile(proposed, x, y));
          if (route && route.newSteps == null && !window.confirm(t("grounds.moveDeck"))) return;
        }
        dispatch(move);
        setGroundSelection(null);
        setPaintFeedback(null);
      }
      return;
    }

    // Check if clicking on existing tee/green marker (direct interaction)
    // Only check if not already in HOLE_WIZARD mode (to avoid conflicts)
    if (editorMode !== "HOLE_WIZARD") {
      // Check for tee markers (within course bounds)
      if (x >= 0 && y >= 0 && x < course.width && y < course.height) {
        for (let i = 0; i < course.holes.length; i++) {
          const hole = course.holes[i];
          for (const teeSet of TEE_SETS) {
            const tee = getTeeBox(hole, teeSet);
            if (!tee || tee.x !== x || tee.y !== y) continue;
            setSelectedTeeSet(teeSet);
            activateTerrainEditing();
            enterHoleEditMode(i, teeSet);
            return;
          }
          if (hole.green && hole.green.x === x && hole.green.y === y) {
            setActiveHoleIndex(i);
            setEditorMode("HOLE_WIZARD");
            setWizardStep("MOVE_GREEN");
            setDraftTee(hole.tee);
            setDraftGreen({ x, y });
            return;
          }
        }
      }
    }
    
    if (editorMode === "SCULPT") {
      if (x < 0 || y < 0 || x >= course.width || y >= course.height) return;
      // Native captured pointer strokes own fine-green sculpting so mouse and
      // touch share continuous previews and one atomic undo entry.
      if (course.tiles[y * course.width + x] === "green") return;
      const deltas = computeSculptDeltas(course, x, y, sculptBrush, sculptRadius);
      if (deltas.length === 0) return;
      const cost = computeElevationChangeCost(
        sculptSteps(deltas),
        costMult,
        course.theme,
      ).net;
      if (cost > world.cash) {
        setPaintFeedback(t("error.earthworksFunds", { amount: formatQuote(cost) }));
        return;
      }
      setPaintFeedback(null);
      dispatch({ type: "SCULPT_TILES", deltas });
      if (soundEnabled) void audio.playSfx(editorMode === "SCULPT" ? "sculpt" : "brush");
      return;
    }

    if (editorMode === "PAINT") {
      applyTerrainAt(x, y, selected);
      return;
    }
    if (editorMode === "OBSTACLE") {
      const existingIdx = course.obstacles.findIndex((o) => o.x === x && o.y === y);
      if (existingIdx >= 0) {
        if (appProfile.gameplay.confirmBulldoze || (world.constraints?.protectedTrees && course.obstacles[existingIdx].type === "tree")) {
          setGroundSelection({ phase: "review", point: { x, y } });
          return;
        }
        const removal = naturalFeatureRemovalQuote({
          theme: course.theme,
          obstacle: course.obstacles[existingIdx],
          costMult,
        });
        if (removal.net > world.cash) {
          setPaintFeedback(t("error.insufficientFunds", { amount: formatQuote(removal.net) }));
          return;
        }
        dispatch({ type: "REMOVE_OBSTACLE", x, y });
        setPaintFeedback(null);
      } else {
        if (!isObstacleUnlocked(obstacleType, world.reputation)) {
          setPaintFeedback(t("progression.locked", { reputation: obstacleMinReputation(obstacleType) }));
          return;
        }
        if (isWaterHazard(course.tiles[y * course.width + x])) {
          setPaintFeedback(t("error.obstacleWater"));
          return;
        }
        if (objectSiteOccupied(course, { x, y })) {
          setPaintFeedback(t("grounds.occupied"));
          return;
        }
        const plantId = obstaclePlantId;
        const installation = naturalFeatureInstallationQuote({
          theme: course.theme,
          obstacleType,
          plantId,
          costMult,
        });
        if (!(plantId && globalThis.__ccRP?.eligible(playerPro, plantId, course.theme ?? "parkland")) && installation.net > world.cash) {
          setPaintFeedback(t("error.insufficientFunds", { amount: formatQuote(installation.net) }));
          return;
        }
        setPaintFeedback(null);
        dispatch({ type: "PLACE_OBSTACLE", x, y, obstacleType, plantId });
        if (soundEnabled) void audio.playSfx("confirm");
      }
      return;
    }
    if (editorMode === "BUILDING") {
      const existing = buildingAtTile(course, x, y);
      if (existing) {
        if (existing.type === "clubhouse") {
          setPaintFeedback(t("error.clubhouseRemove"));
          return;
        }
        setSiteToReview({ x, y });
        setPaintFeedback(null);
        return;
      }
      if (!isConcessionUnlocked(buildingType, world.reputation)) {
        setPaintFeedback(t("progression.locked", { reputation: concessionMinReputation(buildingType) }));
        return;
      }
      const quote = quoteBuildingPlacement(course, buildingType, x, y, costMult, world.priceBook);
      if (!quote.ok) {
        setPaintFeedback(t("error.buildingPlacement", { building: BUILDING_SPECS[buildingType].name.toLowerCase(), reason: quote.reason ?? "unknown restriction" }));
        return;
      }
      const cost = quote.totalCost;
      if (world.cash < cost) {
        setPaintFeedback(t("error.insufficientFunds", { amount: formatQuote(cost) }));
        return;
      }
      dispatch({ type: "PLACE_BUILDING", buildingType, x, y, quotedTotal: quote.totalCost });
      setPaintFeedback(null);
      void audio.playSfx("confirm");
      return;
    }
    if (editorMode === "DECOR") {
      const existing = decorationAtTile(course, x, y);
      if (existing && (decorationAction === "place" || (decorationAction === "remove" &&
        (existing.kind === "bridge" || existing.kind === "boardwalk" || appProfile.gameplay.confirmSalvage)))) {
        setGroundSelection({ phase: "review", point: { x, y } });
        return;
      }
      if (decorationAction === "remove") {
        if (!existing) { setPaintFeedback(t("decor.noneHere")); return; }
        dispatch({ type: "REMOVE_DECORATION", x, y });
        setPaintFeedback(null);
        return;
      }
      if (decorationAction === "rotate") {
        if (!existing) { setPaintFeedback(t("decor.noneHere")); return; }
        const next = { ...existing, rotation: ((existing.rotation + 1) % 4) as DecorationRotation };
        const withoutExisting = { ...course, decorations: (course.decorations ?? []).filter((entry) => entry !== existing) };
        const validation = canPlaceDecoration(withoutExisting, next);
        if (!validation.ok) { setPaintFeedback(t("decor.invalid", { reason: validation.reason ?? "invalid placement" })); return; }
        dispatch({ type: "ROTATE_DECORATION", x, y });
        setPaintFeedback(null);
        return;
      }
      const decoration = decorationAt(x, y);
      const validation = canPlaceDecoration(course, decoration);
      if (!validation.ok) { setPaintFeedback(t("decor.invalid", { reason: validation.reason ?? "invalid placement" })); return; }
      const cost = decorationCost(decoration, course.theme, costMult);
      if (!(semanticPlantId && globalThis.__ccRP?.eligible(playerPro, semanticPlantId, course.theme ?? "parkland")) && world.cash < cost) { setPaintFeedback(t("error.insufficientFunds", { amount: formatQuote(cost) })); return; }
      dispatch({ type: "PLACE_DECORATION", decoration });
      setPaintFeedback(null);
      void audio.playSfx("confirm");
      return;
    }
    // HOLE_WIZARD
    const currentWizardStep = wizardStepRef.current;
    if (currentWizardStep === "TEE" || currentWizardStep === "MOVE_TEE") {
      // Validate: cannot place on water and must be in bounds
      if (x < 0 || y < 0 || x >= course.width || y >= course.height) {
        setPaintFeedback(t("error.teeBounds"));
        return;
      }
      const terrain = course.tiles[y * course.width + x];
      if (terrain === "water" || terrain === "wetland") {
        setPaintFeedback(t("error.teeWater"));
        return;
      }
      
      const newTee = { x, y };
      const issue = markerSiteIssue(course, newTee);
      if (issue) { setPaintFeedback(issue); return; }
      setPaintFeedback(null);
      setDraftTee(newTee);
      
      // If moving tee, keep existing green and update immediately
      if (currentWizardStep === "MOVE_TEE") {
        moveMarker("tee", newTee);
        setWizardStep(course.holes[activeHoleIndex].green ? "CONFIRM" : "GREEN");
      } else {
        // Placing new tee, clear green
        setDraftGreen(null);
        setWizardStep("GREEN");
      }
      return;
    }
    if (currentWizardStep === "GREEN" || currentWizardStep === "MOVE_GREEN") {
      // Validate: cannot place on water and must be in bounds
      if (x < 0 || y < 0 || x >= course.width || y >= course.height) {
        setPaintFeedback(t("error.greenBounds"));
        return;
      }
      const terrain = course.tiles[y * course.width + x];
      if (terrain === "water" || terrain === "wetland") {
        setPaintFeedback(t("error.greenWater"));
        return;
      }
      
      const newDraftGreen = { x, y };
      setDraftGreen(newDraftGreen);
      
      // If moving green, update immediately and stay on same hole
      if (currentWizardStep === "MOVE_GREEN") {
        const issue = markerSiteIssue(course, newDraftGreen);
        if (issue) { setPaintFeedback(issue); setDraftGreen(course.holes[activeHoleIndex]?.green); return; }
        moveMarker("green", newDraftGreen);
        setWizardStep("CONFIRM");
      } else {
        // A finished hole stays selected until its builder chooses another.
        const tee = draftTeeRef.current;
        if (tee) {
          confirmWizardWithValues(tee, newDraftGreen);
        }
      }
      return;
    }
    // Committed markers only move after an explicit Move action.
  }

  function setActiveHoleParMode(mode: "AUTO" | "MANUAL") {
    const current = course.holes[activeHoleIndex];
    setTeePar("member", mode === "AUTO" ? { mode: "AUTO" } : { mode: "MANUAL", par: current?.parManual ?? 4 });
  }

  function setActiveHoleParManual(par: 3 | 4 | 5) {
    setTeePar("member", { mode: "MANUAL", par });
  }

  const staffUpgradeCost = staffUpgradePrice(world);

  const marketingUpgradeCost = useMemo(() => {
    if (world.marketingLevel >= 5) return null;
    return 2000 * (world.marketingLevel + 1);
  }, [world.marketingLevel]);

  const canUpgradeStaff = staffUpgradeCost != null && world.cash >= staffUpgradeCost;
  const canUpgradeMarketing =
    marketingUpgradeCost != null && world.cash >= marketingUpgradeCost;

  function onUpgradeStaff() {
    if (staffUpgradeCost == null) return;
    setWorld((w) => upgradeStaffLevel(w, course, staffUpgradeCost));
  }

  function onUpgradeMarketing() {
    if (marketingUpgradeCost == null) return;
    setWorld((w) => {
      if (w.isBankrupt) return w;
      if (w.marketingLevel >= 5) return w;
      if (w.cash < marketingUpgradeCost) return w;
      const nextCash = w.cash - marketingUpgradeCost;
      return {
        ...w,
        cash: nextCash,
        marketingLevel: w.marketingLevel + 1,
        isBankrupt: w.isBankrupt || nextCash < -10_000,
      };
    });
  }

  function onSave() {
    setSaveModalCanSave(true);
    flowDispatch({ type: "OPEN_MODAL", modal: "save-load" });
  }

  function onLoad() {
    setSaveModalCanSave(true);
    flowDispatch({ type: "OPEN_MODAL", modal: "save-load" });
  }

  function onResetSave() {
    resetLegacySave();
    // Fresh land, same run framing (mode/theme/difficulty), new seed.
    restartRun(currentRunSetup((Date.now() % 1_000_000) | 0));
  }

  const showDefeat = world.isBankrupt || world.objectives?.outcome === "LOST";
  const outcomeRating = showDefeat || (showVictory && world.objectives && !world.isBankrupt)
    ? qualifyingCourseRating(course) == null ? { courseRating: 0, slope: 0 } : computeCourseRatingAndSlope(activeOperatingCourse)
    : null;
  const weeksSurvived = Math.max(0, world.week - 1);
  const photoRestoreRef = useRef<{ speed: SpeedName; center: Point; camera: CameraState | null } | null>(null);

  function photoCanvas(): HTMLCanvasElement | null {
    return canvasPaneRef.current?.querySelector("canvas") ?? null;
  }

  function enterPhotoMode(autoCapture = false) {
    if (photoMode) return;
    photoRestoreRef.current = { speed: live.speed, center: { ...audioCameraCenter }, camera: holeEditCamera ? { ...holeEditCamera, center: { ...holeEditCamera.center } } : null };
    live.setSpeed("paused");
    setPhotoMode(true);
    if (autoCapture) window.setTimeout(() => void capturePhoto(), 100);
  }

  function exitPhotoMode() {
    const restore = photoRestoreRef.current;
    setPhotoMode(false);
    if (!restore) return;
    setHoleEditCamera(restore.camera);
    setMinimapJump((current) => ({ center: restore.center, nonce: (current?.nonce ?? 0) + 1 }));
    live.setSpeed(restore.speed);
    photoRestoreRef.current = null;
  }

  async function capturePhoto() {
    const canvas = photoCanvas();
    if (!canvas) return;
    const { captureCourseCanvas, downloadBlob } = await import("./utils/photoCapture");
    const blob = await captureCourseCanvas(canvas, 2);
    const name = `${course.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-course.png`;
    downloadBlob(blob, name);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Screenshot encoding failed"));
        reader.onerror = () => reject(reader.error ?? new Error("Screenshot encoding failed"));
        reader.readAsDataURL(blob);
      });
      await platformServices.screenshots.save(dataUrl, name);
    } catch {
      // The browser download above remains the local fallback when native or
      // Steam screenshot capture is unavailable.
    }
    setA11yMessage(t("photo.saved"));
    void audio.playSfx("confirm", { force: true });
  }

  async function captureCard(download = true): Promise<Blob | null> {
    const canvas = photoCanvas();
    if (!canvas) return null;
    const rating = qualifyingCourseRating(course) ?? 0;
    const { createCourseCard, downloadBlob } = await import("./utils/photoCapture");
    const blob = await createCourseCard(canvas, course, world, recordsRef.current, rating);
    lastCourseCardRef.current = blob;
    if (download) downloadBlob(blob, `${course.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-card.png`);
    setA11yMessage(t("photo.cardSaved"));
    return blob;
  }

  async function shareCard() {
    const blob = lastCourseCardRef.current ?? await captureCard(false);
    if (!blob) return;
    const { shareBlob } = await import("./utils/photoCapture");
    await shareBlob(blob, "coursecraft-course-card.png", course.name);
    setA11yMessage(t("photo.shared"));
  }

  useEffect(() => {
    const onPhotoKey = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement | null;
      if (target?.matches("input,textarea,select,[contenteditable='true']") || event.key.toLowerCase() !== "p" || flow.base !== "in-game" || flow.modal) return;
      event.preventDefault();
      if (photoMode) exitPhotoMode();
      else enterPhotoMode(true);
    };
    window.addEventListener("keydown", onPhotoKey);
    return () => window.removeEventListener("keydown", onPhotoKey);
  });

  const pendingMilestone = pendingCourseMilestone(tutorialMilestoneQueue, achievementQueue.some((award) => award.id === "front-nine"), frontNineAcknowledged);
  // The publication achievement can arrive with the ninth pair of markers,
  // before a final stroke has made the route playable. Keep the receipt queued.
  const upcomingMilestone = pendingMilestone === 9 && scoreCourseHoles(activeOperatingCourse, "overview")
    .holes.filter(hole => hole.isComplete && hole.isValid).length < 9 ? undefined : pendingMilestone;
  const normalAchievements = achievementQueue.filter((award) => award.id !== "front-nine");
  const nextAchievement = normalAchievements[0]?.id;
  const lastPaint = !activeTutorial && !playerRoundLocksEditing && workspace === "design"
    && editorMode === "PAINT" && holeEditMode !== "hole" ? editorHistoryRef.current.undo.at(-1) : undefined;
  const advisorAvailable = advisorMessage && (advisorMessage.holeIndex == null || workspace === "design")
    && (advisorMessage.priority === "warning" || lastPaint?.afterPaint?.tiles !== course.tiles);
  const primaryNotice = courseNotice({
    blocked: screen !== "game" || Boolean(activeTutorial || showTutorialOffer || pendingWeekReport || flow.modal
      || flow.paused || showVictory || showBridgePrompt || activeCampaignScene || pendingMajorStory || pendingTeePlacement || setupPlacement || photoMode),
    inspecting: Boolean(showLiveOverview || showLandOffice || holeEditMode === "hole" || live.status.selected || activePlayerRound || showContextualInspector || showArchitectureReview || showCourseManager || showLivingClub),
    milestone: upcomingMilestone,
    achievement: Boolean(nextAchievement && !live.localPlay?.playing),
    teeOffer: Boolean(teeSetupPrompt && editorMode !== "HOLE_WIZARD" && !live.localPlay?.playing),
    placingMarker: editorMode === "HOLE_WIZARD" || editorMode === "BUILDING" || Boolean(live.localPlay?.playing),
    advisor: advisorAvailable ? advisorMessage.priority === "warning" ? "warning" : "ordinary" : null,
  });
  const celebration = primaryNotice === "milestone" && upcomingMilestone ? `milestone-${upcomingMilestone}`
    : primaryNotice === "achievement" ? nextAchievement : null;
  const lastCelebration = useRef<string | null>(null);
  useEffect(() => {
    if (!celebration || lastCelebration.current === celebration) return;
    lastCelebration.current = celebration;
    void audio.playSting("celebration");
  }, [audio, celebration]);
  const visibleAchievementId = primaryNotice === "achievement" ? nextAchievement : undefined;
  useEffect(() => {
    if (!visibleAchievementId) return;
    const timer = window.setTimeout(() => setAchievementQueue((queue) => queue.filter((award) => award.id !== visibleAchievementId)), 4200);
    return () => window.clearTimeout(timer);
  }, [visibleAchievementId]);

  function acknowledgeCourseMilestone(holes: CourseMilestone) {
    if (holes === 9) {
      setFrontNineAcknowledged(true);
      setAchievementQueue((queue) => queue.filter((award) => award.id !== "front-nine"));
      setTeeSetupPrompt(null);
    }
    setTutorialMilestoneQueue((queue) => queue.filter((known) => known > holes));
  }

  const achievementCheckKey = `${gameState.terrainVersion}:${gameState.obstaclesVersion}:${gameState.markersVersion}:${course.holes.filter((hole) => hole.tee && hole.green).length}:${course.obstacles.filter((obstacle) => obstacle.type === "tree").length}:${world.cash}:${world.reputation}:${world.loans.map((loan) => loan.status).join(",")}:${world.objectives?.outcome}`;
  useEffect(() => {
    if (screen === "game") checkAchievements(recordsRef.current);
  }, [achievementCheckKey, screen, checkAchievements]);

  const liveDayIndex = live.status.dayIndex;
  const liveGolfersRef = live.golfersRef;
  const selectLiveGolfer = live.selectGolfer;
  const reviewedStarterId = live.reviewedStarterId;
  const setLiveSpeed = live.setSpeed;
  const exitWatch = useCallback(() => {
    setFollowSelected(false);
    if (beforeWatchSpeed.current == null) return;
    setFirstWatch("dismissed");
    setLiveSpeed(beforeWatchSpeed.current);
    beforeWatchSpeed.current = null;
  }, [setLiveSpeed]);
  const firstGolfer = live.status.firstPublicTee?.golferId;
  useEffect(() => {
    if (firstWatch === "waiting" && firstGolfer != null) {
      selectLiveGolfer(firstGolfer);
      setFollowSelected(true);
      setFirstWatch("watching");
    } else if ((firstWatch === "watching" && live.selectedId == null)
      || (firstWatch === "waiting" && !live.status.firstPublicTee)) exitWatch();
  }, [exitWatch, firstGolfer, firstWatch, live.selectedId, live.status.firstPublicTee, selectLiveGolfer]);

  const stopped = live.status.selected?.stoppedShot;
  const review = live.status.groundReview;
  const { setGroundReview, speed: reviewSpeed, advancing: reviewingAdvance } = live;
  const { roundsToday, tournament: reviewTournament } = live.status;
  const sameReview = !!(review && stopped && sameObstacle(review, stopped.obstacle));
  const reviewImpact = stopped && world.experienceProfile === "relaxed" && !playerRoundLocksEditing
    && !activeTutorial && !live.status.tournament && !live.localPlay?.playing && !review?.due
    && canReviewObstacle(course, stopped.obstacle)
    ? () => {
      setGroundReview(sameReview ? undefined : { ...stopped.obstacle, hole: stopped.hole, due: false });
      markDirty();
    } : undefined;

  // A live geometry edit restarts unfinished holes. Offer the normal quote
  // between days, after any weekly report, with no automatic charge.
  useEffect(() => {
    if (!review?.due || screen !== "game" || groundSelection || pendingWeekReport || flow.modal || flow.paused
      || reviewingAdvance || playerRoundLocksEditing || activeTutorial || world.isBankrupt) return;
    if (world.experienceProfile !== "relaxed" || !canReviewObstacle(course, review)) {
      setGroundReview();
      return;
    }
    if (roundsToday || reviewTournament) return;
    setGroundSelection({ phase: "review", point: { x: review.x, y: review.y }, resumeSpeed: reviewSpeed });
    setLiveSpeed("paused");
  }, [review, screen, groundSelection, pendingWeekReport, flow.modal, flow.paused, reviewingAdvance, playerRoundLocksEditing,
    roundsToday, reviewTournament, setGroundReview, setLiveSpeed, reviewSpeed,
    activeTutorial, world.isBankrupt, world.experienceProfile, course]);

  const offerFirstWatch = world.experienceProfile === "relaxed" && firstWatch === "offer"
    && live.status.firstPublicTee && !live.status.selected && !activeTutorial && !watchGroup
    && !flow.paused && !flow.modal && !photoMode && !playerRoundLocksEditing && !live.advancing
    && !pendingWeekReport && !showLiveOverview && !live.localPlay?.playing;
  useEffect(() => {
    // Warm the optional panel only when the public Watch invitation is visible.
    // A transient preload failure can be retried by the normal lazy import.
    if (offerFirstWatch) void loadGolferInspector().catch(() => {});
  }, [offerFirstWatch]);
  const inspectorSetupDifficulty = useGolferInspectorSetup(
    course, live.status.selected, offerFirstWatch ? firstGolfer ?? null : null, liveGolfersRef,
  );
  const watchFirstGroup = () => {
    beforeWatchSpeed.current = live.speed;
    if (live.speed === "paused") setLiveSpeed("1x");
    if (firstGolfer != null) {
      // Batch selection, camera and speed in the click. Only a future
      // arrival needs the waiting effect and another render.
      selectLiveGolfer(firstGolfer);
      setFollowSelected(true);
      setFirstWatch("watching");
    } else {
      setFirstWatch("waiting");
      live.startDayAdvance("next-event");
    }
  };
  useEffect(() => {
    if (watchGroup === null) return;
    const { week, target } = watchGroup;
    const watching = week === world.week && workspace === "operate" && !live.status.selected
      && (!target || !!weekCloseReviewTarget(target, course, world.runSeed, week - 1));
    const golferId = target
      ? reviewedStarterId(target.scope.courseId, target.holeId)
      : live.status.golfers[0]?.id;
    if (watching && golferId == null && (live.status.arrivalsRemaining || live.status.golfers.length)) return;
    setWatchGroup(null);
    if (!watching || golferId == null) return;
    setShowLiveOverview(false);
    selectLiveGolfer(golferId);
    setFollowSelected(true);
  }, [live.status.arrivalsRemaining, live.status.golfers, selectLiveGolfer, reviewedStarterId, watchGroup, workspace, world.week, world.runSeed, course, live.status.selected]);
  const weekCloseHole = pendingWeekReport?.holeReview
    ? weekCloseReviewTarget(pendingWeekReport.holeReview, course, world.runSeed, pendingWeekReport.week)
    : null;
  const jumpToEvent = useCallback((event: RetentionEvent, fromTicker = false) => {
    const shot = recordsRef.current.publicShot;
    // Only a deliberate click can open the book. The optional moment
    // camera and older records keep their existing map navigation.
    if (fromTicker && event.type === "course-record" && shot && event.courseId === shot.courseId
      && event.week === shot.week && event.day === shot.day && event.golferId === shot.golferId && event.golferName === shot.golfer) {
      setOpenRecordBook(true);
      setShowLivingClub(true);
      return;
    }
    if (event.type === "first-green-fee" || event.type === "first-facility-sale") {
      const guest = live.status.golfers.find(golfer => golfer.id === event.golferId
        && golfer.name === event.golferName && golfer.courseId === event.courseId);
      if (guest && event.week === world.week && event.day === liveDayIndex) {
        selectLiveGolfer(guest.id);
        setFollowSelected(true);
        return;
      }
    }
    if (event.courseId) setCourse((current) => selectLayout(current, event.courseId!));
    const stableHole = event.holeId ? course.holes.find((hole) => hole.id === event.holeId) : undefined;
    const point = event.point ?? stableHole?.green ?? stableHole?.tee ?? (event.holeIndex != null ? course.holes[event.holeIndex]?.green ?? course.holes[event.holeIndex]?.tee : null);
    if (event.type !== "first-green-fee" && event.type !== "first-facility-sale" && event.week === world.week && event.day === liveDayIndex && event.golferId != null && liveGolfersRef.current.some((golfer) => golfer.id === event.golferId)) selectLiveGolfer(event.golferId);
    if (point) setMinimapJump((current) => ({ center: point, nonce: (current?.nonce ?? 0) + 1 }));
  }, [course.holes, live.status.golfers, liveDayIndex, liveGolfersRef, selectLiveGolfer, setCourse, world.week]);

  useEffect(() => subscribeRetentionEvents((event) => {
    if (!appProfile.gameplay.momentCamera || event.severity !== "major" || photoMode) return;
    const previous = { ...audioCameraCenterRef.current };
    jumpToEvent(event);
    window.setTimeout(() => setMinimapJump((current) => ({ center: previous, nonce: (current?.nonce ?? 0) + 1 })), 2000);
  }), [appProfile.gameplay.momentCamera, jumpToEvent, photoMode]);

  useEffect(() => {
    if (!world.isBankrupt) return;
    if (legacyAwardedRef.current) return;
    legacyAwardedRef.current = true;
    const awardId = `${world.runSeed}:${weeksSurvived}:${peakRep}`;
    const earned = legacyAwardForRun({ weeksSurvived, peakRep });
    if (earned <= 0) return;
    // One-shot award on the bankruptcy transition; pairs a localStorage write
    // with the state update, so it belongs in an effect (runs once per run,
    // guarded by legacyAwardedRef — no cascade risk).
    setLegacy((s) => {
      if (s.lastAwardId === awardId) return s; // prevent double-award across reloads
      const next = { ...s, legacyPoints: s.legacyPoints + earned, lastAwardId: awardId };
      saveLegacy(next);
      return next;
    });
  }, [world.isBankrupt, weeksSurvived, peakRep]);

  const saveLoadModal = flow.modal === "save-load" ? (
    <DeferredSurface label={t("deferredSurface.savedGames")}>
    <SaveLoadModal
      open={flow.modal === "save-load"}
      onClose={() => flowDispatch({ type: "CLOSE_TOP_LAYER" })}
      canSave={saveModalCanSave}
      getPayload={() => {
        payloadSequenceRef.current = changeSequenceRef.current;
        return snapshotPlayback({ course, world, history, records, live: live.getSnapshot(), camera: readSaveCamera(), tutorial: tutorialProgress });
      }}
      onSaved={() => markClean(payloadSequenceRef.current)}
      onLoaded={(payload) => {
        // Commit the loading screen and tear down the outgoing renderer before restoring.
        flushSync(() => {
          setPendingLoadingContext(savedLoadingBiomeContext(payload));
          flowDispatch({ type: "BEGIN_LOADING", label: t("loading.restoreCourse") });
        });
        finishSaveRestore(payload, true);
      }}
    />
    </DeferredSurface>
  ) : null;

  function advanceTutorial(action: "advance" | "watch" | "keep" | "direct" | "invite" | "reinvite" = "advance") {
    if (!activeTutorial) return;
    const context = { course, world, last, onCourse: live.status.onCourse, holeIndex: activeHoleIndex };
    if (action === "advance" && !tutorialCanAdvance(activeTutorial, context)) return;
    let next: TutorialProgress;
    if (action === "direct" && activeTutorial.stage === "welcome") {
      next = { ...activeTutorial, stage: "place-hole" };
    } else if (action === "invite" && activeTutorial.stage === "place-hole") {
      next = advanceTutorialProgress({ ...activeTutorial, stage: "invite-group" }, context);
    } else if (action === "watch") {
      next = watchClassicInvitation(activeTutorial, context);
    } else if (action === "keep") {
      next = keepClassicDesign(activeTutorial, world);
    } else if (action === "reinvite") {
      if (tutorialPreviewRecovery?.previous !== activeTutorial) return;
      next = tutorialPreviewRecovery.next;
      const evidence = next.receipts.preview.evidence;
      if (!evidence || evidence.runSeed !== (world.runSeed >>> 0)
        || currentOpeningFingerprint(course, evidence) !== evidence.holeFingerprint) return;
      openingAutoplayRef.current = false;
      setOpeningPlaybackUi({ phase: 0, running: false, speed: 1, following: false });
      setTutorialPreviewRecovery(null);
    } else if (activeTutorial.stage === "review-reaction") {
      const transaction = claimTutorialPreviewReward(activeTutorial, course, world);
      next = transaction.progress;
      if (transaction.world !== world) setWorld(() => transaction.world);
      if (next === activeTutorial) {
        const replacement = reinviteTutorialPreview(activeTutorial, context);
        if (replacement !== activeTutorial) setTutorialPreviewRecovery({ previous: activeTutorial, next: replacement });
      }
    } else {
      next = advanceTutorialProgress(activeTutorial, context);
    }
    if (next === activeTutorial) return;
    if (next.opening?.returnTo && (action === "watch" || next.stage === "retest-play")) {
      openingAutoplayRef.current = true;
    }
    if (!next.active) {
      // Creative completion must return Relaxed/Simulation players to the
      // global workspace; otherwise the guided route leaves the hole setup
      // dock open and hides normal HUD affordances such as Help.
      exitHoleEditMode();
      finishTutorial(next);
      return;
    }
    if (["route-readability", "validate-hole", "public-three", "course-pricing", "staffing", "maintenance", "weekly-results"].includes(next.stage)) {
      setViewMode("ARCHITECT");
    }
    if (next.stage === "route-readability") {
      setShowShotPlan(true);
      enterHoleEditMode(activeHoleIndex);
    }
    if (next.stage === "public-three") exitHoleEditMode();
    if (next.stage === "paint-fairway") prepareTutorialPaintCorridor();
    if (next.stage === "improve-hole") {
      prepareOpeningImprovement();
    }
    if (next.stage === "place-hole" || next.stage === "public-three") {
      const incompleteHole = course.holes.findIndex((hole) => !hole.tee || !hole.green);
      setActiveHoleIndex(incompleteHole >= 0 ? incompleteHole : 0);
      setEditorMode("HOLE_WIZARD");
      setWizardStep("TEE");
      setDraftTee(null);
      setDraftGreen(null);
    }
    setTutorialProgress(next);
    saveTutorialProgress(next);
  }

  const wizardHole = course.holes[activeHoleIndex];
  const wizardComplete = !!wizardHole?.tee && !!wizardHole.green;
  const showLocalControls = !!(live.canOpenLocalHole || live.localPlay?.playing);
  const checkAdmission = wizardComplete && (activeTutorial?.stage === "place-hole"
    || (showLocalControls && !activeTutorial && (holeEditMode === "hole" || workspace === "design")));
  const admission = useMemo(() => checkAdmission ? localHoleEligibility(course, activeHoleIndex) : null,
    [checkAdmission, course, activeHoleIndex]);
  const visitReview = reviewedVisits && reviewedVisits.scope.courseId === activeLayout.id
    && weekCloseReviewTarget(reviewedVisits, course, world.runSeed, world.week - 1)?.holeIndex === activeHoleIndex
    ? reviewedVisits : null;
  const treeYards = visitReview && wizardHole ? directTreeYards(course, wizardHole) : null;
  const finishPlacement = () => {
    if (activeTutorial) finishTutorial(skipTutorial(activeTutorial));
    if (activeTutorial && wizardHole?.tee && wizardHole.green) {
      const { tee, green } = wizardHole;
      setMinimapJump(previous => ({ center: { x: (tee.x + green.x) / 2, y: (tee.y + green.y) / 2 },
        endpoints: [tee, green], nonce: (previous?.nonce ?? 0) + 1 }));
    }
    setShowShotPlan(false);
    exitHoleEditMode();
    if (activeTutorial) prepareTutorialPaintCorridor();
    else prepareOpeningImprovement();
  };
  const startFreePractice = () => {
    if (!live.openLocalHole(activeHoleIndex)) {
      setPaintFeedback(t("localHole.unavailable"));
      return;
    }
    finishPlacement();
    if (!activeTutorial && wizardHole?.tee && wizardHole.green) {
      const tee = getTeeBox(wizardHole, "member") ?? wizardHole.tee;
      const pin = getPinPosition(wizardHole, course.activePinRotation ?? "A") ?? wizardHole.green;
      setDesignDockCollapseSignal(signal => signal + 1);
      setMinimapJump(previous => ({
        center: { x: (tee.x + pin.x) / 2, y: (tee.y + pin.y) / 2 },
        endpoints: [tee, pin], practice: true, nonce: (previous?.nonce ?? 0) + 1,
      }));
    }
  };
  const showBuildAction = !!activeTutorial || holeEditMode === "hole";
  const localControls = showLocalControls && admission ?
    <Suspense fallback={<span role="status">{t("deferredSurface.loading", { surface: t("localHole.practice") })}</span>}>
      <LocalHoleControls index={activeHoleIndex} admission={admission}
        session={live.localPlay} onClose={live.closeLocalHole}
        onOpen={startFreePractice}
        onBuild={showBuildAction ? finishPlacement : undefined} />
    </Suspense>
    : showBuildAction ? <button onClick={finishPlacement}>{t("localHole.build")}</button> : undefined;

  // Never infer public opening from the number of painted greens. Use the
  // same active route and permission as the tee sheet, including older saves.
  const earlyOpening = tutorialPublicThreeHoleOperation(tutorialProgress, appProfile.tutorialCompleted, world);
  // Both the flag action and the local score panel are hidden while watching.
  const flagContext = screen === "game" && wizardComplete && workspace === "design" && !activeTutorial && !live.status.selected;
  const routeStatus = useMemo(() => {
    if (!flagContext) return null;
    const closed = activeLayout.state !== "open" || !activeLayout.publishedHoleIds.length;
    const route = closed ? courseForLayout(course, activeLayout.id, true) : activeOperatingCourse;
    // A full public-start check also supplies the overview for an open route.
    const open = acceptsPublicStarts(activeOperatingCourse, activeLayout, earlyOpening);
    const valid = scoreCourseHoles(route, "overview").holes.filter(h => h.isComplete && h.isValid).length;
    return { valid, closed, open };
  }, [flagContext, activeLayout, activeOperatingCourse, course, earlyOpening]);
  const showFlagAction = flagContext && editorMode === "PAINT" && holeEditMode !== "hole"
    && !flow.modal && !flow.paused && !world.isBankrupt && !showTutorialOffer && !pendingWeekReport
    && !photoMode && !playerRoundLocksEditing && !live.status.selected && !live.advancing
    && !showLiveOverview && !showCourseManager && !showLandOffice && !showLivingClub && !showContextualInspector
    && !showArchitectureReview && !showPlayerPro && !showPropertyManagement && !showProgression
    && !showSeasonsLegacy && !showTournaments && !showCampaign && !showContentLibrary && !showRetention
    && !showVictory && !showBridgePrompt && !activeCampaignScene && !pendingMajorStory
    && !teeSetupPrompt && !pendingTeePlacement && !setupPlacement && !teeReview && !groundSelection;
  const flagAction = showFlagAction && routeStatus ? selectFlagAction({
    canPractice: live.canOpenLocalHole,
    admission,
    practiceBusy: !!(live.localPlay?.open || live.localPlay?.playing),
    firstPublicTee: !!live.status.firstPublicTee,
    watchAvailable: firstWatch === "offer" && !watchGroup,
    publicOpen: routeStatus.open,
    selectedOnRoute: !!wizardHole.id && activeLayout.publishedHoleIds.includes(wizardHole.id),
    threeHolePreview: earlyOpening,
    validHoles: routeStatus.valid,
    layoutClosed: routeStatus.closed,
  }) : null;
  const flagKey = flagAction ? [activeLayout.id, activeHoleIndex, wizardHole.green?.x,
    wizardHole.green?.y, flagAction.kind].join("/") : null;
  const currentFlag = flagKey !== dismissedFlag ? flagAction : null;
  // The local admission check already evaluates today's tee and pin.
  // Its only nonblocking exception is ordinary rough.
  const needsFairway = live.localPlay?.holeIndex === activeHoleIndex && admission?.advice.length;
  const publicProgress = routeStatus
    ? routeStatus.open ? t("flag.publicOpen")
      : t(needsFairway ? "flag.mow" : "flag.progress", { valid: routeStatus.valid, target: earlyOpening ? 3 : 9 })
    : undefined;
  const practiceView = live.localPlay?.playing && workspace === "design" && !activeTutorial
    && !photoMode && editorMode !== "HOLE_WIZARD" && holeEditMode !== "hole";
  const [needsPracticeRow, setNeedsPracticeRow] = useState(false);
  const practiceFallback = currentFlag?.kind === "practice" && paneSize.width <= 722;
  const flagControls = currentFlag && <FlagActionLayer
    practiceFallback={practiceFallback}
    onPlacementUnavailable={setNeedsPracticeRow}
    courseWide={currentFlag.kind === "watch"}
    position={flagPosition}
    label={t(currentFlag.kind === "practice" ? "flag.practice" : currentFlag.kind === "watch"
      ? "flag.watch" : currentFlag.kind === "repair" ? "flag.repair" : "flag.routing")}
    hint={currentFlag.kind === "practice" ? t("flag.invite", { hole: activeHoleIndex + 1 })
      : currentFlag.kind === "watch" ? t("flag.publicOpen")
      : currentFlag.kind === "repair" ? t("flag.blocked", { hole: activeHoleIndex + 1 }) : t("flag.closed")}
    dismissLabel={t("flag.dismiss")}
    onDismiss={() => {
      setDismissedFlag(flagKey);
      if (currentFlag.kind === "watch") setFirstWatch("dismissed");
    }}
    onAction={() => {
      switch (currentFlag.kind) {
        case "practice": startFreePractice(); break;
        case "watch":
          if (upcomingMilestone === 9) acknowledgeCourseMilestone(9);
          watchFirstGroup();
          break;
        case "repair": enterHoleEditMode(activeHoleIndex, "member"); break;
        case "routing": setShowCourseManager(true); break;
      }
    }}
  />;

  if (
    import.meta.env.MODE === "e2e" &&
    new URLSearchParams(window.location.search).get("crash-test") === "react"
  ) {
    throw new Error("M45 controlled React crash");
  }

  // Context is intentionally computed at the edge of the UI only. It never
  // enters simulation/save state and cannot alter shell commands or focus.
  const contextualUiTheme = biomeUiTheme(
    screen === "loading" && pendingLoadingContext
      ? pendingLoadingContext.theme
      : course.theme,
    {
      season: screen === "loading" && pendingLoadingContext
        ? pendingLoadingContext.season
        : seasonalPresentation.climate.calendar.season,
      weather: screen === "loading" && pendingLoadingContext
        ? pendingLoadingContext.weather
        : seasonalPresentation.weather.kind,
      colorVision: appProfile.accessibility.colorVision,
      reducedMotion: appProfile.accessibility.reducedMotion,
    },
  );
  const designCatalogInput: DesignCatalogInput = {
    theme: course.theme,
    season: seasonalPresentation.climate.calendar.season,
    weatherKind: seasonalPresentation.weather.kind,
    costMult,
    colorVision: appProfile.accessibility.colorVision,
    graphicsQuality: resolvedGraphicsQuality,
    reducedMotion: appProfile.accessibility.reducedMotion,
    seasonalVisualState: seasonalPresentation,
    decorationSpan,
    t,
  };

  function selectDesignItem(item: DesignCatalogItem) {
    setGroundSelection(null);
    if (item.terrain) {
      activateTerrainEditing(terrainTool, item.terrain);
      return;
    }
    if (item.obstacleType) {
      activateObstacleEditing(
        item.obstacleType,
        item.plantId ?? null,
        item.id,
      );
      return;
    }
    if (item.decorationKind) {
      activateDecorationEditing(
        item.decorationKind,
        item.plantId ?? null,
        item.id,
      );
    }
  }

  function resumeDesignEditing() {
    setEditorMode(designEditingMode(selectedDesignItemId));
    setPaintFeedback(null);
  }

  if (screen === "setup") {
    return (
      <DeferredSurface label={t("deferredSurface.newGameSetup")}>
        <NewGameWizard
          onCancel={() => {
            setPendingLoadingContext(null);
            flowDispatch({ type: "BACK_TO_TITLE" });
          }}
          onStart={startNewGame}
          onStartScenario={startScenario}
        />
      </DeferredSurface>
    );
  }

  if (screen === "loading") {
    return <LoadingCard label={flow.loadingLabel ?? "Loading CourseCraft…"} context={contextualUiTheme} />;
  }

  const updateToast = pwa.updateAvailable && (
    <PwaUpdateToast onReload={() => {
      void gameSession.save(savePlayback, {
        history: historyRef.current, records: recordsRef.current, live: live.getSnapshot(), camera: readSaveCamera(), tutorial: tutorialProgress,
      }).finally(pwa.applyUpdate);
    }} />
  );

  if (screen === "menu" && showVision) {
    return (
      <Suspense fallback={<LoadingCard label={t("loading.vision")} context={contextualUiTheme} />}>
        <VisionPage onClose={closeVision} />
      </Suspense>
    );
  }

  if (screen === "menu") {
    return (
      <>
      <DeferredSurface label={t("deferredSurface.mainMenu")}><StartMenu
        canLoad={canLoadFromMenu}
        onNewGame={newGameFromMenu}
        onQuickStart={() => IS_DEMO ? startScenario(SCENARIOS[0]) : startNewGame(quickStartSetup())}
        onOpeningDemo={!IS_DEMO ? () => startNewGame({ ...quickStartSetup(), seed: 424242, experienceProfile: "classic", economicPressure: "balanced" }, true) : undefined}
        onLoadGame={loadFromMenu}
        onContinue={() => void continueFromMenu()}
        onOptions={() => flowDispatch({ type: "OPEN_MODAL", modal: "options" })}
        onAchievements={() => setShowRetention(true)}
        onVision={openVision}
        canInstall={pwa.canInstall}
        onInstall={() => void pwa.install()}
        onButtonClick={() => {
          void audio.unlock();
          if (soundEnabled) void audio.playSfx("button");
        }}
      /></DeferredSurface>
      {saveLoadModal}
      {flow.modal === "options" && <DeferredSurface label={t("deferredSurface.settings")}><SettingsModal
        open={flow.modal === "options"}
        onClose={() => flowDispatch({ type: "CLOSE_TOP_LAYER" })}
        profile={appProfile}
        onProfileChange={handleProfileChange}
      /></DeferredSurface>}
      {showRetention && <DeferredSurface label={t("deferredSurface.achievements")}><RetentionHub records={records} profile={appProfile} context={achievementContext(records)} onClose={() => setShowRetention(false)} /></DeferredSurface>}
      {updateToast}
      </>
    );
  }

  return (
    <div
      className={`cc-app${photoMode ? " cc-photo-mode" : ""}${watchLandscape || (activePlayerRound && playerRoundLocksEditing && !showPlayerPro && !activeTutorial) ? " cc-watch-mode" : ""}`}
      data-biome={contextualUiTheme.biome}
      data-biome-character={contextualUiTheme.character}
      data-biome-motif={contextualUiTheme.motif}
      data-biome-illustration={contextualUiTheme.illustration}
      data-biome-fallback={contextualUiTheme.fallback || undefined}
      data-season={contextualUiTheme.season}
      data-weather={contextualUiTheme.weather}
      style={biomeUiStyle(contextualUiTheme) as CSSProperties}
    >
      <TooltipSurface>
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-announcement-sequence={quickSaveAnnouncement?.sequence ?? lastQuickSaveAnnouncementSequence ?? undefined}
      >{quickSaveAnnouncement?.message ?? a11yMessage}</div>
        <GameBackground />
        {saveLoadModal}
      {showRetention && <DeferredSurface label={t("deferredSurface.achievements")}><RetentionHub records={records} profile={appProfile} context={achievementContext(records)} onClose={() => setShowRetention(false)} /></DeferredSurface>}
      {primaryNotice === "achievement" && <Suspense fallback={null}><AchievementToasts queue={normalAchievements} biomeContext={contextualUiTheme} onDismiss={() => setAchievementQueue((queue) => queue.filter((award) => award.id !== visibleAchievementId))} /></Suspense>}
      {photoMode && <DeferredSurface label={t("photo.capture")}><PhotoModeOverlay showGolfers={photoGolfers} showMarkers={photoMarkers} onToggleGolfers={() => setPhotoGolfers((value) => !value)} onToggleMarkers={() => setPhotoMarkers((value) => !value)} onCapture={() => void capturePhoto()} onCard={() => void captureCard()} onShare={() => void shareCard()} onExit={exitPhotoMode} /></DeferredSurface>}
      {updateToast}
      {flow.modal === "save-load" && pwa.storagePersistent === false && <div role="status" className="cc-storage-warning">{t("pwa.storageWarning")}</div>}
      {flow.modal === "golfopedia" && (
        <DeferredSurface label={t("deferredSurface.golfopedia")}><GolfopediaModal
          open
          initialEntry={golfopediaEntry}
          theme={course.theme}
          economicPressure={economicPressure}
          priceBook={world.priceBook}
          onClose={() => flowDispatch({ type: "CLOSE_TOP_LAYER" })}
        /></DeferredSurface>
      )}
      {activeTutorial && (
        <Suspense fallback={<div role="status" aria-live="polite" aria-label={t("deferredSurface.loading", { surface: t(tutorialStep(activeTutorial).titleKey) })} className="cc-tutorial-loading"><div className="cc-tutorial-loading-card">{t("deferredSurface.loading", { surface: t(tutorialStep(activeTutorial).titleKey) })}</div></div>}>
        <TutorialOverlay
          step={tutorialStep(activeTutorial)}
          progress={activeTutorial}
          canAdvance={tutorialCanAdvance(activeTutorial, { course, world, last, onCourse: live.status.onCourse, holeIndex: activeHoleIndex })}
          designActions={activeTutorial.stage === "welcome" ?
            <button className="cc-tee-start" onClick={() => advanceTutorial("direct")}>{t("localHole.direct")}</button>
            : activeTutorial.stage === "place-hole" && wizardComplete ? <>
              {localControls}
              {admission?.canOpen && <button onClick={() => advanceTutorial("invite")}>{t("tutorial.preview.invite.action")}</button>}
            </> : undefined}
          onAdvance={() => advanceTutorial()}
          onReinvitePreview={tutorialPreviewRecovery?.previous === activeTutorial ? () => advanceTutorial("reinvite") : undefined}
          onClassicWatch={canWatchClassicInvitation(activeTutorial, openingFingerprint) ? () => advanceTutorial("watch") : undefined}
          onClassicKeep={activeTutorial.opening?.returnTo === "public-three" && (activeTutorial.stage === "improve-hole"
            || (activeTutorial.stage === "creative-reward" && activeTutorial.opening.targetCells.length > 0))
            ? () => advanceTutorial("keep") : undefined}
          onSkip={() => finishTutorial(skipTutorial(activeTutorial))}
          onSkipModule={() => finishTutorial(skipTutorialModule(activeTutorial))}
          onRestart={restartTutorial}
          saveStatus={tutorialSaveStatus}
          courseWidth={course.width}
          openingFingerprint={openingFingerprint}
          openingComparisonAction={activeTutorial.stage === "compare-preview" && openingBaseline && activeTutorial.opening
            ? <OpeningKeepsakeAction course={course} world={world} baseline={openingBaseline} opening={activeTutorial.opening} />
            : undefined}
          onOpeningWatchAgain={activeTutorial.opening && ["review-reaction", "compare-preview"].includes(activeTutorial.stage) ? () => {
            openingAutoplayRef.current = !!activeTutorial.opening?.returnTo;
            setTutorialProgress({
              ...activeTutorial, stage: activeTutorial.stage === "compare-preview" ? "retest-play" : "observe-play",
              opening: { ...activeTutorial.opening!, cursor: 0 },
            });
          } : undefined}
          onOpeningFocus={() => {
            const index = activeTutorial.receipts.preview.evidence?.holeIndex;
            if (index === undefined) return;
            const hole = course.holes[index];
            if (!hole?.tee || !hole.green) return;
            const camera = computeZoomPreset("fit", course, hole, index, paneSize.width, paneSize.height, tileSize, openingTargets);
            if (!camera) return;
            setActiveHoleIndex(index);
            // Keep the guided Design dock mounted. The focus action recenters
            // the shared painter; it must not replace it with Hole Edit and
            // strand the required Terrain/Fairway/undo controls.
            holeEditCameraManualRef.current = true;
            setHoleEditCamera(camera);
            if (activeTutorial.stage === "improve-hole") {
              setDesignDockCollapseSignal((signal) => signal + 1);
            }
          }}
          onOpeningCursor={(cursor) => {
            if (!activeTutorial.opening) return;
            openingFrameTime.current = null;
            setOpeningPlaybackUi((current) => ({ ...current, phase: cursor >= openingShots(openingEvidence).length ? 1 : 0 }));
            setTutorialProgress({ ...activeTutorial, opening: { ...activeTutorial.opening, cursor: Math.max(0, Math.min(24, cursor)) } });
          }}
          onOpeningRetry={() => {
            if (!activeTutorial.opening) return;
            setTutorialProgress({ ...activeTutorial, stage: "improve-hole", opening: { ...activeTutorial.opening, cursor: 0 } });
            prepareOpeningImprovement();
          }}
          openingPlayback={openingMarker}
          openingPlaying={openingPlaybackUi.running}
          openingPlaybackSpeed={openingPlaybackUi.speed}
          openingFollowing={openingPlaybackUi.following}
          reducedMotion={appProfile.accessibility.reducedMotion}
          validateIssue={tutorialValidation?.issue}
          canShowFixOverlay={tutorialValidation?.canShowFixOverlay}
          onShowFixOverlay={showTutorialFixOverlay}
          onOpeningTogglePlaying={() => {
            openingFrameTime.current = null;
            setOpeningPlaybackUi((current) => ({ ...current, running: !current.running }));
          }}
          onOpeningSpeed={(speed) => {
            openingFrameTime.current = null;
            setOpeningPlaybackUi((current) => ({ ...current, speed }));
          }}
          onOpeningToggleFollow={() => setOpeningPlaybackUi((current) => ({ ...current, following: !current.following }))}
          openingPaintRecovery={activeTutorial.stage === "improve-hole" ? paintError : null}
        />
        </Suspense>
      )}
      {showTutorialOffer && !flow.paused && (
        <TutorialOffer
          profile={world.experienceProfile ?? "classic"}
          onAccept={() => beginTutorial()}
          onSkip={() => {
            updateAppProfile({ tutorialOffered: true });
            setShowTutorialOffer(false);
          }}
        />
      )}
      {primaryNotice === "advisor" && advisorMessage && (
        <Suspense fallback={null}><AdvisorCard
          message={advisorMessage}
          biomeContext={contextualUiTheme}
          onDismiss={dismissAdvisor}
          onTakeControl={advisorMessage.takeControlSystem ? () => {
            runSeasonCommand({ type: "TAKE_SYSTEM_CONTROL", system: advisorMessage.takeControlSystem! });
            dismissAdvisor();
          } : undefined}
          onShowHole={(holeIndex) => {
            const holeId = activeOperatingCourse.holes[holeIndex]?.id;
            const estateIndex = holeId ? course.holes.findIndex((hole) => hole.id === holeId) : holeIndex;
            enterHoleEditMode(estateIndex >= 0 ? estateIndex : holeIndex);
            dismissAdvisor();
          }}
          onOpenManagement={advisorMessage.managementTarget ? () => {
            const target = advisorMessage.managementTarget!;
            if (target === "pricing" || target === "maintenance") {
              selectWorkspace("operate");
              setHoleEditMode("global");
              hudManagementFocusNonceRef.current += 1;
              setHudManagementFocus({ target, nonce: hudManagementFocusNonceRef.current });
            } else if (target === "property") {
              selectWorkspace("operate");
              setShowPropertyManagement(true);
            } else if (target === "tournaments") {
              selectWorkspace("operate");
              setShowTournaments(true);
            } else {
              selectWorkspace("design");
              setShowLandOffice(true);
              setSelectedParcelId((current) => current ?? course.estate?.starterParcelId ?? null);
            }
            dismissAdvisor();
          } : undefined}
        /></Suspense>
      )}
      <div className="cc-main">
        {showDefeat && outcomeRating && (
          <DeferredSurface label={t(world.isBankrupt ? "outcome.defeat.bankruptTitle" : "outcome.defeat.deadlineTitle")}>
            <DefeatModal
              reason={world.isBankrupt ? "BANKRUPT" : world.objectives?.lostReason ?? "DEADLINE"}
              objectives={world.objectives}
              weeksSurvived={weeksSurvived}
              peakCash={peakCash}
              peakRep={peakRep}
              courseRating={outcomeRating.courseRating}
              slope={outcomeRating.slope}
              seed={world.runSeed}
              onRetrySeed={(seed) => {
                const scenario = getScenario(world.scenarioId);
                if (scenario) startScenario(scenario);
                else restartRun(currentRunSetup(seed), world.objectives?.goals ?? null);
              }}
              onNewGame={() => {
                setPendingLoadingContext(null);
                flowDispatch({ type: "BACK_TO_TITLE" });
              }}
              onLoad={() => { setSaveModalCanSave(false); flowDispatch({ type: "OPEN_MODAL", modal: "save-load" }); }}
            />
          </DeferredSurface>
        )}
        {showVictory && world.objectives && !world.isBankrupt && outcomeRating && (
          <DeferredSurface label={t("auto.ui.victorymodal.objectives.complete")}>
            <VictoryModal
              objectives={world.objectives}
              courseName={course.name}
              week={world.week}
              cash={world.cash}
              reputation={world.reputation}
              courseRating={outcomeRating.courseRating}
              careerNote={
                world.mode === "career" && world.scenarioId
                  ? world.campaign?.medal
                    ? t("campaign.victory.note", {
                        medal: t(world.campaign.medal === "gold"
                          ? "campaign.medal.gold"
                          : world.campaign.medal === "silver"
                            ? "campaign.medal.silver"
                            : "campaign.medal.bronze"),
                      })
                    : t("campaign.victory.legacyNote")
                  : undefined
              }
              onContinue={() => setShowVictory(false)}
            />
          </DeferredSurface>
        )}
        {showBridgePrompt && (
          <DeferredSurface label={t("auto.app.distress.take.a.bridge.loan")}>
            <BridgeLoanPrompt onAccept={takeBridgeLoan} onDecline={() => setShowBridgePrompt(false)} />
          </DeferredSurface>
        )}
        <div
          className={practiceView ? "cc-course-frame cc-practice-view" : "cc-course-frame"}
          {...biomeContextAttributes(contextualUiTheme, "course-frame")}
        >
          <div ref={canvasPaneRef} className="cc-course-pane" data-tutorial-target="course">
            <Suspense fallback={<div style={{ width: "100%", height: "100%" }}><DeferredSurfaceLoading label={course.name} /></div>}>
            <PixiStage
                onFirstCoursePresented={() => setRestoringPlayerFlight(false)}
                fullPaintQuote={fullPaintQuote}
                firstFairway={course.theme === "parkland" && world.mode === "sandbox" && !fixtureGraphicsQuality && !m52ReferenceCamera}
                placement={watchLandscape ? undefined : placement}
                placementReceipt={watchLandscape ? undefined : placementReceipt}
                course={course}
                holes={course.holes}
                obstacles={course.obstacles}
                activeHoleIndex={activeHoleIndex}
                reviewedTree={highlightedReviewTree}
                activeShotRoute={activeShotRoute}
                selectedTeeSet={selectedTeeSet}
                tileSize={tileSize}
                showGridOverlays={!watchLandscape && viewMode === "ARCHITECT"}
                surveyMode={showLandOffice}
                selectedParcelId={selectedParcelId}
                architectureWarnings={architectureReport?.warnings}
                architectureOverlay={architectureReview?.overlay ?? null}
                onArchitectureHoleSelect={jumpToArchitectureHole}
                paceBottlenecks={live.status.pace.bottlenecks}
                animateFollow={followWalking && (live.speed === "1x" || live.speed === "paused")}
                animationsEnabled={effectiveAnimations && resolvedGraphicsQuality !== "low"}
                keepPracticeSelection={effectiveAnimations && appProfile.graphics.quality === "auto"}
                graphicsQuality={resolvedGraphicsQuality}
                season={contextualUiTheme.season}
                seasonalVisualState={seasonalPresentation}
                reducedMotion={appProfile.accessibility.reducedMotion}
                onFrameTime={handleGraphicsFrame}
                ambienceFx={appProfile.graphics.ambienceFx && resolvedGraphicsQuality !== "low"}
                waterAnimation={appProfile.graphics.waterAnimation && resolvedGraphicsQuality !== "low"}
                treeSway={appProfile.graphics.treeSway && resolvedGraphicsQuality === "high"}
                resolutionScale={effectiveResolutionScale}
                worldSeed={world.runSeed}
                cameraSmoothing={appProfile.gameplay.cameraSmoothing && !appProfile.accessibility.reducedMotion}
                edgeScroll={appProfile.gameplay.edgeScroll}
                edgeScrollSpeed={appProfile.gameplay.edgeScrollSpeed}
                flyoverNonce={flyoverNonce}
                showShotPlan={showShotPlan && !openingMarker}
                editorMode={watchLandscape ? "PAINT" : editorMode}
                selectedBuildingType={buildingType}
                selectedDecorationKind={decorationKind}
                decorationAction={decorationAction}
                decorationRotation={decorationRotation}
                decorationSpan={decorationSpan}
                colorVision={appProfile.accessibility.colorVision}
                terrainPatterns={appProfile.accessibility.terrainPatterns}
                keybindings={appProfile.accessibility.keybindings}
                wizardStep={wizardStep}
                draftTee={!watchLandscape && editorMode === "HOLE_WIZARD" && !wizardComplete ? draftTee : null}
                draftGreen={!watchLandscape && editorMode === "HOLE_WIZARD" && !wizardComplete ? draftGreen : null}
                onClickTile={(x, y) => {
                  if (openingReadOnly || watchLandscape) return;
                  if (playerRoundLocksEditing) {
                    if (activePlayerRound?.phase === "awaiting_shot") setPlayerShotAim({ x, y });
                    return;
                  }
                  handleCanvasClick(x, y);
                }}
                onPreviewTerrainStroke={watchLandscape ? undefined : getTerrainStrokePreview}
                onCommitTerrainStroke={openingReadOnly || watchLandscape ? undefined : commitTerrainStroke}
                terrainTool={watchLandscape ? undefined : terrainTool}
                onPreviewSurfaceFeatureEdit={watchLandscape ? undefined : getSurfaceFeatureEditPreview}
                surfaceWidthPreview={watchLandscape ? undefined : pathWidthPreview}
                onSurfaceFeatureSelectionChange={(featureId, dragging) => {
                  if (dragging || featureId !== selectedSurfaceFeatureId) setPathWidthDraft(null);
                  setSelectedSurfaceFeatureId(featureId);
                }}
                onCommitSurfaceFeatureEdit={openingReadOnly || watchLandscape ? undefined : commitSurfaceFeatureEdit}
                onPreviewFineGreenStroke={watchLandscape ? undefined : getFineGreenStrokePreview}
                onCommitFineGreenStroke={openingReadOnly || watchLandscape ? undefined : commitFineGreenStroke}
                selectedTerrain={selected}
                worldCash={world.cash}
                flagColor={legacy.selected.flagColor}
                cameraState={holeEditCamera}
                showFixOverlay={showFixOverlay}
                failingCorridorSegments={failingCorridorSegments}
                showObstacles={showObstacles}
                golfersRef={live.golfersRef}
                readLivePopulation={live.readLivePopulation}
                readParkingClock={live.readParkingClock}
                liveActive={live.liveActive}
                onPickGolfer={live.selectGolfer}
                selectedGolferId={live.selectedId}
                followSelected={followSelected}
                onGolferFollowCanceled={exitWatch}
                showGolfers={!photoMode || photoGolfers}
                showMarkers={!photoMode || photoMarkers}
                dayMinute={live.status.dayMinute}
                resortOperations={world.enterprise?.resort}
                playerRound={activePlayerRound}
                playerShotAim={playerShotAim}
                practiceClock={playerPlayback.practiceClock}
                practicePeople={practicePeople}
                practiceStaff={practiceStaff}
                practicePaused={flow.paused || Boolean(flow.modal) || showPlayerPro || screen !== "game"}
                restoredCamera={restoredCamera}
                cameraSnapshotRef={cameraSnapshotRef}
                playerShotPlaybackRef={playerPlayback.frameRef}
                playerShotFirstPaintRef={playerPlayback.firstPaintRef}
                puttCloseUp={effectiveAnimations && appProfile.gameplay.puttCloseUp}
                onPuttCloseUpCanceled={cancelPuttCloseUp}
                playerShotPreview={playerShotPreview}
                openingMarker={openingMarker ?? live.localMarker}
                openingWatch={openingMarker && !openingMarker.complete ? openingWatch : null}
                openingTargets={openingTargets}
                openingFollow={openingPlaybackUi.following}
                onOpeningFollowCanceled={() => setOpeningPlaybackUi((current) => ({ ...current, following: false }))}
                playableShotMode={activePlayerRound?.phase === "awaiting_shot"}
                playerProWorldDisplay={playerProSocialText?.worldDisplay ?? null}
                sculptRadius={sculptRadius}
                fineGreenBrush={fineGreenBrush}
                fineGreenRadius={fineGreenRadius}
                onCameraUpdate={(camera) => {
                  holeEditCameraManualRef.current = true;
                  setHoleEditCamera(camera);
                }}
                onCameraCenter={handleAudioCameraCenter}
                onViewChange={handleViewportChange}
                onFlagAnchorChange={currentFlag ? flagPosition.publish : undefined}
                cameraJump={minimapJump}
                referenceCamera={m52ReferenceCamera}
            />
            </Suspense>
            {!activeTutorial && (
              <Suspense fallback={null}><WorkspaceNav
                workspace={workspace}
                onWorkspace={(next) => { exitWatch(); selectWorkspace(next); }}
                onInspect={() => { exitWatch(); setShowContextualInspector((open) => !open); }}
                inspectorOpen={showContextualInspector}
                onAction={(action) => { exitWatch(); runWorkspaceAction(action); }}
                active={{
                  architecture: showArchitectureReview,
                  courses: showCourseManager,
                  land: showLandOffice,
                  player: showPlayerPro,
                  tournaments: showTournaments,
                  property: showPropertyManagement,
                  people: showLivingClub,
                  seasons: showSeasonsLegacy,
                  campaign: showCampaign,
                  progression: showProgression,
                  records: showRetention,
                  content: showContentLibrary,
                  photo: photoMode,
                }}
                alerts={{
                  player: activePlayerRound != null,
                  tournaments: live.status.tournament != null,
                  people: world.livingClub?.clubFavorite?.acknowledged === false || clubStories.some((instance) =>
                    ["pending", "presented", "deferred"].includes(instance.status)
                  ),
                  seasons: world.seasonal?.pendingYearbookId != null,
                  campaign: (world.campaign?.pendingSceneIds.length ?? 0) > 0,
                }}
                disabled={{ courses: playerRoundLocksEditing, land: playerRoundLocksEditing }}
              /></Suspense>
            )}
            {designDockVisible && (
              <DeferredSurface label={t("designDock.aria")}>
                <DesignDock
                  startExpanded={!activeTutorial && !course.holes.some(hole => hole.tee || hole.green)}
                  holeTools={!activeTutorial ? {
                    step: editorMode === "HOLE_WIZARD" && wizardStep !== "CONFIRM"
                      ? wizardStep === "TEE" || wizardStep === "MOVE_TEE" ? "tee" : "flag"
                      : wizardComplete ? "built" : "idle",
                    onTee: startPlaceTee,
                    onFlag: startPlaceGreen,
                    hasTee: !!wizardHole?.tee || !!draftTee,
                    hasFlag: !!wizardHole?.green,
                  } : undefined}
                  fullPaintQuote={fullPaintQuote}
                  onFullPaintQuote={setFullPaintQuote}
                  theme={course.theme ?? BIOME_KEYS[0]}
                  quality={resolvedGraphicsQuality}
                  catalogInput={designCatalogInput}
                  selectedItemId={selectedDesignItemId}
                  cash={world.cash}
                  reputation={world.reputation}
                  terrainTool={terrainTool}
                  onTerrainTool={(tool) => activateTerrainEditing(tool)}
                  terrainBrushWidth={terrainBrushWidth}
                  onTerrainBrushWidth={setTerrainBrushWidth}
                  pathEditWidth={selectedPathCorridor?.geometry.kind === "corridor" ? selectedPathCorridor.geometry.width : null}
                  pathWidthDraft={pathWidthCandidate ? pathWidthDraft : null}
                  pathWidthCanApply={!openingReadOnly && !world.isBankrupt && pathWidthPreview?.affordable === true && pathWidthPreview.surfaceCommitAllowed === true}
                  onPathWidthPreview={setPathWidthDraft}
                  onPathWidthApply={() => {
                    if (!pathWidthCandidate || !pathWidthPreview?.affordable || !pathWidthPreview.surfaceCommitAllowed || openingReadOnly) return;
                    commitSurfaceFeatureEdit(pathWidthCandidate); setPathWidthDraft(null);
                  }}
                  onPathWidthCancel={() => setPathWidthDraft(null)}
                  showHistory={!!(editorHistoryRef.current.undo.length || editorHistoryRef.current.redo.length) && !openingReadOnly}
                  onUndo={undoTerrainEdit}
                  onRedo={redoTerrainEdit}
                  collapseSignal={designDockCollapseSignal}
                  tutorialActive={Boolean(activeTutorial)}
                  onSelect={selectDesignItem}
                  managingGround={!!groundSelection}
                  onManageGround={() => {
                    setGroundSelection(groundSelection ? null : { phase: "pick" });
                    setPaintFeedback(groundSelection ? null : t("grounds.pick"));
                    if (!groundSelection && editorMode === "PAINT") setEditorMode("DECOR");
                  }}
                  decorationAction={decorationAction}
                  onDecorationAction={setDecorationAction}
                  decorationRotation={decorationRotation}
                  onDecorationRotation={setDecorationRotation}
                  decorationSpan={decorationSpan}
                  onDecorationSpan={setDecorationSpan}
                  onOpenGolfopedia={(entry) => {
                    setGolfopediaEntry(entry);
                    flowDispatch({ type: "OPEN_MODAL", modal: "golfopedia" });
                  }}
                  biomeContext={contextualUiTheme}
                />
              </DeferredSurface>
              )}
            {!watchLandscape && groundSelection?.phase === "review" && <GroundObjectDialog course={course} point={groundSelection.point}
              review={groundSelection.resumeSpeed ? review : undefined}
              cash={world.cash} costMult={costMult} protectedTrees={world.constraints?.protectedTrees}
              onAction={dispatch} select={(selection) => {
                if (groundSelection.resumeSpeed) {
                  setGroundReview();
                  markDirty();
                  if (selection?.phase === "move") {
                    exitWatch();
                    selectWorkspace("design");
                    setEditorMode("OBSTACLE");
                    setMinimapJump(current => ({ center: selection.from, nonce: (current?.nonce ?? 0) + 1 }));
                  }
                  live.setSpeed(groundSelection.resumeSpeed);
                }
                setGroundSelection(selection);
                setPaintFeedback(selection?.phase === "move" ? t("grounds.choose") : null);
              }} />}
            {!watchLandscape && teeReview && <TeeGroundDialog review={teeReview} cash={world.cash} onCancel={closeTeeReview} onChoose={commitTeeEdit} />}
            {!watchLandscape && siteToReview && <BuildingSiteDialog course={course} cash={world.cash} costMult={costMult}
              point={siteToReview} onClose={() => setSiteToReview(null)} onAction={dispatch} />}
            {showContextualInspector && !activeTutorial && (
              <DeferredSurface label={t("inspector.aria")}><ContextualInspectorPanel
                courseName={course.name}
                selectedTerrain={selected}
                validHoles={course.holes.filter((hole) => hole.tee && hole.green).length}
                condition={course.condition}
                cash={formatCurrency(world.cash)}
                reputation={world.reputation}
                week={world.week}
                golfers={live.status.onCourse}
                openComplaints={inspectorPropertySummary.openComplaints}
                playerRound={activePlayerRound?.phase ?? t("inspector.none")}
                onOpenCourses={() => { setShowContextualInspector(false); selectWorkspace("design"); setShowCourseManager(true); }}
                onOpenLive={() => { setShowContextualInspector(false); selectWorkspace("operate"); setShowLiveOverview(true); }}
                onOpenProperty={() => { setShowContextualInspector(false); selectWorkspace("operate"); setShowPropertyManagement(true); }}
                onOpenPeople={() => { setShowContextualInspector(false); selectWorkspace("legacy"); setShowLivingClub(true); }}
                onOpenLegacy={() => { setShowContextualInspector(false); selectWorkspace("legacy"); setShowSeasonsLegacy(true); }}
                viewMode={viewMode}
                onSetViewMode={setDesignGrid}
                onSetPacePreset={live.setPacePreset}
                onClose={() => setShowContextualInspector(false)}
                biomeContext={contextualUiTheme}
              /></DeferredSurface>
            )}
            {contentTestSnapshotRef.current && !activeTutorial && (
              <button
                data-testid="exit-content-test"
                onClick={exitContentTestPlay}
                style={{ position: "absolute", left: 12, bottom: 120, zIndex: 191, padding: "9px 12px", borderRadius: 8, fontWeight: 800 }}
              >
                {t("content.exitTest")}
              </button>
            )}
            {showContentLibrary && !activeTutorial && (
              <DeferredSurface label={t("content.title")}><ContentLibraryPanel
                course={course}
                world={world}
                onTestPlay={startContentTestPlay}
                onClose={() => setShowContentLibrary(false)}
              /></DeferredSurface>
            )}
            <Suspense fallback={null}>
            {showPlayerPro && !activeTutorial && <PlayerProPanel
              career={playerPro}
              course={course}
              world={world}
              day={live.status.dayIndex}
              onUpdateIdentity={(identity) => updatePlayerPro((career) => ({ ...career, identity }))}
              onStartRound={beginPlayerRound}
              onPractice={beginArchitectureTestRound}
              initialHoleId={course.holes[activeHoleIndex]?.id}
              onTrain={trainPlayerPro}
              onChallenge={challengePlayerPro}
              onMentorChallenge={beginMentorTechniqueChallenge}
              onLoadout={updatePlayerEquipmentLoadout}
              onTournament={enterPlayerTournament}
              onResume={() => enterPlayerRoundView(playerPro)}
              onClose={() => setShowPlayerPro(false)}
            />}
            {activePlayerRound && !showPlayerPro && !activeTutorial && playerShotAim && <PlayerShotHud
              key={[activePlayerRound.id, activePlayerRound.currentHoleIndex, activePlayerRound.strokes].join("/")}
              career={playerPro}
              round={activePlayerRound}
              aim={playerShotAim}
              onAim={setPlayerShotAim}
              onCommit={commitControlledShot}
              onSkipShot={activePlayerRound.pendingShot?.sharedOutcome?.motion ? playerPlayback.skip : undefined}
              puttCloseUp={appProfile.gameplay.puttCloseUp}
              onPuttCloseUpChange={effectiveAnimations ? setPuttCloseUp : undefined}
              onPreview={receivePlayerShotPreview}
              onAdvance={advanceControlledRound}
              onAutoFinish={autoFinishControlledRound}
              onConcede={concedeControlledRound}
              onReturnToDesign={returnPlayerToDesign}
            />}
            {playerPro.activeChallengeGroupRound && !showPlayerPro && !activeTutorial && playerShotAim && <ChallengeGroupHud career={playerPro} world={world} day={live.status.dayIndex} aim={playerShotAim} onAim={setPlayerShotAim} onWorld={(source, nextWorld) => { const current = gameSession.getState(); if (current.world === source && nextWorld !== source) void commitChallengeWorld(current, nextWorld); }} />}
            </Suspense>
            {playerRoundLocksEditing && activePlayerRound?.phase !== "flight" && activePlayerRound?.phase !== "awaiting_shot" && <div role="status" className="cc-round-edit-lock">{t("playerPro.round.editLocked")}</div>}
            {showProgression && !activeTutorial && <Suspense fallback={null}><ProgressionPanel reputation={world.reputation} onClose={() => setShowProgression(false)} /></Suspense>}
            {showTournaments && !activeTutorial && <Suspense fallback={null}><TournamentPanel course={activeOperatingCourse} world={world} currentDay={live.status.dayIndex} liveTournament={live.status.tournament} operationsFocus={operationsFocus?.system === "tournaments" ? operationsFocus as { system: "tournaments"; nonce: number } : undefined} onSchedule={bookTournament} onClose={() => { setShowTournaments(false); setOperationsFocus(undefined); }} /></Suspense>}
            {showLandOffice && !activeTutorial && <DeferredSurface label={t("land.title")}><LandOfficePanel course={course} world={world} selectedParcelId={selectedParcelId} onSelect={(parcelId) => setSelectedParcelId(parcelId)} onCenter={(center) => setMinimapJump((current) => ({ center, nonce: (current?.nonce ?? 0) + 1 }))} onPurchase={purchaseParcel} onClose={() => setShowLandOffice(false)} /></DeferredSurface>}
            {showCourseManager && !activeTutorial && <Suspense fallback={<div aria-live="polite" style={{ padding: 16 }}>{t("courseSetup.loadingInspector")}</div>}><CourseManagerPanel course={normalizeCourseLayouts(course)} world={world}
              bookedFee={live.status.pace.courseId === course.activeCourseId ? live.status.pace.bookedGreenFee : undefined}
              onKeepFee={() => runSeasonCommand({ type: "TAKE_SYSTEM_CONTROL", system: "property" })} onChange={(next) => { setCourse(() => next); setWorld((current) => revalidateScheduledTournaments(next, current)); }} onSelectHole={(holeId) => { const index = course.holes.findIndex((hole) => hole.id === holeId); if (index >= 0) { setActiveHoleIndex(index); setHoleEditMode("hole"); } }} onCenter={(center) => setMinimapJump((current) => ({ center, nonce: (current?.nonce ?? 0) + 1 }))} onOpenGolfopedia={(entry) => { setGolfopediaEntry(entry); flowDispatch({ type: "OPEN_MODAL", modal: "golfopedia" }); }} onOpenArchitectureReview={() => { setShowArchitectureReview(true); setShowCourseManager(false); }} onClose={() => setShowCourseManager(false)} /></Suspense>}
            {architectureReview && !activeTutorial && <ArchitectureReviewPanel
              course={course}
              review={architectureReview}
              onFilters={setArchitectureFilters}
              onJump={jumpToArchitectureHole}
              onPracticeRound={async (courseId) => {
                const reason = await beginArchitectureTestRound(courseId);
                if (!reason) setShowArchitectureReview(false);
                return reason;
              }}
              onClose={() => setShowArchitectureReview(false)}
            />}
            {showLivingClub && !activeTutorial && <DeferredSurface label={t("livingClub.title")}><LivingClubPanel
              course={course}
              world={world}
              profile={appProfile}
              publicShot={records.publicShot}
              openRecordBook={openRecordBook}
              activeGolferPersonIds={live.golfersRef.current.map((golfer) => ({ id: golfer.id, personId: golfer.personId }))}
              onProfile={handleProfileChange}
              onFollow={(golferId) => {
                live.selectGolfer(golferId);
                setFollowSelected(true);
                closeLivingClub();
              }}
              onStaffCommand={runStaffCommand}
              onAcknowledgeFavorite={(nickname) => setWorld((current) => acknowledgeClubFavorite(current, nickname))}
              onChooseStory={chooseStory}
              onDeferStory={deferStory}
              previewEvidenceId={tutorialProgress?.receipts.preview.evidence?.id}
              onRevisitOpeningHole={(courseId, holeId) => {
                const current = normalizeCourseLayouts(gameSession.getState().course);
                const layout = current.layouts?.find((candidate) => candidate.id === courseId);
                if (!layout || (!layout.draftHoleIds.includes(holeId) && !layout.publishedHoleIds.includes(holeId))) return;
                const index = current.holes.findIndex((hole) => hole.id === holeId);
                const hole = current.holes[index];
                if (!hole?.tee || !hole.green) return;
                selectWorkspace("design");
                setActiveHoleIndex(index);
                setFollowSelected(false);
                setMinimapJump((previous) => ({
                  center: { x: (hole.tee!.x + hole.green!.x) / 2, y: (hole.tee!.y + hole.green!.y) / 2 },
                  nonce: (previous?.nonce ?? 0) + 1,
                }));
                setShowLivingClub(false);
                setOpenRecordBook(false);
              }}
              onClose={closeLivingClub}
            /></DeferredSurface>}
            {showSeasonsLegacy && !activeTutorial && <DeferredSurface label={t("season.open")}><SeasonsLegacyPanel
              key={`seasons-legacy-${seasonsLegacyInstanceRef.current}`}
              course={course}
              world={world}
              day={live.status.dayIndex}
              operationsFocus={operationsFocus && ["localized-turf", "irrigation", "drainage"].includes(operationsFocus.system)
                ? operationsFocus as { system: "localized-turf" | "irrigation" | "drainage"; nonce: number }
                : undefined}
              onOperationsFocusHandled={consumeOperationsFocus}
              onCommand={runSeasonCommand}
              onSurfaceRepair={(key, kind, absoluteDay) => dispatch({
                type: "START_SURFACE_REPAIR",
                key,
                kind,
                absoluteDay,
              })}
              onNavigateSystem={navigateSimulationSystem}
              onClose={() => { setShowSeasonsLegacy(false); setOperationsFocus(undefined); }}
              biomeContext={contextualUiTheme}
            /></DeferredSurface>}
            {showCampaign && world.campaign && !activeTutorial && <DeferredSurface label={t("campaign.panel.title")}><CampaignPanel
              course={course}
              world={world}
              onStartMatch={startCampaignMatch}
              onContinueSandbox={continueCampaign}
              onNavigateSystem={(system) => { setShowCampaign(false); navigateSimulationSystem(system); }}
              onAcknowledgeLegacyRecovery={acknowledgeCampaignLegacyRecovery}
              onClose={() => setShowCampaign(false)}
            /></DeferredSurface>}
            {activeCampaignScene && world.campaign && !activeTutorial && <DeferredSurface label={t("campaign.panel.title")}><CampaignSceneModal
              campaign={world.campaign}
              scene={activeCampaignScene}
              course={course}
              world={world}
              onChoose={chooseCampaign}
            /></DeferredSurface>}
            {showPropertyManagement && !activeTutorial && <DeferredSurface label={t("property.aria")}><PropertyManagementPanel course={course} world={world} operationsFocus={operationsFocus && ["memberships", "property", "resort", "community"].includes(operationsFocus.system) ? operationsFocus as { system: "memberships" | "property" | "resort" | "community"; nonce: number } : undefined} onCommand={runPropertyCommand} onClose={() => { setShowPropertyManagement(false); setOperationsFocus(undefined); }} /></DeferredSurface>}
            {showLiveOverview && !activeTutorial && <DeferredSurface label={t("live.overview")}><LiveOverview key={`live-overview-${liveOverviewInstanceRef.current}`} course={course} world={world}
              publicThreeHoleOperation={tutorialPublicThreeHoleOperation(tutorialProgress, appProfile.tutorialCompleted, world)}
              onReturnPace={() => runSeasonCommand({ type: "RETURN_SYSTEM_TO_PROFILE", system: "pace" })}
              onHireCartAttendant={() => runStaffCommand({ type: "hire", role: "cart_attendant", courseId: activeLayout.id })}
              cash={world.cash} reservedMobilityFleetUnitIds={live.readReservedFleetUnitIds()} operationsFocus={operationsFocus && ["staffing", "pace", "mobility"].includes(operationsFocus.system) ? operationsFocus as { system: "staffing" | "pace" | "mobility"; nonce: number } : undefined} status={live.status} reputation={world.reputation} staffLevel={world.staffLevel} staffRoster={normalizedStaff(world, course)} courses={normalizeCourseLayouts(course).layouts!.map((layout) => ({ id: layout.id, name: layout.name }))} paceVisibility={systemControlPolicy.systems.find((system) => system.id === "pace")?.visibility ?? "hidden"} mobilityVisibility={systemControlPolicy.systems.find((system) => system.id === "mobility")?.visibility ?? "hidden"} staffingVisibility={systemControlPolicy.systems.find((system) => system.id === "staffing")?.visibility ?? "hidden"} onOperationsFocusHandled={consumeOperationsFocus} onAssignStaff={(staffId, courseId) => { runStaffCommand({ type: "reassign", staffId, courseId }); }} onScheduleStaff={(staffId, shiftStart, shiftEnd) => { runStaffCommand({ type: "schedule", staffId, shiftStart, shiftEnd }); }} onConfigureMobility={(buildingId, mode, policy) => dispatch({ type: "CONFIGURE_MOBILITY_PRODUCT", buildingId, mode, ...policy })} onPurchaseMobility={(buildingId, mode, quantity) => dispatch({ type: "PURCHASE_MOBILITY_FLEET", buildingId, mode, quantity })} onSalvageMobility={(buildingId, mode, quantity) => dispatch({ type: "SALVAGE_MOBILITY_FLEET", buildingId, mode, quantity, reservedFleetUnitIds: live.readReservedFleetUnitIds() })} onSetPacePreset={live.setPacePreset} onUpdatePaceOperations={live.updatePaceOperations} onFocusHole={(holeId) => { const index = course.holes.findIndex((hole) => hole.id === holeId); const point = course.holes[index]?.green ?? course.holes[index]?.tee; if (index >= 0) setActiveHoleIndex(index); if (point) setMinimapJump((current) => ({ center: point, nonce: (current?.nonce ?? 0) + 1 })); setShowLiveOverview(false); setOperationsFocus(undefined); }} onSelectGolfer={(id) => { live.selectGolfer(id); setFollowSelected(true); setShowLiveOverview(false); setOperationsFocus(undefined); }} onClose={() => { setShowLiveOverview(false); setOperationsFocus(undefined); }} /></DeferredSurface>}
            {!watchLandscape && primaryNotice === "tee" && teeSetupPrompt && (
              <div data-testid="tee-setup-offer" role="dialog" aria-label={t("courseSetup.offerAria")} className="cc-tycoon-panel" style={{ position: "absolute", zIndex: 145, top: 64, right: 16, width: 280, padding: 14 }}>
                <strong>{t("courseSetup.offerTitle")}</strong>
                <p style={{ margin: "6px 0 10px", fontSize: 12 }}>{t("courseSetup.offerHelp")}</p>
                <div style={{ display: "grid", gap: 6 }}>
                  {(["forward", "championship"] as const).map((teeSet) => {
                    const hole = course.holes[teeSetupPrompt.holeIndex];
                    if (getTeeBox(hole, teeSet)) return null;
                    const estimate = computeTerrainChangeCost("rough", "tee", costMult, course.theme).net;
                    return <button key={teeSet} data-testid={`offer-${teeSet}-tee`} onClick={() => {
                      setSelectedTeeSet(teeSet);
                      setActiveHoleIndex(teeSetupPrompt.holeIndex);
                      enterHoleEditMode(teeSetupPrompt.holeIndex, teeSet);
                      setSetupPlacement({ kind: "tee", key: teeSet });
                      setEditorMode("HOLE_WIZARD");
                      setPaintFeedback(null);
                      setTeeSetupPrompt(null);
                    }}>{t("courseSetup.offerBuild", { tee: teeSet[0].toUpperCase() + teeSet.slice(1), cost: formatQuote(Math.max(0, estimate)) })}</button>;
                  })}
                  <button onClick={() => setTeeSetupPrompt(null)}>{t("courseSetup.notNow")}</button>
                </div>
              </div>
            )}
            {!watchLandscape && setupPlacement && !pendingTeePlacement && !activeTutorial && (() => {
              const hole = course.holes[activeHoleIndex];
              const existing = setupPlacement.kind === "tee"
                ? getTeeBox(hole, setupPlacement.key)
                : getPinPosition(hole, setupPlacement.key);
              const marker = setupPlacement.kind === "tee"
                ? `${setupPlacement.key[0].toUpperCase()}${setupPlacement.key.slice(1)} ${t("courseSetup.tee")}`
                : t("courseSetup.pin", { rotation: setupPlacement.key });
              const action = t(existing ? "courseSetup.move" : "courseSetup.place");
              return (
                <div data-testid="setup-placement-prompt" role="dialog" aria-label={t("courseSetup.placementAria")} className="cc-tycoon-panel" style={{ position: "absolute", zIndex: 150, bottom: 88, left: "50%", transform: "translateX(-50%)", width: 320, padding: 14 }}>
                  <strong>{t("courseSetup.placementTitle", { action, marker })}</strong>
                  <p style={{ margin: "6px 0 10px", fontSize: 12 }}>{t("courseSetup.placementHelp")}</p>
                  {paintError && <div role="alert" style={{ color: "#8b2e1b", fontSize: 12, marginBottom: 8 }}>{paintError}</div>}
                  <button onClick={() => { setSetupPlacement(null); setPaintFeedback(null); }}>{t("courseSetup.cancelPlacement")}</button>
                </div>
              );
            })()}
            {!watchLandscape && pendingTeePlacement && !activeTutorial && (
              <div data-testid="tee-placement-confirm" role="dialog" aria-label={t("courseSetup.confirmAria")} className="cc-tycoon-panel" style={{ position: "absolute", zIndex: 150, bottom: 88, left: "50%", transform: "translateX(-50%)", width: 300, padding: 14 }}>
                <strong>{t("courseSetup.confirmTitle", { action: t(getTeeBox(course.holes[pendingTeePlacement.holeIndex], pendingTeePlacement.teeSet) ? "courseSetup.actionMove" : "courseSetup.actionErect"), tee: pendingTeePlacement.teeSet })}</strong>
                <div style={{ margin: "7px 0", fontSize: 12 }}>{pendingTeePlacement.netCost >= 0 ? t("courseSetup.placementCost", { cost: formatQuote(pendingTeePlacement.netCost) }) : t("courseSetup.placementSalvage", { value: formatQuote(-pendingTeePlacement.netCost) })}</div>
                {pendingTeePlacement.netCost > world.cash && <div role="alert" style={{ color: "#8b2e1b", fontSize: 12, marginBottom: 7 }}>{t("courseSetup.shortfall", { amount: formatQuote(pendingTeePlacement.netCost - world.cash) })}</div>}
                <div style={{ display: "flex", gap: 6 }}>
                  <button disabled={pendingTeePlacement.netCost > world.cash} onClick={() => commitTeeBox(pendingTeePlacement.holeIndex, pendingTeePlacement.teeSet, pendingTeePlacement.point, pendingTeePlacement.netCost)}>{t("courseSetup.confirm")}</button>
                  <button onClick={() => { setSetupPlacement({ kind: "tee", key: pendingTeePlacement.teeSet }); setPendingTeePlacement(null); setPaintFeedback(null); }}>{t("courseSetup.chooseAnother")}</button>
                  <button onClick={() => { setPendingTeePlacement(null); setPaintFeedback(null); }}>{t("courseSetup.cancel")}</button>
                </div>
              </div>
            )}
            {/* HoverTooltip now rendered on canvas to avoid React re-renders */}
            {!activeTutorial && <Suspense fallback={null}><HoleMinimap
              key={workspace === "operate" ? "operate" : "editor"}
              course={minimapCourse}
              following={followSelected && live.selectedId != null}
              // Do not expand the minimap under the finger that just placed
              // the flag. The compatibility click would recenter the camera.
              closed={workspace === "operate" || (course.theme === "parkland"
                && (paneSize.width <= 722 || !course.holes.some(hole => hole.tee || hole.green)))}
              viewport={minimapViewport}
              golfersRef={live.golfersRef}
              onCenter={(center: Point) => {
                if (holeEditCamera) setHoleEditCamera({ ...holeEditCamera, center });
                else setMinimapJump((current) => ({ center, nonce: (current?.nonce ?? 0) + 1 }));
              }}
            /></Suspense>}
            {!watchLandscape && flagControls}
            <Suspense fallback={null}><LiveControls
              practicing={live.localPlay?.playing}
              onWatchFirstGroup={offerFirstWatch ? watchFirstGroup : undefined}
              onDismissWatch={() => setFirstWatch("dismissed")}
              advancing={live.advancing}
              controlledRound={playerRoundLocksEditing}
              onAdvance={!activeTutorial && !pendingWeekReport ? (goal) => {
                exitWatch();
                live.startDayAdvance(goal);
              } : undefined}
              onCancelAdvance={() => {
                live.cancelDayAdvance();
                if (firstWatch === "waiting") exitWatch();
              }}
              status={live.status}
              speed={live.speed}
              onSetSpeed={(next) => {
                if (next === "paused") toggleClock();
                else {
                  resumeSpeedRef.current = next;
                  live.setSpeed(next);
                }
              }}
              cash={world.cash}
              reputation={world.reputation}
              week={world.week}
              onOpenPauseMenu={openPauseMenu}
              onOpenOverview={() => setShowLiveOverview((open) => !open)}
              overviewOpen={showLiveOverview}
              activePinRotation={course.activePinRotation ?? "A"}
              holes={course.holes}
              onSetActivePinRotation={(pinRotation) => dispatch({ type: "SET_ACTIVE_PIN_ROTATION", pinRotation })}
            /></Suspense>
            {live.status.selected && <Suspense fallback={<div
              data-testid="golfer-inspector-loading"
              role="status"
              aria-live="polite"
              className="cc-inspector-loading"
            >{t("loading.golferInspector")}</div>}><GolferInspector
              selected={live.status.selected}
              holes={course.holes}
              regular={practicePeople.find(person => person.id === live.status.selected?.personId)}
              review={review && { same: sameReview, hole: review.hole }}
              onReviewObstacle={reviewImpact}
              onFollowQueue={link => { if (live.followQueue(link)) setFollowSelected(true); }}
              setupDifficulty={inspectorSetupDifficulty}
              following={followSelected}
              walkingPace={followWalking && live.speed === "1x"}
              firstGroup={firstWatch === "watching" && followSelected}
              onToggleFollow={() => followSelected ? exitWatch() : setFollowSelected(true)}
              onSkipShot={live.watchingShot ? () => { live.skipWatchedShot(); exitWatch(); } : undefined}
              onToggleFastShots={effectiveAnimations ? live.toggleFastShots : undefined}
              fastShots={live.fastShots}
              onClose={() => { live.selectGolfer(null); exitWatch(); }}
            /></Suspense>}
          </div>
            {watchGroup?.target && workspace === "operate" && <aside className="cc-practice" role="status">
              {t("localHole.waitFor", { hole: course.holes.findIndex(h => h.id === watchGroup.target?.holeId) + 1 })}
              <button onClick={() => setWatchGroup(null)}>{t("localHole.stopWaiting")}</button>
            </aside>}
            {live.localPlay && (live.canOpenLocalHole || live.localPlay.playing) && !activeTutorial && !photoMode && !showLiveOverview && !showLandOffice
              && !live.status.selected && !showLivingClub && !pendingWeekReport && !activePlayerRound
              && editorMode !== "HOLE_WIZARD" && holeEditMode !== "hole" && workspace === "design" &&
              <Suspense fallback={null}>
                <LocalScore session={live.localPlay} onClose={live.closeLocalHole}
                  publicProgress={publicProgress}
                  onNext={routeStatus && !routeStatus.open && course.holes.some(h => !h.tee || !h.green)
                    ? nextHoleWizard : undefined}
                  onReview={() => enterHoleEditMode(live.localPlay!.holeIndex, "member")}
                  onInvite={tutorialProgress?.completion === "skipped" && !tutorialProgress.receipts.preview.rewardReceipt
                    && localHoleEligibility(course, live.localPlay.holeIndex).canOpen ? () => {
                      setActiveHoleIndex(live.localPlay!.holeIndex);
                      const next = { ...tutorialProgress, active: true, completion: "none" as const, stage: "invite-group" as const };
                      setTutorialProgress(next);
                      saveTutorialProgress(next);
                    } : undefined} />
              </Suspense>}
        </div>

        <div className="cc-sidebar-frame">
          <div className="cc-landscape-notices">
            {practiceFallback && needsPracticeRow && <div className="cc-practice-invite" data-testid="practice-row"
              onKeyDown={event => {
                if (event.key === "Escape") { event.stopPropagation(); setDismissedFlag(flagKey); }
              }}>
              <button type="button" onClick={startFreePractice}>
                <strong>{t("flag.practice")}</strong>
                <span>{t("flag.invite", { hole: activeHoleIndex + 1 })}</span>
              </button>
              <button type="button" aria-label={t("flag.dismiss")} onClick={() => setDismissedFlag(flagKey)}>×</button>
            </div>}
            {primaryNotice === "milestone" && upcomingMilestone && (
              <Suspense fallback={null}><CourseMilestoneNotice key={upcomingMilestone} holes={upcomingMilestone} onDismiss={() => acknowledgeCourseMilestone(upcomingMilestone)}
                course={course} holeIndex={openedHole} existingRoute={openedHole == null}
                preview={tutorialPublicThreeHoleOperation(tutorialProgress, appProfile.tutorialCompleted, world)}
                onInspect={(index) => {
                  acknowledgeCourseMilestone(upcomingMilestone);
                  selectWorkspace("design");
                  enterHoleEditMode(index);
                }}
                onWatch={upcomingMilestone === 9 && currentFlag?.kind !== "watch" && live.status.golfers.length > 0 ? () => {
                  acknowledgeCourseMilestone(upcomingMilestone);
                  selectWorkspace("operate");
                  setWatchGroup({ week: world.week });
                  document.querySelector<HTMLElement>('[data-testid="workspace-operate"]')?.focus();
                } : undefined} /></Suspense>
            )}
          </div>
          <div className="cc-design-dock-host" data-design-dock-host />
          {holeEditMode === "hole" && activeHoleEvaluation ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                height: "100%",
                backgroundColor: "rgba(255, 248, 235, 0.98)",
                borderRadius: 8,
                position: "relative",
              }}
            >
              <div
                data-tutorial-target="hole-editor-nav"
                style={{
                  padding: 12,
                  borderBottom: "1px solid rgba(0,0,0,0.1)",
                  display: "flex",
                  gap: 8,
                  flexWrap: "wrap",
                  flexShrink: 0,
                }}
              >
                <button
                  onClick={exitHoleEditMode}
                  style={holeEditorNavButtonStyle}
                >
                  <T id="auto.app.exit" /></button>
                <button
                  onClick={() => navigateHole(-1)}
                  style={holeEditorNavButtonStyle}
                >
                  <T id="auto.app.prev" /></button>
                <button
                  onClick={() => navigateHole(1)}
                  style={holeEditorNavButtonStyle}
                >
                  <T id="auto.app.next" /></button>
                <button
                  onClick={undoTerrainEdit}
                  disabled={!editorHistoryRef.current.undo.length || playerRoundLocksEditing}
                  style={holeEditorNavButtonStyle}
                >
                  <T id="holeInspector.undo" /></button>
                <button
                  onClick={redoTerrainEdit}
                  disabled={!editorHistoryRef.current.redo.length || playerRoundLocksEditing}
                  style={holeEditorNavButtonStyle}
                >
                  <T id="holeInspector.redo" /></button>
              </div>
              <div style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
                <Suspense fallback={<div aria-live="polite" style={{ padding: 16 }}><T id="courseSetup.loadingInspector" /></div>}>
                <HoleInspector
                  holeIndex={activeHoleIndex}
                  playActions={<>
                    {visitReview && <section className="cc-guest-review" data-testid="guest-review">
                      <strong>{t("localHole.review")}</strong>
                      <p>{t("localHole.reviewDetail", { count: visitReview.frustrated, visits: visitReview.visits })}</p>
                      {treeYards != null && <p>{t("localHole.treeSightline", { yards: treeYards })}</p>}
                      <button onClick={() => {
                        exitHoleEditMode();
                        selectWorkspace("operate");
                        setShowLiveOverview(live.status.golfers.length === 0);
                        setWatchGroup({ week: world.week, target: visitReview });
                      }}>{t("localHole.watch")}</button>
                    </section>}
                    {!activeTutorial && wizardComplete && localControls}
                  </>}
                  evaluation={activeHoleEvaluation}
                  showFixOverlay={showFixOverlay}
                  setShowFixOverlay={setShowFixOverlay}
                  onFitHole={fitHole}
                  onFlyover={startFlyover}
                  course={course}
                  hole={course.holes[activeHoleIndex]}
                  treeReview={{
                    highlightedTree: highlightedReviewTree,
                    onPreviewTree: (preview) => setTreeReviewFocus((current) => ({ ...current, context: treeReviewContext, preview })),
                    onFocusTree: (focused) => setTreeReviewFocus((current) => ({ ...current, context: treeReviewContext, focused })),
                    onLocateTree: (point) => {
                      setTreeReviewFocus({ context: treeReviewContext, preview: null, focused: null, selected: point });
                      holeEditCameraManualRef.current = true;
                      setMinimapJump((current) => ({ center: point, nonce: (current?.nonce ?? 0) + 1 }));
                    },
                    onClearTree: clearReviewTree,
                    cash: world.cash,
                    costMult,
                    protectedTrees: world.constraints?.protectedTrees,
                    editingLocked: playerRoundLocksEditing,
                    onRemoveTree: playerRoundLocksEditing ? undefined : ({ x, y }) => {
                      if (appProfile.gameplay.confirmBulldoze && !window.confirm(t("confirm.bulldoze"))) return;
                      clearReviewTree();
                      dispatch({ type: "REMOVE_OBSTACLE", x, y });
                    },
                  }}
                  thumbnail={<HoleMinimap course={shotView} hole={course.holes[activeHoleIndex]} holeIndex={activeHoleIndex} thumbnail />}
                  onSetHoleIndex={(newIndex: number) => {
                    // Update hole.holeIndex in course
                    setCourse((c) => {
                      const holes = c.holes.slice();
                      holes[activeHoleIndex] = {
                        ...holes[activeHoleIndex],
                        holeIndex: newIndex,
                        holeIndexSource: "manual",
                      };
                      return { ...c, holes };
                    });
                  }}
                  onSmartPaintFairway={smartPaintFairway}
                  onBeginTeePlacement={(teeSet) => { setSetupPlacement({ kind: "tee", key: teeSet }); setEditorMode("HOLE_WIZARD"); setPaintFeedback(null); }}
                  onBeginPinPlacement={(pinRotation) => { setSetupPlacement({ kind: "pin", key: pinRotation }); setEditorMode("HOLE_WIZARD"); setPaintFeedback(null); }}
                  selectedTeeSet={selectedTeeSet}
                  onSelectTeeSet={setSelectedTeeSet}
                  onSetTeePar={setTeePar}
                  onRemoveTeeBox={removeTeeBox}
                  onRemovePinPosition={(pinRotation) => dispatch({ type: "REMOVE_PIN_POSITION", holeIndex: activeHoleIndex, pinRotation })}
                  onSetActivePinRotation={(pinRotation) => dispatch({ type: "SET_ACTIVE_PIN_ROTATION", pinRotation })}
                />
                </Suspense>
              </div>
            </div>
          ) : (
            <DeferredHudSurface>
            <HUD
        course={course}
        world={world}
        last={last}
        prev={history.length >= 2 ? history[history.length - 2] : undefined}
        terrainBrushWidth={terrainBrushWidth}
        setTerrainBrushWidth={setTerrainBrushWidth}
        bookedFee={live.status.pace.courseId === course.activeCourseId ? live.status.pace.bookedGreenFee : undefined}
        publicThreeHoleOperation={tutorialPublicThreeHoleOperation(tutorialProgress, appProfile.tutorialCompleted, world)}
        lastPaint={lastPaint}
        onUndoTerrain={undoTerrainEdit}
        onRedoTerrain={redoTerrainEdit}
        setGreenFee={(n) => {
          dispatch({ type: "MANUAL_OPERATIONS_COMMAND", operation: { type: "SET_COURSE_GREEN_FEE", courseId: activeCourseLayout(gameSession.getState().course).id, greenFee: n } });
        }}
        setMaintenance={(n) => {
          dispatch({ type: "MANUAL_OPERATIONS_COMMAND", operation: { type: "SET_MAINTENANCE_BUDGET", amount: n } });
        }}
        setGreenProgram={(program) => setCourse((current) => ({
          ...current,
          greenProgram: normalizeGreenProgram(program),
        }))}
        editorMode={editorMode}
        setEditorMode={setEditorMode}
        onEnterDesignMode={resumeDesignEditing}
        startWizard={startWizard}
        startPlaceTee={startPlaceTee}
        startPlaceGreen={startPlaceGreen}
        buildingType={buildingType}
        setBuildingType={setBuildingType}
        concessionTypes={CONCESSION_TYPES}
        decorationKind={decorationKind}
        setDecorationKind={setDecorationKind}
        decorationRotation={decorationRotation}
        setDecorationRotation={setDecorationRotation}
        decorationSpan={decorationSpan}
        setDecorationSpan={setDecorationSpan}
        decorationAction={decorationAction}
        setDecorationAction={setDecorationAction}
        onConfigureBuilding={(x: number, y: number, tier: BuildingTier, price: number) => {
          const cap = reputationTier(world.reputation).buildingTierCap;
          if (tier > cap) {
            setPaintFeedback(t("progression.locked", { reputation: tier === 2 ? 65 : 85 }));
            return;
          }
          dispatch({ type: "CONFIGURE_BUILDING", x, y, tier, price });
        }}
        onUpgradeCartRental={(buildingId, quotedTier) => {
          if (quotedTier > reputationTier(gameSession.getState().world.reputation).buildingTierCap) return;
          dispatch({ type: "UPGRADE_MOBILITY_RENTAL_TIER", buildingId, quotedTier });
        }}
        activeHoleIndex={activeHoleIndex}
        setActiveHoleIndex={(index) => {
          setDismissedFlag(null);
          selectWizardHole(index);
          if (!activeTutorial && editorMode === "HOLE_WIZARD" && course.holes[index]?.green) activateTerrainEditing();
        }}
        onEnterHoleEditMode={enterHoleEditMode}
        onPracticeHole={!activePlayerRound && !activeTutorial ? () => {
          void beginArchitectureTestRound(activeLayout.id, course.holes[activeHoleIndex]?.id, selectedTeeSet, course.activePinRotation ?? "A")
            .then(reason => { if (reason) setPaintFeedback(reason); });
        } : undefined}
        wizardStep={wizardStep}
        draftTee={draftTee}
        draftGreen={draftGreen}
        wizardActions={!activeTutorial && wizardComplete ? localControls : undefined}
        onAdditionalTees={!activeTutorial && wizardComplete && editorMode !== "HOLE_WIZARD"
          && (!getTeeBox(wizardHole, "forward") || !getTeeBox(wizardHole, "championship"))
          ? () => setTeeSetupPrompt({ holeIndex: activeHoleIndex }) : undefined}
        onWizardCancel={() => { selectWizardHole(activeHoleIndex); if (!activeTutorial) activateTerrainEditing(); }}
        onWizardNextHole={nextHoleWizard}
        setActiveHoleParMode={setActiveHoleParMode}
        setActiveHoleParManual={setActiveHoleParManual}
        onUpgradeStaff={onUpgradeStaff}
        onUpgradeMarketing={onUpgradeMarketing}
        staffUpgradeCost={staffUpgradeCost}
        marketingUpgradeCost={marketingUpgradeCost}
        canUpgradeStaff={canUpgradeStaff}
        canUpgradeMarketing={canUpgradeMarketing}
        onSave={onSave}
        onLoad={onLoad}
        onResetSave={onResetSave}
        paintError={paintError}
        paintNotice={paintNotice}
        sculptBrush={sculptBrush}
        setSculptBrush={setSculptBrush}
        sculptRadius={sculptRadius}
        setSculptRadius={setSculptRadius}
        fineGreenBrush={fineGreenBrush}
        setFineGreenBrush={setFineGreenBrush}
        fineGreenRadius={fineGreenRadius}
        setFineGreenRadius={setFineGreenRadius}
        viewMode={viewMode}
        setViewMode={setDesignGrid}
        onFlyover={startFlyover}
        showObstacles={showObstacles}
        setShowObstacles={setShowObstacles}
        isBankrupt={world.isBankrupt}
        onTakeBridgeLoan={takeBridgeLoan}
        onTakeExpansionLoan={takeExpansionLoan}
        legacy={legacy}
        onUnlockFlagColor={(color, cost) => {
          setLegacy((s) => {
            if (s.legacyPoints < cost) return s;
            const next = {
              ...s,
              legacyPoints: s.legacyPoints - cost,
              unlocked: {
                ...s.unlocked,
                [color === "BLUE" ? "FLAG_BLUE" : "FLAG_GOLD"]: true,
              },
            };
            saveLegacy(next);
            return next;
          });
        }}
        onSelectFlagColor={(rgba) => {
          setLegacy((s) => {
            const next = { ...s, selected: { ...s.selected, flagColor: rgba } };
            saveLegacy(next);
            return next;
          });
        }}
        showShotPlan={showShotPlan}
        setShowShotPlan={setShowShotPlan}
        onOpenGolfopedia={(entry) => {
          setGolfopediaEntry(entry ?? null);
          flowDispatch({ type: "OPEN_MODAL", modal: "golfopedia" });
        }}
        onStartTutorial={() => beginTutorial()}
        tutorialTarget={activeTutorial ? tutorialStep(activeTutorial).target : undefined}
        managementFocus={hudManagementFocus}
        onManagementFocusHandled={(nonce) => setHudManagementFocus((current) => current?.nonce === nonce ? undefined : current)}
        biomeContext={contextualUiTheme}
      />
            </DeferredHudSurface>
          )}
        </div>
        </div>
        <Suspense fallback={null}><NewsTicker receipts={live.status.receipts} visible={!activeTutorial && !photoMode && appProfile.gameplay.tickerVisible} onJump={(event) => jumpToEvent(event, true)} onHide={() => handleProfileChange({ ...appProfile, gameplay: { ...appProfile.gameplay, tickerVisible: false } })} /></Suspense>
        {pendingWeekReport && <DeferredSurface label={t("weekClose.title")}><WeekCloseReport week={pendingWeekReport.week} result={pendingWeekReport.result} course={course} world={world} biomeContext={contextualUiTheme} resumeSpeed={pendingWeekReport.resumeSpeed}
          showFollowup={!activeTutorial || activeTutorial.stage === "weekly-results"}
          holeReview={weekCloseHole && pendingWeekReport.holeReview ? { ...weekCloseHole, ...pendingWeekReport.holeReview } : undefined}
          canWatch={!activeTutorial && (live.status.golfers.length > 0 || live.status.arrivalsRemaining > 0)}
          onContinue={(action) => {
            if (pendingWeekReportRef.current !== pendingWeekReport) return;
            live.acknowledgeWeekReport(pendingWeekReport.week);
            const trainingAcknowledged = live.acknowledgeTrainingWeek(pendingWeekReport.week);
            if (pendingWeekReportRef.current === pendingWeekReport) setPendingWeekReport(null);
            if (trainingAcknowledged) markDirty();
            else live.setSpeed(pendingWeekReport.resumeSpeed);
            if (!action) return;
            window.requestAnimationFrame(() => {
              const current = gameSession.getState();
              if (pendingWeekReportRef.current || current.world.runSeed !== world.runSeed
                || current.world.week !== pendingWeekReport.week + 1) return;
              if (action === "hole" && pendingWeekReport.holeReview) {
                const target = weekCloseReviewTarget(pendingWeekReport.holeReview, current.course, current.world.runSeed, pendingWeekReport.week);
                if (!target) return;
                if (current.course.activeCourseId !== target.courseId) setCourse((latest) => selectLayout(latest, target.courseId));
                selectWorkspace("design");
                setReviewedVisits(pendingWeekReport.holeReview);
                enterHoleEditMode(target.holeIndex, "member");
                const focusTarget = activeTutorial ? "tutorial-primary-action" : "workspace-design";
                document.querySelector<HTMLElement>(`[data-testid="${focusTarget}"]`)?.focus();
              } else if (action === "watch") {
                selectWorkspace("operate");
                setShowLiveOverview(live.status.golfers.length === 0);
                setWatchGroup({ week: current.world.week });
                document.querySelector<HTMLElement>('[data-testid="workspace-operate"]')?.focus();
              }
            });
          }} /></DeferredSurface>}
        {flow.paused && (
          <PauseOverlay
            career={world.mode === "career"}
            dirty={dirty}
            onResume={resumeFromPause}
            onSave={onSave}
            onLoad={onLoad}
            onOptions={() => flowDispatch({ type: "OPEN_MODAL", modal: "options" })}
            onRestart={restartCurrentScenario}
            onQuit={quitToTitle}
          />
        )}
        {flow.modal === "options" && <DeferredSurface label={t("deferredSurface.settings")}><SettingsModal
          open={flow.modal === "options"}
          onClose={() => flowDispatch({ type: "CLOSE_TOP_LAYER" })}
          profile={appProfile}
          onProfileChange={handleProfileChange}
        /></DeferredSurface>}
      </TooltipSurface>
    </div>
  );
}

function PwaUpdateToast(props: { onReload: () => void }) {
  const { t } = useI18n();
  return <aside role="status" className="cc-update-toast"><div style={{ marginBottom: 8 }}>{t("pwa.update")}</div><button onClick={props.onReload}>{t("pwa.reload")}</button></aside>;
}
