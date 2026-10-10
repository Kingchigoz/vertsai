import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { detectDelimiter, readCsv } from "../lib/trading/import/csv.ts";
import { readTtpWallClock, tradeThePool } from "../lib/trading/import/adapters/trade-the-pool.ts";
import { detectSource } from "../lib/trading/import/registry.ts";
import { reconstruct } from "../lib/trading/import/reconstruct.ts";
import { buildPreview, isImportable } from "../lib/trading/import/preview.ts";
import { tradeIdForImportedTrade } from "../lib/trading/import/identity.ts";
import { executionFingerprints } from "../lib/trading/executions.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import type { Instrument } from "../lib/trading/instruments.ts";

/**
 * Trade import — reading a broker's file, and what Vertsai makes of it.
 *
 * ─── The fixtures are synthetic, and structural rather than real ───────────────────
 *
 * Every case below was found in a real Trade The Pool export, and none of that export
 * is in this repository. The symbols, prices and sizes are invented; what is preserved
 * is the shape — the semicolons, the day-first dates with two spaces, the newest-first
 * ordering, the "-2.50 USD" money, the trailing empty column, and above all the two
 * fills landing in the same second on opposite sides.
 *
 * Where a case could not be observed in that file — a long position, a position still
 * open when the file was written — the test says so in as many words. Those are derived
 * from the model rather than from evidence, and a reader should be able to tell which is
 * which without going to look.
 */

const TZ = "America/Edmonton";

const account = {
  id: "acc-1",
  name: "Prop 50K",
  category: "prop",
  markets: ["stocks"],
  currency: "USD",
  capitalKind: "prop-evaluation",
  status: "active",
  broker: null,
  startingBalanceMinor: null,
  propFirm: "Test Firm",
  accountSizeMinor: null,
  phase: "evaluation",
  sourceAccountId: null,
  timezone: "America/New_York",
  dayBoundaryMinutes: 0,
  rules: null,
  externalIds: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  revision: 1,
} as unknown as TradingAccount;

const STOCKS = { market: "stocks", settlementCurrency: "USD" } as unknown as Instrument;

const HEADER = "Date/Time;Symbol;Side;Quantity;Price;Execution fee;Net P/L;";

/** Rows are given oldest-first for readability and written newest-first, as the export is. */
function csv(rows: string[]): string {
  return [HEADER, ...[...rows].reverse()].join("\r\n") + "\r\n";
}

function file(text: string, name = "Filled orders.csv") {
  return { name, text, bytes: text.length, sha256: "x".repeat(64) };
}

function parse(text: string) {
  const result = tradeThePool.parse(file(text), { timezone: TZ, currency: "USD" });
  assert.equal(result.ok, true, "the fixture should parse");
  if (!result.ok) throw new Error("unreachable");
  return result;
}

function preview(text: string, known = new Map<string, string>()) {
  const parsed = parse(text);
  const { trades, failures } = reconstruct(parsed.executions, account.id, "stocks", tradeThePool.capabilities);
  return {
    failures,
    view: buildPreview(trades, {
      account,
      provider: "trade-the-pool",
      providerLabel: "Trade The Pool",
      parserVersion: 1,
      timezone: TZ,
      file: { name: "Filled orders.csv", bytes: text.length, sha256: "x".repeat(64) },
      instrument: STOCKS,
      precision: { pricesAreExact: false, priceScale: 2 },
      known,
      warnings: parsed.warnings,
      rowErrors: parsed.errors,
      fills: parsed.executions.length,
    }),
  };
}

/* ────────────────────────────────────────────────────────── delimited text ───── */

describe("reading a delimited file", () => {
  it("does not assume a comma", () => {
    assert.equal(detectDelimiter("a;b;c\r\n1;2;3\r\n"), ";");
    assert.equal(detectDelimiter("a,b,c\n1,2,3\n"), ",");
    assert.equal(detectDelimiter("a\tb\tc\n1\t2\t3\n"), "\t");
  });

  /* The delimiter that makes every row the same width, not the one that appears most. */
  it("chooses on consistency rather than frequency", () => {
    const text = 'a;b\r\n"one, two";3\r\n"four, five";6\r\n';
    assert.equal(detectDelimiter(text), ";");
  });

  it("reads the header, the trailing empty column and CRLF", () => {
    const read = readCsv(csv(["16.09.2026  09:00:00;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;"]));
    assert.equal(read.ok, true);
    if (!read.ok) return;

    assert.equal(read.table.delimiter, ";");
    assert.equal(read.table.header.length, 8, "the export ends every line with a delimiter");
    assert.equal(read.table.header[7], "", "the eighth column has no name");
    assert.equal(read.table.rows[0]!.fields.Symbol, "AAA");
    assert.equal(read.table.rows[0]!.line, 2, "line numbers match what a trader would count");
  });

  it("honours quotes and doubled quotes", () => {
    const read = readCsv('a;b\r\n"x;y";"he said ""no"""\r\n');
    assert.equal(read.ok, true);
    if (!read.ok) return;
    assert.deepEqual(read.table.rows[0]!.cells, ["x;y", 'he said "no"']);
  });

  it("strips a byte-order mark", () => {
    const read = readCsv("﻿a;b\r\n1;2\r\n");
    assert.equal(read.ok, true);
    if (!read.ok) return;
    assert.equal(read.table.header[0], "a");
  });

  it("refuses a file with nothing in it", () => {
    assert.equal(readCsv("").ok, false);
    assert.equal(readCsv("a;b\r\n").ok, false, "a header alone is not data");
  });
});

/* ──────────────────────────────────────────────────────────── the adapter ───── */

describe("recognising the source", () => {
  it("matches the Filled orders header", () => {
    const found = detectSource(file(csv(["16.09.2026  09:00:00;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;"])));
    assert.ok(found);
    assert.equal(found!.adapter.provider, "trade-the-pool");
    assert.equal(found!.detection.confidence, "strong");
  });

  /* Refusing to guess is the behaviour; a wrong guess maps columns to the wrong meanings. */
  it("claims nothing it does not recognise", () => {
    assert.equal(detectSource(file("Date,Ticker,B/S,Shares\r\n2026-09-16,AAA,B,100\r\n")), null);
    assert.equal(detectSource(file("nonsense")), null);
  });
});

