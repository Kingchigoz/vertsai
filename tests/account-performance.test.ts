import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  NO_TRADES,
  UNAVAILABLE_TOTALS,
  accountPerformance,
  formatWinRate,
  realisedCushion,
  targetBalance,
  targetProgress,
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

/*
 * How far along a configured target an account is.
 *
 * Both figures already exist — the target is what the trader typed into their firm's rules
 * and the progress is the account's own realised net P&L. This divides them, and the only
 * judgement in it is what to do at the edges.
 */
describe("standing against a profit target", () => {
  const evaluation = (over: Partial<TradingAccount> = {}) =>
    account({
      category: "prop", capitalKind: "evaluation", propFirm: "Trade The Pool",
      phase: "evaluation_active", startingBalanceMinor: 5_000_000,
      rules: { profitTargetMinor: 500_000, maxLossMinor: 250_000, dailyLossLimitMinor: null, minTradingDays: null },
      ...over,
    });

  it("measures realised profit against the figure the trader typed", () => {
    const rules = evaluation().rules;
    const progress = targetProgress(accountPerformance(evaluation(), totals({ trades: 1, netPnlMinor: 50_000 })), rules)!;

    assert.equal(progress.made.minor, 50_000);
    assert.equal(progress.target.minor, 500_000);
    assert.equal(progress.share, 0.1);
    assert.equal(progress.percent, 10);
    assert.equal(progress.reached, false);
    assert.equal(progress.behind, false);
  });

  /* Both figures move with the account and with the target, from the same division. */
  it("follows the target the trader actually configured", () => {
    const at = (net: number, target: number) =>
      targetProgress(
        accountPerformance(evaluation(), totals({ trades: 1, netPnlMinor: net })),
        { profitTargetMinor: target, maxLossMinor: null, dailyLossLimitMinor: null, minTradingDays: null },
      )!;

    assert.equal(at(50_000, 300_000).percent, 17, "$500 of $3,000 is 16.67%, said as 17%");
    assert.equal(at(50_000, 500_000).percent, 10, "the same $500 against $5,000 is 10%");
    assert.equal(at(150_000, 300_000).share, 0.5);
    assert.equal(at(50_000, 300_000).share, 50_000 / 300_000, "the share is the division itself");
  });

  /*
   * Rounding can state something untrue at both ends, and both ends are about money.
   *
   * $2,990 of a $3,000 target rounds to 100, and a trader reading "100% of the target"
   * while their firm still says no has been told a falsehood about the figure they would
   * act on. A single cent rounds to 0, which reads as somebody who has not started.
   */
  it("never says a hundred per cent before the target is reached", () => {
    const rules = { profitTargetMinor: 300_000, maxLossMinor: null, dailyLossLimitMinor: null, minTradingDays: null };
    const at = (net: number) =>
      targetProgress(accountPerformance(evaluation(), totals({ netPnlMinor: net })), rules)!;

    assert.equal(at(299_000).percent, 99, "$2,990 of $3,000 is not the target");
    assert.equal(at(299_999).percent, 99, "and neither is a cent short of it");
    assert.equal(at(299_000).reached, false);

    assert.equal(at(300_000).percent, 100, "only the target itself is a hundred");
    assert.equal(at(300_000).reached, true);
    assert.equal(at(420_000).percent, 100, "and anything past it");
  });

  it("never says nought per cent once something has been made", () => {
    const rules = { profitTargetMinor: 300_000, maxLossMinor: null, dailyLossLimitMinor: null, minTradingDays: null };
    const at = (net: number) =>
      targetProgress(accountPerformance(evaluation(), totals({ netPnlMinor: net })), rules)!;

    assert.equal(at(1).percent, 1, "a cent made is not nothing made");
    assert.equal(at(0).percent, 0, "nothing made is nought");
    assert.equal(at(-40_000).percent, 0, "and so is a loss");
  });

  it("says a target is reached at exactly the target, and beyond it", () => {
    const rules = evaluation().rules;
    const exact = targetProgress(accountPerformance(evaluation(), totals({ netPnlMinor: 500_000 })), rules)!;
    assert.equal(exact.reached, true);
    assert.equal(exact.share, 1);

    const beyond = targetProgress(accountPerformance(evaluation(), totals({ netPnlMinor: 900_000 })), rules)!;
    assert.equal(beyond.reached, true);
    assert.equal(beyond.share, 1, "a bar cannot be more than full");
    assert.equal(beyond.made.minor, 900_000, "though the figure itself is never clamped");
  });

  /*
   * A trader down $400 has not made −8% of their target; they have made none of it and
   * have a loss, which the Net P&L figure beside it already states.
   */
  it("treats a losing account as none of the target rather than a negative share", () => {
    const progress = targetProgress(accountPerformance(evaluation(), totals({ netPnlMinor: -40_000 })), evaluation().rules)!;
    assert.equal(progress.share, 0);
    assert.equal(progress.behind, true);
    assert.equal(progress.made.minor, -40_000);
  });

  it("has nothing to say without a configured target", () => {
    assert.equal(targetProgress(accountPerformance(account(), NO_TRADES), null), null);
    assert.equal(
      targetProgress(accountPerformance(account(), NO_TRADES), {
        profitTargetMinor: null, maxLossMinor: 250_000, dailyLossLimitMinor: null, minTradingDays: null,
      }),
      null,
      "a maximum loss is not a target",
    );
  });

  it("refuses a target of nothing rather than dividing by it", () => {
    assert.equal(
      targetProgress(accountPerformance(evaluation(), totals({ netPnlMinor: 1 })), {
        profitTargetMinor: 0, maxLossMinor: null, dailyLossLimitMinor: null, minTradingDays: null,
      }),
      null,
    );
  });

  it("says nothing at all when the totals could not be read", () => {
    assert.equal(targetProgress(accountPerformance(evaluation(), UNAVAILABLE_TOTALS), evaluation().rules), null);
  });

  it("carries the account's own currency", () => {
    const jpy = evaluation({ currency: "JPY", startingBalanceMinor: 5_000_000 });
    const progress = targetProgress(accountPerformance(jpy, totals({ netPnlMinor: 100_000 })), jpy.rules)!;
    assert.equal(progress.target.currency, "JPY");
    assert.equal(progress.made.currency, "JPY");
  });
});

