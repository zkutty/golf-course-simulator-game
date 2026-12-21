import type {
  Building,
  Course,
  EconomicPressure,
  ExperienceProfile,
  PlayMode,
  WeekResult,
  World,
  Point,
  Obstacle,
  Decoration,
  DecorationKind,
  PinRotation,
} from "../game/models/types";
import type { ObjectiveState } from "../game/models/objectives";
import { FIXED_GAME_STEP_MINUTES } from "../game/live/clock";
import {
  restoreLiveSimulation,
  type LiveSimulationSnapshotV1,
} from "../game/live/persistence";

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}
import { DEFAULT_COURSE, DEFAULT_WORLD } from "../game/models/defaults";
import { COURSE_WIDTH, COURSE_HEIGHT } from "../game/models/constants";
import { withNormalizedElevations } from "../game/models/elevation";
import { BUILDING_SPECS, normalizedBuilding } from "../game/models/buildings";
import { normalizeTutorialProgress, type TutorialProgress } from "../game/onboarding/tutorial";
import { normalizePublicShot } from "../game/retention/publicShot";
import { emptyCourseRecords, seedRecordsFromHistory } from "../game/retention/records";
import type { CourseRecords } from "../game/retention/types";
import { normalizeTournamentCalendar } from "../game/tournaments/tournamentCalendarValidation";
import { DECORATION_KINDS, normalizedDecoration } from "../game/models/decorations";
import { PIN_ROTATIONS, TEE_SETS, validateHoleCourseSetup, withNormalizedHoleSetup } from "../game/models/courseSetup";
import { generateWildLandWithObstacles } from "../game/gen/generateWildLand";
import {
  createEstate,
  decodeElevationBaseline,
  decodeTerrainBaseline,
  starterParcelOffset,
  validateEstate,
} from "../game/estate/estate";
import { MAX_ESTATE_HOLES, normalizeCourseLayouts } from "../game/models/courseLayouts";
import { normalizedStaff } from "../game/live/pace";
import { normalizePropertyCourse, normalizePropertyEnterprise, starterPropertyCourse } from "../game/property/property";
import { normalizeSurfaceIntent, translateSurfaceIntent } from "../game/models/surfaceIntent";
import { normalizePlayerPro } from "../game/playerPro/playerPro";
import { normalizeLivingClub } from "../game/livingClub/livingClub";
import {
  absoluteDayFor,
  normalizeSeasonalState,
} from "../game/seasons/seasons";
import { normalizeCampaignRun } from "../game/campaign/campaign";
import { migrateLegacyCampaignAxes } from "../game/campaign/migration";
import { normalizePaceOperationsState } from "../game/live/paceHistory";
import {
  migratePlayerProActiveRoundGreenSnapshotV26,
  migratePlayerProActiveRoundSnapshotV20,
} from "../game/rules/roundSnapshotMigration";
import { normalizeM51CourseMobilityState, normalizeM51MobilityState } from "../game/m51/mobility";
import {
  biomeCompatibilityMetadataFor,
  normalizeBiomeKey,
  validateBiomeCompatibilityMetadata,
} from "../game/models/biomes";
import {
  defaultDecorationPlantId,
  isPlantId,
  plantDefinition,
} from "../game/models/plantRegistry";
import { normalizeSurfaceCareState } from "../game/conditions/surfaceCare";
import { withNormalizedGreenContract } from "../game/greens/greenSurface";
import {
  decodeRoundHandicapSnapshot,
  migrateLegacyPlayerProHandicap,
  normalizeHandicapProfile,
} from "../game/competition/persistence";
import { normalizePeopleProfiles } from "../game/competition/characters";
import { decodeChallengeGroupRound } from "../game/competition/challengeGroupRoundCodec";
import { persistedChallengeRuntimeError } from "../game/competition/challengeRuntimePersistence";
import {
  normalizeExperienceAxes,
} from "../game/balance/experience";
import { isValidRelaxedRecoveryStateV1, migrateLegacySystemControl, reconcileSystemControlWorld } from "../game/experience/systemControl";
import {
  INVITED_PREVIEW_REWARD_CASH,
  INVITED_PREVIEW_REWARD_ID,
  INVITED_PREVIEW_REWARD_REPUTATION,
} from "../game/onboarding/invitedPreview";

import { CURRENT_SAVE_SCHEMA_VERSION, LEGACY_SAVE_KEY } from "./saveFacade";
export { CURRENT_SAVE_SCHEMA_VERSION } from "./saveFacade";
const KEY = LEGACY_SAVE_KEY;
const MAX_SAVE_GRID_DIMENSION = 256;
const TERRAIN_VALUES = [
  "fairway",
  "rough",
  "deep_rough",
  "sand",
  "waste_area",
  "water",
  "wetland",
  "green",
  "tee",
  "path",
] as const;

function normalizeOnboardingRewards(value: unknown, expectedRunSeed: number): NonNullable<World["onboardingRewards"]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { version: 1, receipts: [] };
  const candidate = value as Record<string, unknown>;
  if (candidate.version !== 1 || !Array.isArray(candidate.receipts)) return { version: 1, receipts: [] };
  const receipts: NonNullable<World["onboardingRewards"]>["receipts"] = [];
  for (const valueReceipt of candidate.receipts.slice(0, 16)) {
    if (!valueReceipt || typeof valueReceipt !== "object" || Array.isArray(valueReceipt)) continue;
    const receipt = valueReceipt as Record<string, unknown>;
    if (receipt.id !== INVITED_PREVIEW_REWARD_ID || typeof receipt.previewId !== "string" || !new RegExp(`^invited-preview:${expectedRunSeed >>> 0}:[0-9a-f]{8}$`).test(receipt.previewId) || receipts.some((known) => known.id === receipt.id)) continue;
    receipts.push({
      id: INVITED_PREVIEW_REWARD_ID,
      previewId: receipt.previewId,
      cash: INVITED_PREVIEW_REWARD_CASH,
      reputation: INVITED_PREVIEW_REWARD_REPUTATION,
    });
  }
  return { version: 1, receipts };
}

import type { SavedCourseCamera } from "../game/render/camera";

export interface SaveV1 {
  camera?: SavedCourseCamera;
  schemaVersion: 1;
  savedAt: number;
  course: Course;
  world: World;
  history?: WeekResult[];
  live?: LiveSimulationSnapshotV1;
  tutorial?: TutorialProgress | null;
}

export interface SaveV2 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 2;
}

export interface SaveV3 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 3;
}
export interface SaveV4 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 4;
  records?: CourseRecords;
}
export interface SaveV5 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 5;
  records?: CourseRecords;
}
export interface SaveV6 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 6;
  records?: CourseRecords;
}
export interface SaveV7 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 7;
  records?: CourseRecords;
}
export interface SaveV8 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 8;
  records?: CourseRecords;
}
export interface SaveV9 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 9;
  records?: CourseRecords;
}
export interface SaveV10 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 10;
  records?: CourseRecords;
}
export interface SaveV11 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 11;
  records?: CourseRecords;
}
export interface SaveV12 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 12;
  records?: CourseRecords;
}
export interface SaveV13 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 13;
  records?: CourseRecords;
}
export interface SaveV14 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 14;
  records?: CourseRecords;
}
export interface SaveV15 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 15;
  records?: CourseRecords;
}
export interface SaveV16 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 16;
  records?: CourseRecords;
}
export interface SaveV17 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 17;
  records?: CourseRecords;
}
export interface SaveV18 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 18;
  records?: CourseRecords;
}
export interface SaveV19 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 19;
  records?: CourseRecords;
}
export interface SaveV20 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 20;
  records?: CourseRecords;
}
export interface SaveV21 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 21;
  records?: CourseRecords;
}
export interface SaveV22 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 22;
  records?: CourseRecords;
}
export interface SaveV23 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 23;
  records?: CourseRecords;
}
export interface SaveV24 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 24;
  records?: CourseRecords;
}
export interface SaveV25 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 25;
  records?: CourseRecords;
}
export interface SaveV26 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 26;
  records?: CourseRecords;
}
export interface SaveV27 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 27;
  records?: CourseRecords;
}
export interface SaveV28 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 28;
  records?: CourseRecords;
}
export interface SaveV29 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 29;
  records?: CourseRecords;
}
export interface SaveV30 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: 30;
  records?: CourseRecords;
}
export interface SaveV31 extends Omit<SaveV1, "schemaVersion"> {
  schemaVersion: typeof CURRENT_SAVE_SCHEMA_VERSION;
  records?: CourseRecords;
}

