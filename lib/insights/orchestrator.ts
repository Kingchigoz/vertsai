/**
 * The Insights orchestrator: decides which investigations a trader's data supports, runs the
 * deterministic detectors, judges every candidate against the directive, removes findings that
 * say the same thing twice, ranks what is left, and publishes only the strongest few.
 *
 * Pure: the caller reads the records (lib/insights/store) and hands them in as a dataset. Nothing
 * here calls a language model. The model only ever sees what this publishes, and only to word it
 * (lib/insights/interpret).
 *
 *   1. depth      no trades → "no-trades"; too few closed trades → "insufficient-history"
 *   2. plan       each detector says whether this data can answer its question, and if not, why; a
 *                 check that measures results does not run where any analysed trade's result is
 *                 unknown (it is not run on the rest as if they were all); others still run
 *   3. detect     the applicable detectors run and return candidates with their evidence
 *   4. judge      the directive accepts or rejects each one (sample, significance, effect, outliers)
 *   5. select     ranked by importance; overlapping findings, a third from one family, or past the
 *                 cap are set aside; a strength is kept in the set whenever one qualified
 *   6. stamp      ids, timestamps, when each was first seen, and its future Development proposal
 *
 * Steps 1 to 4 (investigate) and 5 to 6 (select, stamp) are exported separately: one account's
 * report runs them all at once (runInsights), and All accounts (lib/insights/trader) investigates
 * several datasets and selects across all of them.
 */

import { DIRECTIVE, INSIGHTS_ENGINE_VERSION, importance, judge } from "./directive.ts";
import type { InsightDataset } from "./dataset.ts";
import { DETECTORS } from "./detectors/index.ts";
import { NEEDS_MONEY, NEEDS_FINANCIAL_OUTCOMES, contextFor, distinctDays, recordContextFor, type Detected, type Detector } from "./detectors/shared.ts";
import type { Confidence, Insight, InsightOrigin, InsightScope, InsightsReport, Investigation, MoneyBasis, RejectionReason } from "./types.ts";

export interface RunOptions {
  scope: InsightScope;
  datasetVersion: string;
  now: Date;
  /** firstSeenAt by insight id, from the previous report for this scope. */
  previouslySeen?: Readonly<Record<string, string>>;
  detectors?: readonly Detector[];
}

/** A candidate the directive accepted: what it rests on, how strongly, and where it was found. */
export interface Accepted {
  id: string;
  detected: Detected;
  confidence: Confidence;
  importance: number;
  origin: InsightOrigin;
  basis: MoneyBasis | null;
}

export type Rejections = Partial<Record<RejectionReason, number>>;

export interface Investigated {
  /** The report so far: final when the history is too short to investigate. */
  report: InsightsReport;
  /** Whether the detectors ran (enough history). */
  investigated: boolean;
  accepted: Accepted[];
}

function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let shared = 0;
  for (const id of a) if (b.has(id)) shared += 1;
  const union = a.size + b.size - shared;
  return union === 0 ? 0 : shared / union;
}

export const rejectInto = (rejected: Rejections) => (reason: RejectionReason, n = 1) => {
  if (n > 0) rejected[reason] = (rejected[reason] ?? 0) + n;
};

/** Steps 1 to 4: depth, plan, detect and judge, on one dataset. Every accepted candidate carries `origin`. */
export function investigate(dataset: InsightDataset, options: RunOptions, origin: InsightOrigin): Investigated {
  const generatedAt = options.now.toISOString();
  /* For checks that measure results: null unless every analysed trade's result is known. */
  const ctx = contextFor(dataset);
  /* For checks that read only the trade records: every analysed trade. Null only with none. */
  const records = recordContextFor(dataset);
  const trades = dataset.trades;
  const base: InsightsReport = {
    engineVersion: INSIGHTS_ENGINE_VERSION,
    datasetVersion: options.datasetVersion,
    scope: options.scope,
    status: "no-trades",
    generatedAt,
    asOf: trades.length ? trades.reduce((latest, t) => t.tradingDay > latest ? t.tradingDay : latest, trades[0]!.tradingDay) : null,
    coverage: {
      trades: trades.length,
      truncated: dataset.truncated,
      accounts: dataset.accountCount,
      days: distinctDays(trades),
      from: trades.length ? trades.reduce((m, t) => (t.tradingDay < m ? t.tradingDay : m), trades[0]!.tradingDay) : null,
      to: trades.length ? trades.reduce((latest, t) => t.tradingDay > latest ? t.tradingDay : latest, trades[0]!.tradingDay) : null,
      ...(dataset.financialOutcomes ? {financialOutcomes: dataset.financialOutcomes} : {}),
      money: dataset.money,
      openTrades: dataset.openTrades,
    },
    tradesNeeded: Math.max(0, DIRECTIVE.minTradesForInsights - trades.length),
    investigations: [],
    rejected: {},
    insights: [],
  };
  if (!records) return { report: base, investigated: false, accepted: [] };
  if (trades.length < DIRECTIVE.minTradesForInsights) return { report: { ...base, status: "insufficient-history" }, investigated: false, accepted: [] };

  const rejected: Rejections = {};
  const reject = rejectInto(rejected);
  const investigations: Investigation[] = [];
  const accepted: Accepted[] = [];
  for (const detector of options.detectors ?? DETECTORS) {
    let skipped: string | null;
    let found: Detected[] = [];
    if (detector.requires === "result") {
      if (!ctx) {
        investigations.push({ detector: detector.id, family: detector.family, ran: false, skipped: NEEDS_FINANCIAL_OUTCOMES, need: "financial", candidates: 0 });
        continue;
      }
      skipped = detector.applicable(ctx);
      if (!skipped) found = detector.detect(ctx);
    } else {
      skipped = detector.applicable(records);
      if (!skipped) found = detector.detect(records);
    }
    if (skipped) {
      investigations.push({ detector: detector.id, family: detector.family, ran: false, skipped, need: skipped === NEEDS_MONEY ? "money" : "history", candidates: 0 });
      continue;
    }
    investigations.push({ detector: detector.id, family: detector.family, ran: true, candidates: found.length });
    for (const detected of found) {
      const verdict = judge(detected.candidate);
      if (!verdict.ok) {
        reject(verdict.reason);
        continue;
      }
      accepted.push({ id: detected.candidate.key, detected, confidence: verdict.confidence, importance: importance(detected.candidate, verdict.confidence), origin, basis: dataset.money });
    }
  }
  return { report: { ...base, investigations, rejected }, investigated: true, accepted };
}

