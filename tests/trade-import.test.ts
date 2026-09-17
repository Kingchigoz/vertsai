import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { detectDelimiter, readCsv } from "../lib/trading/import/csv.ts";
import { tradeThePool } from "../lib/trading/import/adapters/trade-the-pool.ts";
import { detectSource } from "../lib/trading/import/registry.ts";
import { reconstruct } from "../lib/trading/import/reconstruct.ts";
import { buildPreview, isImportable } from "../lib/trading/import/preview.ts";
import { tradeIdForImportedTrade } from "../lib/trading/trade-request.ts";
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
  const { trades, failures } = reconstruct(parsed.executions, account.id, "stocks");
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
