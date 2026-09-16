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
import * as accountDays from "../lib/trading/account-days.ts";
import * as insights from "../lib/trading/insights.ts";
import * as review from "../lib/trading/review.ts";
import * as development from "../lib/trading/development.ts";
import * as externalIds from "../lib/trading/external-ids.ts";
import * as evaluationRules from "../lib/trading/evaluation-rules.ts";
import * as timezone from "../lib/trading/timezone.ts";

/*
 * Phase 4A — the evidence Insights are built from, through the real repository with only
 * the Admin SDK boundary replaced. No credentials and no live database.
 *
 * Four claims are under test. Evidence never leaves the account or the uid it was asked
 * for. The read is bounded by a ceiling no caller can raise. A computed answer is reused
 * only while both mutation domains stand still, proved by counting the reads rather than
 * by comparing key strings. And a review edit never rewrites what the trader was asked.
 */

const account: accounts.TradingAccount = {
  id: "account-1", name: "Cash", category: "cash", capitalKind: "cash",
  markets: ["stocks"], currency: "CAD", status: "active", broker: null,
  startingBalanceMinor: null, propFirm: null, accountSizeMinor: null, phase: null,
  lineageId: "account-1", sourceAccountId: null, timezone: "UTC", dayBoundaryMinutes: 0,
  dayRollupGeneration: "initial-v1",
  rules: null, externalIds: [], createdAt: "2026-01-02T10:00:00Z", updatedAt: "2026-01-02T10:00:00Z",
};


