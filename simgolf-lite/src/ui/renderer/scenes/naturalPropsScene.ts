import { nativePlantFloor } from "../../../game/render/nativePlantFloor";
import { crownDetails, importedCrownScale, nativeCrownScale, understoryFrame } from "./nativeFoliage";
import { drawLowFoliage } from "./lowFoliage";
import { indexGolferOcclusion } from "../../../game/render/golferOcclusion";
import { edgeTreeScale } from "../../../game/render/parklandSightlines";
import * as PIXI from "pixi.js";
import { BIOME_KEYS, getBiomeDefinition } from "../../../game/models/biomes";
import {
  plantDefinition,
  resolvedObstaclePlantId,
} from "../../../game/models/plantRegistry";
import type { Obstacle, Point, Terrain } from "../../../game/models/types";
import {
  isCultivatedNaturalProp,
  naturalPropScale,
  pickNaturalProp,
  shouldFadeTallProp,
  type NaturalPropFrame,
  type NaturalPropVariant,
} from "../../../game/render/naturalProps";
import { TILE_H, TILE_W } from "../../../game/render/iso";
import { frontCorner, placeObject } from "../../../game/render/objectPlacement";
import {
  seasonalPlantClimate,
  seasonalPlantPresentation,
  type SeasonalPlantPresentation,
} from "../../../game/render/seasonalPlants";
import {
  buildTreeHabitat,
  treeHabitatSource,
  type TreeHabitatPatch,
} from "../../../game/render/treeHabitat";
import {
  deriveHabitatComposition,
  HABITAT_COMPOSITION_CAPS,
  type HabitatCompositionPlacement,
} from "../../../game/render/habitatComposition";
import { deriveCourseSceneComposition } from "../../../game/render/courseSceneComposition";
import { parklandOutcrops, type MeadowAccent } from "../../../game/render/parklandOutcrops";
import { composeArrivalGarden } from "../../../game/render/firstFairwayGarden";
import { buildWoodlandFloor } from "../../../game/render/woodlandFloor";
import { treeFloorBeds } from "../../../game/geometry/treeFootprint";
import { fairwayTreeFloor } from "../../../game/render/fairwayTreeFloor";
import { drawFairwayTreeDetail, drawStoneContact } from "./fairwayTreeDetail";
import { reprojectWoodlandFloor, woodlandFloorMesh } from "./woodlandFloorMesh";
import { importedPlantArt, trunkAnchor } from "./plantingArt";
import { naturalFootLip } from "./propGround";
import { firstFairwayPropScale } from "./firstFairwayProps";
import { deriveGrovePresentation, groveBlossomTint, groveCrownTint, parklandGroveProp, woodlandSeason } from "../../../game/render/grovePresentation";
import { isWaterHazard } from "../../../game/models/terrainRules";
import { isoDepth, worldToIso } from "../../../game/render/iso";
import { getPropFrame, getTerrainDetailFrame } from "../../../render/atlas";
import type { ResolvedGraphicsQuality } from "../../../game/render/graphicsQuality";
import type { TerrainDetailFrame, TerrainDetailKind } from "../../../game/render/terrainDetails";
import type { RenderSnapshot } from "../RenderSnapshot";
import type { RenderSceneSystem } from "../SceneSystemHost";
import { deriveProjectedSceneComposition, type ReadProjectedSceneComposition } from "./projectedSceneComposition";

interface PropOpacity {
  readonly baseAlpha: number;
  lastGolferOcclusionMs: number | null;
}

interface NaturalPropSceneEntry extends PropOpacity {
  readonly sprite: PIXI.Sprite;
  readonly shadow: PIXI.Graphics;
  readonly habitat: PIXI.Graphics | null;
  readonly swayPhase: number | null;
  readonly sway: NaturalPropVariant["sway"];
  readonly tall: boolean;
  readonly fadeAlpha: number;
}

export interface NaturalPropsTickInput {
  readonly nowMs: number;
  readonly animationsEnabled: boolean;
  readonly treeSway: boolean;
  readonly focus: { readonly x: number; readonly y: number } | null;
  readonly golfers?: readonly { readonly x: number; readonly y: number; readonly shot?: "swing" | "putt" | null }[];
  readonly coversEdit?: (x: number, y: number, width: number, height: number) => boolean;
}

export interface NaturalPropsSceneSystem extends RenderSceneSystem {
  readonly id: "naturalProps";
  tick(input: NaturalPropsTickInput): ReturnType<typeof indexGolferOcclusion> | null;
  contentCount(): number;
  habitatDetailCount(): number;
  habitatMassDiagnostics(): readonly HabitatMassDiagnostics[];
  legacyHabitatCount(): number;
  fallbackTextureCount(): number;
  rebuildCount(): number;
}

export interface NaturalPropsSceneDependencies {
  readonly readComposition?: ReadProjectedSceneComposition;
  readonly getAtlasTexture?: typeof getPropFrame;
  readonly getHabitatAtlasTexture?: typeof getTerrainDetailFrame;
  readonly createFallbackTexture?: (
    type: Obstacle["type"],
    frame: NaturalPropFrame,
  ) => { readonly texture: PIXI.Texture; readonly owned: boolean };
  readonly createSprite?: (texture: PIXI.Texture) => PIXI.Sprite;
  readonly createGraphics?: () => PIXI.Graphics;
  readonly createContainer?: () => PIXI.Container;
}

const WET_SHORE_CAPS: Readonly<Record<ResolvedGraphicsQuality, number>> = {
  high: 42,
  medium: 22,
  low: 0,
};

type EcologyTier = "near" | "middle" | "far" | "shore";

interface WetShorePlacement {
  readonly id: string;
  readonly clusterId: string;
  readonly massId: string;
  readonly role: "wet_shore";
  readonly tier: "shore";
  readonly tileX: number;
  readonly tileY: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly frame: TerrainDetailFrame;
  readonly kind: Extract<TerrainDetailKind, "reeds" | "shore_stones">;
  readonly scale: number;
  readonly rank: number;
}

type EcologyPlacement = HabitatCompositionPlacement | WetShorePlacement;

interface EcologyPresentation {
  readonly scale: number;
  readonly alpha: number;
  readonly verticalOffset: number;
}

export interface HabitatMassMemberPlan {
  readonly id: string;
  readonly order: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly scale: number;
}

export interface HabitatMassDiagnostics {
  readonly massId: string;
  readonly memberCount: number;
  readonly retainedMemberCount: number;
  /** Two tonal lobes per accepted interior member make one readable bed. */
  readonly bedLobeCount: number;
  /** A mass owns its bed; no cell is allowed to create one independently. */
  readonly bedLayerCount: number;
  /** World-space member coverage, independent of camera rotation. */
  readonly bounds: Readonly<{ minX: number; minY: number; maxX: number; maxY: number }>;
  /** Stable back-to-front member identities, never projection depth. */
  readonly order: readonly string[];
}

interface HabitatMassPlan extends HabitatMassDiagnostics {
  readonly centroid: Readonly<{ x: number; y: number }>;
  readonly members: readonly (HabitatMassMemberPlan & { readonly detail: EcologyPlacement })[];
  readonly rank: number;
}

interface HabitatMassRuntime {
  readonly compositor: PIXI.Container;
  readonly sprites: readonly PIXI.Sprite[];
  readonly bed: PIXI.Graphics | null;
}

const TIER_PRESENTATION: Readonly<Record<EcologyTier, EcologyPresentation>> = {
  // Medium/High habitat members are deliberately close in visual weight: a
  // three-to-five cell mass should read as one bed at normal M19 zoom.
  near: { scale: 1.28, alpha: 0.98, verticalOffset: 0.31 },
  middle: { scale: 1.14, alpha: 0.94, verticalOffset: 0.29 },
  far: { scale: 1.0, alpha: 0.88, verticalOffset: 0.26 },
  shore: { scale: 0.88, alpha: 0.86, verticalOffset: 0.34 },
};

const ROLE_SCALE: Readonly<Record<EcologyPlacement["role"], number>> = {
  woodland_floor: 0.9,
  understory: 1,
  rough_mass: 1.12,
  rock_plant_cluster: 0.84,
  wet_shore: 1,
};

