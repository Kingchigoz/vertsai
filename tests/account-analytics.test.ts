import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  WEEKDAYS,
  cumulativeSeries,
  formatProfitFactor,
  niceScale,
  profitFactor,
  rankSetups,
  ruleLevels,
  tradesInWeekOf,
  weekdayPerformance,
  widestMagnitude,
} from "../lib/trading/account-analytics.ts";

const day = (tradingDay: string, netPnlMinor: number, trades = 1) => ({
  tradingDay,
  netPnlMinor,
  trades,
});

describe("the trading week", () => {
  /*
   * The weekday is read off the civil date rather than through Date(), which would
   * re-interpret an account's own trading day in the server's timezone — and turn a Monday
   * in Edmonton into the Sunday before it for anyone east of it.
   */
  it("reads the weekday from the trading day itself", () => {
    /* 2026-09-14 is a Monday; the four days after it follow in order. */
    const week = weekdayPerformance([
      day("2026-09-14", 100),
      day("2026-09-15", 200),
      day("2026-09-16", 300),
      day("2026-09-17", 400),
      day("2026-09-18", 500),
    ]);
    assert.deepEqual(
      week.filter((result) => !result.untraded).map((result) => result.day),
      ["Mon", "Tue", "Wed", "Thu", "Fri"],
    );
  });

  it("starts the week on Monday, not on Sunday", () => {
    assert.equal(WEEKDAYS[0], "Mon");
    const week = weekdayPerformance([day("2026-09-20", 1)]);
    assert.equal(week.find((result) => !result.untraded)!.day, "Sun");
  });

  it("sums every occurrence of the same weekday", () => {
    const week = weekdayPerformance([day("2026-09-14", 100, 2), day("2026-09-21", 50, 3)]);
    const monday = week.find((result) => result.day === "Mon")!;
    assert.equal(monday.netPnlMinor, 150);
    assert.equal(monday.trades, 5);
  });

  /*
   * A weekday never traded and a weekday that came out flat are different facts. Collapsing
   * them would draw a bar of nought where nothing ever happened, which is a claim.
   */
  it("tells a weekday never traded from one that broke even", () => {
    const week = weekdayPerformance([day("2026-09-16", 0)]);
    assert.equal(week.find((result) => result.day === "Wed")!.untraded, false);
    assert.equal(week.find((result) => result.day === "Thu")!.untraded, true);
  });

  it("ignores a malformed trading day rather than guessing at one", () => {
    const week = weekdayPerformance([day("not-a-day", 999), day("2026-09-14", 100)]);
    assert.equal(week.filter((result) => !result.untraded).length, 1);
  });

  it("counts the trades in the ISO week a day falls in", () => {
    const days = [
      day("2026-09-14", 10, 2),
      day("2026-09-17", 10, 3),
      /* The Monday after — a different ISO week, so not counted. */
      day("2026-09-21", 10, 9),
    ];
    assert.equal(tradesInWeekOf(days, "2026-09-17"), 5);
  });
});

describe("the running result", () => {
  it("accumulates each day onto the last", () => {
    assert.deepEqual(cumulativeSeries([day("a", 100), day("b", -40), day("c", 10)]), [100, 60, 70]);
  });

  it("has nothing to draw for no days", () => {
    assert.deepEqual(cumulativeSeries([]), []);
  });
});

describe("profit factor", () => {
  it("divides what the winners made by what the losers cost", () => {
    const factor = profitFactor({ grossProfitMinor: 30_000, grossLossMinor: 15_000, trades: 9 });
    assert.equal(factor.status, "available");
    assert.equal(formatProfitFactor(factor), "2.00");
  });

  /*
   * Three ways of having no answer, and none of them is nought. An account with no losers
   * has no denominator; one with no trades has not failed to have a factor; a reader that
   * could not be reached has told us nothing. Pro draws all three differently.
   */
  it("refuses to divide by a denominator that does not exist", () => {
    const factor = profitFactor({ grossProfitMinor: 30_000, grossLossMinor: 0, trades: 4 });
    assert.equal(factor.status, "no-losses");
    assert.equal(formatProfitFactor(factor), "—");
  });

  it("says no trades rather than nought", () => {
    assert.equal(profitFactor({ grossProfitMinor: 0, grossLossMinor: 0, trades: 0 }).status, "no-trades");
  });

  it("refuses a figure it cannot trust", () => {
    assert.equal(
      profitFactor({ grossProfitMinor: Number.NaN, grossLossMinor: 10, trades: 2 }).status,
      "unavailable",
    );
  });
});

describe("setups", () => {
  const rows = [
    { setupId: "a", name: "Breakout", netPnlMinor: 100, trades: 2 },
    { setupId: "b", name: "Pullback", netPnlMinor: -900, trades: 5 },
    { setupId: "c", name: "Reversal", netPnlMinor: 400, trades: 3 },
    { setupId: "d", name: "Fade", netPnlMinor: -50, trades: 1 },
  ];

  /* The leak is as worth seeing as the winner, so the rank is by size, not by sign. */
  it("ranks by how much money moved, not by how much was made", () => {
    const { shown } = rankSetups(rows, 4);
    assert.deepEqual(shown.map((row) => row.name), ["Pullback", "Reversal", "Breakout", "Fade"]);
  });

  /* Dropping the tail would flatter the account; it is summed instead. */
  it("gathers everything past the cut rather than dropping it", () => {
    const { shown, other } = rankSetups(rows, 2);
    assert.equal(shown.length, 2);
    assert.equal(other!.name, "Other");
    assert.equal(other!.netPnlMinor, 100 - 50);
    assert.equal(other!.trades, 3);
  });

  it("leaves out a setup nothing was traded on", () => {
    const { shown } = rankSetups([{ setupId: "z", name: "Unused", netPnlMinor: 0, trades: 0 }], 5);
    assert.deepEqual(shown, []);
  });

  it("measures the widest bar by magnitude", () => {
    assert.equal(widestMagnitude([100, -900, 400]), 900);
    assert.equal(widestMagnitude([]), 0);
  });
});

