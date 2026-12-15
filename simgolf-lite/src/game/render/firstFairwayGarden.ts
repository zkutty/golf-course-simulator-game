import { parklandReeds } from "./parklandReeds";
import { buildingEntrance, buildingFootprintSet, buildingSpec } from "../models/buildings";
import { decorationTiles } from "../models/decorations";
import type { Course, Point } from "../models/types";
import type { CourseSceneCompositionPlanV1 } from "./courseSceneComposition";
import { dressParklandTrees, type GroveAccent, type deriveGrovePresentation } from "./grovePresentation";
import { HABITAT_COMPOSITION_CAPS } from "./habitatComposition";

/**
 * Use the installed door, real tree ring and actual parking rectangle as
 * anchors. These low, non-interactive plantings give way to every edit.
 * No second set of obstacle positions is manufactured for the renderer.
 */
export function composeArrivalGarden(
  course: Course,
  plan: CourseSceneCompositionPlanV1,
  grove: ReturnType<typeof deriveGrovePresentation>,
  bankBudget = 0,
): ReturnType<typeof deriveGrovePresentation> {
  const club = course.buildings.find((building) => building.type === "clubhouse");
  const parking = course.property?.assets.find((asset) => asset.kind === "parking" && asset.enabled
    && asset.pedestrianRoute?.id === "starter-arrival-pedestrian");
  if (course.theme !== "parkland" || !club || !parking) return grove;
  const { width, height } = course;
  const cell = (p: Point) => p.y * width + p.x;
  const taken = buildingFootprintSet(course);
  const reserve = (p: Point) => taken.add(cell(p));
  for (const obstacle of course.obstacles) reserve(obstacle);
  for (const decoration of course.decorations ?? []) decorationTiles(decoration).forEach(reserve);
  for (const asset of course.property?.assets ?? []) {
    for (let y = asset.y; y < asset.y + asset.height; y++) {
      for (let x = asset.x; x < asset.x + asset.width; x++) reserve({ x, y });
    }
    asset.route?.points.forEach(reserve);
    asset.pedestrianRoute?.points.forEach(reserve);
  }
  for (const exclusion of [plan.exclusions.maintainedTerrain, plan.exclusions.routedCorridor,
    plan.exclusions.authoredMarkers]) {
    for (const index of exclusion.cells) taken.add(index);
  }
  const { w, d } = buildingSpec(club);
  const door = buildingEntrance(course, club);
  reserve(door);
  const distance = (p: Point) => Math.hypot(p.x + 0.5 - club.x - w / 2, p.y + 0.5 - club.y - d / 2);
  const tree = course.obstacles.filter((o) => o.type === "tree" && o.origin !== "player" && distance(o) <= 8)
    .sort((a, b) => distance(a) - distance(b) || cell(a) - cell(b))[0];

  const accents: GroveAccent[] = [];
  const plant = (source: Point, x: number, y: number, kind: "hedge" | "wildflowers" | "wild_shrub", scale: number) => {
    const tile = { x, y };
    if (x < 0 || y < 0 || x >= width || y >= height || taken.has(cell(tile))) return;
    const ground = course.tiles[cell(tile)];
    if (ground !== "rough" && ground !== "deep_rough") return;
    reserve(tile);
    accents.push({ source, tile, frame: `parkland_bush_${kind}`, scale, cultivated: true });
  };
  // Keep the center opening free, then wrap each low bed around a corner.
  for (const side of [-1, 1]) {
    const edge = side < 0 ? club.x - 1 : club.x + w;
    plant(door, edge, club.y + d - 2, "hedge", 0.87);
    plant(door, edge, club.y + d - 1, "wild_shrub", 0.83);
    plant(door, edge, club.y + d, "wildflowers", 0.66);
    plant(door, edge - side, club.y + d, "wildflowers", 0.49);
    plant(door, edge - side, club.y + d + 1, "wild_shrub", 0.6);
  }
  // Two offset sweeps around the lot. Real walks and drives interrupt them.
  for (const side of [-1, 1]) {
    const edge = side < 0 ? parking.x - 1 : parking.x + parking.width;
    const end = side < 0 ? parking.y + parking.height - 1 : parking.y;
    for (let step = 0; step < 4; step++) {
      plant(parking, edge, end + side * step, step === 1 ? "wildflowers" : "wild_shrub", [0.86, 0.6, 0.94, 0.68][step]);
    }
    plant(parking, edge - side, end - side, "hedge", 0.84);
    plant(parking, edge - side * 2, end - side, "wildflowers", 0.54);
  }
  // The rough beside a green or bend can carry a few low flowering drifts.
  // Anchor each drift in world space so repainting elsewhere never rolls a
  // new arrangement. Keep the same cap as the surrounding habitat renderer.
  const fringe = (source: Point, dx: number, dy: number) => {
    const x = source.x + dx, y = source.y + dy;
    plant(source, x, y, "wild_shrub", .67);
    plant(source, x + Math.sign(dx), y + Math.sign(dy), "wildflowers", .57);
    plant(source, x - Math.sign(dy), y + Math.sign(dx), "wildflowers", .37);
  };
  for (const hole of course.holes) {
    if (accents.length >= 54) break;
    if (hole.tee) fringe(hole.tee, -3, 2);
    if (hole.green) fringe(hole.green, 2, -3);
  }
  for (const id of plan.exclusions.maintainedTerrain.cells) {
    if (accents.length >= 70) break;
    if (course.tiles[id] !== "path" && course.tiles[id] !== "fairway") continue;
    const x = id % width, y = Math.floor(id / width);
    const hash = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
    if (hash % 9 !== 0) continue;
    const dx = hash & 32 ? 4 : -4, dy = hash & 16 ? 4 : -4;
    // The protected play corridor extends two tiles from the last mown
    // cell. Probe the rough beyond it without moving existing plantings.
    for (const [u, v] of [[dx, dy], [-dx, -dy], [0, dy], [dx, 0]]) {
      if (taken.has(cell({ x: x + u, y: y + v }))) continue;
      const before = accents.length;
      fringe({ x, y }, u, v);
      if (accents.length > before) break;
    }
  }
  // New accents take the front of the existing quality budget. A grove
  // cannot reintroduce a plant on an occupied site, path or edited cell.
  const reeds = parklandReeds(course, taken, bankBudget);
  for (const reed of reeds) reserve(reed.tile);
  const woodland = dressParklandTrees(course, plan, taken, grove);
  if (tree && !plan.exclusions.routedCorridor.cells.includes(cell(tree))) {
    woodland.trees.set(`${tree.x},${tree.y}`, 2.36);
  }
  const remaining = HABITAT_COMPOSITION_CAPS.high - accents.length - reeds.length;
  return { trees: woodland.trees, accents: [...accents, ...reeds, ...woodland.accents.slice(0, remaining)] };
}
