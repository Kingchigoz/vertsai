import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  aggregateDays,
  buildCalendarFinancials,
  calendarTradeRanges,
  dayOutcome,
  weekSummaries,
  isMonthKey,
  monthBounds,
  monthGrid,
  monthOf,
  isNoTradeDay,
  isWeekend,
  monthTotals,
  shiftMonth,
} from "../lib/trading/calendar.ts";
import type { Trade } from "../lib/trading/trades.ts";

/*
 * The calendar's whole job is to put a trade on the right square and add its money to the
 * right day. Everything else is presentation. These are the two things that can be wrong
 * silently, so they are what is tested.
 */

const trade = (
  tradingDay: string,
  netPnlMinor: number,
  status: "open" | "closed" = "closed",
  currency = "CAD",
): Trade =>
  ({ tradingDay, netPnlMinor, status, currency }) as unknown as Trade;

describe("months", () => {
  it("recognises a month key and rejects an impossible one", () => {
    assert.equal(isMonthKey("2026-01"), true);
    assert.equal(isMonthKey("2026-12"), true);
    assert.equal(isMonthKey("2026-13"), false);
    assert.equal(isMonthKey("2026-00"), false);
    assert.equal(isMonthKey("2026-1"), false);
    assert.equal(isMonthKey("0000-01"), false);
    assert.equal(isMonthKey("0099-12"), false);
    assert.equal(isMonthKey(""), false);
  });

  it("steps across a year boundary in both directions", () => {
    assert.equal(shiftMonth("2026-01", -1), "2025-12");
    assert.equal(shiftMonth("2025-12", 1), "2026-01");
    assert.equal(shiftMonth("2026-06", 12), "2027-06");
  });

  /* A month's last day is found by asking for day 0 of the next one, so February is free. */
  it("bounds a month including the leap day", () => {
    assert.deepEqual(monthBounds("2024-02"), { from: "2024-02-01", to: "2024-02-29" });
    assert.deepEqual(monthBounds("2025-02"), { from: "2025-02-01", to: "2025-02-28" });
    assert.deepEqual(monthBounds("2026-01"), { from: "2026-01-01", to: "2026-01-31" });
  });

  it("reads the month off a trading day", () => {
    assert.equal(monthOf("2026-03-04"), "2026-03");
    assert.equal(monthOf("not-a-day"), null);
  });
});

describe("the grid", () => {
  it("separates the displayed month from only the neighboring dates its rows borrow", () => {
    assert.deepEqual(calendarTradeRanges("2026-09"), {
      month: { from: "2026-09-01", to: "2026-09-30" },
      leadingEdge: { from: "2026-08-30", to: "2026-08-31" },
      trailingEdge: { from: "2026-10-01", to: "2026-10-03" },
    });

    assert.deepEqual(calendarTradeRanges("2026-02"), {
      month: { from: "2026-02-01", to: "2026-02-28" },
      leadingEdge: null,
      trailingEdge: null,
    });
  });

  it("is whole weeks, Sunday first, with the month in the right columns", () => {
    const weeks = monthGrid("2026-03");

    for (const week of weeks) assert.equal(week.length, 7);

    /* 1 March 2026 is a Sunday, so it must be the first cell of the first row. */
    assert.equal(weeks[0][0].tradingDay, "2026-03-01");
    assert.equal(weeks[0][0].inMonth, true);

    const last = weeks.at(-1) as { tradingDay: string; inMonth: boolean }[];
    assert.equal(last.some((cell) => cell.inMonth), true, "last row still holds the month");
  });

  it("borrows real dates from the neighbouring months rather than leaving holes", () => {
    /* 1 April 2026 is a Wednesday: the row opens on 29 March. */
    const weeks = monthGrid("2026-04");
    assert.equal(weeks[0][0].tradingDay, "2026-03-29");
    assert.equal(weeks[0][0].inMonth, false);
    assert.equal(weeks[0][3].tradingDay, "2026-04-01");
    assert.equal(weeks[0][3].inMonth, true);
  });

  it("covers every day of the month exactly once", () => {
    for (const month of ["2026-02", "2026-05", "2024-02", "2026-08"]) {
      const inMonth = monthGrid(month)
        .flat()
        .filter((cell) => cell.inMonth)
        .map((cell) => cell.tradingDay);

      const bounds = monthBounds(month);
      const expected = Number((bounds as { to: string }).to.slice(8, 10));

      assert.equal(inMonth.length, expected, `${month} has ${expected} days`);
      assert.equal(new Set(inMonth).size, expected, `${month} repeats no day`);
    }
  });

  /* A month that fits in five rows must not render a sixth of nothing. */
  it("drops a trailing row that holds none of the month", () => {
    const weeks = monthGrid("2026-02"); // Feb 2026 starts Sunday, 28 days: exactly four weeks.
    assert.equal(weeks.every((week) => week.some((cell) => cell.inMonth)), true);
  });
});

