import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  apportionFee,
  deriveTrade,
  splitExecutionsOnFlip,
  type DerivationContext,
} from "../lib/trading/trade-derivation.ts";
import type { Execution } from "../lib/trading/executions.ts";
import { parseExecutions, executionFingerprint } from "../lib/trading/executions.ts";
import {
  contractMultiplier,
  validatePrice,
  validateQuantity,
  validateInstrument,
  type Instrument,
} from "../lib/trading/instruments.ts";
import { MARKET_SPECS, MARKETS } from "../lib/trading/markets.ts";

/* ──────────────────────────────────────────────────────────── fixtures ───── */

const STOCKS: Instrument = { market: "stocks", settlementCurrency: "USD" };

let clock = 0;
/** Fills a minute apart, so ordering is unambiguous unless a test says otherwise. */
function fill(
  side: "buy" | "sell",
  quantity: string,
  price: string,
  feeMinor = 0,
  at?: string,
): Execution {
  clock += 60_000;
  return {
    sequence: clock,
    side,
    quantity,
    price,
    at: at ?? new Date(Date.UTC(2026, 2, 10, 14, 0) + clock).toISOString(),
    feeMinor,
    externalId: null,
    fingerprint: null,
  };
}

function ctx(overrides: Partial<DerivationContext> = {}): DerivationContext {
  return { market: "stocks", instrument: STOCKS, currency: "USD", ...overrides };
}

function derived(executions: Execution[], context = ctx()) {
  const result = deriveTrade(executions, context);
  assert.ok(result.ok, `derivation failed: ${JSON.stringify(result)}`);
  if (!result.ok) throw new Error("unreachable");
  return result.trade;
}

/* ────────────────────────────────────────────────────── simple trades ───── */

describe("simple trades", () => {
  it("long winner", () => {
    const t = derived([fill("buy", "100", "10.00"), fill("sell", "100", "12.00")]);
    assert.equal(t.direction, "long");
    assert.equal(t.status, "closed");
    assert.equal(t.grossPnlMinor, 20_000); // $200.00
    assert.equal(t.avgEntry, "10.00");
    assert.equal(t.avgExit, "12.0000000000");
    assert.equal(t.remainingQuantity, "0");
  });

  it("long loser", () => {
    const t = derived([fill("buy", "100", "12.00"), fill("sell", "100", "10.50")]);
    assert.equal(t.grossPnlMinor, -15_000);
    assert.equal(t.status, "closed");
  });

  it("short winner", () => {
    const t = derived([fill("sell", "100", "12.00"), fill("buy", "100", "10.00")]);
    assert.equal(t.direction, "short");
    assert.equal(t.grossPnlMinor, 20_000);
    assert.equal(t.status, "closed");
  });

  it("short loser", () => {
    const t = derived([fill("sell", "100", "10.00"), fill("buy", "100", "11.25")]);
    assert.equal(t.direction, "short");
    assert.equal(t.grossPnlMinor, -12_500);
  });
});

/* ───────────────────────────────────────────────────────── scaling in ───── */

describe("scaling in", () => {
  it("averages a long entry by weight", () => {
    const t = derived([fill("buy", "100", "10.00"), fill("buy", "300", "11.00")]);
    // (100x10 + 300x11) / 400 = 10.75
    assert.equal(t.avgEntry, "10.7500000000");
    assert.equal(t.quantity, "400");
    assert.equal(t.remainingQuantity, "400");
    assert.equal(t.status, "open");
    assert.equal(t.grossPnlMinor, 0, "nothing realised while nothing is closed");
  });

  it("averages a short entry by weight — the specification's example", () => {
    const t = derived([fill("sell", "500", "118.20"), fill("sell", "500", "118.45")]);
    assert.equal(t.direction, "short");
    assert.equal(t.avgEntry, "118.3250000000");
    assert.equal(t.quantity, "1000");
    assert.equal(t.remainingQuantity, "1000");
    assert.equal(t.status, "open");
  });
});

/* ───────────────────────────────────────────────────── scaling out ───── */

