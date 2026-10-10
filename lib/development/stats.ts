/**
 * The one test Development needs: are two rates (how often the focus was followed at the start,
 * and since) different by more than chance would explain? A pooled two-proportion z-test, with
 * the standard normal's tail from erf. Deterministic and dependency-free, so every verdict can be
 * recomputed from the counts alone.
 */

/** erf, Abramowitz and Stegun 7.1.26 (|error| < 1.5e-7). */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return sign * y;
}

/** Two-sided p-value that `a` of `n` and `b` of `m` come from the same rate. 1 when it cannot be tested. */
export function twoProportionP(a: number, n: number, b: number, m: number): number {
  if (n <= 0 || m <= 0) return 1;
  const pooled = (a + b) / (n + m);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n + 1 / m));
  if (se === 0) return 1;
  const z = (a / n - b / m) / se;
  return Math.min(1, Math.max(0, 1 - erf(Math.abs(z) / Math.SQRT2)));
}

export const rate = (followed: number, situations: number): number | null => (situations > 0 ? followed / situations : null);
