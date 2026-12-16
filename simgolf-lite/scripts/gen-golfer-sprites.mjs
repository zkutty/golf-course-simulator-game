// Original low-resolution character rig for the live golfer atlas.
// Run with node scripts/gen-golfer-sprites.mjs, then npm run build:atlas.
// Poses share the same feet, cup contact point, direction rows and layer names
// as golferSprites.ts. Positive inks are RGB, negative inks are tint values.
import { PNG } from "pngjs";
import { mkdirSync, writeFileSync } from "node:fs";

const out = new URL("../src/assets/sprites/golfers/", import.meta.url);
mkdirSync(out, { recursive: true });
const W = 48, H = 72;
const ink = 0x262231, navy = 0x26364c, blue = 0x446281, cream = 0xfff0cf, white = 0xfff9e6;
const steel = 0xb8cdd1, gold = 0xe9ae55;
const looks = [
  { hat: "cap", hair: 0x492a25, skin: 0xf6ac69, shade: 0xba6745, pants: 0xe3c393, seam: 0x977153, trim: navy },
  { hat: "visor", hair: 0x33202a, skin: 0xbf754c, shade: 0x844236, pants: 0x527093, seam: 0x34445d, trim: 0x803a39 },
  { hat: "bucket", hair: 0xd8caba, skin: 0xf2af83, shade: 0xbf7156, pants: 0x6a7752, seam: 0x414e3c, trim: 0x753f2e },
];
const mix = (a, b, t) => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
const move = ([x, y], dx, dy) => [x + dx, y + dy];

// Paint both layers into one index buffer. A nearer limb always knocks out the
// shirt behind it, even when the two parts go to different textures.
function canvas() {
  const pixels = new Int32Array(W * H);
  function dot([x, y], rx, ry, color) {
    for (let j = Math.ceil(y - ry); j <= y + ry; j++) {
      for (let i = Math.ceil(x - rx); i <= x + rx; i++) {
        if (((i - x) / rx) ** 2 + ((j - y) / ry) ** 2 > 1) continue;
        if (i < 0 || i >= W || j < 0 || j >= H) throw Error(`Clipped golfer at ${i},${j}`);
        pixels[j * W + i] = color;
      }
    }
  }
  function line(a, b, r, color) {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2));
    for (let i = 0; i <= n; i++) dot(mix(a, b, i / n), r, r, color);
  }
  function stroke(a, b, r, color, edge = ink) {
    line(a, b, r + 1, edge);
    line(a, b, r, color);
  }
  function oval(p, rx, ry, color, edge = ink) {
    dot(p, rx + 1, ry + 1, edge);
    dot(p, rx, ry, color);
  }
  return { pixels, dot, line, stroke, oval };
}

