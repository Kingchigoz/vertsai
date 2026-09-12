import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildTrade, describeTradeFailure, type TradeInput } from "../lib/trading/trades.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import type { Execution } from "../lib/trading/executions.ts";
import type { Instrument } from "../lib/trading/instruments.ts";
import { checkAccountEdit } from "../lib/trading/account-lifecycle.ts";
import { checkDeletable, describeDeletionRefusal } from "../lib/trading/accounts.ts";

function account(overrides: Partial<TradingAccount> = {}): TradingAccount {
  return {
    id: "acc-1",
    name: "25K Evaluation #1",
    category: "prop",
    markets: ["stocks"],
    currency: "USD",
    capitalKind: "evaluation",
    status: "active",
    broker: null,
    startingBalanceMinor: null,
    propFirm: "Trade The Pool",
    accountSizeMinor: 2_500_000,
    phase: "evaluation_active",
    timezone: "America/New_York",
    dayBoundaryMinutes: 0,
    rules: null,
    externalIds: [],
    lineageId: "acc-1",
    sourceAccountId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

let nextSequence = 0;
const exec = (
  side: "buy" | "sell",
  quantity: string,
  price: string,
  at: string,
  feeMinor = 0,
): Execution => ({
  sequence: nextSequence++, side, quantity, price, at, feeMinor, externalId: null, fingerprint: null,
});

function input(overrides: Partial<TradeInput> = {}): TradeInput {
  return {
    accountId: "acc-1",
    market: "stocks",
    symbol: "nvda",
    instrument: { market: "stocks", settlementCurrency: "USD" } as Instrument,
    executions: [
      exec("sell", "500", "118.20", "2026-03-10T14:30:00.000Z"),
      exec("buy", "500", "117.00", "2026-03-10T15:30:00.000Z", 250),
    ],
    ...overrides,
  };
}

function built(overrides: Partial<TradeInput> = {}, acc = account()) {
  const result = buildTrade(input(overrides), acc, new Date("2026-03-10T20:00:00.000Z"));
  assert.ok(result.ok, `build failed: ${JSON.stringify(result)}`);
  if (!result.ok) throw new Error("unreachable");
  return result.trade;
}

describe("building a trade from an account", () => {
  it("derives the whole trade from its fills", () => {
    const t = built();
    assert.equal(t.direction, "short");
    assert.equal(t.status, "closed");
    assert.equal(t.quantity, "500");
    assert.equal(t.quantityUnit, "shares");
    assert.equal(t.symbol, "NVDA", "symbols are normalised upward");
    assert.equal(t.grossPnlMinor, 60_000);
    assert.equal(t.commissionMinor, 250);
    assert.equal(t.feesTotalMinor, 250);
    assert.equal(t.netPnlMinor, 59_750, "net is gross less every fee");
  });

  it("copies capitalKind from the account, never from the caller", () => {
    for (const [kind, phase] of [
      ["evaluation", "evaluation_active"],
      ["funded", "funded_active"],
    ] as const) {
      const t = built({}, account({ capitalKind: kind, phase }));
      assert.equal(t.capitalKind, kind);
    }

    const cash = built({}, account({ category: "cash", capitalKind: "cash", phase: null }));
    assert.equal(cash.capitalKind, "cash");
  });

  it("copies currency from the account and prices the trade in it", () => {
    const jpy = built(
      {
        instrument: { market: "stocks", settlementCurrency: "JPY" },
        executions: [
          exec("buy", "1", "1000.4", "2026-03-10T14:30:00.000Z"),
          exec("sell", "1", "1002.4", "2026-03-10T15:30:00.000Z"),
        ],
      },
      account({ currency: "JPY" }),
    );
    assert.equal(jpy.currency, "JPY");
    assert.equal(jpy.grossPnlMinor, 2, "¥2 — a zero-decimal currency");
  });

  it("rejects quote-currency P&L that would need conversion", () => {
    const stock = buildTrade(
      input({ instrument: { market: "stocks", settlementCurrency: "USD" } }),
      account({ currency: "CAD" }),
    );
    assert.equal(stock.ok, false);
    assert.match(stock.ok ? "" : describeTradeFailure(stock), /calculates P&L in USD.*CAD/);

    const forex = buildTrade(
      input({
        market: "forex",
        instrument: { market: "forex", base: "EUR", quote: "USD", lotSize: "100000", pipSize: "0.0001" },
        executions: [
          exec("buy", "1", "1.0845", "2026-03-10T14:30:00Z"),
          exec("sell", "1", "1.0855", "2026-03-10T15:30:00Z"),
        ],
      }),
      account({ markets: ["forex"], currency: "GBP" }),
    );
    assert.equal(forex.ok, false);
    assert.match(forex.ok ? "" : describeTradeFailure(forex), /calculates P&L in USD.*GBP/);

    const crypto = buildTrade(
      input({
        market: "crypto",
        instrument: { market: "crypto", base: "BTC", quote: "USDT", settlement: "spot" },
        executions: [exec("buy", "0.1", "50000", "2026-03-10T14:30:00Z")],
      }),
      account({ markets: ["crypto"], currency: "USD" }),
    );
    assert.equal(crypto.ok, false);
    assert.match(crypto.ok ? "" : describeTradeFailure(crypto), /USDT.*USD/);
  });

  it("keeps same-currency forex and crypto calculations", () => {
    for (const instrument of [
      { market: "forex", base: "EUR", quote: "USD", lotSize: "100000", pipSize: "0.0001" },
      { market: "crypto", base: "BTC", quote: "USD", settlement: "spot" },
    ] as const) {
      const result = buildTrade(
        input({ market: instrument.market, instrument, executions: [exec("buy", "1", "10", "2026-03-10T14:30:00Z")] }),
        account({ markets: [instrument.market], currency: "USD" }),
      );
      assert.equal(result.ok, true, instrument.market);
    }
  });

  it("requires explicit matching settlement currencies for stocks, options, futures and CFDs", () => {
    const instruments: Instrument[] = [
      { market: "stocks", settlementCurrency: "USD" },
      { market: "options", settlementCurrency: "USD", underlying: "ABC", right: "call", strike: "10", expiry: "2026-06-19", multiplier: "100" },
      { market: "futures", settlementCurrency: "USD", root: "ES", contractMonth: "2026-06", tickSize: "0.25", tickValue: "12.50" },
      { market: "cfds", settlementCurrency: "USD", underlyingKind: "index", underlyingSymbol: "US500", contractSize: "1" },
    ];
    for (const instrument of instruments) {
      const value = input({ market: instrument.market, instrument });
      assert.equal(buildTrade(value, account({ markets: [instrument.market], currency: "USD" })).ok, true);
      assert.equal(buildTrade(value, account({ markets: [instrument.market], currency: "CAD" })).ok, false);
      const missing = { ...instrument } as Record<string, unknown>;
      delete missing.settlementCurrency;
      assert.equal(buildTrade({ ...value, instrument: missing as unknown as Instrument }, account({ markets: [instrument.market] })).ok, false);
    }
  });

  it("rejects FIFO until FIFO arithmetic exists", () => {
    const result = buildTrade({ ...input(), pnlMethod: "fifo" } as never, account());
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : describeTradeFailure(result), /Only weighted-average/);
  });

  it("rejects unsafe money inputs and derived totals", () => {
    for (const overrides of [
      { otherFeesMinor: Number.MAX_SAFE_INTEGER + 1 },
      { reportedNetPnlMinor: Number.MAX_SAFE_INTEGER + 1 },
      { otherFeesMinor: Number.MAX_SAFE_INTEGER },
      { otherFeesMinor: -Number.MAX_SAFE_INTEGER },
    ]) {
      assert.equal(buildTrade(input(overrides), account()).ok, false);
    }
  });

  it("takes the account id from the account, not from the input", () => {
    const t = buildTrade(
      input({ accountId: "someone-elses-account" }),
      account({ id: "acc-1" }),
      new Date(),
    );
    assert.ok(t.ok);
    if (!t.ok) return;
    assert.equal(t.trade.accountId, "acc-1", "a caller cannot name another account");
  });

  it("fingerprints every execution", () => {
    const t = built();
    for (const execution of t.executions) {
      assert.ok(execution.fingerprint, "each fill gets a stable identity");
      assert.match(execution.fingerprint!, /^acc-1\|NVDA\|/);
    }
  });

  it("defaults source, grouping and journal", () => {
    const t = built();
    assert.equal(t.source, "manual");
    assert.deepEqual(t.grouping, { strategy: "manual", version: 1 });
    assert.deepEqual(t.journal.tags, []);
    assert.equal(t.journal.reflection, null);
    assert.equal(t.importId, null);
  });

  it("keeps a broker's reported figure beside ours rather than replacing it", () => {
    const t = built({ reportedNetPnlMinor: 59_700 });
    assert.equal(t.netPnlMinor, 59_750, "our derivation stands");
    assert.equal(t.reportedNetPnlMinor, 59_700, "theirs is kept for comparison");
    assert.equal(t.pnlSource, "derived");
  });
});

describe("account validation", () => {
  it("refuses a market the account does not declare", () => {
    const result = buildTrade(
      input({ market: "futures", instrument: { market: "futures", settlementCurrency: "USD", root: "ES", contractMonth: "2026-06", tickSize: "0.25", tickValue: "12.50" } }),
      account({ markets: ["stocks"] }),
      new Date(),
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.reason, "market-not-on-account");
    assert.match(describeTradeFailure(result), /Futures is not enabled on this account/);
    assert.match(describeTradeFailure(result), /Add it to the account first/);
  });

  it("never silently adds the market to the account", () => {
    const acc = account({ markets: ["stocks"] });
    const before = [...acc.markets];
    buildTrade(
      input({ market: "crypto", instrument: { market: "crypto", base: "BTC", quote: "USD", settlement: "spot" } }),
      acc,
      new Date(),
    );
    assert.deepEqual(acc.markets, before, "the account must be untouched by a refusal");
  });

  it("refuses an instrument that disagrees with the market", () => {
    const result = buildTrade(
      input({ market: "stocks", instrument: { market: "crypto", base: "BTC", quote: "USD", settlement: "spot" } }),
      account({ markets: ["stocks", "crypto"] }),
      new Date(),
    );
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.reason, "instrument-market-mismatch");
  });

  it("refuses a malformed symbol and malformed instrument details", () => {
    assert.equal(buildTrade(input({ symbol: "" }), account(), new Date()).ok, false);
    assert.equal(buildTrade(input({ symbol: "N V D A" }), account(), new Date()).ok, false);

    const bad = buildTrade(
      input({
        market: "futures",
        instrument: { market: "futures", settlementCurrency: "USD", root: "ES", contractMonth: "nope", tickSize: "0.25", tickValue: "12.50" },
      }),
      account({ markets: ["futures"] }),
      new Date(),
    );
    assert.equal(bad.ok, false);
    assert.equal(bad.ok === false && bad.reason, "invalid-instrument");
  });

  it("surfaces a flip as a build failure with a readable message", () => {
    const result = buildTrade(
      input({
        executions: [
          exec("sell", "500", "118.20", "2026-03-10T14:30:00.000Z"),
          exec("buy", "700", "117.00", "2026-03-10T15:30:00.000Z"),
        ],
      }),
      account(),
      new Date(),
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.reason, "derivation");
    assert.match(describeTradeFailure(result), /cross through zero/);
    assert.match(describeTradeFailure(result), /two trades, not one/);
  });
});

