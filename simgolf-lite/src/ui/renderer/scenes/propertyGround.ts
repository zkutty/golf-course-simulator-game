import type { Graphics } from "pixi.js";
import type { PropertyAsset } from "../../../game/property/types";
import { worldToIso, type IsoRotation } from "../../../game/render/iso";

export function propertyBuildings(asset: PropertyAsset) {
  const {kind,tier,width,height} = asset;
  const count = kind === "houses" ? Math.min(8,3+tier) : kind === "condos" ? Math.min(4,1+tier)
    : kind === "cottages" ? Math.min(6,2+tier) : 1;
  // Keep a service walk along the west edge. Centre an incomplete row
  // instead of leaving the last dwelling isolated in the corner.
  const columns = count > 3 ? Math.ceil(count/2) : kind === "condos" ? 2 : count;
  const rows = Math.ceil(count/columns);
  const span = count > 1 ? Math.max(width*.6,width-1.36) : width;
  return Array.from({length:count}, (_,index) => {
    const row = Math.floor(index/columns);
    const filled = Math.min(columns,count-row*columns);
    return {
      index, columns, rows, row, cellWidth: span/columns,
      u: width/2 + (index%columns-(filled-1)/2)*span/columns,
      v: height*(row+(rows===1 ? .44 : .5))/rows,
    };
  });
}

/** Keep practice structures aligned with the persisted placement orientation. */
export function practiceVertical(asset: PropertyAsset) {
  const p = asset.route?.points;
  if (!p?.length) return false;
  const end = p[p.length-1];
  return Math.abs(end.y-p[0].y) > Math.abs(end.x-p[0].x);
}

/** Fit the edging inside the paid parcel, on its existing display plane.
 * Frontages rotate with the site. No extra world objects or walking routes. */
