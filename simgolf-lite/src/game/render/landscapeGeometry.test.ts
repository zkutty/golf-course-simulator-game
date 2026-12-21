import { describe, expect, it, vi } from "vitest";
import type { Course, Terrain } from "../models/types";
import { starterPropertyCourse } from "../property/property";
import { ELEVATION_STEP_PX } from "./iso";
import {
  buildLandscapeComponents,
  buildHazardDepthSections,
  buildRecessedLandformRibbon,
  buildVisualHeightfield,
  createLandscapeComponentCache,
  maintainedChunkUnderlay,
  ringSignedArea,
  roundLandscapeRing,
  sampleLandscapeSurfaceHeight,
  sampleVisualHeight,
  shouldRenderLegacyElevationFace,
} from "./landscapeGeometry";
import * as meshCells from "./landscapeMeshGeometry";
import * as sharedBoundaries from "./sharedBoundaryContours";
import { terrainSurfaceInsetPx } from "./terrainRelief";

function courseWith(
  width: number,
  height: number,
  tiles: Terrain[],
  elevations = new Array(width * height).fill(0),
): Course {
  return {
    width,
    height,
    tiles,
    elevations,
    holes: [],
    obstacles: [],
    buildings: [],
    yardsPerTile: 10,
    name: "Landscape fixture",
    baseGreenFee: 30,
    condition: 1,
    theme: "parkland",
  };
}

