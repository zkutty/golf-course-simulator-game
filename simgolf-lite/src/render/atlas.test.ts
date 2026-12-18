import { beforeEach, describe, expect, it, vi } from "vitest";

const { assetsLoad } = vi.hoisted(() => ({ assetsLoad: vi.fn() }));
vi.mock("pixi.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("pixi.js")>(),
  Assets: { load: assetsLoad },
  Rectangle: class {
    readonly x;
    readonly y;
    readonly width;
    readonly height;
    constructor(x: number, y: number, width: number, height: number) {
      this.x = x;
      this.y = y;
      this.width = width;
      this.height = height;
    }
  },
  Spritesheet: class {},
  Texture: class {
    readonly source;
    readonly frame;
    readonly label;
    constructor(options: { source: unknown; frame: unknown; label: string }) {
      this.source = options.source;
      this.frame = options.frame;
      this.label = options.label;
    }
  },
}));

import {
  __resetAtlasForTests,
  atlasActivationSnapshot,
  atlasResidencySnapshot,
  atlasFallbackDiagnostics,
  getLandscapeMaterialField,
  isActiveOpaqueParklandField,
  getParklandComposableField,
  getParklandComposableRuntime,
  getPathMaterialField,
  getPropFrame,
  getSeasonalFrame,
  getTerrainDetailFrame,
  getTerrainFrame,
  loadAtlases,
  loadedBiomeBundle,
  loadedSeasonalOverlay,
  prefetchCourseBaseAtlas,
  supersedePendingAtlasLoad,
} from "./atlas";

import { PARKLAND_MATERIAL_FIELD_SOURCE_HASHES } from "../game/render/parklandComposable";

const sheet = (name: string) => ({
  json: `${name}.123456789abc.json`,
  image: `${name}.abcdef123456.png`,
});

function base(theme: string, quality: string) {
  return {
    buildings: sheet(`buildings-${theme}-${quality}`),
    terrain: sheet(`terrain-${theme}-${quality}`),
    details: quality === "low" ? null : sheet(`details-${theme}-${quality}`),
    props: quality === "low" ? null : sheet(`props-${theme}-${quality}`),
    fields: quality === "low" ? {} : {
      fairway: { image: `field-${theme}-${quality}-fairway.123456789abc.png` },
    },
    pathMaterials: quality === "low" ? null : {
      shoulder: { image: `path-material-${theme}-${quality}-shoulder.123456789abc.png` },
      edge: { image: `path-material-${theme}-${quality}-edge.123456789abc.png` },
    },
  };
}

function manifest() {
  const biomes = Object.fromEntries(["parkland", "links", "desert"].map((theme) => [
    theme,
    Object.fromEntries(["high", "medium", "low"].map((quality) => [
      quality,
      {
        base: base(theme, quality),
        seasonal: theme === "parkland" && quality === "high"
          ? {
            autumn: {
              owner: "parkland",
              season: "autumn",
              materials: { fairway: { image: "autumn-fairway.123456789abc.png" } },
              frames: {
                "natural-props": sheet("autumn-props"),
                "terrain-details": sheet("autumn-decals"),
                buildings: sheet("autumn-buildings"),
              },
            },
            spring: {
              owner: "parkland",
              season: "spring",
              materials: { fairway: { image: "spring-fairway.123456789abc.png" } },
              frames: {},
            },
          }
          : {},
      },
    ])),
  ]));
  return {
    version: 3,
    core: { golfers: sheet("core-golfers") },
    biomes,
  };
}

function installManifest() {
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    json: async () => manifest(),
  })));
}

beforeEach(() => {
  __resetAtlasForTests();
  assetsLoad.mockReset();
  assetsLoad.mockImplementation(async (url: string) => url.endsWith(".png")
    ? { source: { style: {} } }
    : { textures: {} });
  installManifest();
});

