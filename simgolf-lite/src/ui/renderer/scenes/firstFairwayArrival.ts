import { drawBorderPlant } from "./propertyGround";
import { drawLotSurface } from "./parkingGround";
import { arrivalPalette, arrivalSurface } from "./arrivalMaterials";
import type { Graphics } from "pixi.js";
import { buildingEntrance, buildingSpec, buildingSupportElevation } from "../../../game/models/buildings";
import type { Point } from "../../../game/models/types";
import type { PropertyAsset } from "../../../game/property/types";
import { clubCharacter } from "../../../game/presentation/clubCharacter";
import { worldToIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";
import { arrivalClearance, drawArrivalGate } from "./arrivalGate";
import { arrivalSections, center, drawArrivalPaving, face, groundPoint, line, shift } from "./arrivalPaving";
import { parkingLayout } from "./parkingLayout";

/** Draw the vertical trim last so the walk never cuts the supports in half.
 * All geometry sits on the two sides of the real threshold, clear of the aisle. */
function drawEntrance(
  graphic: Graphics,
  project: (u: number, v: number, rise?: number) => Point,
  center: number,
  depth: number,
  covered: boolean,
): void {
  const at = (x: number, y: number, z = 0) => project(center + x, depth + y, z);
  const face = (vertices: Point[], color: number, edge?: number) => {
    graphic.poly(vertices.flatMap(p => [p.x, p.y]));
    graphic.fill(color);
    if (edge !== undefined) graphic.stroke({ width: 1.2, color: edge, join: "round" });
  };
  const corners = (x: number, y: number, w: number, d: number, h: number) =>
    [at(x - w, y - d, h), at(x + w, y - d, h), at(x + w, y + d, h), at(x - w, y + d, h)];
  const stone = (x: number, y: number, r: number, base: number, height: number, light: number, shade: number) => {
    const top = corners(x, y, r, r, height);
    const bottom = corners(x, y, r, r, base);
    const left = top.reduce((best, p, i) => p.x < top[best].x ? i : best, 0);
    const front = (left + 3) % 4;
    const right = (left + 2) % 4;
    face([bottom[left], bottom[front], top[front], top[left]], light);
    face([bottom[front], bottom[right], top[right], top[front]], shade);
    face(top, 0xffe5ac, 0x65482d);
  };

  // The club gets a pair of brick lamp piers. The full-service arrival
  // instead frames its open walk with a high, striped canvas awning.
  const columns = [-1, 1].flatMap(side => (covered ? [-.48, .48] : [0]).map(y => ({ x: side * .65, y })));
  columns.sort((a, b) => at(a.x, a.y).y - at(b.x, b.y).y);
  const shadow = (points: Point[]) => {
    graphic.poly(points.flatMap(p => [p.x + 5, p.y + 3]));
    graphic.fill({ color: 0x332c24, alpha: 0.33 });
  };
  if (covered) shadow(corners(0, 0, .84, .69, 0));
  for (const { x, y } of columns) {
    if (!covered) shadow(corners(x, y, .19, .19, 0));
    stone(x, y, .17, 0, 4, 0x906e4b, 0x56442f);
    stone(x, y, .135, 4, covered ? 10 : 21, covered ? 0xd9ac66 : 0xb66545, covered ? 0x936238 : 0x723c30);
    stone(x, y, .17, covered ? 10 : 21, covered ? 13 : 24, 0xeac592, 0x976b46);
    const p = at(x, y);
    if (covered) {
      graphic.rect(p.x - 2.5, p.y - 35, 5, 22);
      graphic.fill(0x59402a);
      graphic.rect(p.x - 1.5, p.y - 35, 2, 22);
      graphic.fill(0xffdda0);
    } else {
      graphic.rect(p.x - 2, p.y - 32, 4, 8);
      graphic.fill(0x34382c);
      graphic.circle(p.x, p.y - 35, 6);
      graphic.fill(0xffe6a1);
      graphic.stroke({ width: 2, color: 0x3a392b });
      graphic.circle(p.x - 1.5, p.y - 37, 2.5);
      graphic.fill(0xffffd9);
      graphic.poly([p.x - 7, p.y - 39, p.x, p.y - 45, p.x + 7, p.y - 39]);
      graphic.fill(0x2d4037);
    }
  }
  if (!covered) return;
  const eaves = corners(0, 0, .84, .69, 36);
  const apex = at(0, 0, 59);
  // Paint the far slopes first. Identical silhouettes at all quality
  // levels let the awning read from the tee even without texture atlases.
  const edges = eaves.map((a, i) => ({ a, b: eaves[(i + 1) % 4] }));
  edges.sort((l, r) => l.a.y + l.b.y - r.a.y - r.b.y);
  for (const { a, b } of edges) {
    const lit = a.y > b.y;
    const hem = (t: number, drop = 0) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t + drop });
    face([a, b, hem(1, 5), hem(0, 5)], 0x164748, 0x392f23);
    face([a, b, apex], lit ? 0x32958a : 0x226866, 0x132e2a);
    for (const i of [1, 3, 5]) {
      const l = i / 7, r = (i + 1) / 7;
      face([hem(l), hem(r), apex], lit ? 0xffe7ab : 0xd0ae79);
      face([hem(l), hem(r), hem(r, 4), hem((l + r) / 2, 6), hem(l, 4)], 0xe5bc77);
    }
  }
  graphic.circle(apex.x, apex.y - 2, 3.4);
  graphic.fill(0xffcd5f);
  graphic.stroke({ width: 1.3, color: 0x624021 });
}

