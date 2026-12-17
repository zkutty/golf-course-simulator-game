import { pointToSegmentDistance } from "../geometry/componentRings";
import type { Course, Point } from "../models/types";
import { createInvitedPreviewEvidence } from "../onboarding/invitedPreview";
import { compareOpening, freezeOpeningContext } from "../onboarding/openingDemo";
import type { EditorEditSnapshot } from "./editorHistory";

/** A local association with the played line, never a claim that a score improved.
 * Use the committed difference (including automatically connected path cells),
 * not the attempted brush, selected hole or pointer position. */
export function terrainReceipt(before: Course, after: Course) {
  if (before.width !== after.width || before.height !== after.height || before.tiles === after.tiles) return null;
  const cells: Point[] = [];
  for (let i = 0; i < after.tiles.length; i++) {
    if (after.tiles[i] !== before.tiles[i]) cells.push({ x: i % after.width, y: Math.floor(i / after.width) });
  }
  if (!cells.length) return null;
  const holes: number[] = [];
  after.holes.forEach((hole, index) => {
    if (!hole.tee || !hole.green) return;
    const route = [hole.tee, ...hole.waypoints ?? [], hole.green];
    if (route.some((end, i) => i > 0 && cells.some(cell =>
      pointToSegmentDistance(cell, route[i - 1], end) <= 2))) holes.push(index);
  });
  return { holes, count: cells.length };
}

/** Both plans use the same pre-edit world, invitation seed, tee and pin.
 * This is a private comparison. No live golfer or accounting state is touched. */
export function compareTerrainEdit(edit: EditorEditSnapshot, index: number) {
  if (!edit.afterPaint) return null;
  const before = createInvitedPreviewEvidence(edit.course, edit.world, true, index);
  const after = createInvitedPreviewEvidence(edit.afterPaint, edit.world, true, index);
  if (!before || !after || !before.group.every((g, i) => {
    const a = g.shots[0]?.from, b = after.group[i]?.shots[0]?.from;
    return a && b && a.x === b.x && a.y === b.y && g.id === after.group[i].id;
  })) return null;
  const result = compareOpening(before, after, freezeOpeningContext(before), edit.editCash ?? null);
  return result.status === "unsupported" ? null : result.measures;
}
