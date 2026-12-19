import type { Course, Point } from "../models/types";
import type { PropertyAsset } from "./types";

/** Older editors could paint golf over a working entrance. Preserve the
 * saved graph and its economics until the player reviews a new route. */
export function onPlayingSurface(course: Course, p: Point) {
  const index = Math.floor(p.y) * course.width + Math.floor(p.x);
  const tile = course.tiles[index];
  return tile === "fairway" || tile === "green" || tile === "tee" || tile === "water" || tile === "wetland"
    || (tile === "sand" && (course.theme !== "desert" || course.surfaceIntent?.features.some(f => f.coverage.includes(index)) === true));
}

export function overlapsPlay(course: Course, asset: PropertyAsset) {
  if (asset.kind === "road") return asset.route?.points.some(p => onPlayingSurface(course,p)) ?? false;
  if (asset.pedestrianRoute?.points.some(p => onPlayingSurface(course,p))) return true;
  for (let y = asset.y; y < asset.y + asset.height; y++) {
    for (let x = asset.x; x < asset.x + asset.width; x++) {
      if (onPlayingSurface(course,{x,y})) return true;
    }
  }
  return false;
}
