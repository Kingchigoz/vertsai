import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  apportionFee,
  deriveTrade,
  splitExecutionsOnFlip,
} from "../lib/trading/trade-derivation.ts";
import type { Execution } from "../lib/trading/executions.ts";
import type { Instrument } from "../lib/trading/instruments.ts";
import { addDecimal, decimalToString, parseDecimal, ZERO } from "../lib/trading/decimal.ts";

const STOCKS: Instrument = { market: "stocks", settlementCurrency: "USD" };
const ctx = { market: "stocks" as const, instrument: STOCKS, currency: "USD" };

let clock = 0;
function fill(side: "buy" | "sell", quantity: string, price: string, feeMinor = 0): Execution {
  clock += 60_000;
  return {
    sequence: clock,
    side, quantity, price,
    at: new Date(Date.UTC(2026, 2, 10, 14, 0) + clock).toISOString(),
    feeMinor, externalId: null, fingerprint: null,
  };
}

/** Sums a field across every group, for conservation checks. */
function totalQuantity(groups: Execution[][], side?: "buy" | "sell") {
  let total = ZERO;
  for (const group of groups) {
    for (const execution of group) {
      if (side && execution.side !== side) continue;
      total = addDecimal(total, parseDecimal(execution.quantity)!);
    }
  }
  return decimalToString(total);
}

function totalFees(groups: Execution[][]) {
  return groups.flat().reduce((sum, execution) => sum + execution.feeMinor, 0);
}

describe("flips are refused as a single trade", () => {
  it("refuses a short → long crossing", () => {
    const result = deriveTrade([fill("sell", "500", "118.20"), fill("buy", "700", "117.00")], ctx);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.reason, "position-flip");
  });

  it("refuses a long → short crossing", () => {
    const result = deriveTrade([fill("buy", "300", "50.00"), fill("sell", "500", "52.00")], ctx);
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.reason, "position-flip");
  });

  it("refuses closing more than the position holds, by any margin", () => {
    for (const oversize of ["101", "500", "1000000"]) {
      const result = deriveTrade([fill("buy", "100", "10.00"), fill("sell", oversize, "11.00")], ctx);
      assert.equal(result.ok, false, oversize);
    }
  });

  it("refuses reopening after the position has reached zero", () => {
    const result = deriveTrade(
      [fill("buy", "100", "10.00"), fill("sell", "100", "11.00"), fill("buy", "50", "10.50")],
      ctx,
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.reason, "position-flip");
    if (result.reason !== "position-flip") return;
    assert.equal(result.closedQuantity, "0", "nothing was closed — the position was already flat");
    assert.equal(result.overflowQuantity, "50");
  });

  it("allows closing exactly to zero without complaint", () => {
    const result = deriveTrade([fill("buy", "100", "10.00"), fill("sell", "100", "11.00")], ctx);
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.equal(result.trade.status, "closed");
  });

  it("reports where the crossing happened", () => {
    const result = deriveTrade(
      [fill("buy", "100", "10.00"), fill("buy", "100", "10.50"), fill("sell", "250", "11.00")],
      ctx,
    );
    assert.equal(result.ok, false);
    if (result.ok || result.reason !== "position-flip") return;
    assert.equal(result.atIndex, 2, "the third fill is the one that crosses");
    assert.equal(result.closedQuantity, "200");
    assert.equal(result.overflowQuantity, "50");
  });
});

