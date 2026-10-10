/**
 * All accounts: what Vertsai knows about the trader, not every account poured into one bucket.
 *
 * Three sources, each already computed and judged by the same directive:
 *
 *   trader-wide     the trader's trading as a whole (every account's trades together), where the
 *                   question can be answered without adding up money that does not belong
 *                   together: with different capital kinds or currencies, comparisons fall back to
 *                   win rate, and checks that add days' money together do not run
 *   one account     each account's own published findings, exactly as that account's view shows
 *                   them: same figures, same currency, same words
 *   across accounts the same question with the same answer, found separately in two or more
 *                   accounts, each on its own measure; shown side by side, never added together
 *
 * Then one finding per question:
 *
 *   several accounts agree           the cross-account finding stands for all of them
 *   accounts disagree                no trader-wide version (it would hide the disagreement);
 *                                    each account's own finding can stand, labelled
 *   one account and trader-wide      the account's own, labelled: the pattern is that account's,
 *                                    and pooling only carried it into the whole (a Friday edge
 *                                    planted in one account shows up across all trading too)
 *   trader-wide only                 the trader-wide one, if it is about the trader: not when most
 *                                    of the trades it rests on come from one account
 *                                    (TRADER_VIEW.maxAccountShare). "Across your trading" may be
 *                                    rare; it must never mean "mostly one account".
 *
 * and the usual selection (lib/insights/orchestrator select): ranked, overlap removed, at most two
 * per family, at most TRADER_VIEW.maxPerAccount from any one account, at most six in all.
 *
 * Pure, like the orchestrator. Nothing here calls a model or reads a record.
 */

import { TRADER_VIEW } from "./directive.ts";
import type { InsightDataset } from "./dataset.ts";
import type { Detected } from "./detectors/shared.ts";
import { investigate, rejectInto, select, stamp, type Accepted, type Investigated, type Rejections, type RunOptions } from "./orchestrator.ts";
import type { AccountRow, InsightCandidate, InsightsReport, Investigation, Polarity } from "./types.ts";

export interface AccountRun {
  accountId: string;
  investigated: Investigated;
  /** That account's own published report (lib/insights/orchestrator publish of `investigated`). */
  report: InsightsReport;
}

/** "detector:subject", the question a finding answers, whichever way the answer went. */
export const questionOf = (key: string) => key.slice(0, key.lastIndexOf(":"));

const comparable = (item: Accepted) => {
  const { statistics, evidence } = item.detected.candidate;
  return (statistics.metric === "win-rate" || statistics.metric === "average-result") && evidence.baseline !== null;
};

/* ───────────────────────────────────────────────────────── across accounts ───── */

/** "the trade right after a loss did clearly worse than the other trades", for any comparison. */
function comparisonPhrase(c: InsightCandidate, polarity: Polarity): string {
  const way = polarity === "strength" ? "better" : "worse";
  const subject = c.evidence.subject.label;
  const baseline = c.evidence.baseline?.label.toLowerCase() ?? "the rest";
  switch (c.detector) {
    case "shift.recent":
      return `recent trades did clearly ${way} than the trades before them`;
    case "behaviour.after-loss":
      return `the trade right after a loss did clearly ${way} than the other trades`;
    case "behaviour.session-depth":
      return `trades after the third of a day did clearly ${way} than the first three`;
    case "setup.edge":
      return `trades with ${subject} did clearly ${way} than the other trades`;
    case "timing.hour":
      return `trades ${subject.charAt(0).toLowerCase()}${subject.slice(1)} did clearly ${way} than trades at other hours`;
    case "instrument.direction":
      return `longs did clearly ${way} than shorts`;
    case "consistency.after-red-day":
      return `the day after a red day went clearly ${way} than other days`;
    default:
      return `${subject} did clearly ${way} than ${baseline}`;
  }
}