export type SaveLoadErrorCode =
  | "INVALID_JSON"
  | "INVALID_SHAPE"
  | "INVALID_VERSION"
  | "UNSUPPORTED_VERSION"
  | "INVALID_COURSE"
  | "INVALID_WORLD"
  | "INVALID_LIVE_STATE";

export interface SaveLoadError {
  code: SaveLoadErrorCode;
  message: string;
}

export type SaveLoadResult =
  | { ok: true; payload: SavePayload; migratedFrom?: number }
  | { ok: false; error: SaveLoadError };

function courseForPersistence(course: Course): Course {
  const theme = normalizeBiomeKey(course.theme ?? "parkland");
  if (!theme) {
    throw new Error(`Cannot save unsupported biome "${String(course.theme)}".`);
  }
  const compatibility = validateBiomeCompatibilityMetadata(
    course.biomeCompatibility,
    theme,
  );
  if (!compatibility.ok) throw new Error(`Cannot save: ${compatibility.error}`);
  return withNormalizedGreenContract({
    ...course,
    theme,
    biomeCompatibility: biomeCompatibilityMetadataFor(theme),
  });
}

/**
 * Attach canonical biome evidence at every save/export boundary. Runtime
 * state remains unchanged; only the serialized copy is enriched.
 */
export function payloadForPersistence(payload: SavePayload): SavePayload {
  const handicapError = playerProHandicapError(payload.world.playerPro);
  if (handicapError) throw new Error(`Cannot save: ${handicapError}`);
  const rawChallengeGroupRound = payload.world.playerPro?.activeChallengeGroupRound;
  const decodedChallengeGroupRound = rawChallengeGroupRound == null
    ? null
    : decodeChallengeGroupRound(rawChallengeGroupRound);
  if (decodedChallengeGroupRound && !decodedChallengeGroupRound.ok) {
    throw new Error(`Cannot save active ChallengeGroupRound: ${decodedChallengeGroupRound.error}`);
  }
  const challengeRuntimeError = persistedChallengeRuntimeError(payload.world.playerPro);
  if (challengeRuntimeError) throw new Error(challengeRuntimeError);
  const course = courseForPersistence(payload.course);
  const activeRound = payload.world.playerPro?.activeRound;
  const roundTheme = normalizeBiomeKey(activeRound?.course.theme);
  if (activeRound && !roundTheme) {
    throw new Error(`Cannot save active round with unsupported biome "${String(activeRound.course.theme)}".`);
  }
  const roundCompatibility = activeRound && roundTheme
    ? validateBiomeCompatibilityMetadata(activeRound.course.biomeCompatibility, roundTheme)
    : null;
  if (roundCompatibility && !roundCompatibility.ok) {
    throw new Error(`Cannot save active round: ${roundCompatibility.error}`);
  }
  const worldWithChallengeGroup = decodedChallengeGroupRound?.ok
    ? {
        ...payload.world,
        playerPro: {
          ...payload.world.playerPro!,
          activeChallengeGroupRound: decodedChallengeGroupRound.round,
        },
      }
    : payload.world;
  const worldWithRound = activeRound && roundTheme
    ? {
        ...worldWithChallengeGroup,
        playerPro: {
          ...worldWithChallengeGroup.playerPro!,
          activeRound: {
            ...activeRound,
            course: {
              ...activeRound.course,
              theme: roundTheme,
              biomeCompatibility: biomeCompatibilityMetadataFor(roundTheme),
            },
          },
        },
      }
    : worldWithChallengeGroup;
  const experience = normalizeExperienceAxes(worldWithRound);
  if (worldWithRound.systemControl?.recovery != null
    && !isValidRelaxedRecoveryStateV1(worldWithRound.systemControl.recovery)) {
    throw new Error("Cannot save: the Relaxed recovery liability ledger is malformed.");
  }
  const { difficulty: _legacyDifficulty, ...worldWithoutDifficulty } = worldWithRound;
  void _legacyDifficulty;
  const world: World = reconcileSystemControlWorld({
    ...worldWithoutDifficulty,
    experienceProfile: experience.experienceProfile,
    economicPressure: experience.economicPressure,
  });
  const live = payload.live
    ? (() => {
        const liveExperience = normalizeExperienceAxes(payload.live!.state);
        const { difficulty: _legacyLiveDifficulty, ...state } = payload.live!.state;
        void _legacyLiveDifficulty;
        return {
          ...payload.live!,
          state: { ...state, economicPressure: liveExperience.economicPressure },
        } as LiveSimulationSnapshotV1;
      })()
    : undefined;
  return { ...payload, course, world, live };
}

export function saveGame(payload: SavePayload) {
  const persisted = payloadForPersistence(payload);
  const rulesPlayerPro = migratePlayerProActiveRoundSnapshotV20(
    persisted.world.playerPro,
    persisted.course,
  ).playerPro as World["playerPro"];
  const migratedPlayerPro = migratePlayerProActiveRoundGreenSnapshotV26(
    rulesPlayerPro,
    persisted.course,
  ).playerPro as World["playerPro"];
  const save: SaveV31 = {
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    savedAt: Date.now(),
    course: persisted.course,
    world: migratedPlayerPro === persisted.world.playerPro
      ? persisted.world
      : { ...persisted.world, playerPro: migratedPlayerPro },
    history: persisted.history,
    records: persisted.records,
    live: persisted.live,
    tutorial: persisted.tutorial,
    camera: persisted.camera,
  };
  localStorage.setItem(KEY, JSON.stringify(save));
}

/**
 * Migrate an old course grid to the new size
 * Copies old grid into top-left of new grid, clamping out-of-bounds elements
 */
