import type { IsoCameraSnapshot } from "../game/render/camera";

export function createMinimapViewport() {
  let snapshot: IsoCameraSnapshot | null = null;
  const listeners = new Set<() => void>();

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    publish(next: IsoCameraSnapshot) {
      snapshot = next;
      listeners.forEach((listener) => listener());
    },
  };
}

export type MinimapViewport = ReturnType<typeof createMinimapViewport>;
