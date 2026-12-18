import type { Graphics } from "pixi.js";
import type { Point } from "../../../game/models/types";
import { onPlayingSurface, overlapsPlay } from "../../../game/property/arrivalOverlap";
import type { PropertyAsset } from "../../../game/property/types";
import type { RenderSnapshot } from "../RenderSnapshot";
import { arrivalPalette, arrivalSurface } from "./arrivalMaterials";
import { face, groundPoint, line } from "./arrivalPaving";
import type { ParkingLayout } from "./parkingLayout";

/** Share the material between guest parking, overflow and the valet court.
 * A late golf edit in an old save takes priority over every layer of paint. */
export function drawLotSurface(g: Graphics, snapshot: RenderSnapshot, lot: PropertyAsset, elevation: number) {
  const { x, y, width, height } = lot;
  const material = arrivalSurface(lot);
  const [base] = arrivalPalette(snapshot.course.theme)[material];
  const at = (a: number,b: number) => groundPoint(snapshot, {x:a,y:b}, elevation);
  const interrupted = overlapsPlay(snapshot.course,lot);
  const clear = (p: Point) => !interrupted || !onPlayingSurface(snapshot.course,p);
  const slab = (u: number,v: number,w: number,h: number) =>
    face(g,[at(u,v),at(u+w,v),at(u+w,v+h),at(u,v+h)],base);
  if (!interrupted) slab(x,y,width,height);
  else for (let a=x; a<x+width; a++) for (let b=y; b<y+height; b++) {
    if (clear({x:a,y:b})) slab(a,b,1,1);
  }
  if (material === "paver") {
    const rows = snapshot.graphicsQuality === "low" ? 2 : 4;
    // Staggered mortar joints follow the projection through camera turns.
    for (let a=x; a<x+width; a++) for (let b=y; b<y+height; b++) {
      if (!clear({x:a,y:b})) continue;
      for (let i=0; i<rows; i++) {
        const v=b+i/rows, offset=(i%2)*.25;
        line(g,at(a,v),at(a+1,v),.74,0x4d3828,.47);
        for (const u of [a+offset,a+offset+.5]) line(g,at(u,v),at(u,v+1/rows),.74,0x4d3828,.46);
      }
    }
  } else if (snapshot.graphicsQuality !== "low") {
    const grass = material === "grass";
    const count = Math.min(1400, (grass ? 48 : material === "asphalt" ? 14 : 35)*width*height);
    for (let shade = 0; shade < 2; shade++) {
      let dots = 0;
      for (let i = shade; i < count; i += 2) {
        const h = Math.imul(i*i+31*i+1,0x45d9f3b) >>> 0;
        const point = {x:x+.05+(width-.1)*(h&1023)/1023,y:y+.05+(height-.1)*(h>>>16)/65535};
        if (!clear(point)) continue;
        const p = at(point.x,point.y);
        g.rect(p.x,p.y,.65+i%3*.48,grass ? 1.8 : .82);
        dots++;
      }
      if (dots) g.fill({color:shade ? 0xe6d3ab : 0x443d30,alpha:material==="asphalt" ? .13 : .3});
    }
  }
  if (interrupted) {
    // A short planted kerb separates usable gravel from a historic hole
    // until a new access route is approved. Stay on the parking side.
    for (let a=x; a<x+width; a++) for (let b=y; b<y+height; b++) {
      if (!clear({x:a,y:b})) continue;
      for (const [dx,dy] of [[0,1],[1,0],[0,-1],[-1,0]]) {
        if (a+dx<x || a+dx>=x+width || b+dy<y || b+dy>=y+height || clear({x:a+dx,y:b+dy})) continue;
        const edge = (d:number,k:number) => at(a+.5+dx*(.5-d)+dy*k,b+.5+dy*(.5-d)-dx*k);
        face(g,[edge(0,-.5),edge(0,.5),edge(.18,.5),edge(.18,-.5)],0x556839);
        line(g,edge(.18,-.5),edge(.18,.5),2.4,0xdcc69c);
        for (const k of [-.32,0,.32]) {
          const q = edge(.1,k);
          g.circle(q.x,q.y-1,4.5).fill(0x314925);
          g.circle(q.x-1,q.y-3,3.5).fill(0x74853a);
        }
      }
    }
  }
  return clear;
}

