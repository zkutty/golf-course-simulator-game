import type { Graphics } from "pixi.js";
import type { MobilityRenderUnit } from "../../../game/m51/mobilityRender";
import { worldToIso, type IsoRotation } from "../../../game/render/iso";

/** Fine steering on bends, stable signatures on straight roads and while parked. */
export function cartHeading(unit: MobilityRenderUnit, rotation: IsoRotation): number {
  const angle = Math.atan2(unit.dirY ?? 0, unit.dirX ?? 1);
  return (Math.round(angle * 32 / Math.PI) - rotation / 90 * 16 + 128) % 64;
}

/** Draw in cart-local coordinates, back to front. The seat and roof follow
 * the road while caps and wheels keep their round silhouettes in projection. */
export function drawRidingCart(g: Graphics, unit: MobilityRenderUnit, heading: number) {
  const angle = heading * Math.PI / 32;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const at = (x: number, y: number, z = 0) => {
    const p = worldToIso((dx * x - dy * y) / 32, (dy * x + dx * y) / 32);
    return [p.x, p.y - z] as const;
  };
  type P = ReturnType<typeof at>;
  const ink = 0x273334, cream = 0xfff1ce, teal = 0x245d55;
  const line = (a: P, b: P, color: number | string, width: number) => {
    g.moveTo(...a); g.lineTo(...b); g.stroke({ width, color });
  };
  const disc = (p: P, r: number, color: number) => { g.circle(...p, r); g.fill({ color }); };
  const panel = (x: number, end: number, half: number, z: number, color: number) => {
    g.moveTo(...at(x, -half, z));
    g.lineTo(...at(end, -half, z)); g.lineTo(...at(end, half, z));
    g.lineTo(...at(x, half, z)); g.lineTo(...at(x, -half, z));
    g.fill({ color }); g.stroke({ width: 1.1, color: ink });
  };
  const side = at(0, 1)[1] < 0 ? -1 : 1;
  const front = at(1, 0)[1] >= 0;
  const wheels = (s: number) => {
    for (const x of [-9, 9]) {
      const hub = at(x, s * 7, 3);
      disc(hub, 3.8, ink); disc(hub, 1.65, 0xb8b49d);
    }
  };
  wheels(-side);
  panel(-13, 13, 8, 4, teal);
  panel(-13, 13, 8, 8, cream);
  wheels(side);
  const post = (x: number, s: number) => line(at(x, s * 7, 8), at(x - 1, s * 7, 28), ink, 1.45);
  for (const x of [-9, 8]) post(x, -side);
  const hood = () => {
    panel(6, 13, 8, 11, 0xeab858);
    for (const y of [-5, 5]) disc(at(13, y, 9), 1.3, cream);
  };
  if (!front) hood();
  line(at(-6, -6, 11), at(-6, 6, 11), 0x73513a, 5);
  for (const i of side > 0 ? [0, 1] : [1, 0]) {
    const shirt = unit.riderColors?.[i];
    if (!shirt) continue;
    const y = i ? 4 : -4, head = at(-1, y, 20);
    line(at(-2, y, 10), at(-2, y, 15), ink, 8);
    line(at(-2, y, 10), at(-2, y, 15), shirt, 6.2);
    line(at(0, y, 14), at(4, y, 12), 0xe3a16c, 1.8);
    disc(head, 4.2, ink); disc(head, 3.3, front ? 0xe7a873 : 0x59392e);
    line(at(-2, y - 2, 22), at(-2, y + 2, 22), cream, 3.5);
    line(at(0, y, 22), at(4, y, 22), i ? teal : 0xa75137, 1.8);
  }
  if (front) hood();
  for (const x of [-9, 8]) post(x, side);
  panel(-13, 10, 9, 28, teal);
  panel(-13, 10, 9, 30, cream);
}
