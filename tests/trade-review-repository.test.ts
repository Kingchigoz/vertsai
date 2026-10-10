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
import * as review from "../lib/trading/review.ts";
import * as externalIds from "../lib/trading/external-ids.ts";
import * as evaluationRules from "../lib/trading/evaluation-rules.ts";
import * as timezone from "../lib/trading/timezone.ts";
import * as financialKnowledge from "../lib/trading/financial-knowledge.ts";
import * as financialCoverage from "../lib/trading/financial-coverage.ts";
import * as financialPlan from "../lib/trading/import/financial-plan.ts";
import * as jobs from "../lib/trading/import/jobs.ts";

/*
 * Phase 3C — the trader's review, exercised through the real repositories with only the
 * Admin SDK boundary replaced. No credentials and no live database.
 *
 * What is under test is mostly what a review must NOT be able to do: reach another
 * trader's trade, reach the fills or the P&L, outlive the trade it is about, or be
 * written twice. Those are properties of paths and transactions, not of a form.
 */

const account: accounts.TradingAccount = {
  id: "account-1", name: "Cash", category: "cash", capitalKind: "cash",
  markets: ["stocks"], currency: "CAD", status: "active", broker: null,
  startingBalanceMinor: null, propFirm: null, accountSizeMinor: null, phase: null,
  lineageId: "account-1", sourceAccountId: null, timezone: "UTC", dayBoundaryMinutes: 0,
  rules: null, externalIds: [], createdAt: "2026-01-02T10:00:00Z", updatedAt: "2026-01-02T10:00:00Z",
};

const input: trades.TradeInput = {
  accountId: account.id, market: "stocks", symbol: "ABC",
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
  const errors: string[] = [];
  let beforeCommit: (() => void) | null = null;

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
  function ref(path: string, filters: unknown[][] = [], aggregate = false) {
    return {
      path, filters, aggregate,
      id: path.split("/").at(-1)!,
      collection: (name: string) => ref(path + "/" + name),
      doc: (id = "new-" + ++generated) => ref(path + "/" + id),
      where: (...filter: unknown[]) => ref(path, [...filters, filter]),
      orderBy: () => ref(path, filters),
      limit: () => ref(path, filters),
      listCollections: async () => [],
      count: () => ref(path, filters, true),
      get: async () => {
        reads.push(path);
        const read = (data: Record<string, unknown>, field: string) =>
          field.split(".").reduce<unknown>(
            (value, key) => (typeof value === "object" && value !== null
              ? (value as Record<string, unknown>)[key]
              : undefined),
            data,
          );
        const matches = [...store.entries()].filter(([key, data]) =>
          key.startsWith(path + "/") && !key.slice(path.length + 1).includes("/") &&
          filters.every(([field, , value]) => read(data, String(field)) === value));
        const snapshot = (key: string, data?: Record<string, unknown>) => ({
          id: key.split("/").at(-1)!, exists: data !== undefined,
          data: () => (data === undefined ? undefined : structuredClone(data)),
        });
        if (aggregate) {
          queries.push({ path, filters });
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
    "@/lib/trading/financial-knowledge": financialKnowledge,
    "@/lib/trading/financial-coverage": financialCoverage,
    "@/lib/trading/import/financial-plan": financialPlan,
    "@/lib/trading/import/jobs": jobs,
  };
  function load(name: string): unknown {
    if (name in modules) return modules[name];
    assert.ok(
      [
        "@/lib/firestore/accounts",
        "@/lib/firestore/trades",
        "@/lib/firestore/setups",
        "@/lib/firestore/reviews",
        "@/lib/firestore/account-days",
        "@/lib/firestore/import-financial-groups",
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
    store, put, reads, writes, queries, errors,
    raceBeforeCommit(callback: () => void) {
      beforeCommit = callback;
    },
  };
}


const REVIEW = "users/owner/reviews";

const draft = (over: Partial<review.ReviewDraft> = {}): review.ReviewDraft => ({
  adherence: "partly",
  execution: "poor",
  factors: ["hesitation", "late-entry"],
  wentWell: "Waited for confirmation.",
  differently: null,
  mindset: "Afraid of another loss.",
  ...over,
});

/* ─────────────────────────────────────────────────────────────── creating ───── */

describe("reviewing a trade", () => {
  it("stores one review, keyed by the trade it is about", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });

    await h.reviews.saveReview("owner", id, draft(), null);

    const stored = h.store.get(`${REVIEW}/${id}`)!;
    assert.equal(stored.adherence, "partly");
    assert.equal(stored.execution, "poor");
    assert.deepEqual([...(stored.factors as string[])], ["hesitation", "late-entry"]);
    assert.equal(stored.mindset, "Afraid of another loss.");
    assert.equal(stored.revision, 1);
    assert.equal(stored.createdAt, stored.updatedAt);
  });

  it("reviews a trade that has no playbook setup", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);

    const read = await h.reviews.getReview("owner", id);
    assert.equal(read!.adherence, "partly");
    assert.equal((await h.trades.getTrade("owner", id))!.setup, null);
  });

  it("keeps exactly one review however many times it is saved", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);

    await h.reviews.saveReview("owner", id, draft(), null);
    await h.reviews.saveReview("owner", id, draft({ execution: "clean" }), 1);
    await h.reviews.saveReview("owner", id, draft({ execution: "okay" }), 2);

    const rows = [...h.store.keys()].filter((key) => key.startsWith(`${REVIEW}/`));
    assert.deepEqual(rows, [`${REVIEW}/${id}`], "the trade id is the document id");
    assert.equal((await h.reviews.getReview("owner", id))!.execution, "okay");
  });

  it("refuses a second creation of the same review", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);

    // A duplicate submit believes there is no review yet. There is.
    await assert.rejects(
      () => h.reviews.saveReview("owner", id, draft({ execution: "clean" }), null),
      /already been reviewed/,
    );
    assert.equal((await h.reviews.getReview("owner", id))!.execution, "poor");
  });
});

