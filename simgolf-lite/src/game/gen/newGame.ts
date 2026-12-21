import type { Course, Point, World } from "../models/types";
import type { GameSetup } from "../models/setup";
import type { GoalDefinition } from "../models/objectives";
import { createObjectiveState } from "../models/objectives";
import { DEFAULT_COURSE, DEFAULT_WORLD } from "../models/defaults";
import { COURSE_WIDTH, COURSE_HEIGHT } from "../models/constants";
import { installStarterClubhouse } from "../models/buildings";
import { CHALLENGE_GOALS, CLUB_CHALLENGE_GOALS } from "../objectives/goals";
import { normalizeExperienceAxes, startingCapitalForAxes } from "../balance/experience";
import { generateNewGameLandscape } from "./generateWildLand";
import { createEstate } from "../estate/estate";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createDefaultPlayerPro } from "../playerPro/playerPro";
import { createSeasonalState } from "../seasons/seasons";
import { biomeCompatibilityMetadataFor } from "../models/biomes";
import { createSystemControlState, reconcileSystemControlWorld } from "../experience/systemControl";
import { installStarterArrival } from "../property/starterArrival";

/**
 * THE new-game path (ZKU-162): every fresh run — wizard, quick start, defeat
 * retry, save reset — builds its course/world here, deterministically from
 * the setup. Same seed + theme + experience axes ⇒ identical starting state.
 *
 * `goals` overrides the mode's default goal set (used by defeat-retry to
 * keep a run's exact goals, and by scenarios in ZKU-164).
 */
export function createNewGame(
  setup: GameSetup,
  goals?: GoalDefinition[] | null
): { course: Course; world: World } {
  const seed = setup.seed | 0;
  const { tiles, obstacles, elevations } = generateNewGameLandscape(
    COURSE_WIDTH,
    COURSE_HEIGHT,
    seed,
    [], // no reserved zones — holes aren't placed yet
    setup.theme,
    setup.starterWoodland === true,
    setup.woodlandVersion,
  );

  const course: Course = {
    ...DEFAULT_COURSE,
    name: setup.courseName.trim() || DEFAULT_COURSE.name,
    theme: setup.theme,
    biomeCompatibility: biomeCompatibilityMetadataFor(setup.theme),
    tiles,
    elevations,
    holes: Array.from({ length: 9 }, (_, i) => ({
      id: `hole-${i + 1}`,
      tee: null,
      green: null,
      parMode: "AUTO" as const,
      name: `Hole ${i + 1}`,
    })),
    obstacles,
    buildings: [],
    layouts: [{
      id: "course-primary",
      name: setup.courseName.trim() || DEFAULT_COURSE.name,
      draftHoleIds: Array.from({ length: 9 }, (_, i) => `hole-${i + 1}`),
      publishedHoleIds: Array.from({ length: 9 }, (_, i) => `hole-${i + 1}`),
      roundLength: 9,
      state: "open",
      greenFee: DEFAULT_COURSE.baseGreenFee,
    }],
    activeCourseId: "course-primary",
  };
  // Survey first so the complete footprint + engineering ring stay inside
  // the owned starter parcel. Starter installation does not change setup cash.
  course.estate = createEstate(course, seed);
  const installed = installStarterClubhouse(course);
  course.elevations = installed.elevations;
  course.buildings = installed.buildings;
  course.property = installStarterArrival({ ...course, elevations: installed.elevations, buildings: installed.buildings }).property;
  const clubhouseSpot = course.buildings.find((building) => building.type === "clubhouse");
  if (clubhouseSpot) {
    // Deterministic cultivated planting ring. It decorates the arrival area
    // without entering the 3x3 building footprint or semantic golf surfaces.
    const occupied = new Set(course.obstacles.map((obstacle) => `${obstacle.x},${obstacle.y}`));
    for (const asset of course.property?.assets ?? []) {
      for (let y = asset.y; y < asset.y + asset.height; y++) for (let x = asset.x; x < asset.x + asset.width; x++) occupied.add(`${x},${y}`);
      for (const point of asset.route?.points ?? []) occupied.add(`${point.x},${point.y}`);
      for (const point of asset.pedestrianRoute?.points ?? []) occupied.add(`${point.x},${point.y}`);
    }
    const candidates: Point[] = [];
    for (let dy = -6; dy <= 8; dy++) for (let dx = -6; dx <= 8; dx++) {
      const x = clubhouseSpot.x + dx;
      const y = clubhouseSpot.y + dy;
      const distance = Math.hypot(dx - 1, dy - 1);
      if (distance < 4 || distance > 7 || x < 0 || y < 0 || x >= course.width || y >= course.height) continue;
      const terrain = course.tiles[y * course.width + x];
      if ((terrain === "rough" || terrain === "deep_rough") && !occupied.has(`${x},${y}`)) candidates.push({ x, y });
    }
    candidates.sort((a, b) => {
      const ah = (Math.imul(a.x + 17, 73856093) ^ Math.imul(a.y + seed, 19349663)) >>> 0;
      const bh = (Math.imul(b.x + 17, 73856093) ^ Math.imul(b.y + seed, 19349663)) >>> 0;
      return ah - bh;
    });
    for (const [index, point] of candidates.slice(0, 10).entries()) {
      course.obstacles.push({ ...point, type: index % 4 === 0 ? "tree" : "bush" });
    }
  }
  const experience = normalizeExperienceAxes(setup);
  const club = setup.priceBook === "club-v1" && experience.economicPressure === "friendly" && setup.mode !== "career";
  const defaultGoals = club ? CLUB_CHALLENGE_GOALS : CHALLENGE_GOALS;
  const effectiveGoals =
    goals !== undefined ? goals : setup.mode === "challenge" ? defaultGoals : null;

  // Explicit sandbox override wins; otherwise the resolved pressure owns the
  // fresh-run amount. This is intentionally not derived from DEFAULT_WORLD:
  // blank-state defaults must never silently retune a new run.
  const startingCash =
    setup.mode === "sandbox" && setup.sandboxOverrides?.startingCash != null
      ? setup.sandboxOverrides.startingCash
      : startingCapitalForAxes({ ...experience, priceBook: club ? "club-v1" : "original" });

  const world: World = {
    ...DEFAULT_WORLD,
    cash: startingCash,
    ...(club ? { priceBook: "club-v1" as const } : {}),
    runSeed: seed,
    ...(setup.theme === "parkland" && setup.starterWoodland ? { starterWoodland: true, woodlandVersion: setup.woodlandVersion ?? 2 } : {}),
    distressWeeks: 0,
    isBankrupt: false,
    loans: [],
    lastBridgeLoanWeek: -999,
    lastWeekProfit: 0,
    mode: setup.mode,
    experienceProfile: experience.experienceProfile,
    economicPressure: experience.economicPressure,
    systemControl: createSystemControlState(experience.experienceProfile),
    objectives: effectiveGoals && effectiveGoals.length > 0 ? createObjectiveState(effectiveGoals) : null,
    playerPro: createDefaultPlayerPro({
      seed,
      name: setup.playerPro?.name ?? setup.founderName,
      appearance: setup.playerPro?.appearance,
      handedness: setup.playerPro?.handedness,
      background: setup.playerPro?.background,
    }),
    seasonal: createSeasonalState({ runSeed: seed, theme: setup.theme }),
  };
  if (setup.founderName?.trim()) world.founderName = setup.founderName.trim();

  return { course: normalizeCourseLayouts(course), world: reconcileSystemControlWorld(world) };
}