/** One closed short, flat the same day, so its trading day is unambiguous. */
const input: trades.TradeInput = {
  accountId: account.id,
  market: "stocks",
  symbol: "ABC",
  instrument: { market: "stocks", settlementCurrency: "CAD" },
  executions: [
    { sequence: 0, side: "sell", quantity: "1", price: "11", at: "2026-01-02T11:00:00Z", feeMinor: 0, externalId: null, fingerprint: null },
    { sequence: 1, side: "buy", quantity: "1", price: "10", at: "2026-01-02T12:00:00Z", feeMinor: 0, externalId: null, fingerprint: null },
  ],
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
  /* order and limit are honoured: "the most recent N trades" is behaviour worth testing. */
  function ref(
    path: string,
    filters: unknown[][] = [],
    isCount = false,
    order: { field: string; direction: string } | null = null,
    take: number | null = null,
  ) {
    return {
      path, filters, isCount, order, take,
      id: path.split("/").at(-1)!,
      collection: (name: string) => ref(path + "/" + name),
      doc: (id = "new-" + ++generated) => ref(path + "/" + id),
      where: (...filter: unknown[]) => ref(path, [...filters, filter], isCount, order, take),
      orderBy: (field: string, direction = "asc") =>
        ref(path, filters, isCount, { field, direction }, take),
      limit: (n: number) => ref(path, filters, isCount, order, n),
      listCollections: async () => [],
      count: () => ref(path, filters, true, order, take),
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

        if (order) {
          const read = (row: readonly [string, Record<string, unknown>]) =>
            String(row[1][order.field] ?? "");
          matches.sort((a, b) =>
            order.direction === "desc" ? read(b).localeCompare(read(a)) : read(a).localeCompare(read(b)),
          );
        }
        const limited = take === null ? matches : matches.slice(0, take);

        return {
          ...snapshot(path, store.get(path)),
          empty: limited.length === 0,
          size: limited.length,
          docs: limited.map(([key, data]) => snapshot(key, data)),
        };
      },
    };
  }
  type Ref = ReturnType<typeof ref>;

  const db = {
    collection: (name: string) => ref(name),
    /* One batched get. A missing document comes back non-existent, as Firestore's does. */
    getAll: async (...refs: Ref[]) =>
      refs.map((target) => {
        reads.push(target.path);
        const data = store.get(target.path);
        return {
          id: target.path.split("/").at(-1)!,
          exists: data !== undefined,
          data: () => (data === undefined ? undefined : structuredClone(data)),
        };
      }),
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
          /* set(ref, data, { merge: true }) merges into whatever is there and creates it if it
             * is not — which is how a token is written onto an account without replacing it. */
            set: (
              target: Ref,
              data: Record<string, unknown>,
              options?: { merge?: boolean },
            ) =>
              pending.push({
                kind: options?.merge ? "merge" : "set",
                ref: target,
                data,
              }),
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
            : mutation.kind === "update" || mutation.kind === "merge"
              ? { ...store.get(path), ...mutation.data }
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
    "@/lib/trading/account-days": accountDays,
    "@/lib/trading/insights": insights,
    "@/lib/trading/development": development,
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
        "@/lib/firestore/development",
        "@/lib/firestore/account-days",
        "@/lib/firestore/insights",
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
    days: load("@/lib/firestore/account-days") as typeof import("../lib/firestore/account-days.ts"),
    insights: load("@/lib/firestore/insights") as typeof import("../lib/firestore/insights.ts"),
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

const REVIEWS = "users/owner/reviews";
const ACCOUNT = "users/owner/accounts/account-1";

function seed(h: ReturnType<typeof harness>, id: string, over: Record<string, unknown> = {}) {
  h.put(`${TRADES}/${id}`, {
    accountId: "account-1", currency: "CAD", netPnlMinor: 10_000,
    tradingDay: "2026-01-02", setup: null, ...over,
  });
}

function seedReview(h: ReturnType<typeof harness>, id: string, over: Record<string, unknown> = {}) {
  h.put(`${REVIEWS}/${id}`, {
    adherence: "yes", execution: "clean", factors: [],
    revision: 1, createdAt: "2026-01-03T00:00:00Z", updatedAt: "2026-01-03T00:00:00Z", ...over,
  });
}

describe("the evidence one account's Insights are built from", () => {
  it("reads only this account's trades, and only their reviews", async () => {
    const h = harness();
    seed(h, "mine-1");
    seed(h, "mine-2", { netPnlMinor: -4_000 });
    seed(h, "theirs", { accountId: "account-2", netPnlMinor: 999_999 });
    seedReview(h, "mine-1");
    seedReview(h, "theirs");

    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    assert.equal(facts.quality.trades, 2, "the other account's trade is not here");
    assert.equal(facts.quality.reviewed, 1);
    assert.equal(facts.quality.coverage.value, 0.5);
    assert.equal(
      h.reads.some((path) => path === `${REVIEWS}/theirs`),
      false,
      "a review outside the window is never fetched",
    );
  });

  it("never leaves the uid it was given", async () => {
    const h = harness();
    seed(h, "mine-1");
    h.put("users/stranger/trades/x1", {
      accountId: "account-1", currency: "CAD", netPnlMinor: 500_000,
      tradingDay: "2026-01-02", setup: null,
    });

    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(facts.quality.trades, 1);
    for (const path of h.reads) assert.match(path, /^users\/owner\//);
  });

  it("honours the cap and says the window was truncated", async () => {
    const h = harness();
    for (let n = 0; n < 5; n += 1) seed(h, `t${n}`);

    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1", maxTrades: 3 });

    assert.equal(facts.window.tradesRead, 3);
    assert.equal(facts.window.tradesTotal, 5);
    assert.equal(facts.window.truncated, true);
  });

  it("is not truncated when it read the account", async () => {
    const h = harness();
    seed(h, "t1");
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(facts.window.truncated, false);
  });

  it("is an honest empty answer for an account with nothing in it", async () => {
    const h = harness();
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(facts.quality.reviewed, 0);
    assert.equal(facts.quality.coverage.value, null);
    assert.deepEqual([...facts.setups], []);
  });

  /* The whole point of reviewedSetup, end to end through the reader. */
  it("attributes a reassigned trade's answer to the setup it was reviewed against", async () => {
    const h = harness();
    seed(h, "t1", {
      setup: { setupId: "setup-b", revision: 1, associatedAt: "2026-06-01T00:00:00Z" },
    });
    seedReview(h, "t1", { reviewedSetup: { setupId: "setup-a", revision: 3 } });

    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    assert.deepEqual([...facts.setups].map((s) => s.setupId), ["setup-a"]);
    assert.equal(facts.quality.adherenceRate.value, 1, "and still counts overall");
  });

  it("attributes nothing when provenance cannot be established", async () => {
    const h = harness();
    // Reviewed before the setup was attached, and no reviewedSetup recorded.
    seed(h, "t1", {
      setup: { setupId: "setup-b", revision: 1, associatedAt: "2026-06-01T00:00:00Z" },
    });
    seedReview(h, "t1", { updatedAt: "2026-01-03T00:00:00Z" });

    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.deepEqual([...facts.setups], []);
    assert.equal(facts.quality.reviewed, 1);
  });

  it("treats a malformed review as an unreviewed trade rather than guessing", async () => {
    const h = harness();
    seed(h, "t1");
    seedReview(h, "t1", { adherence: "maybe" });

    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(facts.quality.reviewed, 0);
    assert.equal(facts.quality.trades, 1);
  });
});

describe("when cached Insights stop being valid", () => {
  const key = (h: ReturnType<typeof harness>) => h.insights.insightsCacheKey("owner", "account-1");

  it("is stable while nothing changes", async () => {
    const h = harness();
    assert.equal(await key(h), await key(h));
  });

  it("changes when a trade is written", async () => {
    const h = harness();
    const before = await key(h);
    await h.trades.createTrade("owner", input);
    assert.notEqual(await key(h), before);
  });

  /*
   * The behaviour the five-minute cache was rejected for: review a trade, open Insights,
   * see the answer you just gave.
   */
  it("changes when a review is written", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    const afterTrade = await key(h);

    await h.reviews.saveReview(
      "owner", id,
      { adherence: "yes", execution: "clean", factors: [], wentWell: null, differently: null, mindset: null },
      null,
    );

    assert.notEqual(await key(h), afterTrade);
  });

  it("changes again when that review is edited", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    const draft = { adherence: "yes" as const, execution: "clean" as const, factors: [], wentWell: null, differently: null, mindset: null };
    await h.reviews.saveReview("owner", id, draft, null);
    const afterFirst = await key(h);

    await h.reviews.saveReview("owner", id, { ...draft, execution: "poor" }, 1);
    assert.notEqual(await key(h), afterFirst);
  });

  it("invalidates both accounts when a trade is refiled", async () => {
    const h = harness();
    h.put("users/owner/accounts/account-2", { ...h.store.get(ACCOUNT)!, id: "account-2" });

    const id = await h.trades.createTrade("owner", input);
    const beforeOne = await h.insights.insightsCacheKey("owner", "account-1");
    const beforeTwo = await h.insights.insightsCacheKey("owner", "account-2");

    const trade = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, { ...input, accountId: "account-2" }, trade.revision);

    assert.notEqual(await h.insights.insightsCacheKey("owner", "account-1"), beforeOne);
    assert.notEqual(await h.insights.insightsCacheKey("owner", "account-2"), beforeTwo);
  });

  it("is valid for an account written before either token existed", async () => {
    const h = harness();
    const bare = { ...h.store.get(ACCOUNT)! };
    delete bare.tradeMutationToken;
    delete bare.reviewMutationToken;
    h.put(ACCOUNT, bare);

    const legacy = await key(h);
    assert.match(legacy, /"none","none"/, "a sentinel no UUID can collide with");
    assert.equal(await key(h), legacy, "and stable, so it caches rather than always missing");
  });

  it("writes the review token without disturbing the account", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    const before = { ...h.store.get(ACCOUNT)! };

    await h.reviews.saveReview(
      "owner", id,
      { adherence: "yes", execution: "clean", factors: [], wentWell: null, differently: null, mindset: null },
      null,
    );

    const after = h.store.get(ACCOUNT)!;
    assert.equal(after.name, before.name, "a merge, not a replacement");
    assert.equal(after.currency, before.currency);
    assert.equal(typeof after.reviewMutationToken, "string");
  });

  it("records what the answer was about, from the trade rather than the caller", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });

    await h.reviews.saveReview(
      "owner", id,
      { adherence: "yes", execution: "clean", factors: [], wentWell: null, differently: null, mindset: null },
      null,
    );

    assert.deepEqual(h.store.get(`${REVIEWS}/${id}`)!.reviewedSetup, { setupId: "setup-1", revision: 3 });
  });

  it("records a plan answer as null, not as absent", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);

    await h.reviews.saveReview(
      "owner", id,
      { adherence: "yes", execution: "clean", factors: [], wentWell: null, differently: null, mindset: null },
      null,
    );

    const stored = h.store.get(`${REVIEWS}/${id}`)!;
    assert.equal("reviewedSetup" in stored, true);
    assert.equal(stored.reviewedSetup, null);
  });
});

