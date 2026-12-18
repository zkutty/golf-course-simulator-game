import { describe, expect, it } from "vitest";
import { vendorLabelFits } from "./vendorLabels";

describe("staff identities on the course", () => {
  const screen = { width: 900, height: 700 };
  const tag = { x: 270, y: 160, width: 95, height: 17 };
  it("shows a readable identity without moving the name to another actor", () => {
    expect(vendorLabelFits(tag, screen, undefined, [], [])).toBe(true);
    for (const offset of [{ x: -2 }, { x: 850 }, { y: 50 }, { y: 660 }]) {
      expect(vendorLabelFits({ ...tag, ...offset }, screen, undefined, [], [])).toBe(false);
    }
  });
  it("gives the inspector, another name, and a nearby ball priority", () => {
    expect(vendorLabelFits(tag, screen, { right: 320, bottom: 350 }, [], [])).toBe(false);
    expect(vendorLabelFits(tag, screen, undefined, [{ ...tag, x: 357 }], [])).toBe(false);
    expect(vendorLabelFits(tag, screen, undefined, [], [{ x: 285, y: 169 }])).toBe(false);
    expect(vendorLabelFits(tag, screen, { right: 320, bottom: 130 }, [], [{ x: 390, y: 158 }])).toBe(true);
  });
});