const HABITAT_MEMBER_JITTER = 0.16;
const HABITAT_CENTROID_PULL = 0.72;
const HABITAT_MAX_PULL = 0.16;
const HABITAT_BED_SCALE = 1.7;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Builds the sole presentation plan for each existing planner mass. The plan
 * only moves a member inside its accepted cell's existing +/- 0.16 jitter
 * envelope, then increases overlap through sprite scale. That keeps the
 * composition clear of every surface and obstacle excluded by the planner.
 */
export function deriveHabitatMassPlans(
  details: readonly EcologyPlacement[],
): readonly HabitatMassPlan[] {
  const byMass = new Map<string, EcologyPlacement[]>();
  for (const detail of details) {
    const members = byMass.get(detail.massId);
    if (members) members.push(detail);
    else byMass.set(detail.massId, [detail]);
  }
  return [...byMass.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([massId, source], rank) => {
    const centroid = {
      x: source.reduce((sum, detail) => sum + detail.worldX, 0) / source.length,
      y: source.reduce((sum, detail) => sum + detail.worldY, 0) / source.length,
    };
    // This ordering remains constant across rotations. It also makes the
    // silhouette read as a layered bed rather than a camera-sorted scatter.
    const ordered = source.slice().sort((left, right) =>
      left.worldY - right.worldY || left.worldX - right.worldX || left.id.localeCompare(right.id),
    );
    const members = ordered.map((detail, order) => {
      const pullX = clamp((centroid.x - detail.worldX) * HABITAT_CENTROID_PULL, -HABITAT_MAX_PULL, HABITAT_MAX_PULL);
      const pullY = clamp((centroid.y - detail.worldY) * HABITAT_CENTROID_PULL, -HABITAT_MAX_PULL, HABITAT_MAX_PULL);
      return {
        id: detail.id,
        order,
        tileX: detail.tileX,
        tileY: detail.tileY,
        // Do not permit the compositor to leave the member's accepted cell.
        worldX: clamp(detail.worldX + pullX, detail.tileX + 0.5 - HABITAT_MEMBER_JITTER, detail.tileX + 0.5 + HABITAT_MEMBER_JITTER),
        worldY: clamp(detail.worldY + pullY, detail.tileY + 0.5 - HABITAT_MEMBER_JITTER, detail.tileY + 0.5 + HABITAT_MEMBER_JITTER),
        // Reeds and shoreline stones keep their owned bank treatment; only
        // compact interior habitat receives the overlap that forms a bed.
        scale: detail.scale * (detail.role === "wet_shore" ? 1 : HABITAT_BED_SCALE),
        detail,
      };
    });
    const bounds = {
      minX: Math.min(...members.map((member) => member.worldX)),
      minY: Math.min(...members.map((member) => member.worldY)),
      maxX: Math.max(...members.map((member) => member.worldX)),
      maxY: Math.max(...members.map((member) => member.worldY)),
    };
    const interiorMembers = members.filter((member) => member.detail.role !== "wet_shore");
    return {
      massId,
      memberCount: source.length,
      retainedMemberCount: members.length,
      // This is deliberately derived from the existing member plan rather
      // than an ecology sampling pass. A two-tone lobe pair turns the
      // accepted cells into a single legible mass without creating a new
      // placement, collider, or planner count.
      bedLobeCount: interiorMembers.length * 2,
      bedLayerCount: interiorMembers.length > 0 ? 2 : 0,
      bounds,
      order: members.map((member) => member.id),
      centroid,
      members,
      rank,
    };
  });
}

/**
 * Draws a single world-space understorey bed inside its owning mass
 * compositor. Every lobe is anchored to an already accepted member, keeping
 * the visual treatment out of gameplay, terrain, and planner ownership.
 */
function drawHabitatMassBed(
  graphics: PIXI.Graphics,
  plan: HabitatMassPlan,
  snapshot: RenderSnapshot,
  anchor: Readonly<{ x: number; y: number }>,
): void {
  for (const member of plan.members) {
    if (member.detail.role === "wet_shore") continue;
    const position = worldToIso(
      member.worldX,
      member.worldY,
      snapshot.surfaceHeightAt(member.worldX, member.worldY),
      snapshot.rotation,
    );
    const presentation = ecologyPresentation(member.detail);
    const arid = snapshot.course.theme === "desert";
    const size = member.scale * presentation.scale;
    const x = position.x - anchor.x, y = position.y - anchor.y;
    const seed = ecologyHash(snapshot.worldSeed, member.tileX, member.tileY, 913);
    // The two low contact shadows follow the tuft, never an opaque tile pad.
    graphics.ellipse(x + 1, y, 5.6 * size, 1.85 * size);
    graphics.fill({ color: arid ? 0x553b26 : 0x27301a, alpha: .23 });
    graphics.ellipse(x - 1.5, y, 3.4 * size, 1.1 * size);
    graphics.fill({ color: arid ? 0x482815 : 0x192615, alpha: .31 });
    // A few short, wind-bent blades also keep Low's graphics-only beds legible.
    const count = snapshot.graphicsQuality === "low" ? 12 : 5;
    for (let i = 0; i < count; i++) {
      const h = mix32(seed + i), offset = (h % 23 - 11) * size * .53;
      const u = x + offset, v = y + ((h >>> 8) % 7 - 3) * .78;
      const reach = (1.2 + (h >>> 12) % 5) * size;
      graphics.moveTo(u,v);
      graphics.lineTo(u + offset * .22 + (arid ? 0 : 2), v - reach);
      graphics.stroke({ width: 1.25, color: arid ? (h & 1 ? 0xddb35e : 0x825429) : (h & 1 ? 0xb2a849 : 0x515c25), alpha: .84 });
    }
  }
}

function mix32(value: number): number {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}

function ecologyHash(seed: number, x: number, y: number, salt: number): number {
  return mix32(seed
    ^ Math.imul(x + 17, 0x45d9f3b)
    ^ Math.imul(y + 31, 0x119de1f3)
    ^ salt);
}

function wetShoreTileKey(x: number, y: number): string {
  return `${x},${y}`;
}

function wetShoreNeighbors(
  course: RenderSnapshot["course"],
  tiles: readonly Terrain[],
  x: number,
  y: number,
): readonly { readonly x: number; readonly y: number }[] {
  const points: { x: number; y: number }[] = [];
  for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= course.width || ny >= course.height) continue;
    if (isWaterHazard(tiles[ny * course.width + nx])) points.push({ x: nx, y: ny });
  }
  return points;
}

function isClearWetShoreTile(
  course: RenderSnapshot["course"],
  tiles: readonly Terrain[],
  x: number,
  y: number,
): boolean {
  const terrain = tiles[y * course.width + x];
  if (terrain !== "rough" && terrain !== "wetland") return false;
  if (wetShoreNeighbors(course, tiles, x, y).length === 0) return false;
  // The ecology scene may dress banks, never a maintained playing surface,
  // bunker, cart path, or the water/depth treatment itself.
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= course.width || ny >= course.height) continue;
    const neighbor = tiles[ny * course.width + nx];
    if (neighbor === "fairway" || neighbor === "green" || neighbor === "tee" || neighbor === "path" || neighbor === "sand" || neighbor === "waste_area") return false;
  }
  return true;
}

function wetShoreComponents(
  course: RenderSnapshot["course"],
  tiles: readonly Terrain[],
): readonly (readonly { readonly x: number; readonly y: number }[])[] {
  const candidates = new Map<string, { x: number; y: number }>();
  for (let y = 0; y < course.height; y++) for (let x = 0; x < course.width; x++) {
    if (isClearWetShoreTile(course, tiles, x, y)) candidates.set(wetShoreTileKey(x, y), { x, y });
  }
  const components: { x: number; y: number }[][] = [];
  while (candidates.size > 0) {
    const first = [...candidates.values()].sort((left, right) => left.y - right.y || left.x - right.x)[0];
    candidates.delete(wetShoreTileKey(first.x, first.y));
    const component = [first];
    for (let cursor = 0; cursor < component.length; cursor++) {
      const point = component[cursor];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const key = wetShoreTileKey(point.x + dx, point.y + dy);
        const neighbor = candidates.get(key);
        if (!neighbor) continue;
        candidates.delete(key);
        component.push(neighbor);
      }
    }
    if (component.length >= 2) components.push(component.sort((left, right) => left.y - right.y || left.x - right.x));
  }
  return components.sort((left, right) => left[0].y - right[0].y || left[0].x - right[0].x);
}

