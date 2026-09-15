import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  EMPTY_DAY,
  applyDayDelta,
  dayDeltas,
  dayKey,
  tradingDaysProgress,
  accountTradingDaysState,
  type DayContribution,
} from "../lib/trading/account-days.ts";

const on = (accountId: string, tradingDay: string, netPnlMinor: number): DayContribution => ({
  accountId,
  tradingDay,
  netPnlMinor,
});

/*
 * The whole of the rollup's maintenance is these deltas. If they are right, a trade
 * created, edited, refiled, moved or deleted leaves the days correct — and if they are
 * wrong, no amount of care in the repository saves it.
 */
describe("what one trade write does to the days", () => {
  it("adds a trade to its day", () => {
    assert.deepEqual(dayDeltas(null, on("a", "2026-03-10", 5_000)), [
      { accountId: "a", tradingDay: "2026-03-10", netPnlMinor: 5_000, trades: 1 },
    ]);
  });

  it("takes a deleted trade back off it", () => {
    assert.deepEqual(dayDeltas(on("a", "2026-03-10", 5_000), null), [
      { accountId: "a", tradingDay: "2026-03-10", netPnlMinor: -5_000, trades: -1 },
    ]);
  });

  /* An edit that moved nothing must not write to the day document at all. */
  it("writes nothing when an edit changed neither the day nor the money", () => {
    assert.deepEqual(dayDeltas(on("a", "2026-03-10", 5_000), on("a", "2026-03-10", 5_000)), []);
  });

  it("nets an edit that changed only the result into one delta", () => {
    assert.deepEqual(dayDeltas(on("a", "2026-03-10", 5_000), on("a", "2026-03-10", -2_000)), [
      { accountId: "a", tradingDay: "2026-03-10", netPnlMinor: -7_000, trades: 0 },
    ]);
  });

  it("moves a trade from one day to another", () => {
    const deltas = dayDeltas(on("a", "2026-03-10", 5_000), on("a", "2026-03-11", 5_000));
    assert.deepEqual(deltas, [
      { accountId: "a", tradingDay: "2026-03-10", netPnlMinor: -5_000, trades: -1 },
      { accountId: "a", tradingDay: "2026-03-11", netPnlMinor: 5_000, trades: 1 },
    ]);
  });

  it("moves a trade refiled to another account", () => {
    const deltas = dayDeltas(on("a", "2026-03-10", 5_000), on("b", "2026-03-10", 5_000));
    assert.deepEqual(deltas.map((d) => [d.accountId, d.trades]), [["a", -1], ["b", 1]]);
  });

  it("handles a trade that moved account and day and result at once", () => {
    const deltas = dayDeltas(on("a", "2026-03-10", 5_000), on("b", "2026-03-11", -1_000));
    assert.deepEqual(deltas, [
      { accountId: "a", tradingDay: "2026-03-10", netPnlMinor: -5_000, trades: -1 },
      { accountId: "b", tradingDay: "2026-03-11", netPnlMinor: -1_000, trades: 1 },
    ]);
  });

  it("keys a day by its account and its date", () => {
    assert.equal(dayKey("a", "2026-03-10"), "a/2026-03-10");
    assert.notEqual(dayKey("a", "2026-03-10"), dayKey("b", "2026-03-10"));
  });
});

describe("what a day becomes", () => {
  it("accumulates trades and their results", () => {
    const one = applyDayDelta(EMPTY_DAY, { accountId: "a", tradingDay: "d", netPnlMinor: 5_000, trades: 1 });
    assert.deepEqual(one, { netPnlMinor: 5_000, trades: 1 });

    const two = applyDayDelta(one!, { accountId: "a", tradingDay: "d", netPnlMinor: -2_000, trades: 1 });
    assert.deepEqual(two, { netPnlMinor: 3_000, trades: 2 });
  });

  /*
   * The count of day documents is the count of days traded, so a day whose last trade
   * was deleted must stop existing — otherwise deleting a trade would leave the trader
   * credited with a day they no longer traded.
   */
  it("stops existing when its last trade goes", () => {
    const day = { netPnlMinor: 5_000, trades: 1 };
    assert.equal(applyDayDelta(day, { accountId: "a", tradingDay: "d", netPnlMinor: -5_000, trades: -1 }), null);
  });

  it("refuses an underflow instead of corrupting an allegedly complete generation", () => {
    assert.throws(
      () => applyDayDelta(EMPTY_DAY, {
        accountId: "a", tradingDay: "d", netPnlMinor: -5_000, trades: -1,
      }),
      /trade count would become invalid/,
    );
  });

  it("refuses a total that would leave the safe integer range", () => {
    assert.throws(
      () =>
        applyDayDelta(
          { netPnlMinor: Number.MAX_SAFE_INTEGER, trades: 1 },
          { accountId: "a", tradingDay: "d", netPnlMinor: Number.MAX_SAFE_INTEGER, trades: 1 },
        ),
      /safe integer/,
    );
  });
});

describe("progress toward a minimum number of trading days", () => {
  it("counts days traded against days required", () => {
    const progress = tradingDaysProgress(7, 30);
    assert.equal(progress.traded, 7);
    assert.equal(progress.required, 30);
    assert.equal(progress.remaining, 23);
    assert.equal(progress.met, false);
    assert.ok(Math.abs(progress.fraction - 7 / 30) < 1e-9);
  });

  it("is met once the days are there, and does not go past done", () => {
    for (const traded of [30, 31, 400]) {
      const progress = tradingDaysProgress(traded, 30);
      assert.equal(progress.met, true, String(traded));
      assert.equal(progress.fraction, 1, String(traded));
      assert.equal(progress.remaining, 0, String(traded));
    }
  });

  it("is never negative and never divides by nothing", () => {
    assert.equal(tradingDaysProgress(0, 0).fraction, 1);
    assert.equal(tradingDaysProgress(0, 0).met, true);
    assert.equal(tradingDaysProgress(0, 5).remaining, 5);
    assert.equal(tradingDaysProgress(0, 5).fraction, 0);
  });

  it("distinguishes real zero, legacy rebuilds, and unavailable reads", () => {
    assert.deepEqual(accountTradingDaysState(0, false, null), {
      status: "available", days: 0,
    });
    assert.deepEqual(accountTradingDaysState(4, false, null), {
      status: "rebuild-required", days: null,
    });
    assert.deepEqual(accountTradingDaysState(4, true, null), {
      status: "unavailable", days: null,
    });
    assert.deepEqual(accountTradingDaysState(null, true, 2), {
      status: "unavailable", days: null,
    });
    assert.deepEqual(accountTradingDaysState(4, true, 2), {
      status: "available", days: 2,
    });
  });

  it("refuses an impossible published count and asks for a rebuild", () => {
    for (const count of [0, -1, 4, Number.MAX_SAFE_INTEGER + 1]) {
      assert.deepEqual(accountTradingDaysState(3, true, count), {
        status: "rebuild-required", days: null,
      });
    }
  });
});
