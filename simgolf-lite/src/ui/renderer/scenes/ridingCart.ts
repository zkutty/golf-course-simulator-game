import type { Graphics } from "pixi.js";
import type { GolferRenderData } from "../../../game/live/types";
import type { MobilityRenderUnit } from "../../../game/m51/mobilityRender";
import { worldToIso, type IsoRotation } from "../../../game/render/iso";

/** Fine steering on bends, stable signatures on straight roads and while parked. */
export function cartHeading(unit: MobilityRenderUnit, rotation: IsoRotation): number {
  const angle = Math.atan2(unit.dirY ?? 0, unit.dirX ?? 1);
  return (Math.round(angle * 32 / Math.PI) - rotation / 90 * 16 + 128) % 64;
}

interface SeatPose {
  shirt: string;
  seated: number;
  side: number;
  exitX?: number;
  exitY?: number;
}
export interface CartPose {
  seats: (SeatPose | undefined)[];
  brake: number;
  glance: number;
}

/** Pose changes come from the golfers' saved travel clock. A rider stepping
 * aboard a parked cart is depicted here, without changing the paid manifest. */
export function cartPose(unit: MobilityRenderUnit, riders: readonly GolferRenderData[], animate: boolean): CartPose {
  const seats: CartPose["seats"] = (unit.riderColors ?? []).map((shirt, i) => ({ shirt, seated: 1, side: i ? 1 : -1 }));
  let brake = 0, glance = 0;
  if (animate) for (const row of riders) {
    if (row.mobilityUnitId !== unit.id) continue;
    const transfer = row.cartTransfer;
    if (unit.state === "parked" && transfer) {
      const seat: SeatPose = { side: transfer.side, shirt: row.color, seated: Math.round(transfer.seated * 12) / 12 };
      if (transfer.exiting) {
        // Walkers already have an obstacle-safe lane. Transform that exact
        // position into the parked cart’s local frame for a seamless release.
        const angle = cartHeading(unit, 0) * Math.PI / 32;
        const dx = (row.x - unit.x) * 32, dy = (row.y - unit.y) * 32;
        seat.exitX = Math.cos(angle) * dx + Math.sin(angle) * dy;
        seat.exitY = Math.cos(angle) * dy - Math.sin(angle) * dx;
      }
      seats[transfer.seat] = seat;
    } else if (unit.riderIds[0] === row.id && !row.bridgeWaiting) {
      brake = Math.round((row.cartBrake ?? 0) * 5) / 5;
      // A short glance towards the driver, then back up the fairway.
      if (seats.length > 1 && row.presentationMinute != null) {
        const phase = (row.presentationMinute + row.id * .65) % 3.5;
        glance = Math.round(Math.max(0, 1 - Math.abs(phase - 2.4) / .55) * 4) / 4;
      }
    }
  }
  return { seats, brake, glance };
}

/** Draw in cart-local coordinates, back to front. The seat and roof follow
 * the road while caps and wheels keep their round silhouettes in projection. */
export function drawRidingCart(g: Graphics, unit: MobilityRenderUnit, heading: number, pose = cartPose(unit, [], false)) {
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
  const rack = () => {
    // Two carry bags, with a towel on the near one and irons above the rim.
    for (const s of [-side, side]) {
      const y = s * 4;
      line(at(-13, y, 7), at(-15, y, 16), ink, 5.8);
      line(at(-13, y, 7), at(-15, y, 16), s < 0 ? 0x9c4b35 : 0x346e68, 4.2);
      line(at(-15, y, 14), at(-15, y, 11), cream, 1.8);
      for (const j of [-1, 1]) {
        const iron = at(-16 + j, y + j, 20 + j * s);
        line(at(-15, y, 16), iron, ink, 1.2);
        line(iron, at(-17 + j, y + j + 1, 21 + j * s), 0xd6ddce, 1.6);
      }
      disc(at(-13, s * 6, 7), pose.brake > .15 ? 2.15 : 1.35, pose.brake > .15 ? 0xff5032 : 0x8d3128);
    }
  };
  if (front) rack(); else hood();
  line(at(-6, -6, 11), at(-6, 6, 11), 0x73513a, 5);
  line(at(4, -4, 11), at(3, -4, 15), ink, 1.7);
  line(at(3, -7, 15), at(3, -1, 15), ink, 1.8);
  for (const i of side > 0 ? [0, 1] : [1, 0]) {
    const seat = pose.seats[i];
    if (!seat) continue;
    const { seated, shirt } = seat, up = 1 - seated;
    const y = (i ? 4 : -4) * seated + (seat.exitY ?? seat.side * 14) * up;
    const x = -2 * seated + (seat.exitX ?? 0) * up;
    const tip = Math.sin(pose.brake * Math.PI) * (i ? 1.7 : 1.2);
    const lean = (i ? pose.glance : 0) * seated;
    const z = 20 + 7 * up + Math.sin(up * Math.PI) * 1.5;
    const head = at(x + 1 + tip, y - lean, z);
    // Keep the legs apart in screen space even when the road points
    // straight at the camera. Let the outside shoe land first.
    const facing = at(1, 0)[0] < 0 ? -1 : 1;
    const shift = (p: P, u: number, v: number): P => [p[0] + u, p[1] + v];
    const waist = at(x, y, z - 10 - 4 * up);
    if (up) {
      const ground = at(x, y, 6 * seated);
      for (const s of [-1, 1]) {
        const sole = shift(ground, s * 2.65, s === side ? -1 : -1 - 4 * seated);
        const toe = shift(sole, facing * 2.6, .25);
        line(shift(waist, s * 2, 0), sole, ink, 4.8);
        line(shift(waist, s * 2, 0), sole, 0x765741, 2.7);
        line(sole, toe, ink, 3.7);
        line(sole, toe, cream, 2);
      }
    }
    const neck = at(x + tip, y, z - 5);
    line(waist, neck, ink, 8 + 2 * up);
    line(waist, neck, shirt, 6.2 + 2 * up);
    if (up && front) {
      line(shift(neck, -3, 0), shift(neck, 0, 3), cream, 1.15);
      line(shift(neck, 3, 0), shift(neck, 0, 3), cream, 1.15);
    }
    const hand = at(x + 5 - up * 2, y - seat.side * 3 * up, (i ? 12 : 15) + up * 3);
    line(shift(neck, 3 * facing, 1), hand, ink, 3.8);
    line(shift(neck, 3 * facing, 1), hand, 0xe3a16c, 2);
    disc(head, 4.2 + 1.5 * up, ink);
    disc(head, 3.3 + 1.5 * up, front ? 0xe7a873 : 0x59392e);
    const w = 3.6 + 1.5 * up;
    if (front) {
      for (const s of [-1, 1]) disc(shift(head, s * 1.65 + facing - lean, .5), .72, ink);
    }
    const crown = shift(head, 0, -2 - up);
    line(shift(crown, -w, 0), shift(crown, w, 0), ink, 5 + up);
    line(shift(crown, 1 - w, 0), shift(crown, w - 1, 0), cream, 3.6 + up);
    const brim = shift(head, facing * (w + 2) - lean, -1);
    line(shift(head, -facing * w, -1), brim, ink, 2);
    line(shift(head, -facing * w, -1.5), brim, cream, 1.3);
  }
  if (front) hood(); else rack();
  for (const x of [-9, 8]) post(x, side);
  panel(-13, 10, 9, 28, teal);
  panel(-13, 10, 9, 30, cream);
}