describe("splitting conserves everything", () => {
  it("conserves quantity, fees and every value across a short → long flip", () => {
    const original = [fill("sell", "500", "118.20", 320), fill("buy", "700", "117.00", 701)];
    const split = splitExecutionsOnFlip(original, "stocks");
    assert.ok(split.ok);
    if (!split.ok) return;

    assert.equal(split.groups.length, 2);

    // No quantity disappears, on either side.
    assert.equal(totalQuantity(split.groups, "sell"), "500");
    assert.equal(totalQuantity(split.groups, "buy"), "700");
    assert.equal(totalQuantity(split.groups), "1200");

    // No fee disappears.
    assert.equal(totalFees(split.groups), 320 + 701);

    // No execution disappears: two fills in, three out, because one was divided.
    assert.equal(split.groups.flat().length, 3);

    // Price and instant are preserved on both halves of the divided fill.
    const halves = split.groups.flat().filter((e) => e.side === "buy");
    assert.equal(halves.length, 2);
    for (const half of halves) {
      assert.equal(half.price, "117.00");
      assert.equal(half.at, original[1].at);
    }
    assert.deepEqual(halves.map((h) => h.quantity).sort(), ["200", "500"]);
  });

  it("puts the rounding residue on the closing side", () => {
    // 701 split across 500 closing and 200 opening: 701 x 200/700 = 200.28 → 200.
    const split = splitExecutionsOnFlip(
      [fill("sell", "500", "118.20"), fill("buy", "700", "117.00", 701)],
      "stocks",
    );
    assert.ok(split.ok);
    if (!split.ok) return;

    const closingFee = split.groups[0].at(-1)!.feeMinor;
    const openingFee = split.groups[1][0].feeMinor;

    assert.equal(closingFee + openingFee, 701);
    assert.equal(openingFee, 200);
    assert.equal(closingFee, 501, "the residue stays with the closing side");
  });

  it("rounds a near-half proportional fee from the exact ratio", () => {
    // Opening share is 100501 / 200000 of one minor unit: 0.502505, so it rounds to 1.
    const [closing, opening] = apportionFee(
      1,
      { units: 99499n, scale: 0 },
      { units: 100501n, scale: 0 },
    );
    assert.deepEqual([closing, opening], [0, 1]);
    assert.equal(closing + opening, 1);
  });

  it("conserves fees across a long → short flip too", () => {
    const split = splitExecutionsOnFlip(
      [fill("buy", "300", "50.00", 99), fill("sell", "500", "52.00", 101)],
      "stocks",
    );
    assert.ok(split.ok);
    if (!split.ok) return;
    assert.equal(totalFees(split.groups), 200);
    assert.equal(totalQuantity(split.groups, "sell"), "500");
    assert.equal(totalQuantity(split.groups, "buy"), "300");
  });

  it("splits a fee of one minor unit without losing or duplicating it", () => {
    const split = splitExecutionsOnFlip(
      [fill("sell", "100", "10.00"), fill("buy", "150", "9.00", 1)],
      "stocks",
    );
    assert.ok(split.ok);
    if (!split.ok) return;
    assert.equal(totalFees(split.groups), 1, "one cent stays one cent");
  });

  it("apportions proportionally and exactly for a range of splits", () => {
    for (const [fee, first, second] of [
      [100, 1n, 1n],
      [101, 1n, 1n],
      [999, 2n, 7n],
      [1, 999n, 1n],
      [0, 5n, 5n],
    ] as const) {
      const [a, b] = apportionFee(fee, { units: first, scale: 0 }, { units: second, scale: 0 });
      assert.equal(a + b, fee, `total changed for fee ${fee}`);
      assert.ok(a >= 0 && b >= 0, `negative share for fee ${fee}`);
    }
  });

  it("each split group derives cleanly on its own", () => {
    const split = splitExecutionsOnFlip(
      [fill("sell", "500", "118.20", 320), fill("buy", "700", "117.00", 700)],
      "stocks",
    );
    assert.ok(split.ok);
    if (!split.ok) return;

    for (const group of split.groups) {
      const result = deriveTrade(group, ctx);
      assert.ok(result.ok, "a split group must never itself flip");
    }
  });

  it("splits a sequence of complete round trips into one trade each", () => {
    const split = splitExecutionsOnFlip(
      [
        fill("sell", "100", "20.00"), fill("buy", "100", "19.00"),
        fill("buy", "50", "18.00"), fill("sell", "50", "18.50"),
        fill("sell", "20", "19.00"), fill("buy", "20", "18.00"),
      ],
      "stocks",
    );
    assert.ok(split.ok);
    if (!split.ok) return;
    assert.equal(split.groups.length, 3);
    assert.equal(totalQuantity(split.groups), "340");
    for (const group of split.groups) {
      const result = deriveTrade(group, ctx);
      assert.ok(result.ok);
      if (!result.ok) continue;
      assert.equal(result.trade.status, "closed");
    }
  });
});
