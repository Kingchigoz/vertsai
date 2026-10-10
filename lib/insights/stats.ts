/**
 * The arithmetic Insights' detectors share: outcome tallies, and how surprised Vertsai should be
 * that one group of trades differs from the rest.
 *
 * Deterministic and dependency-free, so every figure an Insight states can be recomputed from the
 * trades alone. Nothing here knows what a setup, a weekday or a symbol is; detectors decide what a
 * group means, this decides only whether the difference is likely to be more than noise.
 *
 * ─── Why tests and not thresholds alone ─────────────────────────────────────────────
 *
 * "Tuesdays win 40%, other days 55%" is noise over ten trades and a pattern over two hundred. A
 * fixed gap cannot tell those apart; a significance test can, and its p-value is corrected for how
 * many groups were looked at (Bonferroni), so scanning five weekdays does not get five chances to
 * find one by luck. Effect-size floors still apply on top, so a tiny but certain difference is not
 * presented as something worth the trader's attention.
 */

import { winRate } from "../trading/performance.ts";

/** One trade, as every detector reads it. Money is minor units of the scope's single currency. */
export interface OutcomeTrade {
  id: string;
  netPnlMinor: number;
}

export interface GroupStats {
  trades: number;
  wins: number;
  losses: number;
  /** Wins over decided trades (lib/trading/performance winRate); null when nothing resolved. */
  winRate: number | null;
  netMinor: number;
  /** netMinor / trades, rounded to a whole minor unit; null for an empty group. */
  avgMinor: number | null;
}

export function tally(trades: readonly OutcomeTrade[]): GroupStats {
  let wins = 0;
  let losses = 0;
  let netMinor = 0;
  for (const trade of trades) {
    if (trade.netPnlMinor > 0) wins += 1;
    else if (trade.netPnlMinor < 0) losses += 1;
    netMinor += trade.netPnlMinor;
  }
  return {
    trades: trades.length,
    wins,
    losses,
    winRate: winRate(wins, losses),
    netMinor,
    avgMinor: trades.length ? Math.round(netMinor / trades.length) : null,
  };
}

/* ─────────────────────────────────────────────────────────── distributions ───── */

/** erf, Abramowitz and Stegun 7.1.26 (|error| < 1.5e-7). */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return sign * y;
}

/** Two-sided p-value of a standard normal statistic. */
export function normalTwoSided(z: number): number {
  return Math.min(1, Math.max(0, 1 - erf(Math.abs(z) / Math.SQRT2)));
}

function logGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.000000000190015;
  for (const value of c) ser += value / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

/** Continued fraction for the incomplete beta function (Numerical Recipes betacf). */
function betaContinued(a: number, b: number, x: number): number {
  const tiny = 1e-30;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 200; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 3e-12) break;
  }
  return h;
}

function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (front * betaContinued(a, b, x)) / a : 1 - (front * betaContinued(b, a, 1 - x)) / b;
}

/** Two-sided p-value of Student's t with `df` degrees of freedom. */
export function studentTwoSided(t: number, df: number): number {
  if (!Number.isFinite(t)) return 0;
  if (!(df > 0)) return 1;
  return Math.min(1, Math.max(0, regularizedBeta(df / (df + t * t), df / 2, 0.5)));
}

/* ─────────────────────────────────────────────────────────────── comparisons ───── */

/**
 * Two win rates, as a pooled two-proportion z-test over decided trades (breakevens are in
 * neither). Null when either side has nothing decided, or every trade went the same way.
 */
export function compareWinRates(a: GroupStats, b: GroupStats): { diff: number; p: number } | null {
  const na = a.wins + a.losses;
  const nb = b.wins + b.losses;
  if (na === 0 || nb === 0) return null;
  const pa = a.wins / na;
  const pb = b.wins / nb;
  const pooled = (a.wins + b.wins) / (na + nb);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / na + 1 / nb));
  if (se === 0) return null;
  return { diff: pa - pb, p: normalTwoSided((pa - pb) / se) };
}

function meanVariance(values: readonly number[]): { mean: number; variance: number } {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.length > 1 ? values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1) : 0;
  return { mean, variance };
}

/**
 * Two average results per trade, as Welch's t-test (no equal-variance assumption: a scalping
 * hour and a swing setup rarely share one). Null when either side has fewer than two trades or
 * neither side varies at all.
 */
export function compareMeans(a: readonly number[], b: readonly number[]): { diff: number; p: number } | null {
  if (a.length < 2 || b.length < 2) return null;
  const x = meanVariance(a);
  const y = meanVariance(b);
  const va = x.variance / a.length;
  const vb = y.variance / b.length;
  const se = Math.sqrt(va + vb);
  if (se === 0) return null;
  const df = (va + vb) ** 2 / ((va * va) / (a.length - 1) + (vb * vb) / (b.length - 1));
  return { diff: x.mean - y.mean, p: studentTwoSided((x.mean - y.mean) / se, df) };
}

/**
 * Whether a difference in average result survives without the single largest trade on either
 * side. A pattern that one outsized trade created is not a pattern, however significant the test
 * says it is.
 */
export function robustToOutlier(a: readonly number[], b: readonly number[]): boolean {
  const withoutLargest = (values: readonly number[]) => {
    if (values.length < 3) return [...values];
    let index = 0;
    values.forEach((v, i) => {
      if (Math.abs(v) > Math.abs(values[index]!)) index = i;
    });
    return values.filter((_, i) => i !== index);
  };
  const mean = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / values.length;
  const full = mean(a) - mean(b);
  const trimmed = mean(withoutLargest(a)) - mean(withoutLargest(b));
  return Math.sign(full) === Math.sign(trimmed) && Math.abs(trimmed) >= Math.abs(full) * 0.4;
}

/** A Bonferroni-corrected p-value: `p` after looking at `tests` groups, capped at 1. */
export function corrected(p: number, tests: number): number {
  return Math.min(1, p * Math.max(1, tests));
}

/** Median of whole numbers, for "a typical trade's size" style baselines. */
export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}
