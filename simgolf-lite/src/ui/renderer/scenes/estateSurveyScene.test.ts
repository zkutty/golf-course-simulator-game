import { Container, Graphics, Polygon } from "pixi.js";
import { expect, it } from "vitest";
import { createEstate } from "../../../game/estate/estate";
import { DEFAULT_COURSE } from "../../../game/models/defaults";
import type { Terrain } from "../../../game/models/types";
import { ISO_ROTATIONS, worldToIso } from "../../../game/render/iso";
import { buildVisualHeightfield, sampleVisualHeight } from "../../../game/render/landscapeGeometry";
import type { RenderSnapshot } from "../RenderSnapshot";
import { createEstateSurveySceneSystem, parcelShadeBands } from "./estateSurveyScene";

const views = ISO_ROTATIONS.flatMap(rotation => [false, true].map(surveyMode => ({ rotation, surveyMode })));

it.each(views)("shares parcel corners at $rotation degrees with survey mode $surveyMode", ({ rotation, surveyMode }) => {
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
  const field = buildVisualHeightfield(course);
  const surfaceHeightAt = (x: number, y: number) => sampleVisualHeight(field, x, y);
  const projectedCell = (index: number) => {
    const x = index % width, y = Math.floor(index / width);
    return [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]].flatMap(([u, v]) => {
      const point = worldToIso(u, v, surfaceHeightAt(u, v), rotation);
      return [point.x, point.y];
    });
  };
  try {
    scene.render!({ course, rotation, surfaceHeightAt, surveyMode, selectedParcelId: "selected", colorVision: "tritanopia" } as RenderSnapshot);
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
      const selected = index === 2 || index === 4;
      return {
        points: projectedCell(index),
        color: selected ? 0xff4f8b : 0x111820,
        alpha: selected ? .2 : surveyMode ? .08 : .22,
      };
    });
    expect(drawn).toEqual(expected);
    expect(instructions).toHaveLength(surveyMode ? 3 : 1);
    const boundary = layer.children[1] as Graphics;
    const outlines = boundary.context.instructions.flatMap(({ action, data }) =>
      action === "stroke" && "path" in data
        ? data.path.shapePath.shapePrimitives.map(({ shape }) => (shape as Polygon).points)
        : []);
    // Every tile in the two-row fixture touches the estate perimeter.
    expect(outlines).toEqual(surveyMode ? course.tiles.map((_, i) => projectedCell(i)) : []);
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
