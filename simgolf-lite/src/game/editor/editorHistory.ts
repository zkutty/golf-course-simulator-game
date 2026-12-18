import type { Action } from "../../core/actions";
import type { GameState } from "../gameState";
import type { Terrain } from "../models/types";

export interface EditorCapitalSnapshot {
  spent: number;
  refunded: number;
  byTerrainSpent: Partial<Record<Terrain, number>>;
  byTerrainTiles: Partial<Record<Terrain, number>>;
}

export type EditorEditSnapshot = Pick<GameState, "course" | "world"> & {
  capital: EditorCapitalSnapshot;
  // An edit can be followed by a grant or a public fee before Undo.
  // Keep the reversible cash movement separate from those transactions.
  editCash?: number;
  /** Immutable post-stroke snapshot for a private replay, never serialized. */
  afterPaint?: GameState["course"];
};

export interface EditorEditHistory {
  undo: EditorEditSnapshot[];
  redo: EditorEditSnapshot[];
}

const MAX_EDITOR_HISTORY = 20;
const UNDOABLE_EDITOR_ACTIONS = new Set<Action["type"]>([
  "PAINT_TILES", "EDIT_SURFACE_FEATURE", "SCULPT_TILES", "SCULPT_GREEN",
  "PLACE_HOLE", "PLACE_TEE", "MOVE_TEE", "PLACE_GREEN", "MOVE_GREEN",
  "SET_TEE_BOX", "REMOVE_TEE_BOX", "SET_PIN_POSITION", "REMOVE_PIN_POSITION",
  "SET_ACTIVE_PIN_ROTATION", "ADD_WAYPOINT", "UPDATE_WAYPOINT", "REMOVE_WAYPOINT",
  "PLACE_OBSTACLE", "REMOVE_OBSTACLE", "PLACE_BUILDING", "REPAIR_BUILDING_SITE", "REMOVE_BUILDING",
  "PLACE_DECORATION", "REMOVE_DECORATION", "ROTATE_DECORATION", "SET_COURSE_LAYOUTS",
]);

const append = (values: EditorEditSnapshot[], snapshot: EditorEditSnapshot) =>
  [...values.slice(-(MAX_EDITOR_HISTORY - 1)), snapshot];

export const emptyEditorEditHistory = (): EditorEditHistory => ({ undo: [], redo: [] });

export function recordEditorEdit(
  history: EditorEditHistory,
  previous: GameState,
  next: GameState,
  capital: EditorCapitalSnapshot,
  action: Action,
): EditorEditHistory {
  if (next === previous || !UNDOABLE_EDITOR_ACTIONS.has(action.type)) return history;
  return {
    undo: append(history.undo, { course: previous.course, world: previous.world, capital,
      ...((action.type === "PAINT_TILES" || action.type === "EDIT_SURFACE_FEATURE") ? { afterPaint: next.course } : {}),
      ...(["PLACE_HOLE", "PAINT_TILES", "EDIT_SURFACE_FEATURE", "MOVE_TEE", "MOVE_GREEN"].includes(action.type)
        ? { editCash: previous.world.cash - next.world.cash } : {}),
    }),
    redo: [],
  };
}

function restoreEdit(snapshot: EditorEditSnapshot, current: Pick<GameState, "world">): EditorEditSnapshot {
  if (snapshot.editCash === undefined) return snapshot;
  return { ...snapshot, world: { ...current.world, cash: current.world.cash + snapshot.editCash } };
}

export function undoEditorEdit(
  history: EditorEditHistory,
  current: Pick<GameState, "course" | "world">,
  capital: EditorCapitalSnapshot,
): { history: EditorEditHistory; snapshot: EditorEditSnapshot } | null {
  const snapshot = history.undo.at(-1);
  if (!snapshot) return null;
  return {
    snapshot: restoreEdit(snapshot, current),
    history: {
      undo: history.undo.slice(0, -1),
      redo: append(history.redo, { afterPaint: snapshot.afterPaint, course: current.course, world: current.world, capital, editCash: snapshot.editCash === undefined ? undefined : -snapshot.editCash }),
    },
  };
}

export function redoEditorEdit(
  history: EditorEditHistory,
  current: Pick<GameState, "course" | "world">,
  capital: EditorCapitalSnapshot,
): { history: EditorEditHistory; snapshot: EditorEditSnapshot } | null {
  const snapshot = history.redo.at(-1);
  if (!snapshot || current.world.cash + (snapshot.editCash ?? 0) < 0) return null;
  return {
    snapshot: restoreEdit(snapshot, current),
    history: {
      undo: append(history.undo, { afterPaint: snapshot.afterPaint, course: current.course, world: current.world, capital, editCash: snapshot.editCash === undefined ? undefined : -snapshot.editCash }),
      redo: history.redo.slice(0, -1),
    },
  };
}
