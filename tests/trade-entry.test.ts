import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { TradingAccount } from "../lib/trading/accounts.ts";
import {
  buildTradeEntry,
  emptyTradeEntry,
  initialInstrumentFields,
  instrumentToFields,
  tradeToEntryInput,
  type TradeEntryInput,
} from "../lib/trading/trade-entry.ts";
import { buildTrade } from "../lib/trading/trades.ts";
import type { Market } from "../lib/trading/markets.ts";

/**
 * Manual entry is the only place a human writes into the engine, so this covers both
 * halves of that: what a trader is allowed to say, and what the engine makes of it.
 *
 * The assertions on money and direction go through buildTrade rather than trusting the
 * input — the point of the entry layer is that the numbers a trader sees afterwards
 * were derived, and a test that checked only the fields it had just written would prove
 * nothing about that.
 */
function account(overrides: Partial<TradingAccount> = {}): TradingAccount {
  return {
    id: "acc-1",
    name: "Personal",
    category: "cash",
    markets: ["stocks", "futures", "forex", "crypto", "options", "cfds"],
    currency: "USD",
    capitalKind: "cash",
    status: "active",
    broker: "Interactive Brokers",
    startingBalanceMinor: 5_000_000,
    propFirm: null,
    accountSizeMinor: null,
    phase: null,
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

function form(overrides: Partial<TradeEntryInput> = {}): TradeEntryInput {
  return {
    ...emptyTradeEntry("acc-1", "stocks", "USD"),
    symbol: "nvda",
    direction: "long",
    entryDate: "2026-07-15",
    entryTime: "09:35",
    entryPrice: "118.20",
    quantity: "500",
    exitDate: "2026-07-15",
    exitTime: "11:02",
    exitPrice: "121.40",
    ...overrides,
  };
}

function ok(result: ReturnType<typeof buildTradeEntry>) {
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  assert.ok(result.ok);
  return result;
}

function derived(input: TradeEntryInput, on = account()) {
  const entry = ok(buildTradeEntry(input, on));
  const built = buildTrade(entry.input, on);
  assert.ok(built.ok, built.ok ? "" : JSON.stringify(built));
  return built.trade;
}

describe("simple entry", () => {
  it("turns an entry and an exit into two fills and derives the rest", () => {
    const trade = derived(form());

    assert.equal(trade.direction, "long");
    assert.equal(trade.status, "closed");
    assert.equal(trade.symbol, "NVDA");
    assert.equal(trade.executions.length, 2);
    assert.equal(trade.executions[0].side, "buy");
    assert.equal(trade.executions[1].side, "sell");
    // Averages carry six digits beyond the market's own price scale.
    assert.equal(trade.avgEntry, "118.20");
    assert.equal(trade.avgExit, "121.4000000000");
    // 500 x 3.20, in cents.
    assert.equal(trade.grossPnlMinor, 160_000);
    assert.equal(trade.netPnlMinor, 160_000);
    assert.equal(trade.remainingQuantity, "0");
  });

  it("sells first when the trader says short", () => {
    const trade = derived(form({ direction: "short", entryPrice: "121.40", exitPrice: "118.20" }));

    assert.equal(trade.direction, "short");
    assert.equal(trade.executions[0].side, "sell");
    assert.equal(trade.grossPnlMinor, 160_000);
  });

  it("records an open position with no result", () => {
    const trade = derived(form({ stillOpen: true }));

    assert.equal(trade.status, "open");
    assert.equal(trade.executions.length, 1);
    assert.equal(trade.avgExit, null);
    assert.equal(trade.closedAt, null);
    assert.equal(trade.remainingQuantity, "500");
    assert.equal(trade.grossPnlMinor, 0);
  });

  it("inherits the entry date when no exit date is given", () => {
    const trade = derived(form({ exitDate: "" }));
    assert.equal(trade.executions[1].at.slice(0, 10), "2026-07-15");
  });

  it("keeps a trade that closes on a later day, on the later day", () => {
    const trade = derived(form({ exitDate: "2026-07-16", exitTime: "10:00" }));
    assert.equal(trade.openTradingDay, "2026-07-15");
    assert.equal(trade.tradingDay, "2026-07-16");
  });

  it("computes the trading day in the account's timezone, not UTC", () => {
    // 20:00 New York on 15 July is already the 16th in UTC.
    const trade = derived(form({ entryTime: "20:00", exitTime: "20:30" }));
    assert.equal(trade.executions[0].at, "2026-07-15T20:00:00-04:00");
    assert.equal(trade.tradingDay, "2026-07-15");
  });

  it("refuses an exit recorded before its entry rather than reordering it", () => {
    const result = buildTradeEntry(form({ exitTime: "09:00" }), account());
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors.exitTime);
  });

  it("accepts loosely typed numbers and stores them canonically", () => {
    const trade = derived(form({ quantity: " 1,000 ", entryPrice: "118.2", exitPrice: "+121.40" }));
    assert.equal(trade.quantity, "1000");
    assert.equal(trade.avgEntry, "118.2");
  });

  it("returns a specific field error for every missing required value", () => {
    const cases: Array<{
      field: "quantity" | "entryPrice" | "entryDate" | "entryTime" | "exitPrice" | "exitTime";
      message: string;
    }> = [
      { field: "quantity", message: "Size is required." },
      { field: "entryPrice", message: "Entry price is required." },
      { field: "entryDate", message: "Entry date is required." },
      { field: "entryTime", message: "Entry time is required." },
      { field: "exitPrice", message: "Exit price is required." },
      { field: "exitTime", message: "Exit time is required." },
    ];

    for (const { field, message } of cases) {
      const result = buildTradeEntry(form({ [field]: "" }), account());
      assert.equal(result.ok, false, field);
      assert.ok(!result.ok);
      assert.equal(result.message, "Check the highlighted fields.", field);
      assert.equal(result.errors[field], message, field);
      if (field === "entryDate") assert.equal(result.errors.exitDate, undefined);
    }
  });
});

describe("what a trader may not record", () => {
  it("refuses an invalid entry mode instead of silently choosing simple", () => {
    const result = buildTradeEntry(form({ mode: "unknown" as TradeEntryInput["mode"] }), account());
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors.mode);
  });

  it("still requires an explicit long or short direction in Simple mode", () => {
    const result = buildTradeEntry(form({ direction: "" }), account());
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.errors.direction, "Choose long or short.");
  });

  it("refuses invalid select values instead of applying an instrument default", () => {
    const option = buildTradeEntry(
      form({
        market: "options",
        instrument: {
          underlying: "NVDA", right: "straddle", strike: "120", expiry: "2026-09-18", multiplier: "100",
        },
      }),
      account(),
    );
    assert.equal(option.ok, false);
    assert.ok(!option.ok && option.errors["instrument.right"]);

    const crypto = buildTradeEntry(
      form({
        market: "crypto",
        symbol: "BTCUSD",
        instrument: { base: "BTC", quote: "USD", settlement: "future" },
      }),
      account(),
    );
    assert.equal(crypto.ok, false);
    assert.ok(!crypto.ok && crypto.errors["instrument.settlement"]);
  });

  it("refuses a market the account does not trade, and says to edit the account", () => {
    const result = buildTradeEntry(form(), account({ markets: ["futures"] }));
    assert.equal(result.ok, false);
    assert.ok(!result.ok && /not enabled/i.test(result.message));
    assert.ok(!result.ok && /add it to the account/i.test(result.message));
  });

  it("does not quietly add the market to the account", () => {
    const on = account({ markets: ["futures"] });
    buildTradeEntry(form(), on);
    assert.deepEqual(on.markets, ["futures"]);
  });

  it("refuses an archived account", () => {
    const result = buildTradeEntry(form(), account({ status: "archived" }));
    assert.equal(result.ok, false);
    assert.ok(!result.ok && /archived/i.test(result.message));
  });

  it("refuses a size finer than the market allows", () => {
    const result = buildTradeEntry(
      form({ market: "futures", quantity: "1.5", entryPrice: "5000", exitPrice: "5001",
        instrument: { root: "ES", contractMonth: "2026-09", tickSize: "0.25", tickValue: "12.50" } }),
      account(),
    );
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors.quantity);
  });

  it("accepts eighteen decimals of crypto, which is a real size", () => {
    const trade = derived(
      form({
        market: "crypto",
        symbol: "BTC/USD",
        quantity: "0.000000000000000001",
        entryPrice: "64000",
        exitPrice: "64001",
        instrument: { base: "BTC", quote: "USD", settlement: "spot" },
      }),
    );
    assert.equal(trade.quantity, "0.000000000000000001");
  });

  it("refuses a symbol that is not one", () => {
    const result = buildTradeEntry(form({ symbol: "N V D A" }), account());
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors.symbol);
  });

  it("refuses a required instrument field left blank", () => {
    const result = buildTradeEntry(
      form({ market: "futures", instrument: { root: "", contractMonth: "", tickSize: "", tickValue: "" } }),
      account(),
    );
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors["instrument.root"]);
  });

  it("maps deeper instrument validation back to the rendered field", () => {
    const result = buildTradeEntry(
      form({
        market: "futures",
        symbol: "ESZ6",
        instrument: {
          root: "ES",
          contractMonth: "2026-12",
          tickSize: "0",
          tickValue: "12.50",
        },
      }),
      account(),
    );
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.equal(result.message, "Check the highlighted fields.");
    assert.equal(result.errors["instrument.tickSize"], "Tick size must be greater than zero.");
  });

  it("refuses an instrument whose P&L would settle in another currency", () => {
    const result = buildTradeEntry(
      form({
        market: "forex",
        symbol: "EURGBP",
        quantity: "1",
        entryPrice: "0.84500",
        exitPrice: "0.84700",
        instrument: { base: "EUR", quote: "GBP", lotSize: "100000", pipSize: "0.0001" },
      }),
      account(),
    );
    assert.equal(result.ok, false);
    assert.ok(!result.ok && /calculates P&L in GBP/.test(result.message));
  });
});

