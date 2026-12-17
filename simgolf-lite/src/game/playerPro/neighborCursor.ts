import type { NeighborCursor } from "../models/playerProTypes";

export const GAP = 5200;
export const MAX_VISITS = 100000;

export function validNeighbor(cursor: NeighborCursor) {
  return cursor && typeof cursor.holeId === "string" && cursor.holeId.length > 0
    && Number.isSafeInteger(cursor.visit) && cursor.visit > 0 && cursor.visit <= MAX_VISITS
    && Number.isSafeInteger(cursor.turn) && cursor.turn >= 0 && cursor.turn <= 256
    && Number.isFinite(cursor.phase) && cursor.phase >= 0 && cursor.phase <= 1
    && Number.isFinite(cursor.waitMs) && cursor.waitMs >= 0 && cursor.waitMs <= GAP;
}
