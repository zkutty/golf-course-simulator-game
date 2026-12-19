import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BIOME_KEYS } from "../game/models/biomes";
import { createNewGame } from "../game/gen/newGame";
import {
  DECORATION_KINDS,
  DECORATION_SPECS,
  decorationCost,
  decorationRemovalQuote,
} from "../game/models/decorations";
import {
  PLANT_REGISTRY,
  naturalFeatureInstallationQuote,
  naturalFeatureRemovalQuote,
} from "../game/models/plantRegistry";
import { PLANT_IDS } from "../game/models/plantTypes";
import {
  terrainConstructionUnitCost,
  terrainSalvageUnitValue,
} from "../game/models/terrainEconomics";
import { TERRAIN_KINDS } from "../game/render/terrainMaterials";
import { seasonalVisualState } from "../game/presentation/seasonalVisualState";
import type { Decoration } from "../game/models/types";
import { translate } from "../i18n/core";
import { designEditingMode } from "./designEditingMode";
import { DesignDock, PathWidthControl } from "./DesignDock";
import {
  buildDesignCatalog,
  designCatalogCoverage,
} from "./designCatalog";

describe("registry-driven Design dock catalog", () => {
  it("resumes every tool exactly as the full catalog would, even with the dock closed", () => {
    for (const theme of BIOME_KEYS) {
      const catalog = buildDesignCatalog({ theme, season: "summer", weatherKind: "clear" });
      for (const item of Object.values(catalog).flat()) {
        expect(designEditingMode(item.id), item.id).toBe(item.obstacleType ? "OBSTACLE" : item.decorationKind ? "DECOR" : "PAINT");
      }
    }
    expect(designEditingMode("plant:missing")).toBe("PAINT");
    expect(designEditingMode("decor:missing")).toBe("PAINT");
  });

  it("covers every registered terrain, plant, and decor in every biome and season", () => {
    for (const theme of BIOME_KEYS) {
      for (const season of ["spring", "summer", "autumn", "winter"] as const) {
        const catalog = buildDesignCatalog({
          theme,
          season,
          weatherKind: season === "summer" ? "heat" : "clear",
          costMult: 1.2,
          colorVision: "deuteranopia",
        });
        const coverage = designCatalogCoverage(catalog);
        expect(coverage.terrain).toBe(TERRAIN_KINDS.length);
        expect(coverage.plants).toBe(PLANT_IDS.length);
        expect(coverage.decor).toBe(DECORATION_KINDS.length);
        const items = [...catalog.terrain, ...catalog.nature, ...catalog.decor];
        expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
        for (const item of items) {
          expect(item.atlasFrame.length).toBeGreaterThan(0);
          expect(Number.isFinite(item.buildPrice)).toBe(true);
          expect(Number.isFinite(item.salvageValue)).toBe(true);
          expect(Number.isFinite(item.weeklyCare)).toBe(true);
          expect(Number.isFinite(item.waterDemand)).toBe(true);
          expect(item.degradationPath).toContain("→");
          expect(["low", "watch", "high"]).toContain(item.seasonalRisk.level);
        }
      }
    }
  });

  it("quotes the exact shared terrain, plant, and decoration authorities", () => {
    for (const theme of BIOME_KEYS) {
      const costMult = 1.35;
      const catalog = buildDesignCatalog({
        theme,
        season: "summer",
        weatherKind: "drought",
        costMult,
      });
      for (const item of catalog.terrain) {
        expect(item.buildPrice).toBe(
          terrainConstructionUnitCost(item.terrain!, theme, costMult),
        );
        expect(item.salvageValue).toBe(
          terrainSalvageUnitValue(item.terrain!, theme, costMult),
        );
      }
      for (const item of catalog.nature.filter((entry) => entry.plantId)) {
        const plant = PLANT_REGISTRY[item.plantId!];
        if (plant.semantics.kind === "obstacle") {
          expect(item.buildPrice).toBe(naturalFeatureInstallationQuote({
            theme,
            obstacleType: plant.semantics.obstacleType,
            plantId: plant.id,
            costMult,
          }).net);
          expect(item.salvageValue).toBe(naturalFeatureRemovalQuote({
            theme,
            obstacle: {
              type: plant.semantics.obstacleType,
              plantId: plant.id,
              origin: "player",
            },
            costMult,
          }).salvage);
        } else {
          const decoration: Decoration = {
            kind: plant.semantics.decorationKind,
            x: 0,
            y: 0,
            rotation: 0,
            plantId: plant.id,
            origin: "player",
          };
          expect(item.buildPrice).toBe(
            decorationCost(decoration, theme, costMult),
          );
          expect(item.salvageValue).toBe(
            decorationRemovalQuote(decoration, theme, costMult).salvage,
          );
        }
      }
      for (const item of catalog.decor) {
        const spec = DECORATION_SPECS[item.decorationKind!];
        const decoration: Decoration = {
          kind: item.decorationKind!,
          x: 0,
          y: 0,
          rotation: 0,
          ...(item.plantId
            ? { plantId: item.plantId, origin: "player" as const }
            : {}),
          ...(spec.defaultSpan ? { span: spec.defaultSpan } : {}),
        };
        expect(item.buildPrice).toBe(
          decorationCost(decoration, theme, costMult),
        );
        expect(item.salvageValue).toBe(
          decorationRemovalQuote(decoration, theme, costMult).salvage,
        );
      }
    }
  });

  it("re-quotes bridge and boardwalk facts from the live selected span", () => {
    const theme = "parkland";
    const costMult = 1.25;
    const prices: number[] = [];
    for (const requestedSpan of [1, 4, 8]) {
      const catalog = buildDesignCatalog({
        theme,
        season: "summer",
        weatherKind: "clear",
        costMult,
        decorationSpan: requestedSpan,
      });
      for (const kind of ["bridge", "boardwalk"] as const) {
        const spec = DECORATION_SPECS[kind];
        const span = Math.min(spec.maxSpan ?? 1, requestedSpan);
        const decoration: Decoration = {
          kind,
          x: 0,
          y: 0,
          rotation: 0,
          span,
        };
        const item = catalog.decor.find(
          (candidate) => candidate.id === `decor:${kind}`,
        )!;
        expect(item.buildPrice).toBe(
          decorationCost(decoration, theme, costMult),
        );
        expect(item.salvageValue).toBe(
          decorationRemovalQuote(decoration, theme, costMult).salvage,
        );
        if (kind === "bridge") prices.push(item.buildPrice);
      }
    }
    expect(new Set(prices).size).toBeGreaterThan(1);
  });

  it("uses the authoritative active-season treatments for terrain and plants", () => {
    const game = createNewGame({
      mode: "sandbox",
      courseName: "Design dock seasons",
      seed: 648_053,
      theme: "parkland",
      difficulty: "normal",
    });
    const stateAt = (absoluteDay: number) => seasonalVisualState({
      course: game.course,
      world: {
        ...game.world,
        week: Math.floor(absoluteDay / 7) + 1,
      },
      day: absoluteDay % 7,
    });
    const springState = stateAt(28);
    const winterState = stateAt(196);
    const catalogFor = (
      state: ReturnType<typeof seasonalVisualState>,
    ) => buildDesignCatalog({
      theme: "parkland",
      season: state.climate.calendar.season,
      weatherKind: state.weather.kind,
      seasonalVisualState: state,
      graphicsQuality: "high",
      reducedMotion: false,
    });
    const spring = catalogFor(springState);
    const winter = catalogFor(winterState);
    const treatment = (
      catalog: ReturnType<typeof catalogFor>,
      id: string,
    ) => {
      const item = [...catalog.terrain, ...catalog.nature]
        .find((candidate) => candidate.id === id)!;
      return {
        tint: item.previewTint,
        alpha: item.previewAlpha,
        color: item.fallbackColor,
        variant: item.previewSeasonalVariant,
      };
    };
    expect(treatment(spring, "terrain:fairway"))
      .not.toEqual(treatment(winter, "terrain:fairway"));
    expect(treatment(spring, "plant:parkland-oak"))
      .not.toEqual(treatment(winter, "plant:parkland-oak"));

    const safeBase = buildDesignCatalog({
      theme: "parkland",
      season: "winter",
      weatherKind: "clear",
    });
    expect(safeBase.terrain[0].previewTint).toBe(0xffffff);
    expect(safeBase.nature.find((item) => item.id === "plant:parkland-oak"))
      .toMatchObject({
        previewTint: 0xffffff,
        previewAlpha: 1,
        previewSeasonalVariant: "parkland-oak:base",
      });
  });

  it("routes every category label and supporting copy through typed translations", () => {
    const catalog = buildDesignCatalog({
      theme: "desert",
      season: "summer",
      weatherKind: "drought",
      t: (key, params) => translate("pseudo", key, params),
    });
    expect(catalog.terrain.every((item) => item.label.startsWith("⟦")))
      .toBe(true);
    expect(catalog.nature.every((item) => item.label.startsWith("⟦")))
      .toBe(true);
    expect(catalog.decor.every((item) => item.label.startsWith("⟦")))
      .toBe(true);
    expect(catalog.terrain.every((item) =>
      item.degradationPath.startsWith("⟦")
      && item.seasonalRisk.label.startsWith("⟦")
    )).toBe(true);
    expect(catalog.nature.find(
      (item) => item.id === "plant:parkland-oak",
    )?.fallbackReason).toMatch(/^⟦/u);
  });

  it.each(BIOME_KEYS)("paints named imports without requesting foreign %s atlas frames", theme => {
    const catalog = buildDesignCatalog({ theme, season: "summer", weatherKind: "clear" });
    const species = {
      "parkland-oak": "parkland_tree_oak",
      "parkland-white-pine": "parkland_tree_pine",
      "parkland-wild-shrub": "parkland_bush_wild_shrub",
      "parkland-specimen-tree": "parkland_tree_dogwood",
      "links-hawthorn": "links_tree_hawthorn",
      "links-gorse": "links_bush_gorse",
      "links-windbreak": "links_tree_wind_pine",
      "desert-mesquite": "desert_tree_mesquite",
      "desert-agave": "desert_bush_agave",
      "desert-sculptural-cactus": "desert_tree_saguaro",
    };
    for (const [id, frame] of Object.entries(species)) {
      const item = catalog.nature.find(item => item.plantId === id)!;
      expect(item.illustrationFrame).toBe(frame.startsWith(theme + "_") ? undefined : frame);
      expect(item.atlasFrame).toMatch(new RegExp("^" + theme + "_"));
    }
  });

  it("documents same-biome art fallbacks without changing semantic ids", () => {
    const desert = buildDesignCatalog({
      theme: "desert",
      season: "summer",
      weatherKind: "drought",
    });
    const importedOak = desert.nature.find(
      (item) => item.id === "plant:parkland-oak",
    )!;
    expect(importedOak.ecologicalFit).toBe("imported");
    expect(importedOak.atlasFrame.startsWith("desert_")).toBe(true);
    expect(importedOak.fallbackReason).toContain("preserving White oak economics and semantics");
    expect(importedOak.seasonalRisk.level).toBe("high");
  });

  it("uses distinct native evergreen and deciduous frames from the same Parkland atlas", () => {
    const catalog = buildDesignCatalog({ theme: "parkland", season: "autumn", weatherKind: "clear" });
    const pine = catalog.nature.find(item => item.plantId === "parkland-white-pine");
    const oak = catalog.nature.find(item => item.plantId === "parkland-oak");
    expect(pine).toMatchObject({ label: "Eastern white pine", ecologicalFit: "native", atlasFrame: "parkland_tree_pine" });
    expect(oak).toMatchObject({ label: "White oak", ecologicalFit: "native", atlasFrame: "parkland_tree_oak" });
    expect(pine?.buildPrice).toEqual(oak?.buildPrice);
  });

  it("keeps the collapsed design dock accessible without mounting its palette", () => {
    const catalog = buildDesignCatalog({
      theme: "parkland",
      season: "spring",
      weatherKind: "rain",
    });
    const html = renderToStaticMarkup(
      <DesignDock
        theme="parkland"
        quality="low"
        catalog={catalog}
        selectedItemId="terrain:fairway"
        cash={25_000}
        reputation={100}
        terrainTool="curve"
        onTerrainTool={() => undefined}
        terrainBrushWidth={5}
        onTerrainBrushWidth={() => undefined}
        onUndo={() => undefined}
        onRedo={() => undefined}
        onSelect={() => undefined}
        decorationAction="place"
        onDecorationAction={() => undefined}
        decorationRotation={0}
        onDecorationRotation={() => undefined}
        decorationSpan={3}
        onDecorationSpan={() => undefined}
        onOpenGolfopedia={() => undefined}
      />,
    );
    expect(html).toContain('aria-label="Course design dock"');
    expect(html).toContain('data-collapsed="true"');
    expect(html).toContain('aria-label="Expand design dock"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="design-dock-content"');
    expect(html).toContain('id="design-dock-content" class="cc-design-dock__body" hidden=""');
    expect(html).toContain('data-tutorial-target="terrain-palette"');
    expect(html).not.toContain('role="listbox"');
    expect(html).not.toContain('data-testid="design-inspector"');
    expect(html).not.toContain("<canvas");
    expect(html).not.toContain("Terrain brush width");
  });
});