describe("what a day came to", () => {
  it("sums the canonical net P&L onto the trade's own trading day", () => {
    const days = aggregateDays([
      trade("2026-03-02", 12_500),
      trade("2026-03-02", -4_000),
      trade("2026-03-05", 7_250),
    ]);

    assert.equal(days.get("2026-03-02")?.netPnlMinor, 8_500);
    assert.equal(days.get("2026-03-02")?.trades, 2);
    assert.equal(days.get("2026-03-02")?.winning, 1);
    assert.equal(days.get("2026-03-02")?.losing, 1);
    assert.equal(days.get("2026-03-05")?.netPnlMinor, 7_250);
  });

  it("uses canonical realised P&L and fees from open and partially closed trades", () => {
    const days = aggregateDays([
      trade("2026-03-02", -200, "open"),
      trade("2026-03-02", 24_750, "open"),
    ]);
    const day = days.get("2026-03-02");

    assert.equal(day?.trades, 2);
    assert.equal(day?.open, 2);
    assert.equal(day?.netPnlMinor, 24_550);
    assert.equal(day?.winning, 0, "an unfinished position is not yet a winning Trade");
    assert.equal(day?.losing, 0, "fees on an unfinished position do not make it a losing Trade");
  });

  it("classifies only finished outcomes while leaving breakeven out of both counts", () => {
    const days = aggregateDays([
      trade("2026-03-02", 500, "closed"),
      trade("2026-03-02", -200, "closed"),
      trade("2026-03-02", 0, "closed"),
      trade("2026-03-02", 900, "open"),
    ]);
    const day = days.get("2026-03-02");

    assert.equal(day?.trades, 4);
    assert.equal(day?.winning, 1);
    assert.equal(day?.losing, 1);
    assert.equal(day?.open, 1);
    assert.equal(day?.netPnlMinor, 1_200);
  });

  it("refuses mixed currencies and unsafe monthly money rather than corrupting totals", () => {
    assert.throws(
      () => aggregateDays([trade("2026-03-02", 100, "closed", "CAD"), trade("2026-03-02", 100, "closed", "USD")]),
      /Refusing to add/u,
    );

    const days = new Map([
      ["2026-03-02", { tradingDay: "2026-03-02", currency: "CAD", netPnlMinor: Number.MAX_SAFE_INTEGER, trades: 1, winning: 1, losing: 0, open: 0, grossProfitMinor: Number.MAX_SAFE_INTEGER, grossLossMinor: 0 }],
      ["2026-03-03", { tradingDay: "2026-03-03", currency: "CAD", netPnlMinor: 1, trades: 1, winning: 1, losing: 0, open: 0, grossProfitMinor: 1, grossLossMinor: 0 }],
    ]);
    assert.throws(() => monthTotals("2026-03", days), /safe integer range/u);
  });

  it("gives a day that netted exactly nothing its own outcome", () => {
    assert.equal(dayOutcome(1), "profit");
    assert.equal(dayOutcome(-1), "loss");
    assert.equal(dayOutcome(0), "scratch");
  });

  it("ignores a record whose trading day is not a date", () => {
    const days = aggregateDays([trade("", 500), trade("2026-13-40", 500)]);
    assert.equal(days.size, 0);
  });

  it("totals only the days belonging to the month asked for", () => {
    const days = aggregateDays([
      trade("2026-03-31", 1_000),
      trade("2026-04-01", 5_000),
      trade("2026-04-02", -2_000),
    ]);

    const totals = monthTotals("2026-04", days);
    assert.equal(totals.netPnlMinor, 3_000);
    assert.equal(totals.tradedDays, 2);
    assert.equal(totals.trades, 2);
    assert.equal(totals.winning, 1);
    assert.equal(totals.losing, 1);
  });

  it("reports an untraded month as empty rather than as zero days of zero", () => {
    const totals = monthTotals("2026-04", aggregateDays([]));
    assert.equal(totals.tradedDays, 0);
    assert.equal(totals.trades, 0);
    assert.equal(totals.netPnlMinor, 0);
  });
});

