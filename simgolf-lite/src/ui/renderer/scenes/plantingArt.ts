import type { Graphics } from "pixi.js";
import { isPlantId, plantDefinition } from "../../../game/models/plantRegistry";
import { NATURAL_PROP_REGISTRY, type NaturalPropVariant } from "../../../game/render/naturalProps";
import type { Decoration, LandTheme, Obstacle, Point } from "../../../game/models/types";
import type { AtlasFrame } from "../../../render/atlas";

// The painted foot can be far from the centre of a wind-shaped crown.
// Fractions measured at the trunk in the untrimmed natural-prop frames.
const roots: Partial<Record<AtlasFrame, readonly [number, number]>> = {
  links_tree_wind_pine: [.10, .96],
  links_tree_hawthorn: [.32, .94],
  desert_tree_mesquite: [.43, .96],
  desert_tree_palo_verde: [.47, .96],
  desert_tree_palm: [.55, .96],
  desert_tree_saguaro: [.5, .975],
  parkland_tree_birch: [.61, .97],
  parkland_tree_dogwood: [.50, .97],
  parkland_tree_fir: [.48, .97],
  parkland_tree_oak: [.53, .96],
  parkland_tree_pine: [.49, .97],
};
export const trunkAnchor = (frame: AtlasFrame) => roots[frame];

type Choice = Pick<Decoration, "kind" | "plantId">;
const illustratedSpecies = new Map<string, NaturalPropVariant>(
  Object.values(NATURAL_PROP_REGISTRY).flatMap(({ tree, bush }) =>
    [...tree, ...bush].map(variant => [variant.frame, variant] as const)),
);

/** Painted locally without loading the species' home atlas. Leave generic,
 * malformed and generated props on the normal course selection path. */
export function importedPlantArt(
  theme: LandTheme = "parkland",
  item: Pick<Obstacle, "type" | "plantId" | "origin"> | (Choice & Pick<Decoration, "origin">),
) {
  if (item.origin === "natural" || !isPlantId(item.plantId)) return;
  let frame: string | undefined;
  if ("type" in item) {
    const plant = plantDefinition(item.plantId);
    if (plant.semantics.kind !== "obstacle" || plant.semantics.obstacleType !== item.type) return;
    frame = plant.nativeVisualFrame;
  } else if (item.kind === "ornamental_feature") {
    if (item.plantId === "parkland-specimen-tree") frame = "parkland_tree_dogwood";
    if (item.plantId === "links-windbreak") frame = "links_tree_wind_pine";
    if (item.plantId === "desert-sculptural-cactus") frame = "desert_tree_saguaro";
  }
  if (frame && !frame.startsWith(theme + "_")) return illustratedSpecies.get(frame);
}

/** Native atlas artwork and same-course fallback if painting is unavailable.
 * Generic or unrecorded ornaments keep their fountain. */
export function specimenFrame(item: Choice, theme: LandTheme = "parkland"): AtlasFrame | undefined {
  if (item.kind !== "ornamental_feature") return;
  if (item.plantId === "parkland-specimen-tree")
    return theme === "links" ? "links_tree_hawthorn" : theme === "desert" ? "desert_tree_palo_verde" : "parkland_tree_dogwood";
  if (item.plantId === "links-windbreak")
    return theme === "links" ? "links_tree_wind_pine" : theme === "desert" ? "desert_tree_mesquite" : "parkland_tree_pine";
  if (item.plantId === "desert-sculptural-cactus" && theme === "desert") return "desert_tree_saguaro";
}

export function importedCactus(item: Choice, theme?: LandTheme) {
  return item.kind === "ornamental_feature" && item.plantId === "desert-sculptural-cactus" && theme !== "desert";
}

/** Imported cactus. The resident Links and Parkland atlases have no
 * succulent silhouette. Both the preview and installation use this cut. */
export function drawCactus(g: Graphics, p: Point, flip: boolean) {
  const x = (u: number) => p.x + (flip ? -u : u);
  const y = (v: number) => p.y - v;
  function stem(points: number[][], width: number) {
    for (const [dx, trim, color] of [[0,0,0x263823],[0,1.6,0x426b42],[-1,4,0x779440],[-2,6,0xb3bd67]]) {
      g.moveTo(x(points[0][0]) + dx,y(points[0][1]));
      for (const [u,v] of points.slice(1)) g.lineTo(x(u)+dx,y(v));
      g.stroke({ color, width: width-trim, cap:"round", join:"round" });
    }
  }
  stem([[0,22],[-10,22],[-15,26],[-15,43]], 9);
  stem([[0,33],[10,33],[14,37],[14,49]], 8);
  stem([[0,4],[0,60]], 13);
  for (const [u,v] of [[0,64],[14,51],[-14,46]]) {
    g.ellipse(x(u),y(v),2.7,2.4);
    g.fill({color:0xad402b});
    g.ellipse(x(u)-.7,y(v+1),1.7,1.4);
    g.fill({color:0xffc055});
  }
}