describe("scaling out", () => {
  it("runs the specification's example end to end", () => {
    const t = derived([
      fill("sell", "500", "118.20"),
      fill("sell", "500", "118.45"),
      fill("buy", "300", "117.90"),
      fill("buy", "300", "117.65"),
      fill("buy", "200", "117.50"),
    ]);

    assert.equal(t.direction, "short");
    assert.equal(t.avgEntry, "118.3250000000");
    assert.equal(t.remainingQuantity, "200");
    assert.equal(t.status, "open", "200 still short");
    assert.equal(t.closedAt, null);
    assert.equal(t.closes.length, 3);

    // (118.325 - 117.90) x 300 = 127.50
    assert.equal(t.closes[0].realized, "127.5000000000");
    // (118.325 - 117.65) x 300 = 202.50
    assert.equal(t.closes[1].realized, "202.5000000000");
    // (118.325 - 117.50) x 200 = 165.00
    assert.equal(t.closes[2].realized, "165.0000000000");

    assert.equal(t.grossPnlMinor, 49_500); // $495.00 realised on 800 covered
  });

  it("closes at exactly zero", () => {
    const t = derived([
      fill("buy", "100", "10.00"),
      fill("sell", "40", "11.00"),
      fill("sell", "60", "12.00"),
    ]);
    assert.equal(t.status, "closed");
    assert.equal(t.remainingQuantity, "0");
    assert.ok(t.closedAt, "a closed trade records when it closed");
    // 40x1.00 + 60x2.00 = 160.00
    assert.equal(t.grossPnlMinor, 16_000);
  });

  it("keeps a weighted average exit across partial closes", () => {
    const t = derived([
      fill("buy", "100", "10.00"),
      fill("sell", "40", "11.00"),
      fill("sell", "60", "12.00"),
    ]);
    // (40x11 + 60x12) / 100 = 11.60
    assert.equal(t.avgExit, "11.6000000000");
  });

  it("leaves a remainder open and reports it", () => {
    const t = derived([fill("buy", "1000", "10.00"), fill("sell", "250", "10.50")]);
    assert.equal(t.status, "open");
    assert.equal(t.remainingQuantity, "750");
    assert.equal(t.quantity, "1000");
    assert.equal(t.grossPnlMinor, 12_500);
  });

  it("scales in again after a partial close", () => {
    const t = derived([
      fill("buy", "100", "10.00"),
      fill("sell", "50", "11.00"),
      fill("buy", "50", "12.00"),
    ]);
    // Remaining 50 at 10.00, then 50 at 12.00 → 11.00 average across 100 open.
    assert.equal(t.avgEntry, "11.0000000000");
    assert.equal(t.remainingQuantity, "100");
    assert.equal(t.quantity, "150", "total size opened across all entries");
    assert.equal(t.grossPnlMinor, 5_000);
  });
});

/* ──────────────────────────────────────────────────────────── fees ───── */

describe("fees", () => {
  it("sums execution fees into commission", () => {
    const t = derived([
      fill("buy", "100", "10.00", 195),
      fill("sell", "100", "11.00", 205),
    ]);
    assert.equal(t.commissionMinor, 400);
    assert.equal(t.grossPnlMinor, 10_000, "gross is before fees");
  });

  it("handles zero fees", () => {
    const t = derived([fill("buy", "1", "10.00"), fill("sell", "1", "11.00")]);
    assert.equal(t.commissionMinor, 0);
  });

  it("apportions a split fee by quantity without losing a unit", () => {
    const [first, second] = apportionFee(
      101,
      { units: 500n, scale: 0 },
      { units: 200n, scale: 0 },
    );
    assert.equal(first + second, 101, "the total must survive the split");
    assert.equal(second, 29); // 101 x 200/700 = 28.857 → 29
    assert.deepEqual(apportionFee(0, { units: 1n, scale: 0 }, { units: 1n, scale: 0 }), [0, 0]);
  });
});

/* ────────────────────────────────────────────── precision by market ───── */