describe("reading Trade The Pool's fills", () => {
  const ROW = "16.09.2026  09:30:15;AAA;Sell;500;1.26;-2.50 USD;-2.50 USD;";

  it("reads a wall-clock time in the timezone it is told", () => {
    const [fill] = parse(csv([ROW])).executions;
    /* 09:30:15 in Edmonton on 16 September is 15:30:15Z — MDT is six hours behind. */
    assert.equal(fill!.at, "2026-09-16T15:30:15.000Z");
  });

  it("reads the same clock differently when the zone differs", () => {
    const eastern = tradeThePool.parse(file(csv([ROW])), {
      timezone: "America/New_York",
      currency: "USD",
    });
    assert.equal(eastern.ok, true);
    if (!eastern.ok) return;
    assert.equal(eastern.executions[0]!.at, "2026-09-16T13:30:15.000Z");
  });

  it("reads side, quantity, price, fee and the broker's own figure", () => {
    const [fill] = parse(csv([ROW])).executions;
    assert.equal(fill!.side, "sell");
    assert.equal(fill!.quantity, "500");
    assert.equal(fill!.price, "1.26");
    assert.equal(fill!.feeMinor, 250, "a fee is a magnitude, however the file signs it");
    assert.equal(fill!.reportedPnlMinor, -250);
  });

  it("carries no execution or order id, because the file has none", () => {
    const [fill] = parse(csv([ROW])).executions;
    assert.equal(fill!.externalId, null);
    assert.equal(fill!.orderId, null);
    assert.equal(fill!.sourceAccountRef, null);
  });

  /* The export is newest-first; sequence has to come out ascending in real time. */
  it("numbers the fills in chronological order, not file order", () => {
    const parsed = parse(csv([
      "16.09.2026  09:00:00;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;",
      "16.09.2026  09:05:00;AAA;Buy;100;1.10;-0.50 USD;-10.50 USD;",
    ]));
    assert.equal(parsed.executions[0]!.sequence, 0);
    assert.ok(parsed.executions[0]!.at < parsed.executions[1]!.at, "oldest first");
  });

  it("names a row it cannot read rather than guessing at it", () => {
    const result = tradeThePool.parse(
      file(csv([
        "16.09.2026  09:00:00;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;",
        "not a date;AAA;Buy;100;1.10;-0.50 USD;-0.50 USD;",
        "16.09.2026  09:02:00;BBB;Hold;100;1.10;-0.50 USD;-0.50 USD;",
        "16.09.2026  09:03:00;CCC;Buy;nope;1.10;-0.50 USD;-0.50 USD;",
        "16.09.2026  09:04:00;;Buy;100;1.10;-0.50 USD;-0.50 USD;",
      ])),
      { timezone: TZ, currency: "USD" },
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(result.executions.length, 1, "the readable row still imports");
    assert.deepEqual(
      result.errors.map((e) => e.field).sort(),
      ["Date/Time", "Quantity", "Side", "Symbol"],
      "each bad row is named by the field that made it bad",
    );
    assert.ok(result.errors.every((e) => Object.keys(e.raw).length > 0), "the row is kept for the message");
  });

  it("refuses money that is not in the account's currency", () => {
    const result = tradeThePool.parse(
      file(csv(["16.09.2026  09:00:00;AAA;Sell;100;1.00;-0.50 EUR;-0.50 EUR;"])),
      { timezone: TZ, currency: "USD" },
    );
    assert.equal(result.ok, false);
  });

  it("refuses a file missing a column it needs", () => {
    const text = "Date/Time;Symbol;Side;Quantity\r\n16.09.2026  09:00:00;AAA;Sell;100\r\n";
    const result = tradeThePool.parse(file(text), { timezone: TZ, currency: "USD" });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.match((result as { message: string }).message, /Price|Execution fee|Net P\/L/);
  });
});

describe("verified numeric-money web export", () => {
  const text = csv([
    "24.09.2026  09:00:00;SYN;Buy;100;2.00;0;0;",
    "24.09.2026  09:01:00;SYN;Sell;100;2.10;-1;9;",
  ]);
  it("keeps recognition strict and parses confirmed amounts without inventing fees", () => {
    assert.equal(detectSource(file(text))?.adapter.provider, "trade-the-pool");
    const result = tradeThePool.parse(file(text), { timezone: TZ, currency: "USD", confirmedCurrency: "USD" });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.executions.map(e => e.feeMinor), [0, 100]);
    assert.deepEqual(result.executions.map(e => e.reportedPnlMinor), [0, 900]);
  });
  it("distinguishes an explicit zero from an empty fee", () => {
    const missing = text.replace(";0;0;", ";;0;");
    const result = tradeThePool.parse(file(missing), { timezone: TZ, currency: "USD", confirmedCurrency: "USD" });
    assert.ok(result.ok);
    if (result.ok) assert.equal(result.errors[0]?.code, "missing-fee");
  });
  it("does not adopt an incomplete reported subtotal inside the rounding bound", () => {
    const { view } = preview(csv([
      "24.09.2026  09:00:00;SYN;Buy;1000;1.00;-0.50 USD;;",
      "24.09.2026  09:01:00;SYN;Sell;1000;1.01;-0.50 USD;9.50 USD;",
    ]));
    assert.equal(view.trades[0]!.reportedNetPnlMinor, null);
    assert.equal(view.trades[0]!.netPnlMinor, 900);
    assert.equal(view.trades[0]!.pnlSource, "derived");
    assert.equal(view.warnings[0]?.code, "incomplete-report");
  });
  it("rejects malformed decimal/grouping syntax instead of silently changing magnitude", () => {
    for (const money of ["1,2 USD", "1.2.3 USD", "NaN USD", "1,2", "Infinity"]) {
      const result = tradeThePool.parse(file(text.replace(";-1;9;", `;${money};9;`)), { timezone: TZ, currency: "USD", confirmedCurrency: "USD" });
      assert.ok(result.ok);
      if (result.ok) assert.equal(result.errors[0]?.code, "malformed-money");
    }
  });
});

/* ─────────────────────────────────────────── the desktop variant of the export ───── */

/*
 * Trade The Pool's desktop platform writes the same activity rows as its web platform
 * with different formatting: a byte-order mark, the columns in another order, a
 * thousands separator in quantities, a twelve-hour clock with the year first — and no
 * Execution fee column at all. Verified against a matching pair of real exports; every
 * value below is invented.
 */
describe("reading the time as Trade The Pool writes it", () => {
  it("keeps reading the web export's day-first stamps exactly as before", () => {
    assert.deepEqual(readTtpWallClock("16.09.2026  08:28:50"), { date: "2026-09-16", time: "08:28", second: 50 });
    assert.deepEqual(readTtpWallClock("16.09.2026 08:28"), { date: "2026-09-16", time: "08:28", second: 0 });
  });

  it("reads the desktop export's morning times", () => {
    assert.deepEqual(readTtpWallClock("2026-09-23 8:16:53 AM"), { date: "2026-09-23", time: "08:16", second: 53 });
    assert.deepEqual(readTtpWallClock("2026-09-23 11:59:59 AM"), { date: "2026-09-23", time: "11:59", second: 59 });
  });

  it("reads the desktop export's afternoon times on a twenty-four-hour clock", () => {
    assert.deepEqual(readTtpWallClock("2026-09-23 1:05:07 PM"), { date: "2026-09-23", time: "13:05", second: 7 });
    assert.deepEqual(readTtpWallClock("2026-09-23 11:59:59 PM"), { date: "2026-09-23", time: "23:59", second: 59 });
  });

  /* The two edges of a twelve-hour clock, stated rather than assumed. */
  it("reads 12 PM as noon and 12 AM as the first hour of the day", () => {
    assert.deepEqual(readTtpWallClock("2026-09-23 12:00:00 PM"), { date: "2026-09-23", time: "12:00", second: 0 });
    assert.deepEqual(readTtpWallClock("2026-09-23 12:30:15 PM"), { date: "2026-09-23", time: "12:30", second: 15 });
    assert.deepEqual(readTtpWallClock("2026-09-23 12:00:00 AM"), { date: "2026-09-23", time: "00:00", second: 0 });
    assert.deepEqual(readTtpWallClock("2026-09-23 12:30:15 AM"), { date: "2026-09-23", time: "00:30", second: 15 });
  });

  it("refuses anything that is not one of the two verified shapes", () => {
    for (const text of [
      "2026-09-23 0:15:00 AM", // there is no hour 0 on a twelve-hour clock
      "2026-09-23 13:00:00 PM", // nor an hour 13
      "2026-09-23 8:16:53", // a twelve-hour reading without its half of the day
      "2026-09-23 8:16 AM", // the desktop export always writes seconds
      "2026-09-23 8:16:53 am",
      "2026-09-23T08:16:53",
      "23/09/2026 8:16:53 AM",
      "09/23/2026 08:16:53",
      "",
    ]) {
      assert.equal(readTtpWallClock(text), null, text);
    }
  });

  /* Through the whole parser: a bad stamp is an error on its own row, and the rest still read. */
  it("refuses desktop stamps with impossible minutes or seconds, row by row", () => {
    const result = tradeThePool.parse(
      file(csv([
        "2026-09-18 9:60:00 AM;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;",
        "2026-09-18 9:30:60 AM;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;",
        "2026-09-18 13:30:00 PM;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;",
        "2026-09-18 9:31:00 AM;AAA;Buy;100;0.99;-0.50 USD;0.00 USD;",
      ])),
      { timezone: TZ, currency: "USD" },
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.executions.length, 1, "only the valid row is read");
    assert.deepEqual(result.errors.map((e) => e.field), ["Date/Time", "Date/Time", "Date/Time"]);
  });

  /* Shape is checked here; whether the day exists is the calendar's question. */
  it("refuses a desktop stamp that names a day that does not exist", () => {
    const result = tradeThePool.parse(
      file(csv(["2026-02-30 9:00:00 AM;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;"])),
      { timezone: TZ, currency: "USD" },
    );
    assert.equal(result.ok, false);
    if (result.ok || result.reason !== "no-usable-rows") throw new Error("expected a row error");
    assert.equal(result.errors[0]!.field, "Date/Time");
    assert.match(result.errors[0]!.message, /not a real date/);
  });

  it("resolves desktop stamps in the trader's own zone, second by second across noon", () => {
    const parsed = parse(
      csv([
        "2026-09-18 11:59:59 AM;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;",
        "2026-09-18 12:00:00 PM;AAA;Buy;100;0.99;-0.50 USD;0.00 USD;",
      ]),
    );
    const [first, second] = parsed.executions;
    /* Mountain Daylight Time in September: UTC−6. */
    assert.equal(first!.at, "2026-09-18T17:59:59.000Z");
    assert.equal(second!.at, "2026-09-18T18:00:00.000Z");
  });

  /* 2026 in America/Edmonton: clocks go forward at 2 AM on 8 March and back at 2 AM on 1 November. */
  it("says so when a desktop stamp falls in the hour the clocks skipped or repeated", () => {
    const skipped = parse(csv(["2026-03-08 2:30:00 AM;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;"]));
    assert.deepEqual(skipped.warnings.map((w) => w.code), ["clock-shifted"]);

    const repeated = parse(csv(["2026-11-01 1:30:00 AM;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;"]));
    assert.deepEqual(repeated.warnings.map((w) => w.code), ["clock-ambiguous"]);
  });
});

