import type { Graphics } from "pixi.js";
import type { LandTheme, Point } from "../../../game/models/types";
import type { PropertyAsset } from "../../../game/property/types";
import { worldToIso, type IsoRotation } from "../../../game/render/iso";
import { between, face, line } from "./arrivalPaving";
import { propertyBuildings } from "./propertyGround";

const finishes = {
  parkland: { plaster: 0xead4ad, shade: 0xb89b77, roof: 0x455c4d, hip: 0x294638, ridge: 0x87927b, trim: 0x724430, cloth: 0x9d4431 },
  links: { plaster: 0xe2ddc9, shade: 0xabb0a9, roof: 0x5b7480, hip: 0x384b58, ridge: 0x9caaab, trim: 0x5f5344, cloth: 0x466574 },
  desert: { plaster: 0xf0c592, shade: 0xc98458, roof: 0xb76344, hip: 0x863b30, ridge: 0xe39e68, trim: 0x74382a, cloth: 0x317f75 },
};
const shadow = 0x1c291f;
const lift = (p: Point, height: number) => ({ x: p.x, y: p.y - height });
const offset = (p: Point, dx: number) => ({ x: p.x + dx, y: p.y + dx * .56 });

/** Project the actual plot and its frontage instead of rotating a flat icon.
 * Multiple dwellings and their doorways share the ground renderer's grid. */
