import type { Graphics } from "pixi.js";
import type { PropertyAsset } from "../../../game/property/types";
import { worldToIso, type IsoRotation } from "../../../game/render/iso";

/** Fit the edging inside the paid parcel, on its existing display plane.
 * Frontages rotate with the site. No extra world objects or walking routes. */
export function drawPropertyGround(
  g: Graphics, asset: PropertyAsset, elevation: number, rotation: IsoRotation, dry: boolean,
) {
  const { x, y, width: w, height: h, kind, category } = asset;
  if (!asset.enabled || asset.constructionDaysRemaining) return;
  const at = (u: number, v: number) => worldToIso(x + u, y + v, elevation, rotation);
  const strip = (u: number, v: number, width: number, depth: number, color: number, alpha: number) => {
    g.poly([at(u,v),at(u+width,v),at(u+width,v+depth),at(u,v+depth)].flatMap(p => [p.x,p.y]));
    g.fill({ color, alpha });
  };
  const post = (u: number, v: number, high: number, color: number) => {
    const p = at(u,v);
    g.circle(p.x,p.y,2.6);
    g.fill({color: 0x342f23, alpha: .73});
    g.moveTo(p.x,p.y);
    g.lineTo(p.x,p.y-high);
    g.stroke({color, width: 1.8, alpha: .94});
  };
  const leaf = dry ? 0x777342 : 0x3e6937, gravel = dry ? 0xd4b282 : 0xc7b895;
  const curb = dry ? 0x916737 : 0x605943;
  if (category === "safety") {
    if (kind === "warning_signage") post(w/2, h/2, 8, curb);
    if (kind === "berm") {
      strip(0, h*.14,w,h*.72,leaf,.45);
      strip(0, h*.32,w,h*.33,0xabb467,.45);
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
    strip(.28,.28,w-.56,h-.56,kind === "putting_green" ? 0xa4c974 : 0x76a951,.91);
    const rows = Math.min(7,Math.ceil(h));
    for (let i=0;i<rows;i+=2) strip(.31,.31+i*(h-.62)/rows,w-.62,(h-.62)/rows,0xc3da80,.19);
    if (kind === "driving_range" || kind === "practice_bays") {
      strip(.15,.2,.65,h-.4,kind === "practice_bays" ? gravel : 0x97b967,.97);
      for (let i=1;i<h;i++) strip(.15,i-.035,.62,.07,curb,.89);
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
  const count = kind === "houses" ? Math.min(8,3+asset.tier) : kind === "condos" ? Math.min(4,1+asset.tier)
    : kind === "cottages" ? Math.min(6,2+asset.tier) : 1;
  const cols = kind === "houses" ? Math.min(4,count) : kind === "condos" ? 2 : Math.min(3,count);
  const rows = Math.ceil(count / cols);
  strip(.1,.1,w-.2,h-.2,dry ? 0xb6a667 : housing ? 0x6c9c50 : 0x779653,.86);
  for (const u of [.1,w-.36]) {
    strip(u,.1,.26,h-.2,leaf,.94);
    for (let i=0;i<Math.ceil(h);i++) {
      const p = at(u+.13,.35+(h-.7)*(i+.5)/Math.ceil(h));
      g.circle(p.x,p.y,3.1);
      g.fill({color: 0x273b22,alpha: .72});
      g.circle(p.x,p.y-1.6,2.8);
      g.fill({color: i%2 ? 0x91a74b : 0x82933d,alpha: .95});
    }
  }
  const apron = patio ? 1 : kind === "hotel" || kind === "clubhouse" ? .82 : .46;
  strip(.4,h-apron-.19,w-.8,apron,curb,.95);
  strip(.44,h-apron-.15,w-.88,apron-.07,gravel,.98);
  strip(w*.5-.26,h-.28,.52,.28,gravel,.98);
  for (let i=0;i<count;i++) {
    const u = w*((i%cols)+.5)/cols, v = h*(Math.floor(i/cols)+.55)/rows;
    strip(u-.13,v,.26,Math.max(0,h-apron-.12-v),gravel,.98);
    strip(u-.4,v-.22,.8,.5,curb,.82);
    strip(u-.36,v-.23,.72,.44,gravel,.98);
  }
}
