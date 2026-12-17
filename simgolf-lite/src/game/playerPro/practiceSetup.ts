import { isOwnedTile } from "../estate/estate";
import { getPinPosition, getTeeBox } from "../models/courseSetup";
import type { Course, Hole, PinRotation, TeeSet } from "../models/types";

/** Practice requires the exact selected setup, even if a routed round could use a fallback. */
export function practiceSetupBlocker(course: Course, hole: Hole | undefined, teeSet: TeeSet, rotation: PinRotation) {
  const tee = hole && getTeeBox(hole, teeSet);
  const pin = hole && getPinPosition(hole, rotation);
  if (!tee || !pin) return "practice.pick";
  if (!isOwnedTile(course, tee.x, tee.y)) return "practice.moveTee";
  if (!isOwnedTile(course, pin.x, pin.y)) return "practice.moveFlag";
  return null;
}
