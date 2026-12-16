import type { AtlasQuality } from "../../render/atlasManifest";
import { compactedPathSize } from "./compactedPathMaterial";

import type { LandTheme, Terrain } from "../models/types";
import type { VisualHeightfield } from "./landscapeGeometry";
import type { LightingPass } from "./macroLandform";

// A quality tier has one immutable standard Parkland texture. Together the
// three possible entries consume less than 1.32 MiB of RGBA source data.
const prepared = new Map<AtlasQuality, Uint8ClampedArray<ArrayBuffer>>();
const pending = new Map<AtlasQuality, Promise<void>>();

export function preparedParklandPath(quality: AtlasQuality): Uint8ClampedArray<ArrayBuffer> | undefined {
  return prepared.get(quality);
}

export function prepareParklandPath(quality: AtlasQuality): Promise<void> {
  if (prepared.has(quality) || typeof OffscreenCanvas === "undefined") return Promise.resolve();
  const inProgress = pending.get(quality);
  if (inProgress) return inProgress;
  const work = new Promise<void>((resolve) => {
    const worker = new Worker(new URL("./parklandMeadow.worker.ts", import.meta.url), {
      type: "module", name: "coursecraft-parkland-path",
    });
    const timeout = setTimeout(release, 4000);
    function release(): void {
      clearTimeout(timeout);
      worker.terminate();
      resolve();
    }
    worker.onmessage = ({ data }) => {
      if (data instanceof ArrayBuffer && data.byteLength === compactedPathSize(quality) ** 2 * 4) {
        prepared.set(quality, new Uint8ClampedArray(data));
      }
      release();
    };
    const fail = (event: Event) => {
      event.preventDefault();
      release();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.postMessage({ kind: "path", quality });
  }).catch(() => {
    // The current platform can still draw the same canvas on demand.
  }).finally(() => { pending.delete(quality); });
  pending.set(quality, work);
  return work;
}

/** Speculatively build the same initial lighting pass while the atlas loads. */
export function prepareParklandLighting(
  field: VisualHeightfield, tiles: Terrain[], theme: LandTheme, density: number,
): Promise<LightingPass | undefined> {
  return new Promise<LightingPass | undefined>((resolve) => {
    const worker = new Worker(new URL("./parklandMeadow.worker.ts", import.meta.url), {
      type: "module", name: "coursecraft-parkland-lighting",
    });
    const release = (pass?: LightingPass) => {
      clearTimeout(timeout);
      worker.terminate();
      resolve(pass);
    };
    const timeout = setTimeout(release, 4000);
    worker.onmessage = ({ data }: MessageEvent<LightingPass>) => release(data);
    const fail = (event: Event) => {
      event.preventDefault();
      release();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.postMessage({ kind: "lighting", field, tiles, theme, density });
  }).catch(() => undefined);
}
