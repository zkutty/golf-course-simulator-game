import { groundedGolferFrame } from "../../../game/render/golferGrounding";
import type { Point } from "../../../game/models/types";
import { drawCrossing } from "./timberCrossing";
import * as PIXI from "pixi.js";
import { getBiomeDefinition } from "../../../game/models/biomes";
import { buildingSpec, buildingVisualFrame } from "../../../game/models/buildings";
import {
  decorationTiles,
  decorationVisual,
} from "../../../game/models/decorations";
import type { LandTheme } from "../../../game/models/types";
import {
  plantDefinition,
  resolvedDecorationPlantId,
} from "../../../game/models/plantRegistry";
import { isWaterHazard } from "../../../game/models/terrainRules";
import { TILE_H, TILE_W } from "../../../game/render/iso";
import { frontCorner, placeObject } from "../../../game/render/objectPlacement";
import { buildingSitePresentation } from "../../../game/render/buildingSitePresentation";
import {
  seasonalDecorationPlantForm,
  seasonalPlantClimate,
  seasonalPlantPresentation,
} from "../../../game/render/seasonalPlants";
import { getPropFrame, type AtlasFrame } from "../../../render/atlas";
import type { RenderSnapshot } from "../RenderSnapshot";
import type { RenderSceneSystem } from "../SceneSystemHost";

interface StructuresPropsEntry {
  readonly sprite: PIXI.Sprite | PIXI.Graphics;
  shadow: PIXI.Graphics | null;
  foundation: PIXI.Graphics | null;
}

export interface StructuresPropsSceneDependencies {
  readonly getAtlasTexture?: (
    theme: LandTheme | undefined,
    quality: "high" | "medium" | "low",
    frame: AtlasFrame,
  ) => PIXI.Texture | null;
  readonly createSprite?: (texture: PIXI.Texture) => PIXI.Sprite;
  readonly createGraphics?: () => PIXI.Graphics;
}

export interface StructuresPropsSceneSystem extends RenderSceneSystem {
  readonly id: "structuresProps";
  revealGolfers(golfers: readonly Point[], nowMs: number): void;
  contentCount(): number;
  rebuildCount(): number;
}

export interface StableSceneDecalLayers {
  readonly estateSurvey: PIXI.Container;
  readonly naturalProps: PIXI.Container;
  readonly structuresProps: PIXI.Container;
}

/** Fixed hosted-scene decal order, independent of individual scene rebuilds. */
export function createStableSceneDecalLayers(
  parent: PIXI.Container,
  createContainer: () => PIXI.Container = () => new PIXI.Container(),
): StableSceneDecalLayers {
  const estateSurvey = createContainer();
  const naturalProps = createContainer();
  const structuresProps = createContainer();
  estateSurvey.label = "scene-decals:estate-survey";
  naturalProps.label = "scene-decals:natural-props";
  structuresProps.label = "scene-decals:structures-props";
  parent.addChild(estateSurvey, naturalProps, structuresProps);
  return { estateSurvey, naturalProps, structuresProps };
}

