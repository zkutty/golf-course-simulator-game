import { DECORATION_KINDS } from "../game/models/decorations";
import { isPlantId, plantDefinition } from "../game/models/plantRegistry";

/** Resume the selected tool without building the full visual catalog. */
export function designEditingMode(itemId: string): "OBSTACLE" | "DECOR" | "PAINT" {
  if (itemId === "nature:rock") return "OBSTACLE";
  if (itemId.startsWith("plant:")) {
    const id = itemId.slice(6);
    if (isPlantId(id)) return plantDefinition(id).semantics.kind === "obstacle" ? "OBSTACLE" : "DECOR";
  }
  if (DECORATION_KINDS.some(kind => itemId === `decor:${kind}`)) return "DECOR";
  return "PAINT";
}