describe("fees", () => {
  it("counts fees in the account's minor units", () => {
    const trade = derived(form({ fees: "12.50" }));
    assert.equal(trade.otherFeesMinor, 1250);
    assert.equal(trade.feesTotalMinor, 1250);
    assert.equal(trade.netPnlMinor, 160_000 - 1250);
  });

  it("knows a currency without minor units", () => {
    const yen = account({ currency: "JPY" });
    const trade = derived(form({ fees: "1250", entryPrice: "3000", exitPrice: "3010", quantity: "100" }), yen);
    assert.equal(trade.otherFeesMinor, 1250);
    assert.equal(trade.grossPnlMinor, 1000);
  });

  it("refuses an amount finer than the currency", () => {
    const result = buildTradeEntry(form({ fees: "12.505" }), account());
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors.fees);
  });

  it("treats a blank fee as no fee, not as an error", () => {
    const trade = derived(form({ fees: "" }));
    assert.equal(trade.otherFeesMinor, 0);
  });
});

describe("fills", () => {
  const scaled = (overrides: Partial<TradeEntryInput> = {}) =>
    form({
      mode: "fills",
      fills: [
        { side: "buy", quantity: "100", price: "100.00", date: "2026-07-15", time: "09:35", fee: "1.00" },
        { side: "buy", quantity: "300", price: "102.00", date: "2026-07-15", time: "09:50", fee: "3.00" },
        { side: "sell", quantity: "400", price: "105.00", date: "2026-07-15", time: "11:02", fee: "4.00" },
      ],
      ...overrides,
    });

  it("records every fill and averages them by weight", () => {
    const trade = derived(scaled());

    assert.equal(trade.executions.length, 3);
    assert.equal(trade.quantity, "400");
    // (100x100 + 300x102) / 400
    assert.equal(trade.avgEntry, "101.5000000000");
    assert.equal(trade.avgExit, "105.0000000000");
    assert.equal(trade.status, "closed");
    // 400 x 3.50
    assert.equal(trade.grossPnlMinor, 140_000);
    assert.equal(trade.commissionMinor, 800);
    assert.equal(trade.netPnlMinor, 140_000 - 800);
  });

  it("derives a Sell then Buy sequence as short without a manual direction", () => {
    const trade = derived(
      scaled({
        direction: "",
        fills: [
          { side: "sell", quantity: "1000", price: "2.50", date: "2026-07-15", time: "09:35", fee: "" },
          { side: "buy", quantity: "1000", price: "2.20", date: "2026-07-15", time: "11:02", fee: "" },
        ],
      }),
    );
    assert.equal(trade.direction, "short");
    assert.equal(trade.grossPnlMinor, 30_000);
  });

  it("derives a Buy then Sell sequence as long without a manual direction", () => {
    const trade = derived(
      scaled({
        direction: "",
        fills: [
          { side: "buy", quantity: "1000", price: "2.20", date: "2026-07-15", time: "09:35", fee: "" },
          { side: "sell", quantity: "1000", price: "2.50", date: "2026-07-15", time: "11:02", fee: "" },
        ],
      }),
    );
    assert.equal(trade.direction, "long");
    assert.equal(trade.grossPnlMinor, 30_000);
  });

  it("derives a scaled-in short from its opening sells", () => {
    const trade = derived(
      scaled({
        direction: "",
        fills: [
          { side: "sell", quantity: "500", price: "2.50", date: "2026-07-15", time: "09:35", fee: "" },
          { side: "sell", quantity: "500", price: "2.40", date: "2026-07-15", time: "09:40", fee: "" },
          { side: "buy", quantity: "1000", price: "2.20", date: "2026-07-15", time: "11:02", fee: "" },
        ],
      }),
    );
    assert.equal(trade.direction, "short");
    assert.equal(trade.avgEntry, "2.4500000000");
  });

  it("derives a scaled-in long from its opening buys", () => {
    const trade = derived(
      scaled({
        direction: "",
        fills: [
          { side: "buy", quantity: "500", price: "2.20", date: "2026-07-15", time: "09:35", fee: "" },
          { side: "buy", quantity: "500", price: "2.30", date: "2026-07-15", time: "09:40", fee: "" },
          { side: "sell", quantity: "1000", price: "2.50", date: "2026-07-15", time: "11:02", fee: "" },
        ],
      }),
    );
    assert.equal(trade.direction, "long");
    assert.equal(trade.avgEntry, "2.2500000000");
  });

  it("never asks Every Fill for a hidden long or short value", () => {
    const result = buildTradeEntry(scaled({ direction: "" }), account());
    assert.equal(result.ok, true, result.ok ? "" : result.message);
    assert.ok(result.ok);
    assert.equal(result.input.executions[0].side, "buy");

    const invalidFill = buildTradeEntry(
      scaled({
        direction: "",
        fills: [
          { side: "sell", quantity: "1000", price: "", date: "2026-07-15", time: "09:35", fee: "" },
          { side: "buy", quantity: "1000", price: "2.20", date: "2026-07-15", time: "11:02", fee: "" },
        ],
      }),
      account(),
    );
    assert.equal(invalidFill.ok, false);
    assert.ok(!invalidFill.ok);
    assert.equal(invalidFill.errors.direction, undefined);
    assert.equal(invalidFill.errors["fills.0.price"], "Price is required.");
    assert.doesNotMatch(invalidFill.message, /long or short/i);
  });

  it("reopens an existing detailed trade without needing its direction field", () => {
    const existing = derived(scaled());
    const edit = tradeToEntryInput(existing, account().timezone, account().currency);
    assert.equal(edit.mode, "fills");

    const result = buildTradeEntry({ ...edit, direction: "" }, account());
    assert.equal(result.ok, true, result.ok ? "" : result.message);
    assert.ok(result.ok);
    const rebuilt = buildTrade(result.input, account());
    assert.ok(rebuilt.ok);
    assert.equal(rebuilt.trade.direction, "long");
  });

  it("recomputes direction after fills change instead of retaining stale form state", () => {
    const trade = derived(
      scaled({
        /* This is deliberately the opposite of the executions and must be ignored. */
        direction: "long",
        fills: [
          { side: "sell", quantity: "500", price: "2.50", date: "2026-07-15", time: "09:35", fee: "" },
          { side: "sell", quantity: "500", price: "2.40", date: "2026-07-15", time: "09:40", fee: "" },
          { side: "buy", quantity: "1000", price: "2.20", date: "2026-07-15", time: "11:02", fee: "" },
        ],
      }),
    );
    assert.equal(trade.direction, "short");
  });

  it("orders fills by when they happened, not by row order", () => {
    const trade = derived(
      scaled({
        fills: [
          { side: "sell", quantity: "400", price: "105.00", date: "2026-07-15", time: "11:02", fee: "" },
          { side: "buy", quantity: "100", price: "100.00", date: "2026-07-15", time: "09:35", fee: "" },
          { side: "buy", quantity: "300", price: "102.00", date: "2026-07-15", time: "09:50", fee: "" },
        ],
      }),
    );
    assert.equal(trade.direction, "long");
    // Stored in the order they happened, not the order the rows were typed in.
    assert.equal(trade.executions[0].side, "buy");
    assert.equal(trade.executions[0].price, "100.00");
    assert.equal(trade.executions[2].side, "sell");
  });

  it("leaves a partially closed position open", () => {
    const trade = derived(
      scaled({
        fills: [
          { side: "buy", quantity: "400", price: "100.00", date: "2026-07-15", time: "09:35", fee: "" },
          { side: "sell", quantity: "150", price: "105.00", date: "2026-07-15", time: "11:02", fee: "" },
        ],
      }),
    );
    assert.equal(trade.status, "open");
    assert.equal(trade.remainingQuantity, "250");
    assert.equal(trade.grossPnlMinor, 75_000);
  });

  /*
   * Selling 600 against a 400 long closes the position and opens a 200 short. Blending
   * those into one "average entry" would describe neither, so the entry layer refuses
   * and explains — it does not split them behind the trader's back.
   */
  it("refuses fills that cross through zero, and says where", () => {
    const result = buildTradeEntry(
      scaled({
        fills: [
          { side: "buy", quantity: "400", price: "100.00", date: "2026-07-15", time: "09:35", fee: "" },
          { side: "sell", quantity: "600", price: "105.00", date: "2026-07-15", time: "11:02", fee: "" },
        ],
      }),
      account(),
    );
    assert.equal(result.ok, false);
    assert.ok(!result.ok && /two trades/.test(result.message));
    assert.ok(!result.ok && /fill 2/i.test(result.message));
  });

  it("refuses an empty fills editor", () => {
    const result = buildTradeEntry(scaled({ fills: [] }), account());
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors.fills);
  });

  it("reports the row a bad value is on", () => {
    const result = buildTradeEntry(
      scaled({
        fills: [
          { side: "buy", quantity: "100", price: "100.00", date: "2026-07-15", time: "09:35", fee: "" },
          { side: "sell", quantity: "-5", price: "105.00", date: "2026-07-15", time: "11:02", fee: "" },
        ],
      }),
      account(),
    );
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors["fills.1.quantity"]);
  });

  it("maps each missing value to its exact execution and field", () => {
    const complete = {
      side: "sell",
      quantity: "100",
      price: "105.00",
      date: "2026-07-15",
      time: "11:02",
      fee: "",
    };
    const cases = [
      ["quantity", "Size is required."],
      ["price", "Price is required."],
      ["date", "Date is required."],
      ["time", "Time is required."],
    ] as const;

    for (const [field, message] of cases) {
      const result = buildTradeEntry(
        scaled({
          fills: [
            { side: "buy", quantity: "100", price: "100.00", date: "2026-07-15", time: "09:35", fee: "" },
            { ...complete, [field]: "" },
          ],
        }),
        account(),
      );
      assert.equal(result.ok, false, field);
      assert.ok(!result.ok);
      assert.equal(result.errors[`fills.1.${field}`], message, field);
      assert.equal(result.errors[`fills.0.${field}`], undefined, field);
      assert.deepEqual(Object.keys(result.errors), [`fills.1.${field}`], field);
    }
  });

  it("identifies all required controls on the initial blank fill", () => {
    const result = buildTradeEntry(
      scaled({ fills: [{ side: "buy", quantity: "", price: "", date: "", time: "", fee: "" }] }),
      account(),
    );
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.deepEqual(result.errors, {
      "fills.0.quantity": "Size is required.",
      "fills.0.price": "Price is required.",
      "fills.0.date": "Date is required.",
      "fills.0.time": "Time is required.",
    });
  });

  it("refuses an invalid fill side instead of coercing it to buy", () => {
    const result = buildTradeEntry(
      scaled({ fills: [{ side: "hold", quantity: "100", price: "100.00", date: "2026-07-15", time: "09:35", fee: "" }] }),
      account(),
    );
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors["fills.0.side"]);
  });

  /*
   * The rows are reordered by instant before they are stored, so an error has to stay
   * pinned to the row on screen. Otherwise a trader is told row 1 is wrong, corrects a
   * value that was never wrong, and the real mistake is still there.
   */
  it("reports an error against the row it was typed on, not its sorted position", () => {
    const result = buildTradeEntry(
      scaled({
        fills: [
          { side: "sell", quantity: "400", price: "105.00", date: "2026-07-15", time: "11:02", fee: "" },
          { side: "buy", quantity: "nonsense", price: "100.00", date: "2026-07-15", time: "09:35", fee: "" },
        ],
      }),
      account(),
    );
    assert.equal(result.ok, false);
    // Typed second, happened first. The error belongs to row 2.
    assert.ok(!result.ok && result.errors["fills.1.quantity"]);
    assert.ok(!result.ok && !result.errors["fills.0.quantity"]);
  });

  it("keeps that anchoring when a blank row sits in between", () => {
    const result = buildTradeEntry(
      scaled({
        fills: [
          { side: "buy", quantity: "100", price: "100.00", date: "2026-07-15", time: "09:35", fee: "" },
          { side: "buy", quantity: "", price: "", date: "", time: "", fee: "" },
          { side: "sell", quantity: "100", price: "105.00", date: "2026-07-15", time: "11:02", fee: "oops" },
        ],
      }),
      account(),
    );
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors["fills.2.fee"]);
  });

  it("ignores rows the trader added and left blank", () => {
    const trade = derived(
      scaled({
        fills: [
          ...scaled().fills,
          { side: "buy", quantity: "", price: "", date: "", time: "", fee: "" },
        ],
      }),
    );
    assert.equal(trade.executions.length, 3);
  });
});

