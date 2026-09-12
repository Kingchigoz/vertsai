import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  formatInstrumentDecimal,
  formatPrice,
  formatQuantity,
} from "../lib/trading/formatting.ts";
import { formatCapital, formatMoney, formatPnl } from "../lib/trading/money.ts";

const plain = (value: string) => value.replaceAll("\u00a0", " ");

describe("presentation number formatting", () => {
  it("formats nominal capital without unnecessary minor units", () => {
    assert.equal(plain(formatCapital({ minor: 250_000, currency: "USD" })), "$2,500");
    assert.equal(plain(formatCapital({ minor: 2_500_000, currency: "USD" })), "$25,000");
    assert.equal(plain(formatCapital({ minor: 250_050, currency: "USD" })), "$2,500.50");
    assert.equal(plain(formatCapital({ minor: 1_250, currency: "JPY" })), "¥1,250");
    assert.equal(plain(formatMoney({ minor: 250_000, currency: "USD" })), "$2,500.00");
  });

  it("formats P&L with currency precision and intentional signs", () => {
    assert.equal(plain(formatPnl({ minor: -660, currency: "USD" })), "-$6.60");
    assert.equal(plain(formatPnl({ minor: 10_755, currency: "USD" })), "+$107.55");
    assert.equal(plain(formatPnl({ minor: 235, currency: "USD" })), "+$2.35");
    assert.equal(plain(formatPnl({ minor: 0, currency: "USD" })), "$0.00");
  });

  it("formats stock prices cleanly without changing meaningful precision", () => {
    assert.equal(formatPrice("3.5", "stocks"), "3.50");
    assert.equal(formatPrice("3.2000000000", "stocks"), "3.20");
    assert.equal(formatPrice("3.205", "stocks"), "3.205");
    assert.equal(formatPrice("16.6666666667", "stocks"), "16.6667");
  });

  it("keeps legitimate forex, crypto and futures precision", () => {
    assert.equal(formatPrice("1.08453125", "forex"), "1.08453125");
    assert.equal(formatPrice("0.000000001234", "crypto"), "0.000000001234");
    assert.equal(
      formatPrice("100.03125", "futures", {
        market: "futures",
        settlementCurrency: "USD",
        root: "ZB",
        contractMonth: "2026-09",
        tickSize: "0.03125",
        tickValue: "15.625",
      }),
      "100.03125",
    );
  });

  it("removes only insignificant quantity zeroes", () => {
    assert.equal(formatQuantity("1.000000"), "1");
    assert.equal(formatQuantity("0.00123000"), "0.00123");
    assert.equal(formatQuantity("0.000000001234567890"), "0.00000000123456789");
  });

  it("formats numeric instrument details by their meaning", () => {
    assert.equal(formatInstrumentDecimal("3.500000", "options", "strike"), "3.50");
    assert.equal(formatInstrumentDecimal("0.00010000", "forex", "pipSize"), "0.00010");
    assert.equal(formatInstrumentDecimal("12.500000", "futures", "tickValue"), "12.5");
  });
});
