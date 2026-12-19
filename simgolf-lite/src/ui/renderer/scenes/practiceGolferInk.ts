import { BufferImageSource, Texture, type Graphics } from "pixi.js";
import { greenHand, type GreenAction } from "../../../game/greens/ballMarker";
import { GOLFER_DISPLAY_W, GOLFER_FRAME_W } from "../../../game/render/golferSprites";
import { golferLooks, bag, canvas, cup, face, leg, mix, move, navy, polo, sleeve, steel, white,
  type Painter, type Pixel, type Portrait } from "../../../game/render/golferInk.mjs";
import type { OpeningGolferPose } from "../../../game/render/openingGolfers";
import type { GolferRenderData } from "../../../game/live/types";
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
  const upload = (shirt: number) => {
    for (let i = 0; i < paint.pixels.length; i++) {
      const ink = paint.pixels[i], rgb = ink < 0 ? shade(shirt, -ink / 255) : ink;
      pixels[i * 4] = rgb >> 16;
      pixels[i * 4 + 1] = rgb >> 8;
      pixels[i * 4 + 2] = rgb;
      pixels[i * 4 + 3] = ink ? 255 : 0;
    }
    source.update();
  };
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
        upload(kit.shirt);
        previous = key;
      }
      g.setFillStyle({ alpha: actor.opacity });
      g.texture(texture, 0xffffff, center.x - cx * scale, center.y - cy * scale, width * scale, height * scale);
    },
    respond(g: Graphics, kind: NonNullable<GolferRenderData["greenResponse"]>["kind"], progress: number, target: Point, variant: number, shirt: number) {
      const unit = GOLFER_DISPLAY_W / GOLFER_FRAME_W;
      const key = [variant, shirt, target.x, target.y, progress, { clap: 3, wince: 4, nod: 5, salute: 6 }[kind]];
      if (previous.length === key.length && key.every((v, i) => v === previous[i])) return;
      paintGreenResponse(paint, kind, progress, target, variant);
      upload(shirt);
      previous = key;
      g.clear().texture(texture, 0xffffff, -cx * unit, -cy * unit, width * unit, height * unit);
    },
    shoulderBag(g: Graphics, base: Point, progress: number, variant: number, shirt: number) {
      const unit = GOLFER_DISPLAY_W / GOLFER_FRAME_W;
      const key = [variant, shirt, base.x, base.y, progress, 2];
      if (previous.length === key.length && key.every((v, i) => v === previous[i])) return;
      paintBagPickup(paint, [cx + base.x / unit, cy + base.y / unit], progress, variant);
      upload(shirt);
      previous = key;
      g.clear().texture(texture, 0xffffff, -cx * unit, -cy * unit, width * unit, height * unit);
    },
    drawGreen(g: Graphics, action: GreenAction, target: Point, variant: number, shirt: number) {
      const unit = GOLFER_DISPLAY_W / GOLFER_FRAME_W;
      const key = [variant, shirt, target.x, target.y, action.progress, Number(action.kind === "replace")];
      if (previous.length === key.length && key.every((v, i) => v === previous[i])) return;
      paintGreenHands(paint, action, [cx + target.x / unit, cy + target.y / unit], variant);
      upload(shirt);
      previous = key;
      g.clear().texture(texture, 0xffffff, -cx * unit, -cy * unit, width * unit, height * unit);
    },
    destroy() { texture.destroy(true); },
  };
}

// Use the public sprite palette and its original foot line. A continuous
// target keeps the hand on the real cup even on fractional, sloping lies.
export function paintGreenHands(p: Painter, action: GreenAction, target: Pixel, variant: number) {
  const v = golferLooks[variant];
  const { reach, ball } = greenHand(action);
  const dx = target[0] - cx, dy = target[1] - cy;
  const length = Math.hypot(dx, dy * 2) || 1;
  const turn = dx / length, depth = dy * 2 / length;
  const side = turn < 0 ? -1 : 1;
  const hip: Pixel = [cx - 2 * turn * reach, cy - 24 + 8 * reach];
  const chest: Pixel = [cx + turn * reach * 13, cy - 40 + (16 + depth * 5) * reach];
  const head = move(chest, turn * (1 + 5 * reach), -11 + 4 * reach);
  p.pixels.fill(0);
  for (const sign of [-1, 1]) {
    const ankle: Pixel = [cx + sign * (4 + 2 * Math.abs(depth)), cy - 3 - sign * turn * 1.8];
    const knee = move(mix(ankle, hip, .48), turn * 7 * reach, 0);
    leg(p, v, move(hip, sign * 3, 0), knee, ankle, move(ankle, 4 * turn + sign, 1), sign * turn <= 0);
  }
  const grip = move(hip, -side * 10, -3 - reach * 5);
  const tip: Pixel = [cx - side * 14, cy - 2];
  p.stroke(grip, tip, .85, steel);
  p.stroke(tip, move(tip, -side * 4, 0), 1.4, navy);
  sleeve(p, v, move(chest, -side * 5, 0), move(grip, -side * 2, -6), grip, true);
  polo(p, v, hip, chest, turn, depth, 8);
  const hand = mix(move(hip, side * 8, 1), target, reach);
  const shoulder = move(chest, side * 4, 0);
  sleeve(p, v, shoulder, move(mix(shoulder, hand, .52), -side * 3, 1), hand, false);
  face(p, v, head, turn, depth < -.2, "", reach > .3);
  if (ball) p.oval(hand, 3.4, 3.4, white, navy);
  return hand;
}