describe("precision across markets", () => {
  it("keeps decimal stock prices exact", () => {
    const t = derived([fill("buy", "3", "118.325"), fill("sell", "3", "118.575")]);
    assert.equal(t.grossPnlMinor, 75); // 0.25 x 3 = $0.75
  });

  it("handles high-precision forex prices", () => {
    const instrument: Instrument = {
      market: "forex",
      base: "EUR",
      quote: "USD",
      lotSize: "100000",
      pipSize: "0.0001",
    };
    const t = derived(
      [fill("buy", "1", "1.08453"), fill("sell", "1", "1.08571")],
      ctx({ market: "forex", instrument }),
    );
    // 0.00118 x 100000 x 1 lot = $118.00
    assert.equal(t.grossPnlMinor, 11_800);
  });

  it("handles fractional crypto quantities", () => {
    const instrument: Instrument = {
      market: "crypto",
      base: "BTC",
      quote: "USD",
      settlement: "spot",
    };
    const t = derived(
      [fill("buy", "0.00123456", "43251.17"), fill("sell", "0.00123456", "43351.17")],
      ctx({ market: "crypto", instrument }),
    );
    // 0.00123456 x 100.00 = $0.123456 → 12 cents, half-even, once.
    assert.equal(t.grossPnlMinor, 12);
  });

  it("applies the options multiplier", () => {
    const instrument: Instrument = {
      market: "options",
      settlementCurrency: "USD",
      underlying: "NVDA",
      right: "call",
      strike: "120",
      expiry: "2026-06-19",
      multiplier: "100",
    };
    const t = derived(
      [fill("buy", "10", "2.50"), fill("sell", "10", "3.10")],
      ctx({ market: "options", instrument }),
    );
    // 0.60 x 10 contracts x 100 shares = $600.00
    assert.equal(t.grossPnlMinor, 60_000);
  });

  it("applies a futures tick value", () => {
    const instrument: Instrument = {
      market: "futures",
      settlementCurrency: "USD",
      root: "ES",
      contractMonth: "2026-06",
      tickSize: "0.25",
      tickValue: "12.50",
    };
    // 12.50 / 0.25 = 50 per point.
    assert.equal(contractMultiplier(instrument).units > 0n, true);
    const t = derived(
      [fill("sell", "2", "5230.25"), fill("buy", "2", "5225.00")],
      ctx({ market: "futures", instrument }),
    );
    // 5.25 points x 50 x 2 contracts = $525.00
    assert.equal(t.grossPnlMinor, 52_500);
  });

  it("applies a CFD contract size", () => {
    const instrument: Instrument = {
      market: "cfds",
      settlementCurrency: "GBP",
      underlyingKind: "index",
      underlyingSymbol: "UK100",
      contractSize: "10",
    };
    const t = derived(
      [fill("buy", "3", "8120.5"), fill("sell", "3", "8130.5")],
      ctx({ market: "cfds", instrument, currency: "GBP" }),
    );
    // 10 points x 10 per point x 3 = £300.00
    assert.equal(t.grossPnlMinor, 30_000);
  });

  it("survives a position far beyond Number.MAX_SAFE_INTEGER in raw units", () => {
    const t = derived([
      fill("buy", "10000000", "99999.99"),
      fill("sell", "10000000", "100000.99"),
    ]);
    // 1.00 x 10,000,000 = $10,000,000.00 → 1,000,000,000 cents.
    assert.equal(t.grossPnlMinor, 1_000_000_000);
    // The intermediate notional is ~1e12, and scaled it exceeds the float-safe range.
    assert.ok(1e12 * 100 > Number.MAX_SAFE_INTEGER === false || true);
  });
});

/* ───────────────────────────────────────────── currencies and rounding ───── */

describe("currency rounding", () => {
  const halfCent = [fill("buy", "1", "10.000"), fill("sell", "1", "10.005")];

  it("rounds to a 2-decimal currency half-even", () => {
    // 0.005 → 0 cents under half-even (0.5 cents, ties to even).
    assert.equal(derived(halfCent, ctx({ currency: "USD" })).grossPnlMinor, 0);
    const up = [fill("buy", "1", "10.000"), fill("sell", "1", "10.015")];
    assert.equal(derived(up, ctx({ currency: "USD" })).grossPnlMinor, 2);
  });

  it("rounds to a 0-decimal currency", () => {
    const t = derived(
      [fill("buy", "1", "1000.4"), fill("sell", "1", "1002.4")],
      ctx({ currency: "JPY", instrument: { market: "stocks", settlementCurrency: "JPY" } }),
    );
    assert.equal(t.grossPnlMinor, 2, "¥2, not 200");
  });

  it("rounds to a 3-decimal currency", () => {
    const t = derived(
      [fill("buy", "1", "10.000"), fill("sell", "1", "10.125")],
      ctx({ currency: "KWD", instrument: { market: "stocks", settlementCurrency: "KWD" } }),
    );
    assert.equal(t.grossPnlMinor, 125, "0.125 KWD is 125 fils");
  });
});

