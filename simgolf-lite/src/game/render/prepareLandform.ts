import type { LightingPass, LightingRequest } from "./macroLandform";

/** Only a change of density on a live stage needs this worker. On failure,
 * the normal synchronous read will generate the requested pass instead. */
export function prepareLandform(input: LightingRequest, signal: AbortSignal): Promise<LightingPass | undefined> {
  if (signal.aborted || typeof Worker === "undefined") return Promise.resolve(undefined);
  return new Promise<LightingPass | undefined>((resolve) => {
    const worker = new Worker(new URL("./macroLandform.worker.ts", import.meta.url), {
      type: "module", name: "coursecraft-landform",
    });
    const cancel = () => finish();
    const timeout = setTimeout(cancel, 650);
    function finish(pass?: LightingPass): void {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      resolve(pass);
    }
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({ data }: MessageEvent<LightingPass>) => finish(data);
    worker.onerror = (event) => { event.preventDefault(); cancel(); };
    worker.onmessageerror = cancel;
    // Clone the mask and vertices. The active lighting still owns its buffers.
    try { worker.postMessage(input); } catch { cancel(); }
  }).catch(() => undefined);
}
