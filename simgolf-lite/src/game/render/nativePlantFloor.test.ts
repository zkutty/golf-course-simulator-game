import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE } from "../models/defaults";
import type { Course, Obstacle, Terrain } from "../models/types";
import { nativePlantFloor } from "./nativePlantFloor";

const plants: Obstacle[] = [
  { x: 4, y: 4, type: "tree", origin: "natural" },
  { x: 5, y: 4, type: "bush", origin: "player" },
];
const size = 10;
const base = {
  ...DEFAULT_COURSE, width: size, height: size, buildings: [], decorations: [], property: undefined,
  tiles: Array<Terrain>(100).fill("rough"), obstacles: plants,
} satisfies Course;

describe.each(["links","desert"] as const)("persistent %s ground cover", theme => {
  const course = { ...base, theme };
  it("shares a seamless field across adjacent roots and removes the last trace with the last plant", () => {
    for (const detail of ["medium","high"] as const) {
      const layer = nativePlantFloor(course,course.tiles,plants,detail)!;
      const { cells, stride, width, pixels } = layer;
      const at = (id:number, u:number, v:number) => {
        const i = cells.indexOf(id), columns = width / stride;
        return ((Math.floor(i / columns) * stride + v) * width + (i % columns) * stride + u) * 4;
      };
      expect(cells).toHaveLength(12);
      for (let v = 0; v < stride; v++) {
        const a = at(44,stride-1,v), b = at(45,0,v);
        expect(pixels.slice(a,a+4)).toEqual(pixels.slice(b,b+4));
      }
      expect(pixels[at(44,Math.floor(stride/2),Math.floor(stride/2))+3]).toBeGreaterThan(0);
      expect(nativePlantFloor(course,course.tiles,[...plants].reverse(),detail)?.pixels).toEqual(pixels);
      expect(nativePlantFloor(course,course.tiles,[],detail)).toBeNull();
      expect(nativePlantFloor(course,course.tiles,[plants[0]],detail)?.cells).not.toContain(46);
    }
  });
  it("yields to maintained turf, water, buildings, decor and arrival routes", () => {
    const tiles = [...course.tiles];
    const reserved: Terrain[] = ["tee","green","fairway","water","path","sand","wetland","waste_area"];
    const ids = [33,34,35,36,53,54,55,56];
    ids.forEach((id,i)=>tiles[id]=reserved[i]);
    const plot = { ...course, decorations: [{ x:3,y:4,kind:"bench",rotation:0 }],
      property: { assets: [{ x:9,y:9,width:1,height:1,route:{points:[{x:6,y:4}]} }] } } as unknown as Course;
    const layer = nativePlantFloor(plot,tiles,plants,"high")!;
    expect(layer.cells).toEqual([44,45]);
    tiles[44] = "fairway";
    tiles[45] = "tee";
    expect(nativePlantFloor(plot,tiles,plants,"high")).toBeNull();
    expect(nativePlantFloor({ ...course, theme:"parkland" },course.tiles,plants,"high")).toBeNull();
  });
});
