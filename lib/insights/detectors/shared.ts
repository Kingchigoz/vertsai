/**
 * What every detector shares: the context it runs in, how one group of trades is measured against
 * the rest, and how the result is written down as a candidate.
 *
 * A detector decides what a group is (a weekday, a setup, the trade after a loss). This file
 * decides how such a group is compared, so every family is held to the same arithmetic and the
 * same honesty: money only where the scope has one money basis, win rates everywhere.
 */

import { money, formatPnl } from "../../trading/money.ts";
import { DIRECTIVE } from "../directive.ts";
import type { InsightDataset, InsightTrade as RecordedTrade, KnownInsightTrade as InsightTrade } from "../dataset.ts";
import { compareMeans, compareWinRates, corrected, median, robustToOutlier, tally, type GroupStats } from "../stats.ts";
import type {
  DateScope,
  DayReference,
  Horizon,
  InsightCandidate,
  InsightFact,
  InsightFamily,
  InsightGroup,
  InsightStatistics,
  InsightVisual,
  MoneyBasis,
  Polarity,
} from "../types.ts";

export interface DetectorContext extends Omit<InsightDataset, "trades"> {
  trades: InsightTrade[];
  /** The latest trading day in the data: "recent" is measured back from here, never from the clock. */
  asOf: string;
  /** Median absolute result of a trade in this scope, in minor units; null without a money basis. */
  typicalAbsMinor: number | null;
}

/** A candidate plus every trade it rests on, which the orchestrator uses to find overlaps. */
export interface Detected {
  candidate: InsightCandidate;
  members: ReadonlySet<string>;
}

/**
 * The same, for a check that never reads a trade's result: only what every closed trade always has
 * (its days, times, symbol, direction, setup). Its trades may include ones whose result is unknown.
 */
export interface RecordContext extends Omit<InsightDataset, "trades"> {
  trades: RecordedTrade[];
  asOf: string;
}

/**
 * What a check's arithmetic needs complete across every trade it reads. "result": each trade's own
 * realized result (every check today: they compare results, or scale by the typical one). "record":
 * nothing beyond the trade record itself. A check whose need is not met does not run; it is never
 * run on the trades that happen to have the data, as if they were all of them.
 */
export type Detector = ResultDetector | RecordDetector;

interface DetectorBase {
  id: string;
  family: InsightFamily;
}

export interface ResultDetector extends DetectorBase {
  requires: "result";
  /** Null when it can run on this data; otherwise why not, in plain words. */
  applicable(ctx: DetectorContext): string | null;
  detect(ctx: DetectorContext): Detected[];
}

export interface RecordDetector extends DetectorBase {
  requires: "record";
  applicable(ctx: RecordContext): string | null;
  detect(ctx: RecordContext): Detected[];
}

/** Why a check that adds money together does not run where the accounts in view hold different money. */
export const NEEDS_MONEY = "accounts in this view hold different kinds of capital or currencies, so their days are not added together";

export const NEEDS_FINANCIAL_OUTCOMES = "some closed trades are still missing a result; they stay counted, and this check does not run on the rest as if they were all";

/**
 * Whether every analysed trade's own result is known. Only the analysed trades: the latest
 * DIRECTIVE.maxTradesAnalysed are the analysis window by design (stated on the page as "your
 * latest"), so history beyond it being unread is not a gap in it.
 */
export function financialInputsComplete(ctx: Pick<InsightDataset, "trades" | "financialOutcomes">): boolean {
  return ctx.financialOutcomes?.status !== "unavailable" && (ctx.financialOutcomes?.unknownIndividualOutcomes ?? 0) === 0 && ctx.trades.every(t => t.netPnlMinor !== null && Number.isSafeInteger(t.netPnlMinor));
}

/** A check that measures results. Guards both public entry points, including direct detector calls. */
export function financialDetector(detector: Omit<ResultDetector, "requires">): ResultDetector {
  return {...detector, requires: "result", applicable(ctx) { return financialInputsComplete(ctx) ? detector.applicable.call(this, ctx) : NEEDS_FINANCIAL_OUTCOMES; }, detect(ctx) { return financialInputsComplete(ctx) ? detector.detect.call(this, ctx) : []; }};
}