function inLot(p: Point, lot: PropertyAsset) {
  return p.x >= lot.x && p.y >= lot.y && p.x < lot.x + lot.width && p.y < lot.y + lot.height;
}

/** The rectangular road site is an ownership and siting envelope. The
 * visible gravel follows the real driveway, from its gate to the kerb. */
export function drawFirstFairwayArrival(
  g: Graphics,
  snapshot: RenderSnapshot,
  road: PropertyAsset,
  elevation: number,
): void {
  const { course } = snapshot;
  const lot = course.property?.assets.find(item => item.kind === "parking" && road.route?.points.some(p => inLot(p,item)));
  const surface = arrivalSurface(road);
  const color = arrivalPalette(course.theme)[surface][1];
  const route = road.route?.points;
  if (!route || route.length < 2) {
    // With no stored route, stay inside the purchased road parcel.
    const x = road.x + road.width / 2, y = road.y + road.height / 2;
    const points = Array.from({length:road.width+1},(_,i)=>({x:x-road.width/2+i,y}));
    drawArrivalPaving(g,snapshot,arrivalSections(points),surface,color,elevation);
    return;
  }
  const first = center(route[0]);
  const mouth = { x: first.x + (route[0].x - route[1].x) / 2, y: first.y + (route[0].y - route[1].y) / 2 };
  const drive = lot && parkingLayout(course, lot).drive;
  const path = [mouth];
  for (const p of route) {
    if (drive && lot && inLot(p, lot)) break;
    path.push(center(p));
  }
  if (drive) path.push(drive);
  const points = arrivalSections(path);
  const height = lot && drive ? snapshot.surfaceHeightAt(lot.x + lot.width/2, lot.y + lot.height/2) : undefined;
  drawArrivalPaving(g, snapshot, points, surface, color, height);
  if (points.length > 1) drawArrivalGate(g, snapshot, road, points[0]);
}

/** The clubhouse is a billboard. Its visible steps change sides when the
 * view turns. A terrace around the plinth serves all four views while the
 * walk stays attached to the same logical entrance. Yield to occupied
 * neighbours individually rather than covering a nearby green or building. */