export function drawPropertyGround(
  g: Graphics, asset: PropertyAsset, elevation: number, rotation: IsoRotation, dry: boolean, coastal = false, detail = false,
  heightAt?: (x:number,y:number)=>number,
) {
  const { x, y, width: w, height: h, kind, category } = asset;
  if (!asset.enabled || asset.constructionDaysRemaining) return;
  const at = (u: number, v: number) => worldToIso(x+u,y+v,
    category === "safety" && heightAt ? heightAt(x+u,y+v) : elevation,rotation);
  const strip = (u: number, v: number, width: number, depth: number, color: number, alpha: number) => {
    g.poly([at(u,v),at(u+width,v),at(u+width,v+depth),at(u,v+depth)].flatMap(p => [p.x,p.y]));
    g.fill({ color, alpha });
  };
  // Use the same fine broken colour as the surrounding turf. Sample once
  // per plot on a revision and submit just two batches of flecks.
  const grain = () => {
    if (!detail) return;
    const count = Math.min(640, Math.floor(w*h*15));
    for (let pass=0;pass<2;pass++) {
      for (let i=pass;i<count;i+=2) {
        const hash = Math.imul(i*i+17*i+23, 0x45d9f3b) >>> 0;
        const p = at(.2+(w-.4)*(hash&65535)/65535,.2+(h-.4)*(hash>>>16)/65535);
        g.rect(p.x,p.y,1+i%3,.85+i%2*.25);
      }
      g.fill({color:pass ? 0xffecae : 0x273b22,alpha:.25});
    }
  };
  const post = (u: number, v: number, high: number, color: number) => {
    const p = at(u,v);
    g.moveTo(p.x,p.y);
    g.lineTo(p.x+high*.44,p.y+high*.24);
    g.stroke({color:0x1c291f,width:2.9,alpha:.39});
    g.circle(p.x,p.y,2.6);
    g.fill({color: 0x342f23, alpha: .73});
    g.moveTo(p.x,p.y);
    g.lineTo(p.x,p.y-high);
    g.stroke({color, width: 1.8, alpha: .94});
  };
  const leaf = dry ? 0x777342 : coastal ? 0x607039 : 0x3e6937;
  const gravel = dry ? 0xd4b282 : coastal ? 0xc4bfab : 0xc7b895;
  const curb = dry ? 0x916737 : 0x605943;
  if (category === "safety") {
    if (kind === "warning_signage") post(w/2, h/2, 8, curb);
    if (kind === "berm") {
      for(let x=0;x<w;x++) {
        strip(x,h*.14,1,h*.72,leaf,.45);
        strip(x,h*.32,1,h*.33,0xabb467,.45);
      }
    }
    if (kind === "safety_fence" || kind === "netting") {
      const net = kind === "netting", spans = Math.ceil(w/1.8);
      for (let i=0; i<=spans; i++) post(w*i/spans, net ? h*i/spans : h/2, net ? 18+asset.tier*2 : 7, net ? 0x355c3d : 0x5c5d57);
    }
    if (kind === "screening" || kind === "safety_buffer") {
      if (dry || coastal) {
        const spans = Math.ceil(w*2);
        for (let i=0; i<spans; i++) {
          strip(i*w/spans,h*(.27+.035*Math.sin(i*7)),w/spans,h*.46,dry ? 0x9c704c : 0x3e532d,.58);
        }
        return;
      }
      const count = Math.min(12, 4 + asset.tier*2);
      for (let i=0; i<count; i++) {
        const u = w*(i+.5)/count, v = h*(.35 + (i%2)*.3);
        strip(u-w/count*.5, v-h*.23, w/count,h*.46,leaf,.52);
        post(u,v,5+(asset.coverageHeight ?? 4),0x654225);
      }
    }
    return;
  }
  if (category === "practice") {
    strip(.12,.12,w-.24,h-.24,leaf,.56);
    strip(.28,.28,w-.56,h-.56,kind === "putting_green" ? 0xa4c974 : dry ? 0x88a15c : coastal ? 0x8ca659 : 0x76a951,.91);
    const rows = Math.min(7,Math.ceil(h));
    for (let i=0;i<rows;i+=2) strip(.31,.31+i*(h-.62)/rows,w-.62,(h-.62)/rows,0xc3da80,.19);
    grain();
    if (kind === "driving_range" || kind === "practice_bays") {
      const vertical = practiceVertical(asset);
      const across = vertical ? w : h;
      const mat = (a:number,b:number,depth:number,span:number,color:number) => {
        if (vertical) strip(b,a,span,depth,color,.95);
        else strip(a,b,depth,span,color,.95);
      };
      mat(.15,.2,.65,across-.4,kind === "practice_bays" ? gravel : 0x97b967);
      for (let i=1;i<across;i++) mat(.15,i-.035,.62,.07,curb);
    }
    return;
  }
  if (category === "access") {
    const lane = kind === "road";
    strip(0,0,w,.09,curb,.85);
    strip(0,h-.12,w,.12,gravel,.84);
    if (!lane) {
      // Pull-offs and parking stalls stop short of the through aisle.
      const stalls = Math.max(1,Math.floor((w-.2)/1.1));
      for (let i=0; i<=stalls; i++) strip(.08+i*(w-.2)/stalls,.1,.038,Math.min(h*.47,1.4),0xefe6c2,.76);
      strip(.06,h-.4,w-.12,.23,gravel,.86);
    }
    return;
  }

  // A lawn framed by two planting strips, an entrance walk and short spurs
  // to the actual row of buildings. All use the parcel's own coordinates.
  const patio = kind === "restaurant" || kind === "bar" || kind === "event_space";
  const housing = kind === "houses" || kind === "condos";
  strip(.1,.1,w-.2,h-.2,dry ? 0xc9ae7e : coastal ? 0x899755 : housing ? 0x6c9c50 : 0x779653,.67);
  grain();
  for (const edge of [-1,1]) {
    // Leave room for the furthest projected leaf in every rotation.
    const u = edge < 0 ? .49 : w-.49;
    strip(u-.13,.11,.26,h-.22,dry ? 0x98603b : 0x3b4326,.63);
    const count = Math.ceil(h*(dry ? 1.85 : 3.1));
    // Stable in world order. Vary height, gaps and the side shoots so the
    // plantings read as a continuous border rather than a row of beads.
    for (let i=0;i<count;i++) {
      const seed = Math.imul(0x45d9f3b, i*i+17*i+23+edge*7+x+13*y) >>> 0;
      const p = at(u+((seed&15)-7)/260,.48+(h-.96)*(i+.35+(seed>>>24)/900)/count);
      const r = 6.4+(seed>>>5&7)*.44;
      drawBorderPlant(g,p,r,seed,dry,coastal,detail);
    }
  }
  const apron = patio ? 1 : kind === "hotel" || kind === "clubhouse" ? .82 : .46;
  strip(.4,h-apron-.19,w-.8,apron,curb,.95);
  strip(.44,h-apron-.15,w-.88,apron-.07,gravel,.98);
  strip(w*.5-.26,h-.28,.52,.28,gravel,.98);
  for (let i=1; i<w*2-1; i++) strip(i*.5,h-apron-.15,.018,apron-.07,curb,.59);
  if (kind === "spa" || kind === "community_club") {
    strip(.47,h-1.5,w*.31,1.15,0xf7e3bb,.96);
    strip(.56,h-1.41,w*.31-.18,.97,0x378f9c,.98);
    strip(.63,h-1.31,w*.31-.32,.74,0x72c4ba,.95);
    for (let i=0; i<3; i++) strip(.74+i*.33,h-1.2+i*.21,.27,.04,0xfff5cd,.86);
  }
  const sites = propertyBuildings(asset);
  const front = h-apron-.1;
  if (sites[0].rows > 1) {
    // A rear door leads to the shared side walk between rows. Extending
    // each spur all the way to the street would go through the front homes.
    const back = h/sites[0].rows;
    const end = Math.max(...sites.filter(s=>s.row===0).map(s=>s.u));
    strip(.45,back-.13,end-.32,.26,gravel,.98);
    if (front > back) strip(.45,back,.26,front-back,gravel,.98);
  }
  for (const {u,v,row,rows} of sites) {
    const stop = row+1 < rows ? h/rows : front;
    if (stop > v) strip(u-.13,v,.26,stop-v,gravel,.98);
    strip(u-.4,v-.22,.8,.5,curb,.82);
    strip(u-.36,v-.23,.72,.44,gravel,.98);
  }
}

