import type { Obstacle } from "../../../game/models/types";

/** A planted tree keeps its size when a neighbour is added to the grove. */
export function firstFairwayPropScale(type: Obstacle["type"]): number {
  return type === "tree" ? 1.75 : type === "bush" ? 1.22 : 1.18;
}
