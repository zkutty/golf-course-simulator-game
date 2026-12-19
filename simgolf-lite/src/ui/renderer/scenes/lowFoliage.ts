// Match the authored proportions at 64 pixels wide so a cold Low start can
// use the same world widths and planting anchors without fetching an atlas.
const heights = new Map<string, number>([
  ["links_bush_dune_grass", 47], ["links_bush_golden_fescue", 75],
  ["links_bush_gorse", 83], ["links_bush_heather", 73], ["links_bush_marram", 92],
  ["links_bush_salt_shrub", 37], ["links_tree_hawthorn", 42], ["links_tree_wind_pine", 64],
  ["desert_bush_agave", 78], ["desert_bush_barrel_cactus", 49], ["desert_bush_creosote", 78],
  ["desert_bush_dry_grass", 64], ["desert_bush_prickly_pear", 74], ["desert_tree_mesquite", 69],
  ["desert_tree_palo_verde", 62], ["desert_tree_palm", 73], ["desert_tree_saguaro", 128],
  ["parkland_bush_hedge", 89], ["parkland_bush_reeds", 89], ["parkland_bush_wild_shrub", 80],
  ["parkland_bush_wildflowers", 77], ["parkland_tree_birch", 75], ["parkland_tree_dogwood", 83],
  ["parkland_tree_fir", 78], ["parkland_tree_oak", 63], ["parkland_tree_pine", 94],
]);

type Point = readonly [number, number];
const meadow = [0x242f1c, 0x40592b, 0x647c31, 0x94a73c, 0xc6cb66];
const pine = [0x19291c, 0x2b4425, 0x49642d, 0x768a40, 0xa7ac50];
const sage = [0x1b3430, 0x30594b, 0x56826a, 0x81a483, 0xc1c989];
const straw = [0x4b3621, 0x85582e, 0xbd8842, 0xe7b757, 0xffdf93];
const bark = [0x33271f, 0x64412b, 0xb58451];
const bloom = [0xdb7724, 0xffbf21, 0xffeb73];

