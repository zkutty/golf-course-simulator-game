// Shared by the offline sprite generator and the articulated practice pair.
// Positive values are RGB. Negative values shade the guest's polo colour.
const ink = 0x262231, navy = 0x26364c, blue = 0x446281, cream = 0xfff0cf, white = 0xfff9e6;
const steel = 0xb8cdd1, gold = 0xe9ae55;
const mix = (a, b, t) => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
const move = ([x, y], dx, dy) => [x + dx, y + dy];

// Paint both layers into one index buffer. A nearer limb always knocks out the
// shirt behind it, even when the two parts go to different textures.
function canvas(W, H, strict = true) {
  const pixels = new Int32Array(W * H);
  function dot([x, y], rx, ry, color) {
    for (let j = Math.ceil(y - ry); j <= y + ry; j++) {
      for (let i = Math.ceil(x - rx); i <= x + rx; i++) {
        if (((i - x) / rx) ** 2 + ((j - y) / ry) ** 2 > 1) continue;
        if (i < 0 || i >= W || j < 0 || j >= H) {
          if (strict) throw Error(`Clipped golfer at ${i},${j}`);
          continue;
        }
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
  const light = v.light ?? (cap ? 0xffd396 : bucket ? 0xffd4ab : 0xefab71);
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
    dot(at(-.8, -5.6), 5.65, 3, (v.cap ?? cream));
    line(at(-5.6, -3.9), at(5.6, -3.9), 1.1, -174);
    oval(at(0, brim), 8.3, 1.85, 0xc38548);
    dot(at(-.55, brim - .55), 7.8, 1.3, (v.cap ?? cream));
  } else {
    if (cap) {
      oval(at(0, -4.55), 6.6, 4.7, 0xc49467);
      dot(at(-.8, -5.45), 5.95, 3.6, (v.cap ?? cream));
      dot(at(-2, -6), 3.2, 2.25, white);
      dot(at(0, -9), 1.25, .9, v.trim);
    } else {
      for (const x of [-4, 0, 4]) dot(at(x, -5 + Math.abs(x) * .32), 3.25, 3.5, v.hair);
      line(at(-5.8, -3.2), at(5.8, -3.2), 1.35, white);
    }
    if (!away) {
      const visor = at(turn * 5.2, brim);
      oval(visor, 5.5, 1.25, v.trim);
      dot(move(visor, -.2, -.8), 5.5, 1, cap ? (v.cap ?? cream) : -234);
      dot(at(turn * 4, -4.6), 1.25, 1.2, -199);
    } else if (cap) {
      dot(at(-turn * 3, -1), 2.55, 1.45, v.hair);
      line(at(-turn * 3 - 2, -.35), at(-turn * 3 + 2, -.35), .8, navy);
    }
  }
}

function leg(paint, v, root, knee, ankle, toe, near) {
  const { stroke, dot, line } = paint;
  const sheen = v.sheen ?? (v.hat === "cap" ? 0xffe3a8 : v.hat === "bucket" ? 0x99a170 : 0x80a3bd);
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

function cup(paint, v, hand, tilt) {
  const { stroke, line, oval, dot } = paint;
  const rim = move(hand, tilt * 2, -5);
  stroke(move(hand, -tilt, 1), rim, 2.25, 0x216073);
  line(hand, rim, 1.9, 0x60cbe3);
  line(move(rim, -2.4, -tilt), move(rim, 2.4, tilt), .95, white);
  oval(move(hand, .8, 0), 1.8, 1.45, v.skin);
  dot(move(hand, 0, -.45), .9, .6, cream);
}

export { bag, canvas, cream, cup, face, gold, ink, leg, mix, move, navy, polo, sleeve, steel, white };

export const golferLooks = [
  { hat: "cap", hair: 0x492a25, skin: 0xf6ac69, shade: 0xba6745, pants: 0xe3c393, seam: 0x977153, trim: navy },
  { hat: "visor", hair: 0x33202a, skin: 0xbf754c, shade: 0x844236, pants: 0x527093, seam: 0x34445d, trim: 0x803a39 },
  { hat: "bucket", hair: 0xd8caba, skin: 0xf2af83, shade: 0xbf7156, pants: 0x6a7752, seam: 0x414e3c, trim: 0x753f2e },
];