function migrateCourseGrid(oldCourse: Course, runSeed: number): { course: Course; offset: Point } {
  const oldWidth = oldCourse.width;
  const oldHeight = oldCourse.height;
  const newWidth = COURSE_WIDTH;
  const newHeight = COURSE_HEIGHT;

  // If already correct size, return as-is
  if (oldWidth === newWidth && oldHeight === newHeight) {
    return { course: oldCourse, offset: { x: 0, y: 0 } };
  }

  // Generate the newly exposed estate first, then preserve the complete old
  // property in the exact central starter footprint.
  const generated = generateWildLandWithObstacles(newWidth, newHeight, runSeed | 0, [], oldCourse.theme ?? "parkland");
  const newTiles: Course["tiles"] = generated.tiles;
  const newElevations: number[] = generated.elevations;

  // Copy old tiles into top-left (centered would be: offsetX = (newWidth - oldWidth) / 2)
  const { x: offsetX, y: offsetY } = starterParcelOffset(newWidth, newHeight);

  for (let y = 0; y < oldHeight; y++) {
    for (let x = 0; x < oldWidth; x++) {
      const newX = x + offsetX;
      const newY = y + offsetY;
      if (newX >= 0 && newX < newWidth && newY >= 0 && newY < newHeight) {
        const oldIdx = y * oldWidth + x;
        const newIdx = newY * newWidth + newX;
        if (oldIdx < oldCourse.tiles.length) {
          newTiles[newIdx] = oldCourse.tiles[oldIdx];
        }
        if (oldCourse.elevations && oldIdx < oldCourse.elevations.length) {
          newElevations[newIdx] = oldCourse.elevations[oldIdx];
        }
      }
    }
  }

  // Migrate holes: clamp tee/green positions
  const migratedHoles = oldCourse.holes.map((hole) => {
    const clampPoint = (p: Point | null): Point | null => {
      if (!p) return null;
      return {
        x: Math.max(0, Math.min(newWidth - 1, p.x + offsetX)),
        y: Math.max(0, Math.min(newHeight - 1, p.y + offsetY)),
      };
    };
    return {
      ...hole,
      tee: clampPoint(hole.tee),
      green: clampPoint(hole.green),
      teeBoxes: Object.fromEntries(TEE_SETS.map((set) => [set, clampPoint(hole.teeBoxes?.[set] ?? (set === "member" ? hole.tee : null))])),
      pinPositions: Object.fromEntries(PIN_ROTATIONS.map((rotation) => [rotation, clampPoint(hole.pinPositions?.[rotation] ?? (rotation === "A" ? hole.green : null))])),
      waypoints: hole.waypoints?.map((point) => clampPoint(point)!).filter(Boolean),
    };
  });

  // Migrate obstacles: clamp positions, remove out-of-bounds
  const exteriorObstacles = generated.obstacles.filter((obs) =>
    obs.x < offsetX || obs.y < offsetY || obs.x >= offsetX + oldWidth || obs.y >= offsetY + oldHeight
  );
  const migratedObstacles: Obstacle[] = [...exteriorObstacles, ...(oldCourse.obstacles ?? [])
    .map((obs) => ({
      ...obs,
      x: obs.x + offsetX,
      y: obs.y + offsetY,
    }))
    .filter((obs) => obs.x >= 0 && obs.x < newWidth && obs.y >= 0 && obs.y < newHeight)];

  const course: Course = {
    ...oldCourse,
    width: newWidth,
    height: newHeight,
    tiles: newTiles,
    elevations: newElevations,
    holes: migratedHoles,
    obstacles: migratedObstacles,
    buildings: (oldCourse.buildings ?? []).map((b) => ({ ...b, x: b.x + offsetX, y: b.y + offsetY })),
    decorations: (oldCourse.decorations ?? []).map((decoration) => ({ ...decoration, x: decoration.x + offsetX, y: decoration.y + offsetY })),
    surfaceIntent: translateSurfaceIntent(
      oldCourse.surfaceIntent,
      oldWidth,
      oldHeight,
      newWidth,
      newHeight,
      { x: offsetX, y: offsetY },
    ),
    property: oldCourse.property ? {
      ...oldCourse.property,
      assets: oldCourse.property.assets.map((asset) => ({ ...asset, x: asset.x + offsetX, y: asset.y + offsetY })),
    } : undefined,
  };
  course.estate = createEstate(course, runSeed);
  return { course, offset: { x: offsetX, y: offsetY } };
}

/**
 * V18 Links saves may contain a second 110×70 terrain generation pasted into
 * the starter property. Upgrade only an entirely untouched natural estate:
 * the immutable estate baseline gives us an exact, inexpensive proof that no
 * terrain or elevation authoring would be overwritten.
 */
function upgradeUntouchedLegacyLinksEstate(course: Course, world: World): Course {
  const estate = course.estate;
  if (
    course.theme !== "links" ||
    !estate ||
    estate.generationVersion !== 1 ||
    estate.seed !== world.runSeed ||
    estate.ownedParcelIds.length !== 1 ||
    estate.ownedParcelIds[0] !== estate.starterParcelId ||
    course.holes.some((hole) =>
      hole.tee != null ||
      hole.green != null ||
      Object.values(hole.teeBoxes ?? {}).some((point) => point != null) ||
      Object.values(hole.pinPositions ?? {}).some((point) => point != null) ||
      (hole.waypoints?.length ?? 0) > 0
    ) ||
    (course.decorations?.length ?? 0) > 0 ||
    course.buildings.some((building) => building.type !== "clubhouse") ||
    course.buildings.length > 1
  ) return course;

  const expected = course.width * course.height;
  const naturalTiles = decodeTerrainBaseline(estate.naturalBaseline.terrainRle, expected);
  const naturalElevations = decodeElevationBaseline(estate.naturalBaseline.elevationRle, expected);
  if (
    !naturalTiles ||
    !naturalElevations ||
    course.tiles.some((tile, index) => tile !== naturalTiles[index]) ||
    course.elevations.some((elevation, index) => elevation !== naturalElevations[index])
  ) return course;

  const regenerated = generateWildLandWithObstacles(
    course.width,
    course.height,
    world.runSeed,
    [],
    "links",
  );
  const naturalCourse = {
    ...course,
    tiles: regenerated.tiles,
    elevations: regenerated.elevations,
  };
  return {
    ...naturalCourse,
    // Obstacles are not included in the immutable estate baseline, so retain
    // them verbatim rather than risk deleting a player-placed tree or rock.
    obstacles: course.obstacles,
    buildings: course.buildings,
    estate: createEstate(naturalCourse, world.runSeed),
  };
}

function translateLiveSnapshot(raw: unknown, offset: Point): unknown {
  if (!raw || typeof raw !== "object" || (offset.x === 0 && offset.y === 0)) return raw;
  const snapshot = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
  const state = snapshot.state as Record<string, unknown> | undefined;
  if (!state || !Array.isArray(state.golfers)) return raw;
  const move = (point: unknown) => {
    if (point && typeof point === "object") {
      const p = point as Record<string, unknown>;
      if (typeof p.x === "number" && typeof p.y === "number") { p.x += offset.x; p.y += offset.y; }
    }
  };
  for (const rawGolfer of state.golfers) {
    const golfer = rawGolfer as Record<string, unknown>;
    move(golfer.pos); move(golfer.ball);
    if (Array.isArray(golfer.segments)) for (const rawSegment of golfer.segments) {
      const segment = rawSegment as Record<string, unknown>;
      move(segment.from); move(segment.to);
      const concession = segment.concession as Record<string, unknown> | undefined;
      if (concession && typeof concession.buildingX === "number" && typeof concession.buildingY === "number") {
        concession.buildingX += offset.x; concession.buildingY += offset.y;
      }
    }
  }
  if (Array.isArray(state.concessionTransactions)) for (const rawTransaction of state.concessionTransactions) {
    const transaction = rawTransaction as Record<string, unknown>;
    if (typeof transaction.buildingX === "number" && typeof transaction.buildingY === "number") {
      transaction.buildingX += offset.x; transaction.buildingY += offset.y;
    }
  }
  return snapshot;
}

function attachLiveCourseModel(raw: unknown, course: Course): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const snapshot = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
  const state = snapshot.state as Record<string, unknown> | undefined;
  const starter = course.layouts?.find((layout) => layout.id === course.activeCourseId) ?? course.layouts?.[0];
  if (!state || !starter) return snapshot;
  if (Array.isArray(state.arrivals)) for (const rawArrival of state.arrivals) {
    const arrival = rawArrival as Record<string, unknown>;
    if (typeof arrival.courseId !== "string") arrival.courseId = starter.id;
  }
  if (Array.isArray(state.golfers)) for (const rawGolfer of state.golfers) {
    const golfer = rawGolfer as Record<string, unknown>;
    if (typeof golfer.courseId !== "string") golfer.courseId = starter.id;
    if (typeof golfer.courseName !== "string") golfer.courseName = starter.name;
    if (!Array.isArray(golfer.holeIds)) golfer.holeIds = [...starter.publishedHoleIds];
    if (Array.isArray(golfer.segments)) for (const rawSegment of golfer.segments) {
      const segment = rawSegment as Record<string, unknown>;
      if (typeof segment.holeId !== "string" && Number.isInteger(segment.holeIndex) && (segment.holeIndex as number) >= 0) segment.holeId = starter.publishedHoleIds[segment.holeIndex as number];
    }
  }
  // Older sheets did not store a contract price. Lock the saved rate
  // for remaining public starts before the first post-load price edit.
  // Never infer a previous sale or overwrite a recorded quote (even zero).
  if (!state.tournament && state.perCourse && typeof state.perCourse === "object") {
    for (const layout of course.layouts ?? []) {
      const sheet = (state.perCourse as Record<string, unknown>)[layout.id];
      if (sheet && typeof sheet === "object" && !("bookedGreenFee" in sheet)) {
        Object.assign(sheet, { bookedGreenFee: layout.greenFee });
      }
    }
  }
  const tournament = state.tournament as Record<string, unknown> | undefined;
  if (tournament && typeof tournament.courseId !== "string") tournament.courseId = starter.id;
  return snapshot;
}