/* ────────────────────────────────────────────────────────────── ownership ───── */

describe("whose review it is", () => {
  it("refuses a review for a trade this owner does not have", async () => {
    const h = harness();
    // A real trade — belonging to somebody else.
    h.put("users/stranger/trades/trade-9", { ...h.store.get("users/owner/accounts/account-1")! });

    for (const tradeId of ["trade-9", "nope", "trade-1"]) {
      await assert.rejects(
        () => h.reviews.saveReview("owner", tradeId, draft(), null),
        /no longer exists/,
        tradeId,
      );
    }
    assert.equal(
      [...h.store.keys()].some((key) => key.startsWith(`${REVIEW}/`)),
      false,
      "a refused review leaves nothing behind",
    );
  });

  it("cannot be read or written across owners", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);

    // Same trade id, different uid: a different path, so nothing is there.
    assert.equal(await h.reviews.getReview("stranger", id), null);
    await assert.rejects(() => h.reviews.saveReview("stranger", id, draft(), 1), /no longer exists/);
    assert.equal((await h.reviews.getReview("owner", id))!.revision, 1, "and ours is untouched");
  });

  it("refuses a malformed trade id rather than building a path from it", async () => {
    const h = harness();
    for (const bad of ["../trades/x", "a/b", "", "x".repeat(65), "trade 1"]) {
      assert.equal(await h.reviews.getReview("owner", bad), null, bad);
      await assert.rejects(() => h.reviews.saveReview("owner", bad, draft(), null), bad);
    }
  });
});

/* ──────────────────────────────────────────────────────────── concurrency ───── */

describe("two tabs editing one review", () => {
  it("refuses a stale edit rather than letting it win", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);
    await h.reviews.saveReview("owner", id, draft({ adherence: "no" }), 1);

    await assert.rejects(
      () => h.reviews.saveReview("owner", id, draft({ adherence: "yes" }), 1),
      /changed since it was read/,
    );
    assert.equal((await h.reviews.getReview("owner", id))!.adherence, "no");
  });

  it("moves the revision on every save and keeps the original createdAt", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);
    const first = (await h.reviews.getReview("owner", id))!;

    await h.reviews.saveReview("owner", id, draft({ adherence: "yes" }), 1);
    const second = (await h.reviews.getReview("owner", id))!;

    assert.equal(second.revision, 2);
    assert.equal(second.createdAt, first.createdAt, "it is the same review, rewritten");
  });

  it("replaces the review whole, so a cleared reflection is gone", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);
    await h.reviews.saveReview("owner", id, draft({ wentWell: null, mindset: null }), 1);

    const stored = (await h.reviews.getReview("owner", id))!;
    assert.equal(stored.wentWell, null, "not yesterday's answer behind a blank box");
    assert.equal(stored.mindset, null);
  });
});

