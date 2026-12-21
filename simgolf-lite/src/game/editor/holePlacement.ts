import { formatQuote } from "../../i18n/format";
import { recordTeeGround } from "./teeGround";
import { isOwnedTile } from "../estate/estate";
import { buildingAtTile } from "../models/buildings";
import { decorationAtTile } from "../models/decorations";
import { maxSlopeInRect } from "../models/elevation";
import { samePoint, validateHoleCourseSetup, withNormalizedHoleSetup } from "../models/courseSetup";
import { computeTerrainChangeCost } from "../models/terrainEconomics";
import { isWaterHazard } from "../models/terrainRules";
import type { Course, Point } from "../models/types";

export function markerSiteIssue(course: Course, point: Point) {
  const { x, y } = point;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= course.width || y >= course.height
    || !isOwnedTile(course, x, y)) return "Choose a spot on your land.";
  const terrain = course.tiles[y * course.width + x];
  if (isWaterHazard(terrain)) return "Choose dry ground.";
  if (course.holes.some(h => [h.tee, h.green, ...Object.values(h.teeBoxes ?? {}), ...Object.values(h.pinPositions ?? {})].some(p => samePoint(p, point)))) return "Move away from the other marker.";
  if (course.property?.assets.some(asset =>
    (x >= asset.x && y >= asset.y && x < asset.x + asset.width && y < asset.y + asset.height)
    || asset.route?.points.some(p => samePoint(p, point))
    || asset.pedestrianRoute?.points.some(p => samePoint(p, point)))) return "Move clear of the facility or its access route.";
  if (buildingAtTile(course, x, y) || decorationAtTile(course, x, y)
    || course.obstacles.some(o => samePoint(o, point))) return "Choose a clear tile.";
  if (maxSlopeInRect(course, x - 1, y - 1, x + 1, y + 1) > 1) return "Level the site first.";
  return null;
}

/** The preview and the reducer use the same two charged cells. A legal construction
 * can still need route repairs before it is safe to host a group. */
export function holePlacement(course: Course, index: number, tee: Point, green: Point, multiplier: number, cash: number) {
  const current = course.holes[index];
  if (!current || current.green || (current.tee && !samePoint(current.tee, tee))) return { error: "Choose an unfinished hole." } as const;
  const issue = (!current.tee && markerSiteIssue(course, tee)) || markerSiteIssue(course, green);
  if (issue || samePoint(tee, green)) return { error: issue || "Move the flag away from the tee." } as const;
  const hole = withNormalizedHoleSetup({ ...current, tee, green, teeBoxes: { ...current.teeBoxes, member: tee },
    pinPositions: { ...current.pinPositions, A: green } });
  const invalid = validateHoleCourseSetup(course, hole).find(x => x.code === "DUPLICATE" || x.code === "TEE_ORDER");
  if (invalid) return { error: invalid.message } as const;
  const a = tee.y * course.width + tee.x, b = green.y * course.width + green.x;
  const cost = (current.tee ? 0 : computeTerrainChangeCost(course.tiles[a], "tee", multiplier, course.theme).net)
    + computeTerrainChangeCost(course.tiles[b], "green", multiplier, course.theme).net;
  if (cost > cash) return { error: "Need " + formatQuote(cost) + " for both markers." } as const;
  const holes = course.holes.slice(), tiles = course.tiles.slice();
  holes[index] = current.tee ? hole : recordTeeGround(course, hole, "member", tee);
  tiles[a] = "tee";
  tiles[b] = "green";
  return { error: null, cost, course: { ...course, holes, tiles } } as const;
}