export interface SavePayload {
  camera?: SavedCourseCamera;
  course: Course;
  world: World;
  history?: WeekResult[];
  live?: LiveSimulationSnapshotV1;
  tutorial?: TutorialProgress | null;
  records?: CourseRecords;
}

/** Presentation metadata is optional: old or malformed bookmarks never reject a course. */
function normalizeSavedCourseCamera(value: unknown, offset: Point): SavedCourseCamera | undefined {
  if (!isRecord(value) || !isRecord(value.center) || !isRecord(value.viewport)) return undefined;
  const { center, viewport, zoom, rotation } = value;
  if (!isFiniteNumber(center.x) || !isFiniteNumber(center.y) || !isFiniteNumber(zoom)
    || zoom <= 0 || zoom > 8 || ![0, 90, 180, 270].includes(rotation as number)
    || !isFiniteNumber(viewport.width) || !isFiniteNumber(viewport.height)
    || viewport.width <= 0 || viewport.height <= 0) return undefined;
  return { center: { x: center.x + offset.x, y: center.y + offset.y }, zoom,
    rotation: rotation as SavedCourseCamera["rotation"], viewport: { width: viewport.width, height: viewport.height } };
}

type SaveRecord = Record<string, unknown>;

function isRecord(value: unknown): value is SaveRecord {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function fail(code: SaveLoadErrorCode, message: string): SaveLoadResult {
  return { ok: false, error: { code, message } };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validPoint(value: unknown, width: number, height: number): boolean {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  return (
    Number.isInteger(value.x) &&
    Number.isInteger(value.y) &&
    (value.x as number) >= 0 &&
    (value.y as number) >= 0 &&
    (value.x as number) < width &&
    (value.y as number) < height
  );
}

function validMarkerRecord(value: unknown, keys: readonly string[], width: number, height: number): boolean {
  if (value == null) return true;
  if (!isRecord(value)) return false;
  return Object.keys(value).every((key) => keys.includes(key)) && keys.every((key) => validPoint(value[key] ?? null, width, height));
}

function validateCourseShape(raw: unknown): SaveLoadError | null {
  if (!isRecord(raw)) return { code: "INVALID_COURSE", message: "The save has no valid course data." };
  const { width, height, tiles, holes } = raw;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    (width as number) < 1 ||
    (height as number) < 1 ||
    (width as number) > MAX_SAVE_GRID_DIMENSION ||
    (height as number) > MAX_SAVE_GRID_DIMENSION
  ) {
    return { code: "INVALID_COURSE", message: "The saved course dimensions are invalid." };
  }
  const expected = (width as number) * (height as number);
  if (
    !Array.isArray(tiles) ||
    tiles.length !== expected ||
    tiles.some((tile) => typeof tile !== "string" || !(TERRAIN_VALUES as readonly string[]).includes(tile))
  ) {
    return { code: "INVALID_COURSE", message: "The saved terrain grid is malformed." };
  }
  if (!Array.isArray(holes) || holes.length < 1 || holes.length > MAX_ESTATE_HOLES) {
    return { code: "INVALID_COURSE", message: "The saved hole list is malformed." };
  }
  for (const hole of holes) {
    if (!isRecord(hole) || !validPoint(hole.tee ?? null, width as number, height as number) || !validPoint(hole.green ?? null, width as number, height as number)) {
      return { code: "INVALID_COURSE", message: "A saved tee or green position is invalid." };
    }
    if (!validMarkerRecord(hole.teeBoxes, TEE_SETS, width as number, height as number) || !validMarkerRecord(hole.pinPositions, PIN_ROTATIONS, width as number, height as number)) {
      return { code: "INVALID_COURSE", message: "A saved tee set or pin rotation is invalid." };
    }
    if (hole.parByTee != null) {
      if (!isRecord(hole.parByTee)) return { code: "INVALID_COURSE", message: "A saved tee par setting is invalid." };
      for (const teeSet of TEE_SETS) {
        const setting = hole.parByTee[teeSet];
        if (setting == null) continue;
        if (!isRecord(setting) || (setting.mode !== "AUTO" && setting.mode !== "MANUAL") ||
          (setting.mode === "MANUAL" && setting.par !== 3 && setting.par !== 4 && setting.par !== 5)) {
          return { code: "INVALID_COURSE", message: "A saved tee par setting is invalid." };
        }
      }
    }
    if (hole.waypoints != null && (!Array.isArray(hole.waypoints) || hole.waypoints.some((p) => !validPoint(p, width as number, height as number)))) {
      return { code: "INVALID_COURSE", message: "A saved hole waypoint is invalid." };
    }
  }
  if (raw.layouts != null) {
    if (!Array.isArray(raw.layouts) || raw.layouts.length < 1 || raw.layouts.length > MAX_ESTATE_HOLES) {
      return { code: "INVALID_COURSE", message: "The saved course layout list is malformed." };
    }
    const ids = new Set<string>();
    const holeIds = new Set((holes as SaveRecord[]).map((hole) => typeof hole.id === "string" ? hole.id : "").filter(Boolean));
    if (holeIds.size !== holes.length) return { code: "INVALID_COURSE", message: "Stable hole identities are missing or duplicated." };
    const draftOwners = new Set<string>();
    const publishedOwners = new Set<string>();
    for (const layout of raw.layouts) {
      if (!isRecord(layout) || typeof layout.id !== "string" || !layout.id || ids.has(layout.id) || typeof layout.name !== "string" ||
        !Array.isArray(layout.draftHoleIds) || !Array.isArray(layout.publishedHoleIds) ||
        !layout.draftHoleIds.every((id) => typeof id === "string") || !layout.publishedHoleIds.every((id) => typeof id === "string") ||
        (layout.roundLength !== 9 && layout.roundLength !== 18) || (layout.state !== "open" && layout.state !== "closed") || !isFiniteNumber(layout.greenFee)) {
        return { code: "INVALID_COURSE", message: "A saved operating course layout is malformed." };
      }
      for (const holeId of layout.draftHoleIds as string[]) {
        if (!holeIds.has(holeId) || draftOwners.has(holeId)) return { code: "INVALID_COURSE", message: "A draft hole is missing or assigned to multiple courses." };
        draftOwners.add(holeId);
      }
      for (const holeId of layout.publishedHoleIds as string[]) {
        if (!holeIds.has(holeId) || publishedOwners.has(holeId)) return { code: "INVALID_COURSE", message: "A published hole is missing or assigned to multiple courses." };
        publishedOwners.add(holeId);
      }
      ids.add(layout.id);
    }
  }
  return null;
}

function validateWorldShape(raw: unknown): SaveLoadError | null {
  if (!isRecord(raw)) return { code: "INVALID_WORLD", message: "The save has no valid world data." };
  for (const key of ["week", "cash", "reputation", "runSeed"] as const) {
    if (!isFiniteNumber(raw[key])) {
      return { code: "INVALID_WORLD", message: `The saved world field "${key}" is invalid.` };
    }
  }
  return null;
}

type SaveMigration = (save: SaveRecord) => SaveRecord;

const SAVE_MIGRATIONS: Record<number, SaveMigration> = {
  // V2 formalizes the migration/validation pipeline. Its gameplay payload is
  // deliberately unchanged, so every existing v1 slot can migrate losslessly.
  1: (save) => ({ ...save, schemaVersion: 2 }),
  // V3 adds configurable concession fields. Normalization supplies defaults
  // for every pre-M4 building so old saves remain playable.
  2: (save) => ({ ...save, schemaVersion: 3 }),
  // V4 adds compact long-run history and incremental course records.
  3: (save) => ({ ...save, schemaVersion: 4 }),
  // V5 expands validation to waste-area and wetland terrain. Existing tile
  // arrays are deliberately retained by reference/value with no rewrites.
  4: (save) => ({ ...save, schemaVersion: 5 }),
  // V6 adds player-authored course decorations and walking structures.
  // The normalizer supplies an empty list for older courses.
  5: (save) => ({ ...save, schemaVersion: 6 }),
  // V7 introduces typed tee sets and pin rotations. The normalizer mirrors
  // every legacy tee/green into Member/A without altering terrain or routes.
  6: (save) => ({ ...save, schemaVersion: 7 }),
  // V8 introduces the full estate. Spatial translation and estate synthesis
  // happen in the normalizer where validated course/world data is available.
  7: (save) => ({ ...save, schemaVersion: 8 }),
  // V9 adds stable hole identities and independent named course routings.
  // Normalization creates one equivalent starter course for every older save.
  8: (save) => ({
    ...save,
    schemaVersion: 9,
    ...(isRecord(save.course) ? { course: normalizeCourseLayouts(save.course as unknown as Course) } : {}),
  }),
  // V10 adds independent par policy for every tee set. Existing par settings
  // remain the Member policy while Forward and Championship default to Auto.
  9: (save) => ({
    ...save,
    schemaVersion: 10,
    ...(isRecord(save.course) && Array.isArray(save.course.holes) ? {
      course: {
        ...save.course,
        holes: save.course.holes.map((rawHole) => {
          if (!isRecord(rawHole)) return rawHole;
          const member = rawHole.parMode === "MANUAL"
            ? { mode: "MANUAL", par: rawHole.parManual === 3 || rawHole.parManual === 5 ? rawHole.parManual : 4 }
            : { mode: "AUTO" };
          return { ...rawHole, parByTee: { forward: { mode: "AUTO" }, member, championship: { mode: "AUTO" } } };
        }),
      },
    } : {}),
  }),
  // V11 adds per-course pace operations, named operational staff, grouped tee
  // sheets, and hospitality state. Normalizers supply lossless defaults.
  10: (save) => ({ ...save, schemaVersion: 11 }),
  // V12 adds the integrated commercial campus, access network, destination
  // resort, residential community, customer history, and property ledger.
  11: (save) => ({ ...save, schemaVersion: 12 }),
  // V13 adds optional smooth terrain-authoring metadata. Course.tiles remains
  // authoritative, so legacy saves need only advance the schema marker.
  12: (save) => ({ ...save, schemaVersion: 13 }),
  // V14 adds one stable Player Pro identity plus resumable controlled rounds.
  // The normalizer supplies a neutral profile and safely drops malformed
  // optional round state without invalidating the last good course save.
  13: (save) => ({ ...save, schemaVersion: 14 }),
  // V15 adds bounded living-club people, staff history, story callbacks, and
  // architecture evidence. Normalization provides a neutral deterministic
  // state, so old saves do not replay events or fabricate past relationships.
  14: (save) => ({ ...save, schemaVersion: 15 }),
  // V16 adds M39 calendar/weather/charter/automation/annual-legacy state.
  // Migration starts immediately before the saved live date, preserving the
  // next authoritative daily settlement without replaying earlier years.
  15: (save) => ({ ...save, schemaVersion: 16 }),
  // V17 adds optional, bounded M40 authored-campaign run state. Cross-chapter
  // choices and unlocks remain profile-scoped so retrying never copies saves.
  16: (save) => ({ ...save, schemaVersion: 17 }),
  // V18 adds bounded per-course pace identity, bottleneck, compensation, and
  // revenue-per-tee-hour history. Legacy saves start with a neutral history.
  17: (save) => ({ ...save, schemaVersion: 18 }),
  // V19 removes the independently generated starter-property overlay. The
  // normalizer can safely regenerate an untouched Links estate from its seed.
  18: (save) => ({ ...save, schemaVersion: 19 }),
  // V20 adds the immutable M50 controlled-round boundary and penalty snapshot.
  // Course-aware derivation occurs after course validation and normalization.
  19: (save) => ({ ...save, schemaVersion: 20 }),
  // V21 adds the M51 durable mobility contract. It begins empty: old Cart
  // Rental purchases remain in the existing concession ledger until later
  // waves explicitly bridge the two systems at commitDay.
  20: (save) => ({ ...save, schemaVersion: 21 }),
  // V22 moves portable Cart Rental offers/fleet to Course and leaves World
  // with bounded evidence/aggregates. Course-aware deterministic migration
  // happens in the normalizer after stable building IDs are available.
  21: (save) => ({ ...save, schemaVersion: 22 }),
  // V23 persists canonical biome/content/climate compatibility evidence on
  // courses and active round snapshots. The normalizer derives it for older
  // Parkland/Links/Desert files without altering deterministic state.
  22: (save) => ({ ...save, schemaVersion: 23 }),
  // V24 persists semantic plant identity only where player provenance is
  // unambiguous. Historical/generated obstacles remain natural and free.
  // Missing-origin legacy planting decorations are ambiguous because starter
  // generation can author them, so migration marks them natural/free.
  23: (save) => {
    if (!isRecord(save.course)) return { ...save, schemaVersion: 24 };
    const theme = normalizeBiomeKey(save.course.theme) ?? "parkland";
    const decorations = Array.isArray(save.course.decorations)
      ? save.course.decorations.map((value) => {
        if (
          !isRecord(value)
          || (
            value.kind !== "flower_bed"
            && value.kind !== "planter"
            && value.kind !== "ornamental_feature"
          )
        ) return value;
        if (value.origin !== "player") return { ...value, origin: "natural" };
        const plantId = isPlantId(value.plantId)
          ? value.plantId
          : defaultDecorationPlantId(theme, value.kind);
        return { ...value, plantId, origin: "player" };
      })
      : save.course.decorations;
    return {
      ...save,
      schemaVersion: 24,
      course: { ...save.course, decorations },
    };
  },
  // V25 adds sparse cultivated-surface care records. Historical courses begin
  // healthy; no invented neglect or replayed maintenance history is created.
  24: (save) => ({ ...save, schemaVersion: 25 }),
  // V26 adds sparse fine-green contours, one course-wide preparation program,
  // bounded per-hole local condition, and immutable active-round carriers.
  // Course-aware defaults and round freezing happen after topology validation.
  25: (save) => ({ ...save, schemaVersion: 26 }),
  // V27 records stroke-index provenance. Course normalization marks existing
  // valid indexes legacy rather than claiming they are complete or automatic.
  26: (save) => ({ ...save, schemaVersion: 27 }),
  // V28 adds Player Pro handicap profiles and immutable per-round posting
  // evidence. Missing legacy state seeds exactly once from saved skills.
  27: (save) => ({
    ...save,
    schemaVersion: 28,
    ...(isRecord(save.world) && isRecord(save.world.playerPro) ? {
      world: {
        ...save.world,
        playerPro: migrateLegacyPlayerProHandicap(save.world.playerPro),
      },
    } : {}),
  }),
  // V29 replaces the single difficulty bundle with independent experience
  // and economic-pressure axes. The mapping preserves every old multiplier:
  // Easy→Relaxed/Friendly, Normal→Classic/Balanced, Hard→Simulation/Tight.
  28: (save) => {
    if (!isRecord(save.world)) return { ...save, schemaVersion: 29 };
    const axes = normalizeExperienceAxes(save.world);
    const { difficulty: _legacyDifficulty, ...world } = save.world;
    void _legacyDifficulty;
    return {
      ...save,
      schemaVersion: 29,
      world: { ...world, ...axes },
    };
  },
  // V30 adds the sparse 13-domain control carrier. Preserve the old global
  // manual switch exactly, but never mistake its eight strings for the new
  // complete registry.
  29: (save) => {
    if (!isRecord(save.world)) return { ...save, schemaVersion: 30 };
    return {
      ...save,
      schemaVersion: 30,
      world: migrateLegacySystemControl(save.world as unknown as World),
    };
  },
  // V31 admits the bounded Relaxed recovery liability/audit carrier nested in
  // System Control. No balance or progress is invented during migration.
  30: (save) => ({
    ...save,
    schemaVersion: 31,
  }),
};

function normalizeRecords(raw: unknown, history: WeekResult[] | undefined, world: World, course?: Course): CourseRecords {
  if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.history) || !Array.isArray(raw.holes) || !Array.isArray(raw.hall) || !Array.isArray(raw.aces)) {
    return seedRecordsFromHistory(history, Math.max(1, world.week - (history?.length ?? 0)));
  }
  const defaults = emptyCourseRecords();
  const candidate = raw as unknown as CourseRecords;
  const byCourse: NonNullable<CourseRecords["byCourse"]> = {};
  if (isRecord(candidate.byCourse)) for (const [courseId, value] of Object.entries(candidate.byCourse)) {
    if (!isRecord(value) || typeof value.courseName !== "string" || !isFiniteNumber(value.totalRounds) || !isRecord(value.holes)) continue;
    const holes: Record<string, { rounds: number; strokes: number; par: number }> = {};
    for (const [holeId, hole] of Object.entries(value.holes)) if (isRecord(hole) && isFiniteNumber(hole.rounds) && isFiniteNumber(hole.strokes) && isFiniteNumber(hole.par)) {
      holes[holeId] = { rounds: hole.rounds, strokes: hole.strokes, par: hole.par };
    }
    byCourse[courseId] = { courseName: value.courseName, totalRounds: value.totalRounds, bestRound: isRecord(value.bestRound) ? value.bestRound as NonNullable<CourseRecords["bestRound"]> : null, holes };
  }
  const normalized: CourseRecords = {
    ...defaults,
    ...candidate,
    publicShot: normalizePublicShot(candidate.publicShot),
    history: candidate.history.filter((row) => Array.isArray(row) && row.length === 6 && row.every(isFiniteNumber)),
    holes: candidate.holes.filter((hole) => hole && isFiniteNumber(hole.rounds) && isFiniteNumber(hole.strokes) && isFiniteNumber(hole.par)),
    hall: candidate.hall.filter((entry) => entry && typeof entry.golferName === "string" && isFiniteNumber(entry.rounds)),
    aces: candidate.aces.filter((ace) => ace && typeof ace.golferName === "string" && isFiniteNumber(ace.week)),
    byCourse,
  };
  if (course && Object.keys(normalized.byCourse ?? {}).length === 0 && normalized.totalRounds > 0) {
    const starter = course.layouts?.find((layout) => layout.id === course.activeCourseId) ?? course.layouts?.[0];
    if (starter) normalized.byCourse = {
      [starter.id]: {
        courseName: starter.name,
        totalRounds: normalized.totalRounds,
        bestRound: normalized.bestRound,
        holes: Object.fromEntries(normalized.holes.map((hole, index) => [starter.publishedHoleIds[index] ?? `hole-${index + 1}`, hole])),
      },
    };
    normalized.aces = normalized.aces.map((ace) => ({ ...ace, courseId: ace.courseId ?? starter?.id, holeId: ace.holeId ?? starter?.publishedHoleIds[ace.holeIndex] }));
  }
  return normalized;
}