/**
 * Scene-owned wet-bank groups. They deliberately use reeds and shore stones
 * only: water bodies, shelves, banks, and contour relief remain depth-scene
 * responsibilities. The plan is world-space and never observes a camera.
 */
export function deriveWetShoreComposition(input: {
  readonly course: RenderSnapshot["course"];
  readonly tiles: readonly Terrain[];
  readonly worldSeed: number;
  readonly quality: ResolvedGraphicsQuality;
}): readonly WetShorePlacement[] {
  const cap = WET_SHORE_CAPS[input.quality];
  if (cap === 0 || input.course.theme !== "parkland" || input.tiles.length !== input.course.width * input.course.height) return [];
  const output: WetShorePlacement[] = [];
  for (const component of wetShoreComponents(input.course, input.tiles)) {
    const available = new Map(component.map((point) => [wetShoreTileKey(point.x, point.y), point]));
    const clusterLimit = Math.min(3, Math.max(1, Math.floor(component.length / 3)));
    for (let clusterIndex = 0; clusterIndex < clusterLimit && available.size > 0; clusterIndex++) {
      const anchor = [...available.values()].sort((left, right) => {
        const leftHash = ecologyHash(input.worldSeed, left.x, left.y, 0x6b41 + clusterIndex);
        const rightHash = ecologyHash(input.worldSeed, right.x, right.y, 0x6b41 + clusterIndex);
        return leftHash - rightHash || left.y - right.y || left.x - right.x;
      })[0];
      const clusterId = `wet-shore:${component[0].x},${component[0].y}:${clusterIndex}`;
      const massId = `${clusterId}:bank`;
      const members = [...available.values()].sort((left, right) => {
        const leftDistance = (left.x - anchor.x) ** 2 + (left.y - anchor.y) ** 2;
        const rightDistance = (right.x - anchor.x) ** 2 + (right.y - anchor.y) ** 2;
        const leftHash = ecologyHash(input.worldSeed, left.x, left.y, 0x2c17 + clusterIndex);
        const rightHash = ecologyHash(input.worldSeed, right.x, right.y, 0x2c17 + clusterIndex);
        return leftDistance - rightDistance || leftHash - rightHash || left.y - right.y || left.x - right.x;
      }).slice(0, Math.min(4, available.size));
      for (const [member, point] of members.entries()) {
        available.delete(wetShoreTileKey(point.x, point.y));
        const h = ecologyHash(input.worldSeed, point.x, point.y, 0x4d21 + member);
        const terrain = input.tiles[point.y * input.course.width + point.x];
        const kind = terrain === "wetland" || member % 3 !== 2 ? "reeds" : "shore_stones";
        const variant = input.quality === "medium" ? 0 : (h >>> 30) & 1;
        output.push({
          id: `${massId}:${member}`,
          clusterId,
          massId,
          role: "wet_shore",
          tier: "shore",
          tileX: point.x,
          tileY: point.y,
          worldX: point.x + 0.5 + (((h >>> 8) & 0xff) / 0xff - 0.5) * 0.36,
          worldY: point.y + 0.5 + (((h >>> 16) & 0xff) / 0xff - 0.5) * 0.3,
          frame: `parkland_${kind}_${variant}` as TerrainDetailFrame,
          kind,
          scale: 0.86 + ((h >>> 24) & 0x3f) / 0x3f * 0.24,
          rank: output.length,
        });
      }
    }
  }
  return output.slice(0, cap);
}

function ecologyPresentation(detail: EcologyPlacement): EcologyPresentation {
  const tier = TIER_PRESENTATION[detail.tier];
  return {
    scale: tier.scale * ROLE_SCALE[detail.role],
    alpha: tier.alpha,
    verticalOffset: tier.verticalOffset,
  };
}

function darken(color: number, factor: number): number {
  const r = Math.round(((color >> 16) & 0xff) * factor);
  const g = Math.round(((color >> 8) & 0xff) * factor);
  const b = Math.round((color & 0xff) * factor);
  return (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b);
}

function shade(color: number, factor: number): number {
  if (factor <= 1) return darken(color, factor);
  const mix = (channel: number) => Math.round(channel + (255 - channel) * (factor - 1));
  return (
    Math.min(255, mix((color >> 16) & 0xff)) << 16
    | Math.min(255, mix((color >> 8) & 0xff)) << 8
    | Math.min(255, mix(color & 0xff))
  );
}

/** Keeps procedural fallback ownership aligned with the registered biome catalog. */
export function naturalPropFallbackBiome(frame: string) {
  return BIOME_KEYS.find((key) => frame.startsWith(`${key}_`)) ?? null;
}

/** Synchronous, scene-owned fallback. Shared PIXI.Texture.WHITE is never owned. */
function createFallbackObstacleTexture(
  type: Obstacle["type"],
  frame: NaturalPropFrame,
): { texture: PIXI.Texture; owned: boolean } {
  const canvas = document.createElement("canvas");
  if (type !== "rock" && drawLowFoliage(canvas, frame)) return { texture: PIXI.Texture.from(canvas), owned: true };
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return { texture: PIXI.Texture.WHITE, owned: false };
  const biomeKey = naturalPropFallbackBiome(frame);
  if (!biomeKey) throw new Error(`[renderer] fallback frame has no registered biome owner: ${frame}`);
  const propTints = getBiomeDefinition(biomeKey).presentation.preview.propTints;
  const base = propTints[type];
  const css = (color: number) => `#${color.toString(16).padStart(6, "0")}`;
  const dark = css(darken(base, 0.72));
  const mid = css(base);
  const light = css(shade(base, 1.28));
  const trunk = css(darken(propTints.rock, 0.78));

  if (type === "tree") {
    context.fillStyle = trunk;
    context.fillRect(29, 31, 6, 33);
    context.strokeStyle = trunk;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(32, 43);
    context.lineTo(19, 24);
    context.moveTo(32, 39);
    context.lineTo(45, 20);
    context.stroke();
    const conifer = /pine|fir/.test(frame);
    if (conifer) {
      // Tiered, uneven branch tips keep a recognisable evergreen silhouette
      // at a distance. These marks are baked once per species, never per tick.
      for (const [top, baseY, reach] of [[3, 22, 9], [13, 35, 15], [25, 49, 23]] as const) {
        context.fillStyle = dark;
        context.beginPath();
        context.moveTo(31, top);
        context.lineTo(32 - reach * .65, baseY - 7);
        context.lineTo(34 - reach * .55, baseY - 7);
        context.lineTo(32 - reach, baseY - 1);
        context.lineTo(27, baseY + 1);
        context.lineTo(34, baseY - 1);
        context.lineTo(32 + reach, baseY);
        context.lineTo(30 + reach * .62, baseY - 8);
        context.lineTo(34 + reach * .65, baseY - 7);
        context.closePath();
        context.fill();
        context.fillStyle = mid;
        context.beginPath();
        context.moveTo(31, top + 3);
        context.lineTo(34 - reach * .8, baseY - 4);
        context.lineTo(31, baseY - 2);
        context.lineTo(35, baseY - 5);
        context.closePath();
        context.fill();
      }
    } else {
      // Small asymmetric lobes avoid the former four-circle icon while
      // leaving gaps for the forked trunk and retaining a quiet palette.
      for (const [x, y, radius, color] of [
        [16, 29, 10, dark], [43, 32, 12, dark], [30, 35, 12, dark],
        [45, 20, 10, mid], [32, 15, 13, mid], [18, 18, 10, mid],
        [11, 24, 6, mid], [28, 26, 11, mid],
        [22, 12, 6, light], [37, 12, 5, light], [15, 23, 5, light],
      ] as const) {
        context.fillStyle = color;
        context.beginPath();
        for (let tip = 0; tip < 14; tip++) {
          const angle = tip / 14 * Math.PI * 2;
          const reach = radius * (tip % 2 ? .81 : 1);
          const px = x + Math.cos(angle) * reach;
          const py = y + Math.sin(angle) * reach * .86;
          if (tip === 0) context.moveTo(px, py);
          else context.lineTo(px, py);
        }
        context.closePath();
        context.fill();
      }
    }
  } else if (type === "bush") {
    for (const [x, y, radius, color] of [
      [19, 43, 10, dark],
      [32, 39, 13, mid],
      [45, 43, 10, dark],
      [27, 34, 9, light],
      [39, 35, 8, light],
    ] as const) {
      context.fillStyle = color;
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fill();
    }
  } else {
    context.fillStyle = css(darken(propTints.rock, 0.82));
    context.beginPath();
    context.moveTo(13, 53);
    context.lineTo(18, 31);
    context.lineTo(31, 20);
    context.lineTo(47, 27);
    context.lineTo(53, 50);
    context.closePath();
    context.fill();
    context.fillStyle = css(shade(propTints.rock, 1.24));
    context.beginPath();
    context.moveTo(21, 42);
    context.lineTo(29, 27);
    context.lineTo(42, 31);
    context.lineTo(47, 43);
    context.closePath();
    context.fill();
  }

  return { texture: PIXI.Texture.from(canvas), owned: true };
}