export function contextFor(dataset: InsightDataset): DetectorContext | null {
  if (!financialInputsComplete(dataset)) return null;
  const trades: InsightTrade[] = [];
  for (const t of dataset.trades) { if (t.netPnlMinor === null) return null; trades.push({...t, netPnlMinor: t.netPnlMinor}); }
  const last = dataset.trades.at(-1);
  if (!last) return null;
  const asOf = dataset.trades.reduce((latest, t) => (t.tradingDay > latest ? t.tradingDay : latest), last.tradingDay);
  return {
    ...dataset,
    trades,
    asOf,
    typicalAbsMinor: dataset.money ? median(trades.map((t) => Math.abs(t.netPnlMinor))) : null,
  };
}

/** The context for checks that need no results: every analysed trade, known result or not. Null with no trades. */
export function recordContextFor(dataset: InsightDataset): RecordContext | null {
  const last = dataset.trades.at(-1);
  if (!last) return null;
  return { ...dataset, asOf: dataset.trades.reduce((latest, t) => (t.tradingDay > latest ? t.tradingDay : latest), last.tradingDay) };
}

/* ─────────────────────────────────────────────────────────────── formatting ───── */

export const percent = (rate: number | null) => (rate === null ? "no decided trades" : `${Math.round(rate * 100)}%`);
export const amount = (minor: number, basis: MoneyBasis) => formatPnl(money(minor, basis.currency));
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** 0 = Monday, from the civil date itself (Sakamoto), never re-read through a timezone. */
export function weekdayIndex(day: string): number {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const offsets = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const y = month < 3 ? year - 1 : year;
  const sunday = (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + offsets[month - 1]! + date) % 7;
  return (sunday + 6) % 7;
}

/** "Fri 2 Oct", the way the rest of Vertsai names a day. */
export function dayLabel(day: string): string {
  const [, month, date] = day.split("-").map(Number) as [number, number, number];
  return `${WEEKDAYS[weekdayIndex(day)]!.slice(0, 3)} ${date} ${MONTHS[month - 1]}`;
}

export function dateScopeOf(trades: readonly InsightTrade[]): DateScope {
  let from = trades[0]!.tradingDay;
  let to = from;
  for (const t of trades) {
    if (t.tradingDay < from) from = t.tradingDay;
    if (t.tradingDay > to) to = t.tradingDay;
  }
  return { from, to };
}

export function distinctDays(trades: readonly Pick<InsightTrade, "accountId" | "tradingDay">[]): number {
  return new Set(trades.map((t) => `${t.accountId}|${t.tradingDay}`)).size;
}

/** Trades grouped into sessions: one account's trades on one opening day, in the order taken. */
export function sessions(trades: readonly InsightTrade[]): InsightTrade[][] {
  const map = new Map<string, InsightTrade[]>();
  for (const t of trades) {
    const key = `${t.accountId}|${t.openTradingDay}`;
    const list = map.get(key) ?? [];
    list.push(t);
    map.set(key, list);
  }
  return [...map.values()].map((list) => [...list].sort((a, b) => a.openedAt.localeCompare(b.openedAt) || a.id.localeCompare(b.id)));
}

/* ──────────────────────────────────────────────────────────────── measuring ───── */

export interface Measured {
  statistics: InsightStatistics;
  polarity: Polarity;
  effectScore: number;
  subject: GroupStats;
  rest: GroupStats;
}

/**
 * One group against the rest. With a money basis the average result per trade is preferred, as
 * the thing that actually decides a trader's results; win rate is used where there is no money
 * basis, or where it is the clearer difference and the money does not point the other way. When
 * nothing passes, the closest attempt is still returned so the directive can record why it failed.
 */
