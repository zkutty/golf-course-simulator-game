import { Container, Graphics, Polygon } from "pixi.js";
import { expect, it } from "vitest";
import { createEstate } from "../../../game/estate/estate";
import { DEFAULT_COURSE } from "../../../game/models/defaults";
import type { Terrain } from "../../../game/models/types";
import { TILE_H, TILE_W, worldToIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";
import { createEstateSurveySceneSystem, parcelShadeBands } from "./estateSurveyScene";

it.each([false, true])("preserves the ordered translucent diamonds with survey mode %s", (surveyMode) => {
  const width = 4;
  const course = {
    ...DEFAULT_COURSE,
    width,
    height: 2,
    tiles: Array<Terrain>(8).fill("rough"),
    elevations: [0, 1, 0, 0, 1, 2, 0, 1],
  };
  const estate = createEstate(course, 533);
  const parcel = estate.parcels[0];
  const parcels = ["unowned", "selected", "owned"].map((id) => ({ ...parcel, id }));
  course.estate = { ...estate, parcels, ownedParcelIds: ["selected", "owned"], parcelMapRle: "0:2,1:1,2:1,1:1,0:2,2:1" };
  const layer = new Container();
  const scene = createEstateSurveySceneSystem(layer);
  const rotation = 90;
  try {
    scene.render!({ course, rotation, surveyMode, selectedParcelId: "selected", colorVision: "tritanopia" } as RenderSnapshot);
    const fill = layer.children[0] as Graphics;
    const instructions = fill.context.instructions.filter((instruction) => instruction.action === "fill");
    const drawn = instructions.flatMap(({ data }) => {
      if (!("path" in data)) throw new Error("Expected a fill path");
      return data.path.shapePath.shapePrimitives.map(({ shape }) => ({
        points: (shape as Polygon).points,
        color: data.style.color,
        alpha: data.style.alpha,
      }));
    });
    const paintedIndices = surveyMode ? [0, 1, 2, 4, 5, 6] : [0, 1, 5, 6];
    const expected = paintedIndices.map((index) => {
      const { x, y } = worldToIso(index % width + .5, Math.floor(index / width), course.elevations[index], rotation);
      const selected = index === 2 || index === 4;
      return {
        points: [x, y, x + TILE_W / 2, y + TILE_H / 2, x, y + TILE_H, x - TILE_W / 2, y + TILE_H / 2],
        color: selected ? 0xff4f8b : 0x111820,
        alpha: selected ? .2 : surveyMode ? .08 : .22,
      };
    });
    expect(drawn).toEqual(expected);
    expect(instructions).toHaveLength(surveyMode ? 3 : 1);
  } finally {
    scene.dispose!();
    layer.destroy();
  }
});

it("starts the fade outside owned cells without wrapping at a row break", () => {
  const map = Array<number>(24).fill(1);
  map[7] = 0;
  const bands = parcelShadeBands(map, 8, new Set([0]));
  expect([...bands.slice(0, 8)]).toEqual([6,6,5,4,3,2,1,0]);
  expect(bands[8]).toBe(6);
  expect(bands[15]).toBe(1);
  expect(bands[23]).toBe(2);
  expect(parcelShadeBands(map, 8, new Set([0,1])).every(n => n === 0)).toBe(true);
});