function face(paint, v, head, turn, away, mood, down) {
  const { dot, oval, line } = paint;
  const at = (x, y) => move(head, x, y);
  const side = turn > 0 ? 1 : -1;
  const profile = Math.abs(turn) > .88;
  if (v.hat === "visor") {
    const puff = at(-turn * 8, -5);
    oval(puff, 6.5, 6, v.hair);
    dot(move(puff, -2, -2), 3, 2, 0x664037);
    dot(move(puff, 1, 3), 3.5, 3.5, v.hair);
  }
  oval(head, 9, 9, v.hair);
  if (!away) {
    dot(at(turn * 2, 1), 8.1, 8, v.shade);
    dot(at(turn * 2.4 - .4, .5), 7.7, 7.5, v.skin);
    for (const s of [-1, 1]) {
      if (Math.abs(turn) > .4 && s === side) continue;
      const ear = at(s * (profile ? 1.7 : 7.4), 2);
      dot(ear, 2.2, 2.6, v.shade);
      dot(move(ear, -.3, -.6), 1.65, 1.8, v.skin);
      dot(at(s * (profile ? 2 : 7), -1.4), 2, 2.2, v.hair);
    }
    const gaze = turn * 5.5;
    for (const s of [-1, 1]) {
      if (profile && s === side) continue;
      const eye = at(gaze + s * (profile ? 0 : 3.1), down ? 2 : 1);
      if (mood === "sigh") line(move(eye, -1, .3), move(eye, 1, .3), .75, ink);
      else {
        dot(eye, 1.45, 2, ink);
        dot(move(eye, -.4, -.8), .72, .72, white);
      }
      line(move(eye, -1.3, -2.7), move(eye, 1, -3), .72, v.hair);
    }
    if (Math.abs(turn) > .45) dot(at(turn * 9.2, 3), 1.6, 1.4, v.skin);
    const mouth = at(turn * 6, 5.1);
    line(move(mouth, -1.5, -.3), move(mouth, 1.2, 0), .72, 0x723729);
    if (!down && mood !== "sigh") dot(move(mouth, 1.7, -.9), .8, .8, 0x723729);
    if (v.hat === "bucket") dot(at(turn * 6, 4), 3.5, 1.2, cream);
  } else if (v.hat === "visor") {
    oval(at(-turn * 4, 1), 6.6, 6.3, v.hair);
    dot(at(-turn * 4 - 2, -1), 3, 2, 0x654032);
  }
  const brim = down ? -2.9 : -4.2;
  if (v.hat === "bucket") {
    oval(at(0, -6), 8.6, 5.1, 0xe1ba79);
    dot(at(-1, -7), 7.2, 3.8, cream);
    line(at(-8, -5), at(8, -5), 1.35, -190);
    oval(at(0, brim), 11, 2.6, 0xc89457);
    dot(at(-.6, brim - 1), 10.8, 2.1, cream);
  } else {
    if (v.hat === "cap") {
      oval(at(0, -5.8), 9.2, 6.6, 0xd3ad7f);
      dot(at(-1, -6.6), 8.4, 5.6, cream);
      dot(at(-3, -8), 4, 2.5, white);
      dot(at(0, -12), 1.5, 1, v.trim);
    } else {
      for (const x of [-6, -2, 2, 6]) dot(at(x, -7 + Math.abs(x) * .32), 3.8, 4, v.hair);
      line(at(-8, -4), at(8, -4), 1.7, white);
    }
    if (!away) {
      const visor = at(turn * 6.7, brim);
      oval(visor, 7.3, 1.7, v.trim);
      dot(move(visor, 0, -.9), 7.2, 1.2, v.hat === "cap" ? cream : -234);
      dot(at(turn * 6.5, -5.5), 1.7, 1.4, -214);
    } else if (v.hat === "cap") {
      dot(at(-turn * 4, -1.6), 3.4, 1.7, v.hair);
      line(at(-turn * 4 - 3, -.6), at(-turn * 4 + 3, -.6), .85, navy);
    }
  }
}

function bag(paint, base, rim) {
  const { line, stroke, oval } = paint;
  for (const s of [-1, 1]) {
    const top = move(rim, s * 2, -9 + 2 * s);
    stroke(rim, top, .8, steel);
    stroke(top, move(top, -2, -1), 1.3, blue);
  }
  stroke(base, rim, 4.2, navy);
  line(move(base, -2, 0), move(rim, -2, 0), 1.1, blue);
  oval(rim, 4.5, 1.8, gold);
  const pocket = mix(base, rim, .36);
  oval(pocket, 4.1, 4.7, blue);
  line(move(pocket, -3, -1), move(pocket, 2, -2), .8, cream);
}

