import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as crypto from "node:crypto";
import * as lifecycle from "../lib/trading/account-lifecycle.ts";
import * as accounts from "../lib/trading/accounts.ts";
import * as markets from "../lib/trading/markets.ts";
import * as money from "../lib/trading/money.ts";
import * as decimal from "../lib/trading/decimal.ts";
import * as instruments from "../lib/trading/instruments.ts";
import * as executions from "../lib/trading/executions.ts";
import * as tradeDerivation from "../lib/trading/trade-derivation.ts";
import * as tradeRequests from "../lib/trading/trade-request.ts";
import * as tradingDay from "../lib/trading/trading-day.ts";
import * as trades from "../lib/trading/trades.ts";
import * as playbook from "../lib/trading/playbook.ts";
import * as performance from "../lib/trading/performance.ts";
import * as review from "../lib/trading/review.ts";
import * as externalIds from "../lib/trading/external-ids.ts";
import * as evaluationRules from "../lib/trading/evaluation-rules.ts";
import * as timezone from "../lib/trading/timezone.ts";

/*
 * Phase 3D — an account's running totals, through the real repository with only the
 * Admin SDK boundary replaced. No credentials and no live database.
 *
 * The claim under test is that the totals describe the whole account rather than a page
 * of it, that they are computed by the server rather than by downloading a history, and
 * that one account's trades never reach another's figures.
 */

const account: accounts.TradingAccount = {
  id: "account-1", name: "Cash", category: "cash", capitalKind: "cash",
  markets: ["stocks"], currency: "CAD", status: "active", broker: null,
  startingBalanceMinor: null, propFirm: null, accountSizeMinor: null, phase: null,
  lineageId: "account-1", sourceAccountId: null, timezone: "UTC", dayBoundaryMinutes: 0,
  rules: null, externalIds: [], createdAt: "2026-01-02T10:00:00Z", updatedAt: "2026-01-02T10:00:00Z",
};


function rules(entryText: string): Record<string, { id: string; text: string }[]> {
  const empty = playbook.emptyRules();
  const fields: Record<string, { id: string; text: string }[]> = {};
  for (const section of playbook.RULE_SECTIONS) fields[section] = empty[section];
  fields.entry = [{ id: "rule-entry-1", text: entryText }];
  return fields;
}

function setupDoc(over: Record<string, unknown> = {}) {
  return {
    revision: 3,
    name: "Main Pattern",
    market: "stocks",
    direction: "short",
    description: null,
    status: "active",
    rules: rules("Wait for failed reclaim"),
    createdAt: "2026-01-01T10:00:00Z",
    updatedAt: "2026-01-01T10:00:00Z",
    archivedAt: null,
    ...over,
  };
}

