/// <reference lib="webworker" />

import type { AtlasQuality } from "../../render/atlasManifest";
import { compactedPathSize, paintCompactedPath, PARKLAND_PATH_COLOR } from "./compactedPathMaterial";
import { buildMacroLandformRaster, type LightingPass } from "./macroLandform";
import type { VisualHeightfield } from "./landscapeGeometry";
import type { LandTheme, Terrain } from "../models/types";
import { buildParklandMeadowPixels } from "./parklandMeadowTurf";

const worker = self as unknown as DedicatedWorkerGlobalScope;
type Request = { kind: "meadow" } | { kind: "path"; quality: AtlasQuality }
  | { kind: "lighting"; field: VisualHeightfield; tiles: Terrain[]; theme: LandTheme; density: number };
worker.onmessage = ({ data }: MessageEvent<Request>) => {
  if (data.kind === "meadow") {
    const pixels = buildParklandMeadowPixels();
    worker.postMessage(pixels, [pixels.buffer]);
  } else if (data.kind === "lighting") {
    const cache: { previous?: LightingPass } = {};
    buildMacroLandformRaster(data.field, data.tiles, data.theme, data.density, "parkland-daylight", cache);
    const pass = cache.previous!;
    const buffers = [pass.vertices, pass.shaded, pass.grades, pass.counts, pass.raster.shadow, pass.raster.highlight];
    worker.postMessage(pass, buffers.map(buffer => buffer.buffer));
  } else {
    const size = compactedPathSize(data.quality);
    const context = new OffscreenCanvas(size, size).getContext("2d");
    if (!context) {
      worker.postMessage(null);
      return;
    }
    paintCompactedPath(context, PARKLAND_PATH_COLOR, data.quality);
    const pixels = context.getImageData(0, 0, size, size).data.buffer;
    worker.postMessage(pixels, [pixels]);
  }
};