export function measure(ctx: DetectorContext, subject: readonly InsightTrade[], rest: readonly InsightTrade[], tests: number): Measured | null {
  const s = tally(subject);
  const r = tally(rest);
  const wr = compareWinRates(s, r);
  const wrPasses = wr !== null && Math.abs(wr.diff) >= DIRECTIVE.minWinRateGap && corrected(wr.p, tests) < DIRECTIVE.pModerate;
  const viaWinRate = (): Measured | null =>
    wr && {
      statistics: { metric: "win-rate", effect: wr.diff, p: corrected(wr.p, tests), tests, robust: true },
      polarity: wr.diff > 0 ? "strength" : "opportunity",
      effectScore: Math.min(1, Math.abs(wr.diff) / 0.3) * (Math.abs(wr.diff) >= DIRECTIVE.minWinRateGap ? 1 : 0),
      subject: s,
      rest: r,
    };

  if (!ctx.money || ctx.typicalAbsMinor === null) return viaWinRate();

  const a = subject.map((t) => t.netPnlMinor);
  const b = rest.map((t) => t.netPnlMinor);
  const mean = compareMeans(a, b);
  const floor = Math.max(1, DIRECTIVE.minAverageGapShare * ctx.typicalAbsMinor);
  const meanPasses = mean !== null && Math.abs(mean.diff) >= floor && corrected(mean.p, tests) < DIRECTIVE.pModerate;
  const viaMean = (): Measured | null =>
    mean && {
      statistics: { metric: "average-result", effect: Math.round(mean.diff), p: corrected(mean.p, tests), tests, robust: robustToOutlier(a, b) },
      polarity: mean.diff > 0 ? "strength" : "opportunity",
      effectScore: Math.abs(mean.diff) >= floor ? Math.min(1, Math.abs(mean.diff) / (ctx.typicalAbsMinor! * 1.5)) : 0,
      subject: s,
      rest: r,
    };

  if (meanPasses) return viaMean();
  /* Winning more often while making less (or the reverse) is not a strength or a weakness to report. */
  if (wrPasses && !(mean && Math.sign(mean.diff) !== Math.sign(wr!.diff) && Math.abs(mean.diff) >= floor)) return viaWinRate();
  if (!mean) return viaWinRate();
  if (!wr) return viaMean();
  return corrected(mean.p, tests) <= corrected(wr.p, tests) ? viaMean() : viaWinRate();
}

export function group(label: string, stats: GroupStats, basis: MoneyBasis | null): InsightGroup {
  return {
    label,
    trades: stats.trades,
    wins: stats.wins,
    losses: stats.losses,
    winRate: stats.winRate,
    netMinor: basis ? stats.netMinor : null,
    avgMinor: basis ? stats.avgMinor : null,
  };
}

/** "won 56% and averaged +$42 a trade", or without a money basis "won 56%". Counts live in the evidence. */
export function describeGroup(stats: GroupStats, basis: MoneyBasis | null): string {
  if (basis && stats.avgMinor !== null) return `won ${percent(stats.winRate)} and averaged ${amount(stats.avgMinor, basis)} a trade`;
  return `won ${percent(stats.winRate)}`;
}

export function groupFacts(subjectLabel: string, restLabel: string, m: Measured, basis: MoneyBasis | null): InsightFact[] {
  const facts: InsightFact[] = [
    { label: `${subjectLabel}: trades`, value: String(m.subject.trades) },
    { label: `${subjectLabel}: win rate`, value: percent(m.subject.winRate) },
  ];
  if (basis && m.subject.avgMinor !== null) facts.push({ label: `${subjectLabel}: average result`, value: amount(m.subject.avgMinor, basis) });
  facts.push({ label: `${restLabel}: trades`, value: String(m.rest.trades) }, { label: `${restLabel}: win rate`, value: percent(m.rest.winRate) });
  if (basis && m.rest.avgMinor !== null) facts.push({ label: `${restLabel}: average result`, value: amount(m.rest.avgMinor, basis) });
  return facts;
}

