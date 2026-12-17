import { describe, expect, it } from "vitest";
import { createNewGame } from "../gen/newGame";
import { resolveGreenRollout, terrainForGreenRollout } from "../greens/greenRollout";
import { terrainAt } from "../live/livePhysics";
import type { Course, Point, Terrain } from "../models/types";
import { ballTerrainAt, bunkerContactRings, bunkerDepthAtWorld } from "./bunkerContact";
import { classifyBunkerVisualType } from "./bunkerShapes";
import { ISO_ROTATIONS, tileCenterIso, worldToIso } from "./iso";
import { pointInLandscapeRing } from "../geometry/componentRings";

const sand = [[84, 56], [85, 55], [84, 55], [85, 56], [86, 55]];
function fixture(): Course {
  const { course } = createNewGame({ mode: "sandbox", seed: 424242, courseName: "Golden Ridge", theme: "parkland" });
  const tiles = course.tiles.slice();
  for (let y = 52; y <= 59; y++) for (let x = 81; x <= 89; x++) tiles[y * course.width + x] = "green";
  for (const [x, y] of sand) tiles[y * course.width + x] = "sand";
  return { ...course, tiles, elevations: course.elevations.map(() => 0), surfaceCare: undefined };
}

function bank(course: Course, pairs: number[][]) {
  const cells = pairs.map(([x, y]) => y * course.width + x).sort((a, b) => a - b);
  return bunkerContactRings(cells, course.width, course.height,
    classifyBunkerVisualType(cells, course.tiles, course.width, course.height));
}

describe("ZK-1677 projected bunker contact", () => {
  it("keeps both historical rests on grass, and resolves a real roll into the adjoining sand", () => {
    const course = fixture();
    const roll = (y: number, requestedRollYards: number) => resolveGreenRollout({
      course, holeId: course.holes[0].id!, landing: { x: 83.7, y }, direction: { x: 1, y: 0 },
      requestedRollYards, yardsPerTile: 10, club: "9 Iron", sourceLie: "fairway", launchAngleDegrees: 32,
      landingAngleDegrees: 45, trajectory: "standard", spin: "neutral", seed: 101,
    });
    for (const x of [83.974679, 84.010006]) {
      expect(terrainForGreenRollout(course, { x, y: 56.5 })).toBe("green");
      expect(terrainAt(course, { x, y: 56.5 })).toBe("green");
    }
    for (const yards of [5, 6]) expect(roll(56.5, yards).lieAfter).toBe("green");
    const trapped = roll(56, 5);
    expect(trapped.lieAfter).toBe("sand");
    expect(terrainAt(course, trapped.rest)).toBe("sand");
    expect(terrainForGreenRollout(course, trapped.rest)).toBe("sand");
    expect(bunkerDepthAtWorld(course, trapped.rest.x + .5, trapped.rest.y + .5)).toBeGreaterThan(0);
  });

  it("agrees with the projected high lip, low lip and neck through split, rejoin and reload", () => {
    const joined = fixture();
    const split = { ...joined, tiles: joined.tiles.slice() };
    split.tiles[55 * split.width + 85] = "green";
    const rejoined = { ...split, tiles: split.tiles.slice() };
    rejoined.tiles[55 * split.width + 85] = "sand";
    const loaded: Course = JSON.parse(JSON.stringify(rejoined));
    const full = bank(joined, sand);
    expect(bank(rejoined, sand)).toEqual(full);
    expect(bank(loaded, sand)).toEqual(full);
    for (const course of [joined, split, rejoined, loaded]) {
      const rings = course === split
        ? [...bank(course, [sand[0], sand[2], sand[3]]), ...bank(course, [sand[4]])] : full;
      expect(ballTerrainAt(course, { x: 85, y: 55 })).toBe(course === split ? "green" : "sand");
      for (const ring of rings) {
        for (const target of [{ x: 84.5, y: 55 }, { x: 84.5, y: 57 }, { x: 86, y: 56 }]) {
          const nearest = ring.reduce((best, p, i) => {
            const distance = Math.hypot(p.x - target.x, p.y - target.y);
            return distance < best.distance ? { i, distance } : best;
          }, { i: 0, distance: Infinity });
          const a = ring[nearest.i], b = ring[(nearest.i + 1) % ring.length];
          const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
          for (const offset of [-.015, .015]) {
            const shot = { x: (a.x + b.x) / 2 - .5 - dy / length * offset,
              y: (a.y + b.y) / 2 - .5 + dx / length * offset };
            const inSand = offset > 0;
            const drop = bunkerDepthAtWorld(course, shot.x + .5, shot.y + .5);
            expect(drop > 0).toBe(inSand);
            expect(terrainForGreenRollout(course, shot) === "sand").toBe(inSand);
            expect(terrainAt(course, shot) === "sand").toBe(inSand);
            for (const rotation of ISO_ROTATIONS) for (const zoom of [.84, 1.3]) {
              const scale = (p: Point) => ({ x: p.x * zoom, y: p.y * zoom });
              const lip = ring.map(p => scale(worldToIso(p.x, p.y, 0, rotation)));
              const ball = scale(tileCenterIso(shot.x, shot.y, -drop, rotation));
              expect(pointInLandscapeRing(lip, ball)).toBe(inSand);
            }
          }
        }
      }
    }
  });

  it("keeps the dry island, painted cell centres, diagonal gaps and adjacent rulings intact", () => {
    const tiles: Terrain[] = Array(49).fill("rough");
    for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) tiles[7 * y + x] = "sand";
    tiles[16] = "green";
    tiles[32] = "sand";
    const course = { tiles, width: 7, height: 7 };
    for (const [i, tile] of tiles.entries()) expect(ballTerrainAt(course, { x: i % 7, y: Math.floor(i / 7) })).toBe(tile);
    expect(ballTerrainAt(course, { x: 3.5, y: 3.5 })).toBe("rough");
    for (const terrain of ["water", "wetland", "path"] as const) {
      const copy = { ...course, tiles: tiles.slice() };
      copy.tiles[7] = terrain;
      expect(ballTerrainAt(copy, { x: .97, y: 1 })).toBe(terrain);
      expect(ballTerrainAt(copy, { x: 1, y: 1 })).toBe("sand");
    }
  });
});