function harness(seed: Record<string, Record<string, unknown>> = {}) {
  const reads: string[] = [];
  const writes: { path: string; data: Record<string, unknown> | undefined }[] = [];
  const queries: { path: string; filters: unknown[][] }[] = [];
  const aggregates: { path: string; filters: unknown[][]; spec: Record<string, unknown> }[] = [];
  const errors: string[] = [];
  let beforeCommit: (() => void) | null = null;
  let aggregateFailure: Error | null = null;
  let outcomeFailure: Error | null = null;

  const store = new Map<string, Record<string, unknown>>([
    ["users/owner/accounts/account-1", structuredClone(account) as unknown as Record<string, unknown>],
    ["users/owner/setups/setup-1", setupDoc()],
    ["users/stranger/setups/setup-9", setupDoc({ name: "Somebody else's" })],
    ...Object.entries(seed).map(
      ([path, data]) => [path, structuredClone(data)] as [string, Record<string, unknown>],
    ),
  ]);

  const versions = new Map<string, number>();
  let generated = 0;
  function put(path: string, data?: Record<string, unknown>) {
    if (data) store.set(path, structuredClone(data));
    else store.delete(path);
    for (const key of [path, path.slice(0, path.lastIndexOf("/"))]) {
      versions.set(key, (versions.get(key) ?? 0) + 1);
    }
  }
  function ref(path: string, filters: unknown[][] = [], isCount = false) {
    return {
      path, filters, isCount,
      id: path.split("/").at(-1)!,
      collection: (name: string) => ref(path + "/" + name),
      doc: (id = "new-" + ++generated) => ref(path + "/" + id),
      where: (...filter: unknown[]) => ref(path, [...filters, filter]),
      orderBy: () => ref(path, filters),
      limit: () => ref(path, filters),
      listCollections: async () => [],
      count: () => ref(path, filters, true),
      /*
       * Firestore's own server-side aggregation. Answered from the same canonical
       * fields stored on the documents, and recorded so a test can assert what was
       * asked rather than only what came back.
       */
      aggregate: (spec: Record<string, { kind: string; field?: string }>) => ({
        get: async () => {
          const matching = [...store.entries()].filter(([key, data]) =>
            key.startsWith(path + "/") && !key.slice(path.length + 1).includes("/") &&
            filters.every(([field, op, value]) => {
              const held = String(field).split(".").reduce<unknown>(
                (v, k) => (typeof v === "object" && v !== null ? (v as Record<string, unknown>)[k] : undefined),
                data as unknown,
              );
              if (op === "==") return held === value;
              if (op === ">") return typeof held === "number" && held > (value as number);
              if (op === "<") return typeof held === "number" && held < (value as number);
              return false;
            }));
          aggregates.push({ path, filters, spec });
          if (aggregateFailure) throw aggregateFailure;
          const answer: Record<string, number> = {};
          for (const [alias, field] of Object.entries(spec)) {
            answer[alias] = field.kind === "count"
              ? matching.length
              : matching.reduce((sum, [, data]) => sum + Number(data[field.field!] ?? 0), 0);
          }
          return { data: () => answer };
        },
      }),
      get: async () => {
        // Only a real document fetch counts as a read. A count() returns a number.
        if (!isCount) reads.push(path);
        const read = (data: Record<string, unknown>, field: string) =>
          field.split(".").reduce<unknown>(
            (value, key) => (typeof value === "object" && value !== null
              ? (value as Record<string, unknown>)[key]
              : undefined),
            data,
          );
        const matches = [...store.entries()].filter(([key, data]) =>
          key.startsWith(path + "/") && !key.slice(path.length + 1).includes("/") &&
          filters.every(([field, op, value]) => {
            const held = read(data, String(field));
            if (op === ">") return typeof held === "number" && held > (value as number);
            if (op === "<") return typeof held === "number" && held < (value as number);
            return held === value;
          }));
        const snapshot = (key: string, data?: Record<string, unknown>) => ({
          id: key.split("/").at(-1)!, exists: data !== undefined,
          data: () => (data === undefined ? undefined : structuredClone(data)),
        });
        if (isCount) {
          queries.push({ path, filters });
          if (
            outcomeFailure &&
            filters.some(([field]) => field === "netPnlMinor")
          ) {
            throw outcomeFailure;
          }
          return { data: () => ({ count: matches.length }) };
        }
        return {
          ...snapshot(path, store.get(path)),
          empty: matches.length === 0,
          docs: matches.map(([key, data]) => snapshot(key, data)),
        };
      },
    };
  }
  type Ref = ReturnType<typeof ref>;

  const db = {
    collection: (name: string) => ref(name),
    runTransaction: async (callback: (transaction: unknown) => Promise<unknown>) => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const observed = new Map<string, number>();
        const pending: { kind: string; ref: Ref; data?: Record<string, unknown> }[] = [];
        const transaction = {
          get: async (target: Ref) => {
            assert.equal(pending.length, 0, "Firestore requires reads before writes");
            observed.set(target.path, versions.get(target.path) ?? 0);
            return target.get();
          },
          create: (target: Ref, data: Record<string, unknown>) => pending.push({ kind: "create", ref: target, data }),
          set: (target: Ref, data: Record<string, unknown>) => pending.push({ kind: "set", ref: target, data }),
          update: (target: Ref, data: Record<string, unknown>) => pending.push({ kind: "update", ref: target, data }),
          delete: (target: Ref) => pending.push({ kind: "delete", ref: target }),
        };
        const result = await callback(transaction);
        if (beforeCommit) {
          const race = beforeCommit;
          beforeCommit = null;
          race();
        }
        if ([...observed].some(([path, version]) => (versions.get(path) ?? 0) !== version)) continue;
        for (const mutation of pending) {
          const { path } = mutation.ref;
          if (mutation.kind === "create" && store.has(path)) {
            throw new Error(`Document already exists: ${path}`);
          }
          const data = mutation.kind === "delete" ? undefined
            : mutation.kind === "update" ? { ...store.get(path), ...mutation.data }
            : mutation.data;
          put(path, data);
          writes.push({ path, data });
        }
        return result;
      }
      throw new Error("Transaction retries exhausted.");
    },
  };

  const modules: Record<string, unknown> = {
    "server-only": {},
    "node:crypto": crypto,
    "@/lib/trading/account-lifecycle": lifecycle,
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/trading/accounts": accounts, "@/lib/trading/markets": markets,
    "@/lib/trading/money": money, "@/lib/trading/decimal": decimal,
    "@/lib/trading/instruments": instruments, "@/lib/trading/trades": trades,
    "@/lib/trading/playbook": playbook,
    "@/lib/trading/performance": performance,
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
    "@/lib/trading/review": review,
    "@/lib/trading/executions": executions,
    "@/lib/trading/trade-derivation": tradeDerivation,
    "@/lib/trading/trade-request": tradeRequests,
    "@/lib/trading/trading-day": tradingDay,
    "@/lib/trading/external-ids": externalIds,
    "@/lib/trading/evaluation-rules": evaluationRules,
    "@/lib/trading/timezone": timezone,
  };
  function load(name: string): unknown {
    if (name in modules) return modules[name];
    assert.ok(
      [
        "@/lib/firestore/accounts",
        "@/lib/firestore/trades",
        "@/lib/firestore/setups",
        "@/lib/firestore/reviews",
      ].includes(name),
      name,
    );
    const exports = {};
    modules[name] = exports;
    const source = readFileSync(new URL(`../${name.slice(2)}.ts`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    runInNewContext(outputText, {
      exports, require: load, console: { error: (message: string) => errors.push(message) },
    });
    return exports;
  }

  return {
    trades: load("@/lib/firestore/trades") as typeof import("../lib/firestore/trades.ts"),
    setups: load("@/lib/firestore/setups") as typeof import("../lib/firestore/setups.ts"),
    reviews: load("@/lib/firestore/reviews") as typeof import("../lib/firestore/reviews.ts"),
    aggregates,
    store, put, reads, writes, queries, errors,
    failInitialAggregate(error = new Error("FAILED_PRECONDITION: The query requires an index.")) {
      aggregateFailure = error;
    },
    failOutcomeCounts(error = new Error("FAILED_PRECONDITION: The query requires an index.")) {
      outcomeFailure = error;
    },
    raceBeforeCommit(callback: () => void) {
      beforeCommit = callback;
    },
  };
}



const TRADES = "users/owner/trades";

/** The repository runs in another realm, so its objects are not this realm's. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function available(result: performance.AccountTotalsResult): performance.AccountTotals {
  assert.equal(result.status, "available");
  if (result.status !== "available") throw new Error("totals unavailable");
  return result;
}

/** A stored trade, reduced to what the totals actually read. */
function trade(id: string, accountId: string, netPnlMinor: number) {
  return [`${TRADES}/${id}`, { accountId, netPnlMinor, currency: "CAD" }] as const;
}

function fill(
  sequence: number,
  side: "buy" | "sell",
  quantity: string,
  price: string,
  feeMinor: number,
): executions.Execution {
  return {
    sequence,
    side,
    quantity,
    price,
    feeMinor,
    at: `2026-03-10T1${sequence + 4}:00:00.000Z`,
    externalId: null,
    fingerprint: null,
  };
}

function canonicalTrade(
  id: string,
  executionsForTrade: executions.Execution[],
  otherFeesMinor: number,
) {
  const built = trades.buildTrade(
    {
      accountId: account.id,
      market: "stocks",
      symbol: "SHOP",
      instrument: { market: "stocks", settlementCurrency: "CAD" },
      executions: executionsForTrade,
      otherFeesMinor,
    },
    account,
    new Date("2026-03-10T20:00:00.000Z"),
  );
  assert.equal(built.ok, true, built.ok ? "" : JSON.stringify(built));
  if (!built.ok) throw new Error("trade derivation failed");
  return { row: trade(id, account.id, built.trade.netPnlMinor), built: built.trade };
}

function withTrades(...rows: ReturnType<typeof trade>[]) {
  const h = harness();
  for (const [path, data] of rows) h.put(path, data as Record<string, unknown>);
  return h;
}

describe("totals come from the server, over the whole account", () => {
  it("sums every trade in the account, not a page of them", async () => {
    const h = withTrades(
      ...Array.from({ length: 60 }, (_, n) => trade(`t${n}`, "account-1", 1_000)),
    );

    const totals = available(await h.trades.accountPerformanceTotals("owner", "account-1"));

    // Sixty trades, well past any page size the list reader would return.
    assert.equal(totals.trades, 60);
    assert.equal(totals.netPnlMinor, 60_000);
  });

  it("asks Firestore to count and sum rather than downloading the trades", async () => {
    const h = withTrades(trade("t1", "account-1", 2_500), trade("t2", "account-1", -1_000));

    await h.trades.accountPerformanceTotals("owner", "account-1");

    const totals = h.aggregates.find((a) => "net" in a.spec);
    assert.ok(totals, "a sum aggregation must be issued");
    assert.deepEqual(plain(totals.spec), {
      trades: { kind: "count" },
      net: { kind: "sum", field: "netPnlMinor" },
    });

    /*
     * The documents themselves are never fetched. This is the whole cost argument: five
     * thousand trades should cost a handful of reads, not five thousand.
     */
    assert.equal(
      h.reads.some((path) => path === TRADES),
      false,
      "the trade collection must not be read document by document",
    );

    // Three server-side queries in all — one sum-and-count, two counts — and the
    // number does not grow with the history.
    assert.equal(h.aggregates.length, 1);
    assert.equal(h.queries.length, 2);
  });

  it("counts winners and losers with range filters, and infers breakeven", async () => {
    const h = withTrades(
      trade("w1", "account-1", 5_000), trade("w2", "account-1", 1),
      trade("l1", "account-1", -2_000),
      trade("b1", "account-1", 0), trade("b2", "account-1", 0),
    );

    const totals = available(await h.trades.accountPerformanceTotals("owner", "account-1"));

    assert.equal(totals.trades, 5);
    assert.equal(totals.netPnlMinor, 3_001, "5000 + 1 - 2000, with the two scratches at nil");
    assert.deepEqual(plain(totals.outcomes), {
      status: "available",
      winning: 2,
      losing: 1,
    });

    // Two counts, not one per trade, and nothing asked about breakeven: it is the
    // remainder, so a third query would ask Firestore what arithmetic already knows.
    assert.equal(h.queries.length, 2);
    const ranges = h.queries.flatMap((q) => [...q.filters].filter(([f]) => f === "netPnlMinor"));
    assert.deepEqual(plain(ranges), [["netPnlMinor", ">", 0], ["netPnlMinor", "<", 0]]);
  });

  it("consumes canonical open and partial P&L without deriving or charging fees again", async () => {
    const open = canonicalTrade(
      "open",
      [fill(0, "buy", "100", "10.00", 125)],
      75,
    );
    assert.equal(open.built.status, "open");
    assert.equal(open.built.grossPnlMinor, 0, "no unrealised mark-to-market P&L");
    assert.equal(open.built.commissionMinor, 125);
    assert.equal(open.built.otherFeesMinor, 75);
    assert.equal(open.built.netPnlMinor, -200, "fees incurred so far, exactly once");

    const partial = canonicalTrade(
      "partial",
      [
        fill(0, "buy", "100", "10.00", 100),
        fill(1, "buy", "50", "12.00", 50),
        fill(2, "sell", "75", "14.00", 75),
      ],
      25,
    );
    assert.equal(partial.built.status, "open");
    assert.equal(partial.built.remainingQuantity, "75");
    assert.equal(partial.built.grossPnlMinor, 25_000, "only the closed 75 shares");
    assert.equal(partial.built.commissionMinor, 225, "all three fills");
    assert.equal(partial.built.otherFeesMinor, 25);
    assert.equal(partial.built.netPnlMinor, 24_750);

    const h = withTrades(open.row, partial.row);
    const totals = available(await h.trades.accountPerformanceTotals("owner", account.id));

    assert.equal(totals.trades, 2);
    assert.equal(totals.netPnlMinor, 24_550, "the two canonical net values, unchanged");
    assert.deepEqual(plain(totals.outcomes), {
      status: "available",
      winning: 1,
      losing: 1,
    });
  });
});

describe("one account's trades never reach another's totals", () => {
  it("scopes every query to the account asked for", async () => {
    const h = withTrades(
      trade("a1", "account-1", 10_000),
      trade("a2", "account-1", -3_000),
      trade("b1", "account-2", 999_999),
    );

    const one = available(await h.trades.accountPerformanceTotals("owner", "account-1"));
    assert.equal(one.trades, 2);
    assert.equal(one.netPnlMinor, 7_000, "account-2's profit is not in it");

    const two = available(await h.trades.accountPerformanceTotals("owner", "account-2"));
    assert.equal(two.trades, 1);
    assert.equal(two.netPnlMinor, 999_999);

    // Every aggregation carried the accountId equality.
    for (const issued of h.aggregates) {
      assert.ok(
        issued.filters.some(([field, op]) => field === "accountId" && op === "=="),
        JSON.stringify(issued.filters),
      );
    }
  });

  it("never leaves the uid it was given", async () => {
    const h = withTrades(trade("a1", "account-1", 10_000));
    h.put("users/stranger/trades/x1", { accountId: "account-1", netPnlMinor: 500_000 });

    const mine = available(await h.trades.accountPerformanceTotals("owner", "account-1"));
    assert.equal(mine.netPnlMinor, 10_000, "the stranger's trade is not at my path");

    for (const issued of h.aggregates) {
      assert.match(issued.path, /^users\/owner\/trades$/);
    }
  });

  it("is empty for an account with nothing in it", async () => {
    const h = withTrades(trade("a1", "account-1", 10_000));
    const empty = available(await h.trades.accountPerformanceTotals("owner", "account-2"));

    assert.equal(empty.trades, 0);
    assert.equal(empty.netPnlMinor, 0);
    assert.deepEqual(plain(empty.outcomes), {
      status: "available",
      winning: 0,
      losing: 0,
    });
    assert.equal(h.queries.length, 0, "the authoritative zero count needs no outcome queries");
  });

  it("keeps a known-empty account truthful even if outcome queries would fail", async () => {
    const h = withTrades();
    h.failOutcomeCounts();

    const empty = available(await h.trades.accountPerformanceTotals("owner", "account-1"));

    assert.deepEqual(plain(empty), plain(performance.NO_TRADES));
    assert.equal(h.queries.length, 0);
  });
});

describe("what the totals do after the trades move", () => {
  /*
   * Nothing is stored, so nothing can fall behind. These are the mutations a persisted
   * summary would have had to maintain; here they are simply the next query's answer.
   */
  it("follows a trade being added, edited, refiled and deleted", async () => {
    const h = withTrades(trade("t1", "account-1", 10_000));
    const totals = async () => available(
      await h.trades.accountPerformanceTotals("owner", "account-1"),
    );

    assert.equal((await totals()).netPnlMinor, 10_000);

    h.put(...(trade("t2", "account-1", 5_000) as unknown as [string, Record<string, unknown>]));
    assert.equal((await totals()).netPnlMinor, 15_000, "added");

    h.put(`${TRADES}/t2`, { accountId: "account-1", netPnlMinor: -5_000, currency: "CAD" });
    assert.equal((await totals()).netPnlMinor, 5_000, "edited");

    h.put(`${TRADES}/t2`, { accountId: "account-2", netPnlMinor: -5_000, currency: "CAD" });
    assert.equal((await totals()).netPnlMinor, 10_000, "refiled to another account");

    h.put(`${TRADES}/t1`);
    assert.equal((await totals()).netPnlMinor, 0, "deleted");
    assert.equal((await totals()).trades, 0);
  });
});

describe("when the outcome counts cannot be read", () => {
  /*
   * The combined totals and outcome ranges use the same composite index in production.
   * This separately exercises the partial-failure contract: if the core query succeeds
   * but either outcome count fails, only Win Rate becomes unavailable.
   */
  it("still returns the balance figures", async () => {
    const h = withTrades(trade("t1", "account-1", 10_000), trade("t2", "account-1", -1_000));

    h.failOutcomeCounts();

    const totals = available(await h.trades.accountPerformanceTotals("owner", "account-1"));

    assert.equal(totals.trades, 2, "still counted");
    assert.equal(totals.netPnlMinor, 9_000, "still summed");
    assert.deepEqual(
      plain(totals.outcomes),
      { status: "unavailable" },
      "and honest about what it could not read",
    );
  });

  it("does not fabricate zeroes when the initial count/sum aggregate fails", async () => {
    const h = withTrades(trade("t1", "account-1", 10_000));
    h.failInitialAggregate();

    const totals = await h.trades.accountPerformanceTotals("owner", "account-1");

    assert.deepEqual(plain(totals), { status: "unavailable" });
    assert.equal(h.queries.length, 0, "outcome counts are not attempted without core totals");
    assert.match(h.errors[0], /account performance totals unavailable/);
  });
});

/*
 * The accounts list wants a balance and a trade count per account and leaves the win
 * rate to the account's own page — so it must not pay for counts it will not draw, and
 * it must not grow a second idea of what an account is worth.
 */
describe("totals for a list of accounts", () => {
  it("answers for each account independently", async () => {
    const h = withTrades(
      trade("a1", "account-1", 10_000),
      trade("a2", "account-1", -3_000),
      trade("b1", "account-2", 250),
    );

    const totals = await h.trades.accountTotalsFor("owner", ["account-1", "account-2", "account-3"]);

    /** Narrowed rather than asserted past: "unavailable" carries no figures at all. */
    const figures = (accountId: string) => {
      const result = totals.get(accountId);
      assert.ok(result, accountId);
      assert.equal(result.status, "available", accountId);
      assert.ok(result.status === "available");
      return { net: result.netPnlMinor, trades: result.trades };
    };

    assert.deepEqual(figures("account-1"), { net: 7_000, trades: 2 });
    assert.deepEqual(figures("account-2"), { net: 250, trades: 1 });
    // An account with nothing in it is a real answer, not a missing one.
    assert.deepEqual(figures("account-3"), { net: 0, trades: 0 });
  });

  it("asks one query per account, not three", async () => {
    const h = withTrades(
      trade("a1", "account-1", 10_000),
      trade("b1", "account-2", 250),
      trade("c1", "account-3", -80),
    );

    await h.trades.accountTotalsFor("owner", ["account-1", "account-2", "account-3"]);

    // Three sum-and-count aggregations, and no winner/loser counts at all.
    assert.equal(h.aggregates.length, 3);
    assert.equal(
      h.queries.some((q) => q.filters.some(([field]) => field === "netPnlMinor")),
      false,
      "the list must not pay for outcome counts it does not draw",
    );
  });

  it("reports outcomes as unavailable, since it did not ask", async () => {
    const h = withTrades(trade("a1", "account-1", 10_000));
    const totals = await h.trades.accountTotalsFor("owner", ["account-1"]);

    const one = totals.get("account-1");
    assert.equal(one?.status, "available", "the figures it did ask for are there");
    assert.equal(one?.status === "available" && one.outcomes.status, "unavailable");
  });

  it("scopes every query to its own account, beneath this uid", async () => {
    const h = withTrades(trade("a1", "account-1", 10_000));
    h.put("users/stranger/trades/x1", { accountId: "account-1", netPnlMinor: 500_000 });

    await h.trades.accountTotalsFor("owner", ["account-1", "account-2"]);

    for (const issued of h.aggregates) {
      assert.match(issued.path, /^users\/owner\/trades$/);
      assert.ok(issued.filters.some(([field, op]) => field === "accountId" && op === "=="));
    }
  });

  it("is empty for an empty list", async () => {
    const h = withTrades(trade("a1", "account-1", 10_000));
    const totals = await h.trades.accountTotalsFor("owner", []);
    assert.equal(totals.size, 0);
    assert.equal(h.aggregates.length, 0, "and costs nothing");
  });
});
