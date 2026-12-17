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
  afterWorld?: GameState["world"];
  afterCourse?: GameState["course"];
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
  "MOVE_GROUND_OBJECT", "PLACE_HOLE_TEMPLATE", "PLACE_OBSTACLE", "REMOVE_OBSTACLE", "PLACE_BUILDING", "REPAIR_BUILDING_SITE", "REMOVE_BUILDING",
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
  if (next.course === previous.course) return history;
  // A property purchase, parcel sale or a new operating week must never be
  // undone as a side effect of rolling back an older editor snapshot.
  if (!UNDOABLE_EDITOR_ACTIONS.has(action.type)) return emptyEditorEditHistory();
  return {
    undo: append(history.undo, { course: previous.course, world: previous.world, capital,
      ...((action.type === "PAINT_TILES" || action.type === "EDIT_SURFACE_FEATURE") ? { afterPaint: next.course } : {}),
      editCash: previous.world.cash - next.world.cash,
      afterWorld: next.world,
      afterCourse: next.course,
    }),
    redo: [],
  };
}

function restoreEdit(snapshot: EditorEditSnapshot, current: Pick<GameState, "course" | "world">): EditorEditSnapshot | null {
  if (snapshot.editCash === undefined) return snapshot;
  if (current.course === snapshot.afterCourse && current.world === snapshot.afterWorld) return snapshot;
  const cash = current.world.cash + snapshot.editCash;
  if (cash < 0 && snapshot.editCash < 0) return null;
  // Preserve later receipts, days and operating data. Restore only fields
  // changed by this edit, including a redeemed plant reward if still current.
  const world = { ...current.world, cash };
  if (snapshot.afterWorld) {
    for (const k of Object.keys({ ...snapshot.world, ...snapshot.afterWorld }) as (keyof GameState["world"])[]) {
      if (k === "cash" || snapshot.world[k] === snapshot.afterWorld[k]) continue;
      if (current.world[k] === snapshot.afterWorld[k]) Object.assign(world, { [k]: snapshot.world[k] });
    }
  }
  let course = snapshot.course;
  const expected = snapshot.afterCourse;
  if (expected && current.course !== expected) {
    // Preserve later operating changes to untouched fields. Never revive
    // a stale site over a more recent construction or ownership change.
    if (expected.property !== current.course.property || expected.estate !== current.course.estate) return null;
    course = { ...current.course };
    for (const key of Object.keys({ ...expected, ...snapshot.course }) as (keyof GameState["course"])[]) {
      if (expected[key] === snapshot.course[key]) continue;
      if (expected[key] !== current.course[key]) return null;
      Object.assign(course, { [key]: snapshot.course[key] });
    }
  }
  return { ...snapshot, world, course };
}

export function undoEditorEdit(
  history: EditorEditHistory,
  current: Pick<GameState, "course" | "world">,
  capital: EditorCapitalSnapshot,
): { history: EditorEditHistory; snapshot: EditorEditSnapshot } | null {
  const snapshot = history.undo.at(-1);
  if (!snapshot) return null;
  const restored = restoreEdit(snapshot, current);
  if (!restored) return null;
  return {
    snapshot: restored,
    history: {
      undo: history.undo.slice(0, -1),
      redo: append(history.redo, { afterPaint: snapshot.afterPaint, afterCourse: restored.course, afterWorld: restored.world, course: current.course, world: current.world, capital, editCash: snapshot.editCash === undefined ? undefined : -snapshot.editCash }),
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
  const restored = restoreEdit(snapshot, current);
  if (!restored) return null;
  return {
    snapshot: restored,
    history: {
      undo: append(history.undo, { afterPaint: snapshot.afterPaint, afterCourse: restored.course, afterWorld: restored.world, course: current.course, world: current.world, capital, editCash: snapshot.editCash === undefined ? undefined : -snapshot.editCash }),
      redo: history.redo.slice(0, -1),
    },
  };
}
