import type { BuildingType } from "../game/models/types";
import { clubCharacter } from "../game/presentation/clubCharacter";
import { describe, expect, it } from "vitest";
import { BIOME_KEYS, getBiomeDefinition } from "../game/models/biomes";
import { translate } from "../i18n/core";
import { courseVibeLabel, courseVibeTone } from "./courseVibe";

describe("registry-derived HUD course identity", () => {
  it("keeps the existing difficulty/aesthetics tone thresholds", () => {
    expect(courseVibeTone({ slope: 113, averageDifficulty: 50, averageAesthetics: 50 })).toBe("everyday");
    expect(courseVibeTone({ slope: 145, averageDifficulty: 50, averageAesthetics: 50 })).toBe("punishing");
    expect(courseVibeTone({ slope: 132, averageDifficulty: 50, averageAesthetics: 50 })).toBe("championship");
    expect(courseVibeTone({ slope: 120, averageDifficulty: 50, averageAesthetics: 75 })).toBe("resort");
    expect(courseVibeTone({ slope: 110, averageDifficulty: 42, averageAesthetics: 50 })).toBe("beginner");
  });

  it.each(BIOME_KEYS)("identifies beginner %s courses without borrowing another biome name", (theme) => {
    const biome = getBiomeDefinition(theme);
    const label = courseVibeLabel(
      theme,
      { slope: 55, averageDifficulty: 0, averageAesthetics: 0 },
      (key, params) => translate("en", key, params),
    );
    expect(label).toBe(`Beginner-friendly ${biome.label}`);
    for (const other of BIOME_KEYS.filter((key) => key !== theme)) {
      expect(label).not.toContain(getBiomeDefinition(other).label);
    }
  });

  it("uses the normal pseudo-locale path", () => {
    const label = courseVibeLabel(
      "links",
      { slope: 55, averageDifficulty: 0, averageAesthetics: 0 },
      (key, params) => translate("pseudo", key, params),
    );
    expect(label).toMatch(/^⟦/);
    expect(label).toContain("Lïñks");
  });
});

describe("amenity-based arrival identity", () => {
  it.each(["links","desert"] as const)("preserves the existing %s identity at a full-service arrival", (theme) => {
    const metrics = { slope: 113, averageDifficulty: 50, averageAesthetics: 50 };
    expect(courseVibeLabel(theme, { ...metrics, character: "resort" })).toBe(courseVibeLabel(theme, metrics));
    expect(courseVibeLabel(theme, { ...metrics, character: "club" })).toBe(courseVibeLabel(theme, metrics));
  });

  it("uses built services rather than the course name, fee or duplicate facilities", () => {
    const venue = (price: number, ...services: BuildingType[]) => ({
      name: "Resort", baseGreenFee: price, buildings: services.map((type,x) => ({ type,x,y:0 })),
    });
    const expected = (site: ReturnType<typeof venue>) => courseVibeLabel("parkland", {
      slope: 113, averageDifficulty: 50, averageAesthetics: 50, character: clubCharacter(site),
    }, (key, params) => translate("en", key, params));
    for (const fee of [35,85,145]) {
      expect(expected(venue(fee,"clubhouse"))).toBe("Everyday Parkland");
      expect(expected(venue(fee,"clubhouse","snack_bar","snack_bar"))).toBe("Everyday Parkland");
      expect(expected(venue(fee,"clubhouse","pro_shop","snack_bar"))).toBe("Parkland Club");
      expect(expected(venue(fee,"clubhouse","pro_shop","snack_bar","cart_rental"))).toBe("Resort Parkland");
    }
  });
});