// Both shoes stay planted as the player bends, takes the strap, then
// raises the rim to shoulder height. Start at the parked bag's exact heel.
export function paintBagPickup(p: Painter, base: Pixel, progress: number, variant: number) {
  const v = golferLooks[variant];
  const smooth = (t: number) => {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
  };
  const dx = base[0] - cx, dy = (base[1] - cy) * 2;
  const side = dx < 0 ? -1 : 1;
  const turn = dx / (Math.hypot(dx, dy) || 1), depth = dy / (Math.hypot(dx, dy) || 1);
  const reach = smooth(progress / .34), lift = smooth((progress - .34) / .58);
  const bend = reach * (1 - lift);
  const hip: Pixel = [cx - 2 * turn * bend, cy - 24 + 5 * bend];
  const chest: Pixel = [cx + turn * 9 * bend, cy - 40 + (12 + depth * 3) * bend];
  const heel = mix(base, move(hip, side * 12, 9), lift);
  const rim = mix(move(base, 4, -21), move(chest, side * 10, 1), lift);
  const hand = mix(move(hip, side * 9, 0), move(rim, -side * 3, 2), reach);
  const shoulder = move(chest, side * 5, 0);
  p.pixels.fill(0);
  for (const sign of [-1, 1]) {
    const ankle: Pixel = [cx + sign * 5, cy - 3 - sign * turn * 1.5];
    leg(p, v, move(hip, sign * 3, 0), move(mix(ankle, hip, .48), turn * 6 * bend, 0),
      ankle, move(ankle, turn * 4 + sign, 1), sign === side);
  }
  const brace = move(hip, -side * 9, 2);
  sleeve(p, v, move(chest, -side * 5, 0), move(brace, -side * 2, -7), brace, true);
  if (depth < 0) bag(p, heel, rim);
  polo(p, v, hip, chest, turn, depth, 8);
  if (depth >= 0) bag(p, heel, rim);
  p.line(rim, mix(move(rim, -side * 3, 7), move(hip, -side * 2, -2), lift), 1.3, navy);
  sleeve(p, v, shoulder, move(mix(shoulder, hand, .5), -side * 2, 4 + 6 * lift), hand, false);
  face(p, v, move(chest, turn * (1 + 4 * bend), -11 + 3 * bend), turn, depth < -.2, "", bend > .3);
  return { heel, rim, hand };
}

// Both soles stay planted. The gloved hand rises to the brim on a narrow
// miss, or meets the bare hand twice for a playing partner's finish.
export function paintGreenResponse(p: Painter, kind: NonNullable<GolferRenderData["greenResponse"]>["kind"], progress: number, target: Point, variant: number) {
  const v = golferLooks[variant];
  const length = Math.hypot(target.x, target.y * 2) || 1;
  const turn = target.x / length, depth = 2 * target.y / length;
  const t = Math.max(0, Math.min(1, progress));
  const lift = Math.sin(Math.min(1, t * 5, (1 - t) * 4) * Math.PI / 2);
  const wince = kind === "wince" ? lift : 0;
  const nod = kind === "nod" ? Math.sin(Math.PI * t) ** 3 : 0;
  const beat = Math.sin(Math.PI * Math.min(2, Math.max(0, (t - .2) * 3.6))) ** 2;
  const hip: Pixel = [cx - turn * wince * 2, cy - 24 + wince * 2];
  const chest: Pixel = [cx + turn * wince * 4, cy - 40 + 5 * wince - (kind === "clap" ? lift * beat : 0) + nod * 2];
  const head = move(chest, turn * (1 + 4 * wince + nod * 4), -11 + wince * 2 + nod * 3);
  p.pixels.fill(0);
  const hands: Pixel[] = [];
  for (const side of [-1, 1]) {
    const ankle: Pixel = [cx + side * 5, cy - 3 - side * turn * 1.5];
    leg(p, v, move(hip, side * 3, 0), move(mix(hip, ankle, .5), 3 * wince * turn, 0),
      ankle, move(ankle, turn * 4 + side, 1), side * turn <= 0);
  }
  polo(p, v, hip, chest, turn, depth, 8);
  face(p, v, head, turn, depth < -.2, "", wince > .4);
  for (const side of [-1, 1]) {
    const shoulder = move(chest, side * 5, 1);
    const rest = move(hip, side * 9, 1);
    const raised = kind === "clap" ? move(chest, turn * 9 + side * (9 - 8 * beat), -5 + depth * 3)
      : kind === "nod" ? move(rest, turn * 3, -3)
      : kind === "salute" ? side < 0 ? move(chest, -13 + turn * 4, -19) : move(hip, 8, -2)
      : side < 0 ? move(head, turn * 5 - 3, -3) : move(hip, 8, -2);
    const hand = mix(rest, raised, lift);
    hands.push(hand);
    sleeve(p, v, shoulder, move(mix(shoulder, hand, .5), side * (4 + 3 * lift), 7 * lift), hand, side < 0);
  }
  return hands;
}
