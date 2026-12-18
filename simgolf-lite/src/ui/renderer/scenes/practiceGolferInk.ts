import { BufferImageSource, Texture, type Graphics } from "pixi.js";
import { bag, canvas, cup, face, leg, mix, move, navy, polo, sleeve, steel, white,
  type Painter, type Pixel, type Portrait } from "../../../game/render/golferInk.mjs";
import type { OpeningGolferPose } from "../../../game/render/openingGolfers";
import type { Point } from "../../../game/models/types";
import type { openingGolferKit } from "../../openingGolferKit";

type Kit = ReturnType<typeof openingGolferKit>;
export type Contact = Point & { reach: number };

// Same pixel density as a practice attendant. The larger transparent border
// lets a real club arc extend beyond the fixed 48 x 72 public stance.
export const PRACTICE_FRAME = { scale: .6, width: 104, height: 132, cx: 52, cy: 108 } as const;
const { scale, width, height, cx, cy } = PRACTICE_FRAME;
const shade = (color: number, amount: number) =>
  (Math.round((color >> 16) * amount) << 16) | (Math.round(((color >> 8) & 255) * amount) << 8)
  | Math.round((color & 255) * amount);

/** Reproject the retained joints onto the public artist's pixel grid. The
 * ball, clubhead, foot contacts and vendor hand stay in course coordinates. */
export function paintPracticeGolfer(p: Painter, actor: OpeningGolferPose, kit: Kit,
  sip: number, contact: Contact | undefined, hasCup: boolean) {
  const { center, feet, look, arms, bag: clubs } = actor;
  const at = (point: Point, lower = 0): Pixel =>
    [cx + (point.x - center.x) / scale, cy + (point.y - center.y + lower) / scale];
  const v: Portrait = { ...kit, shade: shade(kit.skin, .71), light: kit.skin,
    trim: kit.shade, seam: kit.crease, sheen: kit.pants };
  const hip = at(actor.waist, 5.4), chest = at(actor.chest, 7.2), head = at(actor.head, 5.6);
  const turn = Math.max(-1, Math.min(1, look.x / 45));
  const depth = look.y / 22.6;
  const far = feet[0].ankle.depth < feet[1].ankle.depth ? 0 : 1;
  const carry = () => {
    if (!clubs) return;
    const rim = at(clubs.rim, 2);
    p.line(at(clubs.strap, 7.2), rim, 1.3, navy);
    bag(p, at(clubs.base), rim);
  };
  p.pixels.fill(0);
  if (clubs && clubs.rim.depth <= 0) carry();
  for (const i of [far, 1 - far]) {
    const foot = feet[i];
    const ankle = at(foot.ankle, -1.8);
    const toe = at(foot.toe, -1.8);
    // Don't drag the toe along the grass through the passing phase.
    toe[1] = Math.min(toe[1], ankle[1] + 1.7);
    leg(p, v, at(foot.hip, 5.4), at(foot.knee, 2.6), ankle, toe, i !== far);
  }

  const serving = !!contact || hasCup;
  const side = turn < 0 ? -1 : 1;
  const arm = (i: number) => {
    const a = arms[i];
    const shoulder = at(a.shoulder, 7.2);
    let elbow = at(a.elbow, 5.8);
    let hand = at(a.hand, 4.8);
    if (serving && i === 0) {
      hand = mix(move(hip, side * 9, -1), move(head, side * 6, 9), sip);
      if (contact) hand = mix(hand, at(contact), contact.reach);
      elbow = move(mix(shoulder, hand, .52), side * 3.5, 4);
    }
    sleeve(p, v, shoulder, elbow, hand, i === 1);
    if (serving && i === 0 && hasCup) cup(p, v, hand, -side * sip);
  };
  const front = (i: number) => (serving && i === 0) || arms[i].shoulder.depth >= actor.chest.depth;
  if (!front(0)) arm(0);
  if (!front(1)) arm(1);
  polo(p, v, hip, chest, turn, depth, 6.6 + 2.35 * Math.min(1, Math.abs(arms[0].shoulder.x - arms[1].shoulder.x) / 10));
  if (front(1)) arm(1);
  if (clubs && clubs.rim.depth > 0) carry();
  if (front(0) && !serving) arm(0);
  if (actor.club && !serving) {
    const grip = at(actor.grip, 4.8), end = at(actor.club);
    const tip = move(end, end[0] < grip[0] ? -2.6 : 2.6, -.6);
    const hidden = depth < -.2 && Math.abs(grip[0] - chest[0]) < 5;
    p.stroke(hidden ? mix(grip, end, .5) : grip, end, .85, steel);
    p.stroke(end, tip, 1.35, navy);
    p.line(move(end, 0, -.7), move(tip, 0, -.7), .7, steel);
    if (!hidden) p.oval(at(arms[1].hand, 4.8), 2, 1.9, white);
  }
  if (actor.recoveredBall && !serving) {
    const ball = at(arms[0].hand, 4.8);
    p.oval(ball, 3.5, 3.5, navy);
    p.oval(ball, 2.5, 2.5, white);
  }
  face(p, v, head, turn, depth < -.2, actor.reaction === "disappointed" ? "sigh" : "",
    !!actor.club && actor.watch < .5 && !actor.gait && !serving);
  if (serving) arm(0);
}

