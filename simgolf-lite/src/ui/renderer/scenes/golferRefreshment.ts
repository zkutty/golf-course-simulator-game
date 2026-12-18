import { isoToWorld, worldToIso, type IsoRotation } from "../../../game/render/iso";
import type { Refreshment } from "../../../game/live/courseEncounters";
import type { Graphics } from "pixi.js";

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const ease = (n: number) => { const t = clamp(n); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const CUP_TRANSFER_PROGRESS = .30;

/** The same reach drives both actors. A single cup changes hands at contact. */
export function handoffReach(progress: number) {
  return progress <= CUP_TRANSFER_PROGRESS ? ease(progress / CUP_TRANSFER_PROGRESS)
    : 1 - ease((progress - CUP_TRANSFER_PROGRESS) / .22);
}

/** The practice clock centres its receipt in a shorter handoff window.
 * Remap each half separately so a visible cup never precedes a sale. */
export function practiceServiceProgress(progress: number) {
  return progress < .5 ? progress * 2 * CUP_TRANSFER_PROGRESS
    : CUP_TRANSFER_PROGRESS + (progress - .5) * 2 * (1 - CUP_TRANSFER_PROGRESS);
}

/** Contact occupies the last reaching frame on both sheets. Each phase
 * uses the same unrounded clock so the cup cannot vanish or double up. */
export function serviceFrames(progress: number, reduced: boolean, reaction?: Refreshment["reaction"]) {
  const p = clamp(progress);
  const held = p >= CUP_TRANSFER_PROGRESS;
  const reach = Math.min(3, Math.floor(p / CUP_TRANSFER_PROGRESS * 4));
  if (reduced) return held ? { serve: 8, drink: 11 } : { serve: 0, drink: 0 };
  // The return heel lifts during the actual step back (.79–1), while
  // the vendor stays planted beside the golfer throughout the sip.
  const serve = !held ? reach : p < .36 ? 4 : p < .43 ? 5 : p < .52 ? 6
    : p >= .835 && p < .95 ? 7 : 8;
  let drink = !held ? reach : p < .38 ? 4 : p < .45 ? 5 : p < .53 ? 6 : p < .64 ? 7
    : p < .72 ? 8 : p < .79 ? 9 : p < .86 ? 10 : 11;
  if (reaction && p >= .86 && p < .98) {
    drink = { salute: 12, flourish: 13, doubleTake: 14, chuckle: 15 }[reaction];
  }
  return { serve, drink };
}

/** One step into reach, then back to the exact patrol position. The vendor
 * stands beside the cup rather than reaching across a tile or hiding a
 * golfer behind the satchel. Use the same grounded point for both hands. */
export function handoffStep(vendor: { x: number; y: number }, guest: { x: number; y: number },
  rotation: IsoRotation, progress: number) {
  const delta = worldToIso(vendor.x - guest.x, vendor.y - guest.y, 0, rotation);
  const across = (delta.x < 0 ? -1 : 1) * 21;
  const depth = 0;
  const offset = isoToWorld(across - delta.x, depth - delta.y, rotation);
  const blend = ease(progress / .24) * ease((1 - progress) / .21);
  return { x: vendor.x + offset.x * blend, y: vendor.y + offset.y * blend };
}

export interface RefreshmentPose {
  phase: "receive" | "lift" | "sip" | "lower" | "settle";
  hand: { x: number; y: number };
  ownsCup: boolean;
  tilt: number;
  nod: number;
  tip: number;
  flourish: number;
  lookBack: number;
  chuckle: number;
}

/** All coordinates are course pixels, with planted feet at (0,0) and the
 * attendant to the right. No wall clock, random state, or saved animation. */
export function golferRefreshmentPose(progress: number, id: number, reduced: boolean,
  reaction: boolean | Refreshment["reaction"], contact = { x: 12, y: -20 }): RefreshmentPose {
  const p = clamp(Number.isFinite(progress) ? progress : 0);
  if (reduced) return { phase: "settle", hand: { x: 6, y: -16 }, ownsCup: p >= CUP_TRANSFER_PROGRESS, tilt: 0, nod: 0, tip: 0, flourish: 0, lookBack: 0, chuckle: 0 };
  const variation = ((id * 2654435761) >>> 8) % 3;
  const mouth = { x: 4.1 + variation * .22, y: -18.2 };
  const rest = { x: 6.2, y: -12.6 };
  let hand: { x: number; y: number };
  let phase: RefreshmentPose["phase"];
  if (p < .38) {
    const reach = ease(p / CUP_TRANSFER_PROGRESS);
    hand = { x: mix(rest.x, contact.x, reach), y: mix(rest.y, contact.y, reach) };
    phase = "receive";
  } else if (p < .56) {
    const lift = ease((p - .38) / .18);
    hand = { x: mix(contact.x, mouth.x, lift), y: mix(contact.y, mouth.y, lift) - Math.sin(lift * Math.PI) * 1.4 };
    phase = "lift";
  } else if (p < .72) {
    hand = mouth;
    phase = "sip";
  } else if (p < .88) {
    const lower = ease((p - .72) / .16);
    hand = { x: mix(mouth.x, rest.x, lower), y: mix(mouth.y, rest.y, lower) };
    phase = "lower";
  } else { hand = rest; phase = "settle"; }
  const tilt = ease((p - .53) / .06) * (1 - ease((p - .69) / .07)) * (.68 + variation * .07);
  const nod = tilt * .75;
  const finish = p >= .88 ? Math.sin(clamp((p - .88) / .12) * Math.PI) : 0;
  const tip = reaction === true || reaction === "salute" ? finish : 0;
  return { phase, hand, ownsCup: p >= CUP_TRANSFER_PROGRESS, tilt, nod, tip,
    flourish: reaction === "flourish" ? finish : 0,
    lookBack: reaction === "doubleTake" ? finish : 0,
    chuckle: reaction === "chuckle" ? finish * Math.sin((p - .88) / .12 * Math.PI * 4) * .55 : 0 };
}

const looks = [
  { hair: 0x492a25, skin: 0xf6ac69, shade: 0xba6745, pants: 0xe3c393, trim: 0x26364c },
  { hair: 0x33202a, skin: 0xbf754c, shade: 0x844236, pants: 0x527093, trim: 0x803a39 },
  { hair: 0xd8caba, skin: 0xf2af83, shade: 0xbf7156, pants: 0x6a7752, trim: 0x753f2e },
];

/** A service-only continuation of the atlas rig: matching outfit/skin/hat,
 * shoulders and soles. The free hand tips the brim after the drink is down. */
export function drawGolferRefreshment(g: Graphics, pose: RefreshmentPose, variant: number, shirt: number, away: boolean) {
  const v = looks[variant % looks.length]!;
  const ink = 0x262231, cream = 0xfff0cf;
  const line = (x: number, y: number, u: number, w: number, width: number, color: number) =>
    g.moveTo(x, y).lineTo(u, w).stroke({ width, color, cap: "round" });
  const limb = (x: number, y: number, u: number, w: number, width: number, color: number) => {
    line(x, y, u, w, width + .75, ink); line(x, y, u, w, width, color);
  };
  g.clear();
  for (const side of [-1, 1]) {
    limb(side * 1.7, -9.6, side * 2.8, -5.2, 2.6, v.pants);
    limb(side * 2.8, -5.2, side * 2.5, -1.8, 2.2, v.pants);
    limb(side * 2.5, -1.6, side * 2.5 + 1.5, -1.5, 2, v.trim);
    line(side * 2.5 - .2, -.6, side * 2.5 + 2, -.6, .65, cream);
  }
  // The held club stays grounded throughout; the brim tip never swings it.
  limb(-6.4, -14, -8.4, -1, .65, 0xb8cdd1);
  limb(-8.4, -1, -10.1, -.8, 1, v.trim);
  g.poly([-3.2, -9.8, -4.2, -17.5, -.8, -19.1, 3.7, -17.4, 3.3, -9.8])
    .fill(shirt).stroke({ color: ink, width: .55, join: "round" });
  line(-3.1, -9.8, 3.2, -9.8, .8, 0x563628);
  if (!away) {
    line(-2.3, -17.8, 0, -16, .85, cream); line(0, -16, 2, -17.8, .85, cream);
    g.circle(.7, -14.6, .4).fill(cream);
  }
  const headX = pose.nod * .6 - pose.lookBack * 2, headY = -23 + pose.nod + pose.chuckle - pose.flourish * .4;
  if (variant === 1) g.ellipse(headX - 3.2, headY - 2, 3.4, 3.5).fill(v.hair).stroke({ color: ink, width: .6 });
  g.ellipse(headX, headY, 5, 5).fill(away ? v.hair : v.skin).stroke({ color: ink, width: .7 });
  if (!away) {
    g.ellipse(headX - 3.8, headY, 1.35, 3.6).fill(v.hair);
    g.circle(headX + 2.4, headY - .3, .75).fill(ink);
    g.circle(headX + 2.2, headY - .6, .23).fill(cream);
    g.circle(headX + 4.7, headY + 1, .75).fill(v.skin);
    line(headX + 2.1, headY + 2.6, headX + 3.7, headY + 2.3, .45, 0x723729);
  }
  const brimY = headY - 2.5 - pose.tip * .8;
  if (variant === 2) {
    g.ellipse(headX, headY - 3.5 - pose.tip, 4.8, 2.6).fill(cream).stroke({ color: ink, width: .6 });
    g.ellipse(headX, brimY, 6.1, 1.35).fill(cream).stroke({ color: ink, width: .6 });
    line(headX - 4.1, headY - 3.7 - pose.tip, headX + 4, headY - 3.7 - pose.tip, .7, shirt);
  } else {
    if (variant === 0) g.ellipse(headX, headY - 3.4 - pose.tip, 5, 3.4).fill(cream).stroke({ color: ink, width: .6 });
    else line(headX - 4.1, brimY - .8, headX + 3.5, brimY - .8, 1, cream);
    limb(headX - 1.8, brimY, headX + (away ? 2 : 6.8), brimY - pose.tip * .8, 1.1, cream);
  }
  // Free arm rests on the club; the voluntary finish reaches the brim.
  const freeX = mix(-6.4, headX + 4.3, pose.tip) - pose.flourish * 4,
    freeY = mix(-14, brimY - .5, pose.tip) - pose.flourish * 5;
  limb(-3.3, -17.3, -6.1, -13.8 - pose.tip * 5, 2.1, shirt);
  limb(-6.1, -13.8 - pose.tip * 5, freeX, freeY, 1.5, v.skin);
  g.circle(freeX, freeY, 1).fill(v.skin);
  if (pose.flourish > .4) line(freeX, freeY, freeX - 1, freeY - 1.8, .8, v.skin);
  const elbowX = Math.max(5.8, pose.hand.x * .64 + 2), elbowY = (pose.hand.y - 17) / 2 + 2.3;
  limb(3.3, -17.3, elbowX, elbowY, 2.1, shirt);
  limb(elbowX, elbowY, pose.hand.x, pose.hand.y, 1.5, v.skin);
  if (pose.ownsCup) {
    // Tilt the entire cup around the gripping hand, keeping the rim at the
    // mouth during the sip rather than sliding a detached icon upward.
    const c = Math.cos(-pose.tilt), s = Math.sin(-pose.tilt);
    const at = (x: number, y: number) => [pose.hand.x + x * c - y * s, pose.hand.y + x * s + y * c];
    g.poly([...at(-1.3, -3), ...at(1.7, -3), ...at(1.2, 1.2), ...at(-.9, 1.2)])
      .fill(0x60cbe3).stroke({ color: ink, width: .5, join: "round" });
    const rimA = at(-1.3, -3), rimB = at(1.7, -3);
    line(rimA[0], rimA[1], rimB[0], rimB[1], .7, cream);
  }
  g.circle(pose.hand.x - .4, pose.hand.y, .9).fill(v.skin).stroke({ color: v.shade, width: .3 });
}