/** Draw once per frame name. The caller owns the resulting canvas texture. */
export function drawLowFoliage(canvas: HTMLCanvasElement, frame: string): boolean {
  const height = heights.get(frame);
  if (!height) return false;
  const ctx = canvas.getContext("2d");
  if (!ctx?.createImageData || !ctx.putImageData) return false;
  canvas.width = 64;
  canvas.height = height;
  const bitmap = ctx.createImageData(64, height);
  const h = height - 1;
  let seed = height;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  function dot(x: number, y: number, color: number) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || x >= 64 || y < 0 || y > h) return;
    const i = (y * 64 + x) * 4;
    bitmap.data[i] = color >>> 16;
    bitmap.data[i + 1] = (color >>> 8) & 255;
    bitmap.data[i + 2] = color & 255;
    bitmap.data[i + 3] = 255;
  }
  function oval(x: number, y: number, w: number, r: number, color: number) {
    for (let dy = -r; dy <= r; dy++) {
      const half = Math.round(w * Math.sqrt(1 - dy ** 2 / r ** 2));
      for (let dx = -half; dx <= half; dx++) dot(x + dx, y + dy, color);
    }
  }
  function line(a: Point, b: Point, color: number, radius = 0) {
    const n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))) || 1;
    for (let i = 0; i <= n; i++) {
      const x = a[0] + (b[0] - a[0]) * i / n;
      const y = a[1] + (b[1] - a[1]) * i / n;
      if (radius) oval(x, y, radius, radius, color);
      else dot(x, y, color);
    }
  }
  function sprig(x: number, y: number, width: number, depth: number, palette: number[], flowers?: number[]) {
    // Short rows of offset leaf groups leave small windows around the branch tips.
    for (let i = 0; i < width * 2; i++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand());
      const ny = Math.sin(a) * d;
      const u = x + Math.cos(a) * d * width, v = y + ny * depth;
      const shade = Math.max(0, Math.min(2, Math.floor(1.4 - ny + rand() * .8)));
      oval(u, v, 2, 2, palette[shade]);
      line([u - 2, v - 1], [u, v - 2], palette[shade + 1]);
      dot(u - 1, v - 2, palette[shade + 2]);
      if (flowers && rand() < .24) {
        oval(u, v - 2, 1, 1, flowers[0]);
        dot(u, v - 3, flowers[2]);
        dot(u - 1, v - 2, flowers[1]);
      }
    }
  }
  function wood(points: Point[], radius: number, colors = bark) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      line(a, b, colors[0], radius);
      if (radius) line(a, b, colors[1], radius - 1);
      line([a[0] - radius * .6, a[1]], [b[0] - radius * .6, b[1]], colors[2]);
    }
  }
  const name = frame.slice(frame.indexOf("_", frame.indexOf("_") + 1) + 1);
  if (name === "agave") {
    for (let i = 0; i < 24; i++) {
      const angle = ((i * 7 % 23) / 11 - 1) * 1.36;
      const size = 1 - i / 38;
      const dx = Math.sin(angle), dy = Math.cos(angle);
      const tip: Point = [32 + 31 * dx * size, h - (5 + 59 * dy) * size];
      // Shorter foreground leaves overlap the shaded side of the rosette.
      for (let j = -5; j <= 5; j++) {
        const mid: Point = [32 + 17 * dx * size + j * dy, h - (4 + 24 * dy) * size + j * dx];
        const tone = sage[j === -5 ? 4 : j < 0 ? 2 : j < 4 ? 1 : 0];
        line([32, h], mid, tone);
        line(mid, tip, tone);
      }
    }
  } else if (name === "barrel_cactus" || name === "prickly_pear") {
    const barrel = name === "barrel_cactus";
    const pads = barrel ? [[31,h-23,16,22], [14,h-12,10,12], [48,h-14,12,13]]
      : [[32,h-13,10,13], [18,h-26,9,13], [45,h-29,10,15], [32,h-40,8,12],
        [10,h-42,7,9], [21,h-51,7,10], [52,h-49,8,10], [36,h-60,7,9]];
    for (const [x,y,w,r] of pads) {
      oval(x,y,w,r,meadow[0]);
      oval(x-1,y-1,w-2,r-2,meadow[1]);
      oval(x-w*.25,y-r*.18,Math.floor(w*.61),Math.floor(r*.69),meadow[2]);
      for (let i = -2; i <= 2; i++) for (let j = 0; j <= 14; j++) {
        const a = Math.PI * j / 14;
        const px = x + Math.sin(a) * w * i * .36, py = y + Math.cos(a) * (r-1);
        if (barrel) line([px,py],[px,py+2],meadow[i < 1 ? 3 : 2]);
        if ((j+i)%3===0) dot(px-1,py,0xffe3ac);
      }
      if (barrel || y < h-36) {
        oval(x,y-r,3,2,barrel ? 0xc55922 : 0xb42e32);
        line([x-2,y-r-1],[x,y-r-2],barrel ? 0xffcf54 : 0xff8560);
      }
    }
  } else if (name === "saguaro") {
    const greens = [0x26341a,0x53732d,0xb8b949];
    wood([[31,84],[16,84],[10,76],[10,49]], 6, greens);
    wood([[32,67],[47,67],[53,60],[53,33]], 6, greens);
    wood([[32,119],[32,13]], 9, greens);
    line([10,76],[16,83],greens[2]);
    line([53,58],[47,65],greens[2]);
    line([16,83],[22,83],greens[2]);
    line([47,65],[42,65],greens[2]);
    for (const [x,top,base] of [[10,46,77],[53,30,62],[32,7,122]]) {
      for (const dx of [-2,2,5]) line([x+dx,top+4],[x+dx,base],dx === 5 ? greens[0] : 0x849337);
      for (let y = top+4; y < base; y+=5) dot(x-3,y,0xf2d37e);
    }
  } else if (name === "palm") {
    wood([[35,h-5],[33,46],[30,24]],5);
    for (let y=28; y<h-5; y+=4) line([30,y-1],[37,y+1],bark[0]);
    for (let i = 0; i < 14; i++) {
      const end = 32 + (i%2 ? -1 : 1) * (10 + 21 * Math.sin(i / 14 * Math.PI));
      const length = 8 + i * 2;
      let prev: Point = [32,24];
      for (let j=1; j<=14; j++) {
        const t = j/14;
        const p: Point = [32+(end-32)*t,24-18*Math.sin(t*Math.PI*.86)+t*(length-20)];
        line(prev,p,meadow[i < 8 ? 1 : 0],1);
        line(p,[p[0]-1,p[1]+2+rand()*6],meadow[j%2 ? 3 : 1]);
        dot(p[0],p[1]-1,meadow[4]);
        prev=p;
      }
    }
  } else if (["dune_grass","golden_fescue","marram","dry_grass","reeds","wildflowers"].includes(name)) {
    const grass = name === "dune_grass" ? sage : name === "dry_grass" || name === "golden_fescue" ? straw : meadow;
    for (let i=0; i<60; i++) {
      const dx = rand()*2-1;
      const x = 32 + dx*28, y = h * (1-(.48+.44*rand()) * (1-.48*Math.abs(dx))) + (i>39 ? h*.21 : 0);
      const root: Point = [32+dx*7+rand()*14-7,h-1];
      const tip: Point = [x,y];
      const mid: Point = [(root[0]+x)*.5+(name==="dune_grass"?-4:0),y+(h-y)*.32];
      if (i<28) line(root,mid,grass[i%3],1);
      line(root,mid,grass[i%3+(i%2)]);
      line(mid,tip,grass[i%3+2]);
      if (i%7!==0) continue;
      if (name === "wildflowers") {
        oval(x,y,4,3,i%2 ? 0xfff6dd : 0xf7b92b);
        oval(x,y,2,2,0xaa5820);
      } else if (name === "reeds") line(tip,[x,y-9],0x70391b,1);
      else if (name === "golden_fescue" || name === "marram") {
        for (let j=0; j<9; j++) line([x+j*.35,y-j],[x+j*.35+(j%2?2:-1),y-j-2],straw[j%2+3]);
      }
    }
  } else if (frame.includes("_bush_")) {
    const hedge = name === "hedge", heather = name === "heather", salt = name === "salt_shrub";
    const flowers = heather ? [0x7d405b,0xb56493,0xefabc1] : name==="gorse" || name==="creosote" ? bloom : undefined;
    const colors = salt ? sage : heather ? [0x392c2f,0x593842,0x744754,0xa66575,0xd78e9f] : meadow;
    oval(32,h-3,hedge ? 26 : 14,3,colors[0]);
    for (let i=0; i<15; i++) {
      const x = 9+(i*7%15)*3.3;
      const y = h - (hedge ? 41 : h*((heather ? .46 : .74)-.32*Math.abs(x-32)/24))*(1-.15*(i%4));
      wood([[32,h-2],[30+(x-30)*.7,h-(h-y)*.38],[x,y]],1);
      sprig(x,y,6,Math.round(h*.12),colors,flowers);
    }
    if (!hedge) for (let i=0; i<8; i++) {
      const x=12+i*5.6;
      sprig(x,h-h*(.13+rand()*.12),6,Math.round(h*.1),colors,flowers);
    }
    if (flowers && (name === "gorse" || heather)) for (let i=0; i<12; i++) {
      const x = 13+rand()*39, y=h * ((heather ? .66 : .46)+rand()*.2);
      oval(x,y,2,1,flowers[0]);
      line([x-1,y],[x+1,y-2],flowers[1]);
      dot(x,y-2,flowers[2]);
    }
    if (hedge) for (let i=0; i<21; i++) sprig(8+(i%7)*8,h-9-Math.floor(i/7)*14,6,8,meadow);
  } else if (name === "fir" || name === "pine") {
    wood([[31,h-4],[31,8]],3);
    for (let i=7; i>=0; i--) {
      const y = 10+i*(h-25)/7, span = name === "fir" ? 5+i*3 : 8+i*2.4+(i%2 ? 3 : -1);
      for (const side of [-1,1]) {
        const x = 31+side*span, base = y+span*.22;
        wood([[31,y],[x,base]],1);
        sprig((31+x)/2,base,span*.5,5,pine);
      }
    }
  } else {
    const wind = name === "wind_pine", hawthorn = name === "hawthorn", birch = name === "birch";
    const root = wind ? 6 : hawthorn ? 20 : birch ? 39 : name === "palo_verde" ? 30 : name === "mesquite" ? 28 : name === "oak" ? 34 : 32;
    const colors = wind ? pine : name === "mesquite" ? [0x38321c,0x575427,0x898035,0xb1a041,0xe1be58] : meadow;
    const flowers = name === "dogwood" || hawthorn ? [0xc79b83,0xffeee1,0xfffbee] : name === "palo_verde" ? bloom : undefined;
    const trunk = birch ? [0x443b2b,0xc5b993,0xf5ead5] : bark;
    const fork: Point = [wind ? 16 : birch ? 29 : hawthorn ? 16 : root-3, h*.65];
    wood([[root,h-4],[root+(wind ? 2 : birch ? -2 : 3),h*.84],fork,[32,h*.33]],3,trunk);
    for (const side of [-1,1]) wood([[root,h-8],[root+side*5,h-3]],1,trunk);
    const tips: Point[] = [];
    for (let i=0; i<12; i++) {
      const x = 10+((i*7)%12)*4;
      const y = h*(.16+Math.abs(x-32)*.008+(i%3)*.105) - (wind ? (x-32)*.3 : 0);
      const base: Point = [fork[0]+(x-fork[0])*.52, y+(h*.64-y)*(.32+rand()*.4)];
      wood([fork,base,[x,y]],1,trunk);
      tips.push([x,y]);
    }
    for (const [x,y] of tips) {
      sprig(x,y,8,wind ? 3 : Math.round(h*.11),colors,flowers);
    }
  }
  ctx.putImageData(bitmap, 0, 0);
  return true;
}
