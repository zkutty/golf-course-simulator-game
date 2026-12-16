// Diagnostics can read the active key before the renderer or its assets load.
// Only atlas activation, failure and reset publish changes to this live binding.
export let activeBundleKey: string | null = null;

export function setActiveBundleKey(key: string | null): void {
  activeBundleKey = key;
}

export function activeBiomeBundle(): string | null {
  return activeBundleKey;
}
