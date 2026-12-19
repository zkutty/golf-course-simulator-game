import * as PIXI from "pixi.js";
import { DEFAULT_STATE } from "../../src/game/gameState";
import { DECORATION_KINDS, decorationTiles } from "../../src/game/models/decorations";
import type { Course, Decoration, DecorationKind, LandTheme } from "../../src/game/models/types";
import { seasonalVisualState } from "../../src/game/presentation/seasonalVisualState";
import { TILE_W, worldToIso } from "../../src/game/render/iso";
import { createStructuresPropsSceneSystem } from "../../src/ui/renderer/scenes/structuresPropsScene";
import type { RenderSnapshot } from "../../src/ui/renderer/RenderSnapshot";
import { crossingCapture, crossingMask } from "./zk1159-crossing";
import { verifyPlantingArt } from "./zk1159-planting";
import { getPropFrame, loadAtlases } from "../../src/render/atlas";

const params = new URLSearchParams(location.search);
const resolution = Number(params.get("dpr") ?? 1);
const app = new PIXI.Application();
await app.init({ width: 1000, height: 760, resolution, backgroundAlpha: 0, preference: "webgl", autoStart: false });
document.body.appendChild(app.canvas);
const cells = DECORATION_KINDS.map((kind, index) => {
  const cell = new PIXI.Container();
  cell.position.set(125 + index % 4 * 250, 200 + Math.floor(index / 4) * 250);
  const decals = new PIXI.Container(), objects = new PIXI.Container();
  cell.addChild(decals, objects);app.stage.addChild(cell);
  const crossing = kind === "bridge" || kind === "boardwalk" ? crossingCapture() : undefined;
  return { kind, cell, objects, decals, crossing, system: createStructuresPropsSceneSystem(objects, decals, undefined, crossing) };
});
const images = new Map<string, HTMLCanvasElement>();

// Approved billboard anchors and shadow centers in logical pixels below the
// projected tile center. Named planting scales can vary with the season.
const billboardContacts = {
  fence: { sprite: 9, shadow: 2, width: .73 },
  bench: { sprite: 16, shadow: 11, width: .62 },
  tee_sign: { sprite: 9, shadow: 2, width: .56 },
  lamp: { sprite: 5, shadow: 2, width: .48 },
  bin: { sprite: 5, shadow: 2, width: .20 },
  parked_cart: { sprite: 16, shadow: 2, width: 1.05 },
  flower_bed: { sprite: 16, shadow: 2, width: null },
  planter: { sprite: 12, shadow: 2, width: null },
  ornamental_feature: { sprite: 16, shadow: 2, width: null },
} satisfies Record<Exclude<DecorationKind, "bridge" | "boardwalk">, { sprite: number; shadow: number; width: number | null }>;

async function sourceMask(frame: string) {
  if (!images.has(frame)) {
    const image = new Image();image.src = `/src/assets/sprites/${frame}.png`;await image.decode();
    const canvas = document.createElement("canvas");canvas.width = image.width;canvas.height = image.height;
    canvas.getContext("2d")!.drawImage(image, 0, 0);images.set(frame, canvas);
  }
  return images.get(frame)!;
}
function checkAlpha(kind: string, raster: HTMLCanvasElement, mask: HTMLCanvasElement, expected: Uint8ClampedArray) {
  let outsidePixels = 0, opaquePixels = 0;
  const actual = (raster as HTMLCanvasElement).getContext("2d")!.getImageData(0,0,mask.width,mask.height).data;
  for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++) {
    if(actual[(y*mask.width+x)*4+3] < 8)continue;
    opaquePixels++;
    let supported=false;
    // Two device pixels account for GPU/Canvas filter and raster rounding.
    for(let dy=-2;dy<=2&&!supported;dy++)for(let dx=-2;dx<=2&&!supported;dx++){
      const xx=x+dx, yy=y+dy;
      supported=xx>=0&&xx<mask.width&&yy>=0&&yy<mask.height&&expected[(yy*mask.width+xx)*4+3]>0;
    }
    if(!supported)outsidePixels++;
  }
  if(outsidePixels || !opaquePixels)throw new Error(`${kind}: ${outsidePixels} GPU pixels outside independent alpha, ${opaquePixels} opaque`);
  return { outsidePixels, opaquePixels };
}
async function spritePixels(sprite: PIXI.Sprite, objects: PIXI.Container, zoom: number, frame: string, source?: HTMLCanvasElement) {
  const nativeScale = {x:sprite.scale.x,y:sprite.scale.y};
  sprite.scale.set(nativeScale.x * zoom, nativeScale.y * zoom);
  const raster = app.renderer.extract.canvas({target: objects, resolution});
  sprite.scale.set(nativeScale.x, nativeScale.y);
  const mask = document.createElement("canvas");mask.width = raster.width;mask.height = raster.height;
  const context = mask.getContext("2d")!;
  context.imageSmoothingEnabled = sprite.texture.source.style.scaleMode !== "nearest";
  if(sprite.scale.x < 0) {context.translate(mask.width, 0);context.scale(-1, 1);}
  context.drawImage(source ?? await sourceMask(frame), 0, 0, mask.width, mask.height);
  const expected = context.getImageData(0,0,mask.width,mask.height).data;
  return checkAlpha(frame, raster as HTMLCanvasElement, mask, expected);
}

