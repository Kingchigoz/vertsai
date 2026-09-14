import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  NO_TRADES,
  UNAVAILABLE_TOTALS,
  accountPerformance,
  formatWinRate,
  targetBalance,
  winRate,
  type AccountTotals,
} from "../lib/trading/performance.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import { addMoney, formatCapital, formatPnl } from "../lib/trading/money.ts";

/*
 * Starting balance + realised net P&L = current balance, for one account, in one
 * currency, over its whole history. Everything here is arithmetic over figures the trade
 * engine already produced — no P&L is recalculated and none is invented.
 */

const account = (over: Partial<TradingAccount> = {}): TradingAccount => ({
  id: "acc-1", name: "Cash", category: "cash", markets: ["stocks"], currency: "USD",
  capitalKind: "cash", status: "active", broker: null,
  startingBalanceMinor: 5_000_000, propFirm: null, accountSizeMinor: null, phase: null,
  timezone: "UTC", dayBoundaryMinutes: 0, rules: null, externalIds: [],
  lineageId: "acc-1", sourceAccountId: null,
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});

const totals = (over: Partial<AccountTotals> = {}): AccountTotals => ({
  ...NO_TRADES,
  ...over,
});

const outcomes = (winning: number, losing: number): AccountTotals["outcomes"] => ({
  status: "available",
  winning,
  losing,
});

describe("an account with no trades", () => {
  it("is worth exactly what it started with", () => {
    const summary = accountPerformance(account(), NO_TRADES);
    assert.equal(summary.totalsStatus, "available");
    if (summary.totalsStatus !== "available") return;

    assert.equal(summary.startingBalance?.minor, 5_000_000);
    assert.equal(summary.currentBalance?.minor, 5_000_000);
    assert.equal(summary.netPnl.minor, 0);
    assert.equal(summary.trades, 0);
    assert.equal(summary.winRate.status, "no-trades", "no rate, rather than nought per cent");
    assert.equal(formatWinRate(summary.winRate), "—");
    assert.equal(formatPnl(summary.netPnl), "$0.00");
  });
});

describe("the balance an account has reached", () => {
  it("adds a profit to what it started with", () => {
    const summary = accountPerformance(account(), totals({ trades: 4, netPnlMinor: 235_000 }));
    assert.equal(summary.currentBalance?.minor, 5_235_000);
    assert.equal(formatCapital(summary.currentBalance!), "$52,350");
  });

  it("subtracts a loss from it", () => {
    const summary = accountPerformance(account(), totals({ trades: 4, netPnlMinor: -120_000 }));
    assert.equal(summary.currentBalance?.minor, 4_880_000);
    assert.equal(formatCapital(summary.currentBalance!), "$48,800");
  });

  it("stays in the account's own currency, whatever it is", () => {
    const jpy = accountPerformance(
      account({ currency: "JPY", startingBalanceMinor: 5_000_000 }),
      totals({ trades: 1, netPnlMinor: 250_000 }),
    );
    assert.equal(jpy.totalsStatus, "available");
    if (jpy.totalsStatus !== "available") return;
    assert.equal(jpy.currency, "JPY");
    assert.equal(jpy.currentBalance?.currency, "JPY");
    assert.equal(jpy.netPnl.currency, "JPY");
    // JPY has no minor unit, so these are whole yen and the total is exact.
    assert.equal(jpy.currentBalance?.minor, 5_250_000);
  });

  it("adds only money of the account's own currency", () => {
    // The balance is built from the account's currency on both sides, so there is no
    // path here that could sum two. addMoney refuses one outright if ever there were.
    const summary = accountPerformance(account({ currency: "GBP" }), totals({ netPnlMinor: 1 }));
    assert.equal(summary.totalsStatus, "available");
    if (summary.totalsStatus !== "available") return;
    assert.equal(summary.netPnl.currency, "GBP");
    assert.equal(summary.startingBalance?.currency, "GBP");
    assert.equal(summary.currentBalance?.currency, "GBP");
    assert.throws(() => addMoney({ minor: 1, currency: "USD" }, { minor: 1, currency: "GBP" }), /Refusing to add/);
  });
});

