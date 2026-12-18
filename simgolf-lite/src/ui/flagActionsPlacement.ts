export interface FlagAnchor {
  x: number;
  y: number;
  tee?: { x: number; y: number };
}

export interface FlagActionRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FlagActionPlacement {
  left: number;
  top: number;
  tipX: number;
  tipY: number;
  detached?: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function intersects(a: FlagActionRect, b: FlagActionRect, gap: number): boolean {
  return a.left < b.left + b.width + gap && a.left + a.width > b.left - gap
    && a.top < b.top + b.height + gap && a.top + a.height > b.top - gap;
}

// Clip the tee-to-flag segment against the card, including breathing room for
// the shot line. This also protects the tee marker when it is in the viewport.
function crossesRoute(anchor: FlagAnchor, rect: FlagActionRect): boolean {
  if (!anchor.tee) return false;
  let from = 0;
  let to = 1;
  const delta = { x: anchor.x - anchor.tee.x, y: anchor.y - anchor.tee.y };
  for (const [start, direction, min, max] of [
    [anchor.tee.x, delta.x, rect.left - 14, rect.left + rect.width + 14],
    [anchor.tee.y, delta.y, rect.top - 14, rect.top + rect.height + 14],
  ]) {
    if (direction === 0) {
      if (start < min || start > max) return false;
    } else {
      const a = (min - start) / direction;
      const b = (max - start) / direction;
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
      if (from > to) return false;
    }
  }
  return true;
}

/** Choose a clear map location; detached invitations never imply a flag location. */
export function placeFlagActions({ anchor, pane, card, obstacles = [], courseWide, practiceFallback }: {
  courseWide?: boolean;
  practiceFallback?: boolean;
  anchor: FlagAnchor | null;
  pane: { width: number; height: number };
  card: { width: number; height: number };
  obstacles?: readonly FlagActionRect[];
}): FlagActionPlacement | null {
  if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)
    || card.width > pane.width - 16 || card.height > pane.height - 16) return null;
  const { x, y } = anchor;
  const { width, height } = card;
  const offscreen = x < 0 || y < 0 || x > pane.width || y > pane.height;
  if (offscreen && !courseWide && !practiceFallback) return null;
  const gap = 30;
  const candidates = offscreen ? [] : [
    [x - width / 2, y - height - gap],
    [x - width + 22, y - height - gap],
    [x - 22, y - height - gap],
    [x + gap, y - height / 2],
    [x - width - gap, y - height / 2],
    [x - width / 2, y + gap],
    [x - 22, y + gap],
    [x - width + 22, y + gap],
    [x + 30, y - height - 30],
    [x - width - 30, y - height - 30],
    [x + 30, y + 30],
    [x - width - 30, y + 30],
  ];
  let best: FlagActionPlacement | null = null;
  let bestScore = Infinity;
  for (const [rawLeft, rawTop] of candidates) {
    const left = clamp(rawLeft, 8, pane.width - width - 8);
    const top = clamp(rawTop, 8, pane.height - height - 8);
    const tipX = clamp(x, left + 10, left + width - 10);
    const tipY = clamp(y, top + 10, top + height - 10);
    const distance = Math.hypot(tipX - x, tipY - y);
    const rect = { left, top, width, height };
    const clearRadius = Math.hypot(clamp(x, left, left + width) - x, clamp(y, top, top + height) - y);
    if (clearRadius < 28 || distance > 110 || crossesRoute(anchor, rect)
      || obstacles.some(obstacle => intersects(rect, obstacle, 7))) continue;
    // Above the flag leaves the approach visible. Side/below positions remain
    // available when the navigation tray or minimap occupies the preferred spot.
    const score = distance + (top + height <= y ? 0 : top >= y ? 16 : 10);
    if (score < bestScore) {
      bestScore = score;
      best = { left, top, tipX, tipY };
    }
  }
  if (best || (!courseWide && !practiceFallback)) return best;

  // When a flag is outside the view or hemmed in, retain an invitation in
  // clear space without pointing to another hole or moving the camera.
  const rows = [8, pane.height - height - 8, ...obstacles.flatMap(o => [o.top + o.height + 8, o.top - height - 8])].sort((a, b) => a - b);
  for (const top of rows) {
    if (top < 8 || top + height > pane.height - 8) continue;
    for (const left of [8, pane.width - width - 8, (pane.width - width) / 2,
      ...obstacles.flatMap(o => [o.left + o.width + 8, o.left - width - 8])]) {
      if (left < 8 || left + width > pane.width - 8) continue;
      const rect = { left, top, width, height };
      if (crossesRoute(anchor, rect) || obstacles.some(o => intersects(rect, o, 7))
        || intersects(rect, { left: x, top: y, width: 0, height: 0 }, 28)) continue;
      return { left, top, tipX: left, tipY: top, detached: true };
    }
  }
  return null;
}