/** The days a finding's trades fell on, latest first, for "view evidence" links. Bounded. */
export function dayReferences(trades: readonly InsightTrade[], max = 5): DayReference[] {
  const seen = new Map<string, DayReference>();
  for (const t of [...trades].sort((a, b) => b.tradingDay.localeCompare(a.tradingDay))) {
    const key = `${t.accountId}|${t.tradingDay}`;
    if (!seen.has(key)) seen.set(key, { accountId: t.accountId, tradingDay: t.tradingDay });
    if (seen.size >= max) break;
  }
  return [...seen.values()];
}

export function tradeReferences(trades: readonly InsightTrade[], max = 12): string[] {
  return [...trades].sort((a, b) => b.closedAt.localeCompare(a.closedAt)).slice(0, max).map((t) => t.id);
}

export interface ComparisonSpec {
  ctx: DetectorContext;
  detector: string;
  family: InsightFamily;
  subjectKey: string;
  horizon: Horizon;
  subject: readonly InsightTrade[];
  rest: readonly InsightTrade[];
  tests: number;
  /** Labels for the evidence ("Tuesdays", "Other days"). */
  subjectLabel: string;
  restLabel: string;
  /** Sentence openers ("On Tuesdays", "On your other days"). */
  subjectPhrase: string;
  restPhrase: string;
  title: (polarity: Polarity) => string;
  why: (polarity: Polarity, m: Measured) => string;
  focus: string;
  comparisonDates?: DateScope | null;
  extraFacts?: InsightFact[];
  visual?: InsightVisual | null;
}

/** Values drawn per group in a comparison's spread: enough to see its shape, bounded whatever the history. */
export const SPREAD_MAX = 120;

/** Every trade's result in one group, sampled evenly down to SPREAD_MAX: presentation only, never a figure. */
function spreadOf(trades: readonly InsightTrade[], money: boolean): number[] {
  const values = trades.map((t) => (money ? t.netPnlMinor : Math.sign(t.netPnlMinor)));
  if (values.length <= SPREAD_MAX) return values;
  return Array.from({ length: SPREAD_MAX }, (_, i) => values[Math.floor((i * values.length) / SPREAD_MAX)]!);
}

/** A comparison candidate, fully written: the one shape most detectors produce. */
export function comparisonCandidate(spec: ComparisonSpec): Detected | null {
  const { ctx } = spec;
  if (spec.subject.length < DIRECTIVE.minSubjectTrades || spec.rest.length < DIRECTIVE.minBaselineTrades) return null;
  const m = measure(ctx, spec.subject, spec.rest, spec.tests);
  if (!m) return null;
  const basis = ctx.money;
  const observation = `${spec.subjectPhrase}, you ${describeGroup(m.subject, basis)}. ${spec.restPhrase}, you ${describeGroup(m.rest, basis)}.`;
  const all = [...spec.subject, ...spec.rest];
  return {
    candidate: {
      key: `${spec.detector}:${spec.subjectKey}:${m.polarity}`,
      family: spec.family,
      detector: spec.detector,
      polarity: m.polarity,
      horizon: spec.horizon,
      title: spec.title(m.polarity),
      observation,
      whyItMatters: spec.why(m.polarity, m),
      evidence: {
        subject: group(spec.subjectLabel, m.subject, basis),
        baseline: group(spec.restLabel, m.rest, basis),
        facts: [...groupFacts(spec.subjectLabel, spec.restLabel, m, basis), ...(spec.extraFacts ?? [])],
      },
      sample: { trades: m.subject.trades, baselineTrades: m.rest.trades, days: distinctDays(spec.subject) },
      comparison: { label: spec.restLabel, dates: spec.comparisonDates ?? null },
      statistics: m.statistics,
      effectScore: m.effectScore,
      dateScope: dateScopeOf(all),
      references: { tradeIds: tradeReferences(spec.subject), days: dayReferences(spec.subject) },
      focus: spec.focus,
      visual: spec.visual ?? { kind: "spread", subject: spreadOf(spec.subject, Boolean(ctx.money)), baseline: spreadOf(spec.rest, Boolean(ctx.money)), unit: ctx.money ? "money" : "count" },
    },
    members: new Set(spec.subject.map((t) => t.id)),
  };
}
