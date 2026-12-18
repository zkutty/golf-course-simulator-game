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

// A shared three-quarter portrait. Keep the cap, cheek and neck in separate
// value bands so the head still turns visibly at the normal course zoom.
function face(paint, v, head, turn, away, mood, down) {
  const { dot, oval, line } = paint;
  const at = (x, y) => move(head, x, y);
  const profile = Math.abs(turn) > .86;
  const cap = v.hat === "cap", bucket = v.hat === "bucket";
  const light = cap ? 0xffd396 : bucket ? 0xffd4ab : 0xefab71;
  const highlight = cap ? 0x88543b : bucket ? 0xfce6c8 : 0x804438;
  const back = -turn * 5;
  if (v.hat === "visor") {
    const puff = at(-turn * 6.8, -3.5);
    oval(puff, 4.6, 4.7, v.hair);
    dot(move(puff, -1, -1.6), 3.4, 2.4, highlight);
    line(move(puff, 0, 1), move(puff, -turn * 1.7, 6.5), 2.6, v.hair);
  }
  oval(head, 6, 6.6, v.hair);
  dot(at(-1.5, -.4), 4.7, 5, highlight);
  dot(at(1, 1), 4.8, 4.7, v.hair);
  if (!away) {
    const center = turn * 1.9;
    dot(at(center, 1.4), 5.3, 5.6, v.shade);
    dot(at(center + .35 * turn, 1), 4.8, 4.9, v.skin);
    dot(at(center - 1.4, 2), 2.7, 1.6, light);
    const gaze = turn * 4.3;
    for (const s of [-1, 1]) {
      if (Math.abs(turn) > .4 && s === Math.sign(turn)) continue;
      const ear = at(s * (profile ? 1.1 : 5.1), 1.6);
      dot(ear, 1.5, 2.1, v.shade);
      dot(move(ear, -.4, -.4), 1.15, 1.45, v.skin);
      dot(move(ear, .2, -2.7), 1.5, 1.9, v.hair);
      const eye = at(gaze + s * (profile ? 0 : 2.3), down ? 2.1 : .7);
      line(move(eye, -1, -1.1), move(eye, .8, -1.4), .68, v.shade);
      if (mood === "sigh") line(move(eye, -1, .4), move(eye, .8, .6), .68, ink);
      else dot(eye, 1, 1.25, ink);
    }
    if (Math.abs(turn) > .4) {
      dot(at(turn * 6.7, 2.2), 1.15, 1.5, v.shade);
      dot(at(turn * 6.6, 1.7), 1, .95, light);
    }
    const mouth = at(turn * 4.6, down ? 5 : 4.1);
    line(move(mouth, -1, .1), move(mouth, 1, mood === "sigh" ? .55 : -.35), .6, 0x70382a);
    if (bucket) dot(move(mouth, -.15, -.85), 2.5, .9, cream);
  } else {
    line(at(-4, 4), at(3, 4), 1.2, v.hair);
    dot(at(back * .85, 1.7), 1.45, 2.1, v.skin);
  }
  const brim = down ? -1.1 : -2.6;
  if (bucket) {
    oval(at(0, -4.7), 6.7, 4.2, 0xd09451);
    dot(at(-.8, -5.6), 5.65, 3, cream);
    line(at(-5.6, -3.9), at(5.6, -3.9), 1.1, -174);
    oval(at(0, brim), 8.3, 1.85, 0xc38548);
    dot(at(-.55, brim - .55), 7.8, 1.3, cream);
  } else {
    if (cap) {
      oval(at(0, -4.55), 6.6, 4.7, 0xc49467);
      dot(at(-.8, -5.45), 5.95, 3.6, cream);
      dot(at(-2, -6), 3.2, 2.25, white);
      dot(at(0, -9), 1.25, .9, v.trim);
    } else {
      for (const x of [-4, 0, 4]) dot(at(x, -5 + Math.abs(x) * .32), 3.25, 3.5, v.hair);
      line(at(-5.8, -3.2), at(5.8, -3.2), 1.35, white);
    }
    if (!away) {
      const visor = at(turn * 5.2, brim);
      oval(visor, 5.5, 1.25, v.trim);
      dot(move(visor, -.2, -.8), 5.5, 1, cap ? cream : -234);
      dot(at(turn * 4, -4.6), 1.25, 1.2, -199);
    } else if (cap) {
      dot(at(-turn * 3, -1), 2.55, 1.45, v.hair);
      line(at(-turn * 3 - 2, -.35), at(-turn * 3 + 2, -.35), .8, navy);
    }
  }
}

