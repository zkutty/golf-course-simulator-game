import type { Graphics } from "pixi.js";
import type { Point } from "../../../game/models/types";

/** The cup passes to the golfer at full reach, before the return step.
 * Local coordinates face right. Mirror the entire pose for the other side. */
export function drawHandoff(g: Graphics, at: Point, side: number, scale: number, progress: number, reducedMotion: boolean) {
  const reach = reducedMotion ? 1 : Math.sin(Math.PI * progress);
  const stride = reducedMotion ? 0 : Math.cos(progress * Math.PI) * Math.sin(progress * Math.PI * 5);
  const ink = 0x1c3031, skin = 0xce895f, cap = 0xffedc0, polo = 0xe89b39;
  const line = (x: number, y: number, u: number, v: number, width: number, color: number) =>
    g.moveTo(x, y).lineTo(u, v).stroke({ width, color, cap: "round" });
  const limb = (x: number, y: number, u: number, v: number, width: number, color: number) => {
    line(x, y, u, v, width + .52, ink);
    line(x, y, u, v, width, color);
  };
  g.clear();
  g.ellipse(0, 0, 4.6, 1.1).fill({ color: 0x192e25, alpha: .32 });
  for (const k of [-1, 1]) {
    const x = k * (1.65 + stride * 1.5);
    const y = -.7 - Math.max(0, -k * stride) * 1.4;
    const knee = x * .57 + .45;
    limb(k, -9.4, knee, -5.4, 1.85, 0x344c54);
    limb(knee, -5.4, x, y, 1.6, 0x405661);
    limb(x - .2, y, x + 1.2, y - .08, .92, cap);
  }
  const lean = reach * .9;
  limb(1.6, -14.3, 2.8, -9.1, 1.1, skin);
  g.poly([-2, -9.5, -2.2 + lean, -15.2, lean, -16, 2.1 + lean, -15, 2, -9.4])
    .fill(polo).stroke({ color: ink, width: .48, join: "round" });
  line(-1.9, -9.4, 2, -9.4, .8, ink);
  line(lean, -15.55, lean + 1.35, -14.4, .75, cap);
  g.circle(lean, -17.65, 2.05).fill(skin).stroke({ color: ink, width: .5 });
  g.ellipse(lean - 1.3, -17.72, .91, 1.43).fill(0x563929);
  g.circle(lean + 1.22, -17.87, .32).fill(ink);
  line(lean + .9, -16.68, lean + 1.56, -16.82, .3, ink);
  g.ellipse(lean, -19.26, 2.26, 1.34).fill(cap).stroke({ color: ink, width: .5 });
  limb(lean - 1, -18.97, lean + 3.19, -18.88, .63, 0x497663);
  const hand = 3.25 + 4.5 * reach, high = -10.6 - 1.8 * reach;
  const elbow = -1.25 + 4.1 * reach;
  limb(lean - 1.25, -14.5, elbow, -10.6, 1.15, skin);
  limb(lean - 1.25, -14.5, (lean - 1.25 + elbow) / 2, -12.45, 1.85, polo);
  limb(elbow, -10.6, hand, high, 1.12, skin);
  if (progress < .5 || reducedMotion) {
    g.roundRect(hand - .77, high - 2, 1.67, 2.53, .26).fill(0x60cbe3).stroke({ color: ink, width: .4 });
    line(hand - .8, high - 2, hand + .8, high - 2, .48, cap);
  }
  g.circle(hand - .4, high, .7).fill(skin);
  g.scale.set(-side * scale, scale);
  g.position.set(at.x + side * (19 - 7.8 * reach) * scale, at.y + 1);
  g.visible = true;
}
