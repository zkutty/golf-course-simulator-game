import type { Point } from "../../game/models/types";

export type FlagCanvasAnchor = Point & { tee?: Point };

export interface CanvasCameraTransform {
  x: number;
  y: number;
  pivotX: number;
  pivotY: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
}

/** Includes the rigid screen rotation used between cardinal reprojections. */
export function projectCanvasAnchor(point: Point, camera: CanvasCameraTransform): Point {
  const x = (point.x - camera.pivotX) * camera.scaleX;
  const y = (point.y - camera.pivotY) * camera.scaleY;
  const cos = Math.cos(camera.rotation), sin = Math.sin(camera.rotation);
  return { x: camera.x + x * cos - y * sin, y: camera.y + x * sin + y * cos };
}

/** Avoid both projection work and React updates while the camera is idle. */
export function createFlagAnchorReporter(notify: (anchor: FlagCanvasAnchor | null) => void) {
  let previousSignature: readonly number[] | undefined;
  let previous: FlagCanvasAnchor | null | undefined;
  return (signature: readonly number[], project: () => FlagCanvasAnchor | null) => {
    if (previousSignature?.length === signature.length
      && signature.every((value, index) => Object.is(value, previousSignature![index]))) return;
    previousSignature = signature;
    const next = project();
    if (previous !== undefined && (next === null ? previous === null : previous !== null
      && next.x === previous.x && next.y === previous.y
      && next.tee?.x === previous.tee?.x && next.tee?.y === previous.tee?.y)) return;
    previous = next;
    notify(next);
  };
}