/** One finding standing for the same pattern found separately in `parts`, one per account. */
function acrossAccounts(parts: readonly Accepted[], of: number): Accepted {
  const ordered = [...parts].sort((a, b) => b.importance - a.importance || a.id.localeCompare(b.id));
  const lead = ordered[0]!;
  const c = lead.detected.candidate;
  const sum = (pick: (item: Accepted) => number) => ordered.reduce((n, item) => n + pick(item), 0);
  const accountIds = ordered.map((p) => (p.origin.kind === "account" ? p.origin.accountId : ""));
  const rows: AccountRow[] = ordered.map((p) => {
    const { evidence, statistics } = p.detected.candidate;
    const money = statistics.metric === "average-result" && p.basis !== null;
    return {
      accountId: p.origin.kind === "account" ? p.origin.accountId : "",
      metric: money ? "average-result" : "win-rate",
      currency: money ? p.basis!.currency : null,
      subject: (money ? evidence.subject.avgMinor : evidence.subject.winRate) ?? 0,
      baseline: (money ? evidence.baseline!.avgMinor : evidence.baseline!.winRate) ?? 0,
      subjectTrades: evidence.subject.trades,
      baselineTrades: evidence.baseline!.trades,
    };
  });
  const days = ordered
    .flatMap((p) => p.detected.candidate.references.days)
    .sort((a, b) => b.tradingDay.localeCompare(a.tradingDay) || a.accountId.localeCompare(b.accountId))
    .slice(0, 5);
  const n = ordered.length;
  /* Counts only: results from different accounts are never added together. */
  const counted = (side: "subject" | "baseline") => {
    const group = (p: Accepted) => p.detected.candidate.evidence[side]!;
    return { label: group(lead).label, trades: sum((p) => group(p).trades), wins: sum((p) => group(p).wins), losses: sum((p) => group(p).losses), winRate: null, netMinor: null, avgMinor: null };
  };
  const candidate: InsightCandidate = {
    ...c,
    observation: `Seen separately in ${n} of the ${of} accounts where Vertsai could check this. In each one, ${comparisonPhrase(c, c.polarity)} in that account.`,
    whyItMatters: `${c.whyItMatters} It shows up in more than one of your accounts, not just one.`,
    evidence: {
      subject: counted("subject"),
      baseline: counted("baseline"),
      facts: [{ label: "Accounts showing it", value: `${n} of ${of}` }],
    },
    sample: { trades: sum((p) => p.detected.candidate.sample.trades), baselineTrades: sum((p) => p.detected.candidate.sample.baselineTrades), days: sum((p) => p.detected.candidate.sample.days) },
    comparison: c.comparison ? { label: c.comparison.label, dates: null } : null,
    statistics: {
      metric: rows.every((r) => r.metric === "average-result") ? "average-result" : "win-rate",
      effect: c.statistics.effect,
      /* The weakest account's evidence is what the whole claim can rest on. */
      p: Math.max(...ordered.map((p) => p.detected.candidate.statistics.p ?? 1)),
      tests: sum((p) => p.detected.candidate.statistics.tests),
      robust: ordered.every((p) => p.detected.candidate.statistics.robust),
    },
    effectScore: Math.max(...ordered.map((p) => p.detected.candidate.effectScore)),
    dateScope: {
      from: ordered.reduce((m, p) => (p.detected.candidate.dateScope.from < m ? p.detected.candidate.dateScope.from : m), c.dateScope.from),
      to: ordered.reduce((m, p) => (p.detected.candidate.dateScope.to > m ? p.detected.candidate.dateScope.to : m), c.dateScope.to),
    },
    references: { tradeIds: ordered.flatMap((p) => p.detected.candidate.references.tradeIds).slice(0, 12), days },
    visual: { kind: "accounts", rows },
  };
  const members = new Set<string>();
  for (const p of ordered) for (const id of p.detected.members) members.add(id);
  const detected: Detected = { candidate, members };
  return {
    id: `${c.key}@accounts`,
    detected,
    confidence: ordered.every((p) => p.confidence === "strong") ? "strong" : "moderate",
    importance: Math.min(100, Math.round(Math.max(...ordered.map((p) => p.importance)) * (1 + TRADER_VIEW.breadthBonus * (n - 1)))),
    origin: { kind: "accounts", accountIds, of },
    basis: null,
  };
}

/* ─────────────────────────────────────────────────────────────── the view ───── */

/** Which checks ran anywhere in All accounts, and for those that ran nowhere, the most useful reason. */
function mergedInvestigations(sources: readonly Investigation[][]): Investigation[] {
  const order: string[] = [];
  const byDetector = new Map<string, Investigation[]>();
  for (const list of sources) {
    for (const inv of list) {
      if (!byDetector.has(inv.detector)) order.push(inv.detector);
      byDetector.set(inv.detector, [...(byDetector.get(inv.detector) ?? []), inv]);
    }
  }
  return order.map((detector) => {
    const runs = byDetector.get(detector)!;
    const candidates = runs.reduce((n, r) => n + r.candidates, 0);
    if (runs.some((r) => r.ran)) return { detector, family: runs[0]!.family, ran: true, candidates };
    /* "Needs more trading days" and "a result is missing" say what to do; "the money cannot be combined" only says what not to. */
    const why = runs.find((r) => r.need === "history") ?? runs.find((r) => r.need === "financial") ?? runs[0]!;
    return { detector, family: why.family, ran: false, ...(why.skipped ? { skipped: why.skipped } : {}), ...(why.need ? { need: why.need } : {}), candidates };
  });
}

/**
 * The All accounts report. `pooled` is every account's closed trades together (bounded as one
 * account's would be); `accounts` are the same accounts investigated one at a time, each with its
 * own published report.
 */
