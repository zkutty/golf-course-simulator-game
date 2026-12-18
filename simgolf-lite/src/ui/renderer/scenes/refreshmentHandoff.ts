import { vendorStyle } from "../../../game/live/vendorRapport";
import { Container, Sprite, type Graphics } from "pixi.js";
import { getGolferFrame, golfersAtlasReady } from "../../../render/atlas";
import { facingOctant, octantRow, golferFrameName, GOLFER_ANIM_COLS, GOLFER_DISPLAY_W,
  GOLFER_FEET_Y, GOLFER_FRAME_H, GOLFER_FRAME_W, type GolferPose } from "../../../game/render/golferSprites";
import { CUP_TRANSFER_PROGRESS, handoffReach, serviceFrames } from "./golferRefreshment";
import { advanceGroundedWalkPhase, groundedGolferFrame } from "../../../game/render/golferGrounding";
import { worldToIso, type IsoRotation } from "../../../game/render/iso";

/** The cup passes to the golfer at full reach, before the return step.
 * Local coordinates face right. Mirror the entire pose for the other side. */
function drawVendor(g: Graphics, step: number, away: boolean, progress?: number, character: ReturnType<typeof vendorStyle> = "neighbor", contact?: { x: number; y: number }) {
  const reach = progress === undefined ? 0 : handoffReach(progress);
  const stride = step * 1.65;
  const ink = 0x1c3031, skin = character === "charmer" ? 0x9d694b : 0xce895f;
  const cap = character === "charmer" ? 0xfcece6 : 0xffedc0;
  const polo = character === "oldTimer" ? 0x903f51 : character === "charmer" ? 0x447ca2 : 0xe89b39;
  const hair = character === "oldTimer" ? 0xc9d1c5 : 0x563929;
  const line = (x: number, y: number, u: number, v: number, width: number, color: number) =>
    g.moveTo(x, y).lineTo(u, v).stroke({ width, color, cap: "round" });
  const limb = (x: number, y: number, u: number, v: number, width: number, color: number) => {
    line(x, y, u, v, width + .52, ink);
    line(x, y, u, v, width, color);
  };
  g.clear();
  g.ellipse(0, 0, 4.6, 1.1).fill({ color: 0x192e25, alpha: .32 });
  for (const k of [-1, 1]) {
    const x = k * (1.1 + stride);
    const y = -.7 - Math.max(0, -k * stride) * .9;
    const knee = x * .57 + .45;
    limb(k, -9.4, knee, -5.4, 1.85, 0x344c54);
    limb(knee, -5.4, x, y, 1.6, 0x405661);
    limb(x - .2, y, x + 1.2, y - .08, .92, cap);
  }
  const lean = reach * .9 + Math.abs(step) * .3;
  limb(1.6, -14.3, 2.2 - stride, -9.1, 1.1, skin);
  g.poly([-2, -9.5, -2.2 + lean, -15.2, lean, -16, 2.1 + lean, -15, 2, -9.4])
    .fill(polo).stroke({ color: ink, width: .48, join: "round" });
  line(-1.9, -9.4, 2, -9.4, .8, ink);
  line(lean, -15.55, lean + 1.35, -14.4, .75, cap);
  if (character === "charmer") g.ellipse(lean - 2, -17.1, 1, 2.1).fill(hair).stroke({ color: ink, width: .4 });
  g.circle(lean, -17.65, 2.05).fill(skin).stroke({ color: ink, width: .5 });
  g.ellipse(lean - (away ? .32 : 1.3), -17.72, away ? 1.84 : .91, 1.43).fill(hair);
  if (!away) {
    g.circle(lean + 1.22, -17.87, .32).fill(ink);
    if (character === "oldTimer") {
      line(lean + .65, -18.4, lean + 1.75, -18.35, .45, hair);
      line(lean + .8, -16.4, lean + 1.75, -16.55, .55, hair);
    }
    line(lean + .9, -16.68, lean + 1.56, -16.82, .3, ink);
  }
  if (character !== "charmer") g.ellipse(lean, -19.26, 2.26, 1.34).fill(cap).stroke({ color: ink, width: .5 });
  else line(lean - 1.7, -18.8, lean + 1.8, -18.8, .7, cap);
  limb(lean - 1, -18.97, lean + 3.19, -18.88, .63, 0x497663);
  // The insulated satchel stays visible between customers.
  line(lean + .8, -15, -3.3, -10, .75, ink);
  const pack = -11.6 - .35 * Math.abs(step);
  g.roundRect(-5.4, pack, 4.6, 4.05, .6).fill(character === "oldTimer" ? 0x685047 : 0x327774).stroke({ color: ink, width: .55 });
  g.roundRect(-5.5, pack - .48, 4.8, 1.14, .28).fill(0xfff3cb).stroke({ color: ink, width: .35 });
  line(-3.8, pack + 1.54, -2.5, pack + 1.54, .66, cap);
  const hand = progress === undefined ? 1 + stride : 3.25 + ((contact?.x ?? 7.75) - 3.25) * reach;
  const high = progress === undefined ? -8.8 - Math.abs(stride) * .36 : -10.6 + ((contact?.y ?? -12.4) + 10.6) * reach;
  const elbow = -1.25 + 4.1 * reach + stride * .38;
  limb(lean - 1.25, -14.5, elbow, -10.6, 1.15, skin);
  limb(lean - 1.25, -14.5, (lean - 1.25 + elbow) / 2, -12.45, 1.85, polo);
  limb(elbow, -10.6, hand, high, 1.12, skin);
  if (progress !== undefined && progress < CUP_TRANSFER_PROGRESS) {
    g.roundRect(hand - .77, high - 2, 1.67, 2.53, .26).fill(0x60cbe3).stroke({ color: ink, width: .4 });
    line(hand - .8, high - 2, hand + .8, high - 2, .48, cap);
  }
  g.circle(hand - .4, high, .7).fill(skin);
}