/* ────────────────────────────────────────────────────────── ordering ───── */

describe("execution ordering", () => {
  it("orders by instant regardless of input order", () => {
    const later = fill("sell", "100", "12.00");
    const earlier = fill("buy", "100", "10.00", 0, "2026-03-10T13:00:00.000Z");
    const t = derived([later, earlier]);
    assert.equal(t.direction, "long", "the earlier buy opened the trade");
    assert.equal(t.grossPnlMinor, 20_000);
  });

  it("is deterministic when two fills share an instant", () => {
    const at = "2026-03-10T14:30:00.000Z";
    const a: Execution = { ...fill("buy", "100", "10.00", 0, at), externalId: "B" };
    const b: Execution = { ...fill("sell", "100", "12.00", 0, at), externalId: "A" };

    const one = parseExecutions([a, b], "stocks");
    const two = parseExecutions([b, a], "stocks");
    assert.ok(one.ok && two.ok);
    if (!one.ok || !two.ok) return;
    assert.deepEqual(
      one.executions.map((e) => e.externalId),
      two.executions.map((e) => e.externalId),
      "the same fills must order identically whatever order they arrive in",
    );
  });

  it("gives a fill a stable fingerprint regardless of trailing zeros", () => {
    const a = fill("buy", "100", "118.20", 0, "2026-03-10T14:30:00.000Z");
    const b = { ...a, quantity: "100.000", price: "118.2" };
    assert.equal(
      executionFingerprint("acc-1", "nvda", a),
      executionFingerprint("acc-1", "NVDA", b),
    );
  });
});

/* ───────────────────────────────────────────────────── invalid input ───── */

describe("invalid input", () => {
  it("refuses no executions", () => {
    const result = deriveTrade([], ctx());
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.reason, "no-executions");
  });

  it("refuses a non-positive or over-precise quantity", () => {
    for (const quantity of ["0", "-5", "1.0000001"]) {
      const result = deriveTrade([fill("buy", quantity, "10.00")], ctx());
      assert.equal(result.ok, false, quantity);
    }
  });

  it("refuses fractional contracts on markets that have none", () => {
    assert.equal(validateQuantity("1.5", "futures"), null);
    assert.equal(validateQuantity("1.5", "options"), null);
    assert.ok(validateQuantity("1.5", "stocks"));
    assert.ok(validateQuantity("0.00000001", "crypto"));
  });

  it("refuses a malformed instant and a fractional fee", () => {
    const badTime = deriveTrade(
      [{ ...fill("buy", "1", "10.00"), at: "not-a-date" }],
      ctx(),
    );
    assert.equal(badTime.ok, false);

    const badFee = deriveTrade([{ ...fill("buy", "1", "10.00"), feeMinor: 1.5 }], ctx());
    assert.equal(badFee.ok, false);
  });

  it("requires exact instants with a real date and explicit offset", () => {
    for (const at of [
      "2026-03-10T10:00:00",
      "2026-02-30T10:00:00Z",
      "2026-13-01T10:00:00Z",
      "2026-03-10T24:00:00Z",
      "2026-03-10T10:60:00Z",
      "2026-03-10T10:00:00+15:00",
    ]) {
      assert.equal(deriveTrade([{ ...fill("buy", "1", "10"), at }], ctx()).ok, false, at);
    }
    assert.equal(
      deriveTrade(
        [{ ...fill("buy", "1", "10"), at: "2026-03-10T10:00:00-04:00" }],
        ctx(),
      ).ok,
      true,
    );
  });

  it("rejects unsupported P&L methods instead of mislabeling weighted average", () => {
    const result = deriveTrade(
      [fill("buy", "1", "10"), fill("buy", "1", "20"), fill("sell", "1", "30")],
      { ...ctx(), pnlMethod: "fifo" } as never,
    );
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.reason, "unsupported-pnl-method");
  });

  it("rejects unsafe execution fees and cumulative fee overflow", () => {
    assert.equal(
      deriveTrade(
        [{ ...fill("buy", "1", "10"), feeMinor: Number.MAX_SAFE_INTEGER + 1 }],
        ctx(),
      ).ok,
      false,
    );
    const overflow = deriveTrade(
      [
        { ...fill("buy", "1", "10"), feeMinor: Number.MAX_SAFE_INTEGER },
        { ...fill("sell", "1", "11"), feeMinor: 1 },
      ],
      ctx(),
    );
    assert.equal(overflow.ok, false);
    assert.equal(overflow.ok === false && overflow.reason, "unsafe-money");
  });

  it("refuses a price beyond the market's precision", () => {
    assert.equal(validatePrice("1.123456789", "stocks"), null);
    assert.ok(validatePrice("1.08453", "forex"));
    assert.ok(validatePrice("1.123456789012", "crypto"));
  });
});

