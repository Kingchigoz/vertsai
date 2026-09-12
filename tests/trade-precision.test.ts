import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deriveTrade, type DerivationContext } from "../lib/trading/trade-derivation.ts";
import type { Execution } from "../lib/trading/executions.ts";
import type { Instrument } from "../lib/trading/instruments.ts";
import { currencyExponent } from "../lib/trading/money.ts";

/**
 * An independent oracle.
 *
 * This oracle walks fills in independently implemented rational arithmetic, with no
 * rounding until conversion to minor units. Every production result must agree exactly.
 *
 * Deliberately written from the specification rather than by reusing anything from
 * lib/trading, so a mistake in the reducer cannot hide inside its own test.
 */
interface Fraction {
  n: bigint;
  d: bigint;
}

const fr = (n: bigint, d = 1n): Fraction => {
  if (d < 0n) return { n: -n, d: -d };
  return { n, d };
};

const add = (a: Fraction, b: Fraction) => fr(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Fraction, b: Fraction) => fr(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Fraction, b: Fraction) => fr(a.n * b.n, a.d * b.d);
const div = (a: Fraction, b: Fraction) => fr(a.n * b.d, a.d * b.n);
const isZero = (a: Fraction) => a.n === 0n;

/** Parses a canonical decimal string into an exact fraction. */
function fraction(text: string): Fraction {
  const negative = text.startsWith("-");
  const [whole, decimals = ""] = (negative ? text.slice(1) : text).split(".");
  const n = BigInt(`${whole}${decimals}`);
  return fr(negative ? -n : n, 10n ** BigInt(decimals.length));
}

/** Rounds a fraction to an integer, half to even — matching the money boundary. */
function roundHalfEven(value: Fraction): bigint {
  const negative = value.n < 0n;
  const n = negative ? -value.n : value.n;
  const d = value.d;

  const q = n / d;
  const r = n % d;
  const twice = r * 2n;

  let carry = 0n;
  if (twice > d) carry = 1n;
  else if (twice === d && q % 2n !== 0n) carry = 1n;

  const result = q + carry;
  return negative ? -result : result;
}

/** The exact realised P&L of a run of fills, in minor units. */
function exactRealizedMinor(
  executions: readonly Execution[],
  multiplier: Fraction,
  currency: string,
): bigint {
  let direction: "long" | "short" | null = null;
  let open = fr(0n);
  let avgEntry = fr(0n);
  let realized = fr(0n);

  for (const fill of executions) {
    const quantity = fraction(fill.quantity);
    const price = fraction(fill.price);
    const side = fill.side === "buy" ? "long" : "short";

    if (isZero(open)) {
      direction = side;
      open = quantity;
      avgEntry = price;
      continue;
    }

    if (side === direction) {
      const notional = add(mul(avgEntry, open), mul(price, quantity));
      open = add(open, quantity);
      avgEntry = div(notional, open);
      continue;
    }

    const perUnit =
      direction === "long" ? sub(price, avgEntry) : sub(avgEntry, price);
    realized = add(realized, mul(mul(perUnit, quantity), multiplier));
    open = sub(open, quantity);
  }

  const scale = fr(10n ** BigInt(currencyExponent(currency)));
  return roundHalfEven(mul(realized, scale));
}

/* ───────────────────────────────────────────────────────────── harness ───── */

let clock = 0;
function fill(side: "buy" | "sell", quantity: string, price: string): Execution {
  clock += 60_000;
  return {
    sequence: clock,
    side,
    quantity,
    price,
    at: new Date(Date.UTC(2026, 2, 10, 14, 0) + clock).toISOString(),
    feeMinor: 0,
    externalId: null,
    fingerprint: null,
  };
}

const worst: { label: string; diff: bigint }[] = [];

/** Runs a scenario through both paths and records the difference. */
function compare(label: string, executions: Execution[], context: DerivationContext, multiplier: Fraction) {
  const result = deriveTrade(executions, context);
  assert.ok(result.ok, `${label}: derivation failed`);
  if (!result.ok) return 0n;

  const expected = exactRealizedMinor(executions, multiplier, context.currency);
  const actual = BigInt(result.trade.grossPnlMinor);
  const diff = actual > expected ? actual - expected : expected - actual;

  worst.push({ label, diff });
  return diff;
}

const STOCKS: Instrument = { market: "stocks", settlementCurrency: "USD" };
const ONE = fr(1n);

