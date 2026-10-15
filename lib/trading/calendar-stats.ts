import { profitFactor, weekdayPerformance, type ProfitFactor, type SetupResult, type WeekdayResult } from "./account-analytics.ts";
import { aggregateDays, monthOf, monthTotals, shiftMonth, type DayAggregate, type MonthKey, type MonthTotals } from "./calendar.ts";
import { winRate } from "./performance.ts";
import type { Trade } from "./trades.ts";

/**
 * Calendar Stats: one account's selected month, and how it compares.
 *
 * ─── Nothing here reads, and nothing here computes money a second way ─────────────
 *
 * Every figure is derived from source data the page has already read — the month's own
 * Trades, the previous month's Trades, and the account's day rollups — through the same
 * helpers the rest of Vertsai uses: aggregateDays and monthTotals for the month, winRate for
 * the win rate, profitFactor for the profit factor, weekdayPerformance for the week. Where a
 * figure has no existing definition (the averages, the best and worst days, green days), the
 * definition is written here once and stated in its own comment.
 *
 * ─── A month that could not be read completely is not summarised ─────────────────
 *
 * The callers pass `null` for any source that was not read completely, and every figure that
 * depends on it becomes unavailable. A partial month is never presented as a total.
 */

/* ───────────────────────────────────────────────────────── the month itself ───── */

export interface MonthStats {
  totals: MonthTotals;
  /** Winners over winners plus losers (closed Trades only); null where none were decided. */
  winRate: number | null;
  profitFactor: ProfitFactor;
  /**
   * Average realised net P&L of the month's winning Trades, and of its losing Trades (a
   * negative amount). "Winning" and "losing" are the same closed-Trade classification the
   * win rate counts, so the averages describe exactly the trades the rate is about.
   */
  avgWinMinor: number | null;
  avgLossMinor: number | null;
  /** The traded day with the highest daily net, and with the lowest daily net below zero. */
  bestDay: DayAggregate | null;
  worstDay: DayAggregate | null;
  /** Days with at least one Trade, and those among them that netted above zero. */
  tradedDays: number;
  greenDays: number|null;
  /** Trades per traded day. Null where no day was traded. */
  avgTradesPerDay: number | null;
  /** The month's days, keyed by trading day, for the curve and the week. */
  days: ReadonlyMap<string, DayAggregate>;
}

export function monthStats(month: MonthKey, trades: readonly Trade[], options:Parameters<typeof aggregateDays>[1]={}): MonthStats {
  const inMonth = trades.filter((trade) => monthOf(trade.tradingDay) === month);
  const days = aggregateDays(inMonth,options);
  const totals = monthTotals(month, days);

  const winners = inMonth.filter((trade) => trade.status === "closed" && trade.netPnlMinor !== null && trade.netPnlMinor > 0);
  const losers = inMonth.filter((trade) => trade.status === "closed" && trade.netPnlMinor !== null && trade.netPnlMinor < 0);

  const traded = [...days.values()];
  const financialComplete=traded.every(day=>day.netPnlMinor!==null);
  const outcomesComplete=inMonth.every(t=>t.netPnlMinor!==null);
  const best = traded.filter(day=>day.netPnlMinor!==null).reduce<DayAggregate | null>(
    (top, day) => (top === null || day.netPnlMinor! > top.netPnlMinor! ? day : top),
    null,
  );
  const worst = traded.filter(day=>day.netPnlMinor!==null).reduce<DayAggregate | null>(
    (low, day) => (low === null || day.netPnlMinor! < low.netPnlMinor! ? day : low),
    null,
  );

  return {
    totals,
    winRate: outcomesComplete?winRate(totals.winning,totals.losing):null,
    profitFactor: outcomesComplete?profitFactor({
      grossProfitMinor: totals.grossProfitMinor,
      grossLossMinor: totals.grossLossMinor,
      trades: totals.trades,
    }):{status:"unavailable"},
    avgWinMinor: outcomesComplete?average(winners.map((trade)=>trade.netPnlMinor!)):null,
    avgLossMinor: outcomesComplete?average(losers.map((trade)=>trade.netPnlMinor!)):null,
    /* A best day that lost money is not a best day to show, and a worst day that made money
     * is not a losing day: each is withheld rather than coloured as what it is not. */
    bestDay: financialComplete && best && best.netPnlMinor! > 0 ? best : null,
    worstDay: financialComplete && worst && worst.netPnlMinor! < 0 ? worst : null,
    tradedDays: traded.length,
    greenDays: financialComplete?traded.filter((day) => day.netPnlMinor! > 0).length:null,
    avgTradesPerDay: traded.length === 0 ? null : totals.trades / traded.length,
    days,
  };
}

/** Whole minor units: a mean of money is rounded to the cent rather than carried as a fraction. */
function average(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  return Number.isSafeInteger(sum) ? Math.round(sum / values.length) : null;
}