describe("incremental biome atlas loading", () => {
  it("shares the exact prefetched base with activation while leaving season selection to the renderer", async () => {
    const before = atlasActivationSnapshot();
    let resolveTerrain!: (sheet: { textures: object }) => void;
    const terrain = new Promise<{ textures: object }>((resolve) => { resolveTerrain = resolve; });
    assetsLoad.mockImplementation(async (url: string) => {
      if (url.includes("terrain-parkland-high.")) return terrain;
      return url.endsWith(".png") ? { source: { style: {} } } : { textures: {} };
    });
    const base = prefetchCourseBaseAtlas("parkland", "high");
    await vi.waitFor(() => {
      expect(assetsLoad.mock.calls.some(([url]) => String(url).includes("terrain-parkland-high."))).toBe(true);
    });
    expect(atlasActivationSnapshot()).toEqual(before);
    expect(assetsLoad.mock.calls.some(([url]) => /autumn-|parkland-medium|parkland-low/.test(String(url)))).toBe(false);

    const activation = loadAtlases("parkland", "high", "autumn");
    expect(atlasActivationSnapshot().pending).toMatchObject({ bundleKey: "parkland:high", season: "autumn" });
    resolveTerrain({ textures: {} });
    await base;
    expect(await activation).toMatchObject({ status: "activated", context: { overlayKey: "parkland:high:autumn" } });
    expect(assetsLoad.mock.calls.filter(([url]) => String(url).includes("terrain-parkland-high."))).toHaveLength(1);
  });

  it("retries the exact base on mount after a failed prefetch", async () => {
    let failures = 1;
    assetsLoad.mockImplementation(async (url: string) => {
      if (url.includes("terrain-links-medium.") && failures-- > 0) throw new Error("transient base failure");
      return url.endsWith(".png") ? { source: { style: {} } } : { textures: {} };
    });
    const before = atlasActivationSnapshot();
    await expect(prefetchCourseBaseAtlas("links", "medium")).rejects.toThrow("transient base failure");
    expect(atlasActivationSnapshot()).toEqual(before);
    expect(atlasFallbackDiagnostics()).toEqual([]);
    expect(await loadAtlases("links", "medium")).toMatchObject({
      status: "activated", context: { bundleKey: "links:medium" },
    });
    expect(assetsLoad.mock.calls.filter(([url]) => String(url).includes("terrain-links-medium."))).toHaveLength(2);
  });

  it("installs the terrain runtime when a missing manifest activates the legacy atlas", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503 })));
    await expect(prefetchCourseBaseAtlas("parkland", "high")).rejects.toThrow("manifest request failed (503)");
    expect(getParklandComposableRuntime()).toBeNull();

    expect(await loadAtlases("parkland", "high")).toMatchObject({
      status: "fallback", context: { biome: "parkland", overlayKey: null },
    });
    expect(assetsLoad).toHaveBeenCalledWith("/atlases/terrain.json");
    expect(getParklandComposableRuntime()?.buildTerrainPresentationDiagnostics).toBeTypeOf("function");
  });

  it("loads only the selected base and current seasonal overlay", async () => {
    await loadAtlases("parkland", "high", "autumn");

    const urls = assetsLoad.mock.calls.map(([url]) => String(url));
    expect(loadedBiomeBundle("parkland", "high")).toBe(true);
    expect(loadedSeasonalOverlay("parkland", "high", "autumn")).toBe(true);
    expect(urls.some((url) => url.includes("parkland-high"))).toBe(true);
    expect(urls.some((url) => url.includes("autumn-"))).toBe(true);
    expect(urls.some((url) => url.includes("spring-"))).toBe(false);
    expect(urls.some((url) => url.includes("path-material-parkland-high-shoulder"))).toBe(true);
    expect(urls.some((url) => url.includes("path-material-parkland-high-edge"))).toBe(true);
    // One undercoat + five cues + one pair atlas for the selected quality only.
    expect(urls.filter((url) => url.includes("parkland-composable-v1/")).length).toBe(6);
    expect(urls.filter((url) => url.includes("parkland-pair-atlas-v2/")).length).toBe(1);
    expect(atlasResidencySnapshot().parklandComposableFields).toBe(86);
    expect(urls.some((url) => url.includes("links-") || url.includes("desert-"))).toBe(false);
  });

  it("keeps seasonal frame families isolated from arbitrary structure names", async () => {
    assetsLoad.mockImplementation(async (url: string) => {
      if (url.includes("autumn-props") && url.endsWith(".json")) {
        return {
          textures: {
            parkland_tree_oak: { marker: "seasonal-natural" },
            clubhouse: { marker: "wrong-family-natural" },
          },
        };
      }
      if (url.includes("autumn-buildings") && url.endsWith(".json")) {
        return { textures: { clubhouse: { marker: "seasonal-building" } } };
      }
      if (url.includes("buildings-parkland-high") && url.endsWith(".json")) {
        return { textures: { clubhouse: { marker: "base-building" } } };
      }
      return url.endsWith(".png")
        ? { source: { style: {} } }
        : { textures: {} };
    });

    await loadAtlases("parkland", "high", "autumn");

    expect(getPropFrame("parkland", "high", "parkland_tree_oak") as unknown).toMatchObject({
      marker: "seasonal-natural",
    });
    expect(getPropFrame("parkland", "high", "clubhouse") as unknown).toMatchObject({
      marker: "seasonal-building",
    });
    expect(getSeasonalFrame("parkland", "high", "natural-props", "clubhouse") as unknown).toMatchObject({
      marker: "wrong-family-natural",
    });
  });

  it("keeps the base playable when an optional overlay is absent", async () => {
    await loadAtlases("parkland", "high", "winter");

    expect(loadedBiomeBundle("parkland", "high")).toBe(true);
    expect(loadedSeasonalOverlay("parkland", "high", "winter")).toBe(false);
    expect(assetsLoad.mock.calls.some(([url]) => String(url).includes("winter-"))).toBe(false);
    expect(atlasFallbackDiagnostics()).toEqual([]);
  });

  it("retries a failed optional overlay without re-downloading or poisoning the base", async () => {
    let failures = 1;
    assetsLoad.mockImplementation(async (url: string) => {
      if (url.includes("autumn-props") && failures-- > 0) throw new Error("transient overlay failure");
      return url.endsWith(".png") ? { source: { style: {} } } : { textures: {} };
    });

    await loadAtlases("parkland", "high", "autumn");
    const callsAfterFailure = assetsLoad.mock.calls.length;
    expect(loadedBiomeBundle("parkland", "high")).toBe(true);
    expect(loadedSeasonalOverlay("parkland", "high", "autumn")).toBe(false);
    expect(atlasFallbackDiagnostics().at(-1)?.reason).toMatch(/optional seasonal overlay unavailable/);

    await loadAtlases("parkland", "high", "autumn");
    const retried = assetsLoad.mock.calls.slice(callsAfterFailure).map(([url]) => String(url));
    expect(loadedSeasonalOverlay("parkland", "high", "autumn")).toBe(true);
    expect(retried.some((url) => url.includes("autumn-props"))).toBe(true);
    expect(retried.some((url) => url.includes("buildings-parkland-high"))).toBe(false);
  });

  it("keeps Low base-only except for its bounded composable turf packet", async () => {
    await loadAtlases("parkland", "low", "autumn");

    const urls = assetsLoad.mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.includes("field-parkland-low"))).toBe(false);
    expect(urls.some((url) => url.includes("path-material-parkland-low"))).toBe(false);
    expect(urls.some((url) => url.includes("details-parkland-low"))).toBe(false);
    expect(urls.some((url) => url.includes("props-parkland-low"))).toBe(false);
    expect(urls.some((url) => url.includes("autumn-"))).toBe(false);
    expect(urls.filter((url) => url.includes("parkland-composable-v1/")).length).toBe(6);
    expect(urls.filter((url) => url.includes("parkland-pair-atlas-v2/")).length).toBe(1);
    expect(atlasResidencySnapshot().parklandComposableFields).toBe(86);
    const undercoat = getParklandComposableField("parkland", "low", "undercoat") as unknown as {
      source: { style: { addressMode: string; scaleMode: string } };
    };
    const fairway = getParklandComposableField("parkland", "low", "fairway") as unknown as {
      source: { style: { addressMode: string; scaleMode: string } };
    };
    expect(undercoat.source.style).toMatchObject({ addressMode: "repeat", scaleMode: "nearest" });
    expect(fairway.source.style).toMatchObject({ addressMode: "repeat", scaleMode: "nearest" });
    expect(getParklandComposableField("parkland", "low", "edge:fairway--rough:n")).not.toBeNull();
    expect(getParklandComposableField("parkland", "medium", "edge:fairway--rough:n")).toBeNull();
  });

  it("loads repeat-safe path shoulder and edge fields only for supported qualities", async () => {
    await loadAtlases("links", "medium");

    const shoulder = getPathMaterialField("links", "shoulder", "medium") as unknown as {
      source: { style: { addressMode: string; scaleMode: string } };
    };
    const edge = getPathMaterialField("links", "edge", "medium") as unknown as {
      source: { style: { addressMode: string; scaleMode: string } };
    };
    expect(shoulder.source.style).toMatchObject({ addressMode: "repeat", scaleMode: "linear" });
    expect(edge.source.style).toMatchObject({ addressMode: "repeat", scaleMode: "linear" });

    await loadAtlases("links", "low");
    expect(getPathMaterialField("links", "shoulder", "low")).toBeNull();
    expect(getPathMaterialField("links", "edge", "low")).toBeNull();
  });

  it("does not let a late previous-season overlay replace the current season", async () => {
    await loadAtlases("parkland", "high");
    let resolveSpring!: (texture: { source: { style: object }; marker: string }) => void;
    const springTexture = new Promise<{ source: { style: object }; marker: string }>((resolve) => {
      resolveSpring = resolve;
    });
    assetsLoad.mockImplementation(async (url: string) => {
      if (url.includes("spring-fairway")) return springTexture;
      return url.endsWith(".png")
        ? { source: { style: {} }, marker: url }
        : { textures: {} };
    });

    const springLoad = loadAtlases("parkland", "high", "spring");
    await vi.waitFor(() => {
      expect(assetsLoad.mock.calls.some(([url]) => String(url).includes("spring-fairway"))).toBe(true);
    });
    const autumn = await loadAtlases("parkland", "high", "autumn");
    resolveSpring({ source: { style: {} }, marker: "late-spring" });
    const spring = await springLoad;

    expect(autumn.status).toBe("activated");
    expect(spring.status).toBe("superseded");
    expect(atlasActivationSnapshot()).toMatchObject({
      bundleKey: "parkland:high",
      overlayKey: "parkland:high:autumn",
      generation: 2,
    });
    expect(
      (getLandscapeMaterialField("parkland", "fairway", "high") as unknown as { marker: string }).marker,
    ).toContain("autumn-fairway");
    expect(atlasResidencySnapshot().seasonalOverlays).toEqual([
      "parkland:high:autumn",
      "parkland:high:spring",
    ]);
  });

  it("keeps the previous generation active until a requested tier is complete", async () => {
    const high = await loadAtlases("parkland", "high");
    expect(high.context).toMatchObject({ bundleKey: "parkland:high", generation: 1 });

    let resolveMedium!: (sheet: { textures: object }) => void;
    const delayedMedium = new Promise<{ textures: object }>((resolve) => {
      resolveMedium = resolve;
    });
    assetsLoad.mockImplementation(async (url: string) => {
      if (url.includes("terrain-parkland-medium") && url.endsWith(".json")) return delayedMedium;
      return url.endsWith(".png") ? { source: { style: {} } } : { textures: {} };
    });

    const mediumLoad = loadAtlases("parkland", "medium");
    await vi.waitFor(() => {
      expect(assetsLoad.mock.calls.some(([url]) => String(url).includes("terrain-parkland-medium"))).toBe(true);
    });
    expect(atlasActivationSnapshot()).toMatchObject({
      bundleKey: "parkland:high",
      generation: 1,
      requestId: 1,
      latestRequestId: 2,
    });

    resolveMedium({ textures: {} });
    const medium = await mediumLoad;
    expect(medium).toMatchObject({
      status: "activated",
      context: { bundleKey: "parkland:medium", generation: 2 },
    });
    expect(atlasActivationSnapshot()).toMatchObject({
      bundleKey: "parkland:medium",
      generation: 2,
      requestId: 2,
      latestRequestId: 2,
    });
  });

  it("supersedes an in-flight A-to-B request when rendering returns to active A", async () => {
    await loadAtlases("parkland", "high", "summer");
    let resolveMedium!: (sheet: { textures: object }) => void;
    const delayedMedium = new Promise<{ textures: object }>((resolve) => {
      resolveMedium = resolve;
    });
    assetsLoad.mockImplementation(async (url: string) => {
      if (url.includes("terrain-parkland-medium") && url.endsWith(".json")) return delayedMedium;
      return url.endsWith(".png") ? { source: { style: {} } } : { textures: {} };
    });

    const toMedium = loadAtlases("parkland", "medium", "summer");
    await vi.waitFor(() => {
      expect(atlasActivationSnapshot().pending).toMatchObject({
        bundleKey: "parkland:medium",
        season: "summer",
      });
    });
    expect(supersedePendingAtlasLoad()).toBe(true);
    expect(atlasActivationSnapshot()).toMatchObject({
      bundleKey: "parkland:high",
      generation: 1,
      pending: null,
    });

    resolveMedium({ textures: {} });
    expect(await toMedium).toMatchObject({ status: "superseded", context: null });
    expect(atlasActivationSnapshot()).toMatchObject({
      bundleKey: "parkland:high",
      generation: 1,
      pending: null,
    });
  });

  it("keeps terrain, detail, and prop lookups pinned to their requested biome and tier", async () => {
    assetsLoad.mockImplementation(async (url: string) => {
      if (url.endsWith(".json")) {
        const marker = url.includes("parkland-high") ? "parkland-high"
          : url.includes("desert-low") ? "desert-low"
          : "other";
        return {
          textures: marker === "parkland-high"
            ? {
              parkland_fairway_base_0: { marker },
              parkland_short_grass_0: { marker },
              parkland_tree_oak: { marker },
            }
            : marker === "desert-low"
              ? { desert_fairway_base_0: { marker }, desert_saguaro: { marker } }
              : {},
        };
      }
      return { source: { style: {} } };
    });

    await loadAtlases("parkland", "high");
    await loadAtlases("desert", "low");

    expect(getTerrainFrame("parkland", "high", "parkland_fairway_base_0") as unknown).toMatchObject({ marker: "parkland-high" });
    expect(getTerrainFrame("desert", "low", "desert_fairway_base_0") as unknown).toMatchObject({ marker: "desert-low" });
    expect(getTerrainFrame("desert", "low", "parkland_fairway_base_0")).toBeNull();
    expect(getTerrainDetailFrame("parkland", "high", "parkland_short_grass_0") as unknown).toMatchObject({ marker: "parkland-high" });
    expect(getPropFrame("parkland", "high", "parkland_tree_oak") as unknown).toMatchObject({ marker: "parkland-high" });
    expect(getPropFrame("desert", "low", "parkland_tree_oak")).toBeNull();
  });
});

