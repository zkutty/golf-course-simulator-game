import { Texture } from "pixi.js";
import type { LandTheme } from "../../../game/models/types";
import { firstFairwayPropScale } from "./firstFairwayProps";
import type { NaturalPropFrame, NaturalPropVariant } from "../../../game/render/naturalProps";
import type { HabitatCompositionRole } from "../../../game/render/habitatComposition";
import { drawLowFoliage } from "./lowFoliage";

// Match visual crown widths across atlases. Hawthorn is a low, windswept
// crown and saguaro is twice as tall as it is wide. Neither fits a pine box.
const crowns: Partial<Record<NaturalPropFrame, number>> = {
  links_tree_hawthorn: 2.08, links_tree_wind_pine: 1.68,
  links_bush_dune_grass: 1.48, links_bush_golden_fescue: 1.32,
  links_bush_marram: 1.24, links_bush_gorse: 1.36,
  links_bush_heather: 1.65, links_bush_salt_shrub: 1.64,
  desert_tree_palo_verde: 1.71, desert_tree_mesquite: 1.82,
  desert_tree_saguaro: 1.15, desert_tree_palm: 1.61,
  desert_bush_agave: 1.29, desert_bush_barrel_cactus: 1.39,
  desert_bush_creosote: 1.43, desert_bush_prickly_pear: 1.32, desert_bush_dry_grass: 1.37,
};
export const nativeCrownScale = (frame: string) => crowns[frame as NaturalPropFrame] ?? 1;

export function importedCrownScale(variant: NaturalPropVariant) {
  return variant.frame.startsWith("parkland_")
    ? firstFairwayPropScale(variant.obstacleType) : nativeCrownScale(variant.frame);
}

const links = {
  woodland_floor: ["dune_grass","heather","salt_shrub"],
  understory: ["heather","gorse","salt_shrub"],
  rough_mass: ["golden_fescue","dune_grass","marram"],
  rock_plant_cluster: ["salt_shrub","heather","marram"],
};
const desert = {
  woodland_floor: ["dry_grass","agave","dry_grass"],
  understory: ["creosote","agave","prickly_pear"],
  rough_mass: ["dry_grass","creosote","dry_grass"],
  rock_plant_cluster: ["agave","barrel_cactus","dry_grass"],
};

/** Keep a dominant species across each accepted patch with a few companions. */
export function understoryFrame(theme: LandTheme | undefined, role: HabitatCompositionRole, patch: number, seed: number): NaturalPropFrame | undefined {
  if (theme !== "links" && theme !== "desert") return;
  const names = (theme === "links" ? links : desert)[role];
  const name = names[(patch + (seed % 4 === 0 ? 1 : 0)) % names.length];
  return `${theme}_bush_${name}`;
}

/** Shared within a scene, released separately from the borrowed biome atlas. */
export function fallbackFoliage() {
  const cache = new Map<string, Texture>();
  return {
    get(frame: string) {
      if (typeof document === "undefined" || !/_tree_|_bush_/.test(frame)) return null;
      let texture = cache.get(frame);
      if (!texture) {
        const canvas = document.createElement("canvas");
        if (!drawLowFoliage(canvas, frame)) return null;
        texture = Texture.from(canvas);
        cache.set(frame, texture);
      }
      return texture;
    },
    destroy() {
      for (const texture of cache.values()) texture.destroy(true);
      cache.clear();
    },
  };
}

const tips: Partial<Record<NaturalPropFrame, readonly [string, string, string]>> = {
  links_bush_heather: ["#722956", "#cd699f", "#f4abd0"],
  links_bush_gorse: ["#d98519", "#ffcf29", "#fff59a"],
  links_tree_hawthorn: ["#799034", "#d8e5a9", "#fff6da"],
  desert_tree_mesquite: ["#577530", "#91aa44", "#c2cc65"],
  desert_bush_creosote: ["#768134", "#c4af39", "#ffe282"],
};

/** Small clusters of leaves and flower tips stay attached to the moving
 * branches. One canvas per resident frame, shared by foreground and ground
 * cover. Clip against the actual crown so no petals hang in empty air. */
export function crownDetails() {
  const painted = new Map<Texture, Texture>();
  return {
    get(frame: NaturalPropFrame, atlas: Texture, winter: boolean) {
      const palette = tips[frame];
      if (winter || !palette || !atlas.source?.resource || typeof document === "undefined") return atlas;
      const cached = painted.get(atlas);
      if (cached) return cached;
      const image = atlas.source.resource;
      if (!(image instanceof HTMLCanvasElement || image instanceof HTMLImageElement
        || (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap))) return atlas;
      const canvas = document.createElement("canvas");
      const { width, height, x, y } = atlas.frame;
      const res = atlas.source.resolution;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return atlas;
      ctx.drawImage(image, x*res, y*res, width*res, height*res, 0, 0, width, height);
      ctx.globalCompositeOperation = "source-atop";
      const heath = frame === "links_bush_heather";
      const tree = frame.includes("_tree_");
      let state = 5131;
      const roll = () => ((state = Math.imul(1664525, state) + 1013904223 >>> 0) >>> 8) / 16777216;
      for (let i = 0; i < (heath ? 220 : tree ? 145 : 86); i++) {
        const bx = Math.floor(width * roll());
        const by = Math.floor(height * (.1 + roll() * (tree ? .46 : .73)));
        const count = heath ? 5 : 3;
        for (let j = 0; j < count; j++) {
          ctx.fillStyle = palette[Math.floor(j * 3 / count)];
          ctx.globalAlpha = heath ? .87 : .76;
          ctx.fillRect(bx + Math.floor(roll() * 5), by - j * 2, j === 0 ? 4 : 3, 2);
        }
      }
      const tex = Texture.from(canvas);
      painted.set(atlas, tex);
      return tex;
    },
    clear() {
      for (const tex of painted.values()) tex.destroy(true);
      painted.clear();
    },
  };
}