/*
 * ─── The one thing a review edit may never do ──────────────────────────────────────
 *
 * reviewedSetup records what the trader was actually asked about. A later edit rewrites
 * what they say about their execution; it does not re-ask which setup the question was
 * about, and it must not answer that on their behalf with whatever the trade names today.
 *
 * Recomputing it on every save would quietly reassign an answer about Setup A to Setup B
 * the next time a typo was fixed in the notes — destroying the only record of what the
 * question was, which is the entire reason the field exists.
 */
describe("what a review edit must leave alone", () => {
  const draft = {
    adherence: "yes" as const, execution: "clean" as const, factors: [],
    wentWell: null, differently: null, mindset: null,
  };

  /** Creates a trade and its first review, then hands back the trade id. */
  async function reviewed(h: ReturnType<typeof harness>, over: Partial<trades.TradeInput> = {}) {
    const id = await h.trades.createTrade("owner", { ...input, ...over });
    await h.reviews.saveReview("owner", id, draft, null);
    return id;
  }

  /** Rewrites the trade's setup link behind the review's back, as a refile does. */
  function refileSetup(h: ReturnType<typeof harness>, id: string, setup: unknown) {
    h.put(`${TRADES}/${id}`, { ...h.store.get(`${TRADES}/${id}`)!, setup });
  }

  it("keeps the original setup when the trade is reassigned to another one", async () => {
    const h = harness();
    const id = await reviewed(h, { setupId: "setup-1" });
    assert.deepEqual(h.store.get(`${REVIEWS}/${id}`)!.reviewedSetup, { setupId: "setup-1", revision: 3 });

    refileSetup(h, id, { setupId: "setup-b", revision: 1, associatedAt: "2026-06-01T00:00:00Z" });
    await h.reviews.saveReview("owner", id, { ...draft, execution: "poor" }, 1);

    assert.deepEqual(
      h.store.get(`${REVIEWS}/${id}`)!.reviewedSetup,
      { setupId: "setup-1", revision: 3 },
      "the answer was about setup-1 and still is",
    );
    assert.equal(h.store.get(`${REVIEWS}/${id}`)!.execution, "poor", "the edit itself landed");
  });

  it("keeps the original setup when the trade's setup is removed entirely", async () => {
    const h = harness();
    const id = await reviewed(h, { setupId: "setup-1" });

    refileSetup(h, id, null);
    await h.reviews.saveReview("owner", id, { ...draft, adherence: "no" }, 1);

    assert.deepEqual(h.store.get(`${REVIEWS}/${id}`)!.reviewedSetup, { setupId: "setup-1", revision: 3 });
  });

  it("keeps the recorded plan answer when a setup is attached afterwards", async () => {
    const h = harness();
    const id = await reviewed(h);
    assert.equal(h.store.get(`${REVIEWS}/${id}`)!.reviewedSetup, null);

    refileSetup(h, id, { setupId: "setup-1", revision: 3, associatedAt: "2026-06-01T00:00:00Z" });
    await h.reviews.saveReview("owner", id, { ...draft, adherence: "partly" }, 1);

    assert.equal(
      h.store.get(`${REVIEWS}/${id}`)!.reviewedSetup,
      null,
      "they answered about their own plan, not about setup-1",
    );
  });

  it("keeps the same setup across many edits, not just the first", async () => {
    const h = harness();
    const id = await reviewed(h, { setupId: "setup-1" });

    refileSetup(h, id, { setupId: "setup-b", revision: 9, associatedAt: "2026-06-01T00:00:00Z" });
    for (let revision = 1; revision <= 4; revision += 1) {
      await h.reviews.saveReview("owner", id, { ...draft, mindset: `pass ${revision}` }, revision);
    }

    assert.deepEqual(h.store.get(`${REVIEWS}/${id}`)!.reviewedSetup, { setupId: "setup-1", revision: 3 });
  });

  /* Absent is missing history. An edit must not convert it into a recorded plan answer. */
  it("leaves a review written before the field existed without one", async () => {
    const h = harness();
    const id = await reviewed(h, { setupId: "setup-1" });

    const bare = { ...h.store.get(`${REVIEWS}/${id}`)! };
    delete bare.reviewedSetup;
    h.put(`${REVIEWS}/${id}`, bare);
    assert.equal("reviewedSetup" in h.store.get(`${REVIEWS}/${id}`)!, false);

    await h.reviews.saveReview("owner", id, { ...draft, execution: "okay" }, 1);

    assert.equal(
      "reviewedSetup" in h.store.get(`${REVIEWS}/${id}`)!,
      false,
      "unknown provenance stays unknown",
    );
  });

  /*
   * A present-but-unparseable value is refused outright here, exactly as a malformed
   * adherence is. This boundary hands a trader back their own record; reinterpreting a
   * value it cannot read would return a history that was never written.
   */
  it("refuses to read or rewrite a reviewedSetup it cannot parse", async () => {
    const h = harness();
    const id = await reviewed(h, { setupId: "setup-1" });
    h.put(`${REVIEWS}/${id}`, { ...h.store.get(`${REVIEWS}/${id}`)!, reviewedSetup: { setupId: 7 } });

    await assert.rejects(() => h.reviews.getReview("owner", id), /reviewedSetup/);
    await assert.rejects(
      () => h.reviews.saveReview("owner", id, draft, 1),
      /reviewedSetup/,
      "and will not overwrite it with today's setup either",
    );
  });
});

/*
 * ─── Invalidation across a refile ──────────────────────────────────────────────────
 *
 * The review holds no account of its own. Which account its evidence belongs to is
 * whatever the trade says at the moment of the write.
 */