/** Project the root first. Leaf height and contact shadow stay in screen pixels. */
export function drawBorderPlant(g: Graphics, p: { x:number; y:number }, r:number, seed:number,
  dry:boolean, coastal:boolean, detail:boolean, opacity=1) {
  const t = (seed>>>12&7)-3;
  g.poly([p.x-r,p.y-1,p.x+t,p.y-4,p.x+r+3,p.y+2,p.x+t+2,p.y+5]);
  g.fill({color:0x202715,alpha:.45});
  if (dry) {
    // Alternating blue-green yucca fans and drifts of dry grass.
    const straw = (seed&3)===0;
    const height = straw ? r*.92 : r*1.35;
    for (let pass=0;pass<(detail ? 3 : 2);pass++) {
      for (let blade=0;blade<5;blade++) {
        const s = (blade-2)*.47+(pass-1)*.12;
        const tip = p.y-height*(1-.67*Math.abs(s))*(1-pass*.15)+((seed>>>(blade*3))&3);
        const root = p.x+s*r*.36;
        g.poly([root-2,p.y-pass, p.x+r*s+t*.5,tip, root+1.8,p.y+2-pass]);
      }
      g.fill({color:(straw ? [0x654526,0xb78842,0xe3c471] : [0x293e2a,0x557854,0x98aa69])[pass],alpha:opacity});
    }
  } else {
    const heath = coastal && (seed&3)!==0;
    const depth = coastal ? r*.72 : r;
    for (let layer=0;layer<2;layer++) {
      const a = p.x-layer*2, b = p.y-layer*3;
      g.poly([a-r,b-1,a-r*.78,b-depth*.47,a-r*.32,b-depth*.42,a+t,b-depth,
        a+r*.36,b-depth*.65,a+r*.68,b-depth*.76,a+r,b-depth*.21,a+r*.46,b+1,a+t,b+2]);
      g.fill({color:layer===0 ? 0x253b20 : heath ? 0x5d6b32 : coastal ? 0x6f8357 : 0x49702c,alpha:opacity});
    }
    if (!detail) return;
    for (let j=0;j<10;j++) {
      const dx = ((seed>>>(j*3))&7)/5-.92;
      const dy = ((seed>>>(j*2))&7)/12;
      g.rect(p.x+r*dx,p.y-3-depth*(.69-.25*Math.abs(dx)-dy),2.3+j%3,1.4+j%2);
    }
    g.fill({color:heath ? (seed&4 ? 0xc58099 : 0xaf78a0) : coastal ? 0xb4bb88 : seed&8 ? 0x97b24c : 0x769647,alpha:.9*opacity});
  }
}
