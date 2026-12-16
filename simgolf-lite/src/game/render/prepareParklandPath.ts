import type { AtlasQuality } from "../../render/atlasManifest";
import type { LandTheme, Terrain } from "../models/types";
import { compactedPathSize } from "./compactedPathMaterial";
import type { VisualHeightfield } from "./landscapeGeometry";
import type { LightingPass } from "./macroLandform";

type Preparation = { kind: "path"; quality: AtlasQuality }
  | { kind: "lighting"; field: VisualHeightfield; tiles: Terrain[]; theme: LandTheme; density: number };

function prepareResource<T>(request: Preparation, read: (data: unknown) => T | undefined): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve) => {
    const worker = new Worker(new URL("./parklandMeadow.worker.ts", import.meta.url), {
      type: "module", name: `coursecraft-parkland-${request.kind}`,
    });
    const timeout = setTimeout(finish, 4000);
    function finish(result?: T): void {
      clearTimeout(timeout);
      worker.terminate();
      resolve(result);
    }
    worker.onmessage = ({ data }) => finish(read(data));
    const fail = (event: Event) => {
      event.preventDefault();
      finish();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    try {
      worker.postMessage(request);
    } catch {
      finish();
    }
  }).catch(() => undefined);
}

// Each quality tier has one immutable standard Parkland texture. Together
// the possible entries consume less than 1.32 MiB of RGBA source data.
const prepared = new Map<AtlasQuality, Uint8ClampedArray<ArrayBuffer>>();
const pending = new Map<AtlasQuality, Promise<void>>();

export function preparedParklandPath(quality: AtlasQuality): Uint8ClampedArray<ArrayBuffer> | undefined {
  return prepared.get(quality);
}

export function prepareParklandPath(quality: AtlasQuality): Promise<void> {
  if (prepared.has(quality) || typeof OffscreenCanvas === "undefined") return Promise.resolve();
  const inProgress = pending.get(quality);
  if (inProgress) return inProgress;
  const work = prepareResource({ kind: "path", quality }, (data) => (
    data instanceof ArrayBuffer && data.byteLength === compactedPathSize(quality) ** 2 * 4
      ? new Uint8ClampedArray(data) : undefined
  )).then((pixels) => {
    if (pixels) prepared.set(quality, pixels);
  }).finally(() => { pending.delete(quality); });
  pending.set(quality, work);
  return work;
}

/** Compute the initial lighting pass while the renderer and atlas load. */
export function prepareParklandLighting(
  field: VisualHeightfield, tiles: Terrain[], theme: LandTheme, density: number,
): Promise<LightingPass | undefined> {
  return prepareResource({ kind: "lighting", field, tiles, theme, density }, (data) => {
    const pass = data as LightingPass | null;
    const raster = pass?.raster;
    if (pass?.theme === theme && pass.style === "parkland-daylight" && pass.density === density
      && pass.vertices?.length === field.vertices.length && pass.shaded?.length === tiles.length
      && raster?.width === field.width * density && raster.height === field.height * density) return pass;
    return undefined;
  });
}