/*
 * ─── Which empty days the product is willing to call "no trades" ───────────────────
 *
 * The rule is the account's own trading life: between its first and last trade it was
 * demonstrably in play, so an empty day there is a choice. Outside it, the account simply
 * was not running, and an empty day means nothing. This is the whole of the claim, so
 * these are the cases that matter.
 */
describe("days the account traded through and did not trade", () => {
  const span = { first: "2026-03-03", last: "2026-03-20" };
  const days = aggregateDays([trade("2026-03-03", 1_000), trade("2026-03-20", -500)]);

  it("marks an empty day inside the span", () => {
    assert.equal(isNoTradeDay("2026-03-10", days, span), true);
  });

  it("never marks a day that has trades", () => {
    assert.equal(isNoTradeDay("2026-03-03", days, span), false);
    assert.equal(isNoTradeDay("2026-03-20", days, span), false);
  });

  it("includes the span's own endpoints in the range", () => {
    const empty = aggregateDays([]);
    assert.equal(isNoTradeDay("2026-03-03", empty, span), true);
    assert.equal(isNoTradeDay("2026-03-20", empty, span), true);
  });

  /* Before the account started and after it stopped, an empty day says nothing. */
  it("does not mark a day before the first trade or after the last", () => {
    assert.equal(isNoTradeDay("2026-03-02", days, span), false);
    assert.equal(isNoTradeDay("2026-03-21", days, span), false);
    assert.equal(isNoTradeDay("2025-12-25", days, span), false);
  });

  /*
   * A future date cannot be inside the span, because no trade can be later than the last
   * one. This is a property of the rule rather than a separate check.
   */
  it("cannot mark a future date, because nothing is later than the last trade", () => {
    assert.equal(isNoTradeDay("2027-06-01", days, span), false);
  });

  it("marks nothing at all for an account that has never traded", () => {
    assert.equal(isNoTradeDay("2026-03-10", aggregateDays([]), null), false);
  });

  it("refuses a value that is not a date", () => {
    assert.equal(isNoTradeDay("2026-13-40", days, span), false);
    assert.equal(isNoTradeDay("", days, span), false);
  });

  /*
   * A quiet weekend is not a day a trader passed up. Excluding it is a property of the
   * date, so it needs no market calendar — unlike a holiday, which is still counted and
   * remains the honest limit of this rule.
   */
  it("never marks a Saturday or a Sunday, even inside the span", () => {
    /* 7 March 2026 is a Saturday; the 8th is a Sunday. Both sit inside the span. */
    assert.equal(isWeekend("2026-03-07"), true);
    assert.equal(isWeekend("2026-03-08"), true);
    assert.equal(isNoTradeDay("2026-03-07", days, span), false);
    assert.equal(isNoTradeDay("2026-03-08", days, span), false);
  });

  it("still marks the weekdays around that weekend", () => {
    assert.equal(isNoTradeDay("2026-03-06", days, span), true, "Friday");
    assert.equal(isNoTradeDay("2026-03-09", days, span), true, "Monday");
  });

  /*
   * Excluding a weekend from the classification must not hide anything real. A weekend
   * that actually holds a trade is aggregated and rendered exactly as any other day; the
   * only thing it loses is a label it had no business carrying.
   */
  it("leaves a weekend that really was traded completely unaffected", () => {
    const weekendTraded = aggregateDays([trade("2026-03-07", 4_200)]);
    assert.equal(weekendTraded.get("2026-03-07")?.netPnlMinor, 4_200);
    assert.equal(weekendTraded.get("2026-03-07")?.trades, 1);
    assert.equal(isNoTradeDay("2026-03-07", weekendTraded, span), false);
  });

  it("knows a weekday is not a weekend, and refuses a non-date", () => {
    assert.equal(isWeekend("2026-03-06"), false);
    assert.equal(isWeekend("2026-13-40"), false);
  });
});

