import { afterEach, describe, expect, it } from "vitest";
import { en } from "../../i18n/catalog";
import { setActiveLocale, translate } from "../../i18n/core";
import { TUTORIAL_STEPS } from "../../game/onboarding/tutorial";
import { buildGolfopediaEntries } from "./golfopediaData";
import { tooltipForControl } from "./tooltipContent";

afterEach(() => setActiveLocale("en"));

describe("single editor guidance", () => {
  it("retires mode and wizard names while preserving unrelated character choices", () => {
    for (const message of Object.values(en)) {
      expect(message).not.toMatch(/hole (?:setup )?wizard|(?:cozy|architect) view/i);
    }
    expect(translate("en", "playerPro.background.architect")).toBe("Architect");
    expect(translate("en", "architecture.title")).toBe("Architect Report");
  });

  it("keeps saved lesson targets and gives painting and placement access to the shared dock", () => {
    for (const id of ["paint-fairway", "place-hole", "public-three"]) {
      const step = TUTORIAL_STEPS.find((candidate) => candidate.id === id)!;
      expect(step.allowedTargets).toContain("design-dock");
      expect(step.allowedTargets).toContain("course");
    }
    const placement = TUTORIAL_STEPS.find((step) => step.id === "place-hole")!;
    expect(placement.target).toBe("hole-wizard");
    expect(translate("en", placement.bodyKey)).toMatch(/New hole.*tee.*flag/);
  });

  it("distinguishes surface paint, marker placement and free practice in help", () => {
    expect(tooltipForControl("New hole")).toMatch(/tee, then the flag/);
    expect(tooltipForControl("Tee turf")).toMatch(/surface only/);
    expect(tooltipForControl("Green turf")).toMatch(/surface only/);
    expect(tooltipForControl("Flag")).toMatch(/destination/);
    expect(translate("en", "localHole.open")).toMatch(/free practice/i);
    expect(tooltipForControl(translate("en", "localHole.open"))).toMatch(/Public bookings and fees are separate/);

    const entries = buildGolfopediaEntries((key, params) => translate("en", key, params));
    expect(entries.find((entry) => entry.id === "terrain-tee")?.summary).toMatch(/Painting.*surface; use Tee/);
    expect(entries.find((entry) => entry.id === "terrain-green")?.summary).toMatch(/Painting.*surface; use Flag/);
  });

  it("localizes studio guidance and interpolates both supported locales", () => {
    for (const [key, value] of Object.entries(en)) {
      if (!key.startsWith("designStudio.") && !key.startsWith("help.design.")) continue;
      expect(translate("en", key as keyof typeof en)).toBe(value);
      expect(translate("pseudo", key as keyof typeof en)).toMatch(/^⟦.+⟧$/);
    }
    expect(translate("en", "designStudio.built", { count: 2 })).toBe("2 / 9 built");
    expect(translate("en", "designStudio.ready", { yards: 240, par: 3 })).toBe("240 yd · Par 3");
    setActiveLocale("pseudo");
    expect(tooltipForControl("New hole")).toMatch(/^⟦/);
    expect(tooltipForControl(translate("pseudo", "localHole.open"))).toBe(translate("pseudo", "help.design.freePractice"));
  });
});
