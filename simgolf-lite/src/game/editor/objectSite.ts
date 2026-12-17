import { buildingAtTile } from "../models/buildings";
import { decorAt, markerAt, propertyAt } from "../models/siteOccupancy";
import type { Course, Point } from "../models/types";

export function objectSiteOccupied(course: Course, { x, y }: Point): boolean {
  return !!buildingAtTile(course, x, y) || decorAt(course, x, y) || propertyAt(course, x, y) || markerAt(course, x, y);
}

export function markerObstruction(course: Course, point: Point): boolean {
  const { x, y } = point;
  return !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= course.width || y >= course.height
    || objectSiteOccupied(course, point) || course.obstacles.some(o => o.x === x && o.y === y);
}