describe("daylight saving", () => {
  it("tells the trader when a typed time did not exist", () => {
    const result = buildTradeEntry(
      form({ entryDate: "2026-03-08", entryTime: "02:30", exitDate: "2026-03-08", exitTime: "09:00" }),
      account(),
    );
    assert.ok(result.ok);
    assert.equal(result.notices.length, 1);
    assert.ok(/does not exist/.test(result.notices[0]));
    assert.equal(result.input.executions[0].at, "2026-03-08T03:30:00-04:00");
  });

  it("says nothing on an ordinary day", () => {
    const result = buildTradeEntry(form(), account());
    assert.ok(result.ok);
    assert.deepEqual(result.notices, []);
  });
});

describe("the retired Notes and reflection input", () => {
  it("never writes legacy journal data, even when obsolete fields are submitted", () => {
    for (const notes of ["Waited for the retest.", "", " ", "x".repeat(5001)]) {
      const raw={...form(),notes,reflection:"Forged reflection",journal:{notes:"Forged journal"}};
      const entry=ok(buildTradeEntry(raw,account()));
      assert.equal(Object.hasOwn(entry.input,"journal"),false);
      assert.equal(Object.hasOwn(emptyTradeEntry("acc-1","stocks","USD"),"notes"),false);
      const saved=derived(raw);assert.equal(saved.journal.notes,null);assert.equal(saved.journal.reflection,null);
    }
  });
  it("reopens only financial form fields while leaving the supplied legacy journal intact", () => {
    const stored={...derived(form()),accountId:"acc-1",journal:{...derived(form()).journal,notes:"Saved note",reflection:"Saved reflection",plannedStop:"100",tags:["saved"]}};
    const before=structuredClone(stored);
    const back=tradeToEntryInput(stored,account().timezone,"USD");
    assert.deepEqual(stored,before);
    for(const field of ["notes","reflection","journal"])assert.equal(Object.hasOwn(back,field),false);
    const withoutProse={...stored,journal:{...stored.journal,notes:null,reflection:null}};
    assert.deepEqual(back,tradeToEntryInput(withoutProse,account().timezone,"USD"));
  });
});

