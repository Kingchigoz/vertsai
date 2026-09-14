import { addMoney, money, type Money } from "./money.ts";
import type { EvaluationRules } from "./evaluation-rules.ts";
import type { AccountCategory, TradingAccount } from "./accounts.ts";

/**
 * What an account has actually done.
 *
 * ─── Derived, never entered ────────────────────────────────────────────────────────
 *
 * A trader types a starting balance once and never touches a balance again. Everything
 * below is arithmetic over the canonical result stored on each trade. There is no
 * separate account total to fall behind and no reconciliation to run after an edit.
 *
 * ─── Realised only ─────────────────────────────────────────────────────────────────
 *
 * netPnlMinor is the trade engine's own figure: gross less every fee, computed from the
 * fills and stored on the trade. It is realised by construction — deriveTrade only books
 * P&L when a position is closed, in whole or in part — so an open trade contributes
 * exactly what it has actually closed and nothing for what it still holds. This file
 * invents no mark-to-market, and does not re-derive a single number.
 *
 * ─── One account at a time ─────────────────────────────────────────────────────────
 *
 * Every figure is scoped to one account and carries that account's currency. Money from
 * two accounts is never added: addMoney refuses a currency mismatch outright, and there
 * is no conversion anywhere in Vertsai. An evaluation's profit is not earnings, a funded
 * account's is somebody else's capital, and a cash account's is the trader's own —
 * blending any two of those would lose the distinction the whole model exists to keep.
 */

/** What the repository counts, straight from the trades. */
export interface AccountTotals {
  status: "available";
  /** Every trade filed against this account, not a page of them. */
  trades: number;
  /** The sum of the trades' own netPnlMinor, in the account's minor units. */
  netPnlMinor: number;
  /** Winner and loser counts can be unavailable independently of the core totals. */
  outcomes:
    | { status: "available"; winning: number; losing: number }
    | { status: "unavailable" };
}

export interface UnavailableAccountTotals {
  status: "unavailable";
}

export type AccountTotalsResult = AccountTotals | UnavailableAccountTotals;

export const NO_TRADES: AccountTotals = {
  status: "available",
  trades: 0,
  netPnlMinor: 0,
  outcomes: { status: "available", winning: 0, losing: 0 },
};

export const UNAVAILABLE_TOTALS: UnavailableAccountTotals = { status: "unavailable" };

export type WinRateResult =
  | { status: "available"; value: number }
  | { status: "no-trades" }
  | { status: "all-breakeven" }
  | { status: "unavailable" };

interface AccountPerformanceBase {
  currency: string;
  /** Null for an account recorded before a starting balance was asked for. */
  startingBalance: Money | null;
  /** Prop accounts with a profit target, and only those. */
  targetBalance: Money | null;
}

export type AccountPerformance =
  | (AccountPerformanceBase & {
      totalsStatus: "available";
      netPnl: Money;
      /** Null only when the legacy account has no starting balance. */
      currentBalance: Money | null;
      trades: number;
      winning: number | null;
      losing: number | null;
      breakeven: number | null;
      winRate: WinRateResult;
    })
  | (AccountPerformanceBase & {
      totalsStatus: "unavailable";
      netPnl: null;
      currentBalance: null;
      trades: null;
      winning: null;
      losing: null;
      breakeven: null;
      winRate: { status: "unavailable" };
    });

/**
 * Winners over winners and losers — breakeven trades in neither.
 *
 * A trade that closed at exactly nothing was neither won nor lost, and counting it on
 * either side would move a number the trader did not move. Putting it in the denominator
 * alone would quietly punish scratching a trade, which is often the disciplined thing to
 * have done.
 *
 * Null rather than zero when nothing has resolved: a brand-new account has not won 0% of
 * its trades, it has no win rate, and 0% reads as a failure that has not happened.
 */
export function winRate(winning: number, losing: number): number | null {
  const decided = winning + losing;
  return decided === 0 ? null : winning / decided;
}

/** "62%", or an em dash where there is no rate to show. */
export function formatWinRate(result: WinRateResult): string {
  return result.status === "available" ? `${Math.round(result.value * 100)}%` : "—";
}

/**
 * The profit target as a balance, for accounts that have one.
 *
 * The target is a required *profit*, not a balance to reach — the rules module's own
 * worked example compares "+$2,640 / $3,000", accumulated profit against the figure the
 * trader typed. So the balance it implies is the starting balance plus it, and with no
 * starting balance there is nothing to add it to.
 *
 * Prop only. A cash account has no firm setting it a target, and showing one would
 * invent a relationship that does not exist.
 */
export function targetBalance(
  category: AccountCategory,
  startingBalance: Money | null,
  rules: EvaluationRules | null,
): Money | null {
  if (category !== "prop" || !startingBalance) return null;
  if (rules?.profitTargetMinor == null) return null;
  return addMoney(startingBalance, money(rules.profitTargetMinor, startingBalance.currency));
}

/**
 * An account and its totals, as the page reads them.
 *
 * The account supplies the currency and the starting balance; the totals supply
 * everything that came from trades. Nothing here reaches for a trade itself.
 */
export function accountPerformance(
  account: Pick<
    TradingAccount,
    "category" | "currency" | "startingBalanceMinor" | "rules"
  >,
  totals: AccountTotalsResult,
): AccountPerformance {
  const currency = account.currency;

  const startingBalance =
    account.startingBalanceMinor === null
      ? null
      : money(account.startingBalanceMinor, currency);

  if (totals.status === "unavailable") {
    return {
      currency,
      totalsStatus: "unavailable",
      startingBalance,
      netPnl: null,
      currentBalance: null,
      trades: null,
      winning: null,
      losing: null,
      breakeven: null,
      winRate: { status: "unavailable" },
      targetBalance: targetBalance(account.category, startingBalance, account.rules),
    };
  }

  const netPnl = money(totals.netPnlMinor, currency);
  const outcomes = totals.outcomes;
  const winning = outcomes.status === "available" ? outcomes.winning : null;
  const losing = outcomes.status === "available" ? outcomes.losing : null;
  let winRateResult: WinRateResult;
  if (outcomes.status === "unavailable") {
    winRateResult = { status: "unavailable" };
  } else if (totals.trades === 0) {
    winRateResult = { status: "no-trades" };
  } else {
    const rate = winRate(outcomes.winning, outcomes.losing);
    winRateResult =
      rate === null
        ? { status: "all-breakeven" }
        : { status: "available", value: rate };
  }

  return {
    currency,
    totalsStatus: "available",
    startingBalance,
    netPnl,
    /*
     * A balance an account never recorded cannot be reconstructed from its trades, and
     * assuming zero would state a number the trader never gave — on the one figure they
     * are most likely to read as fact. It stays absent until they set one.
     */
    currentBalance: startingBalance === null ? null : addMoney(startingBalance, netPnl),
    trades: totals.trades,
    winning,
    losing,
    breakeven: winning === null || losing === null ? null : totals.trades - winning - losing,
    winRate: winRateResult,
    targetBalance: targetBalance(account.category, startingBalance, account.rules),
  };
}
