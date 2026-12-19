import { fallbackFoliage } from "./nativeFoliage";
import { plantedDecor, plantingTextures } from "./plantedDecor";
import type { BedArt } from "../../../game/render/flowerBedArt";
import { decorationLift, propGround } from "./propGround";
import { buildingArtPosition, drawBuildingFooting } from "./buildingFooting";
import { drawCactus, importedCactus, importedPlantArt, specimenFrame, trunkAnchor } from "./plantingArt";
import { drawCrossing } from "./timberCrossing";
import * as PIXI from "pixi.js";
import { getBiomeDefinition } from "../../../game/models/biomes";
import { buildingSpec, buildingVisualFrame } from "../../../game/models/buildings";
import {
  decorationTiles,
  decorationVisual,
} from "../../../game/models/decorations";
import type { LandTheme } from "../../../game/models/types";
import { TILE_H, TILE_W } from "../../../game/render/iso";
import { placeObject } from "../../../game/render/objectPlacement";
import { buildingSitePresentation } from "../../../game/render/buildingSitePresentation";
import { seasonalPlantClimate } from "../../../game/render/seasonalPlants";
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
  /** Explicit atlas fallback for comparison and non-canvas environments. */
  readonly createBedTexture?: (art: BedArt) => PIXI.Texture | null;
}