function migrateSave(input: unknown):
  | { ok: true; save: SaveRecord; migratedFrom?: number }
  | { ok: false; error: SaveLoadError } {
  if (!isRecord(input)) {
    return { ok: false, error: { code: "INVALID_SHAPE", message: "The save file is not an object." } };
  }
  const version = input.schemaVersion;
  if (!Number.isInteger(version) || (version as number) < 1) {
    return { ok: false, error: { code: "INVALID_VERSION", message: "The save has no valid schema version." } };
  }
  if ((version as number) > CURRENT_SAVE_SCHEMA_VERSION) {
    return { ok: false, error: { code: "UNSUPPORTED_VERSION", message: "This save was created by a newer version of CourseCraft." } };
  }
  const migratedFrom = version as number;
  let save = { ...input };
  while ((save.schemaVersion as number) < CURRENT_SAVE_SCHEMA_VERSION) {
    const migration = SAVE_MIGRATIONS[save.schemaVersion as number];
    if (!migration) {
      return { ok: false, error: { code: "UNSUPPORTED_VERSION", message: `No migration is available for save version ${save.schemaVersion}.` } };
    }
    save = migration(save);
  }
  return {
    ok: true,
    save,
    ...(migratedFrom === CURRENT_SAVE_SCHEMA_VERSION ? {} : { migratedFrom }),
  };
}

