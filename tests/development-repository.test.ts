import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as directive from "../lib/development/directive.ts";
import * as evaluators from "../lib/development/evaluators/index.ts";
import * as orchestrator from "../lib/development/orchestrator.ts";
import * as scope from "../lib/development/scope.ts";
import * as stored from "../lib/development/stored.ts";
import * as trades from "../lib/development/trades.ts";
import * as version from "../lib/development/version.ts";
import type { Proposal } from "../lib/development/orchestrator.ts";
import type { SourceTrade } from "../lib/development/trades.ts";
import { computeTradingDay } from "../lib/trading/trading-day.ts";

/*
 * The real Development store, run against an in-memory stand-in for the Admin SDK: one current
 * focus under concurrency, duplicate starts, replacing, lifecycle against a revision, and that an
 * unchanged history is never re-read. No credentials and no live database are involved.
 */

type Data = Record<string, unknown>;
const DELETE = Symbol("delete");

function harness(options: { trades?: SourceTrade[] } = {}) {
  const store = new Map<string, Data>();
  const reads = { trades: 0, aggregations: 0 };
  let tradeList = options.trades ?? [];
  let lock: Promise<unknown> = Promise.resolve();

  const merge = (current: Data | undefined, data: Data) => {
    const next: Data = { ...(current ?? {}) };
    for (const [k, v] of Object.entries(data)) {
      if (v === DELETE) delete next[k];
      else next[k] = structuredClone(v);
    }
    return next;
  };

  function docRef(path: string) {
    const id = path.split("/").at(-1)!;
    return {
      id,
      path,
      collection: (name: string) => collectionRef(`${path}/${name}`),
      get: async () => snapshot(path),
      set: async (data: Data, opts?: { merge?: boolean }) => void store.set(path, opts?.merge ? merge(store.get(path), data) : merge(undefined, data)),
      update: async (data: Data) => void store.set(path, merge(store.get(path), data)),
    };
  }
  function snapshot(path: string) {
    const data = store.get(path);
    return { id: path.split("/").at(-1)!, exists: data !== undefined, data: () => (data ? structuredClone(data) : undefined), get: (field: string) => data?.[field] };
  }
  let auto = 0;
  function collectionRef(path: string) {
    const docs = () => [...store.entries()].filter(([p]) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes("/"));
    const query = (order?: { field: string; dir: string }, limit?: number) => ({
      orderBy: (field: string, dir = "asc") => query({ field, dir }, limit),
      limit: (n: number) => query(order, n),
      select: () => query(order, limit),
      where: () => ({ count: () => ({ get: async () => (reads.aggregations++, { data: () => ({ count: tradeList.filter((t) => t.netPnlMinor !== null).length }) }) }) }),
      count: () => ({ get: async () => (reads.aggregations++, { data: () => ({ count: path.endsWith("/trades") ? tradeList.length : docs().length }) }) }),
      aggregate: () => ({ get: async () => (reads.aggregations++, { data: () => ({ value: path.endsWith("/trades") ? tradeList.length : 0 }) }) }),
      get: async () => {
        if (path.endsWith("/trades")) {
          reads.aggregations++;
          return { docs: [] };
        }
        let list = docs().map(([p, d]) => ({ id: p.split("/").at(-1)!, data: () => structuredClone(d), get: (f: string) => d[f] }));
        if (order) list = list.sort((a, b) => String(a.data()[order.field]).localeCompare(String(b.data()[order.field])) * (order.dir === "desc" ? -1 : 1));
        return { docs: list.slice(0, limit ?? list.length) };
      },
    });
    return { ...query(), doc: (id?: string) => docRef(`${path}/${id ?? `auto${++auto}`}`) };
  }
  const db = {
    collection: (name: string) => collectionRef(name),
    /* Serialised: one transaction at a time, as Firestore's contention would make them. */
    runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const run = lock.then(async () => {
        const writes: (() => void)[] = [];
        const tx = {
          get: async (ref: { path: string }) => snapshot(ref.path),
          set: (ref: { path: string }, data: Data, opts?: { merge?: boolean }) => writes.push(() => store.set(ref.path, opts?.merge ? merge(store.get(ref.path), data) : merge(undefined, data))),
          update: (ref: { path: string }, data: Data) => writes.push(() => store.set(ref.path, merge(store.get(ref.path), data))),
        };
        const result = await fn(tx);
        writes.forEach((w) => w());
        return result;
      });
      lock = run.catch(() => {});
      return run;
    },
  };

  const modules: Record<string, unknown> = {
    "server-only": {},
    "firebase-admin/firestore": { AggregateField: { sum: (f: string) => f }, FieldValue: { delete: () => DELETE } },
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/firestore/trades": {
      listTrades: async (_uid: string, q: { accountId: string; limit: number }) => {
        reads.trades++;
        return tradeList.filter((t) => t.accountId === q.accountId).slice(0, q.limit);
      },
    },
    "@/lib/development/directive": directive,
    "@/lib/development/evaluators": evaluators,
    "@/lib/development/orchestrator": orchestrator,
    "@/lib/development/stored": stored,
    "@/lib/development/trades": trades,
    "@/lib/development/version": version,
    "@/lib/development/scope": scope,
  };
  const exports = {};
  const source = readFileSync(new URL("../lib/development/store.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      if (name.startsWith("@/lib/development/types")) return {};
      assert.ok(name in modules, `unexpected import ${name}`);
      return modules[name];
    },
    console: { info() {}, error() {} },
    Date,
  });
  const repo = exports as typeof import("../lib/development/store.ts");
  return { repo, store, reads, setTrades: (next: SourceTrade[]) => (tradeList = next) };
}