/* ───────────────────────────────────────────────────────── trade integrity ───── */

describe("what saving a review may not touch", () => {
  it("leaves the trade document byte for byte as it was", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    const before = structuredClone(h.store.get(`users/owner/trades/${id}`)!);

    await h.reviews.saveReview("owner", id, draft(), null);

    assert.deepEqual(h.store.get(`users/owner/trades/${id}`), before);
    // Which covers fills, P&L, the setup link and the trade's own revision at once.
    const trade = (await h.trades.getTrade("owner", id))!;
    assert.equal(trade.revision, 1, "a review is not a trade edit");
    assert.equal(trade.setup!.revision, 3, "and does not re-date the playbook association");
  });

  it("creates no second trade, whatever it is handed", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);

    assert.deepEqual(
      [...h.store.keys()].filter((key) => key.startsWith("users/owner/trades/")),
      [`users/owner/trades/${id}`],
    );
  });

  it("does not touch the frozen playbook revision", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    const frozen = structuredClone(h.store.get("users/owner/setups/setup-1/revisions/3")!);

    await h.reviews.saveReview("owner", id, draft(), null);
    assert.deepEqual(h.store.get("users/owner/setups/setup-1/revisions/3"), frozen);
  });

  it("reviews a trade whose setup has since been archived", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    await h.setups.setSetupStatus("owner", "setup-1", "archived");

    await h.reviews.saveReview("owner", id, draft(), null);
    assert.equal((await h.reviews.getReview("owner", id))!.adherence, "partly");
    assert.equal((await h.trades.getTrade("owner", id))!.setup!.setupId, "setup-1");
  });
});

/* ─────────────────────────────────────────────────────────────── deletion ───── */

describe("what happens to a review when its trade goes", () => {
  it("leaves no orphan, in the same commit as the trade", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);
    assert.ok(h.store.has(`${REVIEW}/${id}`));

    await h.trades.deleteTrade("owner", id);

    assert.equal(h.store.has(`users/owner/trades/${id}`), false);
    assert.equal(h.store.has(`${REVIEW}/${id}`), false, "the review went with it");
  });

  it("deletes every trade's review when several go at once", async () => {
    const h = harness();
    const ids: string[] = [];
    for (let n = 0; n < 3; n += 1) {
      const id = await h.trades.createTrade("owner", input);
      await h.reviews.saveReview("owner", id, draft(), null);
      ids.push(id);
    }

    // Bulk deletion is this function, once per trade.
    for (const id of ids) await h.trades.deleteTrade("owner", id);

    assert.deepEqual(
      [...h.store.keys()].filter((key) => key.startsWith(`${REVIEW}/`)),
      [],
      "no orphan survives a bulk delete",
    );
  });

  it("is harmless for a trade nobody reviewed", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.trades.deleteTrade("owner", id);
    assert.equal(h.store.has(`users/owner/trades/${id}`), false);
  });

  it("never reaches the trade from the review's side", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);

    // There is no deleteReview export at all: editing is how a review is corrected.
    assert.equal("deleteReview" in h.reviews, false);
    assert.ok(h.store.has(`users/owner/trades/${id}`));
  });
});

/* ──────────────────────────────────────────────────────────────── reading ───── */

