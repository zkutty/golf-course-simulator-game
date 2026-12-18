import type { Graphics } from "pixi.js";
import type { BuildingType, LandTheme, Point } from "../../../game/models/types";
import { TILE_W } from "../../../game/render/iso";

// The 30 authored tier frames share four base silhouettes. Their last
// opaque scanlines cut through the frontage, to the right of the pivot.
// Register the two visible wall edges to the 2:1 diamond, independently
// of the roof, tier, atlas resolution and camera heading.
const registration = {
  clubhouse: { left: 17, up: 30, sourceWidth: 256, tiles: 3 },
  pro_shop: { left: 17, up: 13, sourceWidth: 192, tiles: 2 },
  snack_bar: { left: 11, up: 14, sourceWidth: 192, tiles: 2 },
  cart_rental: { left: 4, up: 16, sourceWidth: 192, tiles: 2 },
} as const;

export function buildingArtPosition(type: BuildingType, front: Point): Point {
  const { left, up } = registration[type];
  return { x: front.x - left * TILE_W/64, y: front.y - up * TILE_W/64 };
}

/** Continue the cropped sill and front tyre onto the pad. Coordinates are
 * authored source pixels measured from each frame's bottom-left corner.
 * Draw behind the sprite so the painted edge hides the join. */
export function drawBuildingFooting(g: Graphics, type: BuildingType, theme: LandTheme, art: Point, low: boolean) {
  const { sourceWidth, tiles } = registration[type];
  const scale = tiles * TILE_W / sourceWidth;
  const x = (u: number) => art.x + (u - sourceWidth/2)*scale;
  const y = (v: number) => art.y + v*scale;
  const face = (color: number, points: number[], alpha = 1) => {
    g.poly(points.map((v, i) => i%2 ? y(v) : x(v)));
    g.fill({color, alpha});
  };
  const light = theme === "links" ? 0xbabaac : theme === "desert" ? 0xe5b373 : 0xd0b591;
  const stone = theme === "links" ? 0x76766a : theme === "desert" ? 0x98643c : 0x866a4b;
  const dark = theme === "links" ? 0x424741 : theme === "desert" ? 0x644028 : 0x50412d;
  const contact = 0x282218;
  // Continue the return face of the stone planter around its corner.
  // The small foliage flecks are grouped into four fills on this static pad.
  const planter = (left: number, corner: number, right: number, depth: number) => {
    face(dark, [left,-3, right+4,-3, corner,depth+5, left,4]);
    face(stone, [left,0, corner,depth, corner,depth+4, left,4]);
    face(light, [left,-2, corner,depth-2, right,-2, corner,depth, left,1]);
    face(0x293313, [left,-3, right,-3, corner,depth-2]);
    if (low) return;
    for (const [row, color] of [0x172508,0x47561a,0x71812a,0xe0ae38].entries()) {
      const count = row === 3 ? 3 : 14;
      for (let i=0; i<count; i++) {
        const seed = Math.imul(i*i+41*i+row*77+corner,0x45d9f3b) >>> 0;
        const u = left + 3 + (right-left-8)*(seed&255)/255;
        const span = u < corner ? (u-left)/(corner-left) : (right-u)/(right-corner);
        const v = (depth-1)*span * (.13 + .78*((seed>>>16)&255)/255);
        g.rect(x(u),y(v-2),scale*(row === 3 ? 1.5 : 2.3),1.8*scale);
      }
      g.fill({color,alpha:.93});
    }
    for (const a of [.4,.8]) {
      const u = left + (corner-left)*a;
      g.rect(x(u), y(a*depth), scale, 3*scale);
    }
    g.fill({color:contact,alpha:.83});
  };
  if (type === "cart_rental") {
    face(contact, [11,-27, 61,-13, 156,-6, 138,6, 98,16, 61,5], .45);
    face(0x26241e, [61,-3, 111,-3, 107,2, 90,9, 68,4], 1);
    face(0x151613, [78,-2, 102,-2, 102,6, 98,10, 94,12, 85,11, 79,6]);
    g.ellipse(x(95), y(1), 8*scale, 9*scale);
    g.fill({color:0x26251e});
    g.ellipse(x(95), y(1), 5*scale, 5.6*scale);
    g.fill({color:stone});
    g.ellipse(x(95), y(1), 2.5*scale, 2.5*scale);
    g.fill({color:light});
    face(0x334410, [124,-2, 148,-2, 125,10, 117,7]);
    face(0x4f331a, [118,-2, 127,-2, 127,9, 124,11, 118,9]);
    face(0x985728, [119,-1, 124,-1, 124,10, 119,8]);
    face(0xc38545, [119,-1, 120,-1, 120,8, 119,8]);
    return;
  }
  if (type === "clubhouse") {
    face(contact, [48,-21, 94,-3, 239,-10, 189,19, 138,25, 104,12], .42);
    face(dark, [82,-3, 135,-3, 107,11]);
    face(light, [79,-4, 103,-4, 103,6, 98,6]);
    face(stone, [87,-1, 105,6, 105,9, 85,0]);
    face(dark, [99,-2, 109,-2, 109,10, 99,7]);
    face(stone, [100,-1, 106,0, 106,8, 100,6]);
    face(light, [100,1, 106,3, 106,5, 100,3]);
    face(dark, [112,-3, 182,-3, 163,14, 134,14]);
    face(stone, [146,-1, 168,-1, 168,11, 146,4]);
    face(light, [147,-1, 167,5, 167,7, 147,1]);
    planter(117,139,163,11);
    planter(170,188,227,12);
    return;
  }
  const corner = type === "pro_shop" ? 118 : 100;
  const end = type === "pro_shop" ? 157 : 150;
  face(contact, [corner-25,-4, end+8,-4, corner+17,15, corner-5,8], .4);
  face(dark, [corner-25,-2, corner+17,-2, corner,10]);
  face(stone, [corner-23,-2, corner,-2, corner,9]);
  face(light, [corner-18,-2, corner,-2, corner,4]);
  planter(corner, corner+16, end, 7);
}