function leg(paint, v, root, knee, ankle, toe, near) {
  const { stroke, dot, line } = paint;
  const sheen = v.hat === "cap" ? 0xffe3a8 : v.hat === "bucket" ? 0x99a170 : 0x80a3bd;
  // Let the knee overlap the shin. A single outer seam connects them.
  stroke(root, knee, 3.45, v.seam);
  stroke(knee, ankle, 2.7, v.seam);
  line(root, knee, 3.05, near ? v.pants : v.seam);
  line(knee, move(ankle, 0, -1.8), 2.2, near ? v.pants : v.seam);
  line(move(root, -1, 1), move(knee, -1, -.45), 1.35, near ? sheen : v.pants);
  line(move(knee, -.9, 1), move(ankle, -.8, -2.5), 1, near ? sheen : v.pants);
  line(move(ankle, -2, -2.5), move(ankle, 2, -2.5), .85, v.seam);
  stroke(ankle, toe, 2.3, v.trim);
  line(move(ankle, 0, 1.55), move(toe, 0, 1.55), .85, cream);
  line(move(ankle, -.55, -1), move(toe, -.6, -.3), 1.3, near ? white : steel);
  dot(mix(ankle, toe, .52), .85, 1, v.trim);
}

function polo(paint, v, hip, chest, turn, depth, shoulders) {
  const { dot, line, stroke } = paint;
  const belt = v.hat === "bucket" ? 7.5 : v.hat === "visor" ? 5.8 : 6.65;
  for (const edge of [true, false]) for (let y = Math.round(chest[1]) - 3; y <= Math.round(hip[1]); y++) {
    const t = Math.max(0, Math.min(1, (y - chest[1]) / (hip[1] - chest[1])));
    const x = mix(chest, hip, t)[0];
    const r = shoulders * (1 - t) + belt * t - Math.sin(t * Math.PI) * .8 - (y < chest[1] - 1 ? 1 : 0);
    if (edge) { line([x-r, y], [x+r, y], 1.18, ink); continue; }
    line([x-r, y], [x+r, y], .64, -117);
    line([x-r, y], [x+r - 2.1, y], .64, -193);
    line([x-r+.4, y], [x+r * (.5 - t * .45), y], .64, -239);
    line([x-r+1, y], [x-r+2, y], .64, -255);
  }
  const neck = move(chest, turn * 1.2, -5);
  stroke(neck, move(chest, turn * 1.9, .6), 2.6, v.shade);
  line(move(neck, -.8, 0), move(chest, turn * 1.9 - .8, 0), 1.4, v.skin);
  line(move(hip, -belt, 0), move(hip, belt, 0), 1.35, ink);
  line(move(hip, -belt+.5, -.4), move(hip, belt-.5, -.4), .8, 0x815131);
  if (depth > -.2) {
    const button = move(chest, turn * 4.2, 3);
    dot(move(hip, turn * 5, 0), 1.7, 1, gold);
    for (const s of [-1, 1]) {
      const fold = move(chest, turn * 2 + s * 4.25, -2.2);
      line(fold, button, 1.45, -120);
      line(fold, move(button, s * 1.25, -1.25), 1.14, cream);
    }
    dot(move(button, 0, 1.4), .9, .9, white);
    if (depth > .3) line(move(chest, 2 + turn * 2, 5), move(chest, 5 + turn * 2, 5), .75, -158);
  } else line(move(chest, -3, -2.3), move(chest, 3, -2.3), 1, cream);
}

