import { arrivalPalette } from "./arrivalMaterials";
import type { Graphics } from "pixi.js";
import { buildingTiles } from "../../../game/models/buildings";
import { decorationTiles } from "../../../game/models/siteOccupancy";
import type { Course, Point } from "../../../game/models/types";
import type { PropertyAsset } from "../../../game/property/types";
import type { RenderSnapshot } from "../RenderSnapshot";
import { face, groundPoint, line, shift, type Section } from "./arrivalPaving";

/** Decorative extensions yield to course edits, including on old layouts
 * with golf surfaces touching the access footprint. No terrain is changed. */
export function arrivalClearance(course: Course, source: PropertyAsset) {
  const blocked = new Set<number>();
  const mark = (p: Point) => blocked.add(p.y * course.width + p.x);
  for (const item of course.obstacles) mark(item);
  for (const building of course.buildings) buildingTiles(building).forEach(mark);
  for (const item of course.decorations ?? []) decorationTiles(item).forEach(mark);
  for (const item of course.property?.assets ?? []) {
    if (item === source) continue;
    item.route?.points.forEach(mark);
    item.pedestrianRoute?.points.forEach(mark);
  }
  return (p: Point) => {
    const x = Math.floor(p.x), y = Math.floor(p.y);
    const key = y * course.width + x;
    const tile = course.tiles[key];
    if (x < 0 || y < 0 || x >= course.width || y >= course.height || blocked.has(key)
      || (tile !== "rough" && tile !== "deep_rough")) return false;
    return !course.property?.assets.some(item => item !== source && x >= item.x && y >= item.y
      && x < item.x + item.width && y < item.y + item.height);
  };
}

export function drawArrivalGate(g: Graphics, snapshot: RenderSnapshot, road: PropertyAsset, start: Section) {
  const { course } = snapshot;
  const clear = arrivalClearance(course, road);
  const palette = arrivalPalette(course.theme);
  const at = (forward: number, side: number, rise = 0) => {
    const p = groundPoint(snapshot, shift(start, forward, side));
    return { x: p.x, y: p.y - rise };
  };
  const free = (f: number, s: number) => {
    const p = shift(start, f, s);
    return clear(p) && !road.route?.points.some(tile => Math.hypot(tile.x + .5 - p.x, tile.y + .5 - p.y) < .74);
  };
  // A short threshold at the actual parcel entrance. There is no inferred
  // highway extending across land outside the gateway.
  line(g, at(0, -1.05), at(0, 1.05), 3, 0x655c46);
  line(g, at(.045, -1.01), at(.045, 1.01), 1.3, 0xe6cd98);
  const setback = 1.35;
  const sides = [-1, 1].filter(side =>
    [-.23,.23].every(f => [-.23,.23].every(s => free(setback + f, side * 1.06 + s))));
  sides.sort((a, b) => at(setback, a).y - at(setback, b).y);
  let signed = false;
  for (const side of sides) {
    const base = shift(start, setback, 1.06 * side);
    const elevation = snapshot.surfaceHeightAt(base.x, base.y);
    const stone = (radius: number, bottom: number, top: number, lit: number, dim: number, cap: number) => {
      const corners = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y]) =>
        groundPoint(snapshot, { x: base.x + radius * x, y: base.y + radius * y }, elevation));
      const raised = (p: Point, z: number) => ({ x: p.x, y: p.y - z });
      for (let i = 0; i < 4; i++) {
        const p = corners[i], q = corners[(i + 1) % 4];
        if (q.x > p.x) continue;
        face(g, [raised(p,bottom),raised(q,bottom),raised(q,top),raised(p,top)], p.y > q.y ? dim : lit);
      }
      face(g, corners.map(p => raised(p, top)), cap);
    };
    let span = 1.19;
    for (let i = 0; i < 5; i++) {
      const end = span + .67;
      if (![span,(span+end)/2,end].every(t => free(setback, t * side))) break;
      for (const z of [6,11]) {
        line(g, at(setback, side * span, z - 1), at(setback, side * end, z - 1), 3.3, 0x58462a);
        line(g, at(setback, side * span, z), at(setback, side * end, z), 1.8, 0xd2ba86);
      }
      line(g, at(setback, side * end), at(setback, side * end, 15), 4, 0x654e35);
      line(g, at(setback, side * end, 1), at(setback, side * end, 15), 2, 0xc3a77a);
      span = end;
    }
    if (!signed && span >= 3.2 && [1.51,1.92,2.33,2.74,3.15].every(t => free(1, side * t))) {
      const sign = (d: number, h: number) => at(1, d * side, h);
      for (const d of [1.68, 2.98]) line(g, sign(d,0), sign(d,31), 4, 0x624a2b);
      face(g, [sign(1.51,10),sign(3.15,10),sign(3.15,32),sign(1.51,32)], 0xe1c789);
      face(g, [sign(1.56,12),sign(3.1,12),sign(3.1,30),sign(1.56,30)], palette.sign);
      line(g, sign(2.75,16), sign(2.75,27), 1.7, 0xfff2b7);
      face(g, [sign(2.75,27),sign(3.01,25),sign(2.75,22)], 0xe9ae46);
      line(g, sign(2.46,21), sign(1.76,21), 2, 0xffedb7);
      face(g, [sign(1.68,21),sign(1.96,26),sign(1.96,16)], 0xffedb7);
      signed = true;
    }
    const shadow = groundPoint(snapshot,base,elevation);
    line(g,shadow,{x:shadow.x+16,y:shadow.y+7},12,0x35291e,.32);
    stone(.22, 0, 4, 0x9b8158, 0x59432b, 0xd6b885);
    for (let i = 0; i < 5; i++) {
      stone(.17, 4 + i*4, 7.8 + i*4, palette.stone[0] - (i%2 ? 0x090907 : 0), palette.stone[1], palette.stone[2]);
    }
    stone(.22, 24, 27, 0xd9bc8b, 0x9c8561, 0xf3deb2);
    stone(.12, 27, 30, 0x382f23, 0x222819, 0x67542b);
    stone(.08, 30, 37, 0xffdb86, 0xdda454, 0xfada81);
    stone(.14, 37, 40, 0x433b2e, 0x172719, 0x4d573d);
    stone(.05, 40, 42, 0xb69757, 0x493d27, 0xefd68a);
  }
}
