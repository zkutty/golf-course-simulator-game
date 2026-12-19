import type { Graphics } from "pixi.js";
import type { LandTheme } from "../../../game/models/types";
import type { Footprint } from "../../../game/render/objectPlacement";
import { worldToIso, isoDepth, TILE_W, TILE_H, type IsoRotation } from "../../../game/render/iso";
import { deckRise } from "../../../game/render/crossingSurface";
import { DEFAULT_TILE_PATH_WIDTH } from "../../../game/paths/continuousPathPlan";

const finishes = {
  parkland: { ink: 0x54351f, rail: 0xd09454, side: 0x704426, sun: 0xf6cd8e, boards: [0xc78f54, 0xd49c60, 0xbd844e, 0xd19a5f] },
  links: { ink: 0x483b2e, rail: 0xb4a17c, side: 0x71604a, sun: 0xe3d7b1, boards: [0xab936c, 0xbba781, 0xa58e6e, 0xb59e79] },
  desert: { ink: 0x653621, rail: 0xdf9e56, side: 0x854a28, sun: 0xffda94, boards: [0xcf8b49, 0xe5a260, 0xc57b41, 0xde9553] },
};

/** A longer span gains boards and posts, never a wider road. Positions are
 * world-projected, so the preview, both path ends and moving feet agree. */
export function drawCrossing(g: Graphics, kind: "bridge" | "boardwalk", fp: Footprint,
  rotation: IsoRotation, heightAt: (x: number, y: number) => number, theme: LandTheme = "parkland", shadow?: Graphics) {
  const length = Math.max(fp.w, fp.d) - 1;
  let a = { x: fp.x + .5, y: fp.y + .5 }, b = { x: fp.x + fp.w - .5, y: fp.y + fp.d - .5 };
  const depth = (p: typeof a) => isoDepth(p.x, p.y, 0, rotation);
  if (depth(a) > depth(b)) [a, b] = [b, a];
  const h0 = heightAt(a.x, a.y), h1 = heightAt(b.x, b.y);
  const start = worldToIso(a.x, a.y, h0, rotation), end = worldToIso(b.x, b.y, h1, rotation);
  const sign = Math.sign(end.x - start.x);
  const half = (t: number) => DEFAULT_TILE_PATH_WIDTH / 2 + .10 * Math.min(1, Math.min(t, 1 - t) * length * 2);
  const at = (t: number, side: number, up = 0) => [
    start.x + (end.x - start.x) * t - sign * TILE_W / 2 * side,
    start.y + (end.y - start.y) * t + TILE_H / 2 * side - deckRise(kind, length, t) - up,
  ] as const;
  const edge = (t: number, side: number, up = 0) => at(t, half(t) * side, up);
  type P = ReturnType<typeof at>;
  const face = (color: number, ...points: P[]) => { g.poly(points.flat()); g.fill({ color }); };
  const line = (a: P, b: P, color: number, width: number) => {
    g.moveTo(...a); g.lineTo(...b); g.stroke({ color, width });
  };
  g.zIndex = depth(a) - 1;
  if (shadow) {
    // Land the shadow at both approaches. Its offset over water grows
    // with the actual arch, while the low boardwalk stays close to its deck.
    const cast = (t: number, side: number) => {
      const rise = deckRise(kind, length, t);
      const [x, y] = edge(t, side, -rise);
      const offset = 1 + (kind === "bridge" ? 4 : 2) * 4*t*(1-t) + rise*.56;
      return [x+offset, y+offset*.56];
    };
    const steps = Math.max(4, Math.ceil(length * 1.5));
    const left = Array.from({length:steps+1}, (_,i) => cast(i/steps, -1));
    const right = Array.from({length:steps+1}, (_,i) => cast(1-i/steps, 1));
    shadow.poly([...left, ...right].flat());
    shadow.fill({ color: 0x142e31, alpha: .32 });
  }
  const { ink, rail, side: fascia, sun, boards: planks } = finishes[theme];
  const spans = Math.max(2, Math.round(length / 1.25)), boards = spans * 6;
  const post = (t: number, side: number, height: number) => {
    const [x, y] = edge(t, side, height);
    line(edge(t, side, -3), [x,y], ink, 4.8);
    line(edge(t, side, -1), [x,y], fascia, 2.8);
    face(sun, [x-2.8,y], [x,y-1.5], [x+2.8,y], [x,y+1.5]);
  };
  for (let i = 0; i < spans; i++) {
    const t = i / spans, u = (i+1) / spans;
    if (kind === "bridge") {
      for (const h of [5, 10]) {
        line(edge(t,-1,h), edge(u,-1,h), ink, 3.2);
        line(edge(t,-1,h+1), edge(u,-1,h+1), rail, 1.6);
      }
    }
    post(t, -1, kind === "bridge" ? 12 : 4);
  }
  post(1, -1, kind === "bridge" ? 12 : 4);
  for (let i = 0; i < boards; i++) {
    const t = i / boards, u = (i+1) / boards;
    face(fascia, edge(t,1), edge(u,1), edge(u,1,-4), edge(t,1,-4));
    face(planks[i%4], edge(t,-1), edge(u,-1), edge(u,1), edge(t,1));
    line(edge(t,-1), edge(t,1), fascia, .85);
    if (i%3 === 1) line(at(t+.18/boards,-.21), at(t+.18/boards,.08), sun, .72);
  }
  for (let i = 0; i < spans; i++) {
    const t = i / spans, u = (i+1) / spans;
    line(edge(t,1,-3), edge(u,1,-3), ink, 2);
    line(edge(t,1,1), edge(u,1,1), ink, 3);
    line(edge(t,1,2), edge(u,1,2), rail, 1.5);
    if (kind === "bridge") {
      line(edge(t,1,8), edge(u,1,8), ink, 2.6);
      line(edge(t,1,9), edge(u,1,9), rail, 1.4);
    }
    post(t, 1, kind === "bridge" ? 10 : 4);
  }
  post(1, 1, kind === "bridge" ? 10 : 4);
}