async function legacyPlantingPixels(snapshot: RenderSnapshot, frame: Parameters<typeof getPropFrame>[2], zoom: number) {
  const objects = new PIXI.Container(), decals = new PIXI.Container();
  // Exercise the scene's real atlas fallback when a procedural canvas is unavailable.
  const system = createStructuresPropsSceneSystem(objects, decals, undefined, { createBedTexture: () => null });
  try {
    system.create!(snapshot);
    const [sprite] = objects.children;
    if (!(sprite instanceof PIXI.Sprite) || sprite.texture !== getPropFrame(snapshot.course.theme, snapshot.graphicsQuality, frame)) {
      throw new Error(`${frame}: missing legacy atlas fallback`);
    }
    return await spritePixels(sprite, objects, zoom, frame);
  } finally {
    system.destroy!();
    objects.destroy();
    decals.destroy();
  }
}

let revision = 0;
async function run(theme: LandTheme, quality: "high" | "medium" | "low", seasonIndex: number, rotation: 0 | 90 | 180 | 270, zoom = 1, pixelCheck = false) {
  const courseBase: Course = { ...DEFAULT_STATE.course, theme, buildings: [], obstacles: [], decorations: [] };
  const world = { ...DEFAULT_STATE.world, week: seasonIndex * 8 + 3 };
  const seasonal = seasonalVisualState({ course: courseBase, world, day: 1 });
  const loaded = await loadAtlases(theme, quality, seasonal.climate.calendar.season);
  if (loaded.status !== "activated") throw new Error(`Native atlas activation failed: ${loaded.status}`);
  const records = [];
  for (const {kind, cell, objects, decals, crossing, system} of cells) {
    const previous = [...objects.children, ...decals.children];
    const decoration: Decoration = {kind, x: 8, y: 8, rotation: (rotation / 90) as 0 | 1 | 2 | 3, span: 3, origin: "player"};
    const span = crossing ? decorationTiles(decoration) : [];
    const tiles = crossing ? [...courseBase.tiles] : courseBase.tiles;
    if (crossing) {
      for (const tile of span.slice(1, -1)) tiles[tile.y * courseBase.width + tile.x] = kind === "bridge" ? "water" : "wetland";
      for (const [bank, inward] of [[span[0], span[1]], [span.at(-1)!, span.at(-2)!]]) {
        tiles[bank.y * courseBase.width + bank.x] = "rough";
        const outsideX = 2 * bank.x - inward.x;
        const outsideY = 2 * bank.y - inward.y;
        tiles[outsideY * courseBase.width + outsideX] = "rough";
      }
    }
    const course: Course = { ...courseBase, tiles, decorations: [decoration] };
    const snapshot: RenderSnapshot = {
      course, obstacles: [], effectiveTiles: course.tiles, holes: [], draftTee: null, draftGreen: null, rotation, graphicsQuality: quality,
      seasonalVisualState: seasonal, colorVision: "standard", reducedMotion: true, animationsEnabled: false, showObstacles: true,
      atlasRevision: ++revision, surveyMode: false, worldSeed: 42, surfaceHeightAt: () => 0,
      revisions: {atmosphere:0,surfaceCare:0,structuresProps:revision,playerProCollection:0,naturalProps:0,overlaysDiagnostics:0,estateSurvey:0},
    };
    system.update!(snapshot);
    if(objects.children.length !== 1 || decals.children.length !== 1 || !previous.every(p => p.destroyed && p.parent === null)) throw new Error(`${kind}: native scene ownership failure`);
    if (kind === "bridge" || kind === "boardwalk") {
      const { deck, shadow, commands, digest, approachCommands } = await crossing!.verify(kind, rotation, objects, decals, { tiles: span, theme, quality });
      const bounds = deck.getLocalBounds();
      const cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2;
      objects.position.set(-cx, -cy); decals.position.copyFrom(objects.position);
      cell.scale.set(zoom);
      let pixels, atlasPixels;
      if (pixelCheck) {
        // The packed billboard is still shipped. Preserve its independent
        // PNG comparison alongside the live vector deck proof.
        const texture = getPropFrame(theme, quality, `${theme}_${kind}`);
        if (!texture) throw new Error(kind + ": missing atlas frame");
        const legacy = new PIXI.Container();
        const sprite = legacy.addChild(new PIXI.Sprite(texture));
        sprite.anchor.set(.5, 1);
        sprite.scale.set(5 * .72 * 64 / texture.width);
        try {
          atlasPixels = await spritePixels(sprite, legacy, zoom, `${theme}_${kind}`);
        } finally {
          legacy.destroy({ children: true });
        }
        deck.scale.set(zoom);
        const raster = app.renderer.extract.canvas({ target: objects, resolution }) as HTMLCanvasElement;
        deck.scale.set(1);
        const mask = document.createElement("canvas");
        mask.width = raster.width; mask.height = raster.height;
        const context = mask.getContext("2d")!;
        crossingMask(context, commands, bounds, zoom, resolution);
        pixels = checkAlpha(kind, raster, mask, context.getImageData(0, 0, mask.width, mask.height).data);
      }
      records.push({ kind, anchor: { x: cx, y: cy }, shadow: { x: shadow.x, y: shadow.y }, digest, approachCommands, atlasPixels, ...pixels });
      continue;
    }
    const sprite = objects.children[0] as PIXI.Sprite;
    const shadow = decals.children[0];
    const center = worldToIso(8.5, 8.5, 0, rotation);
    const contact = billboardContacts[kind];
    if (sprite.anchor.x !== .5 || sprite.anchor.y !== 1 || sprite.x !== center.x || sprite.y !== center.y + contact.sprite
      || shadow.x !== center.x + 3 || shadow.y !== center.y + contact.shadow) {
      throw new Error(`${kind}: native ground anchor or shadow failure at ${rotation}°`);
    }
    const contactBounds = shadow.getLocalBounds();
    if (!(contactBounds.minX < 0 && contactBounds.maxX > 0 && contactBounds.minY < 0 && contactBounds.maxY > 0)) {
      throw new Error(`${kind}: shadow has no ink at its ground contact`);
    }
    if (contact.width != null && (Math.abs(sprite.width - contact.width * TILE_W) > 1e-6
      || Math.abs(sprite.height / sprite.width - sprite.texture.height / sprite.texture.width) > 1e-6)) {
      throw new Error(`${kind}: native billboard scale or aspect ratio changed`);
    }
    // Gallery parent translation does not alter authoritative object coordinates.
    objects.position.set(-sprite.x, -sprite.y);decals.position.copyFrom(objects.position);
    cell.scale.set(zoom);
    const frame = `${theme}_${kind}` as const;
    const art = kind === "flower_bed" || kind === "planter"
      ? await verifyPlantingArt(theme, kind, seasonIndex, sprite.texture.source.resource) : null;
    let outsidePixels = 0, opaquePixels = 0, atlasPixels;
    if(pixelCheck) {
      ({ outsidePixels, opaquePixels } = await spritePixels(sprite, objects, zoom, art?.key ?? frame, art?.source));
      if (art && (kind === "flower_bed" || kind === "planter")) {
        atlasPixels = await legacyPlantingPixels(snapshot, `${theme}_${kind}`, zoom);
      }
    }
    records.push({kind,anchor:{x:sprite.x,y:sprite.y},shadow:{x:shadow.x,y:shadow.y},frame:sprite.texture.frame,orig:sprite.texture.orig,trim:sprite.texture.trim,opaquePixels,outsidePixels, artwork: art?.key, atlasPixels});
  }
  app.renderer.render(app.stage);
  document.getElementById("status")!.textContent = `${theme} / ${quality} / ${seasonal.climate.calendar.season} / ${rotation}° / ${zoom}× / DPR ${resolution}`;
  return {theme,quality,season:seasonal.climate.calendar.season,rotation,zoom,resolution,records};
}
const ready = run("parkland", "high", 1, 0);
Object.assign(window, { zk1159Gallery: { run: async (...args: Parameters<typeof run>) => {
  await ready;
  return run(...args);
} } });