const accountOf = (item: Accepted) => (item.origin.kind === "account" ? item.origin.accountId : null);

/** Where a finding came from, as one key: its account, or the trader, or several accounts. */
const sourceOf = (item: Accepted) => (item.origin.kind === "account" ? item.origin.accountId : item.origin.kind);

/**
 * The order findings are considered in: most important first. Among equally important ones, the
 * one from a source with fewer findings already ahead of it goes first, so one account's equally
 * strong findings never crowd out another's just by the order they were found in. Diversity
 * only ever breaks a tie; it never lifts a weaker finding above a stronger one.
 */
export function rank(accepted: readonly Accepted[]): Accepted[] {
  const rest = [...accepted].sort((a, b) => b.importance - a.importance || a.id.localeCompare(b.id));
  const ordered: Accepted[] = [];
  const ahead = new Map<string, number>();
  while (rest.length) {
    const top = rest[0]!.importance;
    let best = 0;
    for (let i = 1; i < rest.length && rest[i]!.importance === top; i += 1) {
      if ((ahead.get(sourceOf(rest[i]!)) ?? 0) < (ahead.get(sourceOf(rest[best]!)) ?? 0)) best = i;
    }
    const [next] = rest.splice(best, 1);
    ordered.push(next!);
    ahead.set(sourceOf(next!), (ahead.get(sourceOf(next!)) ?? 0) + 1);
  }
  return ordered;
}

/**
 * Step 5: the strongest few, most important first. Overlapping findings, a third from one family,
 * (with `perAccount`) more than that many from one account, and anything past the cap are set
 * aside; a strength that qualified replaces the weakest opportunity if none made it.
 */
export function select(accepted: readonly Accepted[], reject: (reason: RejectionReason, n?: number) => void, options: { perAccount?: number } = {}): Accepted[] {
  const ranked = rank(accepted);
  const picked: Accepted[] = [];
  const setAside: Accepted[] = [];
  for (const item of ranked) {
    if (picked.some((p) => jaccard(p.detected.members, item.detected.members) >= DIRECTIVE.overlapJaccard)) {
      reject("overlap");
      continue;
    }
    if (picked.filter((p) => p.detected.candidate.family === item.detected.candidate.family).length >= DIRECTIVE.maxPerFamily) {
      reject("family-limit");
      continue;
    }
    const account = accountOf(item);
    if (options.perAccount !== undefined && account && picked.filter((p) => accountOf(p) === account).length >= options.perAccount) {
      reject("account-limit");
      continue;
    }
    if (picked.length >= DIRECTIVE.maxPublished) {
      setAside.push(item);
      continue;
    }
    picked.push(item);
  }
  /* Strengths are part of the truth: if one qualified but did not fit, it replaces the weakest opportunity. */
  const strength = setAside.find((s) => s.detected.candidate.polarity === "strength");
  if (strength && !picked.some((p) => p.detected.candidate.polarity === "strength")) {
    const weakest = picked.map((p, i) => [p, i] as const).filter(([p]) => p.detected.candidate.polarity === "opportunity").at(-1);
    if (weakest) {
      picked.splice(weakest[1], 1, strength);
      setAside.splice(setAside.indexOf(strength), 1, weakest[0]);
      picked.splice(0, picked.length, ...rank(picked));
    }
  }
  reject("capacity", setAside.length);
  return picked;
}

/** Step 6: what gets published. */
export function stamp(picked: readonly Accepted[], generatedAt: string, previouslySeen: Readonly<Record<string, string>> = {}): Insight[] {
  return picked.map(({ id, detected: { candidate }, confidence, importance: score, origin, basis }) => ({
    ...candidate,
    id,
    confidence,
    importance: score,
    generatedAt,
    firstSeenAt: previouslySeen[id] ?? generatedAt,
    workOn: { kind: "development-focus", status: "not-available", insightKey: candidate.key, family: candidate.family, focus: candidate.focus, measure: candidate.statistics.metric },
    origin,
    basis,
  }));
}

/** One dataset's report, start to finish: one account's view, or (in tests) any single dataset. */
export function runInsights(dataset: InsightDataset, options: RunOptions): InsightsReport {
  const origin: InsightOrigin = options.scope.kind === "account" ? { kind: "account", accountId: options.scope.accountId } : { kind: "trader" };
  return publish(investigate(dataset, options, origin), options);
}

/** Steps 5 and 6 for one investigated dataset. */
export function publish(investigated: Investigated, options: RunOptions): InsightsReport {
  const { report } = investigated;
  if (!investigated.investigated) return report;
  const rejected: Rejections = { ...report.rejected };
  const insights = stamp(select(investigated.accepted, rejectInto(rejected)), report.generatedAt, options.previouslySeen);
  return { ...report, status: insights.length ? "ready" : "no-findings", rejected, insights };
}