describe("trading day on a trade", () => {
  it("records the closing day and the opening day separately", () => {
    const t = built({
      executions: [
        exec("buy", "100", "10.00", "2026-03-12T19:00:00.000Z"), // 15:00 NY Thursday
        exec("sell", "100", "11.00", "2026-03-13T14:00:00.000Z"), // 10:00 NY Friday
      ],
    });
    assert.equal(t.openTradingDay, "2026-03-12");
    assert.equal(t.tradingDay, "2026-03-13", "realised P&L lands on the closing day");
  });

  it("uses the opening day while a trade is still open", () => {
    const t = built({
      executions: [exec("buy", "100", "10.00", "2026-03-12T19:00:00.000Z")],
    });
    assert.equal(t.status, "open");
    assert.equal(t.tradingDay, t.openTradingDay);
    assert.equal(t.closedAt, null);
  });

  it("follows the account's own timezone", () => {
    const tokyo = built(
      { executions: [exec("buy", "100", "10.00", "2026-03-10T16:30:00.000Z")] },
      account({ timezone: "Asia/Tokyo" }),
    );
    // 01:30 on the 11th in Tokyo, still the 10th in New York.
    assert.equal(tokyo.openTradingDay, "2026-03-11");

    const ny = built({
      executions: [exec("buy", "100", "10.00", "2026-03-10T16:30:00.000Z")],
    });
    assert.equal(ny.openTradingDay, "2026-03-10");
  });

  it("follows the account's trading-day boundary", () => {
    const evening = built(
      { executions: [exec("buy", "1", "10.00", "2026-03-10T22:30:00.000Z")] }, // 18:30 NY
      account({ dayBoundaryMinutes: 1020 }), // session starts 17:00
    );
    assert.equal(evening.openTradingDay, "2026-03-11", "an evening session is tomorrow's");
  });
});

describe("account lifecycle once trades exist", () => {
  it("blocks deletion once an account owns trades", () => {
    const check = checkDeletable({ dependentAccounts: [], ownedRecordCount: 3 });
    assert.equal(check.ok, false);
    assert.match(describeDeletionRefusal(check) ?? "", /3 records/);
  });

  it("blocks removing a market that has trades", () => {
    const existing = account({ markets: ["stocks", "options"] });
    const draft = { ...existing, markets: ["stocks" as const] };
    const check = checkAccountEdit(existing, draft as never, {
      tradeCount: 4,
      marketsInUse: ["options"],
    });
    assert.equal(check.ok, false);
    assert.ok(check.refusals.some((r) => r.kind === "market-in-use"));
  });

  it("freezes the identity fields once an account owns trades", () => {
    const existing = account();
    const draft = { ...existing, currency: "JPY", timezone: "Europe/London" };
    const check = checkAccountEdit(existing, draft as never, {
      tradeCount: 1,
      marketsInUse: ["stocks"],
    });
    assert.equal(check.ok, false);
    assert.equal(check.refusals.filter((r) => r.kind === "frozen-field").length, 2);
  });
});
