// Original low-resolution character rig for the live golfer atlas.
// Run with node scripts/gen-golfer-sprites.mjs, then npm run build:atlas.
// Poses share the same feet, cup contact point, direction rows and layer names
// as golferSprites.ts. Positive inks are RGB, negative inks are tint values.
import { golferLooks as looks, bag, canvas, cream, cup, face, gold, leg, mix, move, navy, polo, sleeve, steel, white } from "../src/game/render/golferInk.mjs";
import { PNG } from "pngjs";
import { mkdirSync, writeFileSync } from "node:fs";

const out = new URL("../src/assets/sprites/golfers/", import.meta.url);
mkdirSync(out, { recursive: true });
const W = 48, H = 72;
// Original stationary silhouettes. Their planted soles use the live rig's
// feet anchor; the low reading pose is authored, never a scaled idle frame.
function drawPreShotGolfer(v, pose, row, col = 0) {
  const paint = canvas(W, H);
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
    cup(paint, v, hand, tilt);
  }
}

function drawGolfer(v, anim, row, col) {
  if (["lean", "read", "sight", "ack", "miss"].includes(anim)) return drawPreShotGolfer(v, anim, row, col);
  const paint = canvas(W, H);
  const { line, oval, stroke } = paint;
  const patrol = anim === "patrol", serving = anim === "drink" || anim === "serve";
  const easy = anim === "stroll", talking = anim === "chat";
  const carry = anim === "walk" || easy || talking, walk = carry || patrol || anim === "step", putt = anim === "putt";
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
  const reach = easy ? 6.7 : carry ? 8.4 : 5.8;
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
  const bend = crouch ? (putt ? 6 : 4.5) : easy ? 4.7 : carry ? 2.8 : walk ? 1.5 : 0;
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
    const lift = walk ? Math.max(0, s * weight) * (easy ? 3.1 : carry ? 4.2 : 2.9)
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

  if (anim === "choose") {
    // Lower the bag onto its heel, steady the lip, draw one club free
    // and roll the grip into the palm. Both soles stay on the ground.
    const s = bagSide;
    const set = [0, .62, 1, 1, 1, 1][col];
    const lean = [0, 2, 3, 1, 0, 0][col];
    const top = move(chest, s * (10 + 3 * set), 2 + 7 * set);
    const heel = move(hip, s * (9 + 6 * set), 9 + 9 * set);
    const torso = move(chest, s * lean, lean);
    const crown = move(head, s * lean * 1.25, lean + 1);
    const hand = move(top, -s * [4, 2, 0, 0, 1, 9][col], [5, 0, -6, -14, -18, -5][col]);
    const stop = move(top, -s * 2, 2);
    polo(paint, v, hip, torso, turn, depth, shoulderWidth);
    sleeve(paint, v, move(torso, -s * 5, 1), move(torso, -s * 3, 10), stop, false);
    bag(paint, heel, top);
    face(paint, v, crown, col < 5 ? s * .8 : turn, depth < -.2, "", false);
    const shaftEnd = move(hand, s * [0, 0, 1, 2, 5, 13][col], [-12, -10, -6, -6, -6, -13][col]);
    stroke(hand, shaftEnd, .85, steel);
    stroke(shaftEnd, move(shaftEnd, -s * 3, -1), 1.35, navy);
    if (col >= 3) line(hand, move(hand, col === 5 ? -s * 6 : -s, col === 5 ? 6 : 11), 1.25, navy);
    sleeve(paint, v, move(torso, s * 5, 0), move(mix(torso, hand, .5), s * 7, 5), hand, true);
    return paint.pixels;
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
      : talking ? move(chest, s * (12 + weight * 1.8), 3 + stride * 2)
      : cheer && s === 1 ? move(chest, 11, [4, -2, -5, 2][col])
      : move(hip, s * side * 9 - turn * stride * s * (easy ? 5 : 8) + turn * 2, 3 - Math.abs(stride) * 3);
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
  const look = talking ? turn * .55 - bagSide * .42 : finish ? side * .8 + turn * .3 : turn;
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

const clips = { stroll: 8, chat: 8, choose: 6, drink: 19, serve: 9, patrol: 8, walk: 8, step: 6, idle: 2, swing: 10, putt: 4, cheer: 4, mad: 4, lean: 1, read: 1, sight: 1, ack: 4, miss: 4 };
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
