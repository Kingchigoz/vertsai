import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as crypto from "node:crypto";

import * as accounts from "../lib/trading/accounts.ts";
import * as decimal from "../lib/trading/decimal.ts";
import * as executions from "../lib/trading/executions.ts";
import * as instruments from "../lib/trading/instruments.ts";
import * as lifecycle from "../lib/trading/account-lifecycle.ts";
import * as markets from "../lib/trading/markets.ts";
import * as money from "../lib/trading/money.ts";
import * as tradeDerivation from "../lib/trading/trade-derivation.ts";
import * as tradeRequests from "../lib/trading/trade-request.ts";
import * as trades from "../lib/trading/trades.ts";
import * as playbook from "../lib/trading/playbook.ts";
import * as performance from "../lib/trading/performance.ts";
import * as accountDays from "../lib/trading/account-days.ts";
import * as review from "../lib/trading/review.ts";
import * as tradingDay from "../lib/trading/trading-day.ts";
import * as externalIds from "../lib/trading/external-ids.ts";
import * as evaluationRules from "../lib/trading/evaluation-rules.ts";
import * as timezone from "../lib/trading/timezone.ts";
import * as financialKnowledge from "../lib/trading/financial-knowledge.ts";
import * as financialCoverage from "../lib/trading/financial-coverage.ts";
import * as financialPlan from "../lib/trading/import/financial-plan.ts";
import * as jobs from "../lib/trading/import/jobs.ts";

/**
 * Paging through history.
 *
 * The property that matters is not "twenty-five came back". It is that walking the
 * pages visits every trade exactly once, in order, including where several trades share
 * a trading day — which is where a naive cursor on the sort field alone loses records or
 * shows them twice, and does it silently.
 *
 * The Admin SDK boundary is stubbed with an ordering that matches Firestore's: the
 * explicit orderBy, then the implicit document name in the same direction. startAfter
 * takes a document snapshot and resumes after its position in that order.
 */
const account: accounts.TradingAccount = {
  id: "account-1", name: "Cash", category: "cash", capitalKind: "cash",
  markets: ["stocks", "futures"], currency: "USD", status: "active", broker: null,
  startingBalanceMinor: null, propFirm: null, accountSizeMinor: null, phase: null,
  lineageId: "account-1", sourceAccountId: null, timezone: "UTC", dayBoundaryMinutes: 0,
  rules: null, externalIds: [], createdAt: "2026-03-01T00:00:00Z", updatedAt: "2026-03-01T00:00:00Z",
};

function tradeDoc(
  day: string,
  symbol: string,
  market: "stocks" | "futures" = "stocks",
  accountId = account.id,
) {
  const owningAccount = accountId === "account-2"
    ? { ...account, id: "account-2" }
    : account;
  const result = trades.buildTrade(
    {
      accountId,
      market,
      symbol,
      instrument:
        market === "stocks"
          ? { market: "stocks", settlementCurrency: "USD" }
          : { market: "futures", settlementCurrency: "USD", root: "ES", contractMonth: "2026-09", tickSize: "0.25", tickValue: "12.50" },
      executions: [
        { sequence: 0, side: "buy", quantity: "1", price: "10", at: `${day}T11:00:00Z`, feeMinor: 0, externalId: null, fingerprint: null },
        { sequence: 1, side: "sell", quantity: "1", price: "11", at: `${day}T12:00:00Z`, feeMinor: 0, externalId: null, fingerprint: null },
      ],
    },
    owningAccount,
  );
  assert.ok(result.ok);
  return result.trade as unknown as Record<string, unknown>;
}

/* Seven trades over three days, so two page boundaries fall inside a shared day. */
const SEEDS: [string, string, string][] = [
  ["t1", "2026-03-03", "AAA"],
  ["t2", "2026-03-03", "BBB"],
  ["t3", "2026-03-03", "CCC"],
  ["t4", "2026-03-02", "DDD"],
  ["t5", "2026-03-02", "EEE"],
  ["t6", "2026-03-01", "FFF"],
  ["t7", "2026-03-01", "GGG"],
];

