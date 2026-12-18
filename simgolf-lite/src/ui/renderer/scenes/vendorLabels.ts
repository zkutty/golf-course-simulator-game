import type { Container, Text, TextOptions } from "pixi.js";
import type { Point } from "../../../game/models/types";
import type { Translator } from "../../../i18n/context";

type Bounds = { width: number; height: number };
type Label = { x: number; y: number; width: number; height: number };
type Employee = Point & { name?: string; guestId?: string | number; moving?: boolean };

/** Keep names under the employee's feet. Hiding a crowded label is preferable
 * to pushing it sideways under a different person or over the tracked ball. */
export function vendorLabelFits(box: Label, viewport: Bounds, panel: { right: number; bottom: number } | undefined,
  placed: readonly Label[], protectedPoints: readonly Point[]) {
  const { x, y, width, height } = box;
  return x >= 6 && x + width <= viewport.width - 6 && y > 60 && y + height < viewport.height - 42
    && !(panel && x < panel.right + 6 && y < panel.bottom + 5)
    && !placed.some(b => x < b.x + b.width + 6 && x + width + 6 > b.x && y < b.y + b.height + 4 && y + height + 4 > b.y)
    && !protectedPoints.some(p => p.x > x - 8 && p.x < x + width + 8 && p.y > y - 6 && p.y < y + height + 6);
}

export function createVendorLabels(layer: Container, createText: (options: TextOptions) => Text) {
  const labels: Text[] = [];
  function hide() {
    for (const label of labels) label.visible = false;
  }
  function reset() {
    for (const label of labels) {
      label.parent?.removeChild(label);
      label.destroy();
    }
    labels.length = 0;
  }
  function tick(staff: readonly Employee[], project: (p: Point) => Point, t: Translator, viewport: Bounds,
    panel?: { right: number; bottom: number }, protectedPoints: readonly Point[] = [], occupied: readonly Label[] = []) {
    hide();
    const placed = [...occupied];
    let index = 0;
    // A customer waiting for service gets priority over idle patrols.
    for (const serving of [true, false]) for (const employee of staff) {
      if ((employee.guestId != null || employee.moving === false) !== serving) continue;
      if (index >= 3) return;
      const foot = project(employee);
      if (foot.x < 0 || foot.y < 0 || foot.x > viewport.width || foot.y > viewport.height) continue;
      let label = labels[index];
      if (!label) {
        label = createText({ style: { fontFamily: "Arial, sans-serif", fontWeight: "bold", fontSize: 12,
          fill: 0xffedb0, stroke: { color: 0x173629, width: 3, join: "round" } } });
        label.label = "beverage-staff-label";
        label.eventMode = "none";
        label.visible = false;
        layer.addChild(label);
        labels.push(label);
      }
      const name = employee.name?.trim();
      label.text = name ? t("golfer.vendor.tag", { name }) : t("golfer.vendor.role");
      const x = Math.round(foot.x - label.width / 2), y = Math.round(foot.y + 8);
      const box = { x, y, width: label.width, height: label.height };
      if (!vendorLabelFits(box, viewport, panel, placed, protectedPoints)) continue;
      label.position.set(x, y);
      label.visible = true;
      placed.push(box);
      index++;
    }
  }
  return { tick, hide, reset };
}
