import type { FlagCanvasAnchor } from "./renderer/flagCanvasAnchor";

// Only this small overlay subscribes to camera motion. Moving the map should
// never re-render the game shell, rescore a route or restart the live clock.
export function createFlagPosition() {
  let position: FlagCanvasAnchor | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => position,
    publish(next: FlagCanvasAnchor | null) {
      position = next;
      listeners.forEach(listener => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