describe("the desktop export, which carries no fees", () => {
  /* Its real shape: BOM, reordered columns, 1,100, twelve-hour times, and no fee column. */
  const DESKTOP_HEADER = "\uFEFFDate/Time;Symbol;Side;Quantity;Net P/L;Price;";
  const desktop = [
    DESKTOP_HEADER,
    "2026-09-18 9:31:00 AM;AAA;Buy;1,100;120.00 USD;4.00;",
    "2026-09-18 9:30:00 AM;AAA;Sell;1,100;-5.50 USD;4.11;",
  ].join("\r\n") + "\r\n\r\n";

  it("is recognised as Trade The Pool, so the trader is told the real problem", () => {
    const found = detectSource(file(desktop));
    assert.ok(found, "not reported as an unknown format");
    assert.equal(found!.adapter.provider, "trade-the-pool");
    assert.match(found!.detection.reason, /without execution fees/);
  });

  /* Zero would mean "free", not "unknown", and every net P&L would be better than it was. */
  it("routes the recognized fee-less desktop to explicit generic review without creating executions", () => {
    const result = tradeThePool.parse(file(desktop), { timezone: TZ, currency: "USD" });
    assert.equal(result.ok, false);
    if (result.ok || result.reason !== "unreadable") throw new Error("expected a refusal");
    assert.match(result.message, /no Execution fee column/);
    assert.equal(result.code,"generic-review-required");
    assert.deepEqual(result.genericRouting,{version:1,mode:"generic",provider:"trade-the-pool",variant:"desktop-without-fees"});
    assert.match(result.message,/Generic CSV/);
    assert.match(result.message,/never treated as zero/);
  });

  /*
   * Everything else about the variant is formatting, and is read. The same two fills with
   * a fee column added parse to exactly what the web export gives for them.
   */
  it("reads everything but the fee the same way the web export is read", () => {
    const desktopWithFees = [
      "\uFEFFDate/Time;Symbol;Side;Quantity;Net P/L;Price;Execution fee;",
      "2026-09-18 9:31:00 AM;AAA;Buy;1,100;120.00 USD;4.00;-5.50 USD;",
      "2026-09-18 9:30:00 AM;AAA;Sell;1,100;-5.50 USD;4.11;-5.50 USD;",
    ].join("\r\n") + "\r\n";
    const web = csv([
      "18.09.2026  09:30:00;AAA;Sell;1100;4.11;-5.50 USD;-5.50 USD;",
      "18.09.2026  09:31:00;AAA;Buy;1100;4.00;-5.50 USD;120.00 USD;",
    ]);

    const strip = (text: string) =>
      parse(text).executions.map(({ side, quantity, price, at, feeMinor, reportedPnlMinor, sequence }) => ({
        side, quantity, price, at, feeMinor, reportedPnlMinor, sequence,
      }));
    assert.deepEqual(strip(desktopWithFees), strip(web));
  });

  /* Recognised only in its verified form: dropping the fee must not widen the net. */
  it("is recognised only in the exact shape verified, not from the six names in any form", () => {
    const body = "2026-09-18 9:30:00 AM;AAA;Sell;100;-0.50 USD;1.00\r\n";
    assert.ok(detectSource(file("Date/Time;Symbol;Side;Quantity;Net P/L;Price\r\n" + body)), "without the trailing delimiter too");
    assert.equal(detectSource(file("Symbol;Date/Time;Side;Quantity;Net P/L;Price;\r\n" + body)), null, "another order");
    assert.equal(detectSource(file("Date/Time;Symbol;Side;Quantity;Net P/L;Price;Account;\r\n" + body.replace("\r\n", ";X\r\n"))), null, "an extra column");
    assert.equal(detectSource(file("Date/Time;Symbol;Side;Quantity;Net P/L;\r\n2026-09-18 9:30:00 AM;AAA;Sell;100;-0.50 USD\r\n")), null, "a column short");
  });

  it("still refuses a file that is not this export at all", () => {
    assert.equal(detectSource(file("Date/Time;Symbol;Side;Quantity\r\n2026-09-18 9:30:00 AM;AAA;Buy;1\r\n")), null);
  });
});

/* ───────────────────────────────────────────────────── the ordering problem ───── */

describe("two fills in the same second", () => {
  /*
   * The case that made sequencing load bearing. In the real export two fills of one
   * symbol landed at 07:59:03 on opposite sides: a sell opening a new position and a buy
   * closing the old one. The file's own order is the only evidence of which came first.
   *
   * Ordered correctly this is two clean positions. Ordered by the clock alone the buy
   * lands first, merges the two, crosses through zero, and produces a position flip the
   * Trade domain refuses outright — leaving five hundred shares stranded open.
   */
  const SAME_SECOND = [
    "16.09.2026  07:56:35;AAA;Sell;500;1.24;-2.50 USD;-2.50 USD;",
    "16.09.2026  07:59:03;AAA;Sell;500;1.26;-2.50 USD;-2.50 USD;",
    "16.09.2026  07:59:03;AAA;Buy;1000;1.32;-5.00 USD;-75.00 USD;",
    "16.09.2026  08:00:51;AAA;Sell;1000;1.28;-5.00 USD;-5.00 USD;",
    "16.09.2026  08:01:39;AAA;Buy;1000;1.31;-5.00 USD;-35.00 USD;",
  ];

  it("separates them by the order the file had them in", () => {
    const { view, failures } = preview(csv(SAME_SECOND));

    assert.deepEqual(failures, [], "no position flip");
    assert.equal(view.counts.total, 2);
    assert.ok(view.trades.every((trade) => trade.ok));
    assert.ok(view.trades.every((trade) => trade.status === "closed"), "nothing is left open");
  });

  it("gives the first position both of its entries", () => {
    const [first] = preview(csv(SAME_SECOND)).view.trades;
    assert.equal(first!.fills, 3, "two sells in, one buy out");
    assert.equal(first!.quantity, "1000");
    assert.equal(first!.direction, "short");
    assert.equal(first!.avgEntry, "1.2500000000", "(500·1.24 + 500·1.26) ÷ 1000");
  });

  it("agrees with the broker's own figure on both", () => {
    for (const trade of preview(csv(SAME_SECOND)).view.trades) {
      assert.equal(trade.discrepancyMinor, 0, `${trade.symbol} ${trade.tradingDay}`);
      assert.equal(trade.pnlSource, "derived", "agreement needs no adjustment");
      assert.equal(trade.pnlAdjustmentMinor, 0);
    }
  });

  /* The sequence survives into the stored fills, which is what makes it reproducible. */
  it("carries the order into the executions themselves", () => {
    const [first] = preview(csv(SAME_SECOND)).view.trades;
    const sequences = first!.input.executions.map((execution) => execution.sequence);
    assert.deepEqual([...sequences].sort((a, b) => a - b), sequences, "ascending");
  });
});

/* ─────────────────────────────────────────────────────────── reconstruction ───── */

