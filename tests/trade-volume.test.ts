import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { describeTradeVolume } from "../lib/trading/formatting.ts";
import { splitExecutionsOnFlip } from "../lib/trading/trade-derivation.ts";
import type { Execution } from "../lib/trading/executions.ts";

/*
 * Fills are not trades.
 *
 * A trade is a position from the moment it opens to the moment it returns to zero,
 * however many executions that took. A broker statement showing forty fills is not forty
 * trades, and a trader who reads it that way draws the wrong conclusion from every
 * number that follows. This is the wording, and the guarantee underneath it.
 */

const at = (minute: number) => `2026-09-14T12:${String(minute).padStart(2, "0")}:00Z`;
const fill = (
  sequence: number,
  side: "buy" | "sell",
  quantity: string,
): Execution => ({
  sequence,
  side,
  quantity,
  price: "2.50",
  at: at(30 + sequence),
  feeMinor: 0,
  externalId: null,
  fingerprint: null,
});

describe("counting trades and fills", () => {
  it("reads as the trader's own two units", () => {
    assert.equal(describeTradeVolume(1, 3), "1 trade · 3 fills");
    assert.equal(describeTradeVolume(2, 4), "2 trades · 4 fills");
    assert.equal(describeTradeVolume(1, 1), "1 trade · 1 fill");
    assert.equal(describeTradeVolume(0, 0), "0 trades · 0 fills");
  });

  it("stays readable at a scalper's volume", () => {
    assert.equal(describeTradeVolume(1, 1200), "1 trade · 1,200 fills");
  });
});

describe("what makes a second trade", () => {
  /** Scaling into a short and covering it: three fills, one position, one trade. */
  it("counts scaling in and out as one trade", () => {
    const result = splitExecutionsOnFlip(
      [fill(0, "sell", "1000"), fill(1, "sell", "1000"), fill(2, "buy", "2000")],
      "stocks",
    );
    assert.ok(result.ok);
    assert.equal(result.groups.length, 1, "one position, so one trade");
    assert.equal([...result.groups[0]].length, 3, "and three fills inside it");
    assert.equal(describeTradeVolume(result.groups.length, 3), "1 trade · 3 fills");
  });

  it("counts a position that returned to zero and reopened as two", () => {
    const result = splitExecutionsOnFlip(
      [
        fill(0, "sell", "1000"),
        fill(1, "buy", "1000"),
        fill(2, "sell", "500"),
        fill(3, "buy", "500"),
      ],
      "stocks",
    );
    assert.ok(result.ok);
    assert.equal(result.groups.length, 2, "flat, then opened again, is a second trade");
    assert.deepEqual([...result.groups].map((group) => [...group].length), [2, 2]);
    assert.equal(describeTradeVolume(result.groups.length, 4), "2 trades · 4 fills");
  });

  it("counts one in and one out as one trade, which is what Simple mode records", () => {
    const result = splitExecutionsOnFlip([fill(0, "buy", "100"), fill(1, "sell", "100")], "stocks");
    assert.ok(result.ok);
    assert.equal(result.groups.length, 1);
    assert.equal(describeTradeVolume(1, 2), "1 trade · 2 fills");
  });
});

/*
 * The guarantee the Trade Detail page states as a fact rather than a count: a stored
 * trade cannot hold two. If this ever stops being true, that page starts lying.
 */
describe("a stored trade is exactly one trade", () => {
  it("refuses fills that sell through zero rather than storing two trades in one", () => {
    const derivation = readFileSync(new URL("../lib/trading/trade-derivation.ts", import.meta.url), "utf8");
    assert.match(derivation, /reason: "position-flip"/);
    assert.match(derivation, /export function splitExecutionsOnFlip/);

    const repository = readFileSync(new URL("../lib/firestore/trades.ts", import.meta.url), "utf8");
    assert.match(repository, /buildTrade\(input, account\)/);
    assert.match(repository, /if \(!result\.ok\) throw new Error\(describeTradeFailure\(result\)\)/);
  });
});

describe("where the counts appear", () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

  it("summarises the trades list by what is actually on the page", () => {
    const list = read("app/app/trades/page.tsx");
    assert.match(list, /describeTradeVolume\(shown,fills\)/);
    assert.match(list, /rows\.reduce\(\(total,row\)=>total\+row\.fillCount,0\)/);

    /*
     * Firestore has no free total and the reader is a page, so the summary says which
     * it is — the same reason the pager says "Page 2" rather than "26-50 of 120".
     */
    assert.match(list, /shown/);
    assert.match(list, /countTradesView/, "matching total comes from a separate server aggregation");
    assert.equal(list.includes("of your trades"), false, "no total was ever computed");
  });

  it("puts the fill count in every row of the trades table", () => {
    const table = read("components/app/TradeTable.tsx");

    const head = table.slice(table.indexOf("<thead>"), table.indexOf("</thead>"));
    const body = table.slice(table.indexOf("<tbody"), table.indexOf("</tbody>"));

    // The column, where the trader's own reading order puts it: after Size.
    const labels = [...head.matchAll(/<th\b[^>]*>([^<]+)<\/th>/g)].map((match) => match[1].trim());
    assert.deepEqual(labels, [
      "Day", "Symbol", "Setup", "Account", "Side", "Size", "Fills", "In / out", "Net P&amp;L",
    ]);

    // Derived from the stored fills, never a field anybody types.
    assert.match(body, /\{trade\.executions\.length\}/);
    assert.equal(body.includes("fillCount"), false, "there is no second source for this");

    /*
     * The row is already one trade, so a count of them in it would be the confusion this
     * column exists to remove — and scaling in or out must move the fill count alone.
     */
    assert.equal(labels.includes("Trades"), false, "each row is one trade already");
    assert.equal(/>\s*Trades\s*</.test(body), false);
  });

  it("keeps the table's columns in step on both sides", () => {
    const table = read("components/app/TradeTable.tsx");
    const head = table.slice(table.indexOf("<thead>"), table.indexOf("</thead>"));
    const body = table.slice(table.indexOf("<tbody"), table.indexOf("</tbody>"));

    /*
     * A column added to one side and not the other silently shifts every value after it
     * into the wrong heading, which on this table means reading a price as a P&L.
     */
    assert.equal(
      (head.match(/<th\b/g) ?? []).length,
      (body.match(/<td\b/g) ?? []).length,
      "a th without its td shifts every later column",
    );
    for (const gate of ["selection ?", "setups ?", "showAccount ?"]) {
      assert.equal(head.split(gate).length, body.split(gate).length, gate);
    }

    // The narrow-screen minimum grew with the column rather than crushing the others.
    const min = Number(/min-w-\[([\d.]+)rem\]/.exec(table)?.[1]);
    assert.ok(min >= 51, `the table declares min-w-[${min}rem], too narrow for nine columns`);
    assert.match(table, /overflow-x-auto/, "and it still scrolls rather than crushing them");
  });

  it("states both units on the trade, where all the fills are one trade", () => {
    const detail = read("app/app/trades/[tradeId]/page.tsx");
    assert.match(detail, /describeTradeVolume\(1,row\.fillCount\)/);
    assert.match(detail, /Scaling in or out does not make a second trade/);
    // Only worth saying when there is more than one fill to be confused about.
    assert.match(detail, /row\.fillCount>1/);
  });
});
