import type { LandTheme } from "../../src/game/models/types";
import { drawFlowerBed, type BedArt } from "../../src/game/render/flowerBedArt";

const stages = {
  parkland: {
    flower_bed: ["parkland-perennial-bed", "green", "bloom", "spent", "spent"],
    planter: null,
  },
  links: {
    flower_bed: ["links-heather-bed", "green", "green", "green", "spent"],
    planter: ["links-coastal-planter", "green", "green", "green", "spent"],
  },
  desert: {
    flower_bed: ["desert-xeric-bed", "green", "green", "green", "green"],
    planter: ["desert-succulent-planter", "green", "green", "green", "green"],
  },
} satisfies Record<LandTheme, Record<"flower_bed" | "planter", readonly [BedArt["plant"], ...BedArt["stage"][]] | null>>;

// Canvas command streams from approved 235d8568 artwork. The receipts pin the
// art independently of rasterization differences between Chromium platforms.
const approved = {
  "parkland-perennial-bed/green": "a10897472bfc622c0b287810090fd2b9e8bd3e51b3d5f4c5a694b83fafb0a000",
  "parkland-perennial-bed/bloom": "ce2a566256888a3f8022470a58f483aac62f6516b17cd577b066b064f165ea39",
  "parkland-perennial-bed/spent": "f78526835be38e9ea98feb6c92a5bc57b98d07566cc0bf47bb1f03c6fc8889ef",
  "links-heather-bed/green": "89bb217f48250f153748918d68866fcefbea18262f9d1425142c0af7593c8ff4",
  "links-heather-bed/spent": "703312f660e23c0fed016d9e233f0a415bd90af7f917c33b4bc6f5b41b918fc6",
  "links-coastal-planter/green": "a80d07b499d4895040ad9dc82762a1095cce1a4dfc07e82b15f0bb29d5c68c20",
  "links-coastal-planter/spent": "c1a817ebbf370a65a8fd35a72533cb897174aa35c663c097e960ed92d637ecb5",
  "desert-xeric-bed/green": "664bcc28a5f5f6237b7795f127e0dfe08c5ee7fa26b79a315afb50b4f7b537b2",
  "desert-succulent-planter/green": "44b8e558447b44951693dc7dac77c6b3827bd610e3470c149086cc8b06dfc9b4",
};
const sources = new Map<string, HTMLCanvasElement>();
const verified = new WeakMap<HTMLCanvasElement, string>();

async function plantingSource(art: BedArt, key: keyof typeof approved) {
  const cached = sources.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 96;
  const context = canvas.getContext("2d")!;
  context.scale(2, 2);
  const commands: unknown[][] = [];
  const capture = new Proxy(context, {
    get(target, property) {
      const method = Reflect.get(target, property, target);
      if (typeof method !== "function") return method;
      return (...args: unknown[]) => {
        commands.push([property, ...args]);
        return Reflect.apply(method, target, args);
      };
    },
    set(target, property, value) {
      commands.push([property, value]);
      return Reflect.set(target, property, value, target);
    },
  });
  drawFlowerBed(capture, art);
  const bytes = new TextEncoder().encode(JSON.stringify(commands));
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    byte => byte.toString(16).padStart(2, "0")).join("");
  if (digest !== approved[key]) throw new Error(`${key}: changed procedural artwork ${digest}`);
  sources.set(key, canvas);
  return canvas;
}

export async function verifyPlantingArt(theme: LandTheme, kind: "flower_bed" | "planter", season: number, resource: unknown) {
  const plant = stages[theme][kind];
  if (!plant) return null;
  const art: BedArt = { plant: plant[0], stage: plant[season + 1] as BedArt["stage"] };
  const key = `${art.plant}/${art.stage}` as keyof typeof approved;
  const source = await plantingSource(art, key);
  if (!(resource instanceof HTMLCanvasElement) || resource.width !== source.width || resource.height !== source.height) {
    throw new Error(`${key}: missing procedural texture source`);
  }
  if (verified.get(resource) !== key) {
    const expected = source.getContext("2d")!.getImageData(0, 0, source.width, source.height).data;
    const actual = resource.getContext("2d")!.getImageData(0, 0, resource.width, resource.height).data;
    if (expected.some((byte, index) => byte !== actual[index])) throw new Error(`${key}: procedural texture pixels differ`);
    verified.set(resource, key);
  }
  return { key, source };
}