const ACCOUNT = { id: "acc1", name: "Main", timezone: "America/New_York", dayBoundaryMinutes: 0, status: "active", createdAt: "2026-01-01T00:00:00Z" } as never;

function proposalFor(sourceKey: string | null, scopeIds = ["acc1"]): Proposal {
  const p = orchestrator.propose({
    rule: { family: "post-loss-reset", minutes: 10 },
    scope: { kind: "account", accountIds: scopeIds },
    source: sourceKey ? { kind: "insight", insightId: sourceKey, scopeKey: "all", key: sourceKey, detector: "behaviour.after-loss", title: "T", observation: "O", generatedAt: "2026-10-01T00:00:00.000Z" } : { kind: "manual" },
    ctx: { trades: [], accounts: new Map(), now: new Date("2026-10-08T00:00:00Z") },
  });
  return p;
}

const pointer = (h: ReturnType<typeof harness>) => h.store.get("users/u1/development/current")?.focusId;
const focusDocs = (h: ReturnType<typeof harness>) => [...h.store.entries()].filter(([p]) => p.startsWith("users/u1/developmentFocuses/"));

describe("one current focus", () => {
  it("starts a focus beneath the trader's own uid and points to it", async () => {
    const h = harness();
    const p = proposalFor(null);
    const r = await h.repo.startFocus("u1", p, version.proposalBasis(p), null);
    assert.ok(r.ok && !r.existing);
    assert.equal(focusDocs(h).length, 1);
    assert.equal(pointer(h), r.ok ? r.focusId : null);
    assert.ok([...h.store.keys()].every((k) => k.startsWith("users/u1/")));
  });

  it("refuses a proposal whose starting point is not what the trader confirmed", async () => {
    const h = harness();
    const p = proposalFor(null);
    assert.equal(JSON.stringify(await h.repo.startFocus("u1", p, "something-else", null)), JSON.stringify({ ok: false, reason: "changed" }));
    assert.equal(focusDocs(h).length, 0);
  });

  it("two confirmations of the same Insight at once start it once", async () => {
    const h = harness();
    const p = proposalFor("behaviour.after-loss:next-trade:opportunity");
    const [a, b] = await Promise.all([h.repo.startFocus("u1", p, version.proposalBasis(p), null), h.repo.startFocus("u1", p, version.proposalBasis(p), null)]);
    assert.ok(a.ok && b.ok);
    assert.equal(focusDocs(h).length, 1);
    assert.equal(a.ok && b.ok && a.focusId === b.focusId, true);
    assert.equal(b.ok && b.existing, true);
  });

  it("a different focus while one is current is refused unless the trader chose to set exactly that one aside", async () => {
    const h = harness();
    const first = proposalFor(null);
    const r1 = await h.repo.startFocus("u1", first, version.proposalBasis(first), null);
    const second = orchestrator.propose({ ...first, rule: { family: "session-limit", maxTrades: 3 }, ctx: { trades: [], accounts: new Map(), now: new Date() } });
    assert.equal(JSON.stringify(await h.repo.startFocus("u1", second, version.proposalBasis(second), null)), JSON.stringify({ ok: false, reason: "conflict" }));
    assert.equal(JSON.stringify(await h.repo.startFocus("u1", second, version.proposalBasis(second), "some-other-id")), JSON.stringify({ ok: false, reason: "conflict" }));
    const r2 = await h.repo.startFocus("u1", second, version.proposalBasis(second), r1.ok ? r1.focusId : null);
    assert.ok(r2.ok);
    const old = h.store.get(`users/u1/developmentFocuses/${r1.ok ? r1.focusId : ""}`)!;
    assert.equal(old.status, "set-aside");
    assert.equal(pointer(h), r2.ok ? r2.focusId : null);
  });
});