export function drawPropertyArchitecture(
  g: Graphics, asset: PropertyAsset, elevation: number, rotation: IsoRotation,
  owner: LandTheme, occupancy: number, detail: boolean,
) {
  const { kind, tier, width, height } = asset;
  const f = finishes[owner];
  const at = (u: number, v: number) => worldToIso(asset.x+u, asset.y+v, elevation, rotation);
  const residential = kind === "houses" || kind === "condos";
  const tower = kind === "hotel" || kind === "condos";
  const club = kind === "clubhouse" || kind === "community_club";
  const shop = kind === "pro_shop" || kind === "restaurant" || kind === "bar";
  const sites = propertyBuildings(asset).map(site => ({ ...site, center: at(site.u,site.v) }));
  const floors = tower ? tier + 2 : club || kind === "lodge" ? 2 : 1;
  const eaves = floors * (tower ? 16 : 19) + 5 + tier;
  const small = sites.length > 1;
  const pitch = owner === "desert" ? 5 : kind === "locker_room" ? 8 : small ? 12 : 18 + tier;
  const w = Math.min(width / sites[0].columns * .34, (tower ? 2.65 : small ? 1.25 : 1.85) + tier*.09);
  const h = Math.min(height / sites[0].rows * .25, small ? .79 : 1.15 + tier*.07);

  for (const { u, v, index, center } of sites.sort((a,b) => a.center.y-b.center.y)) {
    const corners = (overhang: number, rise: number) => [
      at(u-w-overhang,v-h-overhang),at(u+w+overhang,v-h-overhang),
      at(u+w+overhang,v+h+overhang),at(u-w-overhang,v+h+overhang),
    ].map(p => lift(p, rise));
    const base = corners(0,0);
    // Cast shadows stay on the sunward axis in screen space, like the
    // clubhouse atlas. A tighter contact patch seats the footings.
    const cast = Math.min(16,eaves*.34,28*Math.min(u-w,width-u-w,v-h,height-v-h));
    face(g, base.map(p => offset(p, cast)), shadow,.29);
    face(g, corners(.06,0),shadow,.55);
    const roof = corners(.085,eaves);
    const nearest = base.indexOf(base.reduce((a,b) => a.y>b.y ? a : b));
    for (const i of [(nearest+3)%4,nearest]) {
      const a = base[i], b = base[(i+1)%4];
      const bright = (a.x+b.x)/2 < center.x;
      const point = (t: number, z: number) => lift(between(a,b,t),z);
      const wall = (lo: number,hi: number,bottom: number,top: number,color: number,alpha = 1) =>
        face(g,[point(lo,bottom),point(hi,bottom),point(hi,top),point(lo,top)], color,alpha);
      wall(0,1,0,eaves, bright ? f.plaster : f.shade);
      wall(0,1,0,4,0x70614d);
      wall(0,1,eaves-4,eaves,0x402f23,.72);
      for (const t of [0,1]) line(g,point(t,0),point(t,eaves),2,f.trim);
      const entry = i === 2;
      const windows = i%2 ? (small ? 2 : 3) : small ? 3 : tower ? 7 : 5;
      for (let level=0;level<floors;level++) {
        const z = level*(eaves-3)/floors;
        if (level) line(g,point(0,z),point(1,z),2,f.trim,.8);
        for (let j=0;j<windows;j++) {
          const t = (j+.5)/windows, r = .25/windows;
          const door = entry && level===0 && j===Math.floor(windows/2);
          const low = z + (door ? 0 : 6), high = z + (door ? 16 : 14);
          wall(t-r,t+r,low,high,0x473527);
          const lit = index / sites.length < occupancy;
          wall(t-r*.7,t+r*.7,low+1.4,high-1.3,door ? f.trim : residential ? lit ? 0xf4d77b : 0x6f817d
            : bright ? 0x82a9ad : 0x486978, residential ? lit ? .95 : .72 : 1);
          if (detail) {
            line(g,point(t-r,low),point(t+r,low),1.5,0xffebc0);
            line(g,point(t,low+1),point(t,high-1),1,0xf4e2bc,.75);
          }
        }
      }
      if (i%2 === 0 && (shop || kind === "event_space")) {
        const count = kind === "bar" ? 5 : 11;
        const cloth = kind === "bar" ? 0x7d3e29 : kind === "pro_shop" ? 0x2a6856 : f.cloth;
        for (let j=0;j<count;j++) {
          const t = .08+.84*j/count, end = t+.84/count;
          const front = (k:number) => lift(at(u+(entry?1:-1)*w*(1-2*k),v+(entry?1:-1)*(h+.22)),14);
          face(g, [point(t,18),point(end,18),front(end),front(t)], j%2 ? 0xffeaba : cloth);
          line(g,front(t),front(end),2.6,j%2 ? 0xd8bd8c : cloth);
        }
      }
    }
    // Four pitched roof faces meet along a fixed world-space ridge.
    const rx = Math.max(0,w-h*.67);
    const left = lift(at(u-rx,v),eaves+pitch), right = lift(at(u+rx,v),eaves+pitch);
    const ends = [left,right,right,left];
    for (const i of [0,1,2,3].sort((a,b) => (roof[a].y+roof[(a+1)%4].y)-(roof[b].y+roof[(b+1)%4].y))) {
      const j = (i+1)%4, a = roof[i], b = roof[j];
      const side = (a.x+b.x)/2 < center.x;
      const roofColor = residential && owner === "parkland" && index%2 === 0 ? (side ? 0x945340 : 0x683c33) : side ? f.roof : f.hip;
      face(g, i%2 ? [a,b,ends[i]] : [a,b,ends[j],ends[i]],roofColor);
      if (detail) for (let k=1;k<6;k++) {
        const t = k/6;
        line(g,between(a,ends[i],t),between(b,ends[j],t),.85,0x102c28,.36);
      }
      line(g,a,b,2,0x3a3025);
      line(g,a,ends[i],1.45,f.ridge,.91);
    }
    line(g,left,right,2.4,f.ridge);
    const peak = lift(center,eaves+pitch);
    if (kind === "hotel" || kind === "lodge" || kind === "locker_room") {
      // A deep porch follows the permanent path to the south entrance.
      const canopy = (x: number,y: number,z: number) => lift(at(u+x,v+h+y),z);
      if (base[2].y > base[1].y) {
        for (const side of [-.44,.44]) {
          line(g,canopy(side,.45,0),canopy(side,.45,18),3.2,f.trim);
          line(g,canopy(side,.45,0),canopy(side,.45,4),4.4,f.shade);
        }
        face(g,[canopy(-.54,0,23),canopy(.54,0,23),canopy(.54,.55,18),canopy(-.54,.55,18)],f.roof);
        line(g,canopy(-.54,.55,18),canopy(.54,.55,18),2.6,f.ridge);
      }
    }
    if (kind === "restaurant" || kind === "bar" || kind === "event_space") {
      for (const side of [-1,1]) {
        const seat = at(width*(.5+side*.24),height-.64);
        if (seat.y < center.y) continue;
        g.circle(seat.x+3,seat.y+1,7);
        g.fill({color:shadow,alpha:.38});
        line(g,seat,lift(seat,15),2,f.trim);
        const apex = lift(seat,20);
        for (let i=0;i<8;i++) {
          const rim = (a:number) => ({x:seat.x+11*Math.cos(a*Math.PI/4),y:seat.y-14+5*Math.sin(a*Math.PI/4)});
          face(g,[apex,rim(i),rim(i+1)],i%2 ? 0xffe6ad : f.cloth);
        }
      }
    }
    if (club || kind === "event_space") {
      const radius = club ? 10 : 6;
      const towerBase = lift(peak,-3);
      g.rect(peak.x-radius,peak.y-13,radius*2,16);
      g.fill({color:f.plaster});
      g.rect(peak.x,peak.y-13,radius,16);
      g.fill({color:f.shade});
      for (const sign of [-1,1]) {
        g.rect(peak.x+sign*radius*.48-1.8,peak.y-9,3.6,8);
        g.fill({color:0x344a47});
      }
      const tip = lift(towerBase,26);
      face(g,[{x:peak.x-radius-3,y:peak.y-12},tip,{x:peak.x+radius+3,y:peak.y-12},lift(peak,9)],f.hip);
      const pole = lift(tip,12);
      line(g,tip,pole,1.4,f.trim);
      face(g,[pole,{x:pole.x+12,y:pole.y+3},lift(pole,-6)], kind==="community_club" ? 0xe6b24c : 0xb5482a);
    } else if (kind === "lodge" || kind === "cottages" || kind === "restaurant") {
      g.rect(left.x-3,left.y-12,7,14);
      g.fill({color:0x935439});
      g.rect(left.x-4,left.y-13,9,3);
      g.fill({color:0x523c2c});
    } else if (kind === "locker_room" || tower) {
      for (const t of [.27,.73]) {
        const p = between(left,right,t);
        g.rect(p.x-5,p.y-6,10,6);
        g.fill({color:0x807f6b});
        line(g,lift(p,2),lift(p,4),7,0x585948);
      }
    }
  }
}
