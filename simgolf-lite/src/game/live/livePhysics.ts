import { ballTerrainAt } from "../geometry/bunkerContact";
import { calculateShotStyleEffects, defaultShotStyle, isShotStyleId, shotStyleForTechnique, SHOT_STYLES } from "../rules/shotStyles";
import { dispersionClub, dispersionClubIdForLabel } from "../rules/dispersionRegistry";
import type { AuthoritativeFlightGeometryV1 } from "../rules/obstacleCollision";
import type { ShotLie } from "../rules/contracts";
import { createShotModelSnapshotV1, usesClubShotModel } from "../rules/shotModelSnapshot";
import { freezeProfileCalibration } from "../rules/profileCalibration";
import type { Course, Point, TeeSet, PinRotation, Terrain } from "../models/types";
import type { PlayerRoundCourseSnapshot } from "../models/playerProTypes";
import type { ControlledRoundSnapshotV2 } from "../rules/roundSnapshot";
import { createControlledRoundSnapshotV2, decodeControlledRoundSnapshotV2 } from "../rules/roundSnapshot";
import { classifyPenaltyAreaComponents } from "../rules/penaltyAreas";
import { resolveCourseSetup, getParSetting } from "../models/courseSetup";
import { isOwnedTile } from "../estate/estate";
import { resolvePlayableShot, type PlayerShotSelection } from "../playerPro/playerPro";
import { capabilitiesToPlayerSkills, stableGolferHandedness } from "./capabilities";
import type { GolferCapabilities, LiveShotOutcome, ShotIntent } from "./m47Types";
import { biomeCompatibilityMetadataFor, getBiomeDefinition } from "../models/biomes";
import { effectiveSurfaceTiles } from "../conditions/surfaceCare";
import { createGreenRoundSnapshot } from "../greens/greenSurface";
import { shotSlopeEvidenceFacts, shotSlopeExplanation } from "../models/shotSlopeEvidence";
import { createBivariateDispersionRoundSnapshotV1 } from "../rules/dispersionSnapshot";

function parFor(hole: Course["holes"][number]): number {
  const setting = getParSetting(hole, "member");
  return setting.mode === "MANUAL" ? setting.par : 4;
}

function deriveRulesSnapshot(course: Course, holes: PlayerRoundCourseSnapshot["holes"]): ControlledRoundSnapshotV2 | undefined {
  const cells = course.width * course.height;
  const inBounds = Array.from({ length: cells }, (_, index) => isOwnedTile(course, index % course.width, Math.floor(index / course.width)));
  const penaltyMask = inBounds.map((owned, index) => owned && (course.tiles[index] === "water" || course.tiles[index] === "wetland"));
  const base = createControlledRoundSnapshotV2({
    width: course.width,
    height: course.height,
    inBounds,
    penaltyMask,
    holeClassifications: holes.map((hole) => ({ holeId: hole.id, red: [], yellow: [] })),
  });
  if (!base.ok) return undefined;
  const decoded = decodeControlledRoundSnapshotV2(base.value);
  if (!decoded.ok) return undefined;
  // Each hole uses the same decoded map. Freezing these private arrays
  // lets the rules validator reuse its checked geometry for every route.
  for (const component of decoded.value.components) Object.freeze(component);
  Object.freeze(decoded.value.components);
  Object.freeze(decoded.value.inBounds);
  Object.freeze(decoded.value.penaltyComponents);
  const snapshot = Object.freeze({
    width: decoded.value.snapshot.width,
    height: decoded.value.snapshot.height,
    inBounds: decoded.value.inBounds,
    penaltyComponents: decoded.value.penaltyComponents,
    components: decoded.value.components,
  });
  const classifications = holes.map((hole) => classifyPenaltyAreaComponents({
    snapshot,
    holeId: hole.id,
    route: [hole.tee, ...hole.waypoints, hole.pin],
  }));
  if (classifications.some((result) => !result.ok)) return undefined;
  const frozen = createControlledRoundSnapshotV2({
    width: course.width,
    height: course.height,
    inBounds,
    penaltyMask,
    holeClassifications: classifications.map((result) => result.ok ? result.value : { holeId: "invalid", red: [], yellow: [] }),
  });
  if (!frozen.ok) return undefined;
  // Only lock the private map built for this round. Caller-supplied maps
  // and restored saves keep their normal validation and ownership.
  const rules = frozen.value;
  for (const hole of rules.holeClassifications) {
    Object.freeze(hole.red);
    Object.freeze(hole.yellow);
    Object.freeze(hole);
  }
  Object.freeze(rules.holeClassifications);
  return Object.freeze(rules);
}

