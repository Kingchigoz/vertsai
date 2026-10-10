import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as crypto from "node:crypto";

import * as dayDomain from "../lib/trading/account-days.ts";
import * as tradingDay from "../lib/trading/trading-day.ts";
import * as financialKnowledge from "../lib/trading/financial-knowledge.ts";
import * as financialPlan from "../lib/trading/import/financial-plan.ts";
import * as jobs from "../lib/trading/import/jobs.ts";
import { importHarness } from "./helpers/import-firestore.ts";

type Data = Record<string, unknown>;

function harness(seed: Record<string, Data>) {
  const store = new Map(Object.entries(seed).map(([key, value]) => [key, structuredClone(value)]));
  let batchCommits = 0;
  let failBatchCommit: number | null = null;
  let beforeFinalTransaction: (() => void) | null = null;

  type Kind = "collection" | "document";
  type Options = { filters: unknown[][]; limit: number | null; after: string | null };
  const defaults = (): Options => ({ filters: [], limit: null, after: null });

  function ref(path: string, kind: Kind, options: Options = defaults()) {
    const api = {
      path,
      kind,
      id: path.split("/").at(-1)!,
      collection: (name: string) => ref(`${path}/${name}`, "collection"),
      doc: (id: string) => ref(`${path}/${id}`, "document"),
      where: (...filter: unknown[]) => ref(path, "collection", {
        ...options,
        filters: [...options.filters, filter],
      }),
      orderBy: () => ref(path, "collection", options),
      limit: (limit: number) => ref(path, "collection", { ...options, limit }),
      startAfter: (snapshot: { id: string }) => ref(path, "collection", {
        ...options,
        after: snapshot.id,
      }),
      count: () => ({
        get: async () => ({ data: () => ({ count: collectionDocs(path, options).length }) }),
      }),
      get: async () => {
        if (kind === "document") return documentSnapshot(path);
        const docs = collectionDocs(path, options);
        return { docs, empty: docs.length === 0, size: docs.length };
      },
    };
    return api;
  }

  type Ref = ReturnType<typeof ref>;

  function documentSnapshot(path: string) {
    const data = store.get(path);
    return {
      id: path.split("/").at(-1)!,
      ref: ref(path, "document"),
      exists: data !== undefined,
      data: () => data === undefined ? undefined : structuredClone(data),
    };
  }

  function collectionDocs(path: string, options: Options) {
    let entries = [...store.entries()].filter(([key, data]) => {
      if (!key.startsWith(`${path}/`) || key.slice(path.length + 1).includes("/")) return false;
      return options.filters.every(([field, op, expected]) => {
        assert.equal(op, "==");
        return data[String(field)] === expected;
      });
    });
    entries.sort(([left], [right]) => left.localeCompare(right));
    if (options.after) {
      entries = entries.filter(([key]) => key.split("/").at(-1)! > options.after!);
    }
    if (options.limit !== null) entries = entries.slice(0, options.limit);
    return entries.map(([key]) => documentSnapshot(key));
  }

  type Mutation = { kind: "set" | "update" | "delete"; ref: Ref; data?: Data };
  const apply = (mutation: Mutation) => {
    if (mutation.kind === "delete") store.delete(mutation.ref.path);
    else if (mutation.kind === "update") {
      store.set(mutation.ref.path, { ...store.get(mutation.ref.path), ...mutation.data });
    } else store.set(mutation.ref.path, structuredClone(mutation.data!));
  };

  const db = {
    collection: (name: string) => ref(name, "collection"),
    getAll: async (...targets: Ref[]) => Promise.all(targets.map(target => target.get())),
    batch: () => {
      const mutations: Mutation[] = [];
      return {
        set: (target: Ref, data: Data) => mutations.push({ kind: "set", ref: target, data }),
        delete: (target: Ref) => mutations.push({ kind: "delete", ref: target }),
        commit: async () => {
          batchCommits += 1;
          if (failBatchCommit === batchCommits) throw new Error("injected batch interruption");
          mutations.forEach(apply);
        },
      };
    },
    runTransaction: async (callback: (transaction: unknown) => Promise<unknown>) => {
      if (beforeFinalTransaction) {
        const race = beforeFinalTransaction;
        beforeFinalTransaction = null;
        race();
      }
      const mutations: Mutation[] = [];
      const transaction = {
        get: (target: Ref) => target.get(),
        update: (target: Ref, data: Data) => mutations.push({ kind: "update", ref: target, data }),
      };
      const result = await callback(transaction);
      mutations.forEach(apply);
      return result;
    },
  };

  const modules: Record<string, unknown> = {
    "server-only": {},
    "node:crypto": crypto,
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/trading/account-days": dayDomain,
    "@/lib/trading/trading-day": tradingDay,
    "@/lib/trading/financial-knowledge": financialKnowledge,
    "@/lib/trading/import/financial-plan": financialPlan,
    "@/lib/trading/import/jobs": jobs,
    "@/lib/firestore/trades": { decodeStoredTrade: importHarness().trades.decodeStoredTrade },
  };
  const exports = {};
  const source = readFileSync(new URL("../lib/firestore/account-days.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  function load(name: string): unknown {
    if (name in modules) return modules[name];
    assert.equal(name, "@/lib/firestore/import-financial-groups");
    const loaded = {};
    modules[name] = loaded;
    const groupSource = readFileSync(new URL("../lib/firestore/import-financial-groups.ts", import.meta.url), "utf8");
    const groupCode = ts.transpileModule(groupSource, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    runInNewContext(groupCode, { exports: loaded, require: load, TextEncoder, structuredClone });
    return loaded;
  }
  runInNewContext(outputText, { exports, require: load });
  const repository = exports as typeof import("../lib/firestore/account-days.ts");

  return {
    repository,
    store,
    failBatch(number: number | null) {
      failBatchCommit = number;
    },
    race(callback: () => void) {
      beforeFinalTransaction = callback;
    },
    resetBatchCount() {
      batchCommits = 0;
    },
  };
}

const accountPath = "users/owner/accounts/account-1";
const tradesPath = "users/owner/trades";
const daysPath = `${accountPath}/days`;
const trade = (accountId: string, tradingDay: string, netPnlMinor: number): Data => ({
  accountId,
  tradingDay,
  netPnlMinor,
});

describe("account-day rebuild publication", () => {
  it("recomputes from source, removes stale days, and is idempotent", async () => {
    const h = harness({
      [accountPath]: { tradeMutationToken: "stable" },
      [`${tradesPath}/a`]: trade("account-1", "2026-03-10", 100),
      [`${tradesPath}/b`]: trade("account-1", "2026-03-10", -25),
      [`${tradesPath}/c`]: trade("account-1", "2026-03-11", 50),
      [`${daysPath}/legacy-stale`]: { tradingDay: "2025-01-01", trades: 99, netPnlMinor: 99 },
    });

    assert.deepEqual({ ...(await h.repository.rebuildAccountDays("owner", "account-1")) }, { days: 2, trades: 3 });
    const firstGeneration = String(h.store.get(accountPath)?.dayRollupGeneration);
    assert.equal(await h.repository.countAccountTradingDays("owner", "account-1", firstGeneration), 2);
    assert.deepEqual(
      { ...(await h.repository.getAccountDay("owner", "account-1", firstGeneration, "2026-03-10")) },
      { netPnlMinor: 75, trades: 2 },
    );
    assert.equal(h.store.has(`${daysPath}/legacy-stale`), false);

    assert.deepEqual({ ...(await h.repository.rebuildAccountDays("owner", "account-1")) }, { days: 2, trades: 3 });
    const secondGeneration = String(h.store.get(accountPath)?.dayRollupGeneration);
    assert.notEqual(secondGeneration, firstGeneration);
    assert.equal(await h.repository.countAccountTradingDays("owner", "account-1", secondGeneration), 2);
    assert.equal([...h.store.keys()].some((key) => key.includes(firstGeneration)), false);
  });

  it("fails closed on malformed source Trades and safe-integer overflow", async () => {
    for (const bad of [
      trade("account-1", "2026-02-30", 1),
      trade("account-1", "2026-03-10", Number.MAX_SAFE_INTEGER + 1),
    ]) {
      const h = harness({ [accountPath]: {}, [`${tradesPath}/bad`]: bad });
      await assert.rejects(
        h.repository.rebuildAccountDays("owner", "account-1"),
        /invalid tradingDay|invalid netPnlMinor/,
      );
      assert.equal(h.store.get(accountPath)?.dayRollupGeneration, undefined);
    }

    const overflow = harness({
      [accountPath]: {},
      [`${tradesPath}/a`]: trade("account-1", "2026-03-10", Number.MAX_SAFE_INTEGER),
      [`${tradesPath}/b`]: trade("account-1", "2026-03-10", 1),
    });
    await assert.rejects(overflow.repository.rebuildAccountDays("owner", "account-1"), /safe integer/);
    assert.equal(overflow.store.get(accountPath)?.dayRollupGeneration, undefined);
  });

  it("never publishes a partial batch and succeeds cleanly on retry", async () => {
    const seed: Record<string, Data> = { [accountPath]: {} };
    for (let index = 0; index < 401; index += 1) {
      const year = 2020 + Math.floor(index / 365);
      const day = new Date(Date.UTC(year, 0, (index % 365) + 1)).toISOString().slice(0, 10);
      seed[`${tradesPath}/trade-${String(index).padStart(3, "0")}`] = trade("account-1", day, 1);
    }
    const h = harness(seed);
    h.failBatch(2);
    await assert.rejects(h.repository.rebuildAccountDays("owner", "account-1"), /batch interruption/);
    assert.equal(h.store.get(accountPath)?.dayRollupGeneration, undefined, "partial data was not published");

    h.failBatch(null);
    h.resetBatchCount();
    const result = await h.repository.rebuildAccountDays("owner", "account-1");
    assert.deepEqual({ ...result }, { days: 401, trades: 401 });
    const generation = String(h.store.get(accountPath)?.dayRollupGeneration);
    assert.equal(await h.repository.countAccountTradingDays("owner", "account-1", generation), 401);
  });

  it("keeps a published generation valid if old-document cleanup fails", async () => {
    const h = harness({
      [accountPath]: { tradeMutationToken: "stable", dayRollupGeneration: "old" },
      [`${tradesPath}/a`]: trade("account-1", "2026-03-10", 100),
      [`${daysPath}/old--2026-03-09`]: {
        generation: "old", tradingDay: "2026-03-09", netPnlMinor: 50, trades: 1,
      },
    });
    h.failBatch(2);

    assert.deepEqual(
      { ...(await h.repository.rebuildAccountDays("owner", "account-1")) },
      { days: 1, trades: 1 },
    );
    const generation = String(h.store.get(accountPath)?.dayRollupGeneration);
    assert.notEqual(generation, "old");
    assert.deepEqual(
      { ...(await h.repository.getAccountDay("owner", "account-1", generation, "2026-03-10")) },
      { netPnlMinor: 100, trades: 1 },
    );
  });

  it("retries from source when a Trade mutation races publication", async () => {
    const h = harness({
      [accountPath]: { tradeMutationToken: "before" },
      [`${tradesPath}/a`]: trade("account-1", "2026-03-10", 100),
    });
    h.race(() => {
      h.store.set(accountPath, { tradeMutationToken: "after" });
      h.store.set(`${tradesPath}/b`, trade("account-1", "2026-03-11", 200));
    });

    assert.deepEqual({ ...(await h.repository.rebuildAccountDays("owner", "account-1")) }, { days: 2, trades: 2 });
    const generation = String(h.store.get(accountPath)?.dayRollupGeneration);
    assert.equal(await h.repository.countAccountTradingDays("owner", "account-1", generation), 2);
  });

  it("rejects stale financial publication after a fee or P&L mutation", async () => {
    const h = harness({
      [accountPath]: {
        tradeMutationToken: "identity-stable",
        tradeFinancialMutationToken: "financial-before",
      },
      [`${tradesPath}/a`]: trade("account-1", "2026-03-10", 100),
    });
    h.race(() => {
      h.store.set(accountPath, {
        tradeMutationToken: "identity-stable",
        tradeFinancialMutationToken: "financial-after",
      });
      h.store.set(`${tradesPath}/a`, trade("account-1", "2026-03-10", 50));
    });

    assert.deepEqual(
      { ...(await h.repository.rebuildAccountDays("owner", "account-1")) },
      { days: 1, trades: 1 },
    );
    const generation = String(h.store.get(accountPath)?.dayRollupGeneration);
    assert.deepEqual(
      { ...(await h.repository.getAccountDay("owner", "account-1", generation, "2026-03-10")) },
      { netPnlMinor: 50, trades: 1 },
      "the pre-edit total was discarded and the financial source was read again",
    );
    assert.equal(h.store.get(accountPath)?.tradeMutationToken, "identity-stable");
  });

  it("does not restart a financial rebuild for metadata outside its source contract", async () => {
    const h = harness({
      [accountPath]: {
        tradeMutationToken: "identity-stable",
        tradeFinancialMutationToken: "financial-stable",
      },
      [`${tradesPath}/a`]: {
        ...trade("account-1", "2026-03-10", 100),
        setup: null,
      },
    });
    h.race(() => {
      h.store.set(`${tradesPath}/a`, {
        ...trade("account-1", "2026-03-10", 100),
        setup: { setupId: "setup-1", revision: 1 },
      });
    });

    assert.deepEqual(
      { ...(await h.repository.rebuildAccountDays("owner", "account-1")) },
      { days: 1, trades: 1 },
    );
    const generation = String(h.store.get(accountPath)?.dayRollupGeneration);
    assert.deepEqual(
      { ...(await h.repository.getAccountDay("owner", "account-1", generation, "2026-03-10")) },
      { netPnlMinor: 100, trades: 1 },
    );
    assert.equal(h.store.get(accountPath)?.tradeFinancialMutationToken, "financial-stable");
  });

  it("pages complete history and remains scoped to the owned account", async () => {
    const seed: Record<string, Data> = {
      [accountPath]: {},
      "users/stranger/accounts/account-1": {},
      "users/stranger/trades/foreign": trade("account-1", "2026-01-01", 9_999),
    };
    for (let index = 0; index < 501; index += 1) {
      seed[`${tradesPath}/trade-${String(index).padStart(3, "0")}`] = trade(
        "account-1",
        index % 2 === 0 ? "2026-03-10" : "2026-03-11",
        1,
      );
    }
    const h = harness(seed);
    assert.deepEqual({ ...(await h.repository.rebuildAccountDays("owner", "account-1")) }, { days: 2, trades: 501 });
    await assert.rejects(
      h.repository.rebuildAccountDays("owner", "missing-account"),
      /Account not found/,
    );
  });
});
