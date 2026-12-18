import type { Action } from "../../core/actions";
import type { GameState } from "../gameState";
import { buildingTiles } from "../models/buildings";
import { decorationTiles } from "../models/decorations";
import type { Point } from "../models/types";
import type { PlacementReceipt } from "./placementFeedback";

/** Derive one transient reward from the committed transaction, never the hover quote. */
export function committedPlacement(before: GameState, after: GameState, action: Action, at: number): PlacementReceipt | null {
  const course = after.course;
  if (course === before.course) return null;
  const payment = { cost: before.world.cash - after.world.cash, at };
  switch (action.type) {
    case "PLACE_HOLE":
      return { ...action.green, ...payment, kind: "markers", tiles: [action.tee, action.green] };
    case "PLACE_TEE":
    case "PLACE_GREEN":
      return { ...action.position, ...payment, kind: "markers" };
    case "PAINT_TILES":
    case "EDIT_SURFACE_FEATURE": {
      if (course.tiles === before.course.tiles) return null;
      // The reducer clips protected ground and may insert path connections.
      // Inspect once per commit so only real changes light up. Use the last
      // accepted input as the label anchor, including for backwards drags.
      const tiles: Point[] = [];
      for (let i = 0; i < course.tiles.length; i++) {
        if (course.tiles[i] !== before.course.tiles[i]) {
          tiles.push({ x: i % course.width, y: Math.floor(i / course.width) });
        }
      }
      if (!tiles.length) return null;
      let anchor = tiles[tiles.length - 1];
      if (action.type === "PAINT_TILES") {
        for (let n = action.tiles.length - 1; n >= 0; n--) {
          const { x, y } = action.tiles[n];
          const i = y * course.width + x;
          if (x >= 0 && x < course.width && y >= 0 && y < course.height && course.tiles[i] !== before.course.tiles[i]) {
            anchor = { x, y };
            break;
          }
        }
      }
      return { ...anchor, ...payment, kind: "paint", tiles };
    }
    case "PLACE_DECORATION": {
      const { x, y } = action.decoration;
      return { x, y, ...payment, kind: "landscape", tiles: decorationTiles(action.decoration) };
    }
    case "PLACE_BUILDING": {
      const { x, y } = action;
      const building = course.buildings?.find(b => b.x === x && b.y === y);
      return building ? { x, y, ...payment, kind: "landscape", tiles: buildingTiles(building) } : null;
    }
    case "PLACE_OBSTACLE":
      return { x: action.x, y: action.y, ...payment, kind: "landscape" };
    default:
      return null;
  }
}
