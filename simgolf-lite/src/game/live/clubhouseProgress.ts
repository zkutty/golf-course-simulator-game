const clamp = (value: number) => Math.max(0, Math.min(1, value));

/** Cubic position with velocities in progress per game minute. */
function stride(time: number, duration: number, from: number, to: number, startSpeed: number, endSpeed: number): number {
  const t = clamp(time / duration), t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * from + (t3 - 2 * t2 + t) * duration * startSpeed
    + (-2 * t3 + 3 * t2) * to + (t3 - t2) * duration * endSpeed;
}

/** Display-only progress from the shared release to this member's real arrival.
 * Partners share a stride into the final third, then smoothly spread out for
 * their existing arrival times. The final approach starts before lanes close
 * at the gate; short walks therefore get a shorter shared stretch.
 */
export function clubhouseProgress(walking: number, duration: number, durations: number[], length: number, stop: number): number {
  if (!Number.isFinite(walking)) return walking === Infinity ? 1 : 0;
  if (!(duration > 0) || !Number.isFinite(duration)) return 0;
  const individual = clamp(walking / duration);
  if (individual === 0 || individual === 1) return individual;
  const peers = durations.filter(value => value > 0 && Number.isFinite(value));
  if (peers.length < 2 || !(length > 0) || !Number.isFinite(length)) return individual;
  const first = Math.min(duration, ...peers), last = Math.max(duration, ...peers);
  const remaining = length * (1 - clamp(stop));
  // Reserve enough route for a longitudinal gap before lateral lanes taper.
  const together = Math.min(.74, Math.max(0, 1 - 1.8 / remaining));
  if (together === 0) return individual;
  const split = first * together;
  // All members use this same tangent. Limiting it by the longest approach
  // keeps every cubic monotonic, including markedly mismatched arrival times.
  const sharedSpeed = Math.min(1 / first, (peers.length === 2 ? 2.5 : 1.8) * (1 - together) / (last - split));
  // Let each walker retain some of their own pace. This puts the first
  // finisher a half step ahead and keeps partners from marching in unison.
  const personal = Math.min(.16, .7 / Math.max(.001, remaining * (1 - first / last)));
  // Ease that lead away before the arrival schedules take over.
  const taper = clamp((walking - split) / (first - split));
  const weight = personal * (1 - taper * taper * (3 - 2 * taper));
  const blend = (shared: number) => clamp(shared + (individual - shared) * weight);
  if (walking <= split) return blend(stride(walking, split, 0, together, 1 / first, sharedSpeed));
  const approach = duration - split;
  const endSpeed = Math.min(1 / duration, 1.4 * (1 - together) / approach);
  return blend(stride(walking - split, approach, together, 1, sharedSpeed, endSpeed));
}