/**
 * Keep only well-formed buildings of known types whose footprint fits the
 * grid — renderers and pathfinding dereference the spec unconditionally, so
 * a hostile import with a bogus type/position must not survive the load.
 */
function sanitizeBuildings(raw: unknown, width: number, height: number): Building[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((b): b is Building => {
    if (!b || typeof b !== "object") return false;
    const { type, x, y } = b as Building;
    const spec =
      typeof type === "string"
        ? (BUILDING_SPECS as Record<string, (typeof BUILDING_SPECS)[keyof typeof BUILDING_SPECS] | undefined>)[type]
        : undefined;
    if (!spec) return false;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
    return x >= 0 && y >= 0 && x + spec.w <= width && y + spec.d <= height;
  }).map(normalizedBuilding);
}

function sanitizeObstacles(raw: unknown, width: number, height: number): Obstacle[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((value): value is SaveRecord => {
    if (!isRecord(value)) return false;
    return (
      Number.isInteger(value.x) &&
      Number.isInteger(value.y) &&
      (value.x as number) >= 0 &&
      (value.y as number) >= 0 &&
      (value.x as number) < width &&
      (value.y as number) < height &&
      (value.type === "tree" || value.type === "bush" || value.type === "rock")
    );
  }).map((value): Obstacle => {
    const type = value.type as Obstacle["type"];
    const definition = isPlantId(value.plantId)
      ? plantDefinition(value.plantId)
      : undefined;
    const plantId = definition?.semantics.kind === "obstacle"
      && definition.semantics.obstacleType === type
      ? definition.id
      : undefined;
    const origin = value.origin === "player" || value.origin === "natural"
      ? value.origin
      : undefined;
    return {
      x: value.x as number,
      y: value.y as number,
      type,
      ...(plantId ? { plantId } : {}),
      ...(origin ? { origin } : {}),
    };
  });
}

function sanitizeDecorations(raw: unknown, width: number, height: number): Decoration[] {
  if (!Array.isArray(raw)) return [];
  const allowed = DECORATION_KINDS as readonly string[];
  return raw.filter((value): value is Decoration => {
    if (!isRecord(value) || !allowed.includes(value.kind as string)) return false;
    if (!Number.isInteger(value.x) || !Number.isInteger(value.y) || !Number.isInteger(value.rotation) || (value.rotation as number) < 0 || (value.rotation as number) > 3) return false;
    return (value.x as number) >= 0 && (value.y as number) >= 0 && (value.x as number) < width && (value.y as number) < height;
  }).map((value) => normalizedDecoration({ ...value, kind: value.kind as DecorationKind }));
}

/**
 * Objective state must be structurally sound or the goals panel / evaluator
 * would crash on first render. Pre-M13 saves have no field at all → null
 * (free play). Anything malformed also degrades to null rather than failing
 * the whole load.
 */
function sanitizeObjectives(raw: unknown): ObjectiveState | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as ObjectiveState;
  if (!Array.isArray(o.goals) || !Array.isArray(o.progress)) return null;
  if (o.outcome !== "OPEN" && o.outcome !== "WON" && o.outcome !== "LOST") return null;
  if (o.goals.some((g) => !g || typeof g.id !== "string" || !Array.isArray(g.conditions))) return null;
  if (o.progress.some((p) => !p || typeof p.goalId !== "string" || !Array.isArray(p.conditions))) return null;
  return {
    ...o,
    totalRounds: typeof o.totalRounds === "number" ? o.totalRounds : 0,
    profitStreak: typeof o.profitStreak === "number" ? o.profitStreak : 0,
    weekProfitAccum: typeof o.weekProfitAccum === "number" ? o.weekProfitAccum : 0,
  };
}

function activeRoundBiomeError(rawPlayerPro: unknown): string | null {
  if (!isRecord(rawPlayerPro) || !isRecord(rawPlayerPro.activeRound)) return null;
  const activeRound = rawPlayerPro.activeRound;
  if (!isRecord(activeRound.course)) return null;
  const theme = normalizeBiomeKey(activeRound.course.theme);
  if (!theme) {
    return `The active round uses unsupported biome "${String(activeRound.course.theme)}".`;
  }
  const compatibility = validateBiomeCompatibilityMetadata(
    activeRound.course.biomeCompatibility,
    theme,
  );
  return compatibility.ok ? null : compatibility.error;
}

