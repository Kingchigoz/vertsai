import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  PNL_AGREEMENT_MINOR,
  precisionBoundMinor,
  reconcilePnl,
  isSourcePrecision,
} from "../lib/trading/pnl-reconciliation.ts";
import { buildTrade } from "../lib/trading/trades.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import type { Instrument } from "../lib/trading/instruments.ts";

/**
 * Which figure a trade's realised P&L comes from.
 *
 * The rule is a proof, not a preference: a source's own result is adopted only where the
 * difference from ours is inside what its published price precision could account for.
 * Everything here is about where that line falls, and about the fact that no broker's name
 * appears anywhere in the decision.
 */

const ROUNDED = { pricesAreExact: false, priceScale: 2 };
const EXACT = { pricesAreExact: true, priceScale: 4 };
const STOCKS = { market: "stocks", settlementCurrency: "USD" } as unknown as Instrument;

const base = {
  derivedNetMinor: -8000,
  reportedNetMinor: -8220,
  closed: true,
  quantity: "1500",
  instrument: STOCKS,
  currency: "USD",
};

describe("how far price rounding could move a result", () => {
  /* One whole tick across the position: half for the entry average, half for the exit. */
  it("is a tick of the published scale across the whole position", () => {
    assert.equal(precisionBoundMinor("1500", 2, STOCKS, "USD"), 1500, "$0.01 × 1500 = $15.00");
    assert.equal(precisionBoundMinor("500", 2, STOCKS, "USD"), 500, "$0.01 × 500 = $5.00");
    assert.equal(precisionBoundMinor("100", 2, STOCKS, "USD"), 100);
  });

  it("shrinks as the source publishes more decimals", () => {
    assert.equal(precisionBoundMinor("1000", 2, STOCKS, "USD"), 1000);
    assert.equal(precisionBoundMinor("1000", 3, STOCKS, "USD"), 100);
    assert.equal(precisionBoundMinor("1000", 4, STOCKS, "USD"), 10);
  });

  it("refuses a quantity or scale that is not one", () => {
    assert.equal(precisionBoundMinor("0", 2, STOCKS, "USD"), null);
    assert.equal(precisionBoundMinor("not a number", 2, STOCKS, "USD"), null);
    assert.equal(precisionBoundMinor("100", -1, STOCKS, "USD"), null);
  });
});

describe("which figure is adopted", () => {
  it("keeps ours when the source reports nothing", () => {
    const r = reconcilePnl({ ...base, reportedNetMinor: null });
    assert.equal(r.source, "derived");
    assert.equal(r.adjustmentMinor, 0);
    assert.equal(r.reason, "no-reported-figure");
  });

  /* An open position has not realised anything, so there is nothing to compare against. */
  it("keeps ours while the position is still open", () => {
    const r = reconcilePnl({ ...base, closed: false, precision: ROUNDED });
    assert.equal(r.source, "derived");
    assert.equal(r.reason, "position-open");
  });

  it("keeps ours when the source's prices are the real ones", () => {
    const r = reconcilePnl({ ...base, precision: EXACT });
    assert.equal(r.source, "derived");
    assert.equal(r.adjustmentMinor, 0);
    assert.equal(r.reason, "prices-exact");
    assert.equal(r.gapMinor, -220, "the gap is still reported, so a preview can show it");
  });

  it("keeps ours when nothing was said about the source at all", () => {
    const r = reconcilePnl({ ...base, precision: undefined });
    assert.equal(r.source, "derived");
    assert.equal(r.reason, "prices-exact", "silence is read as exact, never as permission");
  });

  it("treats a difference of a cent as the same number written twice", () => {
    for (const gap of [0, PNL_AGREEMENT_MINOR, -PNL_AGREEMENT_MINOR]) {
      const r = reconcilePnl({ ...base, reportedNetMinor: -8000 + gap, precision: ROUNDED });
      assert.equal(r.source, "derived", `gap ${gap}`);
      assert.equal(r.adjustmentMinor, 0);
      assert.equal(r.reason, "agrees");
    }
  });

  it("adopts the source's figure inside the bound", () => {
    const r = reconcilePnl({ ...base, precision: ROUNDED });
    assert.equal(r.source, "reported");
    assert.equal(r.adjustmentMinor, -220);
    assert.equal(r.boundMinor, 1500);
    assert.equal(r.reason, "within-precision-bound");
  });

  it("adopts a positive adjustment the same way", () => {
    const r = reconcilePnl({ ...base, reportedNetMinor: -7800, precision: ROUNDED });
    assert.equal(r.source, "reported");
    assert.equal(r.adjustmentMinor, 200, "the source may be better than ours, not only worse");
    assert.equal(r.gapMinor, 200);
  });

  /* Inclusive: a difference of exactly one tick is exactly what one tick can produce. */
  it("adopts a difference sitting exactly on the bound", () => {
    const r = reconcilePnl({ ...base, reportedNetMinor: -8000 - 1500, precision: ROUNDED });
    assert.equal(r.boundMinor, 1500);
    assert.equal(r.source, "reported");
    assert.equal(r.adjustmentMinor, -1500);
  });

  it("refuses a difference one minor unit beyond it", () => {
    const r = reconcilePnl({ ...base, reportedNetMinor: -8000 - 1501, precision: ROUNDED });
    assert.equal(r.source, "derived", "not rounding, so not adopted");
    assert.equal(r.adjustmentMinor, 0);
    assert.equal(r.boundMinor, 1500, "and the bound is kept, so a warning can explain itself");
    assert.equal(r.reason, "beyond-precision-bound");
  });

  /* The rule reads a declared capability, never a name. */
  it("depends on nothing but the declared precision", () => {
    const tight = reconcilePnl({ ...base, precision: { pricesAreExact: false, priceScale: 4 } });
    assert.equal(tight.boundMinor, 15, "four decimals leaves almost no room");
    assert.equal(tight.source, "derived", "so the same gap is no longer explainable");
    assert.equal(tight.reason, "beyond-precision-bound");
  });
});

