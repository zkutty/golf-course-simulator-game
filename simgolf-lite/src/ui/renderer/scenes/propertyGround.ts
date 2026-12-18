import type { Graphics } from "pixi.js";
import type { PropertyAsset } from "../../../game/property/types";
import { worldToIso, type IsoRotation } from "../../../game/render/iso";

export function propertyBuildings(asset: PropertyAsset) {
  const {kind,tier,width,height} = asset;
  const count = kind === "houses" ? Math.min(8,3+tier) : kind === "condos" ? Math.min(4,1+tier)
    : kind === "cottages" ? Math.min(6,2+tier) : 1;
  const columns = kind === "houses" ? Math.min(4,count) : kind === "condos" ? 2 : Math.min(3,count);
  const rows = Math.ceil(count / columns);
  return Array.from({length:count}, (_,index) => ({
    index, columns, rows, u: width*((index%columns)+.5)/columns,
    v: height*(Math.floor(index/columns)+(rows===1 ? .44 : .5))/rows,
  }));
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
  for (const u of [.1,w-.36]) {
    strip(u,.1,.26,h-.2,leaf,.94);
    const count = Math.ceil(h*2.2);
    for (let i=0;i<count;i++) {
      const p = at(u+.13,.15+(h-.3)*(i+.5)/count);
      const radius = 5.8 + (i*7)%4;
      g.circle(p.x+1,p.y-1,radius);
      g.fill({color:0x283f25,alpha:.78});
      g.circle(p.x-1,p.y-4,radius*.88);
      g.fill({color:dry ? 0x81733d : coastal ? 0x6e7f37 : i%2 ? 0x557532 : 0x466d2c});
      if (!detail) continue;
      for (let j=0;j<9;j++) {
        const a=(j+i)*2.4;
        g.rect(p.x-2+radius*.71*Math.cos(a),p.y-6+radius*.64*Math.sin(a),2.7,1.8);
      }
      g.fill({color:i%3 ? 0xa4b65a : dry ? 0xe2b763 : 0xf1d796,alpha:.84});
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
  for (const {u,v} of propertyBuildings(asset)) {
    if (h-apron-.1 > v) strip(u-.13,v,.26,h-apron-.1-v,gravel,.98);
    strip(u-.4,v-.22,.8,.5,curb,.82);
    strip(u-.36,v-.23,.72,.44,gravel,.98);
  }
}