export interface VendorPose {
  id: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  distance: number;
  moving?: boolean;
  handoffProgress?: number;
  /** Shared contact in course pixels relative to these planted feet. */
  contact?: { x: number; y: number };
}

/** Keep the cooler on the far side of an offer. A stopped attendant
 * settles into the empty-handed stance at the end of the service clip. */
export function vendorPose(f: Pick<VendorPose, "dx" | "dy" | "moving" | "handoffProgress">,
  rotation: IsoRotation, reduced: boolean, phase: number): GolferPose {
  if (f.handoffProgress != null || f.moving === false || reduced) {
    const col = f.handoffProgress == null ? GOLFER_ANIM_COLS.serve - 1
      : serviceFrames(f.handoffProgress, reduced).serve;
    return { anim: "serve", col, row: 0, mirror: worldToIso(f.dx, f.dy, 0, rotation).x > 0 };
  }
  const stride = Math.floor(phase * GOLFER_ANIM_COLS.patrol) % GOLFER_ANIM_COLS.patrol;
  return { anim: "patrol", col: stride, ...octantRow(facingOctant(f.dx, f.dy, rotation)) };
}

/** The patrol and the golfers use the same authored faces, feet, sleeves
 * and gait. An insulated shoulder bag distinguishes staff at playing scale. */
function staffSprites(id: string, shadow: Graphics, scale: number) {
  const role = vendorStyle(id);
  const variant = role === "oldTimer" ? 2 : role === "charmer" ? 1 : 0;
  const holder = new Container();
  holder.eventMode = "none";
  holder.label = "beverage-vendor-" + id;
  const base = new Sprite(), tint = new Sprite();
  base.anchor.set(.5, GOLFER_FEET_Y / GOLFER_FRAME_H);
  tint.anchor.copyFrom(base.anchor);
  tint.tint = [0xe89b39, 0x4288ad, 0x9d4454][variant];
  shadow.ellipse(1, .8, 7.5, 2.8).fill({ color: 0x10291f, alpha: .25 });
  holder.addChild(shadow, base, tint);
  const size = GOLFER_DISPLAY_W / GOLFER_FRAME_W * scale / 1.65;
  let previous = "";
  let phase = 0, lastMs = 0;
  let lastPoint: { x: number; y: number } | null = null;
  function draw(f: VendorPose, rotation: IsoRotation, reduced: boolean, nowMs: number) {
    const moving = !reduced && f.moving !== false && f.handoffProgress == null;
    const point = { x: f.distance, y: 0 };
    const next = advanceGroundedWalkPhase(phase, lastPoint, point, moving ? "walk" : null, 1 / 1.05, nowMs - lastMs);
    if (!lastPoint || !moving || next !== phase) lastMs = nowMs;
    lastPoint = point;
    phase = next;
    const pose = vendorPose(f, rotation, reduced, phase);
    const frame = golferFrameName(variant, pose, false);
    if (frame !== previous) {
      const a = getGolferFrame(frame), b = getGolferFrame(golferFrameName(variant, pose, true));
      if (!a || !b) return false;
      base.texture = a;
      tint.texture = b;
      previous = frame;
    }
    holder.scale.set(pose.mirror ? -size : size, size);
    shadow.scale.set(1 / size);
    return true;
  }
  return { holder, draw };
}