describe("a review edited after its trade moved account", () => {
  it("invalidates the account the trade is in now, not the one it left", async () => {
    const h = harness();
    h.put("users/owner/accounts/account-2", { ...h.store.get(ACCOUNT)!, id: "account-2" });

    const id = await h.trades.createTrade("owner", input);
    const draft = {
      adherence: "yes" as const, execution: "clean" as const, factors: [],
      wentWell: null, differently: null, mindset: null,
    };
    await h.reviews.saveReview("owner", id, draft, null);

    const trade = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, { ...input, accountId: "account-2" }, trade.revision);

    const oneAfterRefile = await h.insights.insightsCacheKey("owner", "account-1");
    const twoAfterRefile = await h.insights.insightsCacheKey("owner", "account-2");

    await h.reviews.saveReview("owner", id, { ...draft, execution: "poor" }, 1);

    assert.notEqual(
      await h.insights.insightsCacheKey("owner", "account-2"),
      twoAfterRefile,
      "the account the evidence is in now",
    );
    assert.equal(
      await h.insights.insightsCacheKey("owner", "account-1"),
      oneAfterRefile,
      "and not the one it left, which the refile already invalidated",
    );
  });

  /*
   * A merge-set creates the document when it is missing. Touching an id no account
   * answers to would leave a thing in the accounts collection holding nothing but a
   * cache token — a half-account every reader of that collection must then defend
   * against.
   */
  it("never conjures an account out of a trade pointing at nothing", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    h.put(`${TRADES}/${id}`, { ...h.store.get(`${TRADES}/${id}`)!, accountId: "account-gone" });

    await h.reviews.saveReview(
      "owner", id,
      { adherence: "yes", execution: "clean", factors: [], wentWell: null, differently: null, mindset: null },
      null,
    );

    assert.equal(h.store.has("users/owner/accounts/account-gone"), false, "no partial account");
    assert.equal(typeof h.store.get(`${REVIEWS}/${id}`), "object", "and the reflection still saved");
  });

  it("still invalidates an account that predates the token", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    const bare = { ...h.store.get(ACCOUNT)! };
    delete bare.reviewMutationToken;
    h.put(ACCOUNT, bare);

    await h.reviews.saveReview(
      "owner", id,
      { adherence: "yes", execution: "clean", factors: [], wentWell: null, differently: null, mindset: null },
      null,
    );

    assert.equal(typeof h.store.get(ACCOUNT)!.reviewMutationToken, "string");
    assert.equal(h.store.get(ACCOUNT)!.name, "Cash", "merged, not replaced");
  });
});

/*
 * ─── That the cache actually runs ──────────────────────────────────────────────────
 *
 * Asserting two key strings differ proves nothing about whether anything was reused. What
 * follows counts the reads the repository issues, so a hit is visible as evidence that
 * was not fetched again and a miss as evidence that was.
 *
 * A hit is not free: the account document still has to be read, because that is where
 * both mutation tokens live and the lookup and the invalidation check are the same read.
 * What a hit avoids is the page of trades, the batched get of their reviews, and the
 * count — which is the part that grows with a trader's history.
 */
describe("the Insights cache", () => {
  const draft = {
    adherence: "yes" as const, execution: "clean" as const, factors: [],
    wentWell: null, differently: null, mindset: null,
  };

  /** Reads of anything other than the account document the key is built from. */
  const evidenceReads = (h: ReturnType<typeof harness>, from: number) =>
    h.reads.slice(from).filter((path) => !path.startsWith("users/owner/accounts/"));

  function populated() {
    const h = harness();
    for (let n = 0; n < 4; n += 1) {
      seed(h, `t${n}`, { netPnlMinor: 1_000 * n });
      seedReview(h, `t${n}`);
    }
    return h;
  }

  it("reads the evidence once and reuses it while nothing changes", async () => {
    const h = populated();

    const first = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    const afterFirst = h.reads.length;
    assert.ok(evidenceReads(h, 0).length > 0, "the first call did the work");

    const second = await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    assert.deepEqual(evidenceReads(h, afterFirst), [], "and the second re-read nothing");
    assert.deepEqual(plain(second), plain(first), "same answer");
  });

  it("misses when a trade is written", async () => {
    const h = populated();
    await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    await h.trades.createTrade("owner", input);
    const afterWrite = h.reads.length;
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    assert.ok(evidenceReads(h, afterWrite).length > 0, "the evidence was read again");
    assert.equal(facts.quality.trades, 5, "and the new trade is in the answer");
  });

  it("misses when a review is written", async () => {
    const h = populated();
    seed(h, "fresh");
    const id = await h.trades.createTrade("owner", input);
    await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    await h.reviews.saveReview("owner", id, draft, null);
    const afterReview = h.reads.length;
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    assert.ok(evidenceReads(h, afterReview).length > 0);
    assert.equal(facts.quality.reviewed, 5, "the answer they just gave is in it");
  });

  it("misses when that review is edited again", async () => {
    const h = populated();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft, null);
    await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    await h.reviews.saveReview("owner", id, { ...draft, adherence: "no" }, 1);
    const afterEdit = h.reads.length;
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    assert.ok(evidenceReads(h, afterEdit).length > 0);
    assert.equal(facts.quality.adherence.no, 1, "the edit is in it");
  });

  it("does not serve one account's answer for another", async () => {
    const h = populated();
    h.put("users/owner/accounts/account-2", { ...h.store.get(ACCOUNT)!, id: "account-2" });
    seed(h, "other", { accountId: "account-2" });

    const one = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    const afterOne = h.reads.length;
    const two = await h.insights.readInsightFacts("owner", { accountId: "account-2" });

    assert.ok(evidenceReads(h, afterOne).length > 0, "a different account is a different answer");
    assert.equal(one.quality.trades, 4);
    assert.equal(two.quality.trades, 1);
  });

  it("does not serve one trader's answer to another", async () => {
    const h = populated();
    h.put("users/stranger/accounts/account-1", { ...h.store.get(ACCOUNT)! });
    h.put("users/stranger/trades/s1", {
      accountId: "account-1", currency: "CAD", netPnlMinor: 999, tradingDay: "2026-01-02", setup: null,
    });

    const mine = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    const afterMine = h.reads.length;
    const theirs = await h.insights.readInsightFacts("stranger", { accountId: "account-1" });

    assert.ok(evidenceReads(h, afterMine).length > 0, "same account id, different uid, different key");
    assert.equal(mine.quality.trades, 4);
    assert.equal(theirs.quality.trades, 1);
  });

  /* A shorter window is a different question and gets a different answer. */
  it("does not serve a full window's answer for a shorter one", async () => {
    const h = populated();
    const full = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    const afterFull = h.reads.length;
    const short = await h.insights.readInsightFacts("owner", { accountId: "account-1", maxTrades: 2 });

    assert.ok(evidenceReads(h, afterFull).length > 0);
    assert.equal(full.window.tradesRead, 4);
    assert.equal(short.window.tradesRead, 2);
  });
});