/* ────────────────────────────────────────────── against the previous month ───── */

/**
 * How the selected month moved against the one before it, each metric in the only unit it
 * is meaningful in, and null wherever the comparison is not.
 *
 * - P&L: the change in money. Always meaningful when both months were read.
 * - Trades: a relative change, withheld when the previous month had none (no base).
 * - Win rate: the change in percentage points, when both months had a rate.
 * - Profit factor: the absolute change, when both months had a factor.
 */
export interface MonthComparison {
  pnlDeltaMinor: number | null;
  tradesChange: number | null;
  winRateDeltaPoints: number | null;
  profitFactorDelta: number | null;
}

export function compareMonths(current: MonthStats, previous: MonthStats | null): MonthComparison {
  if (!previous) {
    return { pnlDeltaMinor: null, tradesChange: null, winRateDeltaPoints: null, profitFactorDelta: null };
  }
  const pnl = current.totals.netPnlMinor === null || previous.totals.netPnlMinor === null ? null : current.totals.netPnlMinor - previous.totals.netPnlMinor;
  return {
    pnlDeltaMinor: pnl !== null && Number.isSafeInteger(pnl) ? pnl : null,
    tradesChange:
      previous.totals.trades > 0
        ? (current.totals.trades - previous.totals.trades) / previous.totals.trades
        : null,
    winRateDeltaPoints:
      current.winRate !== null && previous.winRate !== null
        ? (current.winRate - previous.winRate) * 100
        : null,
    profitFactorDelta:
      current.profitFactor.status === "available" && previous.profitFactor.status === "available"
        ? current.profitFactor.value - previous.profitFactor.value
        : null,
  };
}

/* ─────────────────────────────────────────────────────────── recent months ───── */

export type MonthResult =
  /** Days were counted for this month and it traded. */
  | { month: MonthKey; status: "traded"; netPnlMinor: number }
  /** Days were counted and this month has none. */
  | { month: MonthKey; status: "empty" }
  /** This month is older than the day history reaches, so nothing is known about it. */
  | { month: MonthKey; status: "unknown" };

/**
 * The selected month and the `count - 1` before it, from the account's day rollups.
 *
 * Each month is the sum of its own days' canonical net. The rollups carry at most the most
 * recent 800 trading days; where they were truncated, a month older than the earliest day
 * returned cannot be told apart from an empty one, so it is "unknown" rather than zero.
 */
export function recentMonths(
  month: MonthKey,
  history: { days: readonly { tradingDay: string; netPnlMinor: number | null }[]; truncated: boolean },
  count = 6,
): MonthResult[] {
  const sums = new Map<string, number | null>();
  for (const day of history.days) {
    const key = monthOf(day.tradingDay);
    if (key) {const previous=sums.get(key); const next=day.netPnlMinor === null || previous === null ? null : (previous ?? 0) + day.netPnlMinor; sums.set(key,next !== null && !Number.isSafeInteger(next) ? null : next);}
  }
  const earliest = history.days.length > 0 ? monthOf(history.days[0]!.tradingDay) : null;

  return Array.from({ length: count }, (_, index) => {
    const key = shiftMonth(month, index - (count - 1));
    if (sums.has(key)) {const net=sums.get(key); return net === null || net === undefined ? {month:key,status:"unknown"} : {month:key,status:"traded",netPnlMinor:net};}
    if (history.truncated && earliest !== null && key < earliest) return { month: key, status: "unknown" };
    return { month: key, status: "empty" };
  });
}

/* ───────────────────────────────────────────────────────────── the P&L curve ───── */

export interface CurvePoint {
  tradingDay: string;
  /** 1-based day of the month, for placing the point. */
  day: number;
  /** Cumulative realised net P&L up to and including this day. */
  cumulativeMinor: number;
  /** This day's own realised net P&L. */
  dayNetMinor: number;
}

/**
 * The month's realised P&L, accumulated from zero, one point per traded day.
 *
 * P&L, not balance: it starts at nothing and never reads the account's opening. Days without
 * a trade get no point of their own; the line simply runs from one traded day to the next.
 */
export function pnlCurve(days: ReadonlyMap<string, DayAggregate>): CurvePoint[] {
  let running = 0;
  const points:CurvePoint[]=[];
  for (const day of [...days.values()].sort((a,b)=>a.tradingDay.localeCompare(b.tradingDay))) {
    if (day.netPnlMinor === null) break;
    running += day.netPnlMinor;
    if (!Number.isSafeInteger(running)) break;
    points.push({tradingDay:day.tradingDay, day:Number(day.tradingDay.slice(8,10)), cumulativeMinor:running, dayNetMinor:day.netPnlMinor});
  }
  return points;
}

