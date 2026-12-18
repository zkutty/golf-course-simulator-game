import type { Point } from "../../../game/models/types";

export type Box = Point & { width: number; height: number };
type Size = Pick<Box, "width" | "height">;
type Panel = { right: number; bottom: number };

export function silhouette(foot: Point, zoom: number): Box {
  return { x: foot.x - 14 * zoom, y: foot.y - 39 * zoom, width: 28 * zoom, height: 43 * zoom };
}

export function flagBounds(pin: Point, zoom: number): Box {
  return { x: pin.x - 6 * zoom, y: pin.y - 49 * zoom, width: 30 * zoom, height: 54 * zoom };
}

function overlaps(a: Box, b: Box, gap = 0) {
  return a.x < b.x + b.width + gap && b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
}

/** Keep the flag flying if a shorter pennant clears the player. The pole
 * can be lifted, but the actual cup and the ball never leave their lie. */
export function practicePennant(pin: Point, occupied: readonly Box[]) {
  const pole = { x: pin.x - 2, y: pin.y - 47, width: 4, height: 48 };
  const flag = { x: pin.x, y: pin.y - 48, width: 24, height: 17 };
  let width = 1;
  for (const b of occupied) {
    if (overlaps(pole, b)) return 0;
    if (overlaps(flag, b)) width = Math.min(width, (b.x - pin.x - 1) / flag.width);
  }
  return width >= .45 ? width : 0;
}

/** Place the actual measured text or the full pop/fade envelope of an
 * emote. Try both sides of the speaker before moving up another line.
 * Bound the search so a reply never drifts away to a different green. */
export function greenLabel(anchor: Point, size: Size, viewport: Size, occupied: readonly Box[], panel?: Panel, below?: number) {
  const { width, height } = size;
  if (anchor.x <= 0 || anchor.x >= viewport.width || anchor.y <= 0 || anchor.y >= viewport.height
    || width > viewport.width - 16) return;
  const center = anchor.x - width / 2;
  const limit = Math.max(44, width / 2 + 6);
  for (let row = 0; row <= (below == null ? 4 : 5); row++) {
    const y = row === 5 ? Math.ceil(below! + 6) : Math.floor(anchor.y - height - 5 - row * (height + 5));
    if (y < 59) continue;
    if (y + height > viewport.height - 40) continue;
    const left = panel && y < panel.bottom + 5 ? panel.right + 8 : 8;
    const right = viewport.width - width - 8;
    if (right < left) continue;
    for (const dx of [0, -limit / 2, limit / 2, -limit, limit]) {
      const x = Math.max(left, Math.min(right, Math.round(center + dx)));
      if (Math.abs(x - center) > limit + 1) continue;
      const box = { x, y, width, height };
      if (!occupied.some(b => overlaps(box, b, 4))) return box;
    }
  }
  // Near the top HUD a crossing partner can close the space below the
  // speaker too. Keep the tail beside the speaker's shoulder in that case.
  if (below == null) return;
  const y = Math.max(59, Math.round(anchor.y + (below - anchor.y) * .34 - height / 2));
  if (y + height > viewport.height - 40) return;
  const left = panel && y < panel.bottom + 5 ? panel.right + 8 : 8;
  const offset = Math.ceil((below - anchor.y - 5) * 14 / 45) + 8;
  for (const x of [Math.floor(anchor.x - offset - width), Math.ceil(anchor.x + offset)]) {
    if (x < left || x + width > viewport.width - 8) continue;
    const box = { x, y, width, height };
    if (!occupied.some(b => overlaps(box, b, 5))) return { ...box, side: true };
  }
}