/** One world-space actor per on-duty staff ID. Walking animation follows
 * distance, so an idle vendor or a paused game holds its last pose. */
export function createVendorScene(layer: Container, createGraphics: () => Graphics, scale: number) {
  const staff = new Map<string, { ink: Graphics; pose?: string; art?: ReturnType<typeof staffSprites> }>();
  function retire(actor: { ink: Graphics; art?: ReturnType<typeof staffSprites> }) {
    actor.ink.parent?.removeChild(actor.ink);
    actor.ink.destroy();
    const body = actor.art?.holder;
    body?.parent?.removeChild(body);
    body?.destroy({ children: true });
  }
  function hideActor(actor: { ink: Graphics; art?: ReturnType<typeof staffSprites> }) {
    actor.ink.visible = false;
    if (actor.art) actor.art.holder.visible = false;
  }
  function hide() {
    for (const actor of staff.values()) hideActor(actor);
  }
  function reset() {
    for (const actor of staff.values()) retire(actor);
    staff.clear();
  }
  function tick(frames: readonly VendorPose[], rotation: IsoRotation, height: (x: number, y: number) => number,
    reduced: boolean, bounds?: { left: number; right: number; top: number; bottom: number }, nowMs = performance.now()) {
    for (const [id, actor] of staff) {
      if (frames.some(frame => frame.id === id)) continue;
      retire(actor);
      staff.delete(id);
    }
    for (const f of frames) {
      const { screen, depth } = groundedGolferFrame(f.x, f.y, rotation, height);
      let actor = staff.get(f.id);
      if (bounds && (screen.x < bounds.left || screen.x > bounds.right || screen.y < bounds.top || screen.y > bounds.bottom)) {
        if (actor) hideActor(actor);
        continue;
      }
      if (!actor) {
        const ink = createGraphics();
        ink.label = "beverage-vendor-" + f.id;
        ink.eventMode = "none";
        layer.addChild(ink);
        actor = { ink };
        staff.set(f.id, actor);
      }
      if (!actor.art && golfersAtlasReady()) {
        const art = staffSprites(f.id, createGraphics(), scale);
        actor.art = art;
        layer.addChild(art.holder);
      }
      if (actor.art) {
        const { holder, draw } = actor.art;
        holder.visible = draw(f, rotation, reduced, nowMs);
        if (holder.visible) {
          actor.ink.visible = false;
          holder.position.set(screen.x, screen.y);
          holder.zIndex = depth;
          continue;
        }
      }
      const { ink } = actor;
      const dir = worldToIso(f.dx, f.dy, 0, rotation);
      const pass = f.handoffProgress == null ? undefined : reduced
        ? f.handoffProgress < CUP_TRANSFER_PROGRESS ? 0 : 1 : f.handoffProgress;
      const contact = f.contact && { x: f.contact.x / (dir.x < 0 ? -scale : scale), y: f.contact.y / scale };
      const step = reduced ? 0 : pass !== undefined
        ? Math.sin(Math.PI * Math.min(1, pass / .24)) - Math.sin(Math.PI * Math.min(1, (1 - pass) / .21))
        : f.moving === false ? 0 : Math.round(Math.sin(f.distance * Math.PI * 2 / .74) * 12) / 12;
      const pose = step + "/" + (dir.y < 0) + "/" + pass + "/" + contact?.x + "/" + contact?.y;
      if (actor.pose !== pose) {
        drawVendor(ink, step, dir.y < 0, pass, vendorStyle(f.id), contact);
        actor.pose = pose;
      }
      ink.scale.set(dir.x < 0 ? -scale : scale, scale);
      ink.position.set(screen.x, screen.y);
      ink.zIndex = depth;
      ink.visible = true;
    }
  }
  return { tick, reset, hide };
}