export function drawParkingGround(g: Graphics, snapshot: RenderSnapshot, lot: PropertyAsset, elevation: number, plan: ParkingLayout) {
  const { x, y, width, height } = lot;
  const at = (p: Point) => groundPoint(snapshot, p, elevation);
  const corners = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
  const clear = drawLotSurface(g,snapshot,lot,elevation);
  const material = arrivalSurface(lot);
  const unsealed = material === "grass" || material === "dirt";
  const stripe = material === "asphalt" ? 0xffedbf : 0xffe5b9;
  if (unsealed && !overlapsPlay(snapshot.course,lot)) {
    for (const d of [-.26,.26]) line(g,at(plan.point(.12,d)),at(plan.point(plan.depth-.6,d)),5,0x69482d,.33);
  }
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
    const edge = (t: number) => at({ x: a.x + dx * t, y: a.y + dy * t });
    const length = i % 2 ? height : width;
    const gaps = [];
    for (let t=0;t<length;t++) {
      if (!clear({x:a.x+dx*(t+.5)-dy*.5,y:a.y+dy*(t+.5)+dx*.5})) gaps.push([t,t+1]);
    }
    for (const opening of [plan.walk, plan.drive]) {
      if (!opening || opening.dx !== dy || opening.dy !== -dx) continue;
      const t = (opening.x - a.x) * dx + (opening.y - a.y) * dy;
      const r = opening === plan.drive ? .72 : .41;
      gaps.push([t - r, t + r]);
    }
    let start = 0;
    for (const [left, right] of gaps.sort((l, r) => l[0] - r[0]).concat([[length, length]])) {
      if (left > start) {
        const p = edge(start), q = edge(left);
        line(g, { ...p, y: p.y + 1.25 }, { ...q, y: q.y + 1.25 }, 2.25, 0x544d39,unsealed ? .52 : 1);
        line(g, p, q, unsealed ? 1 : 2.1, unsealed ? 0xa99561 : 0xd0b48b);
      }
      start = Math.max(start, right);
    }
  }
  const spacing = (plan.depth - .32) / Math.floor(plan.depth);
  for (const { along, side } of plan.bays) {
    const row = (u: number, v: number) => at(plan.point(along + u, side * (plan.width / 2 - v)));
    for (const direction of [-1, 1]) {
      const edge = spacing / 2 * direction;
      line(g, row(edge, .25), row(edge, unsealed ? .59 : 1.64), material==="asphalt" ? 1.65 : 1.05, stripe, .83);
    }
    line(g, row(-.26, .42), row(.26, .42), 3.4, 0x615841);
    line(g, row(-.26, .44), row(.26, .44), 1.9, unsealed ? 0xb69b67 : 0xe2c99f);
  }
  if (!plan.walk || !clear(plan.point(plan.depth/2,0))) return;
  const { x: u, y: v, dx, dy } = plan.walk;
  const slab = (d: number, s: number) => at({ x: u - dx*d - dy*s, y: v - dy*d + dx*s });
  const depth = plan.footway ? Math.hypot(plan.footway.from.x-u, plan.footway.from.y-v) : .56;
  const walk = arrivalPalette(snapshot.course.theme).walk;
  if (depth && clear({x:u-dx*.2,y:v-dy*.2})) face(g, [slab(0,-.39), slab(0,.39), slab(depth,.39), slab(depth,-.39)], walk);
  if (!plan.footway) return;
  const { from, to, normal } = plan.footway;
  const paver = (p: Point, offset: number) => at({ x: p.x + offset * normal.x, y: p.y + offset * normal.y });
  const count = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) * 3));
  let a = from;
  for (let i = 1; i <= count; i++) {
    const b = { x: from.x + (to.x - from.x) * i / count, y: from.y + (to.y - from.y) * i / count };
    if (!clear(b)) break;
    face(g, [paver(a, -.39), paver(a, .39), paver(b, .39), paver(b, -.39)], i === count ? 0xca9364 : walk);
    line(g, paver(b, -.39), paver(b, .39), .85, 0x816b4d);
    a = b;
  }
}

export function drawAccessBarrier(g: Graphics, snapshot: RenderSnapshot, site: PropertyAsset, elevation: number) {
  const start = site.route?.points[0];
  const p = start ? groundPoint(snapshot,{x:start.x+.5,y:start.y+.5})
    : groundPoint(snapshot,{x:site.x+site.width/2,y:site.y+site.height/2},elevation);
  for (const dx of [-15,15]) {
    g.rect(p.x+dx-2,p.y-15,4,16).fill(0x493828);
    g.rect(p.x+dx-5,p.y-1,10,3).fill(0x372f27);
  }
  g.rect(p.x-21,p.y-16,42,8).fill(0xf7e9bb);
  for(let i=-20;i<18;i+=10) face(g,[{x:p.x+i,y:p.y-8},{x:p.x+i+5,y:p.y-8},{x:p.x+i+8,y:p.y-16},{x:p.x+i+3,y:p.y-16}],site.constructionDaysRemaining ? 0xca651c : 0xa53926);
}