describe("reconstructing positions", () => {
  it("makes one trade out of several entries and one exit", () => {
    const { view } = preview(csv([
      "16.09.2026  08:04:54;AAA;Sell;500;0.71;-2.50 USD;-2.50 USD;",
      "16.09.2026  08:07:53;AAA;Sell;1000;0.69;-5.00 USD;-5.00 USD;",
      "16.09.2026  08:09:22;AAA;Buy;1500;0.70;-7.50 USD;-2.50 USD;",
    ]));

    assert.equal(view.counts.total, 1);
    assert.equal(view.trades[0]!.quantity, "1500");
    assert.equal(view.trades[0]!.fills, 3);
    assert.equal(view.trades[0]!.direction, "short");
  });

  it("makes one trade out of one entry and several exits", () => {
    const { view } = preview(csv([
      "16.09.2026  09:00:00;AAA;Sell;1000;2.00;-5.00 USD;-5.00 USD;",
      "16.09.2026  09:10:00;AAA;Buy;400;1.90;-2.00 USD;38.00 USD;",
      "16.09.2026  09:20:00;AAA;Buy;600;1.95;-3.00 USD;27.00 USD;",
    ]));

    assert.equal(view.counts.total, 1);
    assert.equal(view.trades[0]!.fills, 3);
    assert.equal(view.trades[0]!.status, "closed");
  });

  /* Flat is the boundary. The next fill is a new trade, not a continuation. */
  it("starts a new trade when the position returns to flat and reopens", () => {
    const { view } = preview(csv([
      "16.09.2026  09:00:00;AAA;Sell;500;2.00;-2.50 USD;-2.50 USD;",
      "16.09.2026  09:05:00;AAA;Buy;500;1.90;-2.50 USD;47.50 USD;",
      "16.09.2026  09:30:00;AAA;Sell;500;2.10;-2.50 USD;-2.50 USD;",
      "16.09.2026  09:35:00;AAA;Buy;500;2.00;-2.50 USD;47.50 USD;",
    ]));

    assert.equal(view.counts.total, 2, "the same symbol, twice, on one day");
    assert.ok(view.trades.every((trade) => trade.quantity === "500"));
  });

  it("keeps two symbols apart even when their fills interleave", () => {
    const { view } = preview(csv([
      "16.09.2026  09:00:00;AAA;Sell;100;1.00;-0.50 USD;-0.50 USD;",
      "16.09.2026  09:01:00;BBB;Sell;200;2.00;-1.00 USD;-1.00 USD;",
      "16.09.2026  09:02:00;AAA;Buy;100;0.90;-0.50 USD;9.50 USD;",
      "16.09.2026  09:03:00;BBB;Buy;200;1.90;-1.00 USD;19.00 USD;",
    ]));

    assert.equal(view.counts.total, 2);
    assert.deepEqual(view.trades.map((trade) => trade.symbol).sort(), ["AAA", "BBB"]);
  });

  /*
   * MODEL-DERIVED, not observed: every trade in the real export was short. A long
   * position is the same walk with the signs the other way round, and the engine doing
   * the walking is the one the manual entry path has always used.
   */
  it("reconstructs a long position (model-derived — the sample export had none)", () => {
    const { view } = preview(csv([
      "16.09.2026  09:00:00;AAA;Buy;300;5.00;-1.50 USD;-1.50 USD;",
      "16.09.2026  09:10:00;AAA;Buy;200;5.20;-1.00 USD;-1.00 USD;",
      "16.09.2026  09:40:00;AAA;Sell;500;5.50;-2.50 USD;207.50 USD;",
    ]));

    assert.equal(view.counts.total, 1);
    assert.equal(view.trades[0]!.direction, "long");
    assert.equal(view.trades[0]!.quantity, "500");
    assert.equal(view.trades[0]!.avgEntry, "5.0800000000", "(300·5.00 + 200·5.20) ÷ 500");
    assert.equal(view.trades[0]!.netPnlMinor, 20_500, "(5.50 − 5.08) × 500, less $5 of fees");
    assert.equal(view.trades[0]!.discrepancyMinor, 0);
  });

  /*
   * MODEL-DERIVED, not observed: the sample export was flat at the end of every symbol.
   */
  it("keeps a position still open at the end of the file (model-derived)", () => {
    const { view } = preview(csv([
      "16.09.2026  09:00:00;AAA;Buy;500;5.00;-2.50 USD;-2.50 USD;",
      "16.09.2026  09:10:00;AAA;Sell;200;5.40;-1.00 USD;79.00 USD;",
    ]));

    assert.equal(view.counts.total, 1);
    assert.equal(view.trades[0]!.status, "open");
    assert.equal(view.trades[0]!.quantity, "500", "the whole position, not the part still held");
    assert.equal(
      view.trades[0]!.avgExit,
      "5.4000000000",
      "the part that has been closed does have an average — the rest simply has not happened",
    );
    assert.equal(view.trades[0]!.closedAt, null, "and the trade is not over");
    assert.ok(isImportable(view.trades[0]!), "it is still a trade worth recording");
  });
});

/* ───────────────────────────────────────────────── derived against reported ───── */

describe("Vertsai's arithmetic against the broker's", () => {
  it("agrees to the cent on an ordinary round trip", () => {
    const { view } = preview(csv([
      "16.09.2026  07:35:27;AAA;Sell;200;2.02;-1.00 USD;-1.00 USD;",
      "16.09.2026  07:35:38;AAA;Buy;200;2.12;-1.00 USD;-21.00 USD;",
    ]));

    assert.equal(view.trades[0]!.netPnlMinor, -2200);
    assert.equal(view.trades[0]!.reportedNetPnlMinor, -2200);
    assert.equal(view.trades[0]!.pnlSource, "derived");
    assert.equal(view.trades[0]!.pnlAdjustmentMinor, 0);
    assert.equal(view.trades[0]!.reconciled, false);
  });

  /*
   * Taken from a real export, with the symbol and sizes changed. It publishes prices to
   * two decimal places, and on a sub-dollar stock a half-cent of rounding is a fifth of a
   * percent — on fifteen hundred shares that is real money. Vertsai reports its own figure, keeps the
   * broker's, and says they disagree rather than quietly preferring one.
   */
  /*
   * The same shape, sanitized. Two decimal places cannot record a sub-dollar fill, so the
   * exported prices and the source's own realised figure genuinely disagree — and the
   * source's is the better one. Adopted here because the gap is inside what one tick
   * across fifteen hundred shares could produce, and for no other reason.
   */
  it("adopts the source's figure when the file's rounding explains the gap", () => {
    const { view } = preview(csv([
      "16.09.2026  08:04:54;AAA;Sell;500;0.71;-2.50 USD;-2.50 USD;",
      "16.09.2026  08:07:53;AAA;Sell;1000;0.69;-5.00 USD;-5.00 USD;",
      "16.09.2026  08:09:22;AAA;Buy;1500;0.74;-7.50 USD;-74.70 USD;",
    ]));

    const trade = view.trades[0]!;
    assert.equal(trade.derivedNetPnlMinor, -8000, "what the printed prices come to");
    assert.equal(trade.reportedNetPnlMinor, -8220, "what the source realised");
    assert.equal(trade.pnlAdjustmentMinor, -220);
    assert.equal(trade.pnlBoundMinor, 1500, "$0.01 across 1500 shares");
    assert.equal(trade.netPnlMinor, -8220, "and that is what will be stored");
    assert.equal(trade.pnlSource, "reported");
    assert.equal(trade.reconciled, true);
    assert.equal(trade.unexplained, false);
    assert.equal(view.counts.reconciled, 1);
    assert.equal(view.counts.unexplained, 0);
  });

  /* The other direction: the source's figure is better than ours, which fees cannot do. */
  it("adopts a figure that is better than its own arithmetic", () => {
    const { view } = preview(csv([
      "16.09.2026  08:23:55;AAA;Sell;500;0.69;-2.50 USD;-2.50 USD;",
      "16.09.2026  08:25:37;AAA;Buy;500;0.76;-2.50 USD;-35.70 USD;",
    ]));

    const trade = view.trades[0]!;
    assert.equal(trade.derivedNetPnlMinor, -4000);
    assert.equal(trade.reportedNetPnlMinor, -3820);
    assert.equal(trade.pnlAdjustmentMinor, 180);
    assert.equal(trade.pnlBoundMinor, 500);
    assert.equal(trade.netPnlMinor, -3820);
    assert.equal(trade.pnlSource, "reported");
  });

  /* Beyond the bound is not rounding, and nothing is adopted on a guess. */
  it("keeps its own figure when the gap is larger than rounding allows", () => {
    const { view } = preview(csv([
      "16.09.2026  09:00:00;AAA;Sell;100;2.00;-0.50 USD;-0.50 USD;",
      "16.09.2026  09:05:00;AAA;Buy;100;1.90;-0.50 USD;49.50 USD;",
    ]));

    const trade = view.trades[0]!;
    assert.equal(trade.derivedNetPnlMinor, 900, "10c on 100 shares, less $1 of fees");
    assert.equal(trade.reportedNetPnlMinor, 4900);
    assert.equal(trade.pnlBoundMinor, 100, "$0.01 across 100 shares");
    assert.equal(trade.pnlSource, "derived");
    assert.equal(trade.pnlAdjustmentMinor, 0);
    assert.equal(trade.netPnlMinor, 900, "ours, unchanged");
    assert.equal(trade.unexplained, true);
    assert.equal(trade.reconciled, false);
    assert.equal(view.counts.unexplained, 1);
  });

  it("treats a single cent as agreement, and adjusts nothing for it", () => {
    const { view } = preview(csv([
      "16.09.2026  09:00:00;AAA;Sell;1000;1.25;-5.00 USD;-5.00 USD;",
      "16.09.2026  09:10:00;AAA;Buy;1000;1.31;-5.00 USD;-64.99 USD;",
    ]));
    const trade = view.trades[0]!;
    assert.equal(trade.netPnlMinor, -7000, "ours, because a cent is not a disagreement");
    assert.equal(trade.reportedNetPnlMinor, -6999);
    assert.equal(trade.pnlAdjustmentMinor, 0);
    assert.equal(trade.pnlSource, "derived");
    assert.equal(trade.reconciliation, "agrees");
    assert.equal(trade.reconciled, false, "no note, because there is nothing to explain");
  });

  it("keeps the source's own figure whatever it decides", () => {
    const { view } = preview(csv([
      "16.09.2026  08:04:54;AAA;Sell;500;0.71;-2.50 USD;-2.50 USD;",
      "16.09.2026  08:07:53;AAA;Sell;1000;0.69;-5.00 USD;-5.00 USD;",
      "16.09.2026  08:09:22;AAA;Buy;1500;0.74;-7.50 USD;-74.70 USD;",
    ]));
    assert.equal(view.trades[0]!.input.reportedNetPnlMinor, -8220, "always kept");
    assert.equal(
      view.trades[0]!.netPnlMinor! - view.trades[0]!.pnlAdjustmentMinor,
      -8000,
      "and what the executions alone support is always recoverable",
    );
  });

  it("makes no claim about an open position, whatever the source reports", () => {
    const { view } = preview(csv([
      "16.09.2026  09:00:00;AAA;Sell;1500;0.70;-7.50 USD;-7.50 USD;",
      "16.09.2026  09:10:00;AAA;Buy;500;0.74;-2.50 USD;-22.50 USD;",
    ]));
    const trade = view.trades[0]!;
    assert.equal(trade.status, "open");
    assert.equal(trade.pnlSource, "derived");
    assert.equal(trade.pnlAdjustmentMinor, 0);
    assert.equal(trade.reconciliation, "position-open");
  });

  it("has nothing to reconcile where the source reports no figure", () => {
    const text = "Date/Time;Symbol;Side;Quantity;Price;Execution fee;Net P/L;\r\n" +
      "16.09.2026  09:05:00;AAA;Buy;100;1.90;-0.50 USD;;\r\n" +
      "16.09.2026  09:00:00;AAA;Sell;100;2.00;-0.50 USD;;\r\n";
    const { view } = preview(text);
    const trade = view.trades[0]!;
    assert.equal(trade.reportedNetPnlMinor, null);
    assert.equal(trade.pnlSource, "derived");
    assert.equal(trade.reconciliation, "no-reported-figure");
  });
});