describe("weighted-average precision under stress", () => {
  it("keeps an exact repeating weighted cost through a very large close", () => {
    const longExecutions = [
      fill("buy", "100000000", "10"),
      fill("buy", "200000000", "11"),
      fill("sell", "300000000", "11"),
    ];
    const shortExecutions = longExecutions.map((execution) => ({
      ...execution,
      side: execution.side === "buy" ? "sell" as const : "buy" as const,
    }));

    const long = deriveTrade(longExecutions, {
      market: "stocks", instrument: STOCKS, currency: "USD",
    });
    const short = deriveTrade(shortExecutions, {
      market: "stocks", instrument: STOCKS, currency: "USD",
    });
    assert.ok(long.ok && short.ok);
    if (!long.ok || !short.ok) return;

    assert.equal(long.trade.grossPnlMinor, 10_000_000_000);
    assert.equal(short.trade.grossPnlMinor, -10_000_000_000);
    assert.equal(long.trade.grossPnlMinor, -short.trade.grossPnlMinor);
    assert.equal(compare("large repeating average", longExecutions, {
      market: "stocks", instrument: STOCKS, currency: "USD",
    }, ONE), 0n);
  });

  it("many scale-ins then many partial exits — long", () => {
    const executions: Execution[] = [];
    for (let i = 0; i < 40; i += 1) {
      executions.push(fill("buy", String(7 + i), (100 + i * 0.137).toFixed(4)));
    }
    for (let i = 0; i < 30; i += 1) {
      executions.push(fill("sell", "13", (150 - i * 0.211).toFixed(4)));
    }

    const diff = compare("long 40 in / 30 out", executions, {
      market: "stocks", instrument: STOCKS, currency: "USD",
    }, ONE);
    assert.equal(diff, 0n, `drifted by ${diff} minor units`);
  });

  it("many scale-ins then many partial exits — short", () => {
    const executions: Execution[] = [];
    for (let i = 0; i < 40; i += 1) {
      executions.push(fill("sell", String(7 + i), (100 + i * 0.137).toFixed(4)));
    }
    for (let i = 0; i < 30; i += 1) {
      executions.push(fill("buy", "13", (50 + i * 0.211).toFixed(4)));
    }

    const diff = compare("short 40 in / 30 out", executions, {
      market: "stocks", instrument: STOCKS, currency: "USD",
    }, ONE);
    assert.equal(diff, 0n, `drifted by ${diff} minor units`);
  });

  it("is symmetric between long and short", () => {
    const entries = ["10.11", "10.37", "10.59"];
    const exits = ["11.23", "11.47"];

    const long = deriveTrade(
      [
        ...entries.map((p, i) => fill("buy", String(100 + i), p)),
        ...exits.map((p) => fill("sell", "120", p)),
      ],
      { market: "stocks", instrument: STOCKS, currency: "USD" },
    );
    const short = deriveTrade(
      [
        ...entries.map((p, i) => fill("sell", String(100 + i), p)),
        ...exits.map((p) => fill("buy", "120", p)),
      ],
      { market: "stocks", instrument: STOCKS, currency: "USD" },
    );

    assert.ok(long.ok && short.ok);
    if (!long.ok || !short.ok) return;
    assert.equal(
      long.trade.grossPnlMinor,
      -short.trade.grossPnlMinor,
      "the same prices must produce equal and opposite P&L",
    );
    assert.equal(long.trade.avgEntry, short.trade.avgEntry);
  });

  it("keeps exact cost when scaling again after partial exits at large quantities", () => {
    const long = [
      fill("buy", "100000000", "10"),
      fill("buy", "200000000", "11"),
      fill("sell", "70000000", "12"),
      fill("buy", "130000000", "10.1234"),
      fill("sell", "170000000", "11.2345"),
      fill("buy", "90000000", "10.9876"),
      fill("sell", "280000000", "12"),
    ];
    const short = long.map((execution) => ({
      ...execution, side: execution.side === "buy" ? "sell" as const : "buy" as const,
    }));
    const context: DerivationContext = { market: "stocks", instrument: STOCKS, currency: "USD" };
    assert.equal(compare("large interleaved long", long, context, ONE), 0n);
    assert.equal(compare("large interleaved short", short, context, ONE), 0n);
    const a = deriveTrade(long, context);
    const b = deriveTrade(short, context);
    assert.ok(a.ok && b.ok);
    if (a.ok && b.ok) assert.equal(a.trade.grossPnlMinor, -b.trade.grossPnlMinor);
  });

  it("very small crypto quantities across many fills", () => {
    const instrument: Instrument = {
      market: "crypto", base: "BTC", quote: "USD", settlement: "spot",
    };
    const executions: Execution[] = [];
    for (let i = 0; i < 25; i += 1) {
      executions.push(fill("buy", `0.0000${1000 + i}`, (43251.17 + i * 0.37).toFixed(2)));
    }
    for (let i = 0; i < 12; i += 1) {
      executions.push(fill("sell", "0.00002000", (43551.17 - i * 0.29).toFixed(2)));
    }

    const diff = compare("crypto dust", executions, {
      market: "crypto", instrument, currency: "USD",
    }, ONE);
    assert.equal(diff, 0n, `drifted by ${diff} minor units`);
  });

  it("high-precision forex prices with a large notional", () => {
    const instrument: Instrument = {
      market: "forex", base: "EUR", quote: "USD", lotSize: "100000", pipSize: "0.0001",
    };
    const executions: Execution[] = [];
    for (let i = 0; i < 20; i += 1) {
      executions.push(fill("sell", "2.50", (1.08453 + i * 0.00017).toFixed(5)));
    }
    for (let i = 0; i < 15; i += 1) {
      executions.push(fill("buy", "3.00", (1.07901 - i * 0.00013).toFixed(5)));
    }

    const diff = compare("forex 5dp, 50 lots", executions, {
      market: "forex", instrument, currency: "USD",
    }, fr(100000n));
    assert.equal(diff, 0n, `drifted by ${diff} minor units`);
  });

  it("holds a notional far beyond Number.MAX_SAFE_INTEGER", () => {
    const executions = [
      fill("buy", "10000000", "99999.9999"),
      fill("buy", "10000000", "100000.0001"),
      fill("sell", "20000000", "100001.0000"),
    ];
    // Notional is ~2e12; scaled to the working precision it is far past 2^53.
    const diff = compare("2e12 notional", executions, {
      market: "stocks", instrument: STOCKS, currency: "USD",
    }, ONE);
    assert.equal(diff, 0n, "a large magnitude must not cost any precision at all");
  });

  it("sits exactly on half-cent boundaries", () => {
    // Each close lands on a half cent, where half-even decides the direction.
    for (const price of ["10.005", "10.015", "10.025", "10.035"]) {
      const executions = [fill("buy", "1", "10.000"), fill("sell", "1", price)];
      const diff = compare(`half-cent ${price}`, executions, {
        market: "stocks", instrument: STOCKS, currency: "USD",
      }, ONE);
      assert.equal(diff, 0n, `half-cent handling differs at ${price}`);
    }
  });

  it("combines high quantity precision with high price precision", () => {
    const instrument: Instrument = {
      market: "crypto", base: "ETH", quote: "USD", settlement: "perp", pnlModel: "linear",
    };
    const executions: Execution[] = [];
    for (let i = 0; i < 15; i += 1) {
      executions.push(fill("sell", `0.123456789${i}`, `2431.12345678901${i}`.slice(0, 16)));
    }
    for (let i = 0; i < 10; i += 1) {
      executions.push(fill("buy", "0.1000000000", `2401.98765432109${i}`.slice(0, 16)));
    }

    const diff = compare("18dp qty x 12dp price", executions, {
      market: "crypto", instrument, currency: "USD",
    }, ONE);
    assert.equal(diff, 0n, `drifted by ${diff} minor units`);
  });

  it("rounds only at the money boundary, not per close", () => {
    // Twelve closes each worth a third of a cent. Rounding each one would lose four
    // cents; rounding the accumulated total loses nothing.
    const executions: Execution[] = [fill("buy", "12", "10.0000")];
    for (let i = 0; i < 12; i += 1) executions.push(fill("sell", "1", "10.0033"));

    const result = deriveTrade(executions, {
      market: "stocks", instrument: STOCKS, currency: "USD",
    });
    assert.ok(result.ok);
    if (!result.ok) return;

    // 12 x 0.0033 = 0.0396 → 4 cents. Per-close rounding would have given 0.
    assert.equal(result.trade.grossPnlMinor, 4);
    assert.equal(
      exactRealizedMinor(executions, ONE, "USD"),
      BigInt(result.trade.grossPnlMinor),
    );
  });

  it("reports the worst drift observed across every scenario", () => {
    const ranked = [...worst].sort((a, b) => Number(b.diff - a.diff));
    const top = ranked[0];

    // Recorded rather than merely asserted, so a regression shows up as a number.
    console.log(
      `      worst weighted-average drift: ${top.diff} minor unit(s) — ${top.label}`,
    );
    for (const entry of ranked.slice(0, 4)) {
      console.log(`        ${String(entry.diff).padStart(2)}  ${entry.label}`);
    }

    assert.ok(
      top.diff === 0n,
      `weighted-average rounding drifted by ${top.diff} minor units in ${top.label}`,
    );
  });
});