export interface StructuresPropsSceneSystem extends RenderSceneSystem {
  readonly id: "structuresProps";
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
  const foliage = fallbackFoliage();
  const textures = plantingTextures(dependencies.createBedTexture);
  let entries: StructuresPropsEntry[] = [];
  let rebuilds = 0;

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
    onContentCount(0);
  };

  const render = (snapshot: RenderSnapshot) => {
    rebuilds++;
    clear();
    try {
      const course = snapshot.course;
      const ground = propGround(snapshot);
      const theme = getBiomeDefinition(course.theme).key;
      for (const building of course.buildings ?? []) {
        const spec = buildingSpec(building);
        const authored = getAtlasTexture(theme, snapshot.graphicsQuality, buildingVisualFrame(building, theme))
          ?? getAtlasTexture(theme, snapshot.graphicsQuality, buildingVisualFrame({ ...building, tier: 1 }, theme));
        const texture = authored
          ?? getAtlasTexture(theme, snapshot.graphicsQuality, spec.frame as AtlasFrame)
          ?? getAtlasTexture(theme, snapshot.graphicsQuality, "clubhouse");
        if (!texture) continue;
        const presentation = buildingSitePresentation(course, building, snapshot.rotation, snapshot.graphicsQuality);
        const sprite = createSprite(texture);
        const shadow = createGraphics();
        const foundation = createGraphics();
        entries.push({ sprite, shadow, foundation });
        sprite.label = `structure-prop:building:${building.id}`;
        sprite.anchor.set(0.5, 1);
        const art = authored ? buildingArtPosition(building.type, presentation.anchor) : presentation.anchor;
        sprite.position.set(art.x, art.y);
        sprite.width = spec.w * TILE_W;
        sprite.height = (sprite.width * texture.height) / texture.width;
        sprite.zIndex = presentation.zIndex;
        sprite.eventMode = "none";

        // Cast from the plinth itself. An ellipse below a tall billboard
        // leaves a dark crescent floating out in front of the entry walk.
        for (const offset of [9, 4]) {
          shadow.poly(presentation.lower.flatMap((point) => [point.x + offset, point.y + offset * .56]));
          shadow.fill({ color: 0x1c291f, alpha: presentation.palette.shadowAlpha * (offset === 9 ? .9 : 1.35) });
        }
        shadow.eventMode = "none";
        terrainDecals.addChild(shadow);

        const polygon = (points: readonly { x: number; y: number }[]) => points.flatMap((point) => [point.x, point.y]);
        const { top, lower, palette } = presentation;
        for (const [i, start] of top.entries()) {
          const j = (i + 1) % top.length;
          const end = top[j];
          if (end.x > start.x) continue;
          foundation.poly(polygon([start, end, lower[j], lower[i]]));
          foundation.fill({ color: end.y > start.y ? palette.edge : palette.plinth, alpha: .98 });
        }
        foundation.poly(polygon(top));
        foundation.fill({ color: palette.entrance, alpha: .95 });
        foundation.stroke({ color: palette.edge, width: 1.25, alpha: .86 });
        if (snapshot.graphicsQuality !== "low") {
          for (let step = .37; step < spec.w; step += .38) {
            for (const [a,b] of [[0,1],[1,2]]) {
              const v = top[(b+1)%4];
              const x = top[a].x + (top[b].x-top[a].x)*step/spec.w;
              const y = top[a].y + (top[b].y-top[a].y)*step/spec.w;
              foundation.moveTo(x,y);
              foundation.lineTo(x + v.x-top[b].x, y + v.y-top[b].y);
              foundation.stroke({ color: palette.edge, width: .7, alpha: .54 });
            }
          }
        }
        for (const edge of presentation.retaining) {
          foundation.moveTo(edge.from.x, edge.from.y);
          foundation.lineTo(edge.to.x, edge.to.y);
          foundation.stroke({ color: edge.kind === "fill" ? presentation.palette.edge : 0x4f463d, width: Math.min(4, 1 + edge.magnitude / 2), alpha: 0.9 });
        }
        ground.entrance(foundation, building, presentation.supportElevation);
        if (authored) drawBuildingFooting(foundation, building.type, theme, art, snapshot.graphicsQuality === "low");
        foundation.eventMode = "none";
        terrainDecals.addChild(foundation);
        objects.addChild(sprite);
      }

      const seasonalClimate = seasonalPlantClimate(snapshot.seasonalVisualState);
      for (const decoration of course.decorations ?? []) {
        const visual = decorationVisual(decoration, theme);
        const planting = plantedDecor(course, snapshot.effectiveTiles, decoration, seasonalClimate);
        const seasonal = planting?.seasonal;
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
          ground.banks(shadow, tiles, decoration.kind === "boardwalk");
          drawCrossing(deck, decoration.kind, footprint, snapshot.rotation, snapshot.surfaceHeightAt, theme, shadow);
          objects.addChild(deck);
          terrainDecals.addChild(shadow);
          continue;
        }
        if (decoration.kind === "fence") {
          const links = ground.adjacent(decoration, "fence");
          if (links.length) {
            const rail = createGraphics();
            const entry: StructuresPropsEntry = { sprite: rail, shadow: null, foundation: null };
            entries.push(entry);
            const contact = entry.shadow = createGraphics();
            ground.fence(rail, contact, decoration, links);
            objects.addChild(rail);
            terrainDecals.addChild(contact);
            continue;
          }
        }
        const placement = placeObject(
          footprint,
          snapshot.surfaceHeightAt(decoration.x + .5, decoration.y + .5),
          snapshot.rotation,
        );
        const centre = {x:placement.position.x, y:placement.position.y - TILE_H/2};
        const imported = importedPlantArt(theme, decoration);
        const painted = imported && foliage.get(imported.frame);
        if (!painted && importedCactus(decoration, theme)) {
          const cactus = createGraphics(), shade = createGraphics();
          entries.push({sprite:cactus, shadow:shade, foundation:null});
          drawCactus(cactus, centre, decoration.rotation % 2 === 1);
          cactus.zIndex = placement.zIndex + .05;
          cactus.eventMode = shade.eventMode = "none";
          ground.furnish(shade,decoration,{x:0,y:0});
          shade.ellipse(centre.x+3,centre.y+1,12,4);
          shade.fill({color:0x1c291f,alpha:.36});
          objects.addChild(cactus);
          terrainDecals.addChild(shade);
          continue;
        }
        const art = planting?.art;
        const specimen = painted ? imported.frame : specimenFrame(decoration, theme);
        const texture = painted ?? (art && textures.get(art))
          ?? getAtlasTexture(course.theme, snapshot.graphicsQuality, specimen ?? visual.frame as AtlasFrame)
          ?? (specimen && foliage.get(specimen));
        if (!texture) continue;
        const sprite = createSprite(texture);
        const entry: StructuresPropsEntry = { sprite, shadow: null, foundation: null };
        entries.push(entry);
        const shadow = createGraphics();
        entry.shadow = shadow;
        const anchor = specimen ? trunkAnchor(specimen) ?? visual.anchor : visual.anchor;
        sprite.anchor.set(anchor[0], anchor[1]);
        sprite.position.set(centre.x, specimen ? centre.y : placement.position.y - decorationLift(decoration.kind));
        const logicalWidth = TILE_W * (specimen === "desert_tree_saguaro" ? .55 : visual.scale);
        sprite.width = logicalWidth * (seasonal?.scaleX ?? 1);
        sprite.height = logicalWidth * texture.height / texture.width * (seasonal?.scaleY ?? 1);
        sprite.tint = seasonal?.tint ?? 0xffffff;
        sprite.alpha = seasonal?.alpha ?? 1;
        if (decoration.rotation % 2 === 1) sprite.scale.x *= -1;
        sprite.zIndex = placement.zIndex + 0.05;
        sprite.eventMode = "none";
        objects.addChild(sprite);

        const origin = { x: placement.position.x + 3, y: placement.position.y - TILE_H / 2 + 2 };
        ground.furnish(shadow, decoration, origin);
        shadow.ellipse(
          0,
          0,
          visual.shadow.radiusX
            * (seasonal?.shadowScale ?? 1),
          visual.shadow.radiusY * (seasonal?.shadowScale ?? 1),
        );
        shadow.fill({ color: 0x1c291f, alpha: visual.shadow.alpha });
        ground.contact(shadow, decoration, logicalWidth);
        shadow.position.set(origin.x, origin.y);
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
    create: render,
    update: render,
    destroy() {
      clear();
      textures.destroy(); foliage.destroy();
    },
    contentCount: () => entries.length,
    rebuildCount: () => rebuilds,
  };
}
