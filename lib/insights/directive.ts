/**
 * The Insights directive: what qualifies as an Insight, as rules Vertsai can check.
 *
 * An Insight is something in the trader's own closed trades that they should know about, and that
 * Vertsai can show the evidence for. To be published, a candidate must be:
 *
 *   evidenced     every figure computed by Vertsai from the trader's records, never by a model
 *   specific      about this trader's trades in this scope, compared against their own baseline
 *   material      a difference large enough to act on, not a metric restated (EFFECT floors)
 *   cautious      enough trades on both sides (MIN_*), and unlikely to be chance after correcting
 *                 for how many groups were looked at (P_*); not created by a single outsized trade
 *   balanced      strengths count as much as weaknesses; weaknesses are framed as opportunities
 *   honest        it says what happened together, never why: no causation, no psychology
 *
 * Prop-firm rules are deliberately absent. Insights works the same for personal, funded,
 * evaluation and any future account type, because it measures how the trader trades, not whether
 * a firm's thresholds were met.
 */

import type { Confidence, InsightCandidate, InsightFamily, RejectionReason } from "./types.ts";

/** Bumped whenever a detector, threshold or template changes what a report would say. */
export const INSIGHTS_ENGINE_VERSION = 8;

export const DIRECTIVE = {
  /** Closed trades a scope needs before any investigation runs. */
  minTradesForInsights: 20,
  /** Closed trades read per report: the most recent ones. Bounded, whatever the history holds. */
  maxTradesAnalysed: 1000,
  /** Trades the examined group needs, and the group it is compared with. */
  minSubjectTrades: 8,
  minBaselineTrades: 8,
  /** Corrected p-values: below strong is "strong evidence", below moderate is publishable. */
  pStrong: 0.01,
  pModerate: 0.05,
  /** A strong label also needs this many trades in the examined group. */
  strongMinTrades: 20,
  /** Smallest win-rate gap worth showing (fraction). */
  minWinRateGap: 0.12,
  /** Smallest average-result gap worth showing, as a share of a typical trade's absolute result. */
  minAverageGapShare: 0.35,
  /** Loss concentration: the share of losing-day losses the worst two days must carry. */
  minLossShare: 0.45,
  minLosingDays: 6,
  /** A streak worth noticing. */
  minStreakDays: 4,
  /** Published at most, and at most this many from one family. */
  maxPublished: 6,
  maxPerFamily: 2,
  /** Two findings sharing at least this much of their trades say the same thing: keep one. */
  overlapJaccard: 0.6,
} as const;

/**
 * All accounts: the trader-level view (lib/insights/trader). It is built from the trader's
 * trading as a whole, each account's own findings, and patterns that hold in several accounts.
 *
 * Its limits live here and in DIRECTIVE above, nowhere else: at most DIRECTIVE.maxPublished
 * findings, DIRECTIVE.maxPerFamily of one kind, TRADER_VIEW.maxPerAccount from one account.
 */
export const TRADER_VIEW = {
  /** Accounts read individually for All accounts: active first, then the most recently created. */
  maxAccounts: 20,
  /** At most this many published findings that belong to any one account. */
  maxPerAccount: 3,
  /** Accounts that must show the same pattern, independently, for it to be "across accounts". */
  minAccountsForPattern: 2,
  /**
   * "Across your trading" must be about the trader, not one account: a whole-trading finding is
   * not published when more than this share of the trades it rests on come from one account.
   */
  maxAccountShare: 2 / 3,
  /** Ranking: each further account showing a pattern adds this much; one account's finding weighs this. */
  breadthBonus: 0.15,
  accountWeight: 0.9,
} as const;

/** How much each family's findings weigh in ranking, all else equal. */
export const FAMILY_WEIGHT: Record<InsightFamily, number> = {
  behaviour: 1,
  "performance-shift": 1,
  consistency: 0.95,
  setup: 0.95,
  timing: 0.9,
  instrument: 0.85,
};

export type Verdict = { ok: true; confidence: Confidence } | { ok: false; reason: RejectionReason };

/**
 * Whether a candidate qualifies, and how strongly. Detectors already apply their own effect
 * floors when building candidates; this re-checks the shared rules so no detector can publish
 * past them.
 */
export function judge(candidate: InsightCandidate): Verdict {
  const { statistics, sample } = candidate;
  if (statistics.metric === "streak") {
    return sample.days >= DIRECTIVE.minStreakDays ? { ok: true, confidence: sample.days >= 6 ? "strong" : "moderate" } : { ok: false, reason: "small-sample" };
  }
  if (statistics.metric === "loss-share") {
    if (sample.days < DIRECTIVE.minLosingDays) return { ok: false, reason: "small-sample" };
    if (statistics.effect < DIRECTIVE.minLossShare) return { ok: false, reason: "small-effect" };
    return { ok: true, confidence: sample.days >= 12 ? "strong" : "moderate" };
  }
  if (sample.trades < DIRECTIVE.minSubjectTrades || sample.baselineTrades < DIRECTIVE.minBaselineTrades) return { ok: false, reason: "small-sample" };
  if (statistics.p === null || statistics.p >= DIRECTIVE.pModerate) return { ok: false, reason: "not-significant" };
  if (statistics.metric === "win-rate" && Math.abs(statistics.effect) < DIRECTIVE.minWinRateGap) return { ok: false, reason: "small-effect" };
  if (candidate.effectScore <= 0) return { ok: false, reason: "small-effect" };
  if (!statistics.robust) return { ok: false, reason: "outlier-driven" };
  const strong = statistics.p < DIRECTIVE.pStrong && sample.trades >= DIRECTIVE.strongMinTrades;
  return { ok: true, confidence: strong ? "strong" : "moderate" };
}

/**
 * Ranking: how much a published finding deserves the trader's attention, 0..100. Confidence,
 * size of the effect, how many trades it rests on, the family, and whether it is about now.
 */
export function importance(candidate: InsightCandidate, confidence: Confidence): number {
  const conf = confidence === "strong" ? 1 : 0.75;
  const effect = 0.5 + 0.5 * Math.min(1, Math.max(0, candidate.effectScore));
  const n = Math.max(2, candidate.sample.trades || candidate.sample.days * 3);
  const sample = Math.min(1, Math.log(n) / Math.log(60));
  const recency = candidate.horizon === "recent" ? 1.1 : 1;
  return Math.min(100, Math.round(100 * conf * effect * sample * recency * FAMILY_WEIGHT[candidate.family]));
}

/**
 * What the language model may and may not do with a finding. Sent with every interpretation
 * request and enforced again on the way back (lib/insights/interpret readInterpretation).
 */
export const INTERPRETATION_RULES: readonly string[] = [
  "Vertsai computed every finding below from the trader's own closed trades. You only word them.",
  "Write no figures at all: never a number, percentage, amount, count or date. The trader sees Vertsai's figures beside your words, and you must never calculate, round, combine or estimate one.",
  "Never change what a finding compares or claims. Describe it in Vertsai's own terms.",
  "Say what happened together, never why. Do not claim one thing causes another, and do not describe the trader's emotions, psychology or state of mind.",
  "No trade signals, price predictions, or instructions to buy, sell, size or hold anything. No financial advice.",
  "A strength is something working; say plainly why it is worth keeping. An opportunity is something that could improve; say plainly why it is worth a look, without blame.",
  "Write for a trader reading quickly: plain, calm, specific to the finding. No hype, no exclamation marks, no em dashes, no markdown.",
];
