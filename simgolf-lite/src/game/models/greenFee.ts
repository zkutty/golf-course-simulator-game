/** Public walk-up prices are whole dollars. Complimentary rounds are supported. */
export const GREEN_FEE_MAX = 500;

export function normalizeGreenFee(value: number, fallback = 0): number {
  return Math.max(0, Math.min(GREEN_FEE_MAX, Math.round(Number.isFinite(value) ? value : fallback)));
}
