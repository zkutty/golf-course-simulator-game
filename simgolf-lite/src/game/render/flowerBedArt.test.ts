import { describe, expect, it } from "vitest";
import { flowerBedArt } from "./flowerBedArt";
import type { SeasonalPlantClimate } from "./seasonalPlants";

const summer: SeasonalPlantClimate = {
  biome: "parkland", absoluteDay: 150, season: "summer", seasonProgress: .6,
  foliage: "full", foliageFrom: "full", foliageTo: "full", transitionBlend: 0,
  dormancy: 0, flowering: .55, dryness: .45, windMph: 6, temperatureF: 73,
  weatherKind: "clear", exposure: "moderate",
};

describe("named planting beds", () => {
  it("distinguishes temperate perennial stages, low coastal flowering and desert rain", () => {
    const temperate = (season: SeasonalPlantClimate["season"]) =>
      flowerBedArt("parkland-perennial-bed", { ...summer, season }, 1)?.stage;
    expect([temperate("spring"), temperate("summer"), temperate("winter")]).toEqual(["early", "bloom", "spent"]);
    const links = { ...summer, biome: "links" as const };
    expect(flowerBedArt("links-heather-bed", links, 1)?.stage).toBe("bloom");
    expect(flowerBedArt("links-heather-bed", { ...links, season: "spring" }, 1)?.stage).toBe("green");
    const desert = { ...summer, biome: "desert" as const };
    expect(flowerBedArt("desert-xeric-bed", desert, 0)?.stage).toBe("green");
    expect(flowerBedArt("desert-xeric-bed", { ...desert, weatherKind: "rain" }, 0)?.stage).toBe("bloom");
    expect(flowerBedArt("desert-xeric-bed", { ...desert, weatherKind: "drought" }, 1)?.stage).toBe("spent");
  });
  it("does not manufacture a seasonal species for missing, imported or non-bed identities", () => {
    expect(flowerBedArt(undefined, summer, 1)).toBeUndefined();
    expect(flowerBedArt("links-heather-bed", summer, 1)).toBeUndefined();
    expect(flowerBedArt("parkland-annual-planter", summer, 1)).toBeUndefined();
    expect(flowerBedArt("parkland-perennial-bed", undefined, 1)).toBeUndefined();
  });
});
