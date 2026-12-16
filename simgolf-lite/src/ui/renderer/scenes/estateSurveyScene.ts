import * as PIXI from "pixi.js";
import { decodeParcelMap } from "../../../game/estate/estate";
import { TILE_H, TILE_W, worldToIso } from "../../../game/render/iso";
import type { RenderSceneSystem } from "../SceneSystemHost";

const ESTATE_LABEL = "estate-overlay";

/** In everyday play, ease the ownership tint outwards from the playable
 * parcel. The survey tool still shows exact boundaries and selection.
 * A bounded flood visits each cell at most once, only on scene rebuild. */
export function parcelShadeBands(map: readonly number[], width: number, owned: ReadonlySet<number>) {
  const shade = new Uint8Array(map.length).fill(6);
  const queue = new Int32Array(map.length);
  let head = 0, tail = 0;
  for (let i = 0; i < map.length; i++) {
    if (!owned.has(map[i])) continue;
    shade[i] = 0;
    queue[tail++] = i;
  }
  const visit = (i: number, distance: number) => {
    if (shade[i] <= distance) return;
    shade[i] = distance;
    queue[tail++] = i;
  };
  while (head < tail) {
    const i = queue[head++];
    const d = shade[i] + 1;
    if (d >= 6) break;
    if (i % width) visit(i - 1, d);
    if (i % width !== width - 1) visit(i + 1, d);
    if (i >= width) visit(i - width, d);
    if (i + width < map.length) visit(i + width, d);
  }
  return shade;
}

/** Batches estate ownership and survey marks without touching the terrain system. */
export function createEstateSurveySceneSystem(layer: PIXI.Container): RenderSceneSystem {
  const clear = () => {
    layer.children
      .filter((child) => child.label === ESTATE_LABEL)
      .forEach((child) => { layer.removeChild(child); child.destroy(); });
  };
  return {
    id: "estateSurvey",
    render(snapshot) {
      clear();
      const estate = snapshot.course.estate;
      if (!estate) return;
      const map = decodeParcelMap(estate, snapshot.course.width * snapshot.course.height);
      if (!map) return;
      const selectedIndex = estate.parcels.findIndex((parcel) => parcel.id === snapshot.selectedParcelId);
      const owned = new Set(estate.ownedParcelIds);
      const fill = new PIXI.Graphics();
      const boundary = new PIXI.Graphics();
      const boundaryColor = snapshot.colorVision === "tritanopia"
        ? 0xff4f8b
        : snapshot.colorVision === "protanopia" ? 0x3f9cff : 0xffd45a;
      const unownedFill = { color: 0x111820, alpha: snapshot.surveyMode ? .08 : .22 };
      const selectedFill = { color: boundaryColor, alpha: .2 };
      let pendingFill: typeof unownedFill | undefined;
      const diamond = (graphics: PIXI.Graphics, x: number, y: number) => {
        const top = worldToIso(
          x + 0.5,
          y,
          snapshot.course.elevations[y * snapshot.course.width + x] ?? 0,
          snapshot.rotation,
        );
        graphics.poly([top.x, top.y, top.x + TILE_W / 2, top.y + TILE_H / 2, top.x, top.y + TILE_H, top.x - TILE_W / 2, top.y + TILE_H / 2]);
      };
      if (snapshot.firstFairway && !snapshot.surveyMode) {
        const { width } = snapshot.course;
        const bands = parcelShadeBands(map, width,
          new Set(estate.parcels.flatMap((parcel, i) => owned.has(parcel.id) ? [i] : [])));
        // Shared surface vertices replace independently raised diamonds.
        // The old diamonds left bright cracks at every change in height.
        for (let level = 1; level <= 6; level++) {
          for (let i = 0; i < bands.length; i++) {
            if (bands[i] !== level) continue;
            const x = i % width, y = Math.floor(i / width);
            const point = (u: number, v: number) =>
              worldToIso(u, v, snapshot.surfaceHeightAt(u, v), snapshot.rotation);
            const a = point(x, y), b = point(x + 1, y), c = point(x + 1, y + 1), d = point(x, y + 1);
            fill.poly([a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y]);
          }
          fill.fill({ color: 0x102920, alpha: level * .021 });
        }
      } else for (let y = 0; y < snapshot.course.height; y++) for (let x = 0; x < snapshot.course.width; x++) {
        const index = y * snapshot.course.width + x;
        const parcelIndex = map[index];
        const parcel = estate.parcels[parcelIndex];
        const selected = parcelIndex === selectedIndex && snapshot.surveyMode;
        if (!owned.has(parcel.id) || selected) {
          const style = selected ? selectedFill : unownedFill;
          // Tile order matters where translucent diamonds overlap at different elevations.
          if (pendingFill && pendingFill !== style) fill.fill(pendingFill);
          diamond(fill, x, y);
          pendingFill = style;
        }
        if (snapshot.surveyMode) {
          const differs = x === 0 || y === 0 || x === snapshot.course.width - 1 || y === snapshot.course.height - 1 || map[index - 1] !== parcelIndex || map[index + 1] !== parcelIndex || map[index - snapshot.course.width] !== parcelIndex || map[index + snapshot.course.width] !== parcelIndex;
          if (differs) {
            diamond(boundary, x, y);
            boundary.stroke({ width: selected ? 2.4 : 1.2, color: selected ? boundaryColor : owned.has(parcel.id) ? 0x75dc87 : 0xf4eee0, alpha: selected ? .95 : .58 });
          }
        }
      }
      if (pendingFill) fill.fill(pendingFill);
      fill.label = ESTATE_LABEL;
      boundary.label = ESTATE_LABEL;
      fill.eventMode = "none";
      boundary.eventMode = "none";
      layer.addChild(fill, boundary);
    },
    dispose: clear,
  };
}