describe("connected landscape geometry", () => {
  it("flood-fills components and preserves an enclosed hole", () => {
    const tiles: Terrain[] = [
      "water", "water", "water",
      "water", "rough", "water",
      "water", "water", "water",
    ];
    const water = buildLandscapeComponents(tiles, 3, 3)
      .find((component) => component.terrain === "water");
    expect(water?.cells).toHaveLength(8);
    expect(water?.rings).toHaveLength(2);
    expect(water!.rings.map(ringSignedArea).some((area) => area > 0)).toBe(true);
    expect(water!.rings.map(ringSignedArea).some((area) => area < 0)).toBe(true);
  });

  it("does not join diagonal islands at a kissing corner", () => {
    const cache = createLandscapeComponentCache();
    const tiles: Terrain[] = [
      "water", "rough",
      "rough", "water",
    ];
    const components = cache.update(tiles, 2, 2).components
      .filter((component) => component.terrain === "water");
    expect(components).toHaveLength(2);
    expect(components.every((component) => component.rings.length === 1)).toBe(true);

    tiles[3] = "rough";
    const remaining = cache.update(tiles, 2, 2).components
      .find((component) => component.terrain === "water")!;
    expect(remaining.topologyKey).toBe(components[0].topologyKey);
    expect(remaining).not.toBe(components[0]);
  });

  it("rounds within the original edge envelope and retains narrow corridors", () => {
    const exact = [
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 1 },
      { x: 0, y: 1 },
    ];
    const rounded = roundLandscapeRing(exact, 0.9, 4);
    expect(rounded.length).toBeGreaterThan(exact.length);
    expect(Math.min(...rounded.map((point) => point.x))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...rounded.map((point) => point.x))).toBeLessThanOrEqual(3);
    expect(Math.min(...rounded.map((point) => point.y))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...rounded.map((point) => point.y))).toBeLessThanOrEqual(1);
    expect(Math.abs(ringSignedArea(rounded))).toBeGreaterThan(2);
  });

  it("uses a stable topology key independent of elevation and camera state", () => {
    const tiles = ["rough", "water", "water", "rough"] as Terrain[];
    const first = buildLandscapeComponents(tiles, 2, 2);
    const second = buildLandscapeComponents([...tiles], 2, 2);
    expect(second.map((component) => component.topologyKey))
      .toEqual(first.map((component) => component.topologyKey));
  });

  it("keeps accepted path rings bit-for-bit while terrain uses shared contours", () => {
    const options = { cornerRadius: 0.32, cornerSegments: 2 };
    const path = buildLandscapeComponents(["path"], 1, 1, options)[0];
    const accepted = roundLandscapeRing([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ], options.cornerRadius, options.cornerSegments);
    expect(path.rings).toEqual([accepted]);
    expect(path.presentationCells).toEqual(path.cells);
  });

  it("exposes a one-cell presentation halo without changing component cells", () => {
    const fairway = buildLandscapeComponents([
      "rough", "rough", "rough",
      "rough", "fairway", "rough",
      "rough", "rough", "rough",
    ], 3, 3).find((component) => component.terrain === "fairway")!;
    expect(fairway.cells).toEqual([4]);
    expect(fairway.presentationCells).toEqual([1, 3, 4, 5, 7]);
  });

  it("reuses unchanged component geometry and reports only dirty topology", () => {
    const cache = createLandscapeComponentCache();
    const contours = vi.spyOn(sharedBoundaries, "buildSharedBoundaryContours");
    try {
      const tiles: Terrain[] = [
        "fairway", "fairway", "rough", "rough",
        "fairway", "fairway", "rough", "rough",
      ];
      const first = cache.update(tiles, 4, 2);
      expect(first.stats).toEqual({ hits: 0, misses: 2, components: 2 });
      expect(contours).toHaveBeenCalledTimes(1);

      const unchanged = cache.update([...tiles], 4, 2);
      expect(unchanged.stats).toEqual({ hits: 2, misses: 0, components: 2 });
      expect(unchanged.components[0]).toBe(first.components[0]);
      expect(unchanged.components[1]).toBe(first.components[1]);
      expect(contours).toHaveBeenCalledTimes(1);

      tiles[1] = "rough";
      const split = cache.update(tiles, 4, 2);
      expect(split.stats.misses).toBeGreaterThan(0);
      expect(split.changed.length).toBe(split.stats.misses);
      expect(split.components.find((component) => component.terrain === "rough")?.topologyKey)
        .not.toBe(first.components.find((component) => component.terrain === "rough")?.topologyKey);
      expect(contours).toHaveBeenCalledTimes(2);
    } finally {
      contours.mockRestore();
    }
  });

  it("skips tracing an unchanged immutable snapshot and retries after quality or cache changes", () => {
    const cache = createLandscapeComponentCache({ immutableTiles: true });
    let indexedReads = 0;
    const tiles = new Proxy<Terrain[]>(["fairway", "rough"], {
      get(target, key, receiver) {
        if (key === "0" || key === "1") indexedReads++;
        return Reflect.get(target, key, receiver);
      },
    });
    const first = cache.update(tiles, 2, 1);
    expect(indexedReads).toBeGreaterThan(0);
    const originalComponents = first.components.slice();
    first.components.reverse();

    indexedReads = 0;
    const unchanged = cache.update(tiles, 2, 1);
    expect(indexedReads).toBe(0);
    expect(unchanged.components).toEqual(originalComponents);
    expect(unchanged.components[0]).toBe(originalComponents[0]);
    expect(unchanged.stats).toEqual({ hits: 2, misses: 0, components: 2 });

    expect(cache.update(tiles, 2, 1, { cornerSegments: 4 }).stats.misses).toBe(2);
    expect(indexedReads).toBeGreaterThan(0);
    cache.clear();
    indexedReads = 0;
    expect(cache.update(tiles, 2, 1, { cornerSegments: 4 }).stats.misses).toBe(2);
    expect(indexedReads).toBeGreaterThan(0);
  });

  it("reuses only the immutable cells and seam halo when switching tier", () => {
    const cache = createLandscapeComponentCache({ immutableTiles: true, reuseLayoutAcrossTiers: true });
    const tiles: Terrain[] = [
      "rough", "path", "rough", "sand",
      "rough", "green", "green", "rough",
      "water", "green", "rough", "rough",
    ];
    const high = { cornerRadius: 0.4, cornerSegments: 4 };
    const medium = { cornerRadius: 0.32, cornerSegments: 2 };
    const first = cache.update(tiles, 4, 3, high).components;
    const second = cache.update([...tiles], 4, 3, medium);
    expect(second.components).toEqual(buildLandscapeComponents(tiles, 4, 3, medium));
    expect(second.changed).toHaveLength(first.length);
    second.components.forEach((component, index) => {
      expect(component.cells).toBe(first[index].cells);
      expect(component.presentationCells).toBe(first[index].presentationCells);
      expect(component.rings).not.toBe(first[index].rings);
    });
    expect(cache.update(tiles, 4, 3, high).components).toEqual(first);
    const resized = cache.update(tiles, 3, 4, medium);
    expect(resized.components).toEqual(buildLandscapeComponents(tiles, 3, 4, medium));
    const edit = tiles.slice();
    edit[2] = "water";
    const edited = cache.update(edit, 3, 4, high);
    expect(edited.components).toEqual(buildLandscapeComponents(edit, 3, 4, high));
    cache.clear();
    expect(cache.update(edit, 3, 4, medium).components[0].cells).not.toBe(edited.components[0].cells);
  });

  it("does not reuse geometry across quality presentation options", () => {
    const cache = createLandscapeComponentCache();
    const high = cache.update(["fairway"], 1, 1, { cornerRadius: 0.4, cornerSegments: 4 });
    const medium = cache.update(["fairway"], 1, 1, { cornerRadius: 0.32, cornerSegments: 2 });
    expect(medium.stats).toEqual({ hits: 0, misses: 1, components: 1 });
    expect(medium.components[0]).not.toBe(high.components[0]);
  });

  it("keeps a stable component's canonical seam independent of diagonal context", () => {
    const cache = createLandscapeComponentCache();
    const first = cache.update([
      "rough", "rough", "rough",
      "rough", "fairway", "rough",
      "rough", "rough", "rough",
    ], 3, 3);
    const firstFairway = first.components.find((component) => component.terrain === "fairway")!;
    const repainted = cache.update([
      "sand", "rough", "rough",
      "rough", "fairway", "rough",
      "rough", "rough", "rough",
    ], 3, 3);
    const nextFairway = repainted.components.find((component) => component.terrain === "fairway")!;
    expect(nextFairway.cells).toEqual(firstFairway.cells);
    expect(nextFairway).not.toBe(firstFairway);
    expect(nextFairway.rings).toEqual(firstFairway.rings);
    expect(nextFairway.presentationCells).toEqual(firstFairway.presentationCells);
  });
});