describe("back to the form", () => {
  const roundTrip = (input: TradeEntryInput, on = account()) => {
    const trade = derived(input, on);
    return tradeToEntryInput(
      { ...trade, accountId: on.id },
      on.timezone,
      on.currency,
    );
  };

  it("reopens a simple trade as a simple trade", () => {
    const back = roundTrip(form());
    assert.equal(back.mode, "simple");
    assert.equal(back.direction, "long");
    assert.equal(back.entryDate, "2026-07-15");
    assert.equal(back.entryTime, "09:35");
    assert.equal(back.exitTime, "11:02");
    assert.equal(back.quantity, "500");
    assert.equal(back.stillOpen, false);
  });

  it("reopens an open trade as still open", () => {
    const back = roundTrip(form({ stillOpen: true }));
    assert.equal(back.mode, "simple");
    assert.equal(back.stillOpen, true);
    assert.equal(back.exitPrice, "");
  });

  it("cleans noisy stored prices and quantities when reopening", () => {
    const back = roundTrip(
      form({
        entryPrice: "3.2000000000",
        exitPrice: "3.5000000000",
        quantity: "1.000000",
      }),
    );
    assert.equal(back.entryPrice, "3.20");
    assert.equal(back.exitPrice, "3.50");
    assert.equal(back.quantity, "1");
  });

  /*
   * Anything with more than one fill a side opens in the fills editor. Rendering it as
   * an entry and an exit would hide fills the trader would then discard on save.
   */
  it("reopens a scaled trade in the fills editor, with every fill", () => {
    const back = roundTrip(
      form({
        mode: "fills",
        fills: [
          { side: "buy", quantity: "100", price: "100.00", date: "2026-07-15", time: "09:35", fee: "1.00" },
          { side: "buy", quantity: "300", price: "102.00", date: "2026-07-15", time: "09:50", fee: "3.00" },
          { side: "sell", quantity: "400", price: "105.00", date: "2026-07-15", time: "11:02", fee: "4.00" },
        ],
      }),
    );
    assert.equal(back.mode, "fills");
    assert.equal(back.fills.length, 3);
    assert.equal(back.fills[1].fee, "3.00");
    assert.equal(back.fills[2].side, "sell");
  });

  it("survives a second pass unchanged", () => {
    const once = roundTrip(form({ fees: "12.50" }));
    const twice = roundTrip(once);
    assert.deepEqual(twice, once);
  });

  it("brings market-specific fields back", () => {
    const instrument = { root: "ES", contractMonth: "2026-09", tickSize: "0.25", tickValue: "12.50" };
    const back = roundTrip(
      form({ market: "futures", symbol: "ESU6", quantity: "2", entryPrice: "5000.00", exitPrice: "5010.00", instrument }),
    );
    assert.equal(back.instrument.root, "ES");
    assert.equal(back.instrument.tickValue, "12.50");
  });
});

describe("field declarations", () => {
  it("starts a quote currency at the account's own", () => {
    assert.equal(initialInstrumentFields("forex", "GBP").quote, "GBP");
    assert.equal(initialInstrumentFields("crypto", "EUR").quote, "EUR");
  });

  it("asks a stock trader for nothing beyond the symbol", () => {
    assert.deepEqual(initialInstrumentFields("stocks", "USD"), {});
  });

  it("never asks for a settlement currency, which the account already decides", () => {
    for (const market of ["stocks", "options", "futures", "cfds"] as Market[]) {
      assert.equal(initialInstrumentFields(market, "USD").settlementCurrency, undefined);
    }
  });

  it("reads back exactly the fields it renders", () => {
    const fields = instrumentToFields({
      market: "options",
      settlementCurrency: "USD",
      underlying: "NVDA",
      right: "put",
      strike: "120",
      expiry: "2026-09-18",
      multiplier: "100",
    });
    assert.equal(fields.right, "put");
    assert.equal(fields.strike, "120");
    assert.equal(fields.settlementCurrency, undefined);
  });
});