// Original stationary silhouettes. Their planted soles use the live rig's
// feet anchor; the low reading pose is authored, never a scaled idle frame.
function drawPreShotGolfer(v, pose, row, col = 0) {
  const paint = canvas();
  const { dot, line, oval, stroke } = paint;
  const a = row * Math.PI / 4;
  const turn = -Math.sin(a), depth = Math.cos(a), side = Math.cos(a), recede = Math.sin(a);
  const reading = pose === "read", leaning = pose === "lean";
  const acknowledging = pose === "ack", missing = pose === "miss";
  // A quiet greeting rises to the brim, opens briefly toward company, then
  // lowers. A missed putt releases the shoulders and lowers the gaze; feet
  // and the putter head remain planted throughout both one-shot gestures.
  const slump = missing ? [0, .65, 1, .45][col] : 0;
  // A small nod follows the hand to the brim. The palm then clears the
  // outline of even the bucket hat when drawn at normal course zoom.
  const nod = acknowledging ? [0, 1.8, .6, 0][col] : 0;
  const hip = [reading ? 24 - turn * 4 : leaning ? 22 : 24, reading ? 60 : 52];
  const chest = [hip[0] + turn * (reading ? 6 : leaning ? -2 : 1) + turn * (slump * 3 + nod * .35),
    reading ? 49 : 39 + slump * 4 + nod * .35];
  const head = move(chest, turn * (reading ? 4 : 1.5) + turn * (slump * 3.5 + nod * .55),
    reading ? -9 : -11 + slump * 3.2 + nod);
  const order = recede < 0 ? [1, -1] : [-1, 1];
  for (const s of order) {
    const foot = [24 + s * (reading ? 7 : leaning ? 5.5 : 4.5) * side
      + (reading ? -turn * (3 + s * recede * 2) : turn * (s < 0 && leaning ? -3 : 0)),
      66 - Math.max(0, -s * recede * 3)];
    // In profile, seat the pelvis behind the heels while the knees reach
    // forward: a folded thigh and slanting shin, not a smaller standing leg.
    const knee = reading ? [24 + s * side * 10 + turn * (11 + s * recede), 55 - s * recede * 2]
      : move(mix(hip, foot, .5), s * side * (leaning ? 2 : 0), 0);
    const root = move(hip, s * side * 3, 0);
    stroke(root, knee, 3.15, v.seam);
    stroke(knee, foot, 2.8, v.seam);
    line(move(root, -.7, 0), move(knee, -.7, 0), 2.4, v.pants);
    line(move(knee, -.7, 0), move(foot, -.7, -2), 2, v.pants);
    const toe = move(foot, turn * 3 + side * s * 2, .2);
    stroke(foot, toe, 2.55, v.trim);
    line(move(foot, 0, 1.8), move(toe, 0, 1.8), .85, cream);
  }
  // Keep the planted club clearly outside the torso even in profile.
  const clubSide = turn < -.35 ? 1 : -1;
  const clubHead = [24 + clubSide * (leaning ? 14 : 12), 65.5];
  const grip = [clubHead[0] - clubSide * (leaning ? 2 : 1), reading ? 49 : leaning ? 40 : 42 + slump * 3];
  stroke(grip, clubHead, .8, steel);
  line(grip, mix(grip, clubHead, .2), 1.2, navy);
  stroke(clubHead, move(clubHead, -clubSide * 3, .5), 1.3, navy);
  line(move(clubHead, 0, -.8), move(clubHead, -clubSide * 3, -.3), .6, steel);
  const width = 5 + Math.abs(side) * 2.7;
  const torso = () => {
    for (const edge of [true, false]) for (let y = chest[1] - 3; y <= hip[1]; y++) {
      const t = Math.max(0, (y - chest[1]) / (hip[1] - chest[1]));
      const x = mix(chest, hip, t)[0], radius = width * (1 - t) + 6.3 * t;
      if (edge) line([x - radius, y], [x + radius, y], 1.3, ink);
      else {
        line([x - radius, y], [x + radius, y], .72, -154);
        line([x - radius + 1, y], [x + radius - 2, y], .72, -222);
        line([x - radius + 1, y], [x - radius + 2, y], .72, -254);
      }
    }
    line(move(hip, -6, 0), move(hip, 6, 0), 1.25, 0x563628);
    if (depth > .1) {
      dot(move(hip, turn * 4, 0), 1.7, 1, gold);
      for (const s of [-1, 1]) line(move(chest, 4 * turn + s * 4, 0), move(chest, turn * 4, 4), 1.15, white);
      dot(move(chest, turn * 4, 7), .9, .9, cream);
    }
  };
  const arm = (s) => {
    const clubArm = s === clubSide;
    const screenSide = clubArm ? clubSide : -clubSide;
    const shoulder = move(chest, screenSide * (4 + Math.abs(side) * 2), s * recede * 2);
    const hand = clubArm ? grip
      : reading ? [24 - clubSide * side * 8 + turn * 4, 55]
      : missing ? move(hip, -clubSide * (7 + slump * 2) + turn * slump * 2, -1 + slump * 7)
      : leaning ? move(hip, -clubSide * 7, -1)
      : acknowledging ? [
        move(hip, -clubSide * 8, -3),
        move(head, turn * 5 - clubSide * 6, -4),
        move(head, -clubSide * 17, -7),
        move(chest, -clubSide * 11, -1),
      ][col]
      : move(head, turn * 7 - clubSide * (Math.abs(turn) > .5 ? 3 : 7), -4);
    const elbow = move(mix(shoulder, hand, .54), screenSide * (reading ? 3 : leaning ? 2 : missing && !clubArm ? 7 - 5 * slump : 7),
      !reading && !leaning && !missing && !clubArm ? 3 : 0);
    stroke(elbow, hand, 1.8, v.shade);
    line(elbow, hand, 1.35, v.skin);
    stroke(shoulder, elbow, 2.65, -207);
    line(move(shoulder, -.8, -1), move(elbow, -.8, -1), 1.25, -250);
    dot(elbow, 2.65, 1.35, cream);
    oval(hand, 2, 2, clubArm ? white : v.skin);
    if (acknowledging && !clubArm && col === 2) {
      // A small open palm, never a fist pump or a raised victory arm.
      stroke(move(hand, 0, -1), move(hand, -clubSide * .5, -3.5), 1.75, v.skin);
      dot(move(hand, clubSide * 2, -.8), 1.3, 1.5, v.skin);
      dot(move(hand, 0, -2.5), 1.3, 1.4, cream);
    }
  };
  arm(order[0]);
  torso();
  arm(order[1]);
  // Face and cap stay readable at the shipped 26 px display width.
  face(paint, v, head, turn, depth < -.2, missing ? "sigh" : "", reading || slump > .2 || nod > 1);
  if (acknowledging && (col === 1 || col === 2)) arm(-clubSide);
  if (pose === "sight") {
    // The free elbow and hand sit in front of the cap in every view. A back
    // view still shows the outer forearm reaching up to the brim.
    arm(-clubSide);
    const brow = move(head, turn * 7 - clubSide * (Math.abs(turn) > .5 ? 3 : 7), -4);
    stroke(move(brow, -2, 0), move(brow, 2, 0), 1.15, v.skin);
    line(move(brow, -1.5, -.7), move(brow, 1.5, -.7), .65, v.skin);
  }
  return paint.pixels;
}

