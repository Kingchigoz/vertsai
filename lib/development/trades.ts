/**
 * The trades Development reads, reduced to what its evaluators need.
 *
 * Built from the trader's own trades and accounts by the caller (lib/development/store reads them);
 * pure from here on. Open trades are kept, because opening a trade is the behaviour some focuses
 * watch (a new trade straight after a loss is a new trade whether or not it has closed). A result
 * that is not a whole number of minor units is unknown: kept as null, never guessed.
 */

import { civilTimeAt, computeTradingDay } from "../trading/trading-day.ts";

export interface DevTrade {
  id: string;
  accountId: string;
  currency: string;
  status: "open" | "closed";
  openedAt: string;
  openedMs: number;
  closedAt: string | null;
  closedMs: number | null;
  /** The trading day it opened on, on its account's clock: the session it belongs to. */
  openTradingDay: string;
  /** The trading day its result belongs to (its closing day). */
  tradingDay: string;
  /** The hour it opened on its account's own clock, 0..23. */
  openHour: number;
  netPnlMinor: number | null;
}

export interface DevAccount {
  id: string;
  timezone: string;
  dayBoundaryMinutes: number;
}

/** The fields of a stored trade Development reads. A structural subset of lib/trading/trades Trade. */
export interface SourceTrade {
  id: string;
  accountId: string;
  currency: string;
  status: string;
  openedAt: string;
  closedAt: string | null;
  openTradingDay: string;
  tradingDay: string;
  netPnlMinor: number | null;
}

/**
 * The trades of the given accounts, oldest first by opening time. A trade whose account is not in
 * `accounts` is dropped, so a focus can never take in another account's records.
 */
export function buildTrades(trades: readonly SourceTrade[], accounts: readonly DevAccount[]): DevTrade[] {
  const zones = new Map(accounts.map((a) => [a.id, a]));
  const out: DevTrade[] = [];
  const seen = new Set<string>();
  for (const trade of trades) {
    const account = zones.get(trade.accountId);
    if (!account || seen.has(trade.id)) continue;
    const openedMs = Date.parse(trade.openedAt);
    if (Number.isNaN(openedMs)) continue;
    const closed = trade.status === "closed" && trade.closedAt !== null;
    const closedMs = closed ? Date.parse(trade.closedAt!) : null;
    if (closed && (closedMs === null || Number.isNaN(closedMs))) continue;
    seen.add(trade.id);
    out.push({
      id: trade.id,
      accountId: trade.accountId,
      currency: trade.currency,
      status: closed ? "closed" : "open",
      openedAt: new Date(openedMs).toISOString(),
      openedMs,
      closedAt: closed ? new Date(closedMs!).toISOString() : null,
      closedMs,
      openTradingDay: trade.openTradingDay,
      tradingDay: trade.tradingDay,
      openHour: civilTimeAt(new Date(openedMs), account.timezone).hour,
      netPnlMinor: closed && trade.netPnlMinor !== null && Number.isSafeInteger(trade.netPnlMinor) ? trade.netPnlMinor : null,
    });
  }
  return out.sort((a, b) => a.openedMs - b.openedMs || a.id.localeCompare(b.id));
}

/** The trading day it is now on an account's clock: a session on this day may still be going. */
export function currentTradingDay(account: DevAccount, now: Date): string {
  return computeTradingDay(now, account.timezone, account.dayBoundaryMinutes);
}

/** Trades grouped into sessions: one account's trades on one opening day, in the order taken. */
export function sessionsOf(trades: readonly DevTrade[]): DevTrade[][] {
  const map = new Map<string, DevTrade[]>();
  for (const t of trades) {
    const key = `${t.accountId}|${t.openTradingDay}`;
    const list = map.get(key);
    if (list) list.push(t);
    else map.set(key, [t]);
  }
  /* Input is already in opening order, so each session is too. */
  return [...map.values()];
}