function terrace(g: Graphics, snapshot: RenderSnapshot, lot: PropertyAsset, end: Point) {
  const { course } = snapshot;
  const club = course.buildings.find(b => b.type === "clubhouse");
  if (!club) return;
  const door = buildingEntrance(course, club);
  if (end.x !== door.x || end.y !== door.y) return;
  const { w, d } = buildingSpec(club);
  const support = buildingSupportElevation(course, club);
  const clear = arrivalClearance(course, lot);
  for (let u = -1; u <= w; u++) for (let v = -1; v <= d; v++) {
    if (u >= 0 && u < w && v >= 0 && v < d) continue;
    const x = club.x + u, y = club.y + v;
    if (!clear({x,y}) || inLot({x,y}, lot)) continue;
    const x0 = x + (u === -1 ? .25 : 0), x1 = x + (u === w ? .75 : 1);
    const y0 = y + (v === -1 ? .25 : 0), y1 = y + (v === d ? .75 : 1);
    const project = (a: number,b: number) => {
      const p = {x: x0 + a*(x1-x0), y: y0 + b*(y1-y0)};
      const dist = Math.max(0, club.x-p.x, p.x-club.x-w, club.y-p.y, p.y-club.y-d);
      const outer = snapshot.surfaceHeightAt(p.x,p.y);
      return groundPoint(snapshot, p, support + (outer - support) * Math.min(1, dist/.5));
    };
    for (const i of [0,.5]) for (const j of [0,.5]) {
      face(g, [project(i,j),project(i+.5,j),project(i+.5,j+.5),project(i,j+.5)], i===j ? 0xd3b892 : 0xdcc39e);
    }
    for (const t of [0,.5,1]) {
      line(g,project(t,0),project(t,1),.7,0x8e7559,.57);
      line(g,project(0,t),project(1,t),.7,0x8e7559,.57);
    }
  }
}

/** Start at the exact break in the parking kerb. Only the lot renderer
 * owns paint, car positions and the extension from there to its aisle. */
export function drawClubhouseWalk(
  g: Graphics,
  snapshot: RenderSnapshot,
  lot: PropertyAsset,
  elevation: number,
) {
  const route = lot.pedestrianRoute?.points;
  if (!route?.length) return;
  const { walk, drive, bays } = parkingLayout(snapshot.course, lot);
  const character = clubCharacter(snapshot.course);
  const finish = character === "club" ? 0xc98865 : character === "resort" ? 0xffe2a6 : arrivalPalette(snapshot.course.theme).walk;
  terrace(g, snapshot, lot, route[route.length - 1]);
  if (!walk) return;
  const path: Point[] = [walk];
  for (const p of route) if (!inLot(p, lot)) path.push(center(p));
  drawArrivalPaving(g, snapshot, arrivalSections(path), "walk", finish, elevation);
  plantBorders(g, snapshot, lot, path);
  if (character === "walkup") return;
  // Keep service upgrades in the reserved space. Skip the decoration at
  // crowded corners or beside a crossing vehicle lane.
  const { x, y, width, height } = lot;
  const u = walk.x - x - walk.dx * .805, v = walk.y - y - walk.dy * .805;
  if (drive && (drive.dx * walk.dx + drive.dy * walk.dy !== 0)) {
    // At the end of the driving aisle, put both lamp posts *outside*
    // the lot. A short or turning walk cannot safely take this canopy.
    if (path.length < 3 || path[2].x !== walk.x + walk.dx * 1.5 || path[2].y !== walk.y + walk.dy * 1.5) return;
    const out = { ...walk, distance: 0 };
    const clear = arrivalClearance(snapshot.course, lot);
    for (const d of [.05, .73, 1.42]) for (const s of [-.85, -.45, .45, .85]) {
      const p = shift(out,d,s);
      if (!clear(p) || path.slice(3).some(q => Math.hypot(q.x-p.x, q.y-p.y) < .85)) return;
    }
    drawEntrance(g, (a,b,z=0) => {
      const p = groundPoint(snapshot, shift(out, b+.73, -a));
      return { x:p.x, y:p.y-z };
    }, 0, 0, character === "resort");
    return;
  }
  if (u < .84 || u > width - .84 || v < .69 || v > height - .69) return;
  if (drive && Math.hypot(drive.x - x - u, drive.y - y - v) < 1.95) return;
  if (bays.some(p => Math.abs(p.x-x-u) < 1.08 && Math.abs(p.y-y-v) < 1.13)) return;
  const project = (a: number,b: number,z = 0) => {
    const p = worldToIso(x+a,y+b,elevation,snapshot.rotation);
    return { x:p.x, y:p.y-z };
  };
  if (!walk.dx) drawEntrance(g, project, u, v, character === "resort");
  else drawEntrance(g, (a,b,z) => project(u+b,v-a,z), 0, 0, character === "resort");
}

/** Low border planting belongs to the access artwork. It never changes a
 * lie or adds an obstacle. Leave edited ground and both approaches open. */
