import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  compareMonths,
  monthSetups,
  monthStats,
  monthWeekdays,
  pnlCurve,
  recentMonths,
  sideSplit,
} from "../lib/trading/calendar-stats.ts";
import type { Trade } from "../lib/trading/trades.ts";

/* A Trade carrying only what the Stats derivations read. */
function trade(
  tradingDay: string,
  netPnlMinor: number,
  extra: Partial<{ status: "open" | "closed"; direction: "long" | "short"; setupId: string }> = {},
): Trade {
  return {
    id: `${tradingDay}-${netPnlMinor}-${Math.random()}`,
    tradingDay,
    netPnlMinor,
    currency: "USD",
    status: extra.status ?? "closed",
    direction: extra.direction ?? "long",
    setup: extra.setupId ? { setupId: extra.setupId, revision: 1 } : null,
  } as unknown as Trade;
}

const SEP = [
  trade("2026-09-16", -30_000),
  trade("2026-09-16", 10_000),
  trade("2026-09-18", 60_000, { direction: "short" }),
  trade("2026-09-18", -5_000),
  trade("2026-09-21", 0),
  trade("2026-09-22", 20_000, { status: "open" }),
];

describe("the selected month", () => {
  const stats = monthStats("2026-09", SEP);

  it("totals the month from the canonical trade results", () => {
    assert.equal(stats.totals.netPnlMinor, 55_000);
    assert.equal(stats.totals.trades, 6);
  });

  it("uses the existing win-rate rule: closed winners over closed winners plus losers", () => {
    /* 2 winners (10,000 and 60,000), 2 losers; the $0 and the open trade are neither. */
    assert.equal(stats.winRate, 0.5);
  });

  it("uses the existing profit-factor rule over the same gross figures", () => {
    assert.equal(stats.profitFactor.status, "available");
    /* Gross profit includes the open trade's realised 20,000, as Calendar's totals do. */
    assert.equal(stats.profitFactor.status === "available" && stats.profitFactor.value, 90_000 / 35_000);
  });

  it("averages winning and losing trades, the loss as a negative amount", () => {
    assert.equal(stats.avgWinMinor, 35_000);
    assert.equal(stats.avgLossMinor, -17_500);
  });

  it("takes the best and worst from daily totals, not single trades", () => {
    assert.equal(stats.bestDay?.tradingDay, "2026-09-18");
    assert.equal(stats.bestDay?.netPnlMinor, 55_000);
    assert.equal(stats.worstDay?.tradingDay, "2026-09-16");
    assert.equal(stats.worstDay?.netPnlMinor, -20_000);
  });

  it("counts green days over days that were traded, never calendar days", () => {
    assert.equal(stats.tradedDays, 4);
    assert.equal(stats.greenDays, 2, "the $0 day is neither green nor red");
    assert.equal(stats.avgTradesPerDay, 6 / 4);
  });

  it("withholds a worst day when no day lost, and a best day when no day made money", () => {
    const allGreen = monthStats("2026-09", [trade("2026-09-01", 100), trade("2026-09-02", 200)]);
    assert.equal(allGreen.worstDay, null);
    assert.equal(allGreen.bestDay?.netPnlMinor, 200);
    const allRed = monthStats("2026-09", [trade("2026-09-01", -100)]);
    assert.equal(allRed.bestDay, null);
  });

  it("describes an empty month truthfully", () => {
    const empty = monthStats("2026-09", []);
    assert.equal(empty.totals.trades, 0);
    assert.equal(empty.winRate, null);
    assert.equal(empty.profitFactor.status, "no-trades");
    assert.equal(empty.avgWinMinor, null);
    assert.equal(empty.avgTradesPerDay, null);
  });

  it("ignores trades outside the month", () => {
    assert.equal(monthStats("2026-09", [trade("2026-08-31", 999)]).totals.trades, 0);
  });
});

describe("against the previous month", () => {
  const current = monthStats("2026-09", SEP);

  it("compares each metric only in a meaningful unit", () => {
    const previous = monthStats("2026-08", [trade("2026-08-10", 10_000), trade("2026-08-11", -10_000)]);
    const c = compareMonths(current, previous);
    assert.equal(c.pnlDeltaMinor, 55_000);
    assert.equal(c.tradesChange, (6 - 2) / 2);
    assert.equal(c.winRateDeltaPoints, 0);
    assert.ok(c.profitFactorDelta !== null);
  });

  it("gives no percentage when the previous month had no trades", () => {
    const c = compareMonths(current, monthStats("2026-08", []));
    assert.equal(c.tradesChange, null);
    assert.equal(c.winRateDeltaPoints, null);
    assert.equal(c.profitFactorDelta, null);
    assert.equal(c.pnlDeltaMinor, 55_000);
  });

  it("gives nothing at all when the previous month could not be read", () => {
    assert.deepEqual(compareMonths(current, null), {
      pnlDeltaMinor: null,
      tradesChange: null,
      winRateDeltaPoints: null,
      profitFactorDelta: null,
    });
  });
});

describe("recent months, from the day rollups", () => {
  const days = [
    { tradingDay: "2026-05-04", netPnlMinor: 1_000 },
    { tradingDay: "2026-05-05", netPnlMinor: -400 },
    { tradingDay: "2026-09-16", netPnlMinor: 2_500 },
  ];

  it("sums each month and marks untraded months as empty, not zero", () => {
    const months = recentMonths("2026-09", { days, truncated: false });
    assert.deepEqual(months.map((m) => m.month), ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]);
    assert.deepEqual(months[1], { month: "2026-05", status: "traded", netPnlMinor: 600 });
    assert.equal(months[2]!.status, "empty");
    assert.deepEqual(months[5], { month: "2026-09", status: "traded", netPnlMinor: 2_500 });
  });

  it("calls a month older than a truncated history unknown", () => {
    const months = recentMonths("2026-09", { days, truncated: true });
    assert.equal(months[0]!.status, "unknown", "April precedes the earliest day returned");
    assert.equal(months[2]!.status, "empty", "June is within the history and simply untraded");
  });
});

describe("the curve, the week, the setups and the sides", () => {
  const stats = monthStats("2026-09", SEP);

  it("accumulates realised P&L from zero, one point per traded day", () => {
    const curve = pnlCurve(stats.days);
    assert.deepEqual(curve.map((p) => [p.day, p.cumulativeMinor]), [[16, -20_000], [18, 35_000], [21, 35_000], [22, 55_000]]);
  });

  it("shows Monday to Friday, and a weekend day only if it was traded", () => {
    assert.deepEqual(monthWeekdays(stats.days).map((d) => d.day), ["Mon", "Tue", "Wed", "Thu", "Fri"]);
    const withSat = monthStats("2026-09", [trade("2026-09-19", 100)]);
    assert.deepEqual(monthWeekdays(withSat.days).map((d) => d.day), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  });

  it("totals setups the trades carry and leaves untagged trades out", () => {
    const rows = monthSetups(
      "2026-09",
      [trade("2026-09-01", 500, { setupId: "a" }), trade("2026-09-02", -200, { setupId: "a" }), trade("2026-09-03", 900)],
      new Map([["a", "Lshape"]]),
    );
    assert.deepEqual(rows, [{ setupId: "a", name: "Lshape", netPnlMinor: 300, trades: 2 }]);
  });

  it("splits long and short from the canonical direction", () => {
    assert.deepEqual(sideSplit("2026-09", SEP), { long: 5, short: 1, other: 0, total: 6 });
  });
});