describe("the firm's lines", () => {
  const rules = {
    profitTargetMinor: 300_000,
    maxLossMinor: 150_000,
    dailyLossLimitMinor: 50_000,
    minTradingDays: null,
  };

  /* Ordered as the chart stacks them — target, then the floors — not as the panel lists them. */
  it("places each rule at the account value it sits at", () => {
    const levels = ruleLevels(rules, 5_000_000);
    assert.deepEqual(
      levels.map((level) => [level.key, level.valueMinor]),
      [["target", 5_300_000], ["max", 4_850_000], ["daily", 4_950_000]],
    );
  });

  /* Without an opening the curve is a cumulative result, so the levels read from nought. */
  it("reads the levels from nought where there is no opening balance", () => {
    const levels = ruleLevels(rules, null);
    assert.deepEqual(
      levels.map((level) => level.valueMinor),
      [300_000, -150_000, -50_000],
    );
  });

  it("draws no line for a rule the account does not have", () => {
    assert.deepEqual(ruleLevels({ ...rules, profitTargetMinor: null }, 0).map((l) => l.key), [
      "max",
      "daily",
    ]);
    assert.deepEqual(ruleLevels(null, 0), []);
  });

  it("gives the daily limit its own colour, distinct from a loss", () => {
    const levels = ruleLevels(rules, 0);
    assert.equal(levels.find((level) => level.key === "daily")!.tone, "caution");
    assert.equal(levels.find((level) => level.key === "max")!.tone, "error");
  });
});

describe("the chart's scale", () => {
  it("rounds to figures a trader reads", () => {
    const scale = niceScale([49_483_71, 52_140_08])!;
    assert.ok(scale.min <= 49_483_71 && scale.max >= 52_140_08);
    assert.ok(scale.ticks.every((tick) => Number.isInteger(tick)));
    assert.ok(scale.ticks.length >= 3);
  });

  /* A flat account has no span; given none, the axis would collapse onto one line. */
  it("gives a flat account room on both sides", () => {
    const scale = niceScale([1000, 1000])!;
    assert.ok(scale.min < 1000 && scale.max > 1000);
  });

  it("has no scale for nothing", () => {
    assert.equal(niceScale([]), null);
  });
});

/* ── the two views must not be able to disagree ────────────────────────────────── */

const page = readFileSync(new URL("../app/app/accounts/[accountId]/page.tsx", import.meta.url), "utf8");
const pro = readFileSync(new URL("../components/app/AccountPro.tsx", import.meta.url), "utf8");
const simple = readFileSync(new URL("../components/app/AccountSimple.tsx", import.meta.url), "utf8");
const switchSource = readFileSync(new URL("../components/app/AccountViewSwitch.tsx", import.meta.url), "utf8");

describe("Simple and Pro", () => {
  /*
   * One page, one derivation, two renderings. The moment either view computes a balance for
   * itself they become two products that can be caught disagreeing about the same account.
   */
  it("derives every shared figure once, before the views divide", () => {
    assert.match(page, /const summary = accountPerformance\(account, totals\)/);
    assert.equal(page.match(/accountPerformance\(account, totals\)/g)!.length, 1);
    assert.match(page, /if \(view === "pro"\) \{/);
    /* Both branches are handed the same already-built pieces. */
    for (const shared of ["recent={recentTrades}", "actions={accountActions}", "lineage={lineageSection}", "details={details}"]) {
      assert.ok(page.includes(shared), `${shared} is shared, not rebuilt`);
    }
  });

  it("computes no money of its own in either view", () => {
    for (const [name, source] of [["Pro", pro], ["Simple", simple]] as const) {
      assert.doesNotMatch(source, /netPnlMinor \* |\/ 100\b|Math\.round\([^)]*Minor/, `${name} does arithmetic on money`);
    }
  });

  /*
   * The switch is a link, not a stored preference. It writes nothing, so flipping views
   * cannot touch the account — and a Pro link a trader sends opens on Pro for the reader.
   */
  it("switches by navigating, never by writing", () => {
    assert.match(switchSource, /href=\{href\(option\)\}/);
    assert.match(switchSource, /view=pro/);
    assert.doesNotMatch(switchSource, /useState|localStorage|fetch\(|action=/);
    /* The chosen range travels with it, so flipping back does not reset the reading. */
    assert.match(switchSource, /range=\$\{range\}/);
  });

  it("asks for Pro's extra aggregations only when Pro is being drawn", () => {
    const branch = page.slice(page.indexOf('if (view === "pro")'));
    assert.match(branch, /accountGrossPnl\(user\.uid, account\.id\)/);
    assert.match(branch, /accountSetupPnl\(/);
    /* Measured from the component's body, not its imports. */
    const body = page.slice(page.indexOf("export default async function"));
    const beforeBranch = body.slice(0, body.indexOf('if (view === "pro")'));
    assert.doesNotMatch(beforeBranch, /accountGrossPnl\(|accountSetupPnl\(/);
  });

  /*
   * An evaluation's analytics belong to accounts that have an evaluation. A cash account
   * gets Pro without invented rules, which is what ruleLevels and the rules panel already
   * guarantee — this pins that the page keeps deferring to them.
   */
  it("shows firm rules only where the account actually has them", () => {
    assert.match(page, /rules=\{rulesPresentation \? rules : \[\]\}/);
    assert.match(pro, /\{rules\.length > 0 \? \(/);
  });
});
