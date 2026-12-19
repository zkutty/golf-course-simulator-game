import type { LandTheme } from "../../../game/models/biomes";
import type { InfrastructureSurface, PropertyAsset } from "../../../game/property/types";

const palette = {
  parkland: {
    grass: [0x778f47,0x809855], dirt: [0xa47e55,0xb99163], gravel: [0x9d9079,0xc1aa85],
    asphalt: [0x555859,0x60625e], paver: [0xaa7554,0xb98460],
    stone: [0xd3bb99,0x897257,0x78624b], sign: 0x1b4033, walk: 0xdcc39e,
    foliage: [0x213923,0x344d23,0x496729,0x728c36,0x95ab4c,0xffe2a6,0xe8a543],
  },
  links: {
    grass: [0x899353,0x939b69], dirt: [0xb0986d,0xb6a279], gravel: [0x938f7d,0xb1ad97],
    asphalt: [0x505961,0x596268], paver: [0x928778,0xa49a88],
    stone: [0xb6b6a6,0x737875,0x515854], sign: 0x264659, walk: 0xcbbfa6,
    foliage: [0x303925,0x52542b,0x757434,0x8b904a,0xa7a658,0xffcf51,0xe6a634],
  },
  desert: {
    grass: [0x909143,0xa19f59], dirt: [0xb27549,0xc98c5e], gravel: [0xb59876,0xd5b183],
    asphalt: [0x625a55,0x6a635c], paver: [0xb56d4b,0xca805a],
    stone: [0xe4ab72,0xa66240,0x8a5135], sign: 0x1c5956, walk: 0xebc28e,
    foliage: [0x364335,0x415b45,0x608061,0x7e976b,0x9aac71,0xeb7841,0xffbd62],
  },
} as const;

export function arrivalPalette(theme?: LandTheme) {
  return palette[theme ?? "parkland"];
}

const order: InfrastructureSurface[] = ["grass","dirt","gravel","asphalt","paver"];
export function arrivalSurface(asset: PropertyAsset) {
  return asset.kind === "valet" ? "paver" : asset.surface ?? order[asset.tier-1] ?? "gravel";
}