describe("path width toolbar", () => {
  it("offers the shared fractional presets without exposing a second saved width", () => {
    const html = renderToStaticMarkup(<PathWidthControl width={1.5} onChange={() => undefined} />);
    expect(html).toContain('aria-label="Path width"'); expect(html).toContain('value="1"'); expect(html).toContain('value="1.5" selected=""'); expect(html).toContain('value="2.5"');
    expect(html).toContain("Walking"); expect(html).toContain("Wide cart"); expect(html).not.toContain("Apply width");
  });
  it("preserves legacy custom values and gates a pending edit by its atomic quote", () => {
    const custom = renderToStaticMarkup(<PathWidthControl width={2} onChange={() => undefined} />); expect(custom).toContain('value="2" selected=""'); expect(custom).toContain("Custom width");
    const pending = renderToStaticMarkup(<PathWidthControl width={2.5} pending canApply={false} onChange={() => undefined} />);
    expect(pending).toContain('data-testid="design-path-width-apply" disabled=""'); expect(pending).toContain("Cancel width");
    const affordable = renderToStaticMarkup(<PathWidthControl width={2.5} pending canApply onChange={() => undefined} />);
    expect(affordable).not.toContain('data-testid="design-path-width-apply" disabled=""');
  });
});


describe("compact studio palette", () => {
  const noOp = () => undefined;
  const studioProps = (): ComponentProps<typeof DesignDock> => ({
    theme: "parkland", quality: "low",
    catalog: buildDesignCatalog({ theme: "parkland", season: "spring", weatherKind: "clear" }),
    selectedItemId: "terrain:fairway", cash: 25_000, reputation: 100,
    terrainTool: "curve", onTerrainTool: noOp,
    terrainBrushWidth: 3, onTerrainBrushWidth: noOp,
    onUndo: noOp, onRedo: noOp, onSelect: noOp,
    decorationAction: "place", onDecorationAction: noOp,
    decorationRotation: 0, onDecorationRotation: noOp,
    decorationSpan: 3, onDecorationSpan: noOp, onOpenGolfopedia: noOp,
    startExpanded: true,
    holeTools: { step: "tee", hasTee: false, hasFlag: false, onTee: noOp, onFlag: noOp },
  });

  it("offers actual marker actions beside common surfaces without exposing paint-only turf", () => {
    const html = renderToStaticMarkup(<DesignDock {...studioProps()} />);
    expect(html).toContain('data-testid="design-place-tee" aria-pressed="true"');
    expect(html).toContain('data-testid="design-place-flag" aria-pressed="false" disabled=""');
    expect(html).not.toContain('aria-label="Terrain brush width"');
    for (const surface of ["fairway", "rough", "sand", "water", "path"]) {
      expect(html).toContain(`data-testid="design-card-terrain-${surface}"`);
    }
    expect(html).not.toContain('data-testid="design-card-terrain-tee"');
    expect(html).not.toContain('data-testid="design-card-terrain-green"');
    expect(html).toContain('data-testid="design-more-surfaces" aria-expanded="false"');
    expect(html).not.toContain('data-testid="design-tool-spline"');
    expect(html).toContain('id="design-placement-inspector" hidden=""');
    expect(html).toContain('data-collapsed="false"');
  });

  it("distinguishes moving saved markers and keeps paint consequences visible", () => {
    const props = studioProps();
    props.holeTools = { ...props.holeTools!, step: "built", hasTee: true, hasFlag: true };
    props.selectedItemId = "terrain:green";
    props.cash = 0;
    const html = renderToStaticMarkup(<DesignDock {...props} />);
    expect(html).toContain("Move tee");
    expect(html).toContain("Move flag");
    const cards = [...html.matchAll(/data-testid="design-card-terrain-([^"]+)"/g)].map(match => match[1]);
    expect(cards.slice(0, 3)).toEqual(["fairway", "green", "rough"]);
    expect(cards).not.toContain("tee");
    expect(html).toContain("Green turf");
    expect(html).toContain("Changes grass only");
    expect(html).toContain('data-testid="design-affordability"');
    expect(html).toContain("/ tile");
  });
});