/*
 * The ceiling is what bounds a trader's Firestore bill for one page. A caller that can
 * pass a larger number has removed the bound.
 */
describe("the read ceiling, through the repository", () => {
  /** Far more trades than the cap, so the query's own limit is what decides. */
  function overflowing(count: number) {
    const h = harness();
    for (let n = 0; n < count; n += 1) {
      seed(h, `t${String(n).padStart(4, "0")}`, { tradingDay: `2026-01-${String((n % 28) + 1).padStart(2, "0")}` });
    }
    return h;
  }

  it("never reads more than the cap, whatever it is asked for", async () => {
    for (const maxTrades of [401, 5_000, Number.MAX_SAFE_INTEGER]) {
      const h = overflowing(420);
      const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1", maxTrades });
      assert.equal(facts.window.tradesRead, insights.INSIGHTS_LIMITS.maxTrades, String(maxTrades));
      assert.equal(facts.window.truncated, true, "and says so");
    }
  });

  it("reads the cap when nothing is asked for", async () => {
    const h = overflowing(420);
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(facts.window.tradesRead, 400);
  });

  it("honours a smaller window", async () => {
    const h = overflowing(20);
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1", maxTrades: 7 });
    assert.equal(facts.window.tradesRead, 7);
  });

  it("falls back to the cap rather than failing on a nonsensical window", async () => {
    for (const maxTrades of [0, -1, 1.5, Number.NaN]) {
      const h = overflowing(410);
      const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1", maxTrades });
      assert.equal(facts.window.tradesRead, 400, String(maxTrades));
    }
  });
});

/*
 * Open trades. netPnlMinor is realized P&L net of fees, and an open position contributes
 * whatever it has realized so far — Vertsai never marks to market. Status is deliberately
 * not consulted, because the account's own P&L, balance and win rate are built from the
 * same field without consulting it, and these two figures must never disagree.
 */
describe("trades that are still open", () => {
  it("counts a partially closed trade on its realized result, like the account does", async () => {
    const h = harness();
    seed(h, "closed", { status: "closed", netPnlMinor: 5_000 });
    seed(h, "open", { status: "open", netPnlMinor: -2_000 });
    seedReview(h, "closed");
    seedReview(h, "open", { adherence: "no" });

    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(facts.quality.reviewed, 2, "an open trade is evidence like any other");

    assert.equal(facts.money.state, "available");
    if (facts.money.state !== "available") throw new Error("no comparison");
    const [adherence] = facts.money.comparisons;
    assert.equal(adherence.comparison.left.netPnlMinor, 5_000);
    assert.equal(adherence.comparison.right.netPnlMinor, -2_000, "the open trade's realized loss");
    assert.equal(adherence.comparison.right.losses, 1);

    const totals = available(await h.trades.accountPerformanceTotals("owner", "account-1"));
    assert.equal(
      totals.netPnlMinor,
      adherence.comparison.left.netPnlMinor + adherence.comparison.right.netPnlMinor,
      "and Insights agrees with the account page to the cent",
    );
  });

  it("gives an open trade with nothing realized no win and no loss", async () => {
    const h = harness();
    seed(h, "open", { status: "open", netPnlMinor: 0 });
    seedReview(h, "open");

    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(facts.money.state, "available");
    if (facts.money.state !== "available") throw new Error("no comparison");
    const { left } = facts.money.comparisons[0].comparison;
    assert.equal(left.n, 1);
    assert.equal(left.wins, 0);
    assert.equal(left.losses, 0);
  });
});

/*
 * ─── What the first review records about the setup ─────────────────────────────────
 *
 * Three states, and the third is not the first. "This was reviewed with no setup" is a
 * specific claim about what the trader was asked; deriving it from a link Vertsai could
 * not parse would be inventing the history rather than recording that it is missing.
 */
describe("provenance captured when a review is first written", () => {
  const draft = {
    adherence: "yes" as const, execution: "clean" as const, factors: [],
    wentWell: null, differently: null, mindset: null,
  };

  async function reviewTradeWithSetup(setup: unknown) {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    h.put(`${TRADES}/${id}`, { ...h.store.get(`${TRADES}/${id}`)!, setup });
    await h.reviews.saveReview("owner", id, draft, null);
    return h.store.get(`${REVIEWS}/${id}`)!;
  }

  it("records a valid setup and revision", async () => {
    const stored = await reviewTradeWithSetup({
      setupId: "setup-1", revision: 3, associatedAt: "2026-01-02T09:00:00Z",
    });
    assert.deepEqual(stored.reviewedSetup, { setupId: "setup-1", revision: 3 });
  });

  it("records an explicit absence of a setup as null", async () => {
    for (const setup of [null, undefined]) {
      const stored = await reviewTradeWithSetup(setup);
      assert.equal("reviewedSetup" in stored, true, String(setup));
      assert.equal(stored.reviewedSetup, null, "they were asked about their own plan");
    }
  });

  /* The blocker: a malformed link must not be persisted as "there was no setup". */
  const malformed = [
    ["revision zero", { setupId: "setup-1", revision: 0, associatedAt: "2026-01-02T09:00:00Z" }],
    ["a negative revision", { setupId: "setup-1", revision: -2, associatedAt: "2026-01-02T09:00:00Z" }],
    ["a fractional revision", { setupId: "setup-1", revision: 2.5, associatedAt: "2026-01-02T09:00:00Z" }],
    ["a missing revision", { setupId: "setup-1", associatedAt: "2026-01-02T09:00:00Z" }],
    ["a revision of the wrong type", { setupId: "setup-1", revision: "3" }],
    ["an empty setup id", { setupId: "", revision: 3 }],
    ["an unsafe setup id", { setupId: "setups/setup-1", revision: 3 }],
    ["a whitespace setup id", { setupId: " ", revision: 3 }],
    ["a shape that is not a link", { notASetup: true }],
    ["a string", "setup-1"],
    ["a number", 7],
  ] as const;

  for (const [description, setup] of malformed) {
    it(`records provenance as unknown rather than claiming no setup — ${description}`, async () => {
      const stored = await reviewTradeWithSetup(setup);
      assert.equal(stored.reviewedSetup, "unknown", "written down, not left out");
      assert.notEqual(stored.reviewedSetup, null, "null would be a claim they never made");
      assert.equal(stored.adherence, "yes", "and the reflection still saved");
    });
  }

  /*
   * Recorded rather than omitted for one reason: absence is what a review written before
   * any of this looks like, and those are the only reviews the inference path may act on.
   * Leaving the field off would put this review in that category and let a later repair
   * of the trade hand it a setup.
   */
  it("is distinguishable from a review that predates provenance entirely", async () => {
    const stored = await reviewTradeWithSetup({ setupId: "setup-1", revision: 0 });
    assert.equal("reviewedSetup" in stored, true);
  });

  /* An invalid revision on a stored review is never attributed, end to end. */
  it("attributes nothing to a setup at a revision that never existed", async () => {
    const h = harness();
    seed(h, "t1", { setup: { setupId: "setup-a", revision: 1, associatedAt: "2026-01-01T00:00:00Z" } });
    seedReview(h, "t1", { reviewedSetup: { setupId: "setup-a", revision: 0 } });

    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    assert.deepEqual([...facts.setups], [], "not setup-a, and not revision 1 either");
    assert.equal(facts.quality.reviewed, 1, "the answer still counts overall");
  });

  it("refuses to infer from a trade link that could never have existed", async () => {
    const h = harness();
    seed(h, "t1", { setup: { setupId: "setup-a", revision: 0, associatedAt: "2026-01-01T00:00:00Z" } });
    seedReview(h, "t1");

    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.deepEqual([...facts.setups], []);
  });
});

