import { tradeOutcomeCoverage, type OutcomeCoverage } from "./financial-coverage.ts";
import { profitFactor, type ProfitFactor } from "./account-analytics.ts";
import { winRate } from "./performance.ts";
import type { Trade } from "./trades.ts";

/**
 * What a setup has actually done, from the trades filed under it.
 *
 * ─── The same definitions as everywhere else ───────────────────────────────────────
 *
 * A winner and a loser are closed trades whose canonical net result is above or below
 * zero, exactly as Calendar and Account Detail count them, and profit factor is the same
 * function. A setup's win rate must not disagree with the Calendar's about the same
 * trades.
 *
 * ─── Money is never added across currencies ────────────────────────────────────────
 *
 * A Playbook belongs to the trader, and a trader can hold accounts in more than one
 * currency. Counting trades and winners across them is sound: a win is a win. Adding
 * their money is not, and Vertsai never converts. So every monetary figure is computed
 * per currency, and a caller that wants one number shows it only when there is one
 * currency to show it in.
 *
 * Pure: the caller reads the trades, this only arranges them.
 */

type StatTrade = Pick<
  Trade,
  "id" | "status" | "netPnlMinor" | "currency" | "tradingDay" | "closedAt" | "openedAt"
>;

export interface CurrencyPerformance {
  currency: string;
  trades: number;
  netPnlMinor: number | null;
  /** Mean net result per trade, in whole minor units. */
  avgTradeMinor: number | null;
  avgWinMinor: number | null;
  avgLossMinor: number | null;
  profitFactor: ProfitFactor;
  /** Running net result after each trade, oldest first. */
  curve: number[];
}

export interface SetupPerformanceStats {
  financialOutcomes?: OutcomeCoverage;
  trades: number;
  winning: number | null;
  losing: number | null;
  /** Closed winners over closed winners plus losers; null while no trade has decided. */
  winRate: number | null;
  /** One entry per currency, the most-traded first. */
  currencies: CurrencyPerformance[];
  /** The only currency, when there is exactly one; null when there is none or several. */
  single: CurrencyPerformance | null;
}

export function setupPerformance(trades: readonly StatTrade[]): SetupPerformanceStats {
  const winners = trades.filter((trade) => trade.status === "closed" && trade.netPnlMinor !== null && trade.netPnlMinor > 0);
  const losers = trades.filter((trade) => trade.status === "closed" && trade.netPnlMinor !== null && trade.netPnlMinor < 0);

  const outcomes = tradeOutcomeCoverage(trades);
  const complete = trades.every(t => t.netPnlMinor !== null);
  const byCurrency = new Map<string, StatTrade[]>();
  for (const trade of trades) {
    const list = byCurrency.get(trade.currency) ?? [];
    list.push(trade);
    byCurrency.set(trade.currency, list);
  }

  const currencies = [...byCurrency.entries()]
    .map(([currency, list]) => perCurrency(currency, list))
    .filter((entry): entry is CurrencyPerformance => entry !== null)
    .sort((a, b) => b.trades - a.trades || a.currency.localeCompare(b.currency));

  return {
    trades: trades.length,
    winning: complete ? winners.length : null,
    losing: complete ? losers.length : null,
    winRate: complete ? winRate(winners.length, losers.length) : null,
    ...(!complete ? {financialOutcomes:outcomes} : {}),
    currencies,
    single: currencies.length === 1 ? currencies[0]! : null,
  };
}

/** Null when a sum leaves the safe-integer range: an unrepresentable total is not shown. */
function perCurrency(currency: string, trades: readonly StatTrade[]): CurrencyPerformance | null {
  if (trades.some(t => t.netPnlMinor === null)) return {currency, trades:trades.length, netPnlMinor:null, avgTradeMinor:null, avgWinMinor:null, avgLossMinor:null, profitFactor:{status:"unavailable"}, curve:[]};
  const ordered: (StatTrade & {netPnlMinor:number})[] = [];
  for (const t of [...trades].sort(chronological)) {if(t.netPnlMinor === null) return null; ordered.push({...t,netPnlMinor:t.netPnlMinor});}

  let net = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  const curve: number[] = [];
  for (const trade of ordered) {
    net += trade.netPnlMinor;
    if (trade.netPnlMinor > 0) grossProfit += trade.netPnlMinor;
    else if (trade.netPnlMinor < 0) grossLoss += Math.abs(trade.netPnlMinor);
    if (!Number.isSafeInteger(net) || !Number.isSafeInteger(grossProfit) || !Number.isSafeInteger(grossLoss)) {
      return null;
    }
    curve.push(net);
  }

  const closed = ordered.filter((trade) => trade.status === "closed");
  return {
    currency,
    trades: ordered.length,
    netPnlMinor: net,
    avgTradeMinor: Math.round(net / ordered.length),
    avgWinMinor: mean(closed.filter((t) => t.netPnlMinor > 0).map((t) => t.netPnlMinor)),
    avgLossMinor: mean(closed.filter((t) => t.netPnlMinor < 0).map((t) => t.netPnlMinor)),
    profitFactor: profitFactor({ grossProfitMinor: grossProfit, grossLossMinor: grossLoss, trades: ordered.length }),
    curve,
  };
}

/** By trading day, then by when the trade ended (or began, while open), then by id. */
function chronological(a: StatTrade, b: StatTrade): number {
  return (
    a.tradingDay.localeCompare(b.tradingDay) ||
    (a.closedAt ?? a.openedAt).localeCompare(b.closedAt ?? b.openedAt) ||
    a.id.localeCompare(b.id)
  );
}

/*
 * ─── Bounded, and honest at the bound ──────────────────────────────────────────────
 *
 * The Playbook reads at most SETUP_STATS_CAP trades per setup, asking for one more so it
 * can tell a setup with exactly the cap from one with more. With more, nothing monetary
 * or proportional is computed: figures from the newest slice would be shown as though
 * they were the whole record.
 */
export const SETUP_STATS_CAP = 1000;

export type BoundedSetupPerformance<T extends StatTrade> =
  | { status: "read"; stats: SetupPerformanceStats; trades: T[] }
  | { status: "too-many"; recent: T[] };

/** Settles a read of up to `cap + 1` trades, newest first. */
export function boundSetupPerformance<T extends StatTrade>(
  trades: readonly T[],
  cap: number = SETUP_STATS_CAP,
): BoundedSetupPerformance<T> {
  if (trades.length > cap) return { status: "too-many", recent: trades.slice(0, 20) };
  return { status: "read", stats: setupPerformance(trades), trades: [...trades] };
}

/** The only count an over-cap setup can honestly show: "at least more than the cap". */
export function boundedTradeCount(cap: number = SETUP_STATS_CAP): string {
  return `${cap.toLocaleString("en-US")}+`;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  return Number.isSafeInteger(sum) ? Math.round(sum / values.length) : null;
}