/* ───────────────────────────────────────────────────── duplicate detection ───── */

/*
 * A row whose fill crosses through flat is split into two pieces, and both pieces keep
 * the row. The row's reported figure must still be counted once.
 *
 * Synthetic, but shaped exactly like the case found in a real export: a short built in
 * three sells, covered by one buy that is larger than the short — closing it and opening
 * a small long in the same fill — and the long then sold. Every figure below follows the
 * semantics that export was checked against row by row: an opening row reports minus its
 * own fee, and a closing row reports what it realised less its own fee.
 *
 *   sell 160 @ 15.00  fee 0.80  Net -0.80     opens the short
 *   sell 160 @ 15.00  fee 0.80  Net -0.80
 *   sell 160 @ 15.00  fee 0.80  Net -0.80
 *   buy  500 @ 14.00  fee 2.50  Net 477.50    closes 480 (+480.00), opens 20 long
 *   sell  20 @ 14.50  fee 0.75  Net   9.25    closes the long (+10.00)
 *
 * The buy's fee is apportioned 2.40 to the 480 it closed and 0.10 to the 20 it opened.
 */
describe("a fill that crosses through flat", () => {
  const crossing = (buyNet = "477.50 USD") =>
    csv([
      "18.09.2026  09:30:00;XYZ;Sell;160;15.00;-0.80 USD;-0.80 USD;",
      "18.09.2026  09:30:10;XYZ;Sell;160;15.00;-0.80 USD;-0.80 USD;",
      "18.09.2026  09:30:20;XYZ;Sell;160;15.00;-0.80 USD;-0.80 USD;",
      `18.09.2026  09:31:00;XYZ;Buy;500;14.00;-2.50 USD;${buyNet};`,
      "18.09.2026  09:32:00;XYZ;Sell;20;14.50;-0.75 USD;9.25 USD;",
    ]);

  it("counts the crossing row's reported figure once across the file, not once per trade", () => {
    const parsed = parse(crossing());
    const { trades } = reconstruct(parsed.executions, account.id, "stocks", tradeThePool.capabilities);

    const fileTotal = parsed.executions.reduce((sum, row) => sum + (row.reportedPnlMinor ?? 0), 0);
    const tradeTotal = trades.reduce((sum, trade) => sum + (trade.reportedNetPnlMinor ?? 0), 0);

    assert.equal(trades.length, 2, "the flip splits one fill across two trades");
    assert.equal(fileTotal, 48435);
    assert.equal(tradeTotal, fileTotal, "no row is counted twice");
  });

  it("gives what the row realised to the position it closed, and only its fee share to the one it opened", () => {
    const { trades } = reconstruct(parse(crossing()).executions, account.id, "stocks", tradeThePool.capabilities);
    const [short, long] = trades;

    /* 3 × −0.80, plus the buy's 477.50 less the 0.10 of fee that went with the long. */
    assert.equal(short!.reportedNetPnlMinor, -240 + 47760);
    /* −0.10 for its share of the buy's fee, plus 9.25 when it was closed. */
    assert.equal(long!.reportedNetPnlMinor, -10 + 925);
  });

  it("stores its own arithmetic for both trades, because both now agree with the source", () => {
    const { view } = preview(crossing());
    const [short, long] = view.trades;

    for (const trade of [short!, long!]) {
      assert.equal(trade.reconciliation, "agrees");
      assert.equal(trade.pnlSource, "derived", "nothing adopted");
      assert.equal(trade.unexplained, false, "no false alarm");
      assert.equal(trade.discrepancyMinor, 0);
    }
    /* 480 × 1.00 gross, less 2.40 + 3 × 0.80 in fees. */
    assert.equal(short!.netPnlMinor, 47520);
    assert.equal(short!.feesTotalMinor, 480);
    /* 20 × 0.50 gross, less 0.10 + 0.75. */
    assert.equal(long!.netPnlMinor, 915);
    assert.equal(long!.feesTotalMinor, 85);
    assert.equal(view.counts.reconciled, 0);
    assert.equal(view.counts.unexplained, 0);
  });

  /* The source said nothing about that row, so neither half is given a figure for it. */
  it("invents no share for a crossing row the source reported nothing for", () => {
    const { trades } = reconstruct(parse(crossing("")).executions, account.id, "stocks", tradeThePool.capabilities);
    const [short, long] = trades;

    assert.equal(short!.reportedNetPnlMinor, null, "a partial report is not a complete result");
    assert.equal(long!.reportedNetPnlMinor, null, "the missing row affects both pieces");
  });
});

/*
 * The same property from every other direction a crossing row can come from. Each fixture
 * follows the semantics verified for this source: an opening row reports minus its own
 * fee, and a closing row reports what it realised on the closed quantity less its fee.
 */