function plantBorders(g: Graphics, snapshot: RenderSnapshot, lot: PropertyAsset, path: Point[]) {
  if (snapshot.graphicsQuality === "low") return;
  const clear = arrivalClearance(snapshot.course, lot);
  const shrubs: Point[] = [];
  function plant(x: number, y: number) {
    if (snapshot.course.theme === "desert" && Math.round(2*(x+y))%3 !== 0) return;
    if (path.some(p => Math.hypot(p.x-x,p.y-y) < .88)) return;
    if (x > lot.x-.25 && y > lot.y-.25 && x < lot.x+lot.width+.25 && y < lot.y+lot.height+.25) return;
    if (![-.23,.23].every(dx => [-.23,.23].every(dy => clear({x:x+dx,y:y+dy})))) return;
    shrubs.push(groundPoint(snapshot,{x,y}));
  }
  const club = snapshot.course.buildings.find(b => b.type === "clubhouse");
  if (club) {
    const { w, d } = buildingSpec(club);
    for (let i = -.75; i < w+1; i += .5) for (const j of [-1.06,d+1.06]) plant(club.x+i,club.y+j);
    for (let j = -.5; j <= d+.5; j += .5) for (const i of [-1.06,w+1.06]) plant(club.x+i,club.y+j);
  }
  const walk = path[0];
  for (let i = .25; i < lot.height; i += .5) for (const x of [lot.x-.38, lot.x+lot.width+.38]) {
    if (Math.abs(x-walk.x) < 1.2) plant(x,lot.y+i);
  }
  for (let i = .25; i < lot.width; i += .5) for (const y of [lot.y-.38, lot.y+lot.height+.38]) {
    if (Math.abs(y-walk.y) < 1.2 && Math.abs(lot.x+i-walk.x) < 2.4) plant(lot.x+i,y);
  }
  if (snapshot.course.theme === "desert" || snapshot.course.theme === "links") {
    const dry = snapshot.course.theme === "desert";
    shrubs.forEach((p,i) => {
      const seed = Math.imul(i*i+19*i+lot.x+17*lot.y,0x45d9f3b) >>> 0;
      drawBorderPlant(g,p,7.2+(seed&7)*.36,seed,dry,!dry,snapshot.graphicsQuality==="high");
    });
    return;
  }
  // Batch flecks by colour so the border stays cheap on a terrain edit.
  const colors = arrivalPalette(snapshot.course.theme).foliage;
  const flecks = colors.map(() => [] as Point[]);
  for (const [i,p] of shrubs.entries()) {
    const r = 6.6 + (i*31 % 7)*.37;
    g.rect(p.x-r,p.y-r*.32,2*r,r*.66);
    g.rect(p.x-r*.73,p.y-r*.84,r*1.46,r*.77);
    for (let j = 0; j < 68; j++) {
      const h = Math.imul(i*79+j*j+17*j,0x45d9f3b) >>> 0;
      const a = (h & 255) * Math.PI/128, d = Math.sqrt((h >>> 8 & 255)/255);
      const u = Math.cos(a)*d, v = Math.sin(a)*d;
      const tone = i % 3 && j % 13 === 0 ? 5+j%2 : Math.max(0,Math.min(4,Math.round(1.55-v*2-u+(h>>>24)/220)));
      flecks[tone].push({x:p.x+r*u,y:p.y+r*(v*.65-.55)});
    }
  }
  if (!shrubs.length) return;
  g.fill({color:0x243c1a,alpha:.72});
  flecks.forEach((dots,i) => {
    for (const p of dots) g.rect(p.x,p.y,i<5 ? 2.3 : 1.5,1.64);
    if (dots.length) g.fill({color:colors[i]});
  });
}

export function drawValet(g: Graphics, snapshot: RenderSnapshot, lot: PropertyAsset, elevation: number, open: boolean) {
  drawLotSurface(g,snapshot,lot,elevation);
  if (!open) return;
  const at = (x: number,y: number,z=0) => {
    const p = groundPoint(snapshot,{x:lot.x+x,y:lot.y+y},elevation);
    return {...p,y:p.y-z};
  };
  for (const y of [1.56,2.64]) line(g,at(.12,y),at(lot.width-.12,y),1.7,0xffe1ac);
  face(g,[at(2.55,2.1),at(2.2,1.87),at(2.2,2.33)],0xffe1ac);
  drawEntrance(g,at,lot.width/2,.78,true);
}
