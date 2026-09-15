import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  activeAccounts,
  resolveInsightsAccount,
} from "../lib/trading/insight-account.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";

/*
 * Which account Insights is about.
 *
 * Phase 4A reads the evidence of exactly one account, so this decides both what a trader
 * sees on arrival and — because the id arrives in a query string — whether one trader can
 * aim the page at another's history.
 */

const account = (over: Partial<TradingAccount> & { id: string }): TradingAccount =>
  ({
    name: `Account ${over.id}`,
    category: "cash",
    capitalKind: "cash",
    markets: ["stocks"],
    currency: "USD",
    status: "active",
    broker: null,
    startingBalanceMinor: 100_000,
    propFirm: null,
    accountSizeMinor: null,
    phase: null,
    lineageId: over.id,
    sourceAccountId: null,
    timezone: "UTC",
    dayBoundaryMinutes: 0,
    dayRollupGeneration: "initial-v1",
    rules: null,
    externalIds: [],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...over,
  }) as TradingAccount;

const first = account({ id: "a1", createdAt: "2026-01-01T00:00:00Z" });
const second = account({ id: "a2", createdAt: "2026-02-01T00:00:00Z" });
const archived = account({ id: "old", status: "archived" });

describe("which account Insights is about", () => {
  it("uses the one the URL asked for", () => {
    assert.equal(resolveInsightsAccount([first, second], "a2")?.id, "a2");
  });

  /* listAccounts sorts by createdAt, so this is the oldest still being traded. */
  it("falls back to the first active account in the order given", () => {
    assert.equal(resolveInsightsAccount([first, second], undefined)?.id, "a1");
    assert.equal(resolveInsightsAccount([first, second], "")?.id, "a1");
  });

  it("skips archived accounts when falling back", () => {
    assert.equal(resolveInsightsAccount([archived, second], undefined)?.id, "a2");
  });

  it("is null when nothing is still being traded", () => {
    assert.equal(resolveInsightsAccount([archived], undefined), null);
    assert.equal(resolveInsightsAccount([], undefined), null);
    assert.equal(resolveInsightsAccount([archived], "old"), null);
  });

  /*
   * The trust boundary. An id from another trader and an id from nobody take the same
   * path and produce the same page — there is nothing here to learn by trying one.
   */
  it("never selects an id the trader does not own", () => {
    for (const requested of [
      "somebody-elses-account",
      "../a1",
      "a1 ",
      "A1",
      "users/other/accounts/a1",
    ]) {
      const chosen = resolveInsightsAccount([first, second], requested);
      assert.equal(chosen?.id, "a1", `${requested} must fall back, never resolve`);
    }
  });

  it("refuses an archived account even when it is asked for by name", () => {
    assert.equal(resolveInsightsAccount([first, archived], "old")?.id, "a1");
  });

  it("ignores a value that is not a string", () => {
    for (const requested of [7, null, {}, ["a2"], true]) {
      assert.equal(resolveInsightsAccount([first, second], requested)?.id, "a1");
    }
  });

  it("is stable across repeated calls", () => {
    const once = resolveInsightsAccount([first, second], undefined);
    const twice = resolveInsightsAccount([first, second], undefined);
    assert.equal(once?.id, twice?.id);
  });
});

describe("the accounts offered in the picker", () => {
  it("is the active ones, in the order given", () => {
    assert.deepEqual(
      activeAccounts([second, archived, first]).map((a) => a.id),
      ["a2", "a1"],
      "order is the caller's, never re-sorted here",
    );
  });

  it("is empty when every account is archived", () => {
    assert.deepEqual([...activeAccounts([archived])], []);
  });
});