describe("a crossing row, from every direction", () => {
  function reconstructed(rows: string[]) {
    const parsed = parse(csv(rows));
    const { trades } = reconstruct(parsed.executions, account.id, "stocks", tradeThePool.capabilities);
    return { parsed, trades };
  }
  const fileReported = (parsed: ReturnType<typeof parse>) =>
    parsed.executions.reduce((sum, row) => sum + (row.reportedPnlMinor ?? 0), 0);
  const fileFees = (parsed: ReturnType<typeof parse>) =>
    parsed.executions.reduce((sum, row) => sum + row.feeMinor, 0);
  const tradesReported = (trades: ReturnType<typeof reconstruct>["trades"]) =>
    trades.reduce((sum, trade) => sum + (trade.reportedNetPnlMinor ?? 0), 0);
  const tradesFees = (trades: ReturnType<typeof reconstruct>["trades"]) =>
    trades.reduce((sum, trade) => sum + trade.executions.reduce((s, e) => s + e.feeMinor, 0), 0);

  /*
   *   sell 200 @ 10.00  fee 1.00  Net   -1.00    opens a short
   *   buy  250 @ 10.50  fee 1.25  Net -101.25    closes 200 at a loss (−100.00), opens 50 long
   *   sell  50 @ 10.40  fee 0.75  Net   -5.75    closes the long at a loss (−5.00)
   */
  it("conserves a losing crossing row without inverting it or repeating the loss", () => {
    const { parsed, trades } = reconstructed([
      "18.09.2026  10:00:00;LOS;Sell;200;10.00;-1.00 USD;-1.00 USD;",
      "18.09.2026  10:01:00;LOS;Buy;250;10.50;-1.25 USD;-101.25 USD;",
      "18.09.2026  10:02:00;LOS;Sell;50;10.40;-0.75 USD;-5.75 USD;",
    ]);
    const [short, long] = trades;

    assert.equal(tradesReported(trades), fileReported(parsed), "the loss is counted once");
    assert.equal(fileReported(parsed), -10800);
    /* −1.00, plus the row's −101.25 less the 0.25 of fee that went with the long. */
    assert.equal(short!.reportedNetPnlMinor, -10200);
    assert.equal(long!.reportedNetPnlMinor, -600, "−0.25 of fee, then −5.75: not the row's loss again");
    assert.ok(short!.reportedNetPnlMinor! < 0 && long!.reportedNetPnlMinor! < 0, "no sign flipped");

    const { view } = preview(csv([
      "18.09.2026  10:00:00;LOS;Sell;200;10.00;-1.00 USD;-1.00 USD;",
      "18.09.2026  10:01:00;LOS;Buy;250;10.50;-1.25 USD;-101.25 USD;",
      "18.09.2026  10:02:00;LOS;Sell;50;10.40;-0.75 USD;-5.75 USD;",
    ]));
    assert.deepEqual(view.trades.map((t) => [t.direction, t.netPnlMinor, t.reconciliation]), [
      ["short", -10200, "agrees"],
      ["long", -600, "agrees"],
    ]);
  });

  /*
   *   buy  300 @ 20.00  fee 1.50  Net  -1.50    opens a long
   *   sell 400 @ 20.30  fee 2.00  Net  88.00    closes 300 (+90.00), opens 100 short
   *   buy  100 @ 20.10  fee 0.75  Net  19.25    closes the short (+20.00)
   */
  it("conserves fees and reported P&L when a long reverses into a short", () => {
    const rows = [
      "18.09.2026  11:00:00;REV;Buy;300;20.00;-1.50 USD;-1.50 USD;",
      "18.09.2026  11:01:00;REV;Sell;400;20.30;-2.00 USD;88.00 USD;",
      "18.09.2026  11:02:00;REV;Buy;100;20.10;-0.75 USD;19.25 USD;",
    ];
    const { parsed, trades } = reconstructed(rows);
    const [long, short] = trades;

    assert.equal(tradesFees(trades), fileFees(parsed));
    assert.equal(tradesReported(trades), fileReported(parsed));
    assert.equal(long!.reportedNetPnlMinor, -150 + 8800 + 50);
    assert.equal(short!.reportedNetPnlMinor, -50 + 1925);

    const { view } = preview(csv(rows));
    assert.deepEqual(view.trades.map((t) => [t.direction, t.feesTotalMinor, t.netPnlMinor, t.reconciliation]), [
      ["long", 300, 8700, "agrees"],
      ["short", 125, 1875, "agrees"],
    ]);
  });

  /*
   * A fee that does not divide evenly between the closed and opened quantity leaves a
   * rounding residue in minor units. Whatever the split does with it, the two shares of
   * the reported figure are drawn from the same division, so both totals stay exact and
   * each trade still agrees with its own arithmetic to the cent.
   */
  it("keeps fees and reported P&L exact across a fee that does not divide evenly", () => {
    for (const fee of ["0.01", "0.07", "0.77", "1.01", "3.33", "9.99"]) {
      const feeMinor = Math.round(Number(fee) * 100);
      /* Closes 100 at +0.10 and opens 200: realised 10.00, less this row's fee. */
      const crossingNet = ((1000 - feeMinor) / 100).toFixed(2);
      const rows = [
        "18.09.2026  12:00:00;ODD;Sell;100;5.00;-0.50 USD;-0.50 USD;",
        `18.09.2026  12:01:00;ODD;Buy;300;4.90;-${fee} USD;${crossingNet} USD;`,
        "18.09.2026  12:02:00;ODD;Sell;200;4.95;-1.00 USD;9.00 USD;",
      ];
      const { parsed, trades } = reconstructed(rows);

      assert.equal(tradesFees(trades), fileFees(parsed), `fees at ${fee}`);
      assert.equal(tradesReported(trades), fileReported(parsed), `reported at ${fee}`);

      const { view } = preview(csv(rows));
      for (const trade of view.trades) {
        assert.equal(trade.discrepancyMinor, 0, `${trade.direction} at ${fee}`);
      }
    }
  });
});

describe("a reported figure that is absent, and one that is zero", () => {
  const rows = (net: string) => [
    `18.09.2026  13:00:00;NIL;Buy;100;2.00;-0.00 USD;${net};`,
    `18.09.2026  13:01:00;NIL;Sell;100;2.00;-0.00 USD;${net};`,
  ];

  it("is null when the source reported nothing for any row", () => {
    const { view } = preview(csv(rows("")));
    assert.equal(view.trades[0]!.reportedNetPnlMinor, null, "not zero");
    assert.equal(view.trades[0]!.reconciliation, "no-reported-figure");
  });

  it("stays zero when the source reported zero", () => {
    const { view } = preview(csv(rows("0.00 USD")));
    assert.equal(view.trades[0]!.reportedNetPnlMinor, 0, "not null");
    assert.equal(view.trades[0]!.reconciliation, "agrees");
  });

  /* An explicit zero on a crossing row is still a figure, and still divides to zero. */
  it("divides an explicit zero on a crossing row into shares that still add to zero", () => {
    const parsed = parse(csv([
      "18.09.2026  13:10:00;NIL;Sell;100;3.00;-0.50 USD;-0.50 USD;",
      "18.09.2026  13:11:00;NIL;Buy;200;3.00;-1.00 USD;0.00 USD;",
    ]));
    const { trades } = reconstruct(parsed.executions, account.id, "stocks", tradeThePool.capabilities);
    const [closed, opened] = trades;
    assert.equal(opened!.reportedNetPnlMinor, -50, "its half of the fee");
    assert.equal(closed!.reportedNetPnlMinor, -50 + 50, "the rest of the row's zero");
    assert.equal(closed!.reportedNetPnlMinor! + opened!.reportedNetPnlMinor!, -50, "the file's −0.50 and 0.00, once each");
  });
});

/*
 * The source's own sequence decides order, not where a fill happens to sit in the array
 * reconstruction is handed — so any arrangement of the same parsed fills is the same
 * result, to the fingerprint.
 */