describe("reading a stored review back", () => {
  it("is null for a trade nobody reviewed", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    assert.equal(await h.reviews.getReview("owner", id), null);
  });

  it("refuses a record missing something it cannot do without", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);

    for (const field of ["adherence", "execution", "revision", "createdAt", "updatedAt"]) {
      const broken = { ...h.store.get(`${REVIEW}/${id}`)! };
      delete broken[field];
      h.put(`${REVIEW}/${id}`, broken);
      await assert.rejects(() => h.reviews.getReview("owner", id), /invalid or missing field/, field);
    }
  });

  it("refuses an unknown persisted factor rather than rewriting what the trader said", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);

    h.put(`${REVIEW}/${id}`, {
      ...h.store.get(`${REVIEW}/${id}`)!,
      factors: ["hesitation", "a-word-we-retired", "late-entry"],
    });

    await assert.rejects(() => h.reviews.getReview("owner", id), /invalid or missing field: factors/);
  });

  it("refuses noncanonical persisted factors and reflection fields", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);
    const original = h.store.get(`${REVIEW}/${id}`)!;

    for (const patch of [
      { factors: ["late-entry", "hesitation"] },
      { factors: ["hesitation", "hesitation"] },
      { factors: ["none", "hesitation"] },
      { wentWell: "  changed in storage  " },
      { mindset: "x".repeat(review.MAX_REVIEW_TEXT + 1) },
    ]) {
      h.put(`${REVIEW}/${id}`, { ...original, ...patch });
      await assert.rejects(() => h.reviews.getReview("owner", id), /invalid or missing field/);
    }
  });

  it("validates drafts at the repository boundary too", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);

    await assert.rejects(
      () => h.reviews.saveReview(
        "owner",
        id,
        draft({ factors: ["constructor" as review.ReviewFactor] }),
        null,
      ),
      /Review draft is invalid/,
    );
    assert.equal(h.store.has(`${REVIEW}/${id}`), false);
  });

  it("does not leak the uid when it logs a malformed review", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    await h.reviews.saveReview("owner", id, draft(), null);
    h.put(`${REVIEW}/${id}`, { ...h.store.get(`${REVIEW}/${id}`)!, adherence: "maybe" });

    await h.reviews.getReview("owner", id).catch(() => null);
    assert.ok(h.errors.length > 0);
    for (const message of h.errors) assert.equal(message.includes("owner"), false, message);
  });
});

/*
 * The sequence a trader actually performs, end to end through the real repositories.
 *
 * Each getReview is what a refresh does: the page reads the stored document again, so a
 * value that survives one here survives one there.
 */
describe("write it, read it back, change it, read it back", () => {
  const long =
    "I waited for the pattern to complete rather than anticipating it, and I sized the " +
    "position the way the plan said to. Where it went wrong was the exit: I moved the " +
    "stop once the trade was working, which is the thing I keep telling myself not to do.";

  it("survives every step of it", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });

    // Unreviewed.
    assert.equal(await h.reviews.getReview("owner", id), null);

    // Reviewed, with several factors and a long answer.
    await h.reviews.saveReview(
      "owner",
      id,
      draft({
        adherence: "yes",
        execution: "clean",
        factors: ["impatience", "fomo", "fear", "overconfidence"],
        wentWell: long,
        differently: "Leave the stop where I put it.",
        mindset: "Calm until it started working.",
      }),
      null,
    );

    // Refreshed.
    const saved = (await h.reviews.getReview("owner", id))!;
    assert.equal(saved.adherence, "yes");
    assert.equal(saved.execution, "clean");
    assert.deepEqual([...saved.factors], ["impatience", "fomo", "fear", "overconfidence"]);
    assert.equal(saved.wentWell, long, "a long answer is stored whole");
    assert.equal(saved.revision, 1);

    // Edited: a different choice, fewer factors, one reflection cleared.
    await h.reviews.saveReview(
      "owner",
      id,
      draft({
        adherence: "partly",
        execution: "okay",
        factors: ["fear"],
        wentWell: long,
        differently: null,
        mindset: "Calm until it started working.",
      }),
      saved.revision,
    );

    // Refreshed again.
    const edited = (await h.reviews.getReview("owner", id))!;
    assert.equal(edited.adherence, "partly");
    assert.equal(edited.execution, "okay");
    assert.deepEqual([...edited.factors], ["fear"]);
    assert.equal(edited.differently, null, "a cleared reflection stays cleared");
    assert.equal(edited.wentWell, long, "and the others are untouched");
    assert.equal(edited.revision, 2);
    assert.equal(edited.createdAt, saved.createdAt, "still the same review");

    // One document throughout, and the trade never moved.
    assert.deepEqual(
      [...h.store.keys()].filter((key) => key.startsWith(`${REVIEW}/`)),
      [`${REVIEW}/${id}`],
    );
    assert.equal((await h.trades.getTrade("owner", id))!.revision, 1);
  });
});