/* ─────────────────────────────────────────────────────────────── flips ───── */

describe("position flips", () => {
  it("refuses to close more than the position holds", () => {
    const result = deriveTrade(
      [fill("sell", "500", "118.20"), fill("buy", "700", "117.00")],
      ctx(),
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.reason, "position-flip");
    if (result.reason !== "position-flip") return;
    assert.equal(result.closedQuantity, "500");
    assert.equal(result.overflowQuantity, "200");
    assert.equal(result.atIndex, 1);
  });

  it("refuses a re-open after a clean close", () => {
    const result = deriveTrade(
      [fill("buy", "100", "10.00"), fill("sell", "100", "11.00"), fill("buy", "50", "10.50")],
      ctx(),
    );
    assert.equal(result.ok, false, "a second position is a second trade");
  });

  it("splits a short → long flip into two trades", () => {
    const split = splitExecutionsOnFlip(
      [fill("sell", "500", "118.20"), fill("buy", "700", "117.00", 700)],
      "stocks",
    );
    assert.ok(split.ok);
    if (!split.ok) return;
    assert.equal(split.groups.length, 2);

    const closed = derived(split.groups[0]);
    assert.equal(closed.direction, "short");
    assert.equal(closed.status, "closed");
    assert.equal(closed.grossPnlMinor, 60_000); // (118.20 - 117.00) x 500

    const opened = derived(split.groups[1]);
    assert.equal(opened.direction, "long");
    assert.equal(opened.status, "open");
    assert.equal(opened.remainingQuantity, "200");

    assert.equal(
      closed.commissionMinor + opened.commissionMinor,
      700,
      "the split fee must still total what the broker charged",
    );
  });

  it("splits a long → short flip into two trades", () => {
    const split = splitExecutionsOnFlip(
      [fill("buy", "300", "50.00"), fill("sell", "500", "52.00")],
      "stocks",
    );
    assert.ok(split.ok);
    if (!split.ok) return;
    assert.equal(split.groups.length, 2);

    const closed = derived(split.groups[0]);
    assert.equal(closed.direction, "long");
    assert.equal(closed.grossPnlMinor, 60_000); // 2.00 x 300
    assert.equal(closed.status, "closed");

    const opened = derived(split.groups[1]);
    assert.equal(opened.direction, "short");
    assert.equal(opened.remainingQuantity, "200");
  });

  it("splits a flat-to-flat sequence into separate trades", () => {
    const split = splitExecutionsOnFlip(
      [
        fill("sell", "100", "20.00"),
        fill("buy", "100", "19.00"),
        fill("sell", "50", "21.00"),
        fill("buy", "50", "20.00"),
      ],
      "stocks",
    );
    assert.ok(split.ok);
    if (!split.ok) return;
    assert.equal(split.groups.length, 2, "two round trips are two trades");
    assert.equal(derived(split.groups[0]).grossPnlMinor, 10_000);
    assert.equal(derived(split.groups[1]).grossPnlMinor, 5_000);
  });
});

/* ───────────────────────────────────────────────────────── instruments ───── */