function harness() {
  const store = new Map<string, Record<string, unknown>>([
    ["users/owner/accounts/account-1", structuredClone(account) as unknown as Record<string, unknown>],
    ["users/owner/accounts/account-2", { ...structuredClone(account), id: "account-2" } as unknown as Record<string, unknown>],
    ["users/other/accounts/account-1", structuredClone(account) as unknown as Record<string, unknown>],
  ]);
  for (const [id, day, symbol] of SEEDS) store.set(`users/owner/trades/${id}`, tradeDoc(day, symbol));
  // One trade belonging to somebody else, at an id this trader might guess.
  store.set("users/other/trades/foreign", tradeDoc("2026-03-03", "ZZZ"));

  let queryCount = 0;

  type Bound = { tradingDay: string; id: string };

  function ref(
    path: string,
    filters: unknown[][] = [],
    order: [string, string] | null = null,
    cap: number | null = null,
    after: Bound | null = null,
  ) {
    const self = {
      path,
      id: path.split("/").at(-1)!,
      collection: (name: string) => ref(`${path}/${name}`),
      doc: (id = "generated") => ref(`${path}/${id}`),
      where: (...filter: unknown[]) => ref(path, [...filters, filter], order, cap, after),
      orderBy: (field: string, direction = "asc") => ref(path, filters, [field, direction], cap, after),
      limit: (value: number) => ref(path, filters, order, value, after),
      startAfter: (snapshot: { id: string; data: () => Record<string, unknown> }) =>
        ref(path, filters, order, cap, {
          tradingDay: String(snapshot.data().tradingDay),
          id: snapshot.id,
        }),
      count: () => ref(path, filters, order, cap, after),
      listCollections: async () => [],
      get: async () => {
        const snapshot = (key: string, data?: Record<string, unknown>) => ({
          id: key.split("/").at(-1)!,
          exists: data !== undefined,
          data: () => (data === undefined ? undefined : structuredClone(data)),
        });

        // A document read, not a query.
        if (!order && filters.length === 0 && cap === null) {
          const direct = store.get(path);
          if (direct || path.split("/").length === 4) return snapshot(path, direct);
        }

        queryCount += 1;

        let rows = [...store.entries()]
          .filter(([key]) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes("/"))
          .filter(([, data]) =>
            filters.every(([field, operator, value]) => {
              const held = data[String(field)];
              if (operator === "==") return held === value;
              if (operator === ">=") return String(held) >= String(value);
              if (operator === "<=") return String(held) <= String(value);
              throw new Error(`unsupported operator ${String(operator)}`);
            }),
          )
          .map(([key, data]) => ({ key, id: key.split("/").at(-1)!, data }));

        if (order) {
          const [field, direction] = order;
          const sign = direction === "desc" ? -1 : 1;
          // Firestore appends the document name in the same direction as the last orderBy.
          rows.sort((a, b) => {
            const x = String(a.data[field]);
            const y = String(b.data[field]);
            if (x !== y) return x < y ? -sign : sign;
            return a.id < b.id ? -sign : a.id > b.id ? sign : 0;
          });
        }

        if (after) {
          const index = rows.findIndex((row) => row.id === after.id);
          assert.notEqual(index, -1, "startAfter was given a document outside the result");
          rows = rows.slice(index + 1);
        }

        if (cap !== null) rows = rows.slice(0, cap);

        return {
          ...snapshot(path, store.get(path)),
          docs: rows.map((row) => snapshot(row.key, row.data)),
        };
      },
    };
    return self;
  }

  const db = {
    collection: (name: string) => ref(name),
    runTransaction: async () => undefined,
    getAll: async (...refs: Array<{ path: string; id: string }>) =>
      refs.map((entry) => ({
        id: entry.id,
        exists: store.has(entry.path),
        data: () => {
          const data = store.get(entry.path);
          return data === undefined ? undefined : structuredClone(data);
        },
      })),
  };

  const modules: Record<string, unknown> = {
    "server-only": {}, "node:crypto": crypto,
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/trading/account-lifecycle": lifecycle, "@/lib/trading/accounts": accounts,
    "@/lib/trading/markets": markets, "@/lib/trading/money": money,
    "@/lib/trading/decimal": decimal, "@/lib/trading/instruments": instruments,
    "@/lib/trading/trades": trades,
    "@/lib/trading/playbook": playbook,
    "@/lib/trading/performance": performance,
    "@/lib/trading/account-days": accountDays,
    /*
     * Firestore's own server-side aggregation, which the account totals use. Registered
     * rather than waved through: the stub below is what lets a test assert the query the
     * repository builds instead of a number some helper invented.
     */
    "firebase-admin/firestore": {
      AggregateField: {
        count: () => ({ kind: "count" }),
        sum: (field: string) => ({ kind: "sum", field }),
      },
    },
    "@/lib/trading/review": review, "@/lib/trading/executions": executions,
    "@/lib/trading/trade-derivation": tradeDerivation, "@/lib/trading/trading-day": tradingDay,
    "@/lib/trading/trade-request": tradeRequests,
    "@/lib/trading/external-ids": externalIds, "@/lib/trading/evaluation-rules": evaluationRules,
    "@/lib/trading/timezone": timezone,
    "@/lib/trading/financial-knowledge": financialKnowledge,
    "@/lib/trading/financial-coverage": financialCoverage,
    "@/lib/trading/import/financial-plan": financialPlan,
    "@/lib/trading/import/jobs": jobs,
  };

  function load(name: string): unknown {
    if (name in modules) return modules[name];
    assert.ok([
        "@/lib/firestore/accounts",
        "@/lib/firestore/trades",
        "@/lib/firestore/setups",
        "@/lib/firestore/reviews",
        "@/lib/firestore/account-days",
        "@/lib/firestore/import-financial-groups",
      ].includes(name), name);
    const exports = {};
    modules[name] = exports;
    const source = readFileSync(new URL(`../${name.slice(2)}.ts`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    runInNewContext(outputText, { exports, require: load, console: { error: () => {} } });
    return exports;
  }

  return {
    repo: load("@/lib/firestore/trades") as typeof import("../lib/firestore/trades.ts"),
    store,
    queries: () => queryCount,
  };
}

/*
 * The repository is evaluated in its own VM realm, so arrays it returns do not share a
 * prototype with this file's. Anything compared with deepEqual is copied into a host
 * array first — this is an artefact of the stub, not of the code under test.
 */

/** Walks every page and returns the ids, in the order a trader would meet them. */
async function walk(
  repo: typeof import("../lib/firestore/trades.ts"),
  query: Parameters<typeof import("../lib/firestore/trades.ts").listTradePage>[1] = {},
) {
  const ids: string[] = [];
  let cursor: string | null = null;
  let pages = 0;

  do {
    const page = await repo.listTradePage("owner", { ...query, cursor });
    ids.push(...[...page.trades.map((trade) => trade.id)]);
    cursor = page.nextCursor;
    pages += 1;
    assert.ok(pages < 20, "paging did not terminate");
  } while (cursor);

  return { ids, pages };
}

describe("cursor paging", () => {
  it("returns the newest page first, newest trading day first", async () => {
    const h = harness();
    const page = await h.repo.listTradePage("owner", { limit: 3 });

    assert.deepEqual([...page.trades.map((trade) => trade.id)], ["t3", "t2", "t1"]);
    assert.equal(page.nextCursor, "t1");
    assert.equal(page.cursorMissing, false);
  });

  it("resumes after the cursor without repeating it", async () => {
    const h = harness();
    const first = await h.repo.listTradePage("owner", { limit: 3 });
    const second = await h.repo.listTradePage("owner", { limit: 3, cursor: first.nextCursor });

    assert.deepEqual([...second.trades.map((trade) => trade.id)], ["t5", "t4", "t7"]);
    assert.equal(second.trades.some((trade) => trade.id === "t1"), false);
  });

  it("visits every trade exactly once across the whole history", async () => {
    const h = harness();
    const { ids, pages } = await walk(h.repo, { limit: 3 });

    assert.equal(pages, 3);
    assert.deepEqual(ids, ["t3", "t2", "t1", "t5", "t4", "t7", "t6"]);
    assert.equal(new Set(ids).size, SEEDS.length);
  });

  it("does it at every page size, so no boundary is special", async () => {
    for (const limit of [1, 2, 3, 4, 6, 7, 25]) {
      const h = harness();
      const { ids } = await walk(h.repo, { limit });
      assert.deepEqual(ids, ["t3", "t2", "t1", "t5", "t4", "t7", "t6"], `limit ${limit}`);
    }
  });

  it("ends with no cursor rather than an empty extra page", async () => {
    const h = harness();
    const last = await h.repo.listTradePage("owner", { limit: 7 });

    assert.equal(last.trades.length, 7);
    assert.equal(last.nextCursor, null);
  });

  it("pages a filtered history the same way", async () => {
    const h = harness();
    h.store.set("users/owner/trades/t8", tradeDoc("2026-03-02", "HHH", "futures"));
    h.store.set("users/owner/trades/t9", tradeDoc("2026-03-01", "III", "futures"));

    const { ids } = await walk(h.repo, { market: "futures", limit: 1 });
    assert.deepEqual(ids, ["t8", "t9"]);
  });

  it("respects a trading-day range across pages", async () => {
    const h = harness();
    const { ids } = await walk(h.repo, {
      fromTradingDay: "2026-03-02",
      toTradingDay: "2026-03-03",
      limit: 2,
    });
    assert.deepEqual(ids, ["t3", "t2", "t1", "t5", "t4"]);
  });

  it("restarts from the newest page, and says so, when the cursor is gone", async () => {
    const h = harness();
    const page = await h.repo.listTradePage("owner", { limit: 3, cursor: "deleted-since" });

    assert.equal(page.cursorMissing, true);
    assert.deepEqual([...page.trades.map((trade) => trade.id)], ["t3", "t2", "t1"]);
  });

  it("treats another trader's trade id as a cursor that does not exist", async () => {
    const h = harness();
    const page = await h.repo.listTradePage("owner", { limit: 3, cursor: "foreign" });

    assert.equal(page.cursorMissing, true);
    assert.equal(page.trades.some((trade) => trade.symbol === "ZZZ"), false);
  });

  it("does not accept a same-owner cursor from a different filtered result", async () => {
    const h = harness();
    h.store.set("users/owner/trades/other-account", tradeDoc("2026-03-04", "OTH", "stocks", "account-2"));
    const page = await h.repo.listTradePage("owner", {
      accountId: "account-1", limit: 3, cursor: "other-account",
    });

    assert.equal(page.cursorMissing, true);
    assert.deepEqual([...page.trades.map((trade) => trade.id)], ["t3", "t2", "t1"]);
  });

  it("treats malformed cursor ids and malformed cursor documents as unusable", async () => {
    const h = harness();
    const malformed = "users/owner/trades/malformed";
    h.store.set(malformed, {});

    const pathCursor = await h.repo.listTradePage("owner", {
      accountId: "account-1", limit: 3, cursor: "bad/id",
    });
    assert.equal(pathCursor.cursorMissing, true);
    assert.deepEqual([...pathCursor.trades.map((trade) => trade.id)], ["t3", "t2", "t1"]);

    const documentCursor = await h.repo.listTradePage("owner", {
      accountId: "account-1", limit: 3, cursor: "malformed",
    });
    assert.equal(documentCursor.cursorMissing, true);
    assert.deepEqual([...documentCursor.trades.map((trade) => trade.id)], ["t3", "t2", "t1"]);
  });

  it("never reads outside the uid it was given", async () => {
    const h = harness();
    const page = await h.repo.listTradePage("other", { limit: 25 });

    assert.deepEqual([...page.trades.map((trade) => trade.symbol)], ["ZZZ"]);
  });

  it("clamps an absurd page size instead of honouring it", async () => {
    const h = harness();
    const page = await h.repo.listTradePage("owner", { limit: 10_000 });
    assert.equal(page.trades.length, 7);

    const tiny = await h.repo.listTradePage("owner", { limit: 0 });
    assert.equal(tiny.trades.length, 1);
  });

  it("reads each account once per page, not once per trade", async () => {
    const h = harness();
    const before = h.queries();
    await h.repo.listTradePage("owner", { limit: 7 });
    // One query for the page; the account is a document read, not a query.
    assert.equal(h.queries() - before, 1);
  });
});

describe("Calendar Trade reference reads", () => {
  it("finds the real first and last account trading days in both index directions", async () => {
    const h = harness();

    assert.deepEqual(
      { ...(await h.repo.accountTradedSpan("owner", "account-1")) },
      { first: "2026-03-01", last: "2026-03-03" },
    );
    assert.equal(await h.repo.accountTradedSpan("owner", "account-missing"), null);
  });

  it("bulk-resolves only canonical Trades beneath the supplied uid", async () => {
    const h = harness();
    h.store.set("users/owner/trades/malformed-reference", {});
    h.store.set(
      "users/owner/trades/other-account",
      tradeDoc("2026-03-04", "OTH", "stocks", "account-2"),
    );

    const resolved = await h.repo.resolveTradeReferences(
      "owner",
      ["t1", "t1", "other-account", "foreign", "missing", "malformed-reference"],
      "account-1",
    );

    assert.deepEqual([...resolved.map((trade) => trade.id)], ["t1"]);
    await assert.rejects(
      h.repo.resolveTradeReferences("owner", ["../other/trades/foreign"], "account-1"),
      /invalid trade reference/u,
    );
    await assert.rejects(
      h.repo.resolveTradeReferences("owner", ["t1"], "../other/accounts/foreign"),
      /invalid account reference/u,
    );
  });
});