describe("win rate", () => {
  it("is winners over winners and losers", () => {
    assert.equal(winRate(6, 4), 0.6);
    assert.equal(formatWinRate({ status: "available", value: winRate(6, 4)! }), "60%");
  });

  /*
   * A trade that closed at exactly nothing was neither won nor lost. Counting it either
   * way moves a number the trader did not move; counting it in the denominator alone
   * would quietly punish scratching a trade, which is often the disciplined thing.
   */
  it("leaves breakeven trades out of both halves", () => {
    const summary = accountPerformance(
      account(),
      totals({ trades: 12, netPnlMinor: 100_000, outcomes: outcomes(6, 4) }),
    );
    assert.equal(summary.breakeven, 2);
    assert.deepEqual(summary.winRate, { status: "available", value: 0.6 });
    assert.equal(summary.trades, 12, "though all twelve are still trades");
  });

  it("has no value at all before anything has resolved", () => {
    assert.equal(winRate(0, 0), null);
    // Not NaN, not Infinity, not zero.
    assert.equal(Number.isNaN(winRate(0, 0) as number), false);
    const allScratched = accountPerformance(
      account(),
      totals({ trades: 3, outcomes: outcomes(0, 0) }),
    );
    assert.equal(allScratched.winRate.status, "all-breakeven");
    assert.equal(allScratched.breakeven, 3);
  });

  it("is a whole number of per cent, rounded", () => {
    assert.equal(formatWinRate({ status: "available", value: winRate(1, 2)! }), "33%");
    assert.equal(formatWinRate({ status: "available", value: winRate(2, 1)! }), "67%");
    assert.equal(formatWinRate({ status: "available", value: winRate(1, 0)! }), "100%");
    assert.equal(formatWinRate({ status: "available", value: winRate(0, 1)! }), "0%");
  });

  it("says it does not know when the counts could not be read", () => {
    const summary = accountPerformance(
      account(),
      totals({ trades: 9, netPnlMinor: 1, outcomes: { status: "unavailable" } }),
    );
    assert.equal(summary.winRate.status, "unavailable");
    assert.equal(summary.winning, null);
    assert.equal(summary.breakeven, null, "not a number derived from a count it never had");
    // The figures that do not depend on it still arrive.
    assert.equal(summary.trades, 9);
    assert.equal(summary.currentBalance?.minor, 5_000_001);
  });

  it("distinguishes unavailable core totals from every genuine zero state", () => {
    const summary = accountPerformance(account(), UNAVAILABLE_TOTALS);
    assert.equal(summary.totalsStatus, "unavailable");
    assert.equal(summary.netPnl, null);
    assert.equal(summary.currentBalance, null);
    assert.equal(summary.trades, null);
    assert.equal(summary.winRate.status, "unavailable");
    assert.equal(summary.startingBalance?.minor, 5_000_000);
  });
});

describe("Account Detail performance states", () => {
  const page = readFileSync(
    new URL("../app/app/accounts/[accountId]/page.tsx", import.meta.url),
    "utf8",
  );

  it("renders unavailable core totals as unavailable rather than zero", () => {
    assert.match(page, /summary\.totalsStatus === "unavailable"/);
    assert.match(page, /Performance is unavailable right now/);
    assert.match(page, /no Trade totals or current balance have been assumed/);
    assert.match(page, /summary\.netPnl \? formatPnl\(summary\.netPnl\) : "—"/);
    assert.match(page, /summary\.trades === null \? "—" : String\(summary\.trades\)/);
  });

  it("does not confuse zero Trades, all breakeven, and unavailable Win Rate", () => {
    assert.match(page, /summary\.winRate\.status === "no-trades"/);
    assert.match(page, /No trades yet, so the balance is what you started with/);
    assert.match(page, /summary\.winRate\.status === "all-breakeven"/);
    assert.match(page, /every recorded Trade is breakeven/);
    assert.match(page, /summary\.winRate\.status === "unavailable"/);
    assert.match(page, /Win rate is unavailable right now/);
  });
});