function sleeve(paint, v, shoulder, elbow, hand, glove) {
  const { stroke, line, oval, dot } = paint;
  const hem = mix(shoulder, elbow, .67);
  stroke(hem, elbow, 2.1, v.shade);
  stroke(elbow, hand, 1.95, v.shade);
  line(hem, elbow, 1.6, v.skin);
  line(move(elbow, -.45, -.35), move(hand, -.35, -.35), 1.4, v.skin);
  stroke(shoulder, hem, 3.1, -141);
  line(move(shoulder, -.55, -.35), move(hem, -.45, -.35), 2.35, -222);
  dot(move(shoulder, -.8, -1.2), 2.05, 1.4, -254);
  const dx = elbow[0] - shoulder[0], dy = elbow[1] - shoulder[1];
  const scale = 2.55 / (Math.hypot(dx, dy) || 1);
  line(move(hem, dy * scale, -dx * scale), move(hem, -dy * scale, dx * scale), .85, cream);
  oval(hand, 1.95, 1.95, glove ? white : v.skin);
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
  const { dot, line, stroke } = paint;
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
  const hip = [reading ? 24 - turn * 4 : leaning ? 22 : 24, reading ? 58 : 47];
  const chest = [hip[0] + turn * (reading ? 7 : leaning ? -2 : 1) + turn * (slump * 3 + nod * .35),
    reading ? 46 : 31 + slump * 4 + nod * .35];
  const head = move(chest, turn * (reading ? 4 : 1.5) + turn * (slump * 3.5 + nod * .55),
    reading ? -11 : -10.5 + slump * 3.2 + nod);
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
    const toe = move(foot, turn * 4 + side * s * 2, .2);
    leg(paint, v, root, knee, foot, toe, s === order[1] || Math.abs(recede) < .25);
  }
  // Keep the planted club clearly outside the torso even in profile.
  const clubSide = turn < -.35 ? 1 : -1;
  const clubHead = [24 + clubSide * (leaning ? 14 : 12), 65.5];
  const grip = [clubHead[0] - clubSide * (leaning ? 2 : 1), reading ? 48 : leaning ? 37 : 40 + slump * 3];
  stroke(grip, clubHead, .8, steel);
  line(grip, mix(grip, clubHead, .2), 1.2, navy);
  stroke(clubHead, move(clubHead, -clubSide * 3, .5), 1.3, navy);
  line(move(clubHead, 0, -.8), move(clubHead, -clubSide * 3, -.3), .6, steel);
  const torso = () => polo(paint, v, hip, chest, turn, depth, 6.6 + Math.abs(side) * 2.35);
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
    sleeve(paint, v, shoulder, elbow, hand, clubArm);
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

// The cooler is worn across the body. It follows the hip through a stride
// and stays on the far side of the cup during the exchange.
function cooler(paint, hip, chest, side) {
  const { stroke, line } = paint;
  const top = move(hip, side * 9, -4);
  const across = move(top, side * 8, 0);
  stroke(move(chest, -side * 4, -1), top, 1, navy);
  for (let i = 0; i <= 7; i++) stroke(move(top, 0, i), move(across, 0, i), 1.5, 0x183f45);
  line(move(top, 0, 3), move(across, 0, 3), 2.5, 0x32847e);
  line(top, across, 1.6, cream);
  line(move(top, side * 3, 3), move(top, side * 5, 3), 1, gold);
}

// Both people face into the exchange. The two mirrored wrists meet 19
// source pixels from the centre at y=34. Only one sheet owns the cup.
function service(paint, v, vendor, col, hip, chest, head) {
  const { stroke, line, oval, dot } = paint;
  const salute = !vendor && col === 12;
  const flourish = !vendor && col === 13;
  const recoil = !vendor && (col === 14 || col === 17);
  const laugh = !vendor && (col === 15 || col === 18);
  const empty = !vendor && col >= 16;
  const drink = !vendor && (col === 7 || col === 8);
  const tilt = drink ? .9 : !vendor && (col === 6 || col === 9) ? .4 : 0;
  const turn = recoil ? -.2 : -.8;
  const lean = vendor ? [0, 1, 2, 3, 3, 2, 1, 0, 0][col] : [0, 1, 2, 3, 3, 2, 1][col] ?? 0;
  const torso = move(chest, -lean + (recoil ? 2 : 0), laugh ? 1.4 : 0);
  const crown = move(head, -lean + (recoil ? 4 : 0), (laugh ? 2 : 0) - tilt - (salute ? 1 : 0));
  const near = move(torso, -4, 0), far = move(torso, 5, .5);
  const hand = vendor
    ? [[13,43],[10,39],[7,36],[5,34],[5,34],[8,37],[12,41],[15,46],[16,49]][col]
    : [[15,49],[12,43],[8,38],[5,34],[5,34],[9,34],[13,31],[15,28],[15,28],[13,31],[12,38],[13,43]][col]
      ?? (empty ? [14,47] : [13,43]);
  const free = salute ? move(crown, -5, -2) : flourish ? [39,27] : vendor ? move(hip, 8, -1) : [34,47];
  polo(paint, v, hip, torso, turn, .55, 8);
  if (vendor) cooler(paint, hip, torso, 1);
  face(paint, v, crown, turn, false, laugh ? "sigh" : "", false);
  sleeve(paint, v, far, move(mix(far, free, .5), salute ? 7 : 2, salute ? 3 : 1), free, !vendor);
  sleeve(paint, v, near, move(mix(near, hand, .5), drink ? -3 : -1.6, 4), hand, false);
  if (vendor ? col < 4 : col >= 4 && !empty) {
    const rim = move(hand, tilt * 2, -5);
    stroke(move(hand, -tilt, 1), rim, 2.25, 0x216073);
    line(hand, rim, 1.9, 0x60cbe3);
    line(move(rim, -2.4, -tilt), move(rim, 2.4, tilt), .95, white);
    oval(move(hand, .8, 0), 1.8, 1.45, v.skin);
    dot(move(hand, 0, -.45), .9, .6, cream);
  }
}