function playerProHandicapError(rawPlayerPro: unknown, allowMissingActiveSnapshot = false): string | null {
  if (!isRecord(rawPlayerPro)) return null;
  const rawSkills = isRecord(rawPlayerPro.skills) ? rawPlayerPro.skills : {};
  const skill = (name: string) => isFiniteNumber(rawSkills[name]) ? rawSkills[name] as number : 0;
  const profile = normalizeHandicapProfile(rawPlayerPro.handicapProfile, {
    power: skill("power"),
    driving: skill("driving"),
    irons: skill("irons"),
    shortGame: skill("shortGame"),
    putting: skill("putting"),
    recovery: skill("recovery"),
  });
  if (!profile.ok) return profile.error.message;
  if (Array.isArray(rawPlayerPro.rounds)) for (let index = 0; index < rawPlayerPro.rounds.length; index += 1) {
    const round = rawPlayerPro.rounds[index];
    if (!isRecord(round) || round.handicapSnapshot == null) continue;
    const snapshot = decodeRoundHandicapSnapshot(
      round.handicapSnapshot,
      `world.playerPro.rounds[${index}].handicapSnapshot`,
    );
    if ("code" in snapshot) return snapshot.message;
  }
  if (!isRecord(rawPlayerPro.activeRound) || rawPlayerPro.activeRound.version !== 1) return null;
  if (rawPlayerPro.activeRound.handicapSnapshot == null) {
    if (allowMissingActiveSnapshot) return null;
    return "The active Player Pro round is missing its round-start handicap snapshot; the last complete save was not changed.";
  }
  const snapshot = decodeRoundHandicapSnapshot(
    rawPlayerPro.activeRound.handicapSnapshot,
    "world.playerPro.activeRound.handicapSnapshot",
  );
  if ("code" in snapshot) return snapshot.message;
  if (snapshot.roundId !== rawPlayerPro.activeRound.id) {
    return "The active Player Pro round handicap snapshot belongs to a different round; the last complete save was not changed.";
  }
  return null;
}

/**
 * Validate + normalize a parsed save of any vintage into a playable
 * payload, or null if it's unusable. Shared by the legacy single-slot
 * loader and the slot store / file import (ZKU-174), so every load path
 * gets the same field-default migrations (elevations, buildings, grid
 * resize) and can never crash the game on a hostile file.
 */
