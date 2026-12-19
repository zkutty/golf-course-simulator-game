import { Texture } from "pixi.js";
import { plantDefinition, resolvedDecorationPlantId } from "../../../game/models/plantRegistry";
import { isWaterHazard } from "../../../game/models/terrainRules";
import type { Course, Decoration, Terrain } from "../../../game/models/types";
import { drawFlowerBed, flowerBedArt, type BedArt } from "../../../game/render/flowerBedArt";
import { seasonalDecorationPlantForm, seasonalPlantPresentation, type SeasonalPlantClimate } from "../../../game/render/seasonalPlants";

/** The placement ghost and the installed billboard resolve the same species,
 * tint and growth stage on the proposed tile. Neither writes to the save. */
export function plantedDecor(
  course: Course, tiles: readonly Terrain[], decoration: Decoration, climate?: SeasonalPlantClimate,
) {
  const id = resolvedDecorationPlantId(course.theme, decoration);
  if (!id) return;
  const plant = plantDefinition(id);
  const { x, y } = decoration;
  let nearWater = false;
  for (let j = Math.max(0, y - 2); !nearWater && j <= Math.min(y + 2, course.height - 1); j++) {
    for (let i = Math.max(0, x - 2); i <= Math.min(x + 2, course.width - 1); i++) {
      if (isWaterHazard(tiles[j * course.width + i])) { nearWater = true; break; }
    }
  }
  const seasonal = seasonalPlantPresentation({
    identity: id, profile: plant.seasonalProfile,
    form: seasonalDecorationPlantForm(decoration.kind, plant.seasonalProfile),
    x, y, cultivated: decoration.origin === "player",
    elevation: course.elevations[y * course.width + x] ?? 0, nearWater,
    ecologicalFit: plant.ecologicalFit[course.theme ?? "parkland"], climate,
  });
  return { seasonal, art: flowerBedArt(id, climate, seasonal.bloomAccent) };
}

function paint(art: BedArt): Texture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.scale(2, 2);
  drawFlowerBed(context, art);
  return Texture.from(canvas);
}

/** Finite cache per scene, independent of quantity, location and camera.
 * Null entries fall back to the current course atlas, owned by the loader. */
export function plantingTextures(create = paint) {
  const textures = new Map<string, Texture | null>();
  return {
    get(art: BedArt) {
      const key = art.plant + "/" + art.stage;
      if (!textures.has(key)) textures.set(key, create(art));
      return textures.get(key);
    },
    destroy() {
      for (const texture of textures.values()) texture?.destroy(true);
      textures.clear();
    },
  };
}