function drawGolfer(v, anim, row, col) {
  if (["lean", "read", "sight", "ack", "miss"].includes(anim)) return drawPreShotGolfer(v, anim, row, col);
  const paint = canvas();
  const { line, oval, stroke } = paint;
  const patrol = anim === "patrol", serving = anim === "drink" || anim === "serve";
  const carry = anim === "walk", walk = carry || patrol || anim === "step", putt = anim === "putt";
  const shot = putt || anim === "swing";
  const cheer = anim === "cheer", sigh = anim === "mad";
  // Project a lateral axis and a forward axis. A stroke uses the target
  // direction for its lateral axis, a walk uses it for forward motion.
  const a = (serving ? 1 : row) * Math.PI / 4;
  // A right-handed player stands with the LEFT shoulder toward the target.
  // In screen coordinates left of (forwardX, forwardY) is (forwardY, -forwardX).
  // Project each stance independently, including views of the golfer's back.
  const turn = shot ? -Math.cos(a) : -Math.sin(a);
  const depth = shot ? -Math.sin(a) : Math.cos(a);
  const side = shot ? -Math.sin(a) : Math.cos(a);
  const recede = shot ? Math.cos(a) : Math.sin(a);
  const phase = walk ? col * Math.PI * 2 / clips[anim] : 0;
  // The push-off, passing and heel strike keys use a narrower step
  // beside the cup. The bag lags the shoulders by part of a beat.
  const stride = Math.sin(phase);
  const weight = walk ? Math.cos(phase) : 0;
  const reach = carry ? 8.4 : 5.8;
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
  const bob = walk ? Math.round(-Math.cos(2 * phase) * (carry ? 1 : .55)) : anim === "idle" ? -col : sigh ? [0, 1, 2, 1][col] : 0;
  // Stand off the ball. The club head, rather than the centre of the
  // golfer's stance, belongs at the frame's contact point (24, 67).
  const offset = putt ? 11 : full ? 9 : 0;
  const center = 24 - turn * offset;
  const rock = putt ? [0, -1.4, 0, 1.65][col] : 0;
  const hip = [center + (pelvis + weight * .9) * side, 47 + bob + (crouch ? 2 : 0) - pivot];
  const bend = crouch ? (putt ? 6 : 4.5) : carry ? 2.8 : walk ? 1.5 : 0;
  const chest = [center + turn * bend + (sway - weight * .65) * side,
    hip[1] - (crouch ? (putt ? 11 : 13) : 16)];
  const head = move(chest, crouch ? turn * 4 - side * sway * .65 + side * rock * .35 : turn * 1.2, crouch ? -8.6 - 2 * pivot : -10.5);
  const coil = full ? [0, .09, .39, 1.05, .54, -.14, -.46, -1.33, -.72, -1.14][col] : 0;
  const shoulderAxis = side * Math.cos(coil) + turn * Math.sin(coil);
  const shoulderWidth = 6.6 + Math.abs(shoulderAxis) * 2.35;
  const bagSide = turn < -.2 ? 1 : -1;
  const rim = move(chest, bagSide * 10, 1.5 + Math.sin(phase - .46));
  const base = move(hip, bagSide * (Math.abs(turn) > .45 ? 13 : 6), 9 - stride);
  if (carry && depth > 0) bag(paint, base, rim);

  // Plant the leading foot. Flex the passing knee, then raise the trailing heel.
  const order = recede < 0 ? [1, -1] : [-1, 1];
  for (const s of order) {
    const swing = s * stride;
    const lift = walk ? Math.max(0, s * weight) * (carry ? 4.2 : 2.9)
      : anim === "serve" && ((col === 1 && s === -1) || (col === 7 && s === 1)) ? 2.8
      : s < 0 ? 3.5 * pivot : 0;
    const x = center + s * side * (shot ? (s < 0 ? 6 - 3 * pivot : 6) : 4.2) + turn * swing * reach;
    const foot = [x, 66 - lift - Math.max(0, -s * recede * 3 - depth * swing * 3)];
    const knee = move(mix(hip, foot, .55), s * side + turn * (crouch ? 3.3 : lift * 1.25) + (s < 0 ? side * (pivot * 3 + pelvis * .4) : 0), 0);
    const root = move(hip, s * side * 3.2, 0);
    // A raised heel rolls toward the target, with the toe still planted.
    const toe = move(foot, turn * 4 * (1 - pivot) + side * (shot && s > 0 ? 2 : s + 3 * pivot),
      walk ? lift * .45 : lift);
    leg(paint, v, root, knee, foot, toe, s === order[1] || Math.abs(recede) < .25);
  }

  if (serving) {
    service(paint, v, anim === "serve", col, hip, chest, head);
    return paint.pixels;
  }
  // Full swings coil and transfer weight. A putt rocks only the shoulders.
  // Keys are [grip across, grip height, club across, club height, club reach].
  const key = putt ? [[0, 12, 0, 2, 5], [-2, 13, -6, 4.5, 6], [0, 12, 0, 2, 5], [3, 13, 7, 4.5, 6]][col]
    : [[0, 13, 0, 2, 5], [-1, 14, -3, 3, 6], [-6, 18, -16, 12, 8], [-10, 32, -14, 49, 6],
       [-4, 20, -17, 26, 7], [0, 13, 0, 2, 5], [6, 16, 13, 9, 7], [10, 35, 2, 51, 4],
       [10, 21, 17, 23, 8], [11, 27, 15, 42, 10]][col];
  function clubPoint(across, height, reach) {
    // Keep clearance from the shoes as the shaft moves across the body.
    const outward = reach + offset - 5;
    return [center + side * across + turn * outward, 69 - height + recede * across * .47];
  }
  const grip = shot && clubPoint(key[0], key[1] + (putt ? 3 : 2), putt ? 4.5 : 6);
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
    const shoulder = move(chest, s * (shoulderAxis * 6.6 - turn * stride * 1.8), s * (recede * 2 + coil * 1.8 + stride * .65 - rock));
    const hand = shot ? handAt(s)
      : patrol && s === bagSide ? move(hip, bagSide * 8, -3)
      : carry && s === bagSide ? move(chest, bagSide * 6, 7)
      : cheer && s === 1 ? move(chest, 11, [4, -2, -5, 2][col])
      : move(hip, s * side * 9 - turn * stride * s * 8 + turn * 2, 3 - Math.abs(stride) * 3);
    const slot = full && col === 4 && s < 0;
    const fold = slot ? .4 : backView ? 5.8 : shot && s === 1 ? .45 : 2.5;
    const elbow = move(mix(shoulder, hand, .52), s * side * fold - turn * 1.5, shot || cheer ? 2 : 0);
    sleeve(paint, v, shoulder, elbow, hand, shot && s === 1);
  }
  const backView = shot && depth < -.2;
  const farArmBehind = !shot && Math.abs(recede) > .2;
  if (farArmBehind) arm(order[0]);
  if (backView) {
    arm(order[0]);
    arm(order[1]);
  }
  polo(paint, v, hip, chest, turn, depth, shoulderWidth);
  if (carry) line(rim, move(hip, -bagSide * 2, -2), 1.3, navy);
  if (!farArmBehind && !backView) arm(order[0]);
  if (!backView) arm(order[1]);
  if (carry && depth <= 0) bag(paint, base, rim);
  if (patrol) cooler(paint, hip, chest, bagSide);
  const look = finish ? side * .8 + turn * .3 : turn;
  const drawHead = () => face(paint, v, head, look, finish ? recede < -.2 : depth < -.2, sigh ? "sigh" : "", crouch);
  if (shot) {
    const hiddenGrip = backView && Math.abs(grip[0] - chest[0]) <= 5;
    const visibleShaft = hiddenGrip ? mix(grip, club, .5) : grip;
    stroke(visibleShaft, club, .85, steel);
    if (!hiddenGrip) line(grip, mix(grip, club, .24), 1.3, navy);
    const end = move(club, putt ? (turn < 0 ? -3 : 3) : club[0] < 24 ? -2.5 : 2.5, finish ? .7 : -.6);
    stroke(club, end, 1.35, navy);
    line(move(club, 0, -.7), move(end, 0, -.7), .7, steel);
    if (!hiddenGrip) {
      oval(handAt(-1), 1.8, 1.8, v.skin);
      oval(handAt(1), 2, 1.9, white);
    }
  }
  drawHead();
  return paint.pixels;
}

const clips = { drink: 19, serve: 9, patrol: 8, walk: 8, step: 6, idle: 2, swing: 10, putt: 4, cheer: 4, mad: 4, lean: 1, read: 1, sight: 1, ack: 4, miss: 4 };
for (const [v, look] of looks.entries()) {
  for (const [anim, cols] of Object.entries(clips)) {
    const rows = anim === "serve" || anim === "drink" || anim === "cheer" || anim === "mad" ? 1 : anim === "swing" || anim === "putt" ? 8 : 5;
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
