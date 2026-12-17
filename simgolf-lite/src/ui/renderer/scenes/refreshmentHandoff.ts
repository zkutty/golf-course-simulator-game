import type { Graphics } from "pixi.js";
import type { Point } from "../../../game/models/types";

/** Shared, clock-driven service pose. The caller owns visibility and placement. */
export function drawHandoff(attendant: Graphics, at: Point, side: number, scale: number, progress: number, reducedMotion: boolean) {
  const reach = reducedMotion ? 1 : Math.sin(Math.PI * progress);
  const stride = reducedMotion ? 0 : 1.7 * Math.sin(progress * Math.PI * 4);
  const hand = 5 + 7 * reach;
  attendant.clear();
  attendant.ellipse(0, 0, 6, 1.8).fill({ color: 0x192e25, alpha: .32 });
  for (const k of [-1, 1]) attendant.moveTo(k, -8).lineTo(k * (2 + stride), -1)
    .stroke({ width: 2.6, color: 0x353846, cap: "round" });
  attendant.roundRect(-3.5, -15, 7, 9, 2).fill(0xeea13b);
  attendant.circle(0, -18, 3.2).fill(0xbc7d50);
  attendant.roundRect(-3.6, -22, 9, 3.8, 1).fill(0xffedc0);
  attendant.moveTo(1, -13).lineTo(hand, -10 - reach * 2).stroke({ width: 2.3, cap: "round", color: 0xbc7d50 });
  attendant.roundRect(hand - 1.8, -15 - reach * 2, 3.6, 5, .7).fill(0xf8fcf5);
  attendant.scale.set(-side * scale, scale);
  attendant.position.set(at.x + side * (24 - 7 * reach) * scale, at.y + 2);
  attendant.visible = true;
}