export function liveCourseSnapshot(args: {
  course: Course;
  teeSet: TeeSet;
  pinRotation: PinRotation;
  weather?: PlayerRoundCourseSnapshot["weather"];
  drainageLevel?: number;
  rulesSnapshot?: ControlledRoundSnapshotV2;
  modernShotModel?: boolean;
  capabilities?: GolferCapabilities;
}): PlayerRoundCourseSnapshot {
  const holes = args.course.holes.map((hole, index) => {
    const setup = resolveCourseSetup(hole, args.teeSet, args.pinRotation);
    return {
      id: hole.id ?? `hole-${index + 1}`,
      name: hole.name ?? `Hole ${index + 1}`,
      par: parFor(hole),
      tee: setup.tee ?? hole.tee ?? { x: 0, y: 0 },
      pin: setup.pin ?? hole.green ?? { x: 0, y: 0 },
      waypoints: hole.waypoints?.map((point) => ({ ...point })) ?? [],
    };
  });
  const theme = getBiomeDefinition(args.course.theme).compatibility.saveKey;
  return {
    courseId: args.course.activeCourseId ?? "course-primary",
    courseName: args.course.name ?? "Live course",
    geometryVersion: undefined,
    theme,
    biomeCompatibility: biomeCompatibilityMetadataFor(theme),
    width: args.course.width,
    height: args.course.height,
    yardsPerTile: args.course.yardsPerTile,
    tiles: effectiveSurfaceTiles(args.course).slice(),
    elevations: args.course.elevations.slice(),
    obstacles: args.course.obstacles.map((obstacle) => ({ x: obstacle.x, y: obstacle.y, type: obstacle.type })),
    holes,
    greenSnapshot: createGreenRoundSnapshot(args.course),
    greenDrainageLevel: Math.max(0, Math.min(3, Math.round(args.drainageLevel ?? 0))),
    rulesSnapshot: args.rulesSnapshot ?? deriveRulesSnapshot(args.course, holes),
    dispersionSnapshot: createBivariateDispersionRoundSnapshotV1(),
    ...(args.modernShotModel && args.capabilities ? { shotModel: createShotModelSnapshotV1(),
      distanceProfile: freezeProfileCalibration(capabilitiesToPlayerSkills(args.capabilities)) } : {}),
    weather: args.weather,
  };
}

interface ResolveLiveShotInput {
  individualPlayback?: boolean;
  allowPublicGimme?: boolean;
  snapshot: PlayerRoundCourseSnapshot;
  capabilities: GolferCapabilities;
  holeId: string;
  shotNumber: number;
  from: Point;
  lie: string;
  intent: ShotIntent;
  seed: number;
}

export function resolveLiveShot(args: ResolveLiveShotInput): LiveShotOutcome {
  return resolveLiveShotInternal(args);
}

/** Resolve the same shot for a discarded strategy sample using its own seed. */
export function resolveLivePlanningShot(
  args: Omit<ResolveLiveShotInput, "individualPlayback">,
  cup: "simplified" | "individual" = "simplified",
  flight?: { geometry?: AuthoritativeFlightGeometryV1 },
) {
  // A short return can stop well outside the cup but inside the simplified
  // scoring radius. Use individual play for those discarded strikes only.
  return resolveLiveShotInternal({ ...args, individualPlayback: cup === "individual" }, flight ?? true);
}