function drawHabitat(graphics: PIXI.Graphics, patch: TreeHabitatPatch): void {
  const palettes = {
    pine_straw: [0x68472b, 0x875b31, 0xaa783f],
    leaf_litter: [0x6c4e32, 0x896039, 0xac804c],
    dry_soil: [0x876343, 0xa77a4f, 0xc29661],
  } as const;
  const tones = palettes[patch.kind];
  for (const lobe of patch.lobes) {
    graphics.ellipse(lobe.offsetX, lobe.offsetY, lobe.radiusX + 1.8, lobe.radiusY + 0.8);
    graphics.fill({ color: patch.kind === "dry_soil" ? 0x665039 : 0x3d542f, alpha: 0.16 });
    graphics.ellipse(lobe.offsetX, lobe.offsetY, lobe.radiusX, lobe.radiusY);
    graphics.fill({ color: tones[lobe.tone], alpha: 0.23 });
  }
  for (const root of patch.roots) {
    graphics.moveTo(0, 0);
    graphics.lineTo(Math.cos(root.angle) * root.length, Math.sin(root.angle) * root.length * 0.4);
    graphics.stroke({
      width: root.width,
      color: patch.kind === "dry_soil" ? 0x60462f : 0x4d3929,
      alpha: 0.4,
      cap: "round",
    });
  }
  for (const detail of patch.details) {
    if (patch.kind === "pine_straw") {
      const length = detail.size * 2.7;
      graphics.moveTo(
        detail.x - Math.cos(detail.angle) * length / 2,
        detail.y - Math.sin(detail.angle) * length * 0.22,
      );
      graphics.lineTo(
        detail.x + Math.cos(detail.angle) * length / 2,
        detail.y + Math.sin(detail.angle) * length * 0.22,
      );
      graphics.stroke({
        width: Math.max(0.65, detail.size * 0.55),
        color: tones[detail.tone],
        alpha: 0.72,
        cap: "round",
      });
    } else if (patch.kind === "leaf_litter") {
      graphics.ellipse(detail.x, detail.y, detail.size * 1.35, detail.size * 0.62);
      graphics.fill({ color: tones[detail.tone], alpha: 0.74 });
    } else {
      graphics.circle(detail.x, detail.y, detail.size * 0.72);
      graphics.fill({ color: tones[detail.tone], alpha: 0.7 });
    }
  }
}

