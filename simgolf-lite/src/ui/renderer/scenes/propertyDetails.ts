import type { Graphics } from "pixi.js";
import type { LandTheme, Point } from "../../../game/models/types";
import type { PropertyAsset } from "../../../game/property/types";
import { worldToIso, type IsoRotation } from "../../../game/render/iso";
import { between, face, line } from "./arrivalPaving";
import { drawBorderPlant, practiceVertical } from "./propertyGround";

const raised = (p: Point, z: number) => ({x:p.x,y:p.y-z});
const shade = 0x1c291f;
const cloth = {parkland:0x355c46, links:0x446170, desert:0x9c5737};

/** A plot may be level on a slope. Show only the exposed downhill sides,
 * never wall up the uphill edge or change the underlying elevations. */
export function drawPropertyFooting(g: Graphics, asset: PropertyAsset, elevation: number, rotation: IsoRotation,
  heightAt: (x:number,y:number)=>number, owner: LandTheme) {
  const {x,y,width:w,height:h} = asset;
  const corners = [{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
  const floor = corners.map(p=>worldToIso(p.x,p.y,elevation,rotation));
  const nearest = floor.indexOf(floor.reduce((a,b) => a.y>b.y?a:b));
  for (const i of [(nearest+3)%4, nearest]) {
    const a = corners[i], b = corners[(i+1)%4];
    const count = Math.ceil(Math.hypot(a.x-b.x,a.y-b.y));
    let previous = a;
    let drop = Math.max(0,elevation-heightAt(a.x,a.y));
    for (let k=1; k<=count; k++) {
      const p = between(a,b,k/count);
      const nextDrop = Math.max(0,elevation-heightAt(p.x,p.y));
      if (nextDrop > .08 || drop > .08) {
        const wall = (point: Point,d: number) => worldToIso(point.x,point.y,elevation-d,rotation);
        face(g,[wall(previous,0),wall(p,0),wall(p,nextDrop),wall(previous,drop)],
          owner === "desert" ? 0xa16d46 : 0x776a51, .94);
        line(g,wall(previous,drop),wall(p,nextDrop),2,shade,.53);
      }
      previous = p;
      drop = nextDrop;
    }
  }
}

export function drawPracticeDetails(g: Graphics, asset: PropertyAsset, elevation: number, rotation: IsoRotation, owner: LandTheme) {
  if (!asset.enabled || asset.constructionDaysRemaining) return;
  const vertical = practiceVertical(asset);
  const length = vertical ? asset.height : asset.width;
  const span = vertical ? asset.width : asset.height;
  const at = (u:number,v:number,z=0) =>
    raised(worldToIso(asset.x+(vertical?v:u),asset.y+(vertical?u:v),elevation,rotation),z);
  const oval = (x:number,y:number,w:number,h:number,color:number,alpha=1) =>
    face(g,Array.from({length:16},(_,i)=>at(x+w*Math.cos(i*Math.PI/8),y+h*Math.sin(i*Math.PI/8))),color,alpha);
  const flag = (p:Point,red:boolean) => {
    line(g,p,{x:p.x+10,y:p.y+5},2,shade,.46);
    g.circle(p.x,p.y,2.6);
    g.fill({color:0x38382c});
    line(g,p,raised(p,18),2,0x453b29);
    line(g,raised(p,4),raised(p,17),1,0xfff6d9);
    face(g,[raised(p,18),{x:p.x+11,y:p.y-15},raised(p,12)],red?0xb83824:0xffdf72);
  };
  if (asset.kind === "putting_green") {
    // Pre-station saves still need a readable practice surface.
    oval(length*.5,span*.5,length*.43,span*.41,0x5b8b42);
    oval(length*.5,span*.5,length*.41,span*.39,0xa6c96c);
    if (!asset.stations?.some(s=>s.kind==="cup" || s.kind==="target")) {
      flag(at(length*.28,span*.46),true);
      flag(at(length*.7,span*.59),false);
    }
  }
  if (asset.kind === "practice_holes" || asset.kind === "short_game_area") {
    const count = asset.kind === "practice_holes" ? 3 : 1;
    for(let i=0;i<count;i++) {
      const u = length*(count===1 ? .68 : .22+i*.27), v=span*(i%2 ? .7 : .26);
      oval(u,v,length*.13,span*.17,0x4d7c39);
      oval(u,v,length*.115,span*.145,0xa8ca71);
      flag(at(u,v),i%2===0);
      oval(u-.5,span-v,.89,.53,0x806849);
      oval(u-.51,span-v+.06,.79,.43,0xe0c28e);
    }
  }
  if (asset.kind === "driving_range" || asset.kind === "practice_bays") {
    for (let i=0;i<3;i++) {
      const u=length*(.43+.18*i), v=span*(i%2?.72:.26);
      oval(u,v,.45,.45,0xf5ebca);
      oval(u,v,.29,.29,0xb54936);
      oval(u,v,.13,.13,0xffefca);
    }
    if (asset.kind === "practice_bays") {
      face(g,[at(.25,.26),at(1.16,.26),at(1.16,span-.2),at(.25,span-.2)],shade,.34);
      for (let i=0;i<=span;i++) {
        const v = .23+i*(span-.46)/span;
        for (const u of [.2,.84]) line(g,at(u,v),at(u,v,17),2.8,0x614631);
      }
      face(g,[at(.11,.14,19),at(.95,.14,15),at(.95,span-.14,15),at(.11,span-.14,19)],cloth[owner]);
      for (let i=0;i<span*2;i++) line(g,at(.11,.2+i*.46,19),at(.95,.2+i*.46,15),1,0xf6dab0,.46);
      line(g,at(.95,.14,15),at(.95,span-.14,15),2.5,0xc7a575);
    }
  }
  if (asset.kind === "driving_range" || asset.kind === "practice_bays") {
    for (let i=0;i<span;i++) {
      const p=at(.75,i+.5);
      g.circle(p.x,p.y,2.4);
      g.fill({color:0xfff7d6});
      line(g,at(.36,i+.37),at(.36,i+.63),3.4,0x39653d);
    }
  }
  for (const s of asset.stations ?? []) {
    if (s.kind === "target" || s.kind === "cup") flag(worldToIso(s.x+.5,s.y+.5,elevation,rotation),s.kind==="target");
  }
}

export function drawShuttle(g: Graphics, asset: PropertyAsset, elevation: number, rotation: IsoRotation, owner: LandTheme) {
  const u = asset.x+asset.width/2, v=asset.y+asset.height/2;
  const footprint = [[-1,-.37],[1,-.37],[1,.37],[-1,.37]].map(([a,b])=>worldToIso(u+a,v+b,elevation,rotation));
  face(g,footprint.map(p=>({x:p.x+5,y:p.y+3})),shade,.51);
  const closest = footprint.indexOf(footprint.reduce((a,b)=>a.y>b.y?a:b));
  for (const i of [(closest+3)%4,closest]) {
    const p = (t:number,z:number) => raised(between(footprint[i],footprint[(i+1)%4],t),z);
    function panel(lo:number,hi:number,z:number,height:number,color:number) {
      face(g,[p(lo,z),p(hi,z),p(hi,z+height),p(lo,z+height)],color);
    }
    panel(0,1,3,21,i===closest ? 0xf0dcab : 0xcbb183);
    panel(0,1,4,5,cloth[owner]);
    const count=i%2 ? 2 : 5;
    for(let j=0;j<count;j++) panel((j+.07)/count,(j+.93)/count,11,10,0x32525a);
    for (const t of [.19,.81]) {
      if (i%2) panel(t-.1,t+.1,6,3,i===1 ? 0xffeda7 : 0xa82a1d);
      else {
        const wheel = p(t,4);
        for (const [radius,color] of [[5,0x29292a],[2,0xada492]]) {
          g.circle(wheel.x,wheel.y,radius);
          g.fill({color});
        }
      }
    }
  }
  face(g,footprint.map(p=>raised(p,24)),0xf6eac7);
  line(g,raised(footprint[0],24),raised(footprint[1],24),1.9,0xb49d78);
}

/** Safety objects follow the local grade at each post. The mesh shares
 * the post spacing in propertyGround so it cannot float over a hollow. */
export function drawSafetyDetails(g: Graphics, asset: PropertyAsset, heightAt: (x:number,y:number)=>number,
  rotation: IsoRotation, owner: LandTheme) {
  if (!asset.enabled || asset.constructionDaysRemaining) return;
  const {width:w,height:h,kind,condition} = asset;
  const at = (x:number,y:number,z=0) =>
    raised(worldToIso(asset.x+x,asset.y+y,heightAt(asset.x+x,asset.y+y),rotation),z);
  if (kind === "netting" || kind === "safety_fence") {
    const net=kind==="netting";
    const spans = Math.ceil(w/1.8), high = net ? 18+asset.tier*2 : 7;
    const post = (i:number) => at(w*i/spans,net ? h*i/spans : h/2);
    for (let i=0;i<spans;i++) {
      const a = post(i), b = post(i+1);
      if (net) {
        face(g,[a,b,raised(b,high),raised(a,high)],0x385843,.14);
        for (let k=1;k<7;k++) {
          const p=between(a,b,k/7);
          line(g,p,raised(p,high),1,0x2e4c3b,.47);
        }
        for (let z=3;z<high;z+=5) line(g,raised(a,z),raised(b,z),1,0x2e4c3b,.55);
        line(g,raised(a,high),raised(b,high),2,0x355c3d,condition);
      } else {
        line(g,raised(a,4),raised(b,4),2,0x5c5d57,condition);
        line(g,raised(a,7),raised(b,7),1.8,0xbca175);
      }
    }
  } else if (kind === "warning_signage") {
    const p=at(w/2,h/2);
    face(g,[raised(p,13),{x:p.x-6,y:p.y-2},{x:p.x+6,y:p.y-2}],0xe6b942,condition);
    g.stroke({width:1.5,color:0x55472f,alpha:.9});
    line(g,raised(p,9),raised(p,6),1.6,0x47391d);
    g.circle(p.x,p.y-4.2,.9);
    g.fill({color:0x47391d});
  } else if (kind === "berm") {
    const ridge = (x:number) => at(x,h*.5,Math.min(1,x,w-x)*9);
    for (let i=0;i<w;i++) {
      const a=ridge(i), b=ridge(i+1);
      face(g,[a,b,at(i+1,h*.82),at(i,h*.82)],owner === "desert" ? 0xa47540 : 0x526f38,.82);
      line(g,a,b,7,0x806a42,condition);
      line(g,a,b,3.5,owner==="desert"?0xdcb262:0x9cab58);
    }
  } else if (kind === "screening" || kind === "safety_buffer") {
    const count = Math.min(12,4+asset.tier*2);
    const high = 5+(asset.coverageHeight ?? 4);
    if (owner !== "parkland") {
      // Span the gaps between the established stems. Project each root
      // independently so an undulating bank cannot lift the whole hedge.
      const dry = owner === "desert";
      const density = Math.ceil(w*2.8);
      const patches = Array.from({length:density},(_,i)=>{
        const seed = Math.imul(0x45d9f3b,13*asset.x+7*asset.y+i*17) >>> 0;
        const u = .28+(w-.56)*i/(density-1);
        const v = h*(.5+((seed>>>14&15)-7.5)*.011);
        return { seed, root:at(u,v), radius: 13 + asset.tier + (seed>>>9&7) + high*.26 };
      });
      for (const {seed,root,radius} of patches.sort((a,b)=>a.root.y-b.root.y)) {
        drawBorderPlant(g,root,radius,seed|1,dry,!dry,true,condition);
        drawBorderPlant(g,{x:root.x+radius*.4,y:root.y+3},radius*.55,seed>>>3,dry,!dry,true,condition);
      }
      return;
    }
    const leaves = 0x65923c;
    const sites = Array.from({length:count},(_,i)=>at(w*(i+.5)/count,h*(.35+(i%2)*.3)));
    for (const [index,center] of sites.sort((a,b)=>a.y-b.y).entries()) {
      const radius = (kind === "screening" ? 12 : 15) + asset.tier + (index*17)%5-2;
      g.circle(center.x+4,center.y+1,radius*.62);
      g.fill({color:shade,alpha:.36});
      g.circle(center.x,center.y-high,radius);
      g.fill({color:kind === "screening" ? 0x2f663d : 0x4d7d48,alpha:condition});
      for (let j=0;j<8;j++) {
        const angle = (index+j)*2.4;
        const a = (1 + (index+j*7)%6) / 6;
        g.circle(center.x-1+Math.cos(angle)*radius*.77*a,center.y-high-3+Math.sin(angle)*radius*.63*a,radius*.53);
      }
      g.fill({color:leaves,alpha:condition});
      for (let pass=0;pass<2;pass++) {
        const light = 0xb3b563;
        for (let j=0;j<28;j++) {
          const hash = Math.imul(index*113+j*j+17*j+pass*13,0x45d9f3b)>>>0;
          const angle = (hash&255)*Math.PI/128, d = Math.sqrt((hash>>>8&255)/255)*radius;
          g.rect(center.x-3+Math.cos(angle)*d,center.y-high-6+pass*5+Math.sin(angle)*d*.72,2.8,2.2);
        }
        g.fill({color:pass ? 0x253c1f : light,alpha:.69*condition});
      }
    }
  }
}