describe("what a caller may declare", () => {
  it("accepts a precision and refuses anything that is not one", () => {
    assert.equal(isSourcePrecision({ pricesAreExact: false, priceScale: 2 }), true);
    assert.equal(isSourcePrecision({ pricesAreExact: false, priceScale: -1 }), false);
    assert.equal(isSourcePrecision({ pricesAreExact: false, priceScale: 99 }), false);
    assert.equal(isSourcePrecision({ pricesAreExact: "no", priceScale: 2 }), false);
    assert.equal(isSourcePrecision({ priceScale: 2 }), false);
    assert.equal(isSourcePrecision(null), false);
  });
});

/* ──────────────────────────────────────────── through the canonical builder ───── */

const account = {
  id: "acc-1", name: "A", category: "cash", markets: ["stocks"], currency: "USD",
  capitalKind: "cash", status: "active", broker: null, startingBalanceMinor: null,
  propFirm: null, accountSizeMinor: null, phase: null, sourceAccountId: null,
  timezone: "UTC", dayBoundaryMinutes: 0, rules: null, externalIds: [],
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", revision: 1,
} as unknown as TradingAccount;

const fill = (seq: number, side: "buy" | "sell", qty: string, px: string, min: number, fee = 0) => ({
  sequence: seq, side, quantity: qty, price: px,
  at: `2026-09-16T15:${String(min).padStart(2, "0")}:00.000Z`,
  feeMinor: fee, externalId: null, fingerprint: null,
});

function build(over: Record<string, unknown> = {}, fills = [
  fill(0, "sell", "1500", "0.70", 0, 750),
  fill(1, "buy", "1500", "0.74", 5, 750),
]) {
  const built = buildTrade(
    { accountId: "acc-1", market: "stocks", symbol: "AAA", instrument: STOCKS, executions: fills, ...over },
    account,
  );
  assert.equal(built.ok, true, "the fixture should build");
  if (!built.ok) throw new Error("unreachable");
  return built.trade;
}

