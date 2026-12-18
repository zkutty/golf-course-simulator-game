import { readFileSync } from "node:fs";
import type { Graphics } from "pixi.js";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { BUILDING_SPECS, buildingVisualFrame } from "../../../game/models/buildings";
import { TILE_W } from "../../../game/render/iso";
import { buildingArtPosition, drawBuildingFooting } from "./buildingFooting";

describe("building facade contact", () => {
  it.each(["parkland","links","desert"] as const)("seats each authored %s tier on the front edges of the plinth", theme => {
    let frames = 0;
    for (const {type, w} of Object.values(BUILDING_SPECS)) {
      const front = {x:180, y:230};
      const origin = buildingArtPosition(type, front);
      for (const tier of [1,2,3] as const) {
        if (type === "clubhouse" && tier !== 1) continue;
        const frame = buildingVisualFrame({type, tier, x:5, y:6}, theme);
        const image = PNG.sync.read(readFileSync(new URL(`../../../assets/sprites/${frame}.png`,import.meta.url)));
        const scale = w * TILE_W / image.width;
        // Independently measure the actual silhouette, including the last
        // wheel and both planters. The front edges rise one pixel per two
        // lateral pixels. Neither wall should hang out or float far back.
        const edges = [-Infinity,-Infinity];
        for (let x = 0; x < image.width; x++) {
          let y = image.height - 1;
          while (y >= 0 && image.data[4*(y*image.width+x)+3] < 120) y--;
          if (y < 0) continue;
          const u = origin.x - front.x + scale*(x-image.width/2);
          const v = origin.y - front.y + scale*(y-image.height);
          edges[0] = Math.max(edges[0], v-u/2);
          edges[1] = Math.max(edges[1], v+u/2);
        }
        for (const margin of edges) {
          expect(margin, frame).toBeLessThanOrEqual(0);
          expect(margin, frame).toBeGreaterThan(-6);
        }
        frames++;
      }
    }
    expect(frames).toBe(10);
  });

  it("finishes the cropped base in the support diamond with bounded geometry", () => {
    for (const {type,w} of Object.values(BUILDING_SPECS)) {
      const front = {x:0,y:0};
      let deepest = -Infinity, passes = 0, wheels = 0;
      const g = {
        poly(points: number[]) {
          for (let i = 0; i < points.length; i+=2) {
            const x = points[i], y = points[i+1];
            expect(Math.abs(x)).toBeLessThanOrEqual(w*TILE_W/2);
            expect(y + Math.abs(x)/2).toBeLessThanOrEqual(3);
            deepest = Math.max(deepest,y);
          }
        },
        rect() {},
        ellipse() { wheels++; },
        fill() { passes++; },
      } as unknown as Graphics;
      const origin = buildingArtPosition(type,front);
      drawBuildingFooting(g,type,"parkland",origin,false);
      expect(deepest).toBeGreaterThan(origin.y);
      expect(passes).toBeLessThanOrEqual(30);
      expect(wheels).toBe(type === "cart_rental" ? 3 : 0);
    }
  });
});