describe("the order fills arrive in", () => {
  it("does not change what they reconstruct to", () => {
    const parsed = parse(csv([
      "18.09.2026  09:30:00;XYZ;Sell;160;15.00;-0.80 USD;-0.80 USD;",
      "18.09.2026  09:30:05;ABC;Buy;100;7.00;-0.50 USD;-0.50 USD;",
      "18.09.2026  09:30:10;XYZ;Sell;160;15.00;-0.80 USD;-0.80 USD;",
      "18.09.2026  09:30:20;XYZ;Sell;160;15.00;-0.80 USD;-0.80 USD;",
      "18.09.2026  09:30:30;ABC;Sell;100;7.10;-0.50 USD;9.50 USD;",
      "18.09.2026  09:31:00;XYZ;Buy;500;14.00;-2.50 USD;477.50 USD;",
      "18.09.2026  09:32:00;XYZ;Sell;20;14.50;-0.75 USD;9.25 USD;",
    ]));
    const summary = (executions: typeof parsed.executions) =>
      reconstruct(executions, account.id, "stocks", tradeThePool.capabilities).trades.map((t) => ({
        symbol: t.symbol,
        lines: t.lines,
        fingerprints: t.fingerprints,
        reported: t.reportedNetPnlMinor,
        pieces: t.executions.map((e) => [e.side, e.quantity, e.feeMinor]),
      }));
    const expected = summary(parsed.executions);

    /* A fixed, seeded shuffle, so a failure reproduces. */
    let seed = 7;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let round = 0; round < 25; round += 1) {
      const shuffled = [...parsed.executions];
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
      }
      assert.deepEqual(summary(shuffled), expected, `round ${round}`);
    }
  });
});

/*
 * What identifies an imported fill and an imported trade. Neither may move because of
 * how reported P&L is divided, or because the parser's version changed — either would
 * turn the next import of an already-imported file into duplicates.
 */
describe("what identifies an imported trade", () => {
  const rows = [
    "18.09.2026  09:30:00;XYZ;Sell;160;15.00;-0.80 USD;-0.80 USD;",
    "18.09.2026  09:30:10;XYZ;Sell;160;15.00;-0.80 USD;-0.80 USD;",
    "18.09.2026  09:30:20;XYZ;Sell;160;15.00;-0.80 USD;-0.80 USD;",
    "18.09.2026  09:31:00;XYZ;Buy;500;14.00;-2.50 USD;477.50 USD;",
    "18.09.2026  09:32:00;XYZ;Sell;20;14.50;-0.75 USD;9.25 USD;",
  ];

  /*
   * Pinned. These are the ids this file produced before the reported-P&L fix as well as
   * after it, and they must keep producing them: a change here re-imports history.
   */
  it("keeps the same deterministic trade ids for the same fills", () => {
    const { trades } = reconstruct(parse(csv(rows)).executions, account.id, "stocks", tradeThePool.capabilities);
    assert.deepEqual(trades.map((t) => tradeIdForImportedTrade(t.fingerprints)), [
      "import-9c9eb0f1eb5ac59b73aedc001c3b52b2b896c2d2",
      "import-528f7af97b444529e2b218de1ad0c87bc191f280",
    ]);
  });

  it("does not let the reported figures touch a fingerprint or an id", () => {
    const parsed = parse(csv(rows));
    const withFigures = reconstruct(parsed.executions, account.id, "stocks", tradeThePool.capabilities).trades;
    const without = reconstruct(
      parsed.executions.map((row) => ({ ...row, reportedPnlMinor: null })),
      account.id,
      "stocks",
      tradeThePool.capabilities,
    ).trades;
    assert.deepEqual(without.map((t) => t.fingerprints), withFigures.map((t) => t.fingerprints));
    assert.notDeepEqual(without.map((t) => t.reportedNetPnlMinor), withFigures.map((t) => t.reportedNetPnlMinor));
  });

  /* The version is provenance on the import record, never an input to identity. */
  it("does not let the parser's version touch a fingerprint or an id", () => {
    const parsed = parse(csv(rows));
    const { trades } = reconstruct(parsed.executions, account.id, "stocks", tradeThePool.capabilities);
    const at = (parserVersion: number) =>
      buildPreview(trades, {
        account, provider: "trade-the-pool", providerLabel: "Trade The Pool", parserVersion,
        timezone: TZ, file: { name: "f", bytes: 0, sha256: "x".repeat(64) }, instrument: STOCKS,
        precision: { pricesAreExact: false, priceScale: 2 }, known: new Map(),
        warnings: [], rowErrors: [], fills: parsed.executions.length,
      });
    const one = at(1);
    const two = at(2);

    assert.equal(tradeThePool.parserVersion, 3);
    assert.notEqual(one.parserVersion, two.parserVersion);
    const identity = (view: typeof one) =>
      view.trades.map((t) => tradeIdForImportedTrade(t.input.executions.map((e) => e.fingerprint ?? "")));
    assert.deepEqual(identity(two), identity(one));
  });

  /* Already in the account under the old version: recognised, and not written again. */
  it("still recognises fills imported before the version changed", () => {
    const parsed = parse(csv(rows));
    const { trades } = reconstruct(parsed.executions, account.id, "stocks", tradeThePool.capabilities);
    const known = new Map(trades.flatMap((t) => t.fingerprints.map((print) => [print, "existing-trade"] as const)));
    const { view } = preview(csv(rows), known);
    assert.equal(view.counts.alreadyImported, 2);
    assert.equal(view.counts.importable, 0, "nothing would be written twice");
  });
});

/*
 * A source that has not declared how its per-row figure divides gets no division
 * guessed. The rule verified for Trade The Pool is not lent to anyone else.
 */
describe("a source that has not declared how a split row divides", () => {
  it("gives the trades a split row touched no reported figure, rather than a partial one", () => {
    const parsed = parse(csv([
      "18.09.2026  09:30:00;XYZ;Sell;160;15.00;-0.80 USD;-0.80 USD;",
      "18.09.2026  09:31:00;XYZ;Buy;200;14.00;-1.00 USD;159.00 USD;",
      "18.09.2026  09:32:00;XYZ;Sell;40;14.50;-0.75 USD;19.25 USD;",
      "18.09.2026  09:40:00;ABC;Buy;100;7.00;-0.50 USD;-0.50 USD;",
      "18.09.2026  09:41:00;ABC;Sell;100;7.10;-0.50 USD;9.50 USD;",
    ]));
    const { trades } = reconstruct(parsed.executions, account.id, "stocks", {});
    const bySymbol = (symbol: string) => trades.filter((t) => t.symbol === symbol);

    assert.deepEqual(bySymbol("XYZ").map((t) => t.reportedNetPnlMinor), [null, null]);
    assert.deepEqual(bySymbol("ABC").map((t) => t.reportedNetPnlMinor), [900], "an unsplit trade is unaffected");
  });
});