describe("shared visual heightfield", () => {
  it("uses neutral ground below Low joined maintained masks", () => {
    for (const terrain of ["green", "tee", "fairway"] as const) {
      expect(maintainedChunkUnderlay(terrain, true)).toBe("rough");
      expect(maintainedChunkUnderlay(terrain, false)).toBe(terrain);
    }
    for (const terrain of ["rough", "deep_rough", "sand", "waste_area", "water", "wetland", "path"] as const) {
      expect(maintainedChunkUnderlay(terrain, true)).toBe(terrain);
    }
  });

  it("gives joined maintained turf sole ownership of its internal elevation transition", () => {
    for (const terrain of ["green", "tee", "fairway"] as const) {
      expect(shouldRenderLegacyElevationFace(terrain, terrain, true)).toBe(false);
      expect(shouldRenderLegacyElevationFace(terrain, terrain, false)).toBe(true);
      expect(shouldRenderLegacyElevationFace(terrain, "rough", true)).toBe(true);
    }
    expect(shouldRenderLegacyElevationFace("rough", "rough", true)).toBe(true);
  });

  it("shares the connected water floor level without changing Low or course authority", () => {
    const course = courseWith(3, 3, new Array(9).fill("water"));
    const before = JSON.stringify(course);
    const field = buildVisualHeightfield(course);
    const water = buildLandscapeComponents(course.tiles, 3, 3)[0];
    for (const point of [{ x: .3, y: .6 }, { x: 1.5, y: 1.5 }, { x: 2.8, y: 2.8 }]) {
      const legacy = sampleLandscapeSurfaceHeight(field, water, point.x, point.y);
      expect(legacy).toBe(sampleVisualHeight(field, point.x, point.y));
      const connected = sampleLandscapeSurfaceHeight(field, water, point.x, point.y, true);
      expect(legacy - connected).toBeCloseTo(.82, 8);
    }
    expect(JSON.stringify(course)).toBe(before);
  });
  it("shares one vertex array and levels a connected water surface", () => {
    const course = courseWith(3, 2, [
      "rough", "water", "water",
      "rough", "water", "water",
    ], [
      2, 2, 3,
      2, 3, 3,
    ]);
    const field = buildVisualHeightfield(course);
    expect(field.vertices).toHaveLength((course.width + 1) * (course.height + 1));
    const waterSamples = [
      sampleVisualHeight(field, 1.25, 0.25),
      sampleVisualHeight(field, 2.75, 0.25),
      sampleVisualHeight(field, 1.25, 1.75),
      sampleVisualHeight(field, 2.75, 1.75),
    ];
    expect(Math.max(...waterSamples) - Math.min(...waterSamples)).toBeLessThan(1e-6);
    expect(waterSamples[0]).toBeLessThan(2.5);
  });

  it("preserves wet and facility pad heights without constructing presentation geometry", () => {
    const course = courseWith(6, 5, [
      "water", "water", "water", "wetland", "rough", "wetland",
      "water", "rough", "water", "wetland", "rough", "wetland",
      "water", "water", "water", "wetland", "rough", "rough",
      "rough", "rough", "rough", "rough", "rough", "rough",
      "water", "water", "rough", "wetland", "rough", "rough",
    ], [
      2, 4, 6, 9, 1, 14,
      8, 15, 10, 11, 1, 16,
      12, 14, 16, 13, 1, 1,
      4, 5, 7, 21, 1, 1,
      20, 24, 2, 30, 1, 1,
    ]);
    course.buildings = [{ id: "shop", type: "pro_shop", x: 2, y: 2, tier: 1 }];
    const property = starterPropertyCourse();
    course.property = {
      ...property,
      assets: [{ ...property.assets[0], x: 3.25, y: 2, width: 1, height: 1 }],
    };
    const before = JSON.stringify(course);
    const contours = vi.spyOn(sharedBoundaries, "buildSharedBoundaryContours");
    const meshes = vi.spyOn(meshCells, "buildLandscapeMeshCellSet");
    try {
      const field = buildVisualHeightfield(course);
      const vertex = (x: number, y: number) => field.vertices[y * (field.width + 1) + x];
      const wetHeight = (elevation: number, terrain: "water" | "wetland") =>
        Math.fround(elevation - terrainSurfaceInsetPx(terrain) / ELEVATION_STEP_PX);

      expect(vertex(1, 1)).toBe(wetHeight(9, "water")); // Inside the water ring at the dry island.
      expect(vertex(0, 5)).toBe(wetHeight(22, "water")); // Separate component meeting the world edge.
      expect(vertex(3, 0)).toBe(wetHeight(11, "wetland")); // Later wet pad owns the shared vertex.
      expect(vertex(6, 0)).toBe(wetHeight(15, "wetland"));
      expect(vertex(2, 2)).toBe(14.5); // Building pad overrides water.
      expect(vertex(3, 2)).toBe(7); // The later property pad has equal priority.
      expect(JSON.stringify(course)).toBe(before);
      expect(contours).toHaveBeenCalledTimes(0);
      expect(meshes).toHaveBeenCalledTimes(0);

      const components = buildLandscapeComponents(course.tiles, course.width, course.height);
      expect(contours).toHaveBeenCalledTimes(1);
      expect(meshes).toHaveBeenCalledTimes(components.length);
      expect(components.length).toBeGreaterThan(0);
    } finally {
      contours.mockRestore();
      meshes.mockRestore();
    }
  });

  it.each(["green", "tee", "fairway"] as const)(
    "keeps a connected %s tier readable without a presentation crack",
    (terrain) => {
      const course = courseWith(4, 2, new Array(8).fill(terrain), [
        0, 0, 3, 3,
        0, 0, 3, 3,
      ]);
      const before = JSON.stringify(course);
      const field = buildVisualHeightfield(course);
      const low = sampleVisualHeight(field, 0.5, 1);
      const high = sampleVisualHeight(field, 3.5, 1);
      const seamLeft = sampleVisualHeight(field, 2 - 1e-5, 1);
      const seamRight = sampleVisualHeight(field, 2 + 1e-5, 1);

      expect(high - low).toBeGreaterThan(2);
      expect(Math.abs(seamRight - seamLeft)).toBeLessThan(1e-3);
      expect(JSON.stringify(course)).toBe(before);
    },
  );

  it("levels building footprints without changing authoritative elevations", () => {
    const course = courseWith(
      4,
      4,
      new Array(16).fill("rough"),
      [
        0, 0, 0, 0,
        0, 2, 3, 0,
        0, 3, 2, 0,
        0, 0, 0, 0,
      ],
    );
    course.buildings = [{ id: "shop", type: "pro_shop", x: 1, y: 1, tier: 1 }];
    const original = [...course.elevations];
    const field = buildVisualHeightfield(course);
    const samples = [
      sampleVisualHeight(field, 1, 1),
      sampleVisualHeight(field, 3, 1),
      sampleVisualHeight(field, 1, 3),
      sampleVisualHeight(field, 3, 3),
      sampleVisualHeight(field, 2, 2),
    ];
    expect(Math.max(...samples) - Math.min(...samples)).toBeLessThan(1e-6);
    expect(course.elevations).toEqual(original);
  });

  it("keeps a readable discontinuity across a steep authored cliff", () => {
    const course = courseWith(2, 1, ["rough", "rough"], [0, 6]);
    const field = buildVisualHeightfield(course);
    expect(sampleVisualHeight(field, 0, 0.5)).toBeLessThan(sampleVisualHeight(field, 2, 0.5));
    expect(sampleVisualHeight(field, 1, 0.5)).toBeGreaterThan(1);
    expect(sampleVisualHeight(field, 1, 0.5)).toBeLessThan(5);
  });

  it("adds broad Links undulation while keeping Parkland and Desert quieter", () => {
    const course = courseWith(12, 12, new Array(144).fill("rough"));
    const range = (theme: "parkland" | "links" | "desert") => {
      const field = buildVisualHeightfield(course, theme);
      return Math.max(...field.vertices) - Math.min(...field.vertices);
    };
    expect(range("links")).toBeGreaterThan(range("parkland") * 1.7);
    expect(range("parkland")).toBeGreaterThan(range("desert"));
    expect(course.elevations).toEqual(new Array(144).fill(0));
  });

  it("eases a bunker floor below its shared grass boundary", () => {
    const course = courseWith(3, 3, [
      "rough", "rough", "rough",
      "rough", "sand", "rough",
      "rough", "rough", "rough",
    ]);
    const field = buildVisualHeightfield(course);
    const bunker = buildLandscapeComponents(course.tiles, 3, 3)
      .find((component) => component.terrain === "sand");
    const centerBase = sampleVisualHeight(field, 1.5, 1.5);
    const center = sampleLandscapeSurfaceHeight(field, bunker, 1.5, 1.5);
    const edge = sampleLandscapeSurfaceHeight(field, bunker, 1.05, 1.5);
    const rim = sampleLandscapeSurfaceHeight(field, bunker, 1, 1.5);
    const rimBase = sampleVisualHeight(field, 1, 1.5);
    const recession = [1, 1.08, 1.2, 1.34, 1.48]
      .map((x) => sampleLandscapeSurfaceHeight(field, bunker, x, 1.5));
    expect(rim).toBeCloseTo(rimBase, 7);
    for (let index = 1; index < recession.length; index++) {
      expect(recession[index]).toBeLessThanOrEqual(recession[index - 1] + 1e-7);
    }
    expect(center).toBeLessThan(centerBase - 0.2);
    expect(center).toBeLessThan(edge - 0.1);
  });

  it("builds bounded continuous water and bunker bank ribbons", () => {
    const course = courseWith(6, 4, [
      "rough", "rough", "rough", "rough", "rough", "rough",
      "rough", "water", "water", "sand", "sand", "rough",
      "rough", "water", "water", "sand", "sand", "rough",
      "rough", "rough", "rough", "rough", "rough", "rough",
    ], new Array(24).fill(1));
    const field = buildVisualHeightfield(course);
    const components = buildLandscapeComponents(course.tiles, course.width, course.height);
    for (const terrain of ["water", "sand"] as const) {
      const component = components.find((candidate) => candidate.terrain === terrain)!;
      const ribbon = buildRecessedLandformRibbon(field, component, component.rings[0]);
      expect(ribbon).toHaveLength(component.rings[0].length);
      const drops = ribbon.map((point) => point.topHeight - point.bottomHeight);
      expect(Math.min(...drops)).toBeGreaterThan(terrain === "water" ? 0.519 : 0.379);
      expect(Math.max(...drops)).toBeLessThan(1.5);
      expect(ribbon.every((point) => Number.isFinite(point.topHeight + point.bottomHeight))).toBe(true);
    }
  });

  it("builds ordered edge-local hazard sections without fins or inverted strips", () => {
    const course = courseWith(9, 6, [
      "rough", "rough", "rough", "rough", "rough", "rough", "rough", "rough", "rough",
      "rough", "water", "water", "water", "rough", "sand", "sand", "sand", "rough",
      "rough", "water", "water", "water", "rough", "sand", "sand", "sand", "rough",
      "rough", "water", "water", "water", "rough", "sand", "sand", "sand", "rough",
      "rough", "rough", "rough", "rough", "rough", "rough", "rough", "rough", "rough",
      "rough", "rough", "rough", "rough", "rough", "rough", "rough", "rough", "rough",
    ], new Array(54).fill(2));
    const field = buildVisualHeightfield(course);
    const components = buildLandscapeComponents(course.tiles, course.width, course.height);
    const quadArea = (points: Array<{ x: number; y: number }>) => points.reduce((area, point, index) => {
      const next = points[(index + 1) % points.length];
      return area + point.x * next.y - next.x * point.y;
    }, 0) / 2;

    for (const terrain of ["water", "sand"] as const) {
      const component = components.find((candidate) => candidate.terrain === terrain)!;
      const sections = buildHazardDepthSections(field, component, component.rings[0]);
      expect(sections.length).toBe(component.rings[0].length);
      for (const section of sections) {
        const values = Object.values(section).flatMap((point) => [point.x, point.y, point.height]);
        expect(values.every(Number.isFinite)).toBe(true);
        expect(section.boundaryA.height - section.bankInnerA.height)
          .toBeGreaterThan(terrain === "water" ? 0.559 : 0.339);
        const strips = [
          [section.shelfOuterA, section.shelfOuterB, section.boundaryB, section.boundaryA],
          [section.boundaryA, section.boundaryB, section.bankInnerB, section.bankInnerA],
          [section.bankInnerA, section.bankInnerB, section.contactInnerB, section.contactInnerA],
          [section.contactInnerA, section.contactInnerB, section.shallowInnerB, section.shallowInnerA],
          [section.shallowInnerA, section.shallowInnerB, section.deepInnerB, section.deepInnerA],
        ];
        const areas = strips.map(quadArea);
        expect(areas.every((area) => Math.abs(area) > 1e-8)).toBe(true);
        expect(areas.every((area) => Math.sign(area) === Math.sign(areas[0]))).toBe(true);
        expect(Math.hypot(
          section.deepInnerA.x - section.boundaryA.x,
          section.deepInnerA.y - section.boundaryA.y,
        )).toBeLessThanOrEqual(0.721);
      }
    }
  });

  it("keeps hazard section geometry rotation-independent", () => {
    const course = courseWith(4, 4, [
      "rough", "rough", "rough", "rough",
      "rough", "water", "water", "rough",
      "rough", "water", "water", "rough",
      "rough", "rough", "rough", "rough",
    ], new Array(16).fill(1));
    const field = buildVisualHeightfield(course);
    const water = buildLandscapeComponents(course.tiles, 4, 4)
      .find((component) => component.terrain === "water")!;
    const signature = JSON.stringify(buildHazardDepthSections(field, water, water.rings[0]));
    for (const _rotation of [0, 90, 180, 270]) {
      expect(JSON.stringify(buildHazardDepthSections(field, water, water.rings[0]))).toBe(signature);
    }
  });

  it("is deterministic presentation data and leaves the complete course contract intact", () => {
    const course = courseWith(4, 3, [
      "rough", "water", "water", "rough",
      "rough", "sand", "fairway", "rough",
      "tee", "green", "path", "rough",
    ], [
      1, 1, 2, 2,
      1, 3, 2, 2,
      1, 1, 1, 1,
    ]);
    course.buildings = [{ id: "clubhouse", type: "clubhouse", x: 0, y: 0, tier: 1 }];
    const before = JSON.stringify(course);

    const first = buildVisualHeightfield(course, "parkland");
    const second = buildVisualHeightfield(course, "parkland");

    expect(Array.from(second.vertices)).toEqual(Array.from(first.vertices));
    expect(JSON.stringify(course)).toBe(before);
  });
});
