import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  ACCOUNT_STATES,
  ACCOUNT_STATE_LABELS,
  NO_ACCOUNT_FILTERS,
  accountState,
  applyAccountFilters,
  hasAnyAccountFilter,
  readAccountFilters,
} from "../lib/trading/account-filters.ts";
import { MARKETS } from "../lib/trading/markets.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";

const account = (over: Partial<TradingAccount> = {}): TradingAccount => ({
  id: "acc-1", name: "Personal", category: "cash", markets: ["stocks"], currency: "USD",
  capitalKind: "cash", status: "active", broker: null,
  startingBalanceMinor: 1_000_000, propFirm: null, accountSizeMinor: null, phase: null,
  timezone: "UTC", dayBoundaryMinutes: 0, rules: null, externalIds: [],
  lineageId: "acc-1", sourceAccountId: null,
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});

const prop = (id: string, over: Partial<TradingAccount> = {}) =>
  account({
    id, name: id, category: "prop", propFirm: "A Firm", accountSizeMinor: 2_500_000,
    capitalKind: "evaluation", phase: "evaluation_active", ...over,
  });

/* A directory, not a history: four questions about standing things. */
describe("where an account is in its life", () => {
  it("reads a prop account's phase in one word", () => {
    assert.equal(accountState({ status: "active", phase: "evaluation_active" }), "active");
    assert.equal(accountState({ status: "active", phase: "funded_active" }), "active");
    assert.equal(accountState({ status: "active", phase: "evaluation_passed" }), "passed");
    assert.equal(accountState({ status: "active", phase: "evaluation_failed" }), "failed");
    assert.equal(accountState({ status: "active", phase: "funded_closed" }), "closed");
  });

  it("calls a live cash account active, since it has no phase", () => {
    assert.equal(accountState({ status: "active", phase: null }), "active");
  });

  /*
   * Archiving is a statement about the present and a phase is a statement about the
   * challenge. Reporting a retired account as "active" would conflate the two.
   */
  it("reports no state for an archived account, whatever its phase was", () => {
    assert.equal(accountState({ status: "archived", phase: null }), null);
    assert.equal(accountState({ status: "archived", phase: "funded_active" }), null);
  });

  it("names every state it offers", () => {
    for (const state of ACCOUNT_STATES) assert.ok(ACCOUNT_STATE_LABELS[state], state);
    assert.deepEqual([...ACCOUNT_STATES], ["active", "passed", "failed", "closed"]);
  });
});

describe("reading the filters off a URL", () => {
  const accounts = [account({ id: "mine" }), prop("also-mine")];

  it("keeps an account id the trader actually owns", () => {
    assert.equal(readAccountFilters({ account: "mine" }, accounts).account, "mine");
  });

  /* Checked against a list already read beneath this uid, so it cannot name another's. */
  it("drops an id that is not one of theirs", () => {
    for (const hostile of ["someone-else", "", "../accounts/x", undefined]) {
      assert.equal(readAccountFilters({ account: hostile }, accounts).account, "");
    }
  });

  it("keeps only values the domain recognises", () => {
    const good = readAccountFilters(
      { capital: "funded", market: "futures", status: "passed" },
      accounts,
    );
    assert.deepEqual(good, { account: "", capital: "funded", market: "futures", status: "passed" });

    const junk = readAccountFilters(
      { capital: "gold", market: "tulips", status: "retired" },
      accounts,
    );
    assert.deepEqual(junk, NO_ACCOUNT_FILTERS);
  });

  it("accepts every market and state the domain actually has", () => {
    for (const market of MARKETS) {
      assert.equal(readAccountFilters({ market }, accounts).market, market);
    }
    for (const status of ACCOUNT_STATES) {
      assert.equal(readAccountFilters({ status }, accounts).status, status);
    }
  });

  it("takes the first value when a parameter repeats", () => {
    assert.equal(readAccountFilters({ market: ["forex", "crypto"] }, accounts).market, "forex");
  });

  it("knows when nothing is filtered", () => {
    assert.equal(hasAnyAccountFilter(NO_ACCOUNT_FILTERS), false);
    assert.equal(hasAnyAccountFilter({ ...NO_ACCOUNT_FILTERS, status: "failed" }), true);
  });
});