describe("starting the focus already current", () => {
  it("a manual focus confirmed again returns the running one instead of resetting its evidence", async () => {
    const h = harness();
    const p = proposalFor(null);
    const first = await h.repo.startFocus("u1", p, version.proposalBasis(p), null);
    const again = await h.repo.startFocus("u1", p, version.proposalBasis(p), first.ok ? first.focusId : null);
    assert.ok(first.ok && again.ok && again.existing && again.focusId === first.focusId);
    assert.equal(focusDocs(h).length, 1);
    assert.equal(h.store.get(`users/u1/developmentFocuses/${first.ok ? first.focusId : ""}`)!.status, "active", "nothing was set aside");
  });
});

describe("lifecycle", () => {
  it("pauses, resumes and completes only against the revision the trader saw, and never by itself", async () => {
    const h = harness();
    const p = proposalFor(null);
    const r = await h.repo.startFocus("u1", p, version.proposalBasis(p), null);
    const id = r.ok ? r.focusId : "";
    const paused = await h.repo.changeFocus("u1", id, 0, "pause", [ACCOUNT]);
    assert.equal(paused.status, "paused");
    await assert.rejects(h.repo.changeFocus("u1", id, 0, "resume", [ACCOUNT]), h.repo.FocusChangedError, "a stale revision is refused");
    const resumed = await h.repo.changeFocus("u1", id, 1, "resume", [ACCOUNT]);
    assert.equal(resumed.status, "active");
    assert.equal(resumed.pauses.length, 1);
    assert.ok(resumed.pauses[0]!.to);
    const done = await h.repo.changeFocus("u1", id, 2, "complete", [ACCOUNT]);
    assert.equal(done.status, "completed");
    assert.equal(pointer(h), undefined, "nothing is current after completing");
    await assert.rejects(h.repo.changeFocus("u1", id, 3, "pause", [ACCOUNT]), h.repo.FocusChangedError, "a finished focus is finished");
  });

  it("another trader's focus id reaches nothing", async () => {
    const h = harness();
    const p = proposalFor(null);
    const r = await h.repo.startFocus("u1", p, version.proposalBasis(p), null);
    await assert.rejects(h.repo.changeFocus("u2", r.ok ? r.focusId : "", 0, "complete", [ACCOUNT]), h.repo.FocusChangedError);
    assert.equal(await h.repo.focusById("u2", r.ok ? r.focusId : ""), null);
  });
});

describe("evaluation", () => {
  const trade = (id: string, open: string, net: number): SourceTrade => {
    const opened = new Date(open);
    const closed = new Date(opened.getTime() + 5 * 60_000);
    return { id, accountId: "acc1", currency: "USD", status: "closed", openedAt: opened.toISOString(), closedAt: closed.toISOString(), openTradingDay: computeTradingDay(opened, "America/New_York"), tradingDay: computeTradingDay(closed, "America/New_York"), netPnlMinor: net };
  };

  it("reads trades only when the history or the focus changed, and stores what it found", async () => {
    const h = harness({ trades: [trade("t1", "2026-10-06T14:00:00Z", -100), trade("t2", "2026-10-06T14:30:00Z", 50)] });
    const p = proposalFor(null);
    const r = await h.repo.startFocus("u1", p, version.proposalBasis(p), null, new Date("2026-10-01T00:00:00Z"));
    const loaded = await h.repo.loadDevelopment("u1", [ACCOUNT], new Date("2026-10-08T00:00:00Z"));
    assert.ok(loaded.ok && loaded.current);
    assert.equal(loaded.ok && loaded.current?.evaluation?.tracked.situations, 1);
    const tradeReads = h.reads.trades;
    assert.ok(tradeReads > 0);
    const again = await h.repo.loadDevelopment("u1", [ACCOUNT], new Date("2026-10-08T00:10:00Z"));
    assert.equal(h.reads.trades, tradeReads, "unchanged history: the stored evaluation is reused, no trade read");
    assert.equal(again.ok && again.current?.evaluation?.version, loaded.ok ? loaded.current?.evaluation?.version : null);
    h.setTrades([trade("t1", "2026-10-06T14:00:00Z", -100), trade("t2", "2026-10-06T14:30:00Z", 50), trade("t3", "2026-10-07T14:00:00Z", -20)]);
    const changed = await h.repo.loadDevelopment("u1", [ACCOUNT], new Date("2026-10-08T00:20:00Z"));
    assert.ok(h.reads.trades > tradeReads, "a new trade is read");
    assert.equal(changed.ok && changed.current?.evaluation?.tracked.situations, 2);
    assert.ok(r.ok);
  });

  it("an account that is no longer the trader's is reported missing, never read", async () => {
    const h = harness({ trades: [trade("t1", "2026-10-06T14:00:00Z", -100)] });
    const p = proposalFor(null);
    await h.repo.startFocus("u1", p, version.proposalBasis(p), null, new Date("2026-10-01T00:00:00Z"));
    const loaded = await h.repo.loadDevelopment("u1", [], new Date("2026-10-08T00:00:00Z"));
    assert.equal(h.reads.trades, 0);
    assert.equal(loaded.ok && loaded.current?.evaluation?.progress, "scope-unavailable");
  });
});
