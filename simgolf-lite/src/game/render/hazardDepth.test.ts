import { describe, expect, it } from "vitest";
import {
  hazardDepthOffsets,
  hazardDepthProfile,
  hazardInteriorDropAt,
  buildHazardBankFacePlan,
  isInteriorBankFacingViewer,
  hazardChunkUnderlay,
} from "./hazardDepth";
import { worldToIso, type IsoRotation } from "./iso";
import {
  buildLandscapeComponents,
  buildVisualHeightfield,
  pointInLandscapeRing,
  sampleLandscapeSurfaceHeight,
  sampleVisualHeight,
} from "./landscapeGeometry";
import { DEFAULT_COURSE } from "../models/defaults";
import type { Course, Terrain } from "../models/types";
import { buildContinuousPathPlan } from "../paths/continuousPathPlan";
import { createParklandVisualReferenceCourse } from "../testing/referenceCourse";
import { buildHazardVisualRings, classifyBunkerVisualType } from "./bunkerShapes";

describe("hazard depth cross-sections", () => {
  it("retains Low's rough hazard underlay and the unavailable-surface fallback", () => {
    for (const terrain of ["water", "wetland", "sand"] as const) {
      // Low already substitutes rough for all three organic hazards.
      expect(hazardChunkUnderlay(terrain, true)).toBe("rough");
      expect(hazardChunkUnderlay(terrain, false)).toBe(terrain);
    }
    for (const terrain of ["rough", "fairway", "green", "tee", "path"] as const) {
      expect(hazardChunkUnderlay(terrain, true)).toBe(terrain);
    }
  });

  it("rejects full-cell blue ownership outside each rotated M19 inner surface", () => {
    const course = createParklandVisualReferenceCourse();
    for (const options of [{ cornerRadius: .32, cornerSegments: 2 }, { cornerRadius: .4, cornerSegments: 4 }]) {
      const water = buildLandscapeComponents(course.tiles, course.width, course.height, options)
        .find((component) => component.terrain === "water")!;
      const plans = buildHazardVisualRings("water", water.rings, water.topologyKey, water.cells.length)
        .map((ring) => buildHazardBankFacePlan("water", water.cells.length, ring)!);
      for (const rotation of [0, 90, 180, 270] as IsoRotation[]) {
        const project = (point: { x: number; y: number }) => worldToIso(point.x, point.y, 0, rotation);
        const inner = plans.map((plan) => plan.innerRing.map(project));
        // Rasterize ownership at deterministic subcell centers, in projected
        // space. Full-cell blue beneath the organic mask is not a valid
        // second owner: the exposed samples include the rejected outer ring.
        let exposedSamples = 0;
        for (const cell of water.cells) for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
          const point = project({ x: cell % course.width + (x + .5) / 8,
            y: Math.floor(cell / course.width) + (y + .5) / 8 });
          if (!inner.some((ring) => pointInLandscapeRing(ring, point))) exposedSamples++;
        }
        const escapedWaterSamples = (underlay: string) => underlay === "water" ? exposedSamples : 0;
        expect(escapedWaterSamples(hazardChunkUnderlay("water", true))).toBe(0);
        // The exact former full-cell owner is the negative control, not a
        // threshold fitted to the corrected image or a mocked green report.
        expect(escapedWaterSamples("water")).toBeGreaterThan(100);
      }
    }
  });
  it("emphasizes interior-facing rear banks, never a foreground backface", () => {
    for (const rotation of [0, 90, 180, 270] as IsoRotation[]) {
      const direction = { x: rotation === 0 || rotation === 270 ? 1 : -1 };
      const outer = [worldToIso(2, 2, 0, rotation), worldToIso(2, 3, 0, rotation)] as const;
      const inside = [worldToIso(2 + direction.x * .3, 2, 0, rotation), worldToIso(2 + direction.x * .3, 3, 0, rotation)] as const;
      expect(isInteriorBankFacingViewer(outer, inside)).toBe(true);
      // Reversing the semantic normal must fail; increasing floor drop is
      // deliberately not an input to this grade-plane visibility decision.
      expect(isInteriorBankFacingViewer(inside, outer)).toBe(false);
      expect(isInteriorBankFacingViewer(outer, outer)).toBe(false);
    }
  });
  it("eases bunker grade monotonically into a lower sand floor", () => {
    for (const cellCount of [1, 3, 12]) {
      const profile = hazardDepthProfile("sand", cellCount)!;
      const distances = [0, 0.06, 0.12, 0.24, 0.36, 0.48, 0.8];
      const drops = distances.map((distance) => hazardInteriorDropAt(profile, distance));
      expect(drops[0]).toBe(0);
      expect(drops.at(-1)).toBe(profile.floorDrop);
      for (let index = 1; index < drops.length; index++) {
        expect(drops[index]).toBeGreaterThanOrEqual(drops[index - 1]);
      }
      expect(profile.floorDrop).toBeGreaterThanOrEqual(profile.minimumBankDrop - 0.05);
    }
  });

  it("finishes the bunker recession at its joined inner lip", () => {
    for (const cellCount of [1, 3, 12]) {
      const profile = hazardDepthProfile("sand", cellCount)!;
      expect(profile.recessionRun).toBe(profile.bankWidth);
      expect(hazardInteriorDropAt(profile, profile.bankWidth)).toBe(profile.floorDrop);
    }
  });

  it("reserves a normal-scale face instead of an outline-sized recess", () => {
    expect(hazardDepthProfile("water")!.minimumBankDrop * 8).toBeGreaterThanOrEqual(6);
    expect(hazardDepthProfile("wetland")!.minimumBankDrop * 8).toBeGreaterThanOrEqual(5);
    for (const cellCount of [1, 3, 12]) {
      const profile = hazardDepthProfile("sand", cellCount)!;
      expect(profile.minimumBankDrop * 8).toBeGreaterThanOrEqual(4);
      expect(profile.floorDrop).toBeGreaterThanOrEqual(profile.minimumBankDrop);
    }
  });

  it("orders a finite shelf, bank, contact, shallow, and deep section", () => {
    for (const terrain of ["sand", "water", "wetland"] as const) {
      const profile = hazardDepthProfile(terrain, 4)!;
      for (const edgeLength of [0.04, 0.2, 1, Number.POSITIVE_INFINITY]) {
        const offsets = hazardDepthOffsets(profile, edgeLength);
        expect(Object.values(offsets).every(Number.isFinite)).toBe(true);
        expect(offsets.shelfOuter).toBeLessThan(offsets.boundary);
        expect(offsets.boundary).toBeLessThan(offsets.bankInner);
        expect(offsets.bankInner).toBeLessThan(offsets.contactInner);
        expect(offsets.contactInner).toBeLessThan(offsets.shallowInner);
        expect(offsets.shallowInner).toBeLessThan(offsets.deepInner);
        expect(offsets.deepInner).toBeLessThanOrEqual(0.72);
      }
    }
  });

  it("contains no ecology or camera ownership", () => {
    const serialized = JSON.stringify(hazardDepthProfile("water"));
    expect(serialized).not.toMatch(/reed|stone|tuft|rotation|camera/i);
    expect(hazardDepthProfile("rough")).toBeNull();
  });

  it("plans one joined bank skirt with shared indexed inner vertices", () => {
    const ring = [
      { x: 1.125, y: 2.25 },
      { x: 4.75, y: 2.25 },
      { x: 4.75, y: 5.625 },
      { x: 1.125, y: 5.625 },
    ];
    for (const terrain of ["sand", "water", "wetland"] as const) {
      const plan = buildHazardBankFacePlan(terrain, 6, ring)!;
      expect(plan.suppressedFillKinds).toEqual(["shelf", "contact", "shallow", "deep"]);
      expect(plan.outerRing).toEqual(ring);
      expect(plan.innerRing).toHaveLength(ring.length);
      expect(plan.stripIndices).toHaveLength(ring.length * 6);
      expect(new Set(plan.innerRing.map((point) => `${point.x},${point.y}`)).size).toBe(ring.length);
      expect(plan.innerRing.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
      expect(plan.innerRing.every((point) => pointInLandscapeRing(ring, point))).toBe(true);
      const reversed = buildHazardBankFacePlan(terrain, 6, ring, true)!;
      expect(reversed.innerRing.some((point) => pointInLandscapeRing(ring, point))).toBe(false);
      // A hole's opposite winding expands into surrounding hazard material,
      // never contracts into the island.
      const hole = buildHazardBankFacePlan(terrain, 6, [...ring].reverse())!;
      expect(hole.innerRing.some((point) => pointInLandscapeRing(ring, point))).toBe(false);
      expect(plan.lip.offset).toBe(0);
      expect(plan.lip.width).toBeGreaterThan(0);
    }
  });

  it("keeps a finite, consistently wound non-self-intersecting strip at concave turns", () => {
    const ring = [
      { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 1 },
      { x: 1, y: 1 }, { x: 1, y: 4 }, { x: 0, y: 4 },
    ];
    const plan = buildHazardBankFacePlan("sand", 8, ring)!;
    const vertices = plan.outerRing.flatMap((outer, index) => [outer, plan.innerRing[index]]);
    const triangleAreas = plan.stripIndices.reduce<number[]>((areas, _, index) => {
      if (index % 3 !== 0) return areas;
      const [a, b, c] = plan.stripIndices.slice(index, index + 3).map((vertex) => vertices[vertex]);
      areas.push((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
      return areas;
    }, []);
    expect(triangleAreas.every((area) => Number.isFinite(area) && Math.abs(area) > 1e-6)).toBe(true);
    expect(new Set(triangleAreas.map((area) => Math.sign(area))).size).toBe(1);
    for (let first = 0; first < plan.innerRing.length; first++) {
      const a = plan.innerRing[first];
      const b = plan.innerRing[(first + 1) % plan.innerRing.length];
      for (let second = first + 1; second < plan.innerRing.length; second++) {
        const next = (second + 1) % plan.innerRing.length;
        if ((first + 1) % plan.innerRing.length === second || next === first) continue;
        const c = plan.innerRing[second];
        const d = plan.innerRing[next];
        const cross = (p: typeof a, q: typeof a, r: typeof a) => (
          (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
        );
        const abC = cross(a, b, c);
        const abD = cross(a, b, d);
        const cdA = cross(c, d, a);
        const cdB = cross(c, d, b);
        expect((abC > 1e-6) !== (abD > 1e-6) && (cdA > 1e-6) !== (cdB > 1e-6)).toBe(false);
      }
    }
  });

  it("keeps the same joined world-space plan through each camera rotation", () => {
    const ring = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 2 }, { x: 0, y: 2 }];
    const signature = JSON.stringify(buildHazardBankFacePlan("water", 8, ring));
    for (const _rotation of [0, 90, 180, 270]) {
      expect(JSON.stringify(buildHazardBankFacePlan("water", 8, ring))).toBe(signature);
    }
  });

  it("accepts every dense M19 hazard ring as one joined strip", () => {
    const course = createParklandVisualReferenceCourse();
    const hazardComponents = buildLandscapeComponents(course.tiles, course.width, course.height, {
      cornerRadius: 0.36,
      cornerSegments: 3,
    }).filter((component) => (
      component.terrain === "sand" || component.terrain === "water" || component.terrain === "wetland"
    ));
    expect(hazardComponents.length).toBeGreaterThan(0);
    for (const component of hazardComponents) for (const ring of component.rings) {
      const plan = buildHazardBankFacePlan(component.terrain, component.cells.length, ring);
      expect(plan, `${component.topologyKey} should have one valid joined bank`).not.toBeNull();
      expect(plan!.outerRing).toHaveLength(plan!.innerRing.length);
      expect(plan!.stripIndices).toHaveLength(plan!.outerRing.length * 6);
      expect(new Set(plan!.innerRing.map((point) => `${point.x},${point.y}`)).size).toBe(plan!.innerRing.length);
    }
  });

  it("joins successive sand edits across a mixed slope and splits them again without a diagonal bridge", () => {
    const width = 10;
    const height = 8;
    const cell = (x: number, y: number) => y * width + x;
    const course: Course = {
      ...DEFAULT_COURSE, width, height, holes: [], obstacles: [], buildings: [],
      tiles: Array.from({ length: width * height }, (_, i) => Math.floor(i / width) > 2 ? "fairway" : "rough"),
      elevations: Array.from({ length: width * height }, (_, i) => Math.floor((i % width + Math.floor(i / width)) / 2)),
    };
    // A genuine crossing next to the tee-side shoulder remains in the same
    // painted cells, even as its turf neighbor changes and is erased.
    for (let x = 1; x < 9; x++) course.tiles[cell(x, 5)] = "path";
    for (let y = 2; y < 8; y++) course.tiles[cell(6, y)] = "path";
    const path = buildContinuousPathPlan(course);
    const elevations = course.elevations!.slice();
    expect(path.nodes.find((node) => node.kind === "junction")?.incidentEdgeIds).toHaveLength(4);

    const edits: ReadonlyArray<{ x: number; y: number; terrain: Terrain; components: number }> = [
      { x: 3, y: 2, terrain: "sand", components: 1 },
      { x: 4, y: 2, terrain: "sand", components: 1 },
      { x: 4, y: 3, terrain: "sand", components: 1 },
      { x: 5, y: 3, terrain: "sand", components: 1 },
      { x: 4, y: 2, terrain: "rough", components: 2 },
    ];
    for (const { x, y, terrain, components } of edits) {
      const editedTiles = course.tiles.slice();
      editedTiles[cell(x, y)] = terrain;
      course.tiles = editedTiles;
      const tiles = editedTiles.slice();
      const landscape = buildLandscapeComponents(tiles, width, height);
      const sand = landscape.filter((component) => component.terrain === "sand");
      const field = buildVisualHeightfield(course);
      const editedPath = buildContinuousPathPlan(course);
      expect(editedPath.coverage).toEqual(path.coverage);
      expect(editedPath.nodes).toEqual(path.nodes);
      expect(editedPath.layers).toEqual(path.layers);
      expect(sand).toHaveLength(components);

      for (const component of sand) {
        const rings = buildHazardVisualRings("sand", component.rings, component.topologyKey,
          component.cells.length, classifyBunkerVisualType(component.cells, tiles, width, height));
        expect(rings).toHaveLength(1);
        const [ring] = rings;
        if (component.cells.length > 1) {
          for (const [index, point] of ring.entries()) {
            const previous = ring[(index + ring.length - 1) % ring.length];
            const next = ring[(index + 1) % ring.length];
            const incoming = Math.atan2(point.y - previous.y, point.x - previous.x);
            const outgoing = Math.atan2(next.y - point.y, next.x - point.x);
            expect(Math.acos(Math.cos(outgoing - incoming))).toBeLessThan(65 * Math.PI / 180);
          }
        }
        const plan = buildHazardBankFacePlan("sand", component.cells.length, ring)!;
        expect(plan).not.toBeNull();
        // The shared upper lip can feather into the boundary. The exposed
        // sand floor must remain in the ownership of its own component.
        for (const [index, point] of plan.innerRing.entries()) {
          const next = plan.innerRing[(index + 1) % plan.innerRing.length];
          for (const p of [point, { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 }]) {
            expect(component.cells).toContain(cell(Math.floor(p.x), Math.floor(p.y)));
          }
        }
        // A bank appears around the joined outer perimeter only. At a
        // shared edge, the recessed floor samples the same continuous grade.
        if (component.cells.includes(cell(3, 2)) && component.cells.includes(cell(4, 2))) {
          expect(pointInLandscapeRing(ring, { x: 4, y: 2.5 })).toBe(true);
          expect(pointInLandscapeRing(plan.innerRing, { x: 4, y: 2.5 })).toBe(true);
          const floor = (x: number) => sampleLandscapeSurfaceHeight(field, component, x, 2.5, true);
          expect(Math.abs(floor(4 - .0001) - floor(4 + .0001))).toBeLessThan(.001);
          expect(sampleVisualHeight(field, 4, 2.5) - floor(4)).toBeCloseTo(hazardDepthProfile("sand", component.cells.length)!.floorDrop);
        }
      }

      expect(course.tiles).toEqual(tiles);
      expect(course.elevations).toEqual(elevations);
    }
  });

  it("keeps every exact M19 organic bank inward at both accepted qualities", () => {
    const course = createParklandVisualReferenceCourse();
    for (const options of [{ cornerRadius: .32, cornerSegments: 2 }, { cornerRadius: .4, cornerSegments: 4 }]) {
      for (const component of buildLandscapeComponents(course.tiles, course.width, course.height, options)) {
        if (!["sand", "water", "wetland"].includes(component.terrain)) continue;
        const rings = buildHazardVisualRings(component.terrain, component.rings, component.topologyKey,
          component.cells.length, component.terrain === "sand"
            ? classifyBunkerVisualType(component.cells, course.tiles, course.width, course.height) : undefined);
        for (const ring of rings) {
          const plan = buildHazardBankFacePlan(component.terrain, component.cells.length, ring);
          expect(plan, `${component.topologyKey}:${options.cornerSegments}`).not.toBeNull();
          expect(plan!.innerRing.every((point) => pointInLandscapeRing(ring, point))).toBe(true);
        }
      }
    }
  });
});