function drawGolfer(v, anim, row, col) {
  if (["lean", "read", "sight", "ack", "miss"].includes(anim)) return drawPreShotGolfer(v, anim, row, col);
  const paint = canvas();
  const { dot, line, oval, stroke } = paint;
  const carry = anim === "walk", walk = carry || anim === "step", putt = anim === "putt";
  const shot = putt || anim === "swing";
  const cheer = anim === "cheer", sigh = anim === "mad";
  // Project a lateral axis and a forward axis. A stroke uses the target
  // direction for its lateral axis, a walk uses it for forward motion.
  const a = row * Math.PI / 4;
  // A right-handed player stands with the LEFT shoulder toward the target.
  // In screen coordinates left of (forwardX, forwardY) is (forwardY, -forwardX).
  // Project each stance independently, including views of the golfer's back.
  const turn = shot ? -Math.cos(a) : -Math.sin(a);
  const depth = shot ? -Math.sin(a) : Math.cos(a);
  const side = shot ? -Math.sin(a) : Math.cos(a);
  const recede = shot ? Math.cos(a) : Math.sin(a);
  const phase = walk ? col * Math.PI * 2 / clips[anim] : 0;
  const stride = Math.sin(phase);
  // Column 5 remains contact. The extra release and wrap keys are
  // appended so chips can still use the low takeaway and low finish.
  const full = anim === "swing";
  const finish = full && col === 7;
  const release = full && (col === 8 || col === 9);
  const pivot = finish ? 1 : release ? (col === 9 ? .75 : .4) : 0;
  const crouch = shot && !finish;
  // Pelvis starts toward the target while the chest is still closed.
  const pelvis = full ? [0, 0, -.4, -1.2, 1.5, 2, 2, 4, 3, 3.7][col] : 0;
  const sway = full ? [0, 0, -.6, -1, -.8, 0, 2, 4, 1.4, 3][col] : 0;
  const bob = walk ? Math.round(Math.cos(2 * phase)) : anim === "idle" ? -col : sigh ? [0, 1, 2, 1][col] : 0;
  const center = 24 - (shot ? turn * 5 : 0);
  const hip = [center + pelvis * side, 52 + bob + (crouch ? 1 : 0) - pivot];
  const chest = [center + (crouch ? turn * 3 : 0) + sway * side, hip[1] - (crouch ? 10 : 13)];
  const head = move(chest, crouch ? turn * 3.2 - side * sway * .65 : 0, crouch ? -9 - 2 * pivot : -11);
  const belt = v.hat === "bucket" ? 7.3 : 6.3;
  const coil = full ? [0, .09, .39, 1.05, .54, -.14, -.46, -1.33, -.72, -1.14][col] : 0;
  const shoulderAxis = side * Math.cos(coil) + turn * Math.sin(coil);
  const shoulderWidth = 5 + Math.abs(shoulderAxis) * 3;
  const bagSide = turn < -.2 ? 1 : -1;
  const rim = move(chest, bagSide * 10, 1 + stride);
  const base = move(hip, bagSide * (Math.abs(turn) > .45 ? 13 : 6), 5 - stride);
  if (carry && depth > 0) bag(paint, base, rim);

  // Plant the leading foot. Flex the passing knee, then raise the trailing heel.
  const order = recede < 0 ? [1, -1] : [-1, 1];
  for (const s of order) {
    const swing = s * stride;
    const lift = walk ? Math.max(0, s * Math.cos(phase)) * 4 : s < 0 ? 3.5 * pivot : 0;
    const x = center + s * side * (shot ? (s < 0 ? 6 - 3 * pivot : 6) : 4.2) + turn * swing * 7;
    const foot = [x, 66 - lift - Math.max(0, -s * recede * 3 - depth * swing * 3)];
    const knee = move(mix(hip, foot, .55), s * side + turn * (crouch ? 2 : lift) + (s < 0 ? side * (pivot * 3 + pelvis * .4) : 0), 0);
    const root = move(hip, s * side * 3.2, 0);
    stroke(root, knee, 3.15, v.seam);
    stroke(knee, foot, 2.8, v.seam);
    line(move(root, -.7, 0), move(knee, -.7, 0), 2.4, v.pants);
    line(move(knee, -.7, 0), move(foot, -.7, -2), 2, v.pants);
    // Keep the lead foot flared and the trail toe planted as its heel lifts.
    const toe = move(foot, turn * 3 * (1 - pivot) + side * (shot && s > 0 ? 2 : s + 3 * pivot), walk ? 0 : lift);
    stroke(foot, toe, 2.55, v.trim);
    line(move(foot, 0, 1.8), move(toe, 0, 1.8), .85, cream);
    dot(move(toe, -.4, -.9), 1.5, .85, steel);
  }

  // Full swings coil and transfer weight. A putt rocks only the shoulders.
  // Keys are [grip across, grip height, club across, club height, club reach].
  const key = putt ? [[0, 12, 0, 2, 5], [-2, 13, -6, 4.5, 6], [0, 12, 0, 2, 5], [3, 13, 7, 4.5, 6]][col]
    : [[0, 13, 0, 2, 5], [-1, 14, -3, 3, 6], [-6, 18, -16, 12, 8], [-10, 32, -14, 49, 6],
       [-4, 20, -17, 26, 7], [0, 13, 0, 2, 5], [6, 16, 13, 9, 7], [10, 35, 2, 51, 4],
       [10, 21, 17, 23, 8], [11, 27, 15, 42, 10]][col];
  function clubPoint(across, height, reach) {
    return [center + side * across + turn * reach, 69 - height + recede * across * .47];
  }
  const grip = shot && clubPoint(key[0], key[1], 10);
  const club = shot && clubPoint(key[2], key[3], key[4]);
  // The takeaway travels away from the target. The finish comes over
  // the lead shoulder. Both wrists turn with the torso in profile views.
  const high = anim === "swing" && (col === 3 || col === 7);
  if (high) {
    const lead = Math.abs(side) > .5 ? Math.sign(side) : Math.sign(turn);
    // The club wraps behind the lead shoulder on the finish. On a
    // foreshortened view, show the handle on the outside of the cap.
    if (finish) {
      grip[0] = 24 + lead * 12;
      grip[1] = 34 + recede * 2;
      club[0] = 24 - lead * 15;
      club[1] = 14 + recede * 3;
    } else {
      // Fold the right elbow, turn the left shoulder under the chin,
      // and set the shaft across the line of the shoulders.
      grip[0] = 24 - lead * 12;
      grip[1] = 30 - recede * 3;
      club[0] = 24 + lead * 10;
      club[1] = 11 + recede * 4;
    }
  }
  const shaft = shot ? Math.hypot(club[0] - grip[0], club[1] - grip[1]) || 1 : 1;
  // Left glove above the bare right hand along the shaft, even at the top.
  const handAt = s => mix(grip, club, -s * 1.7 / shaft);
  function arm(s) {
    const shoulder = move(chest, s * shoulderAxis * 6, s * (recede * 2 + coil * 1.8));
    const hand = shot ? handAt(s)
      : carry && s === bagSide ? move(chest, bagSide * 6, 5)
      : cheer && s === 1 ? move(chest, 11, [4, -2, -5, 2][col])
      : move(hip, s * side * 9 - turn * stride * s * 6 + turn * 2, -1 - Math.abs(stride) * 2);
    const slot = full && col === 4 && s < 0;
    const fold = slot ? .4 : backView ? 5.8 : shot && s === 1 ? .45 : 2.5;
    const elbow = move(mix(shoulder, hand, .52), s * side * fold - turn * 1.5, shot || cheer ? 2 : 0);
    stroke(elbow, hand, 1.8, v.shade);
    line(elbow, hand, 1.35, v.skin);
    stroke(shoulder, elbow, 2.65, -207);
    line(move(shoulder, -.8, -1), move(elbow, -.8, -1), 1.25, -250);
    dot(elbow, 2.65, 1.35, cream);
    oval(hand, 2.05, 2.1, shot && s === 1 ? white : v.skin);
  }
  const backView = shot && depth < -.2;
  const farArmBehind = !shot && Math.abs(recede) > .2;
  if (farArmBehind) arm(order[0]);
  if (backView) {
    arm(order[0]);
    arm(order[1]);
  }
  // Tapered polo, folded collar, belt, brass buckle and sleeve trim.
  for (const edge of [true, false]) for (let y = chest[1] - 3; y <= hip[1]; y++) {
    const t = Math.max(0, (y - chest[1]) / (hip[1] - chest[1]));
    const x = mix(chest, hip, t)[0], r = shoulderWidth * (1 - t) + belt * t;
    if (edge) { line([x-r, y], [x+r, y], 1.3, ink); continue; }
    line([x-r, y], [x+r, y], .72, -154);
    line([x-r+1, y], [x+r-2, y], .72, -222);
    line([x-r+1, y], [x-r+2, y], .72, -254);
  }
  line(move(hip, -belt, 0), move(hip, belt, 0), 1.25, 0x563628);
  if (depth > .1) {
    dot(move(hip, turn * 4, 0), 1.7, 1, gold);
    for (const s of [-1, 1]) line(move(chest, 4 * turn + s * 4, 0), move(chest, turn * 4, 4), 1.15, white);
    dot(move(chest, turn * 4, 7), .9, .9, cream);
  }
  if (carry) line(rim, move(hip, -bagSide * 2, -2), 1.3, navy);
  if (!farArmBehind && !backView) arm(order[0]);
  if (!backView) arm(order[1]);
  if (carry && depth <= 0) bag(paint, base, rim);
  const look = finish ? side * .8 + turn * .3 : turn;
  const drawHead = () => face(paint, v, head, look, finish ? recede < -.2 : depth < -.2, sigh ? "sigh" : "", crouch);
  if (shot) {
    const hiddenGrip = backView && Math.abs(grip[0] - chest[0]) <= 6;
    const visibleShaft = hiddenGrip ? mix(grip, club, .5) : grip;
    stroke(visibleShaft, club, .85, steel);
    if (!hiddenGrip) line(grip, mix(grip, club, .24), 1.3, navy);
    const end = move(club, club[0] < 24 ? -2.5 : 2.5, finish ? .7 : -.6);
    stroke(club, end, 1.35, navy);
    line(move(club, 0, -.7), move(end, 0, -.7), .7, steel);
    if (!backView || Math.abs(grip[0] - chest[0]) > 6) {
      oval(handAt(-1), 1.8, 1.8, v.skin);
      oval(handAt(1), 2, 1.9, white);
    }
  }
  drawHead();
  return paint.pixels;
}

const clips = { walk: 6, step: 4, idle: 2, swing: 10, putt: 4, cheer: 4, mad: 4, lean: 1, read: 1, sight: 1, ack: 4, miss: 4 };
for (const [v, look] of looks.entries()) {
  for (const [anim, cols] of Object.entries(clips)) {
    const rows = anim === "cheer" || anim === "mad" ? 1 : anim === "swing" || anim === "putt" ? 8 : 5;
    const sheets = ["", "_t"].map(() => new PNG({ width: W * cols, height: H * rows }));
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const pixels = drawGolfer(look, anim, row, col);
      pixels.forEach((color, i) => {
        if (!color) return;
        const sheet = sheets[Number(color < 0)];
        const offset = ((row * H + Math.floor(i / W)) * sheet.width + col * W + i % W) * 4;
        const rgb = color < 0 ? -color * 0x010101 : color;
        sheet.data.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], offset);
      });
    }
    sheets.forEach((sheet, layer) => writeFileSync(
      new URL(`golfer${v}_${anim}${layer ? "_t" : ""}.grid${cols}x${rows}.png`, out),
      PNG.sync.write(sheet),
    ));
  }
}