describe("what the canonical trade stores", () => {
  it("leaves a manual trade derived, with no adjustment", () => {
    const trade = build();
    assert.equal(trade.pnlSource, "derived");
    assert.equal(trade.pnlAdjustmentMinor, 0);
    assert.equal(trade.pnlBoundMinor, null);
    assert.equal(trade.netPnlMinor, trade.grossPnlMinor - trade.feesTotalMinor);
  });

  it("leaves an exact-price import derived, with no adjustment", () => {
    const trade = build({
      source: "import",
      reportedNetPnlMinor: -6500,
      sourcePrecision: EXACT,
    });
    assert.equal(trade.pnlSource, "derived");
    assert.equal(trade.pnlAdjustmentMinor, 0);
    assert.equal(trade.reportedNetPnlMinor, -6500, "the source's figure is still kept");
  });

  it("adopts the source's figure within the bound, and says so", () => {
    /* gross (0.70 − 0.74) × 1500 = −60.00, fees 15.00, derived −75.00. */
    const trade = build({
      source: "import",
      reportedNetPnlMinor: -7720,
      sourcePrecision: ROUNDED,
    });

    assert.equal(trade.grossPnlMinor, -6000, "gross is untouched by any of this");
    assert.equal(trade.feesTotalMinor, 1500, "and so are the fees");
    assert.equal(trade.pnlAdjustmentMinor, -220);
    assert.equal(trade.netPnlMinor, -7720, "the canonical net is the source's figure");
    assert.equal(trade.pnlSource, "reported");
    assert.equal(trade.pnlBoundMinor, 1500);
  });

  it("keeps the identity closed in every case", () => {
    for (const over of [
      {},
      { source: "import", reportedNetPnlMinor: -7720, sourcePrecision: ROUNDED },
      { source: "import", reportedNetPnlMinor: -7300, sourcePrecision: ROUNDED },
      { source: "import", reportedNetPnlMinor: -9999, sourcePrecision: ROUNDED },
    ]) {
      const trade = build(over);
      assert.equal(
        trade.netPnlMinor,
        trade.grossPnlMinor - trade.feesTotalMinor + trade.pnlAdjustmentMinor,
        JSON.stringify(over),
      );
    }
  });

  it("never bends gross or fees to reach the source's number", () => {
    const plain = build();
    const adopted = build({ source: "import", reportedNetPnlMinor: -7720, sourcePrecision: ROUNDED });
    assert.equal(adopted.grossPnlMinor, plain.grossPnlMinor);
    assert.equal(adopted.commissionMinor, plain.commissionMinor);
    assert.equal(adopted.feesTotalMinor, plain.feesTotalMinor);
  });

  it("keeps ours when the gap is beyond what rounding explains", () => {
    const trade = build({ source: "import", reportedNetPnlMinor: -9999, sourcePrecision: ROUNDED });
    assert.equal(trade.pnlSource, "derived");
    assert.equal(trade.pnlAdjustmentMinor, 0);
    assert.equal(trade.netPnlMinor, -7500, "our own arithmetic, unchanged");
    assert.equal(trade.reportedNetPnlMinor, -9999, "theirs kept, so the disagreement survives");
  });

  it("leaves an open position derived, whatever the source claims", () => {
    const trade = build(
      { source: "import", reportedNetPnlMinor: -7720, sourcePrecision: ROUNDED },
      [fill(0, "sell", "1500", "0.70", 0, 750), fill(1, "buy", "500", "0.74", 5, 250)],
    );
    assert.equal(trade.status, "open");
    assert.equal(trade.pnlSource, "derived");
    assert.equal(trade.pnlAdjustmentMinor, 0);
  });

  it("works the same way on a long trade", () => {
    const trade = build(
      { source: "import", reportedNetPnlMinor: 5780, sourcePrecision: ROUNDED },
      [fill(0, "buy", "1000", "2.00", 0, 500), fill(1, "sell", "1000", "2.06", 5, 500)],
    );
    assert.equal(trade.direction, "long");
    assert.equal(trade.grossPnlMinor, 6000, "(2.06 − 2.00) × 1000");
    assert.equal(trade.feesTotalMinor, 1000);
    assert.equal(trade.pnlAdjustmentMinor, 780, "derived 50.00 against a reported 57.80");
    assert.equal(trade.netPnlMinor, 5780);
    assert.equal(trade.pnlSource, "reported");
  });

  /*
   * Fees are part of the derived side, so they move the gap the comparison is made
   * against. The same reported figure is adopted against one fee schedule and refused
   * against another — which is the rule reading the whole trade rather than its prices.
   */
  it("compares against the net, fees included, not against gross", () => {
    const withFees = build(
      { source: "import", reportedNetPnlMinor: -7720, sourcePrecision: ROUNDED },
      [fill(0, "sell", "1500", "0.70", 0, 750), fill(1, "buy", "1500", "0.74", 5, 750)],
    );
    assert.equal(withFees.feesTotalMinor, 1500);
    assert.equal(withFees.pnlAdjustmentMinor, -220, "derived −75.00 against a reported −77.20");
    assert.equal(withFees.pnlSource, "reported");

    const withoutFees = build(
      { source: "import", reportedNetPnlMinor: -7720, sourcePrecision: ROUNDED },
      [fill(0, "sell", "1500", "0.70", 0, 0), fill(1, "buy", "1500", "0.74", 5, 0)],
    );
    assert.equal(withoutFees.feesTotalMinor, 0);
    assert.equal(
      withoutFees.pnlSource,
      "derived",
      "derived −60.00 now sits 17.20 from the report, past the 15.00 a tick can explain",
    );
    assert.equal(withoutFees.pnlAdjustmentMinor, 0);
  });

  it("refuses a precision that is not one, rather than ignoring it", () => {
    const built = buildTrade(
      {
        accountId: "acc-1", market: "stocks", symbol: "AAA", instrument: STOCKS,
        executions: [fill(0, "sell", "100", "1.00", 0), fill(1, "buy", "100", "1.00", 5)],
        sourcePrecision: { pricesAreExact: false, priceScale: -3 } as never,
      },
      account,
    );
    assert.equal(built.ok, false);
    if (built.ok) return;
    assert.equal(built.reason, "invalid-metadata");
  });
});