/*
 * ─── What the month rail adds up ───────────────────────────────────────────────────
 *
 * Month stats and the weekly breakdown are summed from the same day aggregates the grid is
 * drawn from. These are the sums that could be silently wrong: a week that stops at the
 * month edge, a gross pair that disagrees with the net beside it, a row whose boundaries
 * drift away from the calendar the trader is reading them off.
 */
describe("the month rail's figures", () => {
  /* September 2026 runs Tue 1 – Wed 30, so its grid reaches back to Aug 30 and on to Oct 3. */
  const days = aggregateDays([
    trade("2026-08-31", 1_000), // first row, previous month
    trade("2026-09-15", 2_000),
    trade("2026-09-15", -500),
    trade("2026-09-16", -1_500),
    trade("2026-09-28", 4_000),
    trade("2026-10-01", 250), // last row, next month
  ]);

  it("keeps an 8,000-trade month complete while admitting edges only to their weeks", () => {
    const monthTrades = Array.from({ length: 8_000 }, () => trade("2026-09-15", 1));
    const financials = buildCalendarFinancials("2026-09", {
      month: { status: "complete", trades: monthTrades },
      leadingEdge: { status: "complete", trades: [trade("2026-08-31", 2_000)] },
      trailingEdge: { status: "complete", trades: [trade("2026-10-01", 3_000)] },
    });

    assert.equal(financials.monthAvailable, true);
    assert.equal(financials.totals.trades, 8_000);
    assert.equal(financials.totals.netPnlMinor, 8_000);
    assert.equal(financials.days.has("2026-08-31"), false, "leading edge stays out of grid data");
    assert.equal(financials.days.has("2026-10-01"), false, "trailing edge stays out of grid data");
    assert.equal(financials.weeks[0].netPnlMinor, 2_000, "leading edge enters week one");
    assert.equal(financials.weeks.at(-1)!.netPnlMinor, 3_000, "trailing edge enters the final week");
    assert.equal(financials.weekAvailability.every(Boolean), true);
  });

  it("withholds only the cross-month row whose edge read is incomplete", () => {
    const financials = buildCalendarFinancials("2026-09", {
      month: { status: "complete", trades: [trade("2026-09-02", 500)] },
      leadingEdge: { status: "unavailable" },
      trailingEdge: { status: "complete", trades: [trade("2026-10-01", 250)] },
    });

    assert.equal(financials.monthAvailable, true, "edge failure cannot invalidate Month stats");
    assert.equal(financials.totals.netPnlMinor, 500);
    assert.equal(financials.weekAvailability[0], false, "the incomplete leading row fails closed");
    assert.equal(financials.weekAvailability.slice(1).every(Boolean), true);
    assert.equal(financials.weeks.at(-1)!.netPnlMinor, 250);
  });

  it("keeps Month stats complete when unsafe edge currency makes weekly money unavailable", () => {
    const financials = buildCalendarFinancials("2026-09", {
      month: { status: "complete", trades: [trade("2026-09-01", 500, "closed", "CAD")] },
      leadingEdge: {
        status: "complete",
        trades: [trade("2026-08-31", 250, "closed", "USD")],
      },
      trailingEdge: { status: "complete", trades: [] },
    });

    assert.equal(financials.monthAvailable, true);
    assert.equal(financials.totals.netPnlMinor, 500);
    assert.equal(financials.weekAggregationFailed, true);
    assert.equal(financials.weekAvailability[0], false);
    assert.equal(
      financials.weekAvailability.slice(1).every(Boolean),
      true,
      "an unsafe leading edge cannot suppress unrelated rows",
    );
  });

  it("splits winners from losers without losing the net between them", () => {
    const day = days.get("2026-09-15")!;
    assert.equal(day.grossProfitMinor, 2_000);
    assert.equal(day.grossLossMinor, 500, "a loss is carried as a positive magnitude");
    assert.equal(day.netPnlMinor, 1_500, "the net is still their difference");
  });

  /* An open trade's realised result is in the net, so it must be in the gross pair too. */
  it("counts an open trade's realised result on the side its sign puts it", () => {
    const open = aggregateDays([trade("2026-09-15", -800, "open")]).get("2026-09-15")!;
    assert.equal(open.grossLossMinor, 800);
    assert.equal(open.netPnlMinor, -800);
    assert.equal(open.losing, 0, "but it is not yet a losing trade");
    assert.equal(open.open, 1);
  });

  it("totals the month from its own days and no others", () => {
    const month = monthTotals("2026-09", days);
    assert.equal(month.netPnlMinor, 2_000 - 500 - 1_500 + 4_000);
    assert.equal(month.trades, 4, "August's and October's trades are not September's");
    assert.equal(month.grossProfitMinor, 6_000);
    assert.equal(month.grossLossMinor, 2_000);
  });

  it("gives one week per row of the calendar, on the row's own dates", () => {
    const weeks = weekSummaries("2026-09", days);
    const grid = monthGrid("2026-09");

    assert.equal(weeks.length, grid.length, "a week for every row and no more");
    weeks.forEach((week, index) => {
      assert.equal(week.index, index + 1);
      assert.equal(week.from, grid[index][0].tradingDay, "the row's first cell");
      assert.equal(week.to, grid[index].at(-1)!.tradingDay, "the row's last cell");
    });
  });

  /*
   * The reason the page reads across the grid rather than the month: a row that starts in
   * August is still that row, and summing only its September part would be a short total
   * printed as a week.
   */
  it("counts the neighbouring month's days that share a row", () => {
    const weeks = weekSummaries("2026-09", days);

    const first = weeks[0];
    assert.equal(first.from, "2026-08-30");
    assert.equal(first.netPnlMinor, 1_000, "August 31 belongs to this row");
    assert.equal(first.trades, 1);
    assert.equal(first.tradedDays, 1);

    const last = weeks.at(-1)!;
    assert.equal(last.to, "2026-10-03");
    /* Sep 28 and Oct 1 share this row, so the week is both of them. */
    assert.equal(last.netPnlMinor, 4_000 + 250, "October 1 belongs to this row");
    assert.equal(last.trades, 2);
    assert.equal(last.tradedDays, 2);
  });

  it("reports a week with nothing in it as nothing, not as missing", () => {
    const quiet = weekSummaries("2026-09", days).find((week) => week.from === "2026-09-06")!;
    assert.equal(quiet.netPnlMinor, 0);
    assert.equal(quiet.trades, 0);
    assert.equal(quiet.tradedDays, 0);
  });

  it("counts a day once however many trades it holds", () => {
    const week = weekSummaries("2026-09", days).find((w) => w.from === "2026-09-13")!;
    assert.equal(week.trades, 3, "two on the 15th and one on the 16th");
    assert.equal(week.tradedDays, 2);
  });

  it("draws a week's sign from its own net", () => {
    const weeks = weekSummaries("2026-09", days);
    assert.equal(dayOutcome(weeks[0].netPnlMinor), "profit");
    assert.equal(dayOutcome(weeks.find((w) => w.from === "2026-09-13")!.netPnlMinor), "scratch");
    assert.equal(dayOutcome(weeks.find((w) => w.from === "2026-09-06")!.netPnlMinor), "scratch");
    assert.equal(
      dayOutcome(weekSummaries("2026-09", aggregateDays([trade("2026-09-15", -10)]))[2].netPnlMinor),
      "loss",
    );
  });

  it("refuses to add two currencies into one week", () => {
    const mixed = aggregateDays([trade("2026-09-15", 100, "closed", "CAD")]);
    mixed.set("2026-09-16", {
      tradingDay: "2026-09-16",
      currency: "USD",
      netPnlMinor: 100,
      trades: 1,
      winning: 1,
      losing: 0,
      open: 0,
      grossProfitMinor: 100,
      grossLossMinor: 0,
    });

    assert.throws(() => weekSummaries("2026-09", mixed));
  });
});
