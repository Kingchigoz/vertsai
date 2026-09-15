/**
 * What one account did on one trading day.
 *
 * ─── Why a rollup at all ───────────────────────────────────────────────────────────
 *
 * Account totals are counted by Firestore, because sum() and count() answer them from
 * an index without reading a trade. "How many days did I trade" has no such aggregate:
 * Firestore cannot count distinct values, so the only way to answer it from the trades
 * themselves is to read every one of them and put their days in a set — a read per trade
 * to produce one small number, on every page load.
 *
 * So the days are kept. One document per account, published generation and trading day
 * holds what that day realised and how many trades it took. The answer becomes a count()
 * over the Account's current generation.
 *
 * ─── Why it is safe to keep ────────────────────────────────────────────────────────
 *
 * A stored total is only correct while every write path maintains it, which is the
 * objection that kept account totals out of storage. What makes this one different is
 * that every trade write is already a transaction, so a published day moves in the same
 * commit as the trade. Historical Accounts are rebuilt from source into a new generation
 * before that generation is published. The deltas below are the whole of incremental
 * maintenance, and they are pure so they can be reasoned about without a database.
 */

/** A trade's contribution to one account's day. */
export interface DayContribution {
  accountId: string;
  tradingDay: string;
  netPnlMinor: number;
}

/** What a day document holds. */
export interface AccountDayTotals {
  netPnlMinor: number;
  trades: number;
}

export const EMPTY_DAY: AccountDayTotals = { netPnlMinor: 0, trades: 0 };

/** A change to apply to one day, already netted. */
export interface DayDelta {
  accountId: string;
  tradingDay: string;
  netPnlMinor: number;
  trades: number;
}

/** The key a day is stored under, and the key deltas are netted by. */
export function dayKey(accountId: string, tradingDay: string): string {
  return `${accountId}/${tradingDay}`;
}

/**
 * The deltas a single trade write implies.
 *
 * `before` is what the trade contributed until now, `after` what it contributes from
 * now. A create has no before; a delete has no after; an edit has both, and they cancel
 * to nothing when neither the account, the day nor the result changed.
 *
 * Netting by key is what makes an edit that stays on the same day one delta rather than
 * a removal and an addition that could each be applied out of order. It is also what
 * keeps a trade refiled to another account — or moved to another day — correct: the two
 * keys differ, so one day loses the trade and the other gains it.
 */
export function dayDeltas(
  before: DayContribution | null,
  after: DayContribution | null,
): DayDelta[] {
  const netted = new Map<string, DayDelta>();

  const apply = (contribution: DayContribution | null, sign: 1 | -1) => {
    if (!contribution) return;
    const key = dayKey(contribution.accountId, contribution.tradingDay);
    const existing = netted.get(key) ?? {
      accountId: contribution.accountId,
      tradingDay: contribution.tradingDay,
      netPnlMinor: 0,
      trades: 0,
    };
    const netPnlMinor = existing.netPnlMinor + sign * contribution.netPnlMinor;
    const trades = existing.trades + sign;
    if (!Number.isSafeInteger(netPnlMinor) || !Number.isSafeInteger(trades)) {
      throw new RangeError("account day delta is outside the safe integer range");
    }
    existing.netPnlMinor = netPnlMinor;
    existing.trades = trades;
    netted.set(key, existing);
  };

  apply(before, -1);
  apply(after, 1);

  // A delta that changes nothing is not written: an edit that moved neither the day nor
  // the money should not touch the day document at all.
  return [...netted.values()].filter(
    (delta) => delta.netPnlMinor !== 0 || delta.trades !== 0,
  );
}

/**
 * A day's new totals, or null when the day no longer has any trades.
 *
 * Null means the document is removed rather than left holding zeroes. The count of those
 * documents is the count of days traded, so a day whose last trade was deleted must stop
 * existing — otherwise deleting a trade would leave the trader credited with a day they
 * no longer traded.
 */
export function applyDayDelta(
  current: AccountDayTotals,
  delta: DayDelta,
): AccountDayTotals | null {
  const netPnlMinor = current.netPnlMinor + delta.netPnlMinor;
  if (!Number.isSafeInteger(netPnlMinor)) {
    throw new RangeError("account day total is outside the safe integer range");
  }

  const trades = current.trades + delta.trades;
  if (!Number.isSafeInteger(trades) || trades < 0) {
    throw new RangeError("account day trade count would become invalid");
  }
  return trades === 0 ? null : { netPnlMinor, trades };
}

/* ─────────────────────────────────────────────────────────── trading days ───── */

export interface TradingDaysProgress {
  /** Days with at least one trade. */
  traded: number;
  required: number;
  /** 0–1, capped: a trader who has done thirty of thirty is done, not over. */
  fraction: number;
  met: boolean;
  /** Never negative. */
  remaining: number;
}

export function tradingDaysProgress(traded: number, required: number): TradingDaysProgress {
  const met = traded >= required;
  return {
    traded,
    required,
    fraction: required <= 0 ? 1 : Math.min(1, traded / required),
    met,
    remaining: Math.max(0, required - traded),
  };
}

export type AccountTradingDaysState =
  | { status: "available"; days: number }
  | { status: "rebuild-required"; days: null }
  | { status: "unavailable"; days: null };

/**
 * Distinguishes a real zero from legacy/unbuilt history and a failed aggregate read.
 */
export function accountTradingDaysState(
  trades: number | null,
  hasPublishedGeneration: boolean,
  countedDays: number | null,
): AccountTradingDaysState {
  if (trades === null) return { status: "unavailable", days: null };
  if (trades === 0) return { status: "available", days: 0 };
  if (!hasPublishedGeneration) return { status: "rebuild-required", days: null };
  if (countedDays === null) return { status: "unavailable", days: null };
  if (!Number.isSafeInteger(countedDays) || countedDays < 1 || countedDays > trades) {
    return { status: "rebuild-required", days: null };
  }
  return { status: "available", days: countedDays };
}
