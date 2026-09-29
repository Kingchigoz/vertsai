import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  SETUP_STATS_CAP,
  boundSetupPerformance,
  boundedTradeCount,
  setupPerformance,
} from "../lib/trading/playbook-stats.ts";

type T = Parameters<typeof setupPerformance>[0][number];

let n = 0;
const trade = (netPnlMinor: number, extra: Partial<T> = {}): T => ({
  id: `t${++n}`,
  status: "closed",
  netPnlMinor,
  currency: "USD",
  tradingDay: "2026-09-01",
  openedAt: "2026-09-01T14:00:00.000Z",
  closedAt: "2026-09-01T15:00:00.000Z",
  ...extra,
});

/*
 * A setup's performance, from its own trades, with the same definitions the Calendar uses,
 * and without ever adding one currency to another.
 */
describe("a setup's performance", () => {
  it("is empty and undecided with no trades", () => {
    const stats = setupPerformance([]);
    assert.equal(stats.trades, 0);
    assert.equal(stats.winRate, null);
    assert.equal(stats.single, null);
  });

  it("counts only closed trades as wins and losses, and a flat trade as neither", () => {
    const stats = setupPerformance([trade(500), trade(-200), trade(0), trade(900, { status: "open", closedAt: null })]);
    assert.equal(stats.trades, 4);
    assert.equal(stats.winning, 1);
    assert.equal(stats.losing, 1);
    assert.equal(stats.winRate, 0.5);
  });

  it("gives money in one currency, with the Calendar's profit factor", () => {
    const stats = setupPerformance([trade(600), trade(-200), trade(-100)]);
    const one = stats.single!;
    assert.equal(one.netPnlMinor, 300);
    assert.equal(one.avgTradeMinor, 100);
    assert.equal(one.avgWinMinor, 600);
    assert.equal(one.avgLossMinor, -150);
    assert.equal(one.profitFactor.status, "available");
    assert.equal(one.profitFactor.status === "available" && one.profitFactor.value, 2);
  });

  it("draws the running result oldest first, whatever order the trades arrive in", () => {
    const stats = setupPerformance([
      trade(-50, { tradingDay: "2026-09-03" }),
      trade(100, { tradingDay: "2026-09-01" }),
      trade(20, { tradingDay: "2026-09-02" }),
    ]);
    assert.deepEqual(stats.single!.curve, [100, 120, 70]);
  });

  it("keeps each currency's money apart and offers no single figure across them", () => {
    const stats = setupPerformance([trade(1000), trade(-400, { currency: "EUR" }), trade(300)]);
    assert.equal(stats.single, null);
    assert.deepEqual(
      stats.currencies.map((c) => [c.currency, c.trades, c.netPnlMinor]),
      [["USD", 2, 1300], ["EUR", 1, -400]],
    );
    // Counting is sound across currencies.
    assert.equal(stats.trades, 3);
    assert.equal(stats.winRate, 2 / 3);
  });

  it("withholds a currency whose total cannot be represented exactly", () => {
    const stats = setupPerformance([trade(Number.MAX_SAFE_INTEGER), trade(Number.MAX_SAFE_INTEGER)]);
    assert.equal(stats.single, null);
    assert.equal(stats.currencies.length, 0);
  });
});

/*
 * The Playbook reads at most SETUP_STATS_CAP trades a setup, asking for one more. Up to the
 * cap the figures are the whole record; one past it, nothing monetary or proportional is
 * computed, and the count says only "more than the cap".
 */
describe("a setup's performance at the read bound", () => {
  const many = (count: number, currency: (index: number) => string = () => "USD") =>
    Array.from({ length: count }, (_, index) => trade(index % 3 === 0 ? -200 : 300, { currency: currency(index) }));

  it("is capped at 1,000 trades", () => {
    assert.equal(SETUP_STATS_CAP, 1000);
  });

  for (const count of [999, 1000]) {
    it(`gives exact figures for ${count.toLocaleString("en-US")} trades`, () => {
      const trades = many(count);
      const read = boundSetupPerformance(trades);
      assert.equal(read.status, "read");
      assert.ok(read.status === "read");
      assert.equal(read.trades.length, count);
      assert.equal(read.stats.trades, count);

      const losers = Math.ceil(count / 3);
      const winners = count - losers;
      assert.equal(read.stats.winning, winners);
      assert.equal(read.stats.losing, losers);
      assert.equal(read.stats.winRate, winners / count);
      assert.equal(read.stats.single!.netPnlMinor, winners * 300 - losers * 200);
      assert.deepEqual(read.stats, setupPerformance(trades));
    });
  }

  it("withholds every figure for 1,001 trades and shows only a bounded count", () => {
    const read = boundSetupPerformance(many(1001));
    assert.equal(read.status, "too-many");
    // No stats object exists to render from: win rate, average, profit factor and net are absent.
    assert.ok(!("stats" in read));
    assert.ok(!("trades" in read));
    assert.equal(read.status === "too-many" && read.recent.length, 20);
    assert.equal(boundedTradeCount(), "1,000+");
  });

  it("derives the bounded count from the cap it is given, not a fixed string", () => {
    assert.equal(boundedTradeCount(250), "250+");
    assert.equal(boundedTradeCount(SETUP_STATS_CAP), `${SETUP_STATS_CAP.toLocaleString("en-US")}+`);
    assert.equal(boundSetupPerformance(many(251), 250).status, "too-many");
    assert.equal(boundSetupPerformance(many(250), 250).status, "read");
  });

  it("still never adds currencies together at the cap", () => {
    const read = boundSetupPerformance(many(1000, (index) => (index % 2 === 0 ? "USD" : "EUR")));
    assert.ok(read.status === "read");
    assert.equal(read.stats.single, null);
    assert.deepEqual(read.stats.currencies.map((c) => [c.currency, c.trades]), [["EUR", 500], ["USD", 500]]);
    assert.equal(read.stats.trades, 1000);
  });

  it("withholds mixed-currency money past the cap too", () => {
    const read = boundSetupPerformance(many(1001, (index) => (index % 2 === 0 ? "USD" : "EUR")));
    assert.equal(read.status, "too-many");
    assert.ok(!("stats" in read));
  });
});