/** Owns static authored buildings, decorations, and decoration shadows. */
export function createStructuresPropsSceneSystem(
  objects: PIXI.Container,
  terrainDecals: PIXI.Container,
  onContentCount: (count: number) => void = () => {},
  dependencies: StructuresPropsSceneDependencies = {},
): StructuresPropsSceneSystem {
  const getAtlasTexture = dependencies.getAtlasTexture ?? getPropFrame;
  const createSprite = dependencies.createSprite ?? ((texture) => new PIXI.Sprite(texture));
  const createGraphics = dependencies.createGraphics ?? (() => new PIXI.Graphics());
  let entries: StructuresPropsEntry[] = [];
  let rebuilds = 0;
  const buildings: PIXI.Sprite[] = [];
  let projection: Pick<RenderSnapshot, "rotation" | "surfaceHeightAt" | "reducedMotion"> | undefined;
  let lastFrame: number | undefined;

  function revealGolfers(golfers: readonly Point[], nowMs: number) {
    if (!projection || !buildings.length || (!golfers.length && lastFrame == null)) return;
    const { rotation, surfaceHeightAt, reducedMotion } = projection;
    const feet = golfers.map(g => groundedGolferFrame(g.x, g.y, rotation, surfaceHeightAt));
    const dt = lastFrame == null ? Infinity : Math.max(0, nowMs - lastFrame);
    lastFrame = feet.length ? nowMs : undefined;
    for (const sprite of buildings) {
      const blocked = feet.some(({ screen, depth }) => {
        if (depth >= sprite.zIndex) return false;
        // Test torso height against the wall and the tapered upper roof.
        const h = (sprite.position.y - screen.y + 16) / sprite.height;
        const half = sprite.width * Math.min(.46, (1 - h) * .86);
        return h > .06 && h < .94 && Math.abs(screen.x - sprite.position.x) < half + 5;
      });
      const target = blocked ? .26 : 1;
      const blend = reducedMotion || !feet.length ? 1 : 1 - Math.exp(-dt / (blocked ? 75 : 155));
      sprite.alpha = Math.abs(sprite.alpha - target) < .002 ? target : sprite.alpha + (target - sprite.alpha) * blend;
    }
  }

  const clear = () => {
    for (const entry of entries) {
      entry.sprite.parent?.removeChild(entry.sprite);
      entry.sprite.destroy();
      entry.shadow?.parent?.removeChild(entry.shadow);
      entry.shadow?.destroy();
      entry.foundation?.parent?.removeChild(entry.foundation);
      entry.foundation?.destroy();
    }
    entries = [];
    buildings.length = 0;
    projection = undefined;
    lastFrame = undefined;
    onContentCount(0);
  };

  const render = (snapshot: RenderSnapshot) => {
    rebuilds++;
    clear();
    try {
      projection = { rotation: snapshot.rotation, surfaceHeightAt: snapshot.surfaceHeightAt, reducedMotion: snapshot.reducedMotion };
      const course = snapshot.course;
      const theme = getBiomeDefinition(course.theme).key;
      const firstFairway = snapshot.firstFairway && theme === "parkland";
      for (const building of course.buildings ?? []) {
        const spec = buildingSpec(building);
        const texture = getAtlasTexture(theme, snapshot.graphicsQuality, buildingVisualFrame(building, theme))
          ?? getAtlasTexture(theme, snapshot.graphicsQuality, buildingVisualFrame({ ...building, tier: 1 }, theme))
          ?? getAtlasTexture(theme, snapshot.graphicsQuality, spec.frame as AtlasFrame)
          ?? getAtlasTexture(theme, snapshot.graphicsQuality, "clubhouse");
        if (!texture) continue;
        const presentation = buildingSitePresentation(course, building, snapshot.rotation, snapshot.graphicsQuality);
        const sprite = createSprite(texture);
        const shadow = createGraphics();
        const foundation = createGraphics();
        entries.push({ sprite, shadow, foundation });
        buildings.push(sprite);
        sprite.label = `structure-prop:building:${building.id}`;
        sprite.anchor.set(0.5, 1);
        sprite.position.set(presentation.anchor.x, presentation.anchor.y);
        sprite.width = spec.w * TILE_W;
        sprite.height = (sprite.width * texture.height) / texture.width;
        sprite.zIndex = presentation.zIndex;
        sprite.eventMode = "none";

        if (firstFairway) {
          // Project the existing foundation under fixed NW light. A generic
          // oval leaves a detached dark crescent below the clubhouse steps.
          for (const offset of [9, 4]) {
            shadow.poly(presentation.lower.flatMap((point) => [point.x + offset, point.y + offset * 0.56]));
            shadow.fill({ color: 0x1c291f, alpha: offset === 9 ? 0.21 : 0.3 });
          }
        } else {
          shadow.ellipse(0, 0, spec.w * TILE_W * 0.38, spec.d * TILE_H * 0.42);
          shadow.fill({ color: 0x000000, alpha: presentation.palette.shadowAlpha });
          shadow.position.set(presentation.anchor.x + 4, presentation.anchor.y - TILE_H / 2 + 3);
        }
        shadow.eventMode = "none";
        terrainDecals.addChild(shadow);

        const polygon = (points: readonly { x: number; y: number }[]) => points.flatMap((point) => [point.x, point.y]);
        foundation.poly(polygon([...presentation.top, ...presentation.lower.slice().reverse()]));
        foundation.fill({ color: presentation.palette.plinth, alpha: snapshot.graphicsQuality === "low" ? 0.82 : 0.95 });
        foundation.poly(polygon(presentation.top));
        foundation.stroke({ color: presentation.palette.edge, width: snapshot.graphicsQuality === "high" ? 2 : 1, alpha: 0.92 });
        for (const edge of presentation.retaining) {
          foundation.moveTo(edge.from.x, edge.from.y);
          foundation.lineTo(edge.to.x, edge.to.y);
          foundation.stroke({ color: edge.kind === "fill" ? presentation.palette.edge : 0x4f463d, width: Math.min(4, 1 + edge.magnitude / 2), alpha: 0.9 });
        }
        const entranceSize = snapshot.graphicsQuality === "high" ? 5 : 4;
        foundation.rect(presentation.entrance.x - entranceSize / 2, presentation.entrance.y - entranceSize / 3, entranceSize, entranceSize / 1.5);
        foundation.fill({ color: presentation.palette.entrance, alpha: 0.95 });
        foundation.eventMode = "none";
        terrainDecals.addChild(foundation);
        objects.addChild(sprite);
      }

      const seasonalClimate = seasonalPlantClimate(snapshot.seasonalVisualState);
      const terrainNearWater = (x: number, y: number) => {
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const tx = x + dx;
          const ty = y + dy;
          if (tx < 0 || ty < 0 || tx >= course.width || ty >= course.height) continue;
          if (isWaterHazard(snapshot.effectiveTiles[ty * course.width + tx])) return true;
        }
        return false;
      };
      for (const decoration of course.decorations ?? []) {
        const visual = decorationVisual(decoration, theme);
        const plantId = resolvedDecorationPlantId(course.theme, decoration);
        const plant = plantId ? plantDefinition(plantId) : undefined;
        const seasonal = plant
          ? seasonalPlantPresentation({
            identity: plant.id,
            profile: plant.seasonalProfile,
            form: seasonalDecorationPlantForm(decoration.kind, plant.seasonalProfile),
            x: decoration.x,
            y: decoration.y,
            cultivated: decoration.origin === "player",
            elevation: course.elevations[decoration.y * course.width + decoration.x] ?? 0,
            nearWater: terrainNearWater(decoration.x, decoration.y),
            ecologicalFit: plant.ecologicalFit[theme],
            climate: seasonalClimate,
          })
          : null;
        const tiles = decorationTiles(decoration);
        const xs = tiles.map((tile) => tile.x);
        const ys = tiles.map((tile) => tile.y);
        const minX = Math.min(...xs); const maxX = Math.max(...xs);
        const minY = Math.min(...ys); const maxY = Math.max(...ys);
        const footprint = { x: minX, y: minY, w: maxX - minX + 1, d: maxY - minY + 1 };
        if (decoration.kind === "bridge" || decoration.kind === "boardwalk") {
          const deck = createGraphics();
          const entry: StructuresPropsEntry = { sprite: deck, shadow: null, foundation: null };
          entries.push(entry);
          const shadow = entry.shadow = createGraphics();
          deck.eventMode = shadow.eventMode = "none";
          drawCrossing(deck, decoration.kind, footprint, snapshot.rotation, snapshot.surfaceHeightAt, shadow);
          objects.addChild(deck);
          terrainDecals.addChild(shadow);
          continue;
        }
        const texture = getAtlasTexture(course.theme, snapshot.graphicsQuality, visual.frame as AtlasFrame);
        if (!texture) continue;
        const anchor = frontCorner(footprint, snapshot.rotation);
        const placement = placeObject(
          footprint,
          snapshot.surfaceHeightAt(anchor.x, anchor.y),
          snapshot.rotation,
        );
        const sprite = createSprite(texture);
        const entry: StructuresPropsEntry = { sprite, shadow: null, foundation: null };
        entries.push(entry);
        const shadow = createGraphics();
        entry.shadow = shadow;
        sprite.anchor.set(visual.anchor[0], visual.anchor[1]);
        sprite.position.set(placement.position.x, placement.position.y);
        const logicalWidth = TILE_W * visual.scale;
        sprite.width = logicalWidth * (seasonal?.scaleX ?? 1);
        sprite.height = logicalWidth * texture.height / texture.width * (seasonal?.scaleY ?? 1);
        sprite.tint = seasonal?.tint ?? 0xffffff;
        sprite.alpha = seasonal?.alpha ?? 1;
        if ((decoration.rotation + snapshot.rotation) % 2 === 1) sprite.scale.x *= -1;
        sprite.zIndex = placement.zIndex + 0.05;
        sprite.eventMode = "none";
        objects.addChild(sprite);

        shadow.ellipse(
          0,
          0,
          visual.shadow.radiusX
            * (seasonal?.shadowScale ?? 1),
          visual.shadow.radiusY * (seasonal?.shadowScale ?? 1),
        );
        shadow.fill({ color: 0x000000, alpha: visual.shadow.alpha });
        if (firstFairway) {
          const radius = logicalWidth * (decoration.kind === "lamp" ? 0.1 : 0.31);
          shadow.ellipse(-3, 1, radius, radius * 0.36);
          shadow.fill({ color: 0x243025, alpha: 0.3 });
        }
        shadow.position.set(placement.position.x + 3, placement.position.y - (firstFairway ? 8 : TILE_H / 2 - 2));
        shadow.eventMode = "none";
        terrainDecals.addChild(shadow);
      }
      onContentCount(entries.length);
    } catch (error) {
      clear();
      throw error;
    }
  };

  return {
    id: "structuresProps",
    revealGolfers,
    create: render,
    update: render,
    destroy: clear,
    contentCount: () => entries.length,
    rebuildCount: () => rebuilds,
  };
}
