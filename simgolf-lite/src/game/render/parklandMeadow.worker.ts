/// <reference lib="webworker" />

import { buildBladeAtlas } from "./parklandBlades";
import { buildGrassInks } from "./parklandGrass";
import type { AtlasQuality } from "../../render/atlasManifest";
import { compactedPathSize, paintCompactedPath, PARKLAND_PATH_COLOR } from "./compactedPathMaterial";
import { buildParklandMeadowPixels } from "./parklandMeadowTurf";

const worker = self as unknown as DedicatedWorkerGlobalScope;
worker.onmessage = ({ data }: MessageEvent<{ kind: "meadow" } | { kind: "path"; quality: AtlasQuality }>) => {
  if (data.kind === "meadow") {
    const pixels = buildParklandMeadowPixels();
    const inks = buildGrassInks();
    const blades = buildBladeAtlas(0);
    worker.postMessage({ pixels, inks, blades }, [pixels.buffer, blades.buffer, ...Object.values(inks).map(ink => ink.buffer)]);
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