function resolveLiveShotInternal(args: ResolveLiveShotInput, planningProbe?: true | { geometry?: AuthoritativeFlightGeometryV1 }): LiveShotOutcome {
  let selection: PlayerShotSelection = {
    club: args.intent.club,
    aim: args.intent.target,
    power: args.intent.power,
    technique: args.intent.technique,
    ...(args.intent.style !== undefined ? { style: args.intent.style } : {}),
    flightProfile: args.intent.flightProfile,
  };
  let compatibilityFallback: string | null = null;
  if (usesClubShotModel(args.snapshot.shotModel)) {
    const clubId = dispersionClubIdForLabel(selection.club);
    const club = clubId ? dispersionClub(clubId) : null;
    if (!club || !["normal", "draw", "fade", "punch", "flop", "backspin"].includes(selection.technique)) {
      throw new Error(`Invalid live shot selection: ${selection.club}/${selection.technique}.`);
    }
    if (selection.style !== undefined && !isShotStyleId(selection.style)) throw new Error("Invalid live shot style.");
    const requestedStyle = selection.style ?? shotStyleForTechnique(club.id, selection.technique);
    const definition = SHOT_STYLES.find((style) => style.id === requestedStyle)!;
    const input = { clubId: club.id, lie: args.lie as ShotLie, power: selection.power,
      recoverySkill: args.capabilities.recovery, shortGameSkill: args.capabilities.shortGame };
    let styled = calculateShotStyleEffects({ ...input, style: requestedStyle,
      ...(definition.flightProfile === null ? { flightProfile: selection.flightProfile } : {}) });
    if (!styled.ok && args.intent.style === undefined && (styled.blocker.code === "unsupported_technique"
      || (styled.blocker.code === "style_club_mismatch" && !club.allowedTechniques.includes(selection.technique)))) {
      const requested = `${selection.club}/${selection.technique}/${selection.flightProfile ?? "standard"}`;
      styled = calculateShotStyleEffects({ ...input, style: defaultShotStyle(club.id) });
      compatibilityFallback = `style-compatibility:requested=${requested};effective=${selection.club}/normal/${styled.ok ? styled.value.effectiveSelection.flightProfile : "unavailable"}`;
    }
    if (!styled.ok) throw new Error(`Unavailable live shot selection ${selection.club}/${selection.technique} from ${args.lie}: ${styled.blocker.code}.`);
    selection = { ...selection, style: styled.value.style,
      technique: styled.value.effectiveSelection.technique, flightProfile: styled.value.effectiveSelection.flightProfile };
  }
  const trace = resolvePlayableShot({
    individualPlayback: args.individualPlayback,
    allowPublicGimme: args.allowPublicGimme,
    planningProbe,
    snapshot: args.snapshot,
    holeId: args.holeId,
    shotNumber: args.shotNumber,
    from: args.from,
    lie: args.lie,
    skills: capabilitiesToPlayerSkills(args.capabilities),
    selection,
    handedness: stableGolferHandedness(args.capabilities.seed),
    dispersionConsistency: args.capabilities.consistency,
    seed: args.seed,
  });
  const facts = compatibilityFallback ? args.intent.facts.slice(0, 11) : args.intent.facts.slice();
  if (compatibilityFallback) facts.push({ code: "context", detail: compatibilityFallback });
  for (const fact of shotSlopeEvidenceFacts(trace.shotSlope)) {
    if (facts.length < 12 && !facts.some((candidate) => candidate.detail === fact.detail)) facts.push(fact);
  }
  if (trace.penaltyStrokes > 0 && facts.length < 12) facts.push({ code: "outcome", detail: `penalty:${trace.penaltyStrokes}` });
  if (facts.length < 12) facts.push({ code: "outcome", detail: `rest:${trace.lieAfter}` });
  if (trace.greenRollout && facts.length < 12) facts.push({ code: "outcome", detail: `green-pace:${trace.greenRollout.pace}:${trace.greenRollout.evidence.realizedSpeedFeet}` });
  if (trace.greenRollout && facts.length < 12) facts.push({ code: "outcome", detail: `green-break:${trace.greenRollout.breakTiles}` });
  // `resolvePlayableShot` is the shared flight/green-arrival authority. Carry
  // its immutable putting result through unchanged rather than resolving a
  // second caller-specific sequence.
  const greenPutting = trace.greenPutting;
  if (greenPutting && facts.length < 12) facts.push({ code: "outcome", detail: `auto-putts:${greenPutting.putts}` });
  return {
    version: 1,
    id: trace.id,
    holeId: trace.holeId,
    shotNumber: trace.shotNumber,
    intentId: args.intent.id,
    intent: args.intent.kind,
    club: trace.club,
    technique: trace.technique,
    ...(trace.shotStyle ? { shotStyle: trace.shotStyle } : {}),
    flightProfile: trace.flightProfile,
    from: { ...trace.from },
    aim: { ...trace.aim },
    landing: { ...trace.landing },
    rest: { ...trace.rest },
    lieBefore: trace.lieBefore,
    lieAfter: trace.lieAfter,
    carryYards: trace.carryYards,
    rollYards: trace.rollYards,
    penaltyStrokes: trace.penaltyStrokes,
    holed: trace.holed,
    seed: trace.seed,
    facts,
    ruling: trace.ruling,
    relief: trace.relief,
    finalPosition: trace.finalPosition,
    shotSlope: trace.shotSlope,
    slopeExplanation: shotSlopeExplanation(trace.shotSlope),
    greenRollout: trace.greenRollout,
    greenPutting,
    sharedOutcome: trace.sharedOutcome,
  };
}

/**
 * Deterministic live preview. Commit uses the exact same authority, so the
 * same frozen inputs and seed are byte-identical without applying slope twice.
 */
export const previewLiveShot = resolveLiveShot;

export function terrainAt(course: Course, point: Point): Terrain {
  return ballTerrainAt({
    width: course.width, height: course.height, tiles: effectiveSurfaceTiles(course),
    obstacles: course.obstacles,
  }, point) as Terrain;
}