describe("narrowing the directory", () => {
  const accounts = [
    account({ id: "cash-1", markets: ["stocks"] }),
    prop("eval-1", { markets: ["stocks"] }),
    prop("funded-1", {
      capitalKind: "funded", phase: "funded_active", markets: ["stocks", "futures"],
    }),
    prop("funded-2", { capitalKind: "funded", phase: "funded_closed", markets: ["futures"] }),
    prop("eval-2", { capitalKind: "evaluation", phase: "evaluation_passed", markets: ["forex"] }),
    account({ id: "archived-1", status: "archived" }),
  ];

  const ids = (filters: Parameters<typeof applyAccountFilters>[1]) =>
    applyAccountFilters(accounts, filters).map((a) => a.id);

  it("shows everything when nothing is set", () => {
    assert.equal(ids(NO_ACCOUNT_FILTERS).length, accounts.length);
  });

  /* The worked example from the brief. */
  it("combines all four: every active funded stock account", () => {
    assert.deepEqual(
      ids({ account: "", capital: "funded", market: "stocks", status: "active" }),
      ["funded-1"],
    );
  });

  it("narrows to one account, if it also satisfies the rest", () => {
    assert.deepEqual(ids({ ...NO_ACCOUNT_FILTERS, account: "funded-1" }), ["funded-1"]);
    // Named, but it does not trade forex — so nothing, rather than ignoring the market.
    assert.deepEqual(ids({ ...NO_ACCOUNT_FILTERS, account: "funded-1", market: "forex" }), []);
  });

  it("matches an account that trades the market among others", () => {
    assert.deepEqual(ids({ ...NO_ACCOUNT_FILTERS, market: "futures" }), ["funded-1", "funded-2"]);
  });

  it("separates the kinds of money", () => {
    assert.deepEqual(ids({ ...NO_ACCOUNT_FILTERS, capital: "cash" }), ["cash-1", "archived-1"]);
    assert.deepEqual(ids({ ...NO_ACCOUNT_FILTERS, capital: "evaluation" }), ["eval-1", "eval-2"]);
  });

  it("filters by state, and leaves archived accounts out of all four", () => {
    assert.deepEqual(ids({ ...NO_ACCOUNT_FILTERS, status: "closed" }), ["funded-2"]);
    assert.deepEqual(ids({ ...NO_ACCOUNT_FILTERS, status: "passed" }), ["eval-2"]);
    assert.equal(ids({ ...NO_ACCOUNT_FILTERS, status: "active" }).includes("archived-1"), false);
    // But nothing hides them when no status is asked for.
    assert.equal(ids(NO_ACCOUNT_FILTERS).includes("archived-1"), true);
  });

  it("returns nothing rather than dropping a filter that disagrees", () => {
    assert.deepEqual(ids({ account: "", capital: "cash", market: "futures", status: "active" }), []);
  });
});

/*
 * The correction that prompted this: Account lists accounts. Which kind of money an
 * account holds is the Money filter's question, and two ways to ask one thing leaves a
 * trader unable to tell which one they used.
 */
describe("the filter bar", () => {
  const bar = readFileSync(new URL("../components/app/AccountFilters.tsx", import.meta.url), "utf8");

  it("offers the trader's own accounts under Account, and no classifications", () => {
    // Bounded by the markup, not by the word: the file's own prose mentions Money first.
    const control = bar.slice(bar.indexOf(">Account<"), bar.indexOf(">Money<"));
    assert.ok(control.length > 0, "the Account control must be found");
    assert.match(control, /<option value="">All accounts<\/option>/);
    assert.match(control, /accounts\.map\(\(account\) => \(/);
    assert.match(control, /account\.propFirm \? `\$\{account\.propFirm\} — ` : ""/);

    assert.equal(control.includes("CAPITAL_KIND"), false, "money belongs to the Money filter");
    assert.equal(control.includes("Evaluation"), false);
  });

  it("has exactly the four filters, and no dates", () => {
    const names = [...bar.matchAll(/name="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(names, ["account", "capital", "market", "status"]);
    assert.equal(bar.includes('type="date"'), false, "an account is not filtered by a day");
  });

  it("draws its options from the domain, not a hand-written list", () => {
    assert.match(bar, /CAPITAL_KINDS\.map/);
    assert.match(bar, /FILTERABLE_MARKETS\.map/);
    assert.match(bar, /ACCOUNT_STATES\.map/);
    assert.match(bar, /<option value="">Any kind<\/option>/);
    assert.match(bar, /<option value="">All markets<\/option>/);
    assert.match(bar, /<option value="">All statuses<\/option>/);
  });

  it("is the same control the Trades page uses", () => {
    const trades = readFileSync(new URL("../components/app/TradeFilters.tsx", import.meta.url), "utf8");
    for (const shared of [
      'method="get"',
      "formRef.current?.requestSubmit()",
      "<noscript>",
      'className="border-line flex flex-wrap items-end gap-x-3 gap-y-4 rounded-xl border px-4 py-3.5"',
    ]) {
      assert.ok(bar.includes(shared), shared);
      assert.ok(trades.includes(shared), `${shared} (trades)`);
    }
    assert.match(bar, /action="\/app\/accounts"/);
  });
});