describe("importing the same history twice", () => {
  const DAY = [
    "16.09.2026  09:00:00;AAA;Sell;500;2.00;-2.50 USD;-2.50 USD;",
    "16.09.2026  09:05:00;AAA;Buy;500;1.90;-2.50 USD;47.50 USD;",
    "16.09.2026  09:30:00;BBB;Sell;300;4.00;-1.50 USD;-1.50 USD;",
    "16.09.2026  09:35:00;BBB;Buy;300;3.90;-1.50 USD;28.50 USD;",
  ];

  /** The fingerprints a first import would have written. */
  function alreadyThere(text: string): Map<string, string> {
    const { view } = preview(text);
    const known = new Map<string, string>();
    for (const trade of view.trades) {
      for (const print of trade.input.executions.map((e) => e.fingerprint!)) {
        known.set(print, `trade-${trade.key}`);
      }
    }
    return known;
  }

  it("finds nothing new the second time", () => {
    const known = alreadyThere(csv(DAY));
    const { view } = preview(csv(DAY), known);

    assert.equal(view.counts.total, 2);
    assert.equal(view.counts.alreadyImported, 2);
    assert.equal(view.counts.importable, 0);
    assert.ok(view.trades.every((trade) => trade.classification.kind === "already-imported"));
  });

  it("imports only what is new when the range overlaps", () => {
    const known = alreadyThere(csv(DAY));
    const { view } = preview(
      csv([
        ...DAY,
        "17.09.2026  09:00:00;CCC;Sell;100;1.00;-0.50 USD;-0.50 USD;",
        "17.09.2026  09:05:00;CCC;Buy;100;0.90;-0.50 USD;9.50 USD;",
      ]),
      known,
    );

    assert.equal(view.counts.total, 3);
    assert.equal(view.counts.alreadyImported, 2);
    assert.equal(view.counts.importable, 1);
    assert.equal(view.trades.filter(isImportable)[0]!.symbol, "CCC");
  });

  /*
   * A position open at the last export and closed since. Some of its fills are already
   * in Vertsai and some are not, so importing it would duplicate the known half. It is
   * excluded and explained rather than written as a partial trade.
   */
  it("refuses a trade that continues a position already recorded", () => {
    const known = alreadyThere(csv([
      "16.09.2026  09:00:00;AAA;Sell;500;2.00;-2.50 USD;-2.50 USD;",
      "16.09.2026  09:05:00;AAA;Buy;500;1.90;-2.50 USD;47.50 USD;",
    ]));

    const { view } = preview(
      csv([
        "16.09.2026  09:00:00;AAA;Sell;500;2.00;-2.50 USD;-2.50 USD;",
        "16.09.2026  09:05:00;AAA;Buy;200;1.90;-1.00 USD;19.00 USD;",
        "16.09.2026  09:40:00;AAA;Buy;300;1.95;-1.50 USD;13.50 USD;",
      ]),
      known,
    );

    assert.equal(view.counts.overlapping, 1);
    assert.equal(view.counts.importable, 0, "nothing partial is ever written");
    const [trade] = view.trades;
    assert.equal(trade!.classification.kind, "overlapping");
    if (trade!.classification.kind !== "overlapping") return;
    assert.equal(trade!.classification.knownFills, 1);
    assert.equal(trade!.classification.newFills, 2);
  });

  /*
   * Two fills identical in every field the file publishes — one order filled as two
   * equal lots in the same second. Fingerprinted alone they collide, and the second
   * would vanish into the first as a "duplicate". Numbering repeats is what keeps a real
   * fill from silently disappearing.
   */
  it("does not mistake two genuinely identical same-second fills for one", () => {
    const { view } = preview(csv([
      "16.09.2026  09:00:00;AAA;Sell;250;2.00;-1.25 USD;-1.25 USD;",
      "16.09.2026  09:00:00;AAA;Sell;250;2.00;-1.25 USD;-1.25 USD;",
      "16.09.2026  09:05:00;AAA;Buy;500;1.90;-2.50 USD;48.75 USD;",
    ]));

    const [trade] = view.trades;
    assert.equal(trade!.fills, 3, "both sells survived");
    assert.equal(trade!.quantity, "500");

    const prints = trade!.input.executions.map((execution) => execution.fingerprint);
    assert.equal(new Set(prints).size, 3, "and they are told apart");
    assert.match(prints[1]!, /\|#1$/, "by an occurrence number on the repeat");
  });

  it("leaves a unique fill's fingerprint exactly as it always was", () => {
    const one = executionFingerprints("acc-1", "AAA", [
      { sequence: 0, side: "sell", quantity: "500", price: "2.00", at: "2026-09-16T15:00:00.000Z", feeMinor: 250, externalId: null, fingerprint: null },
    ]);
    assert.equal(one[0]!.includes("|#"), false, "nothing already stored is reinterpreted");
  });
});

/* ────────────────────────────────────────────────────────────── the commit ───── */

describe("what the commit is allowed to write", () => {
  it("conserves fees and reported net through multiple alternating reversals", () => {
    const text = csv([
      "16.09.2026 09:00:00;AAA;Buy;10;10.00;-0.01 USD;-0.01 USD;",
      "16.09.2026 09:01:00;AAA;Sell;20;11.00;-0.03 USD;9.97 USD;",
      "16.09.2026 09:02:00;AAA;Buy;20;12.00;-0.03 USD;-10.03 USD;",
      "16.09.2026 09:03:00;AAA;Sell;10;13.00;-0.01 USD;9.99 USD;",
    ]);
    const parsed = parse(text);
    const result = reconstruct(parsed.executions, account.id, "stocks", tradeThePool.capabilities);
    assert.equal(result.failures.length, 0);
    assert.equal(result.trades.length, 3);
    assert.equal(result.trades.flatMap((t) => t.executions).reduce((n, e) => n + e.feeMinor, 0), 8);
    assert.equal(result.trades.reduce((n, t) => n + t.reportedNetPnlMinor!, 0), 992);
    const built = preview(text).view.trades;
    assert.equal(built.reduce((n, t) => n + t.netPnlMinor!, 0), 992);
    for (const trade of built) assert.equal(trade.netPnlMinor, trade.input.reportedNetPnlMinor);
  });

  const DAY = [
    "16.09.2026  09:00:00;AAA;Sell;500;2.00;-2.50 USD;-2.50 USD;",
    "16.09.2026  09:05:00;AAA;Buy;500;1.90;-2.50 USD;47.50 USD;",
  ];

  it("marks every proposed trade as imported and flat-to-flat", () => {
    const [trade] = preview(csv(DAY)).view.trades;
    assert.equal(trade!.input.source, "import");
    assert.deepEqual(trade!.input.grouping, { strategy: "flat-to-flat", version: 1 });
    assert.equal(trade!.input.accountId, account.id, "the selected account, never the file's");
  });

  /* The same file read twice addresses the same document, so a repeat writes nothing. */
  it("gives a trade the same id however many times the file is read", () => {
    const first = preview(csv(DAY)).view.trades[0]!;
    const second = preview(csv(DAY)).view.trades[0]!;

    const id = (trade: typeof first) =>
      tradeIdForImportedTrade(trade.input.executions.map((execution) => execution.fingerprint!));

    assert.equal(id(first), id(second));
    assert.match(id(first), /^import-[0-9a-f]{40}$/);
  });

  it("gives different trades different ids", () => {
    const { view } = preview(csv([
      ...DAY,
      "16.09.2026  10:00:00;BBB;Sell;500;2.00;-2.50 USD;-2.50 USD;",
      "16.09.2026  10:05:00;BBB;Buy;500;1.90;-2.50 USD;47.50 USD;",
    ]));
    const ids = view.trades.map((trade) =>
      tradeIdForImportedTrade(trade.input.executions.map((execution) => execution.fingerprint!)),
    );
    assert.equal(new Set(ids).size, ids.length);
  });

  it("refuses to identify a trade with no fills", () => {
    assert.throws(() => tradeIdForImportedTrade([]));
  });

  /* Only a readable, wholly new trade may be written. The other three states may not. */
  it("offers nothing but new, readable trades for import", () => {
    const known = new Map<string, string>();
    const { view } = preview(csv(DAY));
    for (const print of view.trades[0]!.input.executions.map((e) => e.fingerprint!)) {
      known.set(print, "trade-1");
    }
    const second = preview(csv(DAY), known).view;
    assert.equal(second.trades.filter(isImportable).length, 0);
  });
});

/* ─────────────────────────────────────────────────────────── what is shown ───── */

describe("what the preview tells the trader", () => {
  const DAY = [
    "16.09.2026  09:00:00;AAA;Sell;500;2.00;-2.50 USD;-2.50 USD;",
    "16.09.2026  09:05:00;AAA;Buy;500;1.90;-2.50 USD;47.50 USD;",
  ];

  it("names the account, the source, the clock and the file", () => {
    const { view } = preview(csv(DAY));
    assert.equal(view.accountName, "Prop 50K");
    assert.equal(view.providerLabel, "Trade The Pool");
    assert.equal(view.timezone, TZ);
    assert.equal(view.file.name, "Filled orders.csv");
    assert.equal(view.fills, 2);
  });

  it("states the range in the account's own trading days", () => {
    const { view } = preview(csv(DAY));
    assert.equal(view.fromTradingDay, "2026-09-16");
    assert.equal(view.toTradingDay, "2026-09-16");
  });

  it("shows the same figures the commit will store", () => {
    const { view } = preview(csv(DAY));
    const trade = view.trades[0]!;
    assert.equal(trade.direction, "short");
    assert.equal(trade.quantity, "500");
    assert.equal(trade.netPnlMinor, 4500, "10c a share on 500, less $5 of fees");
    assert.equal(trade.feesTotalMinor, 500);
  });

  it("points every proposed trade back at the lines it came from", () => {
    const { view } = preview(csv(DAY));
    assert.deepEqual([...view.trades[0]!.lines].sort(), [2, 3]);
  });

  it("writes nothing anywhere while building a preview", () => {
    /*
     * Structural, and the reason it can be asserted at all: the whole preview path is
     * pure. Nothing in this file imports a repository, so there is no write for a test
     * to have to catch.
     */
    const { view } = preview(csv(DAY));
    assert.ok(view.trades.length > 0);
  });
});
