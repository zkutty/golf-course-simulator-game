import type { BedArt } from "./flowerBedArt";

/** Fixed 64 × 48 logical pixels. Paint back to front, with light on the left
 * face of every leaf and vessel. The camera mirrors a finished sprite. */
export function drawCoastalDesertArt(ctx: CanvasRenderingContext2D, art: BedArt) {
  const spent = art.stage === "spent", bloom = art.stage === "bloom";
  const desert = art.plant === "desert-xeric-bed" || art.plant === "desert-succulent-planter";
  const planter = art.plant === "links-coastal-planter" || art.plant === "desert-succulent-planter";

  function oval(color: string, x: number, y: number, w: number, h: number, tilt = 0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, tilt, 0, Math.PI * 2);
    ctx.fill();
  }
  function face(color: string, ...points: number[]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.fill();
  }

  // Tilted stone chips and darker soil in the gaps between plant crowns.
  function mulch() {
    oval(desert ? "#784429" : "#453123", 32, 33, 24, 10.5);
    oval(desert ? "#cd9258" : "#695333", 31, 32, 23.5, 9.5);
    for (let i = 0; i < 57; i++) {
      const a = i * 2.4, r = Math.sqrt((i + 1) / 57);
      const x = 32 + 22 * r * Math.cos(a), y = 32 + 9 * r * Math.sin(a);
      const w = i % 5 ? .8 : 2.2;
      oval(desert ? "#8e512f" : "#342c21", x, y + .6, w + .3, w * .58);
      oval(desert ? i % 3 ? "#e1a963" : "#ffdb97" : "#a28859", x - .3, y, w, w * .55);
    }
  }

  // A broad, fired-clay bowl with a turquoise slip band. At normal zoom
  // keep the bright rim separate from the pale paving underneath.
  function bowl() {
    oval("#4c3027", 32, 40, 14, 5.2);
    face("#743221", 11,26, 53,26, 46,40, 40,43, 32,44, 23,43, 18,40);
    face("#bb4f2c", 12,26, 45,28, 41,40, 36,43, 26,43, 19,39);
    face("#ef8744", 13,27, 26,30, 28,42, 22,40, 19,38);
    face("#ffad5b", 15,29, 19,30, 22,38, 20,37);
    // A row of stamped triangles just below the glaze.
    for (const [x,y] of [[20,35],[25,36],[30,37],[35,37],[40,36],[45,35]]) {
      face("#87382a", x-2,y, x+2,y, x, y+2.5);
      face("#f6bd73", x-1.5,y, x+1.5,y, x, y+1.5);
    }
    oval("#482f25", 32, 28, 21, 7.3);
    oval("#317972", 32, 27, 20.5, 7);
    oval("#7bd2ab", 28, 26, 16.5, 7.4);
    oval("#7f3626", 32, 24.5, 22, 7.9);
    oval("#ffb770", 32, 23, 22, 7.4);
    oval("#6e3823", 32, 23.5, 18, 5.5);
    oval("#392c22", 33, 24.5, 16, 4.7);
  }

  // Hooped driftwood tub, drawn stave by stave so the exposed ends read
  // as timber when the player's preview is reduced to one tile.
  function tub() {
    oval("#292522", 32, 38, 17, 7);
    for (let i = -5; i < 5; i++) {
      const u = i / 5, v = u + .2, lip = (t: number) => Math.sqrt(Math.max(0, 1 - t * t)) * 6;
      const x = 32 + u * 20, y = 21 + lip(u), right = 32 + v * 20;
      face("#493528", x, y, right + .6, 21 + lip(v), 32 + v * 17, 39 + lip(v), 32 + u * 17, 39 + lip(u));
      face(i > 1 ? "#735637" : i % 2 ? "#bf955e" : "#dab377",
        x + .6, y, right, 21 + lip(v), 32 + v * 17, 38 + lip(v), 33 + u * 17, 38 + lip(u));
      if (i < 2) face("#ffe3a1", x + .6, y, x + 1.7, y, 33 + u * 17, 37 + lip(u));
    }
    for (const [y,w] of [[25,20],[34,18.5]]) {
      for (const [dy, color] of [[0,"#222e30"],[-1,"#536867"],[-2,"#a9bbad"]] as const) {
        ctx.beginPath();
        ctx.ellipse(32,y + dy,w,6,0,0,Math.PI);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    oval("#f6ce88", 32, 20, 20, 7);
    oval("#443526", 32, 20, 17.5, 5.5);
  }

  function rosette(x: number, y: number, size: number) {
    const dark = spent ? "#474123" : "#123e36";
    const mid = spent ? "#a38546" : "#418977";
    const light = spent ? "#e6be6b" : "#a2dcb3";
    oval("#563b29", x + 1, y, 11 * size, 3.6 * size);
    for (const [dx,dy] of [[-14,-10],[12,-12],[-7,-18],[5,-19],[0,-22],[-14,-4],[15,-6],[-8,-11],[6,-13],[-6,2],[9,1],[1,-8]]) {
      const tx = x + dx * size, ty = y + dy * size;
      const mx = x + dx * .49 * size, my = y + dy * .39 * size;
      const w = 3.5 * size, slant = dx * .21 * size;
      face(dark, x, y + size, mx - w, my - slant, tx, ty, mx + w, my + slant);
      face(mid, x, y, mx - w * .74, my - slant * .7, tx, ty, mx + w * .65, my + slant * .6);
      face(light, mx - w * .8, my - slant, tx, ty, mx, my);
      face("#f6dc89", tx, ty, mx - w, my - slant, mx - w * .75, my - slant);
    }
  }
  function spire(x: number, y: number, h: number, lean: number) {
    face("#394722", x - .9, y, x + lean, y - h, x + .9, y);
    for (let i = 4; i >= 0; i--) {
      const tx = x + lean * (1 - i * 1.35 / h) + (i % 2 ? .8 : -.8);
      const ty = y - h + i * 1.35;
      oval(desert ? "#b12e22" : "#642e68", tx, ty, 1.85, 1.5);
      oval(desert ? "#ff922a" : "#de71b6", tx - .35, ty - .4, 1.35, 1.1);
      oval(desert ? "#ffdd5a" : "#ffd6ed", tx - .6, ty - .8, .85, .65);
    }
  }
  function heath(x: number, y: number, size: number) {
    oval(spent ? "#522f28" : "#1e3024", x, y, size * 10, size * 4.4);
    const shades = spent ? ["#955034","#d58348","#f0b264"] : ["#486331","#84a044","#c3ce71"];
    for (let i = 0; i < 20; i++) {
      const u = ((i * 7) % 20) - 10;
      const px = x + u * size, py = y + (i * .23 - 2) * size;
      const h = (6 + (i * 3 + x) % 5 + (10 - Math.abs(u)) * .54) * size;
      const dx = (2 + (i * 5) % 4) * size;
      face(spent ? "#66322b" : "#253f24", px - 2, py, px + dx, py - h, px + 2, py);
      for (let j = 1; j <= 5; j++) {
        const sx = px + dx * j / 6, sy = py - h * j / 6;
        oval(shades[j > 3 ? (i % 3 ? 1 : 2) : i % 2], sx, sy, 1.85 * size, .98 * size, j % 2 ? -.7 : .45);
      }
      if (bloom && i % 4 === 1) spire(px, py - 2, h + 2, dx + 1);
    }
  }
  if (desert) {
    if (planter) {
      bowl();
      if (bloom) spire(38, 24, 20, 8);
      rosette(29, 23, .96);
      rosette(41, 26, .56);
    } else {
      mulch();
      if (bloom) {
        spire(18, 31, 21, -4);
        spire(42, 33, 27, 3);
        spire(48, 32, 17, 6);
      }
      rosette(24, 30, .94);
      rosette(44, 34, .8);
      rosette(28, 39, .53);
    }
  } else if (planter) {
    tub();
    // Wind-bent fescue with a pair of oat-coloured seedheads.
    for (let i = 0; i < 17; i++) {
      const x = 22 + i, tip = x + (i - 5) * .9, y = 3 + (i * 7) % 12;
      face(spent ? "#ad6c42" : i % 2 ? "#5b7d48" : "#a6bc64", x - 2, 23, (x + tip) / 2 - 2, y + 4, tip, y, x + 2, 23);
      if (i === 3 || i === 12) {
        face("#827935", x - .6, 22, tip - .5, y, tip + .4, y, x + .6, 22);
        oval("#f6da87", tip, y, 1.25, 3, .45);
      }
    }
    heath(24, 22, .75);
    heath(37, 24, .84);
  } else {
    mulch();
    for (const [x,y,size] of [[21,29,.95],[35,28,1.22],[47,33,.92],[17,35,.8],[32,37,1.06]]) heath(x,y,size);
  }
}