describe("an account recorded before a starting balance was asked for", () => {
  const legacy = account({ startingBalanceMinor: null });

  it("still counts everything that comes from its trades", () => {
    const summary = accountPerformance(
      legacy,
      totals({ trades: 10, netPnlMinor: 42_000, outcomes: outcomes(7, 3) }),
    );
    assert.equal(summary.totalsStatus, "available");
    if (summary.totalsStatus !== "available") return;

    assert.equal(summary.netPnl.minor, 42_000);
    assert.equal(summary.trades, 10);
    assert.deepEqual(summary.winRate, { status: "available", value: 0.7 });
  });

  /* Assuming nought would state a number the trader never gave, on the figure they are
   * most likely to read as fact. */
  it("does not invent a balance it was never told", () => {
    const summary = accountPerformance(legacy, totals({ trades: 10, netPnlMinor: 42_000 }));
    assert.equal(summary.startingBalance, null);
    assert.equal(summary.currentBalance, null);
    assert.equal(summary.targetBalance, null, "and no target either");
  });
});

describe("a target balance", () => {
  const evaluation = account({
    category: "prop", capitalKind: "evaluation", phase: "evaluation_active",
    propFirm: "A Firm", accountSizeMinor: 5_000_000,
    rules: { profitTargetMinor: 300_000, maxLossMinor: 200_000, dailyLossLimitMinor: null, minTradingDays: null, drawdownType: null },
  });

  /*
   * The target is a required profit, not a balance to reach — the rules module's own
   * worked example compares "+$2,640 / $3,000", accumulated profit against the figure
   * the trader typed. So the balance it implies is the starting balance plus it.
   */
  it("is the starting balance plus the profit the firm asks for", () => {
    const summary = accountPerformance(evaluation, totals({ trades: 3, netPnlMinor: 264_000 }));
    assert.equal(summary.targetBalance?.minor, 5_300_000);
    assert.equal(formatCapital(summary.targetBalance!), "$53,000");
  });

  it("belongs to a funded account just as much", () => {
    const funded = { ...evaluation, capitalKind: "funded" as const, phase: "funded_active" as const };
    assert.equal(accountPerformance(funded, NO_TRADES).targetBalance?.minor, 5_300_000);
  });

  it("is absent where there is no firm to set one", () => {
    assert.equal(accountPerformance(account(), NO_TRADES).targetBalance, null, "cash");
    assert.equal(
      targetBalance("cash", { minor: 5_000_000, currency: "USD" }, evaluation.rules),
      null,
      "not even with a rules object attached",
    );
  });

  it("is absent when no target was set", () => {
    const noTarget = { ...evaluation, rules: { ...evaluation.rules!, profitTargetMinor: null } };
    assert.equal(accountPerformance(noTarget, NO_TRADES).targetBalance, null);
    assert.equal(accountPerformance({ ...evaluation, rules: null }, NO_TRADES).targetBalance, null);
  });
});

describe("each kind of capital is measured the same way and kept apart", () => {
  const kinds = [
    { label: "cash", over: {} },
    { label: "evaluation", over: { category: "prop" as const, capitalKind: "evaluation" as const, phase: "evaluation_active" as const } },
    { label: "funded", over: { category: "prop" as const, capitalKind: "funded" as const, phase: "funded_active" as const } },
  ];

  it("gives all three the same five figures", () => {
    for (const { label, over } of kinds) {
      const summary = accountPerformance(
        account(over),
        totals({ trades: 10, netPnlMinor: 150_000, outcomes: outcomes(6, 4) }),
      );
      assert.equal(summary.totalsStatus, "available", label);
      if (summary.totalsStatus !== "available") continue;
      assert.equal(summary.startingBalance?.minor, 5_000_000, label);
      assert.equal(summary.currentBalance?.minor, 5_150_000, label);
      assert.equal(summary.netPnl.minor, 150_000, label);
      assert.equal(summary.trades, 10, label);
      assert.deepEqual(summary.winRate, { status: "available", value: 0.6 }, label);
    }
  });

  /* Two accounts, two sets of totals, no shared state to leak between them. */
  it("never lets one account's trades reach another", () => {
    const a = accountPerformance(account({ id: "a" }), totals({ trades: 3, netPnlMinor: 100_000 }));
    const b = accountPerformance(account({ id: "b", startingBalanceMinor: 1_000_000 }), NO_TRADES);
    assert.equal(a.totalsStatus, "available");
    assert.equal(b.totalsStatus, "available");
    if (a.totalsStatus !== "available" || b.totalsStatus !== "available") return;

    assert.equal(a.currentBalance?.minor, 5_100_000);
    assert.equal(b.currentBalance?.minor, 1_000_000, "untouched by A's profit");
    assert.equal(b.netPnl.minor, 0);
  });
});