/*
 * ─── Evidence that is present and unreadable ───────────────────────────────────────
 *
 * Corruption in one answer is not a reason to discard the others, and never a reason to
 * present the result as though the evidence simply did not exist.
 */
describe("persisted evidence that cannot be read", () => {
  const moneyReason = (facts: { money: { state: string; reason?: string } }) =>
    facts.money.state === "unavailable" ? facts.money.reason : "available";

  for (const [description, over] of [
    ["a net result that is not a safe integer", { netPnlMinor: 2 ** 53 }],
    ["a net result that is not a number", { netPnlMinor: "1000" }],
    ["a missing net result", { netPnlMinor: undefined }],
    ["a currency that is not a currency", { currency: "dollars" }],
    ["a currency that is not a string", { currency: 840 }],
  ] as const) {
    it(`refuses the money by name rather than pretending there is none — ${description}`, async () => {
      const h = harness();
      seed(h, "sound", { netPnlMinor: 5_000 });
      seedReview(h, "sound");
      seed(h, "corrupt", over as Record<string, unknown>);
      seedReview(h, "corrupt");

      const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });

      assert.equal(moneyReason(facts), "unreadable-evidence");
      assert.equal(facts.quality.reviewed, 2, "both reviews are still evidence about the trader");
      assert.equal(facts.quality.adherenceRate.value, 1);
    });
  }

  it("tells that apart from an account with no reviews at all", async () => {
    const h = harness();
    seed(h, "t1");
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(moneyReason(facts), "no-reviews", "nothing to compare is not corruption");
  });

  it("still answers when every stored figure is sound", async () => {
    const h = harness();
    seed(h, "t1", { netPnlMinor: 5_000 });
    seedReview(h, "t1");
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(moneyReason(facts), "available");
  });
});

/*
 * ─── A factor answer that contradicts itself ───────────────────────────────────────
 *
 * "None" means nothing else affected the trade, so it cannot sit beside something that
 * did. validateReviewInput() rejects it when a trader submits it; the same answer found
 * in storage is a data fault, and reading half of it would be choosing on their behalf.
 */
describe("behavioural factors found in storage", () => {
  async function factorsOf(stored: unknown) {
    const h = harness();
    seed(h, "t1");
    seedReview(h, "t1", { factors: stored });
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    return facts.quality;
  }

  it("counts a lone 'none' as the answer it is", async () => {
    const quality = await factorsOf(["none"]);
    assert.equal(quality.factors.none, 1);
    assert.equal(quality.factorsRead, 1);
    assert.deepEqual(insights.namedFactors(quality), [], "'none' is not a named factor");
  });

  it("counts a single named factor", async () => {
    const quality = await factorsOf(["hesitation"]);
    assert.equal(quality.factors.hesitation, 1);
    assert.equal(quality.factorsRead, 1);
  });

  it("counts several named factors together", async () => {
    const quality = await factorsOf(["hesitation", "fomo", "late-exit"]);
    assert.equal(quality.factorsRead, 1);
    assert.deepEqual(
      insights.namedFactors(quality).map((entry) => entry.factor).sort(),
      ["fomo", "hesitation", "late-exit"],
    );
  });

  it("refuses 'none' alongside a named factor entirely", async () => {
    const quality = await factorsOf(["none", "hesitation"]);

    assert.equal(quality.factors.none, 0, "neither half is taken");
    assert.equal(quality.factors.hesitation, 0);
    assert.equal(quality.factorsRead, 0, "and the denominator says so");
    assert.equal(quality.reviewed, 1, "while adherence and execution still count");
    assert.equal(quality.adherenceRate.value, 1);
  });

  it("refuses it whichever way round it is stored", async () => {
    assert.equal((await factorsOf(["hesitation", "none"])).factorsRead, 0);
    assert.equal((await factorsOf(["none", "none", "fomo"])).factorsRead, 0);
  });

  it("refuses a repeated id rather than collapsing it", async () => {
    const quality = await factorsOf(["fomo", "fomo", "impatience"]);
    assert.equal(quality.factorsRead, 0, "no write path produces this");
    assert.equal(quality.factors.fomo, 0);
    assert.equal(quality.factors.impatience, 0);
  });

  /*
   * The should-fix: a part of an answer is not a smaller answer. Taking the half that
   * parses would present a damaged response with the confidence of an intact one.
   */
  it("refuses the whole answer when any element is unreadable", async () => {
    for (const stored of [
      ["hesitation", 123],
      ["hesitation", "not-a-factor"],
      ["fomo", null],
      ["fomo", { id: "hesitation" }],
      [123],
      ["none", 123],
    ]) {
      const quality = await factorsOf(stored);
      assert.equal(quality.factorsRead, 0, JSON.stringify(stored));
      assert.equal(quality.factors.hesitation, 0);
      assert.equal(quality.factors.fomo, 0);
      assert.equal(quality.factors.none, 0);
      assert.equal(quality.reviewed, 1, "and the review still counts elsewhere");
    }
  });

  it("reads a stored value that is not a list as no answer at all", async () => {
    for (const stored of ["hesitation", 7, null, { factor: "fomo" }]) {
      const quality = await factorsOf(stored);
      assert.equal(quality.factorsRead, 0, JSON.stringify(stored));
      assert.equal(quality.reviewed, 1);
    }
  });

  /* Absent is unanswered, not malformed. It contributes nothing and invents nothing. */
  it("treats a missing factors field as no answer, not as naming nothing", async () => {
    const h = harness();
    seed(h, "t1");
    seedReview(h, "t1");
    const bare = { ...h.store.get(`${REVIEWS}/t1`)! };
    delete bare.factors;
    h.put(`${REVIEWS}/t1`, bare);

    const { quality } = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(quality.reviewed, 1);
    assert.equal(quality.factorsRead, 0);
    assert.equal(quality.factors.none, 0, "never read as 'they named nothing'");
  });

  it("still reads an empty answer as naming nothing", async () => {
    const quality = await factorsOf([]);
    assert.equal(quality.factorsRead, 1, "an answer was given: none of them");
    assert.equal(quality.factors.none, 0);
  });

  it("keeps the denominator honest across a mix", async () => {
    const h = harness();
    for (const [id, factors] of [
      ["a", ["fomo"]], ["b", ["fomo", "hesitation"]], ["c", ["none"]], ["d", ["none", "fomo"]],
    ] as const) {
      seed(h, id);
      seedReview(h, id, { factors });
    }

    const { quality } = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(quality.reviewed, 4);
    assert.equal(quality.factorsRead, 3, "the contradictory one contributed nothing");
    assert.equal(quality.factors.none, 1, "the lone 'none' still answered");
    assert.equal(quality.factors.fomo, 2, "not three");
  });
});

