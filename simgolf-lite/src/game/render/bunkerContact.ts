import { bunkerInteriorAtWorld, type BallCourse } from "../geometry/bunkerContact";
import { hazardDepthProfile, hazardInteriorDropAt } from "./hazardDepth";

export { ballTerrainAt, bunkerContactRings } from "../geometry/bunkerContact";

/** Ground shadows and feet on the sloping face, leaving the collar at grade. */
export function bunkerDepthAtWorld(course: BallCourse, x: number, y: number): number {
  const interior = bunkerInteriorAtWorld(course, x, y);
  if (!interior) return 0;
  return hazardInteriorDropAt(hazardDepthProfile("sand", interior.cellCount)!, interior.distance);
}