/*
 * What is left before the configured maximum loss — from realised results only.
 *
 * Not drawdown. Vertsai keeps no equity curve, so it cannot know how far an account fell
 * inside a day or how far an open position was down before it closed.
 */
describe("the realised cushion before a maximum loss", () => {
  const rules = (over: Partial<NonNullable<TradingAccount["rules"]>> = {}) => ({
    profitTargetMinor: null, maxLossMinor: 250_000, dailyLossLimitMinor: null, minTradingDays: null,
    ...over,
  });

  it("grows with profit and shrinks with loss", () => {
    const up = realisedCushion(accountPerformance(account(), totals({ netPnlMinor: 50_000 })), rules())!;
    assert.equal(up.remaining.minor, 300_000);
    assert.equal(up.exceeded, false);

    const down = realisedCushion(accountPerformance(account(), totals({ netPnlMinor: -100_000 })), rules())!;
    assert.equal(down.remaining.minor, 150_000);
    assert.equal(down.exceeded, false);
  });

  it("reports the overshoot as a magnitude once the limit is passed", () => {
    const over = realisedCushion(accountPerformance(account(), totals({ netPnlMinor: -400_000 })), rules())!;
    assert.equal(over.exceeded, true);
    assert.equal(over.remaining.minor, 150_000, "how far beyond, not a negative cushion");
  });

  it("has nothing to say without a configured maximum loss", () => {
    assert.equal(realisedCushion(accountPerformance(account(), NO_TRADES), null), null);
    assert.equal(realisedCushion(accountPerformance(account(), NO_TRADES), rules({ maxLossMinor: null })), null);
  });

  it("says nothing at all when the totals could not be read", () => {
    assert.equal(realisedCushion(accountPerformance(account(), UNAVAILABLE_TOTALS), rules()), null);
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
    assert.match(page, /No trade totals or current balance have been assumed/);
    assert.match(page, /summary\.netPnl \? formatPnl\(summary\.netPnl\) : "—"/);
    assert.match(page, /summary\.trades === null \? "—" : String\(summary\.trades\)/);
  });

  /*
   * The dashboard's Win Rate card prints formatWinRate(summary.winRate) directly rather
   * than branching on the status itself — so no-trades, all-breakeven and unavailable
   * cannot be confused with each other in the page, because the page never re-derives
   * that distinction. formatWinRate's own tests above cover what each status renders as.
   */
  it("hands the whole win-rate result to the one function that knows what each status means", () => {
    assert.match(page, /value: formatWinRate\(summary\.winRate\)/);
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
    rules: { profitTargetMinor: 300_000, maxLossMinor: 200_000, dailyLossLimitMinor: null, minTradingDays: null },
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
