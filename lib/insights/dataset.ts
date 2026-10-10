/**
 * The records Insights analyses, reduced to what the detectors need.
 *
 * Built from the trader's own trades and accounts by the caller (lib/insights/store reads them);
 * pure from here on. Only closed trades are analysed: an open position has no outcome yet. A closed
 * trade whose result is unknown (empty, or not a whole number of minor units) stays in the dataset
 * with a null result: it is counted, never dropped and never guessed, and checks that measure
 * results do not run while any analysed trade has one (lib/insights/orchestrator).
 */

import { civilTimeAt } from "../trading/trading-day.ts";
import { tradeOutcomeCoverage, type OutcomeCoverage } from "../trading/financial-coverage.ts";
import type { TradeFinancialKnowledge } from "../trading/financial-knowledge.ts";
import type { MoneyBasis } from "./types.ts";

export interface InsightTrade {
  id: string;
  accountId: string;
  /** The day the result belongs to (closing day). */
  tradingDay: string;
  /** The day the trade was taken. */
  openTradingDay: string;
  openedAt: string;
  closedAt: string;
  /** The hour it opened on its account's own clock, 0..23. */
  openHour: number;
  symbol: string;
  direction: "long" | "short";
  setupId: string | null;
  netPnlMinor: number | null;
}

export type KnownInsightTrade = Omit<InsightTrade, "netPnlMinor"> & { netPnlMinor: number };

export interface InsightDataset {
  financialOutcomes?: OutcomeCoverage;
  /** Closed trades, oldest first by close time. */
  trades: InsightTrade[];
  /** The one capital kind and currency every trade shares, or null when they differ. */
  money: MoneyBasis | null;
  /** The trader's setups by id, for naming the ones trades are linked to. */
  setups: Record<string, string>;
  accountCount: number;
  openTrades: number;
  truncated: boolean;
}

/** The fields of a stored trade Insights reads. A structural subset of lib/trading/trades Trade. */
export interface SourceTrade {
  id: string;
  accountId: string;
  capitalKind: MoneyBasis["capitalKind"];
  currency: string;
  status: string;
  direction: string;
  symbol: string;
  tradingDay: string;
  openTradingDay: string;
  openedAt: string;
  closedAt: string | null;
  netPnlMinor: number | null;
  setup: { setupId: string } | null;
  financial?: TradeFinancialKnowledge;
}

export interface SourceAccount {
  id: string;
  timezone: string;
}

/**
 * The dataset for one scope: its accounts' closed trades, oldest first, with each trade's opening
 * hour read on its own account's clock. A trade whose account is not in `accounts` is dropped, so
 * a scope can never take in another account's records.
 */
export function buildDataset(
  trades: readonly SourceTrade[],
  accounts: readonly SourceAccount[],
  setups: Record<string, string>,
  options: { truncated: boolean },
): InsightDataset {
  const zones = new Map(accounts.map((account) => [account.id, account.timezone]));
  const closed: InsightTrade[] = [];
  let openTrades = 0;
  const kinds = new Set<string>();
  const currencies = new Set<string>();
  for (const trade of trades) {
    const zone = zones.get(trade.accountId);
    if (!zone) continue;
    if (trade.status !== "closed" || !trade.closedAt) {
      openTrades += 1;
      continue;
    }
    if (trade.direction !== "long" && trade.direction !== "short") continue;
    const opened = new Date(trade.openedAt);
    if (Number.isNaN(opened.getTime())) continue;
    kinds.add(trade.capitalKind);
    currencies.add(trade.currency);
    closed.push({
      id: trade.id,
      accountId: trade.accountId,
      tradingDay: trade.tradingDay,
      openTradingDay: trade.openTradingDay,
      openedAt: trade.openedAt,
      closedAt: trade.closedAt,
      openHour: civilTimeAt(opened, zone).hour,
      symbol: trade.symbol,
      direction: trade.direction,
      setupId: trade.setup?.setupId ?? null,
      netPnlMinor: trade.netPnlMinor !== null && Number.isSafeInteger(trade.netPnlMinor) ? trade.netPnlMinor : null,
    });
  }
  closed.sort((a, b) => a.closedAt.localeCompare(b.closedAt) || a.id.localeCompare(b.id));
  const sample = trades.find((t) => zones.has(t.accountId) && t.status === "closed");
  const money =
    kinds.size === 1 && currencies.size === 1 && sample
      ? { capitalKind: sample.capitalKind, currency: sample.currency }
      : null;
  return {
    trades: closed,
    ...(closed.some(t => t.netPnlMinor === null) || trades.some(t => zones.has(t.accountId) && (t.financial || t.netPnlMinor === null)) ? { financialOutcomes: tradeOutcomeCoverage(closed.map(t => ({status: "closed" as const, netPnlMinor: t.netPnlMinor})), !options.truncated) } : {}),
    money,
    setups,
    accountCount: new Set(closed.map((t) => t.accountId)).size,
    openTrades,
    truncated: options.truncated,
  };
}
