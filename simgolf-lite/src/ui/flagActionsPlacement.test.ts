import { describe, expect, it } from "vitest";
import { placeFlagActions, type FlagActionRect } from "./flagActionsPlacement";

const card = { width: 184, height: 60 };
const phonePane = { width: 355, height: 370 };
const phoneControls: FlagActionRect[] = [
  { left: 12, top: 10, width: 324, height: 48 },
  { left: 232, top: 70, width: 96, height: 96 },
  { left: 12, top: 282, width: 324, height: 78 },
];
const overlaps = (a: FlagActionRect, b: FlagActionRect) => a.left < b.left + b.width
  && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top;

describe("flag action placement", () => {
  it("offers a course-wide watch action without a leader when the flag is offscreen", () => {
    const state = { anchor: { x: 500, y: 520 }, pane: phonePane, card, obstacles: phoneControls };
    expect(placeFlagActions(state)).toBeNull();
    const action = placeFlagActions({ ...state, courseWide: true });
    expect(action?.detached).toBe(true);
    for (const control of phoneControls) expect(overlaps({ ...action!, ...card }, control)).toBe(false);
    expect(placeFlagActions({ ...state, courseWide: true, obstacles: [{ left: 0, top: 0, ...phonePane }] })).toBeNull();
  });

  it("retains hole practice offscreen without a misleading leader", () => {
    const position = placeFlagActions({ anchor: { x: 500, y: 520, tee: { x: 40, y: 240 } },
      pane: phonePane, card, obstacles: phoneControls, practiceFallback: true });
    expect(position?.detached).toBe(true);
    for (const obstacle of phoneControls) expect(overlaps({ ...position!, ...card }, obstacle)).toBe(false);
  });

  it("finds detached practice when a long diagonal has no nearby slot", () => {
    const anchor = { x: 310, y: 320, tee: { x: 30, y: 40 } };
    const obstacles = [{ left: 205, top: 220, width: 145, height: 145 }];
    const state = { anchor, pane: phonePane, card, obstacles };
    expect(placeFlagActions(state)).toBeNull();
    const position = placeFlagActions({ ...state, practiceFallback: true });
    expect(position?.detached).toBe(true);
    for (const obstacle of obstacles) expect(overlaps({ ...position!, ...card }, obstacle)).toBe(false);
    // A sampled diagonal plus its tee must remain outside the invitation.
    for (let step = 0; step <= 100; step++) {
      const x = anchor.tee.x + (anchor.x - anchor.tee.x) * step / 100;
      const y = anchor.tee.y + (anchor.y - anchor.tee.y) * step / 100;
      expect(x >= position!.left - 14 && x <= position!.left + card.width + 14
        && y >= position!.top - 14 && y <= position!.top + card.height + 14).toBe(false);
    }
  });

  it("reports no placement when even a detached practice invitation cannot fit", () => {
    expect(placeFlagActions({ anchor: { x: 500, y: 520 }, pane: phonePane, card,
      practiceFallback: true, obstacles: [{ left: 0, top: 0, ...phonePane }] })).toBeNull();
    expect(placeFlagActions({ anchor: null, pane: phonePane, card, practiceFallback: true })).toBeNull();
  });

  it("keeps phone practice beside its flag, clear of the minimap, controls, and approach", () => {
    const anchor = { x: 205, y: 200, tee: { x: 45, y: 265 } };
    const position = placeFlagActions({ anchor, pane: phonePane, card, obstacles: phoneControls });
    expect(position).not.toBeNull();
    const rect = { ...position!, ...card };
    expect(rect.top + rect.height).toBeLessThan(anchor.y);
    for (const control of phoneControls) expect(overlaps(rect, control)).toBe(false);
    expect(rect.left).toBeGreaterThanOrEqual(8);
    expect(rect.left + rect.width).toBeLessThanOrEqual(phonePane.width - 8);
  });

  it("fits a 320px phone with its minimap still present", () => {
    const pane = { width: 285, height: 350 };
    const obstacles = [
      { left: 8, top: 8, width: 269, height: 48 },
      { left: 181, top: 65, width: 96, height: 96 },
      { left: 8, top: 270, width: 269, height: 72 },
    ];
    const compactCard = { width: 164, height: 60 };
    const position = placeFlagActions({ anchor: { x: 190, y: 207, tee: { x: 45, y: 245 } }, pane, card: compactCard, obstacles });
    expect(position).not.toBeNull();
    for (const obstacle of obstacles) expect(overlaps({ ...position!, ...compactCard }, obstacle)).toBe(false);
    expect(position!.left + compactCard.width).toBeLessThanOrEqual(pane.width - 8);
  });

  it("uses the side or below when a laptop top tray blocks the preferred location", () => {
    const anchor = { x: 510, y: 100, tee: { x: 220, y: 420 } };
    const obstacle = { left: 8, top: 8, width: 940, height: 67 };
    const position = placeFlagActions({ anchor, pane: { width: 960, height: 540 }, card, obstacles: [obstacle] });
    expect(position).not.toBeNull();
    expect(position!.left).toBeGreaterThan(anchor.x);
    expect(overlaps({ ...position!, ...card }, obstacle)).toBe(false);
  });

  it("does not cover a vertical route above the flag", () => {
    const anchor = { x: 300, y: 250, tee: { x: 300, y: 30 } };
    const position = placeFlagActions({ anchor, pane: { width: 640, height: 480 }, card });
    expect(position).not.toBeNull();
    const rect = { ...position!, ...card };
    expect(rect.left > 314 || rect.left + rect.width < 286 || rect.top > 264).toBe(true);
  });

  it("hides for an absent, invalid, or offscreen flag", () => {
    for (const anchor of [null, { x: -1, y: 100 }, { x: 356, y: 100 }, { x: 100, y: -1 }, { x: 100, y: 371 }, { x: NaN, y: 100 }]) {
      expect(placeFlagActions({ anchor, pane: phonePane, card })).toBeNull();
    }
  });

  it("hides when the remaining landscape cannot fit a clear action", () => {
    expect(placeFlagActions({ anchor: { x: 150, y: 150 }, pane: phonePane, card,
      obstacles: [{ left: 0, top: 0, ...phonePane }] })).toBeNull();
    expect(placeFlagActions({ anchor: { x: 80, y: 90 }, pane: { width: 180, height: 180 }, card })).toBeNull();
  });

  it("keeps space around the flag even after clamping near viewport edges", () => {
    for (const anchor of [{ x: 8, y: 8 }, { x: 347, y: 8 }, { x: 8, y: 362 }, { x: 347, y: 362 }]) {
      const position = placeFlagActions({ anchor, pane: phonePane, card });
      expect(position).not.toBeNull();
      const nearestX = Math.max(position!.left, Math.min(anchor.x, position!.left + card.width));
      const nearestY = Math.max(position!.top, Math.min(anchor.y, position!.top + card.height));
      expect(Math.hypot(nearestX - anchor.x, nearestY - anchor.y)).toBeGreaterThanOrEqual(25);
    }
  });
});