/** Owns every natural-obstacle display object and only renderer-created textures. */
export function createNaturalPropsSceneSystem(
  objects: PIXI.Container,
  terrainDecals: PIXI.Container,
  onContentCount: (count: number) => void = () => {},
  dependencies: NaturalPropsSceneDependencies = {},
): NaturalPropsSceneSystem {
  const readComposition = dependencies.readComposition
    ?? ((snapshot) => deriveProjectedSceneComposition(snapshot, deriveCourseSceneComposition));
  const getAtlasTexture = dependencies.getAtlasTexture ?? getPropFrame;
  const getHabitatAtlasTexture = dependencies.getHabitatAtlasTexture ?? getTerrainDetailFrame;
  const createFallbackTexture = dependencies.createFallbackTexture ?? createFallbackObstacleTexture;
  const createSprite = dependencies.createSprite ?? ((texture) => new PIXI.Sprite(texture));
  const createGraphics = dependencies.createGraphics ?? (() => new PIXI.Graphics());
  const createContainer = dependencies.createContainer ?? (() => new PIXI.Container());
  const entries = new Map<string, NaturalPropSceneEntry>();
  const habitatDetails: PIXI.Sprite[] = [];
  const groveAccents = new Map<PIXI.Sprite, PropOpacity>();
  const fallingLeaves: { leaf: PIXI.Graphics; parent: PIXI.Sprite; phase: number; drift: number }[] = [];
  let gardenShadows: PIXI.Graphics | null = null;
  let woodland: PIXI.Mesh | null = null;
  let treeFloor: PIXI.Mesh | null = null;
  let nativeFloor: {
    inputs: readonly unknown[];
    floor: ReturnType<typeof nativePlantFloor>;
    mesh: PIXI.Mesh | null;
  } | null = null;
  let blossoms: PIXI.Texture | null = null;
  const habitatMasses: HabitatMassRuntime[] = [];
  let habitatMassDiagnostics: readonly HabitatMassDiagnostics[] = [];
  const foliage = crownDetails();
  let foliageScope: string | undefined;
  const fallbackTextures = new Map<string, { texture: PIXI.Texture; owned: boolean }>();
  let rebuilds = 0;
  let occlusionProjection: Pick<RenderSnapshot, "rotation" | "surfaceHeightAt" | "reducedMotion"> | null = null;

  function releaseFloorMesh(mesh: PIXI.Mesh) {
    mesh.parent?.removeChild(mesh);
    const geometry = mesh.geometry;
    mesh.destroy({ texture: true, textureSource: true });
    geometry.destroy(true);
  }

  function releaseNativeFloor() {
    if (nativeFloor?.mesh) releaseFloorMesh(nativeFloor.mesh);
    nativeFloor = null;
  }

  const clear = () => {
    occlusionProjection = null;
    for (const entry of entries.values()) {
      entry.sprite.parent?.removeChild(entry.sprite);
      entry.sprite.destroy();
      entry.shadow.parent?.removeChild(entry.shadow);
      entry.shadow.destroy();
      entry.habitat?.parent?.removeChild(entry.habitat);
      entry.habitat?.destroy();
    }
    entries.clear();
    for (const { leaf } of fallingLeaves) {
      leaf.parent?.removeChild(leaf);
      leaf.destroy();
    }
    fallingLeaves.length = 0;
    for (const sprite of groveAccents.keys()) {
      sprite.parent?.removeChild(sprite);
      sprite.destroy();
    }
    groveAccents.clear();
    blossoms?.destroy(false);
    blossoms = null;
    gardenShadows?.parent?.removeChild(gardenShadows);
    gardenShadows?.destroy();
    gardenShadows = null;
    if (woodland) releaseFloorMesh(woodland);
    if (treeFloor) releaseFloorMesh(treeFloor);
    const nativeMesh = nativeFloor?.mesh;
    if (nativeMesh) nativeMesh.parent?.removeChild(nativeMesh);
    woodland = treeFloor = null;
    for (const sprite of habitatDetails) {
      sprite.parent?.removeChild(sprite);
      sprite.destroy();
    }
    habitatDetails.length = 0;
    for (const mass of habitatMasses) {
      mass.bed?.parent?.removeChild(mass.bed);
      mass.bed?.destroy();
      mass.compositor.parent?.removeChild(mass.compositor);
      mass.compositor.destroy({ children: false });
    }
    habitatMasses.length = 0;
    habitatMassDiagnostics = [];
    for (const fallback of fallbackTextures.values()) {
      if (fallback.owned) fallback.texture.destroy(true);
    }
    fallbackTextures.clear();
    onContentCount(0);
  };

  const render = (snapshot: RenderSnapshot) => {
    rebuilds++;
    clear();
    occlusionProjection = { rotation: snapshot.rotation, surfaceHeightAt: snapshot.surfaceHeightAt, reducedMotion: snapshot.reducedMotion };
    const course = snapshot.course;
    const nativeQuality = snapshot.showObstacles && (course.theme === "links" || course.theme === "desert")
      && snapshot.graphicsQuality !== "low" ? snapshot.graphicsQuality : null;
    if (!nativeQuality) releaseNativeFloor();
    const firstFairway = snapshot.firstFairway && course.theme === "parkland";
    const seasonalClimate = seasonalPlantClimate(snapshot.seasonalVisualState);
    const dormant = seasonalClimate?.season === "winter" || seasonalClimate?.weatherKind === "drought";
    const nextFoliageScope = snapshot.showObstacles && !dormant && nativeQuality
      ? `${course.theme}/${nativeQuality}/${snapshot.atlasRevision}` : undefined;
    if (nextFoliageScope !== foliageScope) {
      foliage.clear();
      foliageScope = nextFoliageScope;
    }
    if (!snapshot.showObstacles) return;
    const season = course.theme === "parkland" ? woodlandSeason(seasonalClimate) : undefined;
    if (nativeQuality) {
      // The UVs and raster are in world space. Reproject only positions when
      // the same floor is rebuilt for a new view or grade.
      const inputs = [course.theme, course.width, course.height, nativeQuality,
        snapshot.effectiveTiles, snapshot.obstacles, course.buildings, course.decorations, course.property?.assets];
      if (!nativeFloor || inputs.some((input, index) => input !== nativeFloor?.inputs[index])) {
        releaseNativeFloor();
        const floor = nativePlantFloor(course, snapshot.effectiveTiles, snapshot.obstacles, nativeQuality);
        nativeFloor = { inputs, floor, mesh: floor ? woodlandFloorMesh(floor, snapshot, "native-plant-floor", 2) : null };
      } else if (nativeFloor.floor && nativeFloor.mesh) {
        reprojectWoodlandFloor(nativeFloor.mesh, nativeFloor.floor, snapshot, 2);
      }
      if (nativeFloor.mesh) terrainDecals.addChild(nativeFloor.mesh);
    }
    const terrainNearWater = (x: number, y: number, radius = 2) => {
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        const tx = x + dx;
        const ty = y + dy;
        if (tx < 0 || ty < 0 || tx >= course.width || ty >= course.height) continue;
        if (isWaterHazard(snapshot.effectiveTiles[ty * course.width + tx])) return true;
      }
      return false;
    };
    const ground = { width: course.width, height: course.height, tiles: snapshot.effectiveTiles, obstacles: snapshot.obstacles };
    const floorBeds = treeFloorBeds(ground);
    const floor = fairwayTreeFloor(ground, floorBeds, snapshot.graphicsQuality);
    if (floor) {
      treeFloor = woodlandFloorMesh(floor, snapshot, "fairway-tree-floor", 2);
    }
    const prepared = snapshot.obstacles.map((obstacle) => {
      const index = obstacle.y * course.width + obstacle.x;
      const bed = floorBeds.get(index);
      const context = {
        theme: course.theme,
        runSeed: snapshot.worldSeed,
        obstacle,
        terrain: snapshot.effectiveTiles[index] ?? "rough" as Terrain,
        elevation: course.elevations[index] ?? 0,
        nearWater: terrainNearWater(obstacle.x, obstacle.y),
        cultivated: isCultivatedNaturalProp(obstacle, course.buildings ?? []),
      };
      const selected = firstFairway ? parklandGroveProp(context) : pickNaturalProp(context);
      const semanticPlantId = obstacle.origin === "player"
        ? resolvedObstaclePlantId(course.theme, obstacle)
        : undefined;
      const semanticPlant = semanticPlantId ? plantDefinition(semanticPlantId) : undefined;
      const seasonal: SeasonalPlantPresentation | null = selected.variant.plantForm === "non-plant"
        ? null
        : seasonalPlantPresentation({
          identity: semanticPlantId ?? selected.variant.frame,
          profile: semanticPlant?.seasonalProfile ?? selected.variant.seasonalProfile,
          form: semanticPlant
            ? (obstacle.type === "tree" ? "canopy" : "shrub")
            : selected.variant.plantForm,
          x: obstacle.x,
          y: obstacle.y,
          cultivated: context.cultivated,
          elevation: context.elevation,
          nearWater: context.nearWater,
          ecologicalFit: semanticPlant?.ecologicalFit[getBiomeDefinition(course.theme).key] ?? "native",
          climate: seasonalClimate,
        });
      const illustration = importedPlantArt(course.theme, obstacle);
      return {
        obstacle,
        illustration,
        selected: illustration
          ? { variant: illustration, scale: naturalPropScale(illustration, snapshot.worldSeed, obstacle) }
          : selected,
        seasonal,
        evergreen: (semanticPlant?.seasonalProfile ?? illustration?.seasonalProfile ?? selected.variant.seasonalProfile) === "evergreen",
        // First Fairway uses canopy scale for shadows and its own woodland floor.
        bed,
        habitat: firstFairway || bed ? null : treeHabitatSource(selected.variant.frame, obstacle, snapshot.worldSeed),
      };
    });
    let meadow: MeadowAccent[] = [];
    let grove: ReturnType<typeof deriveGrovePresentation> | null = null;
    if (course.theme === "parkland" && snapshot.graphicsQuality !== "low") {
      const plan = readComposition(snapshot);
      const display = {
        ...course, obstacles: [...snapshot.obstacles],
        tiles: course.tiles !== snapshot.effectiveTiles ? [...snapshot.effectiveTiles] : course.tiles,
      };
      grove = deriveGrovePresentation(display, plan);
      if (firstFairway) {
        grove = composeArrivalGarden(display, plan, grove, WET_SHORE_CAPS[snapshot.graphicsQuality]);
      }
      meadow = parklandOutcrops(display, plan, grove.accents, snapshot.graphicsQuality, [snapshot.draftTee, snapshot.draftGreen]);
      // Use the trees actually selected for this scene. An unlabelled
      // starter tree can be a conifer even without an authored plant id.
      const crowns = new Map<number, boolean>();
      for (const { obstacle, evergreen } of prepared) if (obstacle.type === "tree") {
        crowns.set(obstacle.y * course.width + obstacle.x, evergreen);
      }
      const floor = buildWoodlandFloor(display, plan, snapshot.graphicsQuality, season, meadow, crowns);
      if (floor) {
        woodland = woodlandFloorMesh(floor, snapshot);
        terrainDecals.addChild(woodland);
      }
    }
    if (treeFloor) terrainDecals.addChild(treeFloor);
    const habitatBudget = snapshot.graphicsQuality === "high"
      ? 110
      : snapshot.graphicsQuality === "medium" ? 70 : 30;
    const habitatKeys = new Set(prepared
      .filter((entry) => entry.habitat)
      .sort((a, b) => a.habitat!.rank - b.habitat!.rank)
      .slice(0, habitatBudget)
      .map((entry) => `${entry.obstacle.x},${entry.obstacle.y}`));

    // The verified habitatField scene exclusively owns Parkland habitat.
    // Preserve this legacy composition path only for other themes.
    const legacyHabitatEnabled = course.theme !== "parkland";
    const compositionQuality = snapshot.graphicsQuality === "low" ? "medium" : snapshot.graphicsQuality;
    const composition = legacyHabitatEnabled ? deriveHabitatComposition({
      course,
      tiles: snapshot.effectiveTiles,
      obstacles: snapshot.obstacles,
      worldSeed: snapshot.worldSeed,
      quality: compositionQuality,
    }) : [];
    const wetShore = legacyHabitatEnabled ? deriveWetShoreComposition({
      course,
      tiles: snapshot.effectiveTiles,
      worldSeed: snapshot.worldSeed,
      quality: snapshot.graphicsQuality,
    }) : [];
    // Keep membership and diagnostics in world order. The visible tufts
    // sort inside their parent so the downhill edge can face the camera.
    const ecology = [...composition, ...wetShore.map((detail) => ({
      ...detail,
      rank: composition.length + detail.rank,
    }))];
    const massPlans = deriveHabitatMassPlans(ecology);
    const renderedDiagnostics: HabitatMassDiagnostics[] = [];
    for (const plan of massPlans) {
      const anchor = worldToIso(
        plan.centroid.x,
        plan.centroid.y,
        snapshot.surfaceHeightAt(plan.centroid.x, plan.centroid.y),
        snapshot.rotation,
      );
      // One container is the only habitat compositor for this mass. Members
      // are positioned relative to the world-space centroid, never emitted as
      // a second, independent terrain-decal scatter.
      const compositor = createContainer();
      compositor.label = `habitat-mass:${plan.massId}`;
      compositor.eventMode = "none";
      compositor.position.set(anchor.x, anchor.y);
      compositor.zIndex = plan.rank;
      compositor.sortableChildren = true;
      terrainDecals.addChild(compositor);
      const bed = plan.bedLobeCount > 0 ? createGraphics() : null;
      if (bed) {
        bed.label = `habitat-mass-bed:${plan.massId}`;
        bed.eventMode = "none";
        bed.zIndex = -1;
        drawHabitatMassBed(bed, plan, snapshot, anchor);
        compositor.addChild(bed);
      }
      const sprites: PIXI.Sprite[] = [];
      for (const member of plan.members) {
        // The overview contract is graphics-only. Its retained mass bed is
        // intentionally not an additional low-LOD sprite scatter.
        if (snapshot.graphicsQuality === "low") continue;
        const detail = member.detail;
        const seed = ecologyHash(snapshot.worldSeed, member.tileX, member.tileY, 913);
        const frame = detail.role === "wet_shore" ? undefined
          : understoryFrame(course.theme, detail.role, ecologyHash(snapshot.worldSeed, Math.floor(plan.centroid.x), Math.floor(plan.centroid.y), 7), seed);
        const texture = frame ? getAtlasTexture(course.theme, snapshot.graphicsQuality, frame)
          : getHabitatAtlasTexture(course.theme, snapshot.graphicsQuality, detail.frame);
        if (!texture) continue;
        const presentation = ecologyPresentation(detail);
        const position = worldToIso(
          member.worldX,
          member.worldY,
          snapshot.surfaceHeightAt(member.worldX, member.worldY),
          snapshot.rotation,
        );
        const sprite = createSprite(frame ? foliage.get(frame, texture, dormant) : texture);
        sprite.label = `habitat-composition:${detail.id}`;
        sprite.eventMode = "none";
        sprite.anchor.set(0.5, 1);
        sprite.position.set(
          position.x - anchor.x,
          position.y - anchor.y + (frame ? 2 : TILE_H * presentation.verticalOffset),
        );
        const size = frame ? Math.min(35, (11 + seed % 6) * member.scale * presentation.scale) / texture.width
          : member.scale * presentation.scale;
        sprite.scale.set(frame && (seed & 8) ? -size : size, size);
        sprite.alpha = presentation.alpha;
        sprite.zIndex = frame ? position.y : member.order;
        compositor.addChild(sprite);
        sprites.push(sprite);
        habitatDetails.push(sprite);
      }
      compositor.sortChildren();
      habitatMasses.push({ compositor, sprites, bed });
      renderedDiagnostics.push({
        massId: plan.massId,
        memberCount: plan.memberCount,
        retainedMemberCount: sprites.length,
        bedLobeCount: plan.bedLobeCount,
        bedLayerCount: plan.bedLayerCount,
        bounds: plan.bounds,
        order: plan.order,
      });
    }
    habitatMassDiagnostics = renderedDiagnostics;

    for (const { obstacle, illustration, selected, seasonal, habitat, bed } of prepared) {
      const key = `${obstacle.x},${obstacle.y}`;
      if (entries.has(key)) continue;
      const selectedHabitat = habitatKeys.has(key) ? habitat : null;
      const fallbackKey = `${obstacle.type}:${selected.variant.frame}`;
      const low = snapshot.graphicsQuality === "low";
      const frame = selected.variant.frame;
      const atlasTexture = illustration ? null
        : getAtlasTexture(course.theme, snapshot.graphicsQuality, frame) ?? (low && obstacle.type === "tree"
        // Auto can shed terrain detail without replacing the forest with
        // icons. Lookup only: reuse shared resident art, never load a higher
        // tier or take ownership of its texture from this scene.
          ? getAtlasTexture(course.theme, "medium", frame) ?? getAtlasTexture(course.theme, "high", frame)
          : null);
      let texture = atlasTexture && !low ? foliage.get(frame, atlasTexture, dormant) : atlasTexture;
      if (!texture) {
        let fallback = fallbackTextures.get(fallbackKey);
        if (!fallback) {
          fallback = createFallbackTexture(obstacle.type, selected.variant.frame);
          fallbackTextures.set(fallbackKey, fallback);
        }
        texture = fallback.texture;
      }
      const footprint = { x: obstacle.x, y: obstacle.y, w: 1, d: 1 };
      // The front corner can sit on the next bank or a different grade.
      // Keep a placed root at the same centre as its preview on every turn.
      const lie = snapshot.effectiveTiles[obstacle.y * course.width + obstacle.x];
      const placed = obstacle.origin === "player";
      const stone = obstacle.type === "rock" && (lie === "fairway" || placed
        && (lie === "rough" || lie === "deep_rough" || lie === "waste_area" || lie === "sand"));
      // Old saves may omit origin. Keep their feet and shadows together
      // without changing which props are treated as player-owned.
      const nativePlant = legacyHabitatEnabled && obstacle.type !== "rock";
      const centeredRoot = nativePlant || obstacle.origin !== "natural" || !!bed || stone
        || (firstFairway && obstacle.type === "tree" && terrainNearWater(obstacle.x, obstacle.y, 1));
      const anchor = centeredRoot ? { x: obstacle.x + .5, y: obstacle.y + .5 } : frontCorner(footprint, snapshot.rotation);
      const z = snapshot.surfaceHeightAt(anchor.x, anchor.y);
      const placement = placeObject(footprint, z, snapshot.rotation);
      if (centeredRoot) placement.position = worldToIso(anchor.x, anchor.y, z, snapshot.rotation);
      const sprite = createSprite(texture);
      if (firstFairway) sprite.eventMode = "none";
      sprite.label = `structure-prop:natural:${key}`;
      const root = centeredRoot ? trunkAnchor(selected.variant.frame) ?? selected.variant.anchor : selected.variant.anchor;
      sprite.anchor.set(root[0], root[1]);
      sprite.position.set(placement.position.x, placement.position.y);
      const scale = firstFairway && obstacle.origin === "player"
        ? firstFairwayPropScale(obstacle.type)
        : grove?.trees.get(key) ?? (firstFairway ? firstFairwayPropScale(obstacle.type) : 1);
      const visibleScale = illustration ? importedCrownScale(illustration)
        : firstFairway ? edgeTreeScale(obstacle, scale, snapshot.effectiveTiles, course.width)
        : scale * nativeCrownScale(selected.variant.frame);
      // Wind exposure varies tree heights within a grove. Use the planting
      // coordinates so changing the camera or editing a neighbour is stable.
      const form = ecologyHash(snapshot.worldSeed, obstacle.x, obstacle.y, 591);
      const wild = !illustration && nativePlant && obstacle.origin !== "player";
      const growth = wild && obstacle.type === "tree" ? .72 + (form % 36) / 100 : 1;
      const size = TILE_W * 0.72 * selected.scale * visibleScale * growth;
      // A small rounded rock or shrub meets the ground behind its front lip.
      if (centeredRoot && obstacle.type !== "tree") sprite.position.y += naturalFootLip(size);
      sprite.width = size * (seasonal?.scaleX ?? 1);
      sprite.height = (size * texture.height) / texture.width * (seasonal?.scaleY ?? 1);
      if (wild && (form & 2) && (course.theme === "desert" || selected.variant.plantForm !== "ground-cover" && obstacle.type === "bush")) {
        sprite.scale.x *= -1;
      }
      const authoredParkland = course.theme === "parkland" && obstacle.origin === "player";
      sprite.tint = firstFairway || authoredParkland
        ? groveCrownTint(obstacle, selected.variant.frame, seasonal?.tint ?? 0xffffff, season)
        : seasonal?.tint ?? 0xffffff;
      sprite.alpha = seasonal?.alpha ?? 1;
      sprite.zIndex = placement.zIndex;
      objects.addChild(sprite);

      // Parkland habitat presentation is exclusively owned by habitatField.
      // Keep selectedHabitat for the accepted obstacle-shadow treatment, but
      // do not emit the former per-tree ground pad.
      const habitatGraphic = legacyHabitatEnabled && selectedHabitat && (lie === "rough" || lie === "deep_rough") ? createGraphics() : null;
      if (habitatGraphic && selectedHabitat) {
        drawHabitat(habitatGraphic, buildTreeHabitat(selectedHabitat, selected.scale));
        habitatGraphic.position.set(placement.position.x, placement.position.y - (centeredRoot ? 0 : TILE_H / 2 - 1));
        terrainDecals.addChild(habitatGraphic);
      }
      const shadow = createGraphics();
      // Ground the visible foot of the sprite. The previous dim, tile-centered
      // mark floats a half tile above a bottom-anchored trunk or shrub.
      const habitatShadowScale = illustration || firstFairway || nativePlant ? visibleScale : selectedHabitat ? 0.68 : 1;
      // Keep the offset canopy shadow inside the clipped root area on the cut.
      const shadowScale = Math.min(bed ? 1.25 : Infinity,
        growth * selected.scale * habitatShadowScale * (seasonal?.shadowScale ?? 1));
      shadow.ellipse(
        selected.variant.shadow.offsetX,
        selected.variant.shadow.offsetY,
        selected.variant.shadow.radiusX * shadowScale,
        selected.variant.shadow.radiusY * shadowScale,
      );
      shadow.fill({
        color: firstFairway ? 0x18251b : 0x000000,
        alpha: selected.variant.shadow.alpha * (firstFairway ? 1.16 : selectedHabitat ? 0.46 : 1),
      });
      if ((firstFairway || placed || nativePlant) && !bed && !stone && snapshot.graphicsQuality !== "low") {
        shadow.ellipse(0, 0, size * 0.14, Math.max(2, size * 0.05));
        shadow.fill({ color: 0x17241b, alpha: 0.34 });
      }
      // World-relative clusters stay on rough ground even when a path
      // cuts across the crown’s shadow, or the camera turns.
      const inset = firstFairway && obstacle.type === "tree" && !bed ? size / 32 : 0;
      const groundY = placement.position.y - (centeredRoot ? inset : firstFairway ? size / 32 : TILE_H / 2 - 1);
      if (authoredParkland && season && snapshot.graphicsQuality !== "low"
        && (lie === "rough" || lie === "deep_rough") && obstacle.type === "tree"
        && (obstacle.plantId === "parkland-oak" || obstacle.plantId === "parkland-white-pine")) {
        const needles = obstacle.plantId === "parkland-white-pine";
        const fall = Math.max(season.turning * .66, seasonal?.leafFallAccent ?? 0, season.dormant * .38);
        const count = Math.round(needles ? 3 * fall : 19 * fall);
        const phase = (obstacle.x * 47 + obstacle.y * 23) % 73;
        for (let k = 0; k < count; k++) {
          const angle = phase + k * 2.4;
          const reach = .22 + .49 * ((phase + k * 7) % 13) / 12;
          const x = obstacle.x + .5 + reach * Math.cos(angle);
          const y = obstacle.y + .5 + reach * Math.sin(angle);
          if (x < 0 || x >= course.width || y < 0 || y >= course.height) continue;
          const surface = snapshot.effectiveTiles[Math.floor(y) * course.width + Math.floor(x)];
          if (surface !== "rough" && surface !== "deep_rough") continue;
          const at = worldToIso(x, y, snapshot.surfaceHeightAt(x, y), snapshot.rotation);
          shadow.ellipse(at.x - placement.position.x, at.y - groundY, needles ? 1.8 : 2.1, needles ? .4 : 1.15);
          shadow.fill({ color: needles ? 0x916738 : k % 2 ? 0xe1a442 : 0xb75b2d, alpha: .78 - season.dormant * .28 });
        }
        // One feather-light cue per eligible oak, with a fixed scene cap.
        // Vegetation animation never advances the simulation or its RNG.
        if (!needles && season.turning > .3 && snapshot.animationsEnabled && !snapshot.reducedMotion
          && fallingLeaves.length < (snapshot.graphicsQuality === "high" ? 16 : 8)) {
          const leaf = createGraphics();
          leaf.label = "oak-leaf";
          leaf.eventMode = "none";
          leaf.ellipse(0, 0, 2.5, 1.2);
          leaf.fill(phase % 2 ? 0xe2a039 : 0xb96b28);
          leaf.zIndex = sprite.zIndex + .01;
          leaf.visible = false;
          objects.addChild(leaf);
          fallingLeaves.push({ leaf, parent: sprite, phase, drift: Math.min(12, (seasonalClimate?.windMph ?? 0) * .55) });
        }
      }
      if (bed) drawFairwayTreeDetail(shadow, snapshot, floorBeds, bed, selected.variant.seasonalProfile === "evergreen");
      else if (stone) drawStoneContact(shadow, snapshot, obstacle.x, obstacle.y);
      else shadow.position.set(placement.position.x, groundY);
      terrainDecals.addChild(shadow);

      entries.set(key, {
        sprite,
        shadow,
        habitat: habitatGraphic,
        swayPhase: selected.variant.sway
          ? ((obstacle.x * 17 + obstacle.y * 29) % 32) / 32 * Math.PI * 2
          : null,
        sway: selected.variant.sway
          ? {
            amplitude: selected.variant.sway.amplitude * (seasonal?.swayScale ?? 1),
            speed: selected.variant.sway.speed,
          }
          : null,
        tall: selected.variant.occlusion.tall,
        fadeAlpha: selected.variant.occlusion.fadeAlpha,
        baseAlpha: seasonal?.alpha ?? 1,
        lastGolferOcclusionMs: null,
      });
    }
    const beds = new Map<number, Point>();
    // Give up distant, non-flowering undergrowth first, retaining the garden,
    // shore and pockets of blossom within the same total sprite budget.
    const cap = HABITAT_COMPOSITION_CAPS[snapshot.graphicsQuality];
    const retained = grove?.accents.slice(0, cap) ?? [];
    for (let i = retained.length - 1; i >= 0 && retained.length + meadow.length > cap; i--) {
      const a = retained[i];
      if (!a.cultivated && a.frame !== "parkland_bush_reeds" && !groveBlossomTint(a, season)) retained.splice(i, 1);
    }
    retained.length = Math.min(retained.length, cap - meadow.length);
    for (const accent of [...retained, ...meadow]) {
      const outcrop = "meadowHeight" in accent ? accent as MeadowAccent : null;
      const kind = outcrop?.stone ? "rock" : "bush";
      const fallbackKey = `${kind}:${accent.frame}`;
      const atlasTexture = getAtlasTexture(course.theme, snapshot.graphicsQuality, accent.frame);
      let texture = atlasTexture;
      if (!texture) {
        let fallback = fallbackTextures.get(fallbackKey);
        if (!fallback) {
          fallback = createFallbackTexture(kind, accent.frame);
          fallbackTextures.set(fallbackKey, fallback);
        }
        texture = fallback.texture;
      }
      const bloom = firstFairway && !outcrop ? groveBlossomTint(accent, season) : null;
      if (bloom && !blossoms) {
        // Borrow just the flowering boughs. The trunk remains exclusive to
        // real obstacles. All shrubs share one view into the existing atlas.
        const dogwood = getAtlasTexture(course.theme, snapshot.graphicsQuality, "parkland_tree_dogwood");
        if (dogwood) {
          const { x, y, width, height } = dogwood.frame;
          blossoms = new PIXI.Texture({ source: dogwood.source,
            frame: new PIXI.Rectangle(x, y + height * 0.24, width, height * 0.58) });
        }
      }
      if (bloom && blossoms) texture = blossoms;
      // A wild shrub's smaller footprint stays inside its reserved tile at
      // every rotation, even where the rough borders water or a path.
      const footprint = accent.offset ? {
        x: accent.tile.x + 0.2 + accent.offset.x, y: accent.tile.y + 0.2 + accent.offset.y, w: 0.6, d: 0.6,
      } : { x: accent.tile.x, y: accent.tile.y, w: 1, d: 1 };
      const anchor = frontCorner(footprint, snapshot.rotation);
      const placement = placeObject(footprint, snapshot.surfaceHeightAt(anchor.x, anchor.y), snapshot.rotation);
      if (outcrop) {
        const x = outcrop.tile.x + .5 + outcrop.offset.x, y = outcrop.tile.y + .5 + outcrop.offset.y;
        const z = snapshot.surfaceHeightAt(x, y);
        placement.position = worldToIso(x, y, z, snapshot.rotation);
        placement.zIndex = isoDepth(x, y, z, snapshot.rotation);
      }
      const sprite = createSprite(texture);
      sprite.label = `${outcrop ? "meadow" : "habitat-accent"}:${accent.source.x},${accent.source.y}:${accent.tile.x},${accent.tile.y}`;
      sprite.eventMode = "none";
      sprite.anchor.set(0.5, 1);
      sprite.position.set(placement.position.x, placement.position.y);
      sprite.width = TILE_W * 0.72 * accent.scale;
      sprite.height = sprite.width * texture.height / texture.width * (outcrop?.meadowHeight ?? 1);
      const flower = accent.frame === "parkland_bush_wildflowers" || Boolean(bloom);
      const seasonal = outcrop?.stone ? { scaleX: 1, scaleY: 1, tint: 0xffffff, alpha: 1 } : seasonalPlantPresentation({
        identity: accent.frame, profile: flower ? "flowering" : accent.frame === "parkland_bush_hedge" ? "evergreen" : "deciduous",
        form: flower ? "flower" : "shrub",
        x: accent.tile.x, y: accent.tile.y, cultivated: Boolean(accent.cultivated),
        elevation: course.elevations[accent.tile.y * course.width + accent.tile.x] ?? 0,
        nearWater: terrainNearWater(accent.tile.x, accent.tile.y), ecologicalFit: "native", climate: seasonalClimate,
      });
      sprite.width *= seasonal.scaleX;
      sprite.height *= seasonal.scaleY;
      sprite.tint = bloom && blossoms ? bloom : seasonal.tint;
      sprite.alpha = seasonal.alpha;
      sprite.zIndex = placement.zIndex;
      objects.addChild(sprite);
      groveAccents.set(sprite, { baseAlpha: seasonal.alpha, lastGolferOcclusionMs: null });
      if (firstFairway) {
        if (!gardenShadows) {
          gardenShadows = createGraphics();
          gardenShadows.eventMode = "none";
          terrainDecals.addChild(gardenShadows);
        }
        if (accent.cultivated) beds.set(accent.tile.y * course.width + accent.tile.x, placement.position);
        gardenShadows.ellipse(placement.position.x + 2, placement.position.y - 1, sprite.width * 0.45, sprite.width * 0.17);
      }
    }
    gardenShadows?.fill({ color: 0x203420, alpha: 0.36 });
    if (gardenShadows && beds.size) {
      // Connect the planted border only between adjacent, accepted cells.
      // Painting or placing an object breaks that run on the next revision.
      for (const [width, color, alpha] of [[17, 0x3f4726, 0.7], [13, 0x835934, 0.81]]) {
        for (const [id, a] of beds) {
          const right = id % course.width < course.width - 1 ? beds.get(id + 1) : undefined;
          for (const b of [right, beds.get(id + course.width)]) {
            if (!b) continue;
            gardenShadows.moveTo(a.x, a.y - 3);
            gardenShadows.lineTo(b.x, b.y - 3);
          }
        }
        gardenShadows.stroke({ color, alpha, width, cap: "round", join: "round" });
      }
    }
    onContentCount(entries.size + groveAccents.size);
  };

  return {
    id: "naturalProps",
    create: render,
    update: render,
    destroy() {
      clear();
      releaseNativeFloor();
      foliage.clear();
      foliageScope = undefined;
    },
    tick(input) {
      const t = input.nowMs / 1000;
      const coversGolfer = input.golfers?.length && occlusionProjection
        ? indexGolferOcclusion(input.golfers, occlusionProjection.rotation, occlusionProjection.surfaceHeightAt)
        : null;
      // Low shrubs and rocks can cover the club and ball below a clear
      // canopy. Use their grounded bounds, and taper only tall crowns.
      const liveOpacity = (sprite: PIXI.Sprite, entry: PropOpacity, tall: boolean) => {
        const blocks = coversGolfer?.({
          x: sprite.position.x, y: sprite.position.y, width: sprite.width, height: sprite.height,
          anchorX: sprite.anchor.x, anchorY: sprite.anchor.y, depth: sprite.zIndex, solid: !tall,
        });
        const faded = Math.min(entry.baseAlpha, tall ? .14 : .25);
        if (blocks) {
          entry.lastGolferOcclusionMs = input.nowMs;
          return faded;
        }
        if (entry.lastGolferOcclusionMs == null) return entry.baseAlpha;
        // Reveal immediately and ease back over 160ms on departure.
        const elapsed = Math.max(0, input.nowMs - entry.lastGolferOcclusionMs);
        if (input.animationsEnabled && !occlusionProjection?.reducedMotion && elapsed < 160) {
          return entry.baseAlpha - (entry.baseAlpha - faded) * (1 - elapsed / 160) ** 2;
        }
        entry.lastGolferOcclusionMs = null;
        return entry.baseAlpha;
      };
      for (const entry of entries.values()) {
        if (entry.swayPhase !== null && entry.sway) {
          entry.sprite.skew.x = input.animationsEnabled && input.treeSway
            ? Math.sin(t * entry.sway.speed + entry.swayPhase) * entry.sway.amplitude
            : 0;
        }
        const blocksSelection = !coversGolfer && input.focus ? shouldFadeTallProp({
          tall: entry.tall,
          propX: entry.sprite.position.x,
          propY: entry.sprite.position.y,
          propWidth: entry.sprite.width,
          propHeight: entry.sprite.height,
          focusX: input.focus.x,
          focusY: input.focus.y,
        }) : false;
        const { sprite } = entry;
        const coversStroke = entry.tall && input.coversEdit?.(sprite.position.x, sprite.position.y, sprite.width, sprite.height);
        sprite.alpha = Math.min(
          liveOpacity(sprite, entry, entry.tall),
          coversStroke ? .18 : entry.baseAlpha,
          blocksSelection ? entry.fadeAlpha : entry.baseAlpha,
        );
      }
      for (const { leaf, parent, phase, drift } of fallingLeaves) {
        const v = ((t + phase * .63) % (8 + phase % 6)) / 3.8;
        leaf.visible = input.animationsEnabled && input.treeSway && v < 1 && parent.alpha > .5;
        if (!leaf.visible) continue;
        const sway = Math.sin(phase + v * 11);
        leaf.position.set(parent.position.x + (phase % 2 ? 1 : -1) * parent.width * .22 + sway * 6 + v * drift,
          parent.position.y - parent.height * .71 * (1 - v));
        leaf.rotation = sway * .85;
        leaf.alpha = Math.min(1, 8 * v, 6 * (1 - v)) * parent.alpha;
      }
      for (const [sprite, opacity] of groveAccents) {
        const baseAlpha = liveOpacity(sprite, opacity, false);
        const coversStroke = input.coversEdit?.(sprite.position.x, sprite.position.y, sprite.width, sprite.height);
        sprite.alpha = coversStroke || input.focus && shouldFadeTallProp({ tall: true,
          propX: sprite.position.x, propY: sprite.position.y, propWidth: sprite.width, propHeight: sprite.height,
          focusX: input.focus.x, focusY: input.focus.y }) ? Math.min(baseAlpha, 0.25) : baseAlpha;
      }
      return coversGolfer;
    },
    contentCount: () => entries.size + groveAccents.size,
    habitatDetailCount: () => habitatDetails.length,
    habitatMassDiagnostics: () => habitatMassDiagnostics,
    legacyHabitatCount: () => habitatDetails.length
      + habitatMasses.reduce((total, mass) => total + mass.sprites.length + (mass.bed ? 1 : 0), 0)
      + [...entries.values()].filter((entry) => entry.habitat != null).length,
    fallbackTextureCount: () => fallbackTextures.size,
    rebuildCount: () => rebuilds,
  };
}