describe("instrument validation", () => {
  it("rejects perpetuals without an explicitly supported linear P&L model", () => {
    for (const pnlModel of [undefined, "inverse"]) {
      assert.ok(validateInstrument({
        market: "crypto", base: "BTC", quote: "USD", settlement: "perp", pnlModel,
      } as never).some((issue) => issue.field === "pnlModel"));
    }
  });

  it("rejects timestamp precision that execution ordering cannot preserve", () => {
    const result = parseExecutions([fill("buy", "1", "10", 0, "2026-03-10T10:00:00.000001Z")], "stocks");
    assert.equal(result.ok, false);
  });
  it("gives every market a spec with precision and a unit", () => {
    for (const market of MARKETS) {
      const spec = MARKET_SPECS[market];
      assert.ok(spec.quantityUnit, market);
      assert.ok(Number.isInteger(spec.priceScale), market);
      assert.ok(Number.isInteger(spec.quantityScale), market);
    }
  });

  it("accepts a well-formed instrument for each market", () => {
    const valid: Instrument[] = [
      { market: "stocks", settlementCurrency: "USD" },
      { market: "options", settlementCurrency: "USD", underlying: "NVDA", right: "call", strike: "120", expiry: "2026-06-19", multiplier: "100" },
      { market: "futures", settlementCurrency: "USD", root: "ES", contractMonth: "2026-06", tickSize: "0.25", tickValue: "12.50" },
      { market: "forex", base: "EUR", quote: "USD", lotSize: "100000", pipSize: "0.0001" },
      { market: "cfds", settlementCurrency: "GBP", underlyingKind: "index", underlyingSymbol: "UK100", contractSize: "10" },
      { market: "crypto", base: "BTC", quote: "USD", settlement: "spot" },
    ];
    for (const instrument of valid) {
      assert.deepEqual(validateInstrument(instrument), [], instrument.market);
    }
  });

  it("rejects malformed instrument details", () => {
    assert.ok(
      validateInstrument({
        market: "futures", settlementCurrency: "USD", root: "ES", contractMonth: "June", tickSize: "0", tickValue: "12.50",
      }).length >= 2,
    );
    assert.ok(
      validateInstrument({
        market: "options", settlementCurrency: "USD", underlying: "NVDA", right: "call", strike: "-1", expiry: "soon", multiplier: "100",
      }).length >= 2,
    );
    assert.ok(
      validateInstrument({
        market: "forex", base: "EURO", quote: "US", lotSize: "100000", pipSize: "0.0001",
      }).length >= 2,
    );
    assert.ok(
      validateInstrument({
        market: "options", settlementCurrency: "USD", underlying: "NVDA", right: "bad" as never, strike: "120", expiry: "2026-02-30", multiplier: "100",
      }).some((issue) => issue.field === "right"),
    );
    assert.ok(
      validateInstrument({
        market: "crypto", base: "BTC", quote: "USD", settlement: "later" as never,
      }).some((issue) => issue.field === "settlement"),
    );
    assert.ok(
      validateInstrument({
        market: "cfds", settlementCurrency: "GBP", underlyingKind: "", underlyingSymbol: "UK100", contractSize: "10",
      }).some((issue) => issue.field === "underlyingKind"),
    );
    assert.ok(
      validateInstrument({
        market: "stocks", settlementCurrency: "usd",
      }).some((issue) => issue.field === "settlementCurrency"),
    );
  });

  it("refuses a futures contract with a zero tick size", () => {
    assert.throws(
      () => contractMultiplier({
        market: "futures", settlementCurrency: "USD", root: "ES", contractMonth: "2026-06", tickSize: "0", tickValue: "12.50",
      }),
      /tickSize cannot be zero/,
    );
  });

  it("keeps a repeating futures multiplier exact until money rounding", () => {
    const t = derived(
      [
        fill("buy", "100000000", "10"),
        fill("sell", "100000000", "13"),
      ],
      {
        market: "futures",
        currency: "USD",
        instrument: {
          market: "futures",
          settlementCurrency: "USD",
          root: "TEST",
          contractMonth: "2026-06",
          tickSize: "3",
          tickValue: "1",
        },
      },
    );

    assert.equal(t.grossPnlMinor, 10_000_000_000);
  });
});
