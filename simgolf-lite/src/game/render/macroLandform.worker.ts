/// <reference lib="webworker" />

import { prepareLightingPass, type LightingRequest } from "./macroLandform";

const worker = self as unknown as DedicatedWorkerGlobalScope;
worker.onmessage = ({ data }: MessageEvent<LightingRequest>) => {
  const pass = prepareLightingPass(data);
  worker.postMessage(pass, [
    pass.raster.shadow.buffer, pass.raster.highlight.buffer, pass.grades.buffer, pass.counts.buffer,
  ]);
};