export function normalizeLoadedSaveResult(input: unknown): SaveLoadResult {
  try {
    const migrated = migrateSave(input);
    if (!migrated.ok) return migrated;
    const parsed = migrated.save;
    const courseError = validateCourseShape(parsed.course);
    if (courseError) return { ok: false, error: courseError };
    const worldError = validateWorldShape(parsed.world);
    if (worldError) return { ok: false, error: worldError };
    const rawCourse = parsed.course as unknown as Course;
    const rawWorld = parsed.world as unknown as World;
    if (rawWorld.systemControl?.recovery != null
      && !isValidRelaxedRecoveryStateV1(rawWorld.systemControl.recovery)) {
      return fail("INVALID_WORLD", "The Relaxed recovery liability ledger is malformed; the save was not changed.");
    }
    const rawLiveDay =
      typeof (parsed.live as { state?: { dayIndex?: unknown } } | undefined)
        ?.state?.dayIndex === "number"
        ? (parsed.live as { state: { dayIndex: number } }).state.dayIndex
        : 0;
    const currentAbsoluteDay = absoluteDayFor(rawWorld.week, rawLiveDay);
    const normalizedTheme = normalizeBiomeKey(rawCourse.theme ?? "parkland");
    if (!normalizedTheme) {
      return fail("INVALID_COURSE", `The save uses unsupported biome "${String(rawCourse.theme)}".`);
    }
    const biomeCompatibility = validateBiomeCompatibilityMetadata(
      rawCourse.biomeCompatibility,
      normalizedTheme,
    );
    if (!biomeCompatibility.ok) {
      return fail("INVALID_COURSE", biomeCompatibility.error);
    }
    const rawWidth = rawCourse.width;
    const rawHeight = rawCourse.height;

    const loadedCourse: Course = {
      ...DEFAULT_COURSE,
      ...rawCourse,
      holes:
        rawCourse.holes?.map((h, i) => {
          const memberPar = h.parMode === "MANUAL"
            ? { mode: "MANUAL" as const, par: h.parManual ?? 4 }
            : { mode: "AUTO" as const };
          return {
          ...withNormalizedHoleSetup({
            ...DEFAULT_COURSE.holes[i],
            ...h,
            parMode: h.parMode ?? "AUTO",
            parByTee: { ...h.parByTee, member: memberPar },
          }),
        }; }) ?? DEFAULT_COURSE.holes,
      obstacles: sanitizeObstacles(rawCourse.obstacles, rawWidth, rawHeight),
      elevations: Array.isArray(rawCourse.elevations)
        ? rawCourse.elevations.map((value) => isFiniteNumber(value) ? value : 0)
        : [], // normalized to flat below
      buildings: sanitizeBuildings(
        rawCourse.buildings,
        rawCourse.width ?? DEFAULT_COURSE.width,
        rawCourse.height ?? DEFAULT_COURSE.height
      ),
      decorations: sanitizeDecorations(rawCourse.decorations, rawWidth, rawHeight),
      yardsPerTile: rawCourse.yardsPerTile ?? DEFAULT_COURSE.yardsPerTile,
      theme: normalizedTheme,
      biomeCompatibility: biomeCompatibility.metadata,
      surfaceIntent: normalizeSurfaceIntent(rawCourse.surfaceIntent, rawWidth, rawHeight, TERRAIN_VALUES),
      activePinRotation: oneOf<PinRotation>(rawCourse.activePinRotation, PIN_ROTATIONS, "A"),
      // Do not inherit DEFAULT_COURSE's starter routing when a valid legacy
      // course omitted M26 layout fields. Normalization must synthesize the
      // layout from that save's own holes, name, and green fee.
      layouts: Array.isArray(rawCourse.layouts) ? rawCourse.layouts : undefined,
      activeCourseId: typeof rawCourse.activeCourseId === "string" ? rawCourse.activeCourseId : undefined,
      property: migrated.migratedFrom != null && migrated.migratedFrom < 12 && !rawCourse.property
        ? starterPropertyCourse()
        : normalizePropertyCourse(rawCourse.property),
    };

    // Migrate if grid size differs, then guarantee a well-formed
    // elevations array (pre-elevation saves load flat — ZKU-143).
    const isLegacyStarterGrid = migrated.migratedFrom != null && rawWidth === 110 && rawHeight === 70;
    const migratedGrid = isLegacyStarterGrid
      ? migrateCourseGrid(loadedCourse, (parsed.world as unknown as World).runSeed)
      : { course: loadedCourse, offset: { x: 0, y: 0 } };
    let course = normalizeCourseLayouts(withNormalizedElevations(migratedGrid.course));
    course = {
      ...course,
      m51: normalizeM51CourseMobilityState(rawCourse.m51, course, (parsed.world as World).m51),
    };
    course = withNormalizedGreenContract(course);
    course = {
      ...course,
      surfaceCare: normalizeSurfaceCareState(rawCourse.surfaceCare, course, {
        maxAbsoluteDay: currentAbsoluteDay,
      }),
    };
    if (rawCourse.estate && !validateEstate(rawCourse.estate, rawWidth, rawHeight)) {
      return fail("INVALID_COURSE", "The saved estate, ownership, or natural-land baseline is malformed.");
    }
    if (!course.estate && migrated.migratedFrom != null && course.width === COURSE_WIDTH && course.height === COURSE_HEIGHT) {
      course = { ...course, estate: createEstate(course, (parsed.world as unknown as World).runSeed) };
    }
    for (const hole of course.holes) {
      if (validateHoleCourseSetup(course, hole).length > 0) {
        return fail("INVALID_COURSE", "The saved tee and pin setup is invalid.");
      }
    }

    const roundBiomeError = activeRoundBiomeError(rawWorld.playerPro);
    if (roundBiomeError) return fail("INVALID_WORLD", roundBiomeError);
    const handicapError = playerProHandicapError(
      rawWorld.playerPro,
      migrated.migratedFrom != null && migrated.migratedFrom < 28,
    );
    if (handicapError) return fail("INVALID_WORLD", handicapError);
    const challengeRuntimeError = persistedChallengeRuntimeError(rawWorld.playerPro);
    if (challengeRuntimeError) return fail("INVALID_WORLD", challengeRuntimeError);
    const rulesPlayerPro = migrated.migratedFrom === 19 || migrated.migratedFrom == null
      ? migratePlayerProActiveRoundSnapshotV20(rawWorld.playerPro, course).playerPro
      : rawWorld.playerPro;
    const rawPlayerPro = migratePlayerProActiveRoundGreenSnapshotV26(
      rulesPlayerPro,
      course,
    ).playerPro;
    const rawConstraints = rawWorld.constraints;
    const experience = normalizeExperienceAxes(rawWorld);
    const { difficulty: _legacyDifficulty, ...rawWorldWithoutDifficulty } = rawWorld;
    void _legacyDifficulty;
    const onboardingRunSeed = (typeof rawWorld.runSeed === "number" ? rawWorld.runSeed : DEFAULT_WORLD.runSeed) >>> 0;
    let world: World = {
      ...DEFAULT_WORLD,
      ...rawWorldWithoutDifficulty,
      objectives: sanitizeObjectives(rawWorld.objectives),
      mode: oneOf<PlayMode>(rawWorld.mode, ["sandbox", "challenge", "career"], "sandbox"),
      experienceProfile: oneOf<ExperienceProfile>(experience.experienceProfile, ["relaxed", "classic", "simulation"], "classic"),
      economicPressure: oneOf<EconomicPressure>(experience.economicPressure, ["friendly", "balanced", "tight"], "balanced"),
      ...(typeof rawWorld.scenarioId === "string" ? { scenarioId: rawWorld.scenarioId } : {}),
      ...(rawConstraints && typeof rawConstraints === "object" && !Array.isArray(rawConstraints)
          ? { constraints: {
              noLoans: rawConstraints.noLoans === true,
              ...(typeof rawConstraints.fixedGreenFee === "number"
                ? { fixedGreenFee: rawConstraints.fixedGreenFee }
                : {}),
              protectedTrees: rawConstraints.protectedTrees === true,
            } }
          : {}),
      tournaments: normalizeTournamentCalendar(rawWorld.tournaments, course),
      enterprise: normalizePropertyEnterprise(rawWorld.enterprise),
      playerPro: normalizePlayerPro(rawPlayerPro, {
        seed: rawWorld.runSeed,
        founderName: typeof rawWorld.founderName === "string" ? rawWorld.founderName : undefined,
      }),
      livingClub: normalizePeopleProfiles(
        normalizeLivingClub(rawWorld.livingClub),
        typeof rawWorld.runSeed === "number" ? rawWorld.runSeed : 1337,
      ),
      seasonal: normalizeSeasonalState(rawWorld.seasonal, {
        runSeed: typeof rawWorld.runSeed === "number" ? rawWorld.runSeed : 1337,
        theme: course.theme,
        week: typeof rawWorld.week === "number" ? rawWorld.week : 1,
        day: rawLiveDay,
        migrated: rawWorld.seasonal == null,
      }),
      campaign: normalizeCampaignRun(
        rawWorld.campaign,
        typeof rawWorld.scenarioId === "string" ? rawWorld.scenarioId : undefined,
        rawWorld.seasonal && typeof rawWorld.seasonal === "object" && typeof rawWorld.seasonal.charter === "string"
          ? rawWorld.seasonal.charter as import("../game/seasons/types").ClubCharter
          : undefined,
      ),
      paceOperations: normalizePaceOperationsState(rawWorld.paceOperations),
      m51: normalizeM51MobilityState(rawWorld.m51),
      onboardingRewards: normalizeOnboardingRewards(rawWorld.onboardingRewards, onboardingRunSeed),
    };
    if (migrated.migratedFrom != null && migrated.migratedFrom <= 18) {
      course = upgradeUntouchedLegacyLinksEstate(course, world);
    }
    const campaignAxesMigration = migrateLegacyCampaignAxes(world, rawWorld.campaign);
    world = campaignAxesMigration.world;
    world.staffRoster = normalizedStaff(world, course);
    world = reconcileSystemControlWorld(world);
    const history = Array.isArray(parsed.history) ? parsed.history as WeekResult[] : undefined;
    const records = normalizeRecords(parsed.records, history, world, course);
    const tutorial = normalizeTutorialProgress(parsed.tutorial);
    let live: LiveSimulationSnapshotV1 | undefined;
    if (parsed.live != null) {
      const translatedLive = attachLiveCourseModel(translateLiveSnapshot(parsed.live, migratedGrid.offset), course);
      const restored = restoreLiveSimulation(translatedLive);
      if (!restored) {
        return fail("INVALID_LIVE_STATE", "The saved live simulation state is malformed.");
      }
      const pendingReport = restored.weekReportPending;
      if (pendingReport && (world.week !== pendingReport.week + 1 || !history?.length
        || history.at(-1)?.profit !== world.lastWeekProfit)) {
        return fail("INVALID_LIVE_STATE", "The saved week report does not match the completed week.");
      }
      const trainingTime = restored.trainingTime;
      if (trainingTime) {
        const lastReport = history?.at(-1);
        const paidTraining = world.playerPro?.training.find(({ id }) => id === trainingTime.settlementId);
        if (world.week !== trainingTime.completedWeek + 1 || !lastReport || lastReport.profit !== world.lastWeekProfit
          || !paidTraining || paidTraining.week !== trainingTime.completedWeek || paidTraining.day !== 6
          || !Number.isFinite(paidTraining.minutes) || trainingTime.remainingSteps * FIXED_GAME_STEP_MINUTES > paidTraining.minutes
          || !world.playerPro?.settlementLedger.includes(trainingTime.settlementId)) {
          return fail("INVALID_LIVE_STATE", "The saved training time does not match its paid session and completed week.");
        }
      }
      const snapshot = translatedLive as LiveSimulationSnapshotV1;
      const liveExperience = normalizeExperienceAxes(snapshot.state);
      const { focusedShot: _unvalidatedFocus, followSelected: _unvalidatedFollow, ...baseSnapshot } = snapshot;
      const { difficulty: _legacyLiveDifficulty, ...liveState } = snapshot.state;
      void _legacyLiveDifficulty;
      live = {
        ...baseSnapshot,
        ...(restored.focusedShot && { focusedShot: restored.focusedShot }),
        ...(restored.followSelected != null && { followSelected: restored.followSelected }),
        ...(trainingTime && { trainingTime }),
        state: {
          ...liveState,
          economicPressure: campaignAxesMigration.migrated
            ? world.economicPressure ?? liveExperience.economicPressure
            : liveExperience.economicPressure,
        },
      };
    }
    return {
      ok: true,
      payload: { course, world, history, live, tutorial, records, camera: normalizeSavedCourseCamera(parsed.camera, migratedGrid.offset) },
      ...(migrated.migratedFrom == null ? {} : { migratedFrom: migrated.migratedFrom }),
    };
  } catch {
    return fail("INVALID_SHAPE", "The save data could not be safely read.");
  }
}

export function normalizeLoadedSave(input: unknown): SavePayload | null {
  const result = normalizeLoadedSaveResult(input);
  return result.ok ? result.payload : null;
}

export function parseSaveText(text: string): SaveLoadResult {
  try {
    return normalizeLoadedSaveResult(JSON.parse(text));
  } catch {
    return fail("INVALID_JSON", "The save file is not valid JSON.");
  }
}

export function loadGame(): SavePayload | null {
  const raw = localStorage.getItem(KEY);
  if (!raw) return null;
  const result = parseSaveText(raw);
  return result.ok ? result.payload : null;
}

export function resetSave() {
  localStorage.removeItem(KEY);
}

export function hasSavedGame() {
  return localStorage.getItem(KEY) != null;
}