/* ────────────────────────────────────────────────────────────── the week ───── */

/**
 * The month's realised net P&L by weekday. Monday to Friday always; Saturday and Sunday
 * only when this month actually has a trade on them, so a weekend that did not happen is not
 * drawn as one.
 */
export function monthWeekdays(days: ReadonlyMap<string, DayAggregate>): WeekdayResult[] {
  const all = weekdayPerformance([...days.values()]);
  return all.filter((day) => (day.day !== "Sat" && day.day !== "Sun") || !day.untraded);
}

/* ─────────────────────────────────────────────────────────────── setups ───── */

/**
 * The month's realised net P&L per setup, for every setup a Trade actually carries.
 *
 * Trades without a setup are left out; nothing is assigned to a setup it does not name. The
 * full list is returned — which of them to show is the caller's presentation choice.
 */
export function monthSetups(
  month: MonthKey,
  trades: readonly Trade[],
  names: ReadonlyMap<string, string>,
): SetupResult[] {
  const bySetup = new Map<string, { netPnlMinor: number | null; trades: number }>();
  for (const trade of trades) {
    if (monthOf(trade.tradingDay) !== month) continue;
    const setupId = trade.setup?.setupId;
    if (!setupId) continue;
    const entry = bySetup.get(setupId) ?? { netPnlMinor: 0, trades: 0 };
    entry.netPnlMinor = entry.netPnlMinor === null || trade.netPnlMinor === null ? null : entry.netPnlMinor + trade.netPnlMinor;
    entry.trades += 1;
    bySetup.set(setupId, entry);
  }
  return [...bySetup].map(([setupId, entry]) => ({
    setupId,
    name: names.get(setupId) ?? "Untitled setup",
    netPnlMinor: entry.netPnlMinor,
    trades: entry.trades,
  }));
}

/* ──────────────────────────────────────────────────────── long and short ───── */

export interface SideSplit {
  long: number;
  short: number;
  /** Trades whose direction is neither: counted here, never folded into one side. */
  other: number;
  total: number;
}

export function sideSplit(month: MonthKey, trades: readonly Trade[]): SideSplit {
  const split = { long: 0, short: 0, other: 0, total: 0 };
  for (const trade of trades) {
    if (monthOf(trade.tradingDay) !== month) continue;
    split.total += 1;
    if (trade.direction === "long") split.long += 1;
    else if (trade.direction === "short") split.short += 1;
    else split.other += 1;
  }
  return split;
}

/* ─────────────────────────────────────────────── one side of the face-off ───── */

/** A group's own figures on a face-off row: its net, its trades and how many won. */
export interface FaceGroup {
  key?: string;
  label: string;
  netPnlMinor: number | null;
  trades: number;
  won: number;
}

/**
 * One month as a side of Stats' face-off (redesign E, King approved 2026-10-14): the month's
 * own figures from monthStats, plus the trades grouped by weekday (Monday to Friday), by
 * direction and by setup. Every group sums the same canonical Trade.netPnlMinor monthStats
 * uses; a group with any unknown result reads null rather than a partial sum.
 */
export interface FaceSide {
  month: MonthKey;
  stats: MonthStats;
  weekdays: FaceGroup[];
  sides: FaceGroup[];
  setups: FaceGroup[];
}

const FACE_WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] as const;

export function faceSide(
  month: MonthKey,
  trades: readonly Trade[],
  setupName: (setupId: string) => string,
  options: Parameters<typeof aggregateDays>[1] = {},
): FaceSide {
  const inMonth = trades.filter((trade) => monthOf(trade.tradingDay) === month);
  const group = (label: string, list: readonly Trade[]): FaceGroup => ({
    label,
    netPnlMinor: list.some((t) => t.netPnlMinor === null) ? null : list.reduce((sum, t) => sum + t.netPnlMinor!, 0),
    trades: list.length,
    won: list.filter((t) => t.status === "closed" && t.netPnlMinor !== null && t.netPnlMinor > 0).length,
  });
  const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
  const bySetup = new Map<string, Trade[]>();
  for (const trade of inMonth) {
    const key = trade.setup ? `setup:${trade.setup.setupId}` : "none";
    bySetup.set(key, [...(bySetup.get(key) ?? []), trade]);
  }
  return {
    month,
    stats: monthStats(month, inMonth, options),
    weekdays: FACE_WEEKDAYS.map((name, i) => group(name, inMonth.filter((t) => weekdayOf(t.tradingDay) === i + 1))),
    sides: [group("Long", inMonth.filter((t) => t.direction === "long")), group("Short", inMonth.filter((t) => t.direction === "short"))],
    setups: [...bySetup].map(([key, list]) => ({ ...group(list[0].setup ? setupName(list[0].setup.setupId) : "No setup", list), key })),
  };
}