export function runTraderInsights(pooled: InsightDataset, accounts: readonly AccountRun[], options: RunOptions): InsightsReport {
  const whole = investigate(pooled, options, { kind: "trader" });
  if (!whole.investigated) return whole.report;

  /* With one account trading, the whole is that account: its own findings say it, under its own name. */
  const trading = accounts.filter((a) => a.report.coverage.trades > 0);
  const several = trading.length >= TRADER_VIEW.minAccountsForPattern;
  const rejected: Rejections = several ? { ...whole.report.rejected } : {};
  const reject = rejectInto(rejected);
  const traderWide = several ? whole.accepted : [];

  /* Every account's judged candidates, by question: what agreeing, and disagreeing, is measured on. */
  const answers = new Map<string, Map<Polarity, Accepted[]>>();
  for (const run of accounts) {
    for (const item of run.investigated.accepted) {
      const question = questionOf(item.detected.candidate.key);
      const byPolarity = answers.get(question) ?? new Map<Polarity, Accepted[]>();
      byPolarity.set(item.detected.candidate.polarity, [...(byPolarity.get(item.detected.candidate.polarity) ?? []), item]);
      answers.set(question, byPolarity);
    }
  }
  const disputed = new Set([...answers].filter(([, byPolarity]) => byPolarity.size > 1).map(([question]) => question));

  const across: Accepted[] = [];
  const acrossKeys = new Set<string>();
  for (const [, byPolarity] of answers) {
    for (const parts of byPolarity.values()) {
      if (parts.length < TRADER_VIEW.minAccountsForPattern || !parts.every(comparable)) continue;
      const detector = parts[0]!.detected.candidate.detector;
      const of = accounts.filter((a) => a.investigated.report.investigations.some((i) => i.detector === detector && i.ran)).length;
      across.push(acrossAccounts(parts, of));
      acrossKeys.add(parts[0]!.detected.candidate.key);
    }
  }
  const acrossQuestions = new Set([...acrossKeys].map(questionOf));

  /* Each account's own published findings, as that account shows them. */
  const own: Accepted[] = accounts.flatMap((run) => {
    const published = new Set(run.report.insights.map((i) => i.id));
    return run.investigated.accepted
      .filter((item) => published.has(item.id))
      .map((item) => ({ ...item, id: `${item.detected.candidate.key}@${run.accountId}`, importance: several ? Math.round(item.importance * TRADER_VIEW.accountWeight) : item.importance }));
  });
  const ownKeys = new Set(own.map((item) => item.detected.candidate.key));

  /* The largest share of a finding's trades that any one account holds. */
  const accountOf = new Map(pooled.trades.map((t) => [t.id, t.accountId]));
  const largestShare = (members: ReadonlySet<string>) => {
    const counts = new Map<string, number>();
    for (const id of members) {
      const account = accountOf.get(id);
      if (account) counts.set(account, (counts.get(account) ?? 0) + 1);
    }
    return Math.max(0, ...counts.values()) / Math.max(1, members.size);
  };

  const candidates: Accepted[] = [...across];
  for (const item of traderWide) {
    const question = questionOf(item.detected.candidate.key);
    /* Said better elsewhere: by the accounts that agree, by accounts that disagree, or by the one account it belongs to. */
    if (acrossQuestions.has(question) || disputed.has(question) || ownKeys.has(item.detected.candidate.key)) {
      reject("represented");
      continue;
    }
    /* Driven by one account: not a claim about the trader, and not that account's finding either. */
    if (largestShare(item.detected.members) > TRADER_VIEW.maxAccountShare) {
      reject("one-account");
      continue;
    }
    candidates.push(item);
  }
  for (const item of own) {
    if (acrossKeys.has(item.detected.candidate.key)) {
      reject("represented");
      continue;
    }
    candidates.push(item);
  }

  const picked = select(candidates, reject, several ? { perAccount: TRADER_VIEW.maxPerAccount } : {});
  const insights = stamp(picked, whole.report.generatedAt, options.previouslySeen);
  const investigations = mergedInvestigations([...(several ? [whole.report.investigations] : []), ...accounts.map((a) => a.investigated.report.investigations)]);
  /* Which accounts' checks waited for results: said by name on the page, never folded into "checked". */
  const missingResults = accounts
    .map((a) => ({ accountId: a.accountId, trades: a.report.coverage.financialOutcomes?.unknownIndividualOutcomes ?? 0 }))
    .filter((m) => m.trades > 0);
  const coverage = missingResults.length ? { ...whole.report.coverage, missingResults } : whole.report.coverage;
  return { ...whole.report, coverage, status: insights.length ? "ready" : "no-findings", investigations, rejected, insights };
}