/** One reusable, pixel drawing surface per player. The scene still
 * draws its ball last, including a putt rolling directly past a shoe. */
export function practiceFigure() {
  const paint = canvas(width, height, false);
  const pixels = new Uint8Array(width * height * 4);
  const source = new BufferImageSource({ resource: pixels, width, height, format: "rgba8unorm" });
  source.style.scaleMode = "linear";
  const texture = new Texture({ source });
  // Compare the actual projected joints, including a partner's independent
  // gesture. Reusing an unchanged pose avoids repainting during a pause.
  let previous: number[] = [];
  return {
    draw(g: Graphics, actor: OpeningGolferPose, kit: Kit, sip: number, contact: Contact | undefined, hasCup: boolean) {
      const { center } = actor;
      const key = [kit.shirt, actor.look.x, actor.look.y, Number(actor.reaction === "disappointed"),
        Number(actor.watch < .5), Number(!!actor.recoveredBall), Number(!!actor.gait), center.x, center.y, sip, Number(hasCup), contact?.reach ?? 0];
      const add = (point: Point & { depth?: number }) => key.push(point.x, point.y, point.depth ?? 0);
      add(actor.head);
      add(actor.chest);
      add(actor.waist);
      for (const a of actor.arms) { add(a.shoulder); add(a.elbow); add(a.hand); }
      for (const f of actor.feet) { add(f.hip); add(f.knee); add(f.ankle); add(f.toe); }
      if (actor.bag) { add(actor.bag.base); add(actor.bag.rim); add(actor.bag.strap); }
      if (actor.club) { add(actor.grip); add(actor.club); }
      if (contact) add(contact);
      if (previous.length !== key.length || key.some((value, i) => value !== previous[i])) {
        paintPracticeGolfer(paint, actor, kit, sip, contact, hasCup);
        for (let i = 0; i < paint.pixels.length; i++) {
          const ink = paint.pixels[i], rgb = ink < 0 ? shade(kit.shirt, -ink / 255) : ink;
          pixels[i * 4] = rgb >> 16;
          pixels[i * 4 + 1] = rgb >> 8;
          pixels[i * 4 + 2] = rgb;
          pixels[i * 4 + 3] = ink ? 255 : 0;
        }
        source.update();
        previous = key;
      }
      g.setFillStyle({ alpha: actor.opacity });
      g.texture(texture, 0xffffff, center.x - cx * scale, center.y - cy * scale, width * scale, height * scale);
    },
    destroy() { texture.destroy(true); },
  };
}