describe("activated Parkland opaque field provenance", () => {
  it("accepts only the whole live base texture actually loaded from the approved hashed image", async () => {
    const loadedManifest = manifest();
    const field = loadedManifest.biomes.parkland.high.base.fields.fairway!;
    field.image = "field-parkland-high-fairway." + PARKLAND_MATERIAL_FIELD_SOURCE_HASHES.high.fairway.slice(0, 12) + ".png";
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => loadedManifest })));
    const source = {
      uid: 41, width: 512, height: 512, resolution: 1, destroyed: false,
      resource: { width: 512, height: 512 },
      style: { addressModeU: "repeat", addressModeV: "repeat", minFilter: "linear", magFilter: "linear" },
    };
    const expected = {
      source, destroyed: false, noFrame: true, rotate: 0,
      frame: { x: 0, y: 0, width: 512, height: 512 },
    };
    const defaultLoad = assetsLoad.getMockImplementation()!;
    assetsLoad.mockImplementation((url: string) => url.endsWith(field.image) ? expected : defaultLoad(url));
    const { context } = await loadAtlases("parkland", "high");
    const base = getLandscapeMaterialField("parkland", "fairway", "high")!;
    expect(base).toBe(expected);
    expect(isActiveOpaqueParklandField(context!, "fairway", base)).toBe(true);
    expect(isActiveOpaqueParklandField({ ...context!, generation: context!.generation + 1 }, "fairway", base)).toBe(false);
    expect(isActiveOpaqueParklandField({ ...context!, status: "fallback" }, "fairway", base)).toBe(false);
    expect(isActiveOpaqueParklandField(context!, "fairway", Object.create(base))).toBe(false);
    source.uid++;
    expect(isActiveOpaqueParklandField(context!, "fairway", base)).toBe(false);
    source.uid--;
    source.destroyed = true;
    expect(isActiveOpaqueParklandField(context!, "fairway", base)).toBe(false);
    source.destroyed = false;
    expected.destroyed = true;
    expect(isActiveOpaqueParklandField(context!, "fairway", base)).toBe(false);
    expected.destroyed = false;
    source.resource.width = 0;
    expect(isActiveOpaqueParklandField(context!, "fairway", base)).toBe(false);
    source.resource.width = 512;
    expected.frame.x = 1;
    expect(isActiveOpaqueParklandField(context!, "fairway", base)).toBe(false);
    expected.frame.x = 0;
    source.style.addressModeV = "clamp-to-edge";
    expect(isActiveOpaqueParklandField(context!, "fairway", base)).toBe(false);
    source.style.addressModeV = "repeat";
    const overlay = await loadAtlases("parkland", "high", "autumn");
    expect(getLandscapeMaterialField("parkland", "fairway", "high")).not.toBe(base);
    expect(isActiveOpaqueParklandField(overlay.context!, "fairway", base)).toBe(false);
    expect(isActiveOpaqueParklandField(context!, "fairway", base)).toBe(false);
  });

  it("rejects a loader-owned base entry with an unapproved image hash", async () => {
    const { context } = await loadAtlases("parkland", "high");
    const texture = getLandscapeMaterialField("parkland", "fairway", "high")!;
    expect(texture).not.toBeNull();
    expect(isActiveOpaqueParklandField(context!, "fairway", texture)).toBe(false);
  });
});