/*
 * ─── One object, many callers ──────────────────────────────────────────────────────
 *
 * A hit hands back the same result every later request will receive. A caller that sorted
 * a list in place — the sort every table does — would otherwise reorder what the next
 * request sees, and a figure overwritten by one page would be read as canonical by the
 * next.
 */
describe("a cached answer a caller cannot corrupt", () => {
  it("survives a caller writing over it", async () => {
    const h = harness();
    seed(h, "t1", { netPnlMinor: 5_000 });
    seedReview(h, "t1");

    const first = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    const reviewed = first.quality.reviewed;

    for (const attempt of [
      () => { (first.quality as { reviewed: number }).reviewed = 9_999; },
      () => { (first.window as { tradesTotal: number }).tradesTotal = -1; },
      () => { (first.quality.factors as Record<string, number>).fomo = 500; },
      () => { (first as { setups: unknown[] }).setups.push({ setupId: "invented" }); },
      () => { (first as { money: unknown }).money = null; },
    ]) {
      try { attempt(); } catch { /* frozen objects throw in strict mode; either is fine */ }
    }

    const second = await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    assert.equal(second.quality.reviewed, reviewed);
    assert.equal(second.window.tradesTotal, 1);
    assert.equal(second.quality.factors.fomo, 0);
    assert.deepEqual([...second.setups], []);
    assert.notEqual(second.money, null);
  });

  it("hands back a result that is frozen all the way down", async () => {
    const h = harness();
    seed(h, "t1");
    seedReview(h, "t1");

    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });

    assert.equal(Object.isFrozen(facts), true);
    assert.equal(Object.isFrozen(facts.quality), true);
    assert.equal(Object.isFrozen(facts.quality.factors), true);
    assert.equal(Object.isFrozen(facts.window), true);
    assert.equal(Object.isFrozen(facts.setups), true);
    assert.equal(Object.isFrozen(facts.money), true);
  });

  /* Freezing must not cost the hit it protects. */
  it("is still a hit, and still invalidates", async () => {
    const h = harness();
    seed(h, "t1");
    seedReview(h, "t1");

    await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    const afterFirst = h.reads.length;
    await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.deepEqual(
      h.reads.slice(afterFirst).filter((path) => !path.startsWith("users/owner/accounts/")),
      [],
    );

    await h.trades.createTrade("owner", input);
    const afterWrite = h.reads.length;
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.ok(h.reads.slice(afterWrite).some((path) => path.startsWith(TRADES)));
    assert.equal(facts.quality.trades, 2);
  });
});

/*
 * ─── Historical uncertainty has to survive the repair ──────────────────────────────
 *
 * The sequence this exists to prevent: a trade holds a malformed setup, a trader reviews
 * it, the trade is repaired months later, and the old answer is suddenly evidence about
 * whichever setup the repair named. Repairing a trade proves what its setup is now. It
 * proves nothing about what the trader was looking at when they answered, and Vertsai
 * already knew at the time that it could not tell.
 *
 * Each of these follows one review from creation, through a change to the trade made
 * behind its back, to what Insights says about it afterwards.
 */
