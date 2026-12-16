/// <reference lib="webworker" />

import { buildParklandMeadowPixels } from "./parklandMeadowTurf";

const pixels = buildParklandMeadowPixels();
(self as unknown as DedicatedWorkerGlobalScope).postMessage(pixels, [pixels.buffer]);
