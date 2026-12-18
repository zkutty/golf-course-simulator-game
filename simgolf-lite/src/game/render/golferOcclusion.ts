import { groundedGolferFrame } from "./golferGrounding";
import { GOLFER_DISPLAY_W, GOLFER_FEET_Y, GOLFER_FRAME_W } from "./golferSprites";
import type { IsoRotation } from "./iso";

interface OcclusionTarget {
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly stroke: boolean;
}

export interface CanopyOccluder {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly solid?: boolean;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly depth: number;
}

const CELL_SIZE = 128;
// Keep the club and the ball at address readable with the same small opening.
const CLUB_HALF_WIDTH = GOLFER_DISPLAY_W / 2;
const BODY_HALF_WIDTH = GOLFER_DISPLAY_W * .28;
const FEET_HALF_WIDTH = GOLFER_DISPLAY_W * .16;
const BODY_HEIGHT = GOLFER_FEET_Y * GOLFER_DISPLAY_W / GOLFER_FRAME_W;

/**
 * Index feet in projected world pixels, before camera pan/zoom. Query only
 * nearby people instead of scanning the entire population for every tree.
 * Grounding and depth are shared with the actual live golfer renderer.
 */
export function indexGolferOcclusion(
  golfers: readonly { readonly x: number; readonly y: number; readonly shot?: "swing" | "putt" | null }[],
  rotation: IsoRotation,
  surfaceHeightAt: (x: number, y: number) => number,
): (prop: CanopyOccluder) => boolean {
  const cells = new Map<number, Map<number, OcclusionTarget[]>>();
  for (const golfer of golfers) {
    const frame = groundedGolferFrame(golfer.x, golfer.y, rotation, surfaceHeightAt);
    const target = { ...frame.screen, depth: frame.depth, stroke: golfer.shot != null };
    const cx = Math.floor(target.x / CELL_SIZE);
    const cy = Math.floor(target.y / CELL_SIZE);
    let column = cells.get(cx);
    if (!column) cells.set(cx, column = new Map());
    const cell = column.get(cy);
    if (cell) cell.push(target);
    else column.set(cy, [target]);
  }
  return (prop) => {
    const left = prop.x - prop.width * prop.anchorX;
    const top = prop.y - prop.height * prop.anchorY;
    // Taper the upper crown instead of fading its transparent rectangular
    // corners. Walking bodies and feet are much narrower than the atlas frame.
    const crownX = left + prop.width / 2;
    const crownY = top + prop.height * (prop.solid ? .5 : .46);
    const radiusX = prop.width * (prop.solid ? .5 : .42);
    const radiusY = prop.height * (prop.solid ? .5 : .4);
    const crownTop = crownY - radiusY;
    const crownBottom = crownY + radiusY;
    const bottom = top + prop.height;
    if (radiusX <= 0 || radiusY <= 0) return false;
    const minX = Math.floor((crownX - radiusX - CLUB_HALF_WIDTH) / CELL_SIZE);
    const maxX = Math.floor((crownX + radiusX + CLUB_HALF_WIDTH) / CELL_SIZE);
    const minY = Math.floor((crownTop - 2) / CELL_SIZE);
    const maxY = Math.floor((bottom + BODY_HEIGHT) / CELL_SIZE);
    for (let cx = minX; cx <= maxX; cx++) {
      const column = cells.get(cx);
      if (!column) continue;
      for (let cy = minY; cy <= maxY; cy++) {
        const cell = column.get(cy);
        if (!cell) continue;
        for (const target of cell) {
          // A tree already behind the person must retain its normal opacity.
          if (prop.depth <= target.depth) continue;
          const bodyTop = target.y - BODY_HEIGHT;
          const bodyBottom = target.y + 2;
          const dx = Math.max(0, Math.abs(target.x - crownX) - BODY_HALF_WIDTH) / radiusX;
          const dy = (Math.max(bodyTop, Math.min(target.y - 6, crownY)) - crownY) / radiusY;
          const crown = dx * dx + dy * dy < 1;
          const feetDx = Math.max(0, Math.abs(target.x - crownX) - FEET_HALF_WIDTH) / radiusX;
          const feetDy = (Math.max(target.y - 6, Math.min(bodyBottom, crownY)) - crownY) / radiusY;
          const feet = feetDx * feetDx + feetDy * feetDy < 1;
          // The atlas contains transparent space above the club and around
          // the head/feet. Only stroke poses get its full width, at hand level.
          const clubDx = Math.max(0, Math.abs(target.x - crownX) - CLUB_HALF_WIDTH) / radiusX;
          const clubDy = (Math.max(target.y - BODY_HEIGHT * .75, Math.min(target.y - 8, crownY)) - crownY) / radiusY;
          const club = target.stroke && clubDx * clubDx + clubDy * clubDy < 1;
          const trunk = Math.abs(target.x - crownX) < BODY_HALF_WIDTH + prop.width * .06
            && bodyBottom > crownBottom && bodyTop < bottom;
          if (prop.solid
            ? bodyBottom > top && bodyTop < bottom
              && Math.abs(target.x - crownX) < radiusX + (target.stroke ? CLUB_HALF_WIDTH : BODY_HALF_WIDTH)
            : crown || feet || club || trunk) return true;
        }
      }
    }
    return false;
  };
}