describe("the life of a review's provenance", () => {
  const draft = {
    adherence: "yes" as const, execution: "clean" as const, factors: [],
    wentWell: null, differently: null, mindset: null,
  };

  /** Creates a trade carrying `setup`, reviews it, and hands back the harness and id. */
  async function reviewedWith(setup: unknown) {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    h.put(`${TRADES}/${id}`, { ...h.store.get(`${TRADES}/${id}`)!, setup });
    await h.reviews.saveReview("owner", id, draft, null);
    return { h, id };
  }

  let edits = 0;

  /**
   * Rewrites the trade's link, as a repair or a reassignment does.
   *
   * The account's trade token moves with it. Every real write path bumps that token, and
   * without it here the Insights cache would answer the second read from the first — so
   * a test meaning to prove the repair changes nothing would prove only that the cache
   * was not asked.
   */
  function setTradeSetup(h: ReturnType<typeof harness>, id: string, setup: unknown) {
    h.put(`${TRADES}/${id}`, { ...h.store.get(`${TRADES}/${id}`)!, setup });
    h.put(ACCOUNT, { ...h.store.get(ACCOUNT)!, tradeMutationToken: `edit-${(edits += 1)}` });
  }

  const attributed = async (h: ReturnType<typeof harness>) =>
    (await h.insights.readInsightFacts("owner", { accountId: "account-1" })).setups.map(
      (entry) => entry.setupId,
    );

  /* An association made long before the review, so inference would fire if it could. */
  const valid = (setupId: string, revision = 3) => ({
    setupId, revision, associatedAt: "2026-01-02T09:00:00Z",
  });
  const broken = { setupId: "setup-a", revision: 0, associatedAt: "2026-01-02T09:00:00Z" };

  it("1. a repaired trade does not hand a setup to an answer given without one", async () => {
    const { h, id } = await reviewedWith(broken);
    assert.deepEqual([...(await attributed(h))], [], "unattributable when written");

    setTradeSetup(h, id, valid("setup-a"));

    assert.deepEqual(
      [...(await attributed(h))],
      [],
      "and still unattributable after the repair",
    );
    assert.equal(h.store.get(`${REVIEWS}/${id}`)!.reviewedSetup, "unknown");
  });

  it("2. nor does removing the trade's setup afterwards change anything", async () => {
    const { h, id } = await reviewedWith(broken);
    setTradeSetup(h, id, null);
    assert.deepEqual([...(await attributed(h))], []);
  });

  it("3. nor does reassigning the trade to a different setup", async () => {
    const { h, id } = await reviewedWith(broken);
    setTradeSetup(h, id, valid("setup-b", 1));
    assert.deepEqual([...(await attributed(h))], [], "not setup-b either");
  });

  it("4. a known setup stays attributable to exactly that setup", async () => {
    const { h, id } = await reviewedWith(valid("setup-a"));
    assert.deepEqual([...(await attributed(h))], ["setup-a"]);

    setTradeSetup(h, id, valid("setup-b", 1));
    assert.deepEqual([...(await attributed(h))], ["setup-a"], "the answer was about setup-a");
  });

  it("5. an explicit no-setup answer stays a recorded no-setup answer", async () => {
    const { h, id } = await reviewedWith(null);
    assert.equal(h.store.get(`${REVIEWS}/${id}`)!.reviewedSetup, null);

    setTradeSetup(h, id, valid("setup-a"));

    assert.deepEqual([...(await attributed(h))], [], "they were asked about their own plan");
    assert.equal(h.store.get(`${REVIEWS}/${id}`)!.reviewedSetup, null, "still null, not unknown");
  });

  /*
   * The one case the constrained inference still serves, and the reason it is kept: a
   * review genuinely written before any of this existed, where nobody ever looked.
   */
  it("6. a true legacy review is still inferred from, where that is safe", async () => {
    const h = harness();
    seed(h, "legacy", { setup: valid("setup-a") });
    seedReview(h, "legacy", { updatedAt: "2026-06-01T00:00:00Z" });
    const stored = { ...h.store.get(`${REVIEWS}/legacy`)! };
    delete stored.reviewedSetup;
    h.put(`${REVIEWS}/legacy`, stored);

    assert.deepEqual([...(await attributed(h))], ["setup-a"], "the link predates the review");

    // And the guard on that path is unchanged: a link made after the review is refused.
    setTradeSetup(h, "legacy", { setupId: "setup-b", revision: 1, associatedAt: "2026-12-01T00:00:00Z" });
    assert.deepEqual([...(await attributed(h))], []);
  });

  it("7. an ordinary edit preserves whichever state was established at creation", async () => {
    for (const [setup, expected] of [
      [valid("setup-a"), { setupId: "setup-a", revision: 3 }],
      [null, null],
      [broken, "unknown"],
    ] as const) {
      const { h, id } = await reviewedWith(setup);
      setTradeSetup(h, id, valid("setup-z", 7));

      for (let revision = 1; revision <= 3; revision += 1) {
        await h.reviews.saveReview("owner", id, { ...draft, mindset: `pass ${revision}` }, revision);
      }

      const stored = h.store.get(`${REVIEWS}/${id}`)!.reviewedSetup;
      assert.deepEqual(
        typeof stored === "object" && stored !== null ? { ...stored } : stored,
        expected,
        JSON.stringify(setup),
      );
    }
  });

  /* A legacy review edited today must not be reclassified as one Vertsai looked at. */
  it("7b. editing a legacy review leaves it legacy", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    await h.reviews.saveReview("owner", id, draft, null);
    const stored = { ...h.store.get(`${REVIEWS}/${id}`)! };
    delete stored.reviewedSetup;
    h.put(`${REVIEWS}/${id}`, stored);

    await h.reviews.saveReview("owner", id, { ...draft, execution: "okay" }, 1);

    assert.equal("reviewedSetup" in h.store.get(`${REVIEWS}/${id}`)!, false);
  });

  /* getReview hands back a parsed state, so no caller has to know the encoding. */
  it("returns the state parsed rather than the value it is stored as", async () => {
    for (const [setup, expected] of [
      [valid("setup-a"), "setup"],
      [null, "none"],
      [broken, "unknown"],
    ] as const) {
      const { h, id } = await reviewedWith(setup);
      const review = (await h.reviews.getReview("owner", id))!;
      assert.equal(review.setupContext.state, expected, JSON.stringify(setup));
    }
  });

  /* An unrecognised stored value is still refused, so the unsafe direction stays closed. */
  it("refuses a provenance value it does not recognise", async () => {
    const { h, id } = await reviewedWith(valid("setup-a"));
    h.put(`${REVIEWS}/${id}`, { ...h.store.get(`${REVIEWS}/${id}`)!, reviewedSetup: "maybe" });

    await assert.rejects(() => h.reviews.getReview("owner", id), /reviewedSetup/);

    seed(h, "other", { setup: valid("setup-a") });
    h.put(`${REVIEWS}/other`, { ...h.store.get(`${REVIEWS}/${id}`)! });
    const facts = await h.insights.readInsightFacts("owner", { accountId: "account-1" });
    assert.equal(facts.setups.some((entry) => entry.setupId === "setup-a"), false);
  });
});
